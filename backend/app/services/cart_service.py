import uuid

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, delete, select

from app.models.cart import (
    Cart,
    CartItem,
    CartItemAdd,
    CartItemPublic,
    CartItemUpdate,
    CartPublic,
    CartType,
    CustomPizzaCartRequest,
)
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.ingredient import Ingredient
from app.models.store import Store, StoreStatus
from app.models.user import get_datetime_utc
from app.services.branch_availability_service import (
    evaluate_products_availability_for_store,
)
from app.services.pricing import (
    calculate_configured_item_price,
    get_active_flash_sales_map,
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
    serving_store = session.get(Store, cart.store_id) if cart.store_id else None
    items = session.exec(
        select(CartItem)
        .where(CartItem.cart_id == cart.id)
        .order_by(col(CartItem.created_at).asc())
    ).all()
    if not items:
        return CartPublic(
            id=cart.id,
            cart_type=cart.cart_type,
            store_id=serving_store.id if serving_store else None,
            store_name=serving_store.name if serving_store else None,
            store_address=serving_store.address if serving_store else None,
            store_district=serving_store.district if serving_store else None,
            store_ids=[serving_store.id] if serving_store else [],
        )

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
    if serving_store is not None:
        store_ids_set.add(serving_store.id)
    stores = (
        session.exec(select(Store).where(col(Store.id).in_(list(store_ids_set)))).all()
        if store_ids_set
        else []
    )
    store_map = {s.id: s for s in stores}

    branch_avail_map: dict[uuid.UUID, tuple[bool, str | None, str | None]] = {}
    if serving_store is not None:
        branch_avail_map = evaluate_products_availability_for_store(
            session, serving_store.id, list(product_ids)
        )
    active_flash_map = get_active_flash_sales_map(session, list(product_ids))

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
    ordered_store_ids: list[uuid.UUID] = [serving_store.id] if serving_store else []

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

        effective_store = serving_store or store_map.get(primary.store_id)
        effective_store_id = effective_store.id if effective_store else primary.store_id
        combined_qty = total_qty_by_product.get(primary.id, item.quantity)

        branch_ok = True
        unavail_reason: str | None = None
        if serving_store is not None:
            b_ok, manual_r, bom_r = branch_avail_map.get(primary.id, (True, None, None))
            if not b_ok:
                branch_ok = False
                unavail_reason = manual_r or bom_r
            elif second is not None:
                s_ok, s_man, s_bom = branch_avail_map.get(second.id, (True, None, None))
                if not s_ok:
                    branch_ok = False
                    unavail_reason = s_man or s_bom

        item_available = (
            primary.is_active
            and branch_ok
            and (effective_store is not None and effective_store.status == StoreStatus.APPROVED)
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
        if not item_available and not unavail_reason:
            unavail_reason = "Món tạm ngưng bán hoặc hết hàng"

        if item.custom_config and item.custom_config.get("is_custom_builder"):
            cfg = item.custom_config
            unit_price = int(cfg.get("unit_price", primary.base_price))
            line_total = unit_price * item.quantity
            subtotal += line_total
            total_qty += item.quantity
            if effective_store_id not in ordered_store_ids:
                ordered_store_ids.append(effective_store_id)
            ing_names = [
                str(ing.get("name", ""))
                for ing in cfg.get("ingredients", [])
                if ing.get("name")
            ]
            size_label = str(cfg.get("size", "M"))
            pizza_name = str(cfg.get("pizza_name") or primary.name)
            public_items.append(
                CartItemPublic(
                    id=item.id,
                    product_id=primary.id,
                    store_id=effective_store_id,
                    store_name=effective_store.name if effective_store else "UnoPizza Kitchen",
                    product_name=f"{pizza_name} (Size {size_label})",
                    product_category=str(primary.category),
                    product_image_url=primary.image_url,
                    second_half_product_id=None,
                    second_half_product_name=None,
                    quantity=item.quantity,
                    selected_modifier_ids=[],
                    selected_modifier_names=ing_names,
                    custom_config=cfg,
                    unit_price=unit_price,
                    line_total=line_total,
                    weight_grams=primary.weight_grams,
                    is_available=primary.is_active
                    and branch_ok
                    and (effective_store is not None and effective_store.status == StoreStatus.APPROVED),
                    unavailable_reason=unavail_reason,
                )
            )
            continue

        base_price = int(primary.base_price)
        if second is not None:
            base_price = max(base_price, int(second.base_price))
        elif primary.id in active_flash_map:
            base_price = min(base_price, int(active_flash_map[primary.id].flash_price))
        unit_price = base_price + sum(int(m.price_delta) for m in selected_mods)
        line_total = unit_price * item.quantity
        subtotal += line_total
        total_qty += item.quantity
        if effective_store_id not in ordered_store_ids:
            ordered_store_ids.append(effective_store_id)

        public_items.append(
            CartItemPublic(
                id=item.id,
                product_id=primary.id,
                store_id=effective_store_id,
                store_name=effective_store.name if effective_store else "",
                product_name=primary.name,
                product_category=str(primary.category),
                product_image_url=primary.image_url,
                second_half_product_id=second.id if second else None,
                second_half_product_name=second.name if second else None,
                quantity=item.quantity,
                selected_modifier_ids=selected_uuids,
                selected_modifier_names=[m.name for m in selected_mods],
                note=item.note,
                custom_config=None,
                unit_price=unit_price,
                line_total=line_total,
                weight_grams=primary.weight_grams,
                is_available=item_available,
                unavailable_reason=unavail_reason,
            )
        )

    return CartPublic(
        id=cart.id,
        cart_type=cart.cart_type,
        store_id=serving_store.id if serving_store else None,
        store_name=serving_store.name if serving_store else None,
        store_address=serving_store.address if serving_store else None,
        store_district=serving_store.district if serving_store else None,
        items=public_items,
        subtotal=subtotal,
        item_count=total_qty,
        store_ids=ordered_store_ids,
    )


def _resolve_default_branch_id(
    session: Session, fallback_store_id: uuid.UUID | None = None
) -> uuid.UUID | None:
    """Auto-resolve an open APPROVED branch when customer hasn't picked one manually yet."""
    if fallback_store_id is not None:
        st = session.get(Store, fallback_store_id)
        if st and st.status == StoreStatus.APPROVED and st.is_accepting_orders:
            return st.id
    first_open = session.exec(
        select(Store)
        .where(
            Store.status == StoreStatus.APPROVED,
            Store.is_accepting_orders == True,  # noqa: E712
        )
        .order_by(col(Store.created_at).asc())
    ).first()
    if first_open:
        return first_open.id
    first_approved = session.exec(
        select(Store)
        .where(Store.status == StoreStatus.APPROVED)
        .order_by(col(Store.created_at).asc())
    ).first()
    return first_approved.id if first_approved else None


def add_item_to_cart(
    session: Session,
    user_id: uuid.UUID,
    payload: CartItemAdd,
) -> CartPublic:
    product = session.get(Product, payload.product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found or inactive")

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

    # Chain-store rule: customer MUST select a branch before adding to cart
    target_store_id = (
        payload.store_id
        or cart.store_id
        or _resolve_default_branch_id(session, product.store_id)
    )
    if target_store_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Hiện chưa có chi nhánh UnoPizza nào đang hoạt động.",
        )
    target_store = session.get(Store, target_store_id)
    if not target_store or target_store.status != StoreStatus.APPROVED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chi nhánh đã chọn hiện không khả dụng.",
        )
    # Check per-branch product availability & branch BOM ingredients
    check_pids = [product.id]
    if second_half is not None:
        check_pids.append(second_half.id)
    avail_map = evaluate_products_availability_for_store(
        session, target_store.id, check_pids
    )
    for pid in check_pids:
        ok, manual_r, bom_r = avail_map.get(pid, (True, None, None))
        if not ok:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=manual_r
                or bom_r
                or f"Món hiện tạm hết hàng tại chi nhánh {target_store.name}.",
            )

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

    # Single-branch cart enforcement (no multi-branch cart allowed)
    if existing_items and cart.store_id is not None and cart.store_id != target_store.id:
        if not payload.replace_cart:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Giỏ hàng hiện đang gắn với chi nhánh khác. "
                    "Vui lòng xác nhận chuyển chi nhánh trước khi thêm món."
                ),
            )
        session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
        existing_items = []

    cart.store_id = target_store.id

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


