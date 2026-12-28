import uuid

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, delete, select

from app.models.cart import (
    Cart,
    CartItem,
    CartItemAdd,
    CartItemPublic,
    CartPublic,
    CartType,
)
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.store import Store, StoreStatus
from app.models.user import get_datetime_utc
from app.services.pricing import (
    calculate_configured_item_price,
    validate_modifier_selection,
)


def get_or_create_cart(session: Session, user_id: uuid.UUID, cart_type: CartType) -> Cart:
    cart = session.exec(
        select(Cart).where(Cart.user_id == user_id, Cart.cart_type == cart_type)
    ).first()
    if cart is not None:
        return cart
    try:
        cart = Cart(user_id=user_id, cart_type=cart_type)
        session.add(cart)
        session.commit()
        session.refresh(cart)
        return cart
    except IntegrityError:
        session.rollback()
        existing = session.exec(
            select(Cart).where(Cart.user_id == user_id, Cart.cart_type == cart_type)
        ).first()
        if existing is None:
            raise
        return existing


def _load_groups_and_modifiers(
    session: Session, product_id: uuid.UUID
) -> tuple[list[ModifierGroup], dict[uuid.UUID, list[Modifier]]]:
    groups = list(
        session.exec(
            select(ModifierGroup).where(ModifierGroup.product_id == product_id)
        ).all()
    )
    group_ids = [g.id for g in groups]
    mods = (
        list(
            session.exec(select(Modifier).where(col(Modifier.group_id).in_(group_ids))).all()
        )
        if group_ids
        else []
    )
    by_group: dict[uuid.UUID, list[Modifier]] = {g.id: [] for g in groups}
    for m in mods:
        by_group[m.group_id].append(m)
    return groups, by_group


def build_cart_public(session: Session, cart: Cart) -> CartPublic:
    items = session.exec(
        select(CartItem)
        .where(CartItem.cart_id == cart.id)
        .order_by(col(CartItem.created_at).asc())
    ).all()
    if not items:
        return CartPublic(id=cart.id, cart_type=cart.cart_type)

    product_ids: set[uuid.UUID] = set()
    modifier_ids: set[uuid.UUID] = set()
    total_qty_by_product: dict[uuid.UUID, int] = {}
    for item in items:
        product_ids.add(item.product_id)
        total_qty_by_product[item.product_id] = (
            total_qty_by_product.get(item.product_id, 0) + item.quantity
        )
        if item.second_half_product_id:
            product_ids.add(item.second_half_product_id)
        for mid in item.selected_modifier_ids:
            modifier_ids.add(uuid.UUID(str(mid)))

    products = session.exec(
        select(Product).where(col(Product.id).in_(list(product_ids)))
    ).all()
    prod_map = {p.id: p for p in products}

    store_ids_set = {p.store_id for p in products}
    stores = (
        session.exec(select(Store).where(col(Store.id).in_(list(store_ids_set)))).all()
        if store_ids_set
        else []
    )
    store_map = {s.id: s for s in stores}

    modifiers = (
        session.exec(
            select(Modifier).where(col(Modifier.id).in_(list(modifier_ids)))
        ).all()
        if modifier_ids
        else []
    )
    mod_map = {m.id: m for m in modifiers}

    public_items: list[CartItemPublic] = []
    subtotal = 0
    total_qty = 0
    ordered_store_ids: list[uuid.UUID] = []

    for item in items:
        primary = prod_map.get(item.product_id)
        if not primary:
            continue
        second = (
            prod_map.get(item.second_half_product_id)
            if item.second_half_product_id
            else None
        )
        selected_uuids = [uuid.UUID(str(mid)) for mid in item.selected_modifier_ids]
        selected_mods = [mod_map[mid] for mid in selected_uuids if mid in mod_map]

        store = store_map.get(primary.store_id)
        combined_qty = total_qty_by_product.get(primary.id, item.quantity)
        item_available = (
            primary.is_active
            and (store is not None and store.status == StoreStatus.APPROVED)
            and (
                item.second_half_product_id is None
                or (second is not None and second.is_active)
            )
            and len(selected_mods) == len(selected_uuids)
            and all(m.is_available for m in selected_mods)
            and (
                primary.fulfillment_type != FulfillmentType.STANDARD
                or (primary.stock_quantity is not None and primary.stock_quantity >= combined_qty)
            )
        )

        base_price = int(primary.base_price)
        if second is not None:
            base_price = max(base_price, int(second.base_price))
        unit_price = base_price + sum(int(m.price_delta) for m in selected_mods)
        line_total = unit_price * item.quantity
        subtotal += line_total
        total_qty += item.quantity
        if primary.store_id not in ordered_store_ids:
            ordered_store_ids.append(primary.store_id)

        public_items.append(
            CartItemPublic(
                id=item.id,
                product_id=primary.id,
                store_id=primary.store_id,
                store_name=store.name if store else "",
                product_name=primary.name,
                second_half_product_id=second.id if second else None,
                second_half_product_name=second.name if second else None,
                quantity=item.quantity,
                selected_modifier_ids=selected_uuids,
                selected_modifier_names=[m.name for m in selected_mods],
                note=item.note,
                unit_price=unit_price,
                line_total=line_total,
                weight_grams=primary.weight_grams,
                is_available=item_available,
            )
        )

    return CartPublic(
        id=cart.id,
        cart_type=cart.cart_type,
        items=public_items,
        subtotal=subtotal,
        item_count=total_qty,
        store_ids=ordered_store_ids,
    )


