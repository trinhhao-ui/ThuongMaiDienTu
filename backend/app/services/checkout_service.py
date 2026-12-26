import logging
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlmodel import Session, col, delete, select

from app.core.config import settings
from app.core.logging_utils import redact_shipping_snapshot
from app.models.cart import Cart, CartItem, CartType
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.order import (
    CheckoutRequest,
    Order,
    OrderItem,
    OrderItemModifier,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, UserAddress
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.pricing import (
    calculate_configured_item_price,
    validate_modifier_selection,
)
from app.services.shipping_service import quote_shipping_fee
from app.services.store_service import is_store_open_now
from app.services.voucher_service import (
    allocate_platform_discount,
    calculate_discount,
)

logger = logging.getLogger(__name__)

DEFAULT_SHIPPING_FEE_VND = 25_000


def _generate_txn_ref() -> str:
    ts = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"UNO{ts}{secrets.token_hex(4).upper()}"


def _resolve_shipping_snapshot(
    session: Session, user: User, req: CheckoutRequest
) -> dict[str, str]:
    if req.address_id is not None:
        addr = session.get(UserAddress, req.address_id)
        if not addr or addr.user_id != user.id:
            raise HTTPException(status_code=404, detail="Shipping address not found")
        return {
            "recipient_name": addr.recipient_name,
            "phone": addr.phone,
            "address_line": addr.address_line,
            "district": addr.district,
            "city": addr.city,
        }
    if req.shipping_address:
        required = ("recipient_name", "phone", "address_line", "district")
        missing = [k for k in required if not req.shipping_address.get(k)]
        if missing:
            raise HTTPException(
                status_code=400,
                detail=f"Missing shipping address fields: {', '.join(missing)}",
            )
        return {
            "recipient_name": str(req.shipping_address["recipient_name"]),
            "phone": str(req.shipping_address["phone"]),
            "address_line": str(req.shipping_address["address_line"]),
            "district": str(req.shipping_address["district"]),
            "city": str(req.shipping_address.get("city", "TP.HCM")),
        }
    raise HTTPException(
        status_code=400,
        detail="Either address_id or shipping_address must be provided",
    )


def execute_checkout(
    session: Session,
    user: User,
    req: CheckoutRequest,
) -> Order:
    """Execute atomic ACID checkout for either INSTANT or STANDARD cart.

    Locks STANDARD products and vouchers via SELECT ... FOR UPDATE in deterministic
    ascending UUID order to prevent overselling, voucher overuse, and deadlocks.
    """
    if req.payment_method == PaymentMethod.MOCK and not settings.ENABLE_MOCK_PAYMENT:
        raise HTTPException(
            status_code=400, detail="Mock payment method is disabled"
        )
    cart_type = (
        CartType.INSTANT
        if req.fulfillment_type == FulfillmentType.INSTANT
        else CartType.STANDARD
    )
    shipping_snapshot = _resolve_shipping_snapshot(session, user, req)

    try:
        cart = session.exec(
            select(Cart).where(Cart.user_id == user.id, Cart.cart_type == cart_type)
        ).first()
        if not cart:
            raise HTTPException(status_code=400, detail="Cart is empty")

        cart_items = list(
            session.exec(
                select(CartItem)
                .where(CartItem.cart_id == cart.id)
                .order_by(col(CartItem.created_at).asc())
            ).all()
        )
        if not cart_items:
            raise HTTPException(status_code=400, detail="Cart is empty")

        # 1. Deterministic lock order for products
        all_product_ids: set[uuid.UUID] = set()
        for ci in cart_items:
            all_product_ids.add(ci.product_id)
            if ci.second_half_product_id:
                all_product_ids.add(ci.second_half_product_id)

        sorted_pids = sorted(all_product_ids)
        if req.fulfillment_type == FulfillmentType.STANDARD:
            products_list = list(
                session.exec(
                    select(Product)
                    .where(col(Product.id).in_(sorted_pids))
                    .order_by(col(Product.id).asc())
                    .with_for_update()
                    .execution_options(populate_existing=True)
                ).all()
            )
        else:
            products_list = list(
                session.exec(
                    select(Product).where(col(Product.id).in_(sorted_pids))
                ).all()
            )
        prod_map = {p.id: p for p in products_list}

        # Verify all products exist and belong to this fulfillment type
        required_qty_by_product: dict[uuid.UUID, int] = {}
        for ci in cart_items:
            primary = prod_map.get(ci.product_id)
            if not primary or not primary.is_active:
                raise HTTPException(
                    status_code=400, detail="One or more products are no longer available"
                )
            if primary.fulfillment_type != req.fulfillment_type:
                raise HTTPException(
                    status_code=400,
                    detail="Product fulfillment type mismatch with checkout flow",
                )
            if req.fulfillment_type == FulfillmentType.STANDARD:
                required_qty_by_product[primary.id] = (
                    required_qty_by_product.get(primary.id, 0) + ci.quantity
                )

        # Check stock atomically under lock for STANDARD
        if req.fulfillment_type == FulfillmentType.STANDARD:
            for pid, needed in required_qty_by_product.items():
                prod = prod_map[pid]
                if prod.stock_quantity is None or prod.stock_quantity < needed:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Insufficient stock for '{prod.name}'",
                    )

        # 2. Load & validate stores
        store_ids = sorted({prod_map[ci.product_id].store_id for ci in cart_items})
        if req.fulfillment_type == FulfillmentType.INSTANT and len(store_ids) > 1:
            raise HTTPException(
                status_code=400,
                detail="INSTANT checkout only supports items from a single store",
            )
        stores_list = list(
            session.exec(select(Store).where(col(Store.id).in_(store_ids))).all()
        )
        store_map = {s.id: s for s in stores_list}

        for sid in store_ids:
            store = store_map.get(sid)
            if not store or store.status != StoreStatus.APPROVED:
                raise HTTPException(
                    status_code=400, detail="Store is not approved for orders"
                )
            if req.fulfillment_type == FulfillmentType.INSTANT and not is_store_open_now(
                store
            ):
                raise HTTPException(
                    status_code=400,
                    detail=f"Store '{store.name}' is currently closed or not accepting orders",
                )

        # 3. Validate modifiers & compute item snapshots grouped by store_id
        items_by_store: dict[uuid.UUID, list[tuple[CartItem, Product, Product | None, list[Modifier], int]]] = {
            sid: [] for sid in store_ids
        }
        for ci in cart_items:
            primary = prod_map[ci.product_id]
            second_half = (
                prod_map.get(ci.second_half_product_id)
                if ci.second_half_product_id
                else None
            )
            if ci.second_half_product_id is not None and second_half is None:
                raise HTTPException(
                    status_code=400,
                    detail="Second half product is no longer available",
                )
            groups = list(
                session.exec(
                    select(ModifierGroup).where(ModifierGroup.product_id == primary.id)
                ).all()
            )
            gids = [g.id for g in groups]
            mods = (
                list(
                    session.exec(
                        select(Modifier).where(col(Modifier.group_id).in_(gids))
                    ).all()
                )
                if gids
                else []
            )
            by_group: dict[uuid.UUID, list[Modifier]] = {g.id: [] for g in groups}
            for m in mods:
                by_group[m.group_id].append(m)

            selected_uuids = [uuid.UUID(str(mid)) for mid in ci.selected_modifier_ids]
            try:
                selected_mods = validate_modifier_selection(
                    groups, selected_uuids, by_group
                )
                unit_price = calculate_configured_item_price(
                    primary, second_half, selected_mods
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))

            items_by_store[primary.store_id].append(
                (ci, primary, second_half, selected_mods, unit_price)
            )

        # 4. Lock all requested vouchers deterministically (ascending code/id)
        requested_codes: set[str] = set()
        normalized_store_voucher_codes: dict[uuid.UUID, str] = {}
        for store_id_str, code in req.store_voucher_codes.items():
            if code and code.strip():
                try:
                    sid_uuid = uuid.UUID(store_id_str)
                except ValueError:
                    raise HTTPException(
                        status_code=400, detail=f"Invalid store ID: {store_id_str}"
                    )
                if sid_uuid not in store_map:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Store voucher provided for a store not in cart: {store_id_str}",
                    )
                norm_code = code.strip().upper()
                normalized_store_voucher_codes[sid_uuid] = norm_code
                requested_codes.add(norm_code)

        norm_platform_code: str | None = None
        if req.platform_voucher_code and req.platform_voucher_code.strip():
            norm_platform_code = req.platform_voucher_code.strip().upper()
            requested_codes.add(norm_platform_code)

        voucher_by_code: dict[str, Voucher] = {}
        if requested_codes:
            locked_vouchers = list(
                session.exec(
                    select(Voucher)
                    .where(col(Voucher.code).in_(sorted(requested_codes)))
                    .order_by(col(Voucher.id).asc())
                    .with_for_update()
                    .execution_options(populate_existing=True)
                ).all()
            )
            voucher_by_code = {v.code: v for v in locked_vouchers}

        # 5. Compute sub-order subtotals & store discounts
        sub_calcs: list[dict[str, Any]] = []
        for sid in store_ids:
            store = store_map[sid]
            store_lines = items_by_store[sid]
            subtotal = sum(unit_price * ci.quantity for ci, _, _, _, unit_price in store_lines)
            store_weight = max(
                100,
                sum(max(1, primary.weight_grams) * ci.quantity for ci, primary, _, _, _ in store_lines),
            )
            quote = quote_shipping_fee(
                store=store,
                to_district=shipping_snapshot["district"],
                fulfillment_type=req.fulfillment_type,
                weight_grams=store_weight,
            )
            shipping_fee = quote.shipping_fee

            store_voucher: Voucher | None = None
            store_discount = 0
            if sid in normalized_store_voucher_codes:
                code = normalized_store_voucher_codes[sid]
                store_voucher = voucher_by_code.get(code)
                if not store_voucher:
                    raise HTTPException(
                        status_code=404, detail=f"Store voucher '{code}' not found"
                    )
                if (
                    store_voucher.scope != VoucherScope.STORE
                    or store_voucher.store_id != sid
                ):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Voucher '{code}' does not apply to store '{store.name}'",
                    )
                if store_voucher.used_count >= store_voucher.usage_limit:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Voucher '{code}' has reached its usage limit",
                    )
                try:
                    raw_disc = calculate_discount(
                        store_voucher, subtotal=subtotal, shipping_fee=shipping_fee
                    )
                except ValueError as exc:
                    raise HTTPException(status_code=400, detail=str(exc))

                if store_voucher.discount_type == DiscountType.FREESHIP:
                    shipping_fee = max(0, shipping_fee - raw_disc)
                else:
                    store_discount = raw_disc

            net_after_store = max(0, subtotal - store_discount)
            commission_rate = (
                store.commission_rate
                if store.commission_rate is not None
                else settings.DEFAULT_COMMISSION_RATE
            )
            platform_fee = round(net_after_store * commission_rate)
            merchant_payout = net_after_store - platform_fee

            sub_calcs.append(
                {
                    "store": store,
                    "lines": store_lines,
                    "subtotal": subtotal,
                    "store_voucher": store_voucher,
                    "store_discount": store_discount,
                    "net_after_store": net_after_store,
                    "shipping_fee": shipping_fee,
                    "commission_rate": commission_rate,
                    "platform_fee": platform_fee,
                    "merchant_payout": merchant_payout,
                }
            )

        # 6. Compute & allocate platform voucher
        platform_voucher: Voucher | None = None
        total_net_after_store = sum(c["net_after_store"] for c in sub_calcs)
        total_shipping = sum(c["shipping_fee"] for c in sub_calcs)
        platform_allocs = [0] * len(sub_calcs)

        if norm_platform_code is not None:
            platform_voucher = voucher_by_code.get(norm_platform_code)
            if not platform_voucher:
                raise HTTPException(
                    status_code=404,
                    detail=f"Platform voucher '{norm_platform_code}' not found",
                )
            if platform_voucher.scope != VoucherScope.PLATFORM:
                raise HTTPException(
                    status_code=400,
                    detail=f"Voucher '{norm_platform_code}' is not a platform voucher",
                )
            if platform_voucher.used_count >= platform_voucher.usage_limit:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Voucher '{norm_platform_code}' has reached its usage limit",
                )
            try:
                total_plat_discount = calculate_discount(
                    platform_voucher,
                    subtotal=total_net_after_store,
                    shipping_fee=total_shipping,
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))

            if platform_voucher.discount_type == DiscountType.FREESHIP:
                ship_allocs = allocate_platform_discount(
                    [c["shipping_fee"] for c in sub_calcs], total_plat_discount
                )
                for idx, s_disc in enumerate(ship_allocs):
                    sub_calcs[idx]["shipping_fee"] = max(
                        0, sub_calcs[idx]["shipping_fee"] - s_disc
                    )
            else:
                platform_allocs = allocate_platform_discount(
                    [c["net_after_store"] for c in sub_calcs], total_plat_discount
                )

        # 7. Finalize customer_paid & grand_total
        grand_total = 0
        for idx, calc in enumerate(sub_calcs):
            p_alloc = platform_allocs[idx]
            calc["platform_discount_allocated"] = p_alloc
            calc["customer_paid"] = (
                max(0, calc["net_after_store"] - p_alloc) + calc["shipping_fee"]
            )
            grand_total += calc["customer_paid"]

        # 8. Mutate inventory & voucher usage atomically
        if req.fulfillment_type == FulfillmentType.STANDARD:
            for pid, needed in required_qty_by_product.items():
                prod = prod_map[pid]
                assert prod.stock_quantity is not None
                prod.stock_quantity -= needed
                session.add(prod)

        for calc in sub_calcs:
            sv = calc["store_voucher"]
            if sv is not None:
                sv.used_count += 1
                session.add(sv)

        if platform_voucher is not None:
            platform_voucher.used_count += 1
            session.add(platform_voucher)

        # 9. Persist Order, SubOrders, OrderItems, OrderItemModifiers
        order = Order(
            customer_id=user.id,
            fulfillment_type=req.fulfillment_type,
            payment_method=req.payment_method,
            payment_status=PaymentStatus.UNPAID,
            payment_txn_ref=_generate_txn_ref(),
            platform_voucher_id=platform_voucher.id if platform_voucher else None,
            grand_total=grand_total,
            shipping_address_snapshot=shipping_snapshot,
        )
        session.add(order)
        session.flush()

        for calc in sub_calcs:
            sub_order = SubOrder(
                order_id=order.id,
                store_id=calc["store"].id,
                status=OrderStatus.PENDING,
                store_voucher_id=(
                    calc["store_voucher"].id if calc["store_voucher"] else None
                ),
                subtotal=calc["subtotal"],
                store_discount=calc["store_discount"],
                platform_discount_allocated=calc["platform_discount_allocated"],
                shipping_fee=calc["shipping_fee"],
                commission_rate_snapshot=calc["commission_rate"],
                customer_paid=calc["customer_paid"],
                platform_fee=calc["platform_fee"],
                merchant_payout=calc["merchant_payout"],
            )
            session.add(sub_order)
            session.flush()

            for ci, primary, second_half, selected_mods, unit_price in calc["lines"]:
                oi = OrderItem(
                    sub_order_id=sub_order.id,
                    product_id=primary.id,
                    second_half_product_id=second_half.id if second_half else None,
                    product_name_snapshot=primary.name,
                    second_half_name_snapshot=second_half.name if second_half else None,
                    unit_price_snapshot=unit_price,
                    quantity=ci.quantity,
                    line_total=unit_price * ci.quantity,
                )
                session.add(oi)
                session.flush()

                for mod in selected_mods:
                    oim = OrderItemModifier(
                        order_item_id=oi.id,
                        modifier_id=mod.id,
                        modifier_name_snapshot=mod.name,
                        price_delta_snapshot=mod.price_delta,
                    )
                    session.add(oim)

        # 10. Clear checked-out cart items
        session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
        session.commit()
        session.refresh(order)

        logger.info(
            "Order %s created (%s, grand_total=%d VND, dest=%s)",
            order.id,
            str(order.fulfillment_type),
            order.grand_total,
            redact_shipping_snapshot(shipping_snapshot),
        )
        return order
    except Exception:
        session.rollback()
        raise