CUSTOM_PIZZA_BASE_PRICE = 89_000
CUSTOM_PIZZA_SIZE_PRICES: dict[str, int] = {
    "S": 0,
    "M": 35_000,
    "L": 70_000,
}


def _resolve_custom_pizza_product(session: Session) -> Product:
    custom_prod = session.exec(
        select(Product).where(
            Product.name == "Pizza Tự Tạo UnoPizza",
            Product.fulfillment_type == FulfillmentType.INSTANT,
            Product.is_active == True,  # noqa: E712
        )
    ).first()
    if custom_prod:
        return custom_prod

    fallback = session.exec(
        select(Product)
        .join(Store, Product.store_id == Store.id)  # type: ignore[arg-type]
        .where(
            Product.fulfillment_type == FulfillmentType.INSTANT,
            Product.is_active == True,  # noqa: E712
            Store.status == StoreStatus.APPROVED,
        )
    ).first()
    if not fallback:
        raise HTTPException(
            status_code=400,
            detail="No active UnoPizza kitchen store available for custom pizzas",
        )
    return fallback


def _build_custom_config(
    session: Session, payload: CustomPizzaCartRequest
) -> dict[str, object]:
    size_price = CUSTOM_PIZZA_SIZE_PRICES.get(payload.size, 35_000)
    unique_ids = list(dict.fromkeys(payload.ingredient_ids))
    ingredients = (
        list(
            session.exec(
                select(Ingredient).where(col(Ingredient.id).in_(unique_ids))
            ).all()
        )
        if unique_ids
        else []
    )
    ing_map = {ing.id: ing for ing in ingredients}
    ordered_ings: list[Ingredient] = []
    for iid in unique_ids:
        ing = ing_map.get(iid)
        if not ing or not ing.is_available:
            raise HTTPException(
                status_code=400,
                detail="One or more selected ingredients are unavailable",
            )
        ordered_ings.append(ing)

    unit_price = (
        CUSTOM_PIZZA_BASE_PRICE
        + size_price
        + sum(int(ing.price) for ing in ordered_ings)
    )
    return {
        "is_custom_builder": True,
        "pizza_name": payload.pizza_name.strip() or "UnoPizza Tự Tạo",
        "size": payload.size,
        "base_price": CUSTOM_PIZZA_BASE_PRICE,
        "size_price": size_price,
        "unit_price": unit_price,
        "ingredients": [
            {
                "id": str(ing.id),
                "name": ing.name,
                "category": str(ing.category),
                "price": int(ing.price),
                "visual_key": ing.visual_key,
                "color_hex": ing.color_hex,
                "image_url": ing.image_url,
                "layer_image_url": ing.layer_image_url,
            }
            for ing in ordered_ings
        ],
    }