def add_item_to_cart(
    session: Session,
    user_id: uuid.UUID,
    payload: CartItemAdd,
) -> CartPublic:
    product = session.get(Product, payload.product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found or inactive")

    store = session.get(Store, product.store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=400, detail="Store is not available")

    second_half: Product | None = None
    if payload.second_half_product_id is not None:
        second_half = session.get(Product, payload.second_half_product_id)
        if not second_half or not second_half.is_active:
            raise HTTPException(
                status_code=404, detail="Second half product not found or inactive"
            )

    groups, group_mods = _load_groups_and_modifiers(session, product.id)
    try:
        selected_mods = validate_modifier_selection(
            groups, payload.selected_modifier_ids, group_mods
        )
        calculate_configured_item_price(product, second_half, selected_mods)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    cart_type = (
        CartType.INSTANT
        if product.fulfillment_type == FulfillmentType.INSTANT
        else CartType.STANDARD
    )
    cart = get_or_create_cart(session, user_id, cart_type)
    # Lock Cart row FOR UPDATE to serialize concurrent add-to-cart writes & stock/single-store checks
    locked_cart = session.exec(
        select(Cart)
        .where(Cart.id == cart.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if locked_cart is not None:
        cart = locked_cart

    existing_items = session.exec(
        select(CartItem).where(CartItem.cart_id == cart.id)
    ).all()

    if product.fulfillment_type == FulfillmentType.STANDARD:
        existing_same_prod_qty = sum(
            ci.quantity for ci in existing_items if ci.product_id == product.id
        )
        if (
            product.stock_quantity is None
            or existing_same_prod_qty + payload.quantity > product.stock_quantity
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Insufficient stock for '{product.name}'",
            )

    if cart_type == CartType.INSTANT and existing_items:
        first_product = session.get(Product, existing_items[0].product_id)
        if first_product and first_product.store_id != product.store_id:
            if not payload.replace_cart:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="INSTANT cart can only contain items from one store. Pass replace_cart=true to switch stores.",
                )
            session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
            existing_items = []

    normalized_mod_ids = sorted(str(m.id) for m in selected_mods)

    clean_note = payload.note.strip() if payload.note and payload.note.strip() else None

    for existing in existing_items:
        if (
            existing.product_id == product.id
            and existing.second_half_product_id == payload.second_half_product_id
            and sorted(str(x) for x in existing.selected_modifier_ids) == normalized_mod_ids
            and (existing.note or None) == clean_note
        ):
            existing.quantity += payload.quantity
            session.add(existing)
            cart.updated_at = get_datetime_utc()
            session.add(cart)
            session.commit()
            return build_cart_public(session, cart)

    new_item = CartItem(
        cart_id=cart.id,
        product_id=product.id,
        second_half_product_id=payload.second_half_product_id,
        quantity=payload.quantity,
        selected_modifier_ids=normalized_mod_ids,
        note=clean_note,
    )
    session.add(new_item)
    cart.updated_at = get_datetime_utc()
    session.add(cart)
    session.commit()
    return build_cart_public(session, cart)