def add_custom_pizza_to_cart(
    session: Session,
    user_id: uuid.UUID,
    payload: CustomPizzaCartRequest,
) -> CartPublic:
    product = _resolve_custom_pizza_product(session)
    custom_cfg = _build_custom_config(session, payload)

    cart = get_or_create_cart(session, user_id, CartType.INSTANT)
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
    target_store_id = (
        payload.store_id
        or cart.store_id
        or _resolve_default_branch_id(session, product.store_id)
    )
    if target_store_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Hiện chưa có chi nhánh UnoPizza nào đang hoạt động.",
        )
    target_store = session.get(Store, target_store_id)
    if not target_store or target_store.status != StoreStatus.APPROVED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chi nhánh đã chọn hiện không khả dụng.",
        )
    custom_avail = evaluate_products_availability_for_store(
        session, target_store.id, [product.id]
    )
    ok_custom, manual_r, bom_r = custom_avail.get(product.id, (True, None, None))
    if not ok_custom:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=manual_r
            or bom_r
            or f"Pizza tự tạo hiện tạm ngừng phục vụ tại chi nhánh {target_store.name}.",
        )
    if existing_items and cart.store_id is not None and cart.store_id != target_store.id:
        if not payload.replace_cart:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Giỏ hàng hiện đang gắn với chi nhánh khác. Vui lòng xác nhận chuyển chi nhánh trước.",
            )
        session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
    cart.store_id = target_store.id

    new_item = CartItem(
        cart_id=cart.id,
        product_id=product.id,
        quantity=payload.quantity,
        selected_modifier_ids=[],
        note=payload.note.strip() if payload.note and payload.note.strip() else None,
        custom_config=custom_cfg,
    )
    session.add(new_item)
    cart.updated_at = get_datetime_utc()
    session.add(cart)
    session.commit()
    return build_cart_public(session, cart)


def update_custom_pizza_in_cart(
    session: Session,
    user_id: uuid.UUID,
    item_id: uuid.UUID,
    payload: CustomPizzaCartRequest,
) -> CartPublic:
    item = session.get(CartItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Cart item not found")
    cart = session.get(Cart, item.cart_id)
    if not cart or cart.user_id != user_id:
        raise HTTPException(status_code=404, detail="Cart item not found")
    if cart.cart_type != CartType.INSTANT or not (
        item.custom_config and item.custom_config.get("is_custom_builder")
    ):
        raise HTTPException(
            status_code=400, detail="Chỉ có thể chỉnh sửa pizza tự tạo trong giỏ giao ngay"
        )

    if cart.store_id is not None:
        avail_map = evaluate_products_availability_for_store(
            session, cart.store_id, [item.product_id]
        )
        ok_branch, manual_r, bom_r = avail_map.get(item.product_id, (True, None, None))
        if not ok_branch:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=manual_r
                or bom_r
                or "Pizza tự tạo hiện tạm ngừng phục vụ tại chi nhánh đã chọn.",
            )

    item.custom_config = _build_custom_config(session, payload)
    item.quantity = payload.quantity
    if payload.note is not None:
        item.note = payload.note.strip() or None
    session.add(item)
    cart.updated_at = get_datetime_utc()
    session.add(cart)
    session.commit()
    return build_cart_public(session, cart)


def update_cart_item_in_cart(
    session: Session,
    user_id: uuid.UUID,
    item_id: uuid.UUID,
    payload: CartItemUpdate,
) -> CartPublic:
    """Update quantity and/or full customization options (modifiers, half-half, note) on an existing CartItem in place."""
    item = session.get(CartItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm trong giỏ hàng")
    cart = session.exec(
        select(Cart)
        .where(Cart.id == item.cart_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not cart or cart.user_id != user_id:
        raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm trong giỏ hàng")

    product = session.get(Product, item.product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=400, detail="Sản phẩm hiện không còn kinh doanh")

    if product.fulfillment_type == FulfillmentType.STANDARD:
        sibling_qty = sum(
            ci.quantity
            for ci in session.exec(
                select(CartItem).where(
                    CartItem.cart_id == cart.id,
                    CartItem.product_id == item.product_id,
                    CartItem.id != item.id,
                )
            ).all()
        )
        if (
            product.stock_quantity is None
            or payload.quantity + sibling_qty > product.stock_quantity
        ):
            raise HTTPException(status_code=400, detail="Số lượng vượt quá tồn kho hiện có")

    # Resolve second-half product if updated
    second_half_id = item.second_half_product_id
    if payload.clear_second_half:
        second_half_id = None
    elif payload.second_half_product_id is not None:
        second_half_id = payload.second_half_product_id

    second_half: Product | None = None
    if second_half_id is not None:
        second_half = session.get(Product, second_half_id)
        if not second_half or not second_half.is_active:
            raise HTTPException(
                status_code=404, detail="Sản phẩm nửa còn lại không khả dụng"
            )

    if cart.store_id is not None:
        upd_pids = [product.id]
        if second_half is not None:
            upd_pids.append(second_half.id)
        upd_avail = evaluate_products_availability_for_store(
            session, cart.store_id, upd_pids
        )
        for pid in upd_pids:
            ok_u, manual_u, bom_u = upd_avail.get(pid, (True, None, None))
            if not ok_u:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=manual_u or bom_u or "Món hiện tạm hết hàng tại chi nhánh đã chọn.",
                )

    # Always validate configuration (modifiers + half-and-half) for non-custom items
    is_custom = bool(item.custom_config and item.custom_config.get("is_custom_builder"))
    if not is_custom:
        eff_mod_ids = (
            payload.selected_modifier_ids
            if payload.selected_modifier_ids is not None
            else [uuid.UUID(str(mid)) for mid in item.selected_modifier_ids]
        )
        groups, group_mods = _load_groups_and_modifiers(session, product.id)
        try:
            selected_mods = validate_modifier_selection(groups, eff_mod_ids, group_mods)
            calculate_configured_item_price(product, second_half, selected_mods)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
        if payload.selected_modifier_ids is not None:
            item.selected_modifier_ids = [str(mid) for mid in payload.selected_modifier_ids]

    item.second_half_product_id = second_half_id
    item.quantity = payload.quantity
    if payload.update_note or payload.note is not None:
        item.note = payload.note.strip() if payload.note and payload.note.strip() else None

    session.add(item)
    cart.updated_at = get_datetime_utc()
    session.add(cart)
    session.commit()
    return build_cart_public(session, cart)


def switch_cart_store(
    session: Session,
    user_id: uuid.UUID,
    store_id: uuid.UUID,
    cart_type: CartType | None = None,
) -> CartPublic:
    """Switch user's cart(s) to a new UnoPizza branch & re-evaluate item availability."""
    target_store = session.get(Store, store_id)
    if not target_store or target_store.status != StoreStatus.APPROVED:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chi nhánh không tồn tại hoặc tạm ngừng hoạt động.",
        )

    types_to_switch = [cart_type] if cart_type else [CartType.INSTANT, CartType.STANDARD]
    primary_cart: Cart | None = None
    now = get_datetime_utc()
    for ct in types_to_switch:
        c = get_or_create_cart(session, user_id, ct)
        c.store_id = target_store.id
        c.updated_at = now
        session.add(c)
        if primary_cart is None:
            primary_cart = c
    session.commit()
    assert primary_cart is not None
    return build_cart_public(session, primary_cart)
