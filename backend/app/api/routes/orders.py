import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlmodel import Session, col, func, select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    CurrentUser,
    MerchantStoreDep,
    SessionDep,
    require_customer_role,
    require_roles,
    resolve_scoped_store_id,
)
from app.models.cart import CartItemAdd, CartType, CustomPizzaCartRequest
from app.models.catalog import FulfillmentType, Modifier, Product
from app.models.order import (
    CheckoutRequest,
    Order,
    OrderItem,
    OrderItemModifier,
    OrderItemModifierPublic,
    OrderItemPublic,
    OrderPublic,
    OrdersPublic,
    OrderStatus,
    OrderStatusHistory,
    OrderStatusHistoryPublic,
    PaymentMethod,
    PaymentStatus,
    ReorderResponse,
    SubOrder,
    SubOrderCancelRequest,
    SubOrderPublic,
    SubOrdersPublic,
    SubOrderStatusUpdate,
)
from app.models.review import Review
from app.models.shipping import Shipment, ShipmentPublic
from app.models.store import Store, StoreStatus
from app.models.user import UserRole
from app.services.cart_service import (
    add_custom_pizza_to_cart,
    add_item_to_cart,
    build_cart_public,
    get_or_create_cart,
)
from app.services.checkout_service import execute_checkout
from app.services.state_machine import (
    expire_unpaid_online_orders,
    transition_sub_order_status,
)

router = APIRouter(tags=["orders"])


def _build_sub_orders_public_batch(
    session: Session,
    sub_orders: list[SubOrder],
    *,
    orders_map: dict[uuid.UUID, Order] | None = None,
) -> list[SubOrderPublic]:
    """Batch-load related Store, Order, Items, Modifiers, Shipments, and Reviews (0 N+1)."""
    if not sub_orders:
        return []

    sub_ids = [so.id for so in sub_orders]
    store_ids = list({so.store_id for so in sub_orders})
    stores = session.exec(select(Store).where(col(Store.id).in_(store_ids))).all()
    store_map = {s.id: s for s in stores}

    if orders_map is None:
        order_ids = list({so.order_id for so in sub_orders})
        orders = session.exec(select(Order).where(col(Order.id).in_(order_ids))).all()
        orders_map = {o.id: o for o in orders}

    items = session.exec(
        select(OrderItem).where(col(OrderItem.sub_order_id).in_(sub_ids))
    ).all()
    item_ids = [i.id for i in items]
    mods = (
        session.exec(
            select(OrderItemModifier).where(
                col(OrderItemModifier.order_item_id).in_(item_ids)
            )
        ).all()
        if item_ids
        else []
    )
    mods_by_item: dict[uuid.UUID, list[OrderItemModifierPublic]] = {
        i.id: [] for i in items
    }
    for m in mods:
        mods_by_item[m.order_item_id].append(OrderItemModifierPublic.model_validate(m))

    items_by_sub: dict[uuid.UUID, list[OrderItemPublic]] = {sid: [] for sid in sub_ids}
    for i in items:
        items_by_sub[i.sub_order_id].append(
            OrderItemPublic(
                id=i.id,
                product_id=i.product_id,
                second_half_product_id=i.second_half_product_id,
                product_name_snapshot=i.product_name_snapshot,
                second_half_name_snapshot=i.second_half_name_snapshot,
                unit_price_snapshot=i.unit_price_snapshot,
                quantity=i.quantity,
                line_total=i.line_total,
                note=i.note,
                custom_config=i.custom_config,
                modifiers=mods_by_item[i.id],
            )
        )

    shipments = session.exec(
        select(Shipment).where(col(Shipment.sub_order_id).in_(sub_ids))
    ).all()
    ship_by_sub = {s.sub_order_id: ShipmentPublic.model_validate(s) for s in shipments}

    histories = session.exec(
        select(OrderStatusHistory)
        .where(col(OrderStatusHistory.sub_order_id).in_(sub_ids))
        .order_by(col(OrderStatusHistory.created_at).asc())
    ).all()
    history_by_sub: dict[uuid.UUID, list[OrderStatusHistoryPublic]] = {
        sid: [] for sid in sub_ids
    }
    for h in histories:
        history_by_sub[h.sub_order_id].append(
            OrderStatusHistoryPublic.model_validate(h)
        )

    reviewed_ids = set(
        session.exec(
            select(Review.sub_order_id).where(col(Review.sub_order_id).in_(sub_ids))
        ).all()
    )

    result: list[SubOrderPublic] = []
    for so in sub_orders:
        store = store_map.get(so.store_id)
        order = orders_map.get(so.order_id)
        result.append(
            SubOrderPublic(
                id=so.id,
                order_id=so.order_id,
                store_id=so.store_id,
                store_name=store.name if store else "",
                fulfillment_type=order.fulfillment_type if order else None,
                payment_method=PaymentMethod(order.payment_method) if order else None,
                payment_status=PaymentStatus(order.payment_status) if order else None,
                shipping_address_snapshot=(
                    order.shipping_address_snapshot if order else {}
                ),
                has_reviewed=so.id in reviewed_ids,
                status=so.status,
                tracker_stage=so.tracker_stage,
                subtotal=so.subtotal,
                store_discount=so.store_discount,
                platform_discount_allocated=so.platform_discount_allocated,
                original_shipping_fee=so.original_shipping_fee,
                store_shipping_subsidy=so.store_shipping_subsidy,
                platform_shipping_subsidy=so.platform_shipping_subsidy,
                shipping_fee=so.shipping_fee,
                commission_rate_snapshot=so.commission_rate_snapshot,
                customer_paid=so.customer_paid,
                platform_fee=so.platform_fee,
                merchant_payout=so.merchant_payout,
                cancel_reason=so.cancel_reason,
                created_at=so.created_at,
                updated_at=so.updated_at,
                items=items_by_sub[so.id],
                shipment=ship_by_sub.get(so.id),
                status_history=history_by_sub[so.id],
            )
        )
    return result


def _build_sub_order_public(session: Session, sub_order: SubOrder) -> SubOrderPublic:
    return _build_sub_orders_public_batch(session, [sub_order])[0]


def _build_orders_public_batch(session: Session, orders: list[Order]) -> list[OrderPublic]:
    if not orders:
        return []
    order_ids = [o.id for o in orders]
    orders_map = {o.id: o for o in orders}
    sub_orders = list(
        session.exec(
            select(SubOrder)
            .where(col(SubOrder.order_id).in_(order_ids))
            .order_by(col(SubOrder.created_at).asc())
        ).all()
    )
    subs_public = _build_sub_orders_public_batch(
        session, sub_orders, orders_map=orders_map
    )
    subs_by_order: dict[uuid.UUID, list[SubOrderPublic]] = {oid: [] for oid in order_ids}
    for sp in subs_public:
        subs_by_order[sp.order_id].append(sp)

    order_store_ids = list({o.store_id for o in orders if o.store_id is not None})
    order_store_map = (
        {
            s.id: s
            for s in session.exec(
                select(Store).where(col(Store.id).in_(order_store_ids))
            ).all()
        }
        if order_store_ids
        else {}
    )

    return [
        OrderPublic(
            id=o.id,
            customer_id=o.customer_id,
            store_id=o.store_id,
            store_name=order_store_map[o.store_id].name
            if o.store_id and o.store_id in order_store_map
            else None,
            store_address=order_store_map[o.store_id].address
            if o.store_id and o.store_id in order_store_map
            else None,
            fulfillment_type=o.fulfillment_type,
            payment_method=o.payment_method,
            payment_status=o.payment_status,
            payment_txn_ref=o.payment_txn_ref,
            delivery_mode=o.delivery_mode,
            scheduled_at=o.scheduled_at,
            customer_note=o.customer_note,
            grand_total=o.grand_total,
            refund_required_amount=o.refund_required_amount,
            shipping_address_snapshot=o.shipping_address_snapshot,
            created_at=o.created_at,
            sub_orders=subs_by_order[o.id],
        )
        for o in orders
    ]


def _build_order_public(session: Session, order: Order) -> OrderPublic:
    return _build_orders_public_batch(session, [order])[0]


# --- Customer Order Endpoints ---
@router.post(
    "/orders/checkout",
    response_model=OrderPublic,
    status_code=status.HTTP_201_CREATED,
)
def checkout_cart(
    req: CheckoutRequest,
    session: SessionDep,
    current_user: CurrentUser,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> Any:
    require_customer_role(current_user)
    order = execute_checkout(
        session, current_user, req, idempotency_key=idempotency_key
    )
    return _build_order_public(session, order)


@router.get("/orders", response_model=OrdersPublic)
def list_my_orders(
    session: SessionDep,
    current_user: CurrentUser,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    total = session.exec(
        select(func.count())
        .select_from(Order)
        .where(Order.customer_id == current_user.id)
    ).one()
    orders = list(
        session.exec(
            select(Order)
            .where(Order.customer_id == current_user.id)
            .order_by(col(Order.created_at).desc())
            .offset(skip)
            .limit(limit)
        ).all()
    )
    return OrdersPublic(data=_build_orders_public_batch(session, orders), count=total)


@router.get("/orders/track/{order_code}", response_model=OrderPublic)
def track_order_by_code(
    order_code: str,
    session: SessionDep,
) -> Any:
    """Public order tracking by order code (payment_txn_ref), with PII redacted."""
    clean_code = order_code.strip().upper()
    order = session.exec(
        select(Order).where(func.upper(Order.payment_txn_ref) == clean_code)
    ).first()
    if not order:
        raise HTTPException(status_code=404, detail="Không tìm thấy mã đơn hàng")
    pub = _build_order_public(session, order)
    # Redact sensitive PII for unauthenticated tracking (NĐ 13/2023/NĐ-CP)
    safe_snap = {
        "district": pub.shipping_address_snapshot.get("district", ""),
        "city": pub.shipping_address_snapshot.get("city", "TP.HCM"),
    }
    pub.shipping_address_snapshot = safe_snap
    pub.customer_note = None
    for so in pub.sub_orders:
        so.shipping_address_snapshot = safe_snap
        if so.shipment is not None:
            if so.shipment.driver_phone:
                digits = "".join(ch for ch in so.shipment.driver_phone if ch.isdigit())
                so.shipment.driver_phone = (
                    f"{digits[:3]}****{digits[-2:]}" if len(digits) >= 6 else "***"
                )
            if so.shipment.driver_name:
                parts = so.shipment.driver_name.strip().split()
                so.shipment.driver_name = f"{parts[0]} ***" if parts else "Tài xế"
    return pub


@router.get("/orders/{order_id}", response_model=OrderPublic)
def get_my_order(
    order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    order = session.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
    is_branch_ops_owner = False
    if (
        not is_admin
        and current_user.role in {UserRole.STORE_MANAGER, UserRole.STAFF}
    ):
        scoped_sid = resolve_scoped_store_id(current_user)
        if scoped_sid is not None:
            has_branch_sub = session.exec(
                select(SubOrder.id).where(
                    SubOrder.order_id == order.id,
                    SubOrder.store_id == scoped_sid,
                )
            ).first()
            is_branch_ops_owner = has_branch_sub is not None
    if order.customer_id != current_user.id and not (
        is_admin or is_branch_ops_owner
    ):
        raise HTTPException(status_code=404, detail="Order not found")
    return _build_order_public(session, order)


@router.post("/orders/sub-orders/{sub_order_id}/cancel", response_model=SubOrderPublic)
def customer_cancel_sub_order(
    sub_order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
    body: SubOrderCancelRequest | None = None,
) -> Any:
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    updated = transition_sub_order_status(
        session,
        sub_order,
        OrderStatus.CANCELLED,
        current_user,
        cancel_reason=body.cancel_reason if body else None,
    )
    return _build_sub_order_public(session, updated)


@router.post("/orders/sub-orders/{sub_order_id}/reorder", response_model=ReorderResponse)
def reorder_sub_order(
    sub_order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    require_customer_role(current_user)
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    order = session.get(Order, sub_order.order_id)
    if not order or order.customer_id != current_user.id:
        raise HTTPException(status_code=404, detail="Sub-order not found")

    store = session.get(Store, sub_order.store_id)
    cart_type = (
        CartType.INSTANT
        if order.fulfillment_type == FulfillmentType.INSTANT
        else CartType.STANDARD
    )

    items = session.exec(
        select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
    ).all()
    if not store or store.status != StoreStatus.APPROVED:
        cart = get_or_create_cart(session, current_user.id, cart_type)
        return ReorderResponse(
            cart_type=cart_type,
            added_count=0,
            skipped_items=[i.product_name_snapshot for i in items],
            cart=build_cart_public(session, cart),
        )

    added_count = 0
    skipped_items: list[str] = []

    for item in items:
        prod = session.get(Product, item.product_id)
        if not prod or not prod.is_active:
            skipped_items.append(f"{item.product_name_snapshot} (ngừng bán)")
            continue
        if prod.fulfillment_type == FulfillmentType.STANDARD and (
            prod.stock_quantity is None or prod.stock_quantity < item.quantity
        ):
            skipped_items.append(f"{item.product_name_snapshot} (hết hàng)")
            continue
        if item.second_half_product_id is not None:
            second = session.get(Product, item.second_half_product_id)
            if not second or not second.is_active:
                skipped_items.append(
                    f"{item.product_name_snapshot} / ½ {item.second_half_name_snapshot or ''} (ngừng bán)"
                )
                continue

        # Handle custom Builder Pizza items cleanly via custom_config
        if item.custom_config and item.custom_config.get("is_custom_builder"):
            raw_ings = item.custom_config.get("ingredients") or []
            ing_ids: list[uuid.UUID] = []
            for entry in raw_ings:
                raw_id = entry.get("id") if isinstance(entry, dict) else None
                if raw_id:
                    try:
                        ing_ids.append(uuid.UUID(str(raw_id)))
                    except ValueError:
                        pass
            if not ing_ids:
                skipped_items.append(f"{item.product_name_snapshot} (tùy chọn không hợp lệ)")
                continue
            raw_size = str(item.custom_config.get("size", "M")).upper()
            size_val: Literal["S", "M", "L"] = (
                "S" if raw_size == "S" else "L" if raw_size == "L" else "M"
            )
            try:
                add_custom_pizza_to_cart(
                    session,
                    current_user.id,
                    CustomPizzaCartRequest(
                        store_id=sub_order.store_id,
                        size=size_val,
                        ingredient_ids=ing_ids,
                        pizza_name=str(item.custom_config.get("pizza_name") or "Pizza Tự Tạo"),
                        quantity=item.quantity,
                        note=item.note,
                        replace_cart=(added_count == 0),
                    ),
                )
                added_count += 1
            except HTTPException:
                skipped_items.append(f"{item.product_name_snapshot} (không khả dụng)")
            continue

        saved_mods = session.exec(
            select(OrderItemModifier).where(OrderItemModifier.order_item_id == item.id)
        ).all()
        valid_mod_ids: list[uuid.UUID] = []
        mods_ok = True
        for sm in saved_mods:
            if sm.modifier_id is None:
                mods_ok = False
                break
            mod = session.get(Modifier, sm.modifier_id)
            if not mod or not mod.is_available:
                mods_ok = False
                break
            valid_mod_ids.append(mod.id)

        if not mods_ok:
            skipped_items.append(f"{item.product_name_snapshot} (tùy chọn đã thay đổi)")
            continue

        try:
            add_item_to_cart(
                session,
                current_user.id,
                CartItemAdd(
                    product_id=item.product_id,
                    store_id=sub_order.store_id,
                    second_half_product_id=item.second_half_product_id,
                    quantity=item.quantity,
                    selected_modifier_ids=valid_mod_ids,
                    note=item.note,
                    replace_cart=(added_count == 0),
                ),
            )
            added_count += 1
        except HTTPException:
            skipped_items.append(f"{item.product_name_snapshot} (không khả dụng)")

    cart = get_or_create_cart(session, current_user.id, cart_type)
    return ReorderResponse(
        cart_type=cart_type,
        added_count=added_count,
        skipped_items=skipped_items,
        cart=build_cart_public(session, cart),
    )


# --- Merchant Sub-Order Endpoints ---
@router.get("/merchant/sub-orders", response_model=SubOrdersPublic)
def merchant_list_sub_orders(
    session: SessionDep,
    store: MerchantStoreDep,
    status_filter: OrderStatus | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
) -> Any:
    base_where = [SubOrder.store_id == store.id]
    if status_filter is not None:
        base_where.append(SubOrder.status == status_filter)
    total = session.exec(
        select(func.count()).select_from(SubOrder).where(*base_where)
    ).one()
    sub_orders = list(
        session.exec(
            select(SubOrder)
            .where(*base_where)
            .order_by(col(SubOrder.created_at).desc())
            .offset(skip)
            .limit(limit)
        ).all()
    )
    return SubOrdersPublic(
        data=_build_sub_orders_public_batch(session, sub_orders),
        count=total,
    )


@router.patch("/merchant/sub-orders/{sub_order_id}/status", response_model=SubOrderPublic)
def merchant_update_sub_order_status(
    sub_order_id: uuid.UUID,
    body: SubOrderStatusUpdate,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    current_user: CurrentUser,
) -> Any:
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order or sub_order.store_id != store.id:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    updated = transition_sub_order_status(
        session,
        sub_order,
        body.status,
        current_user,
        tracker_stage=body.tracker_stage,
        note=body.note,
        cancel_reason=body.cancel_reason,
    )
    return _build_sub_order_public(session, updated)


# --- Admin & Operations Order Overview ---
_OPS_ORDER_ROLES = (
    UserRole.ADMIN,
    UserRole.STAFF,
    UserRole.STORE_MANAGER,
)


@router.get(
    "/admin/orders",
    response_model=OrdersPublic,
    dependencies=[Depends(require_roles(*_OPS_ORDER_ROLES))],
)
def admin_list_orders(
    session: SessionDep,
    current_user: CurrentUser,
    q: str | None = Query(default=None, description="Search by order code"),
    status_filter: OrderStatus | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    stmt = select(Order)
    if scoped_store_id is not None:
        scoped_order_ids = select(SubOrder.order_id).where(
            SubOrder.store_id == scoped_store_id
        )
        stmt = stmt.where(col(Order.id).in_(scoped_order_ids))
    if q and q.strip():
        like_pat = f"%{q.strip()}%"
        stmt = stmt.where(col(Order.payment_txn_ref).ilike(like_pat))
    if status_filter is not None:
        sub_order_ids = select(SubOrder.order_id).where(SubOrder.status == status_filter)
        if scoped_store_id is not None:
            sub_order_ids = sub_order_ids.where(SubOrder.store_id == scoped_store_id)
        stmt = stmt.where(col(Order.id).in_(sub_order_ids))

    all_matching = list(session.exec(stmt.order_by(col(Order.created_at).desc())).all())
    total = len(all_matching)
    page = all_matching[skip : skip + limit]
    return OrdersPublic(data=_build_orders_public_batch(session, page), count=total)


@router.patch(
    "/admin/sub-orders/{sub_order_id}/status",
    response_model=SubOrderPublic,
    dependencies=[Depends(require_roles(*_OPS_ORDER_ROLES))],
)
def staff_update_sub_order_status(
    sub_order_id: uuid.UUID,
    body: SubOrderStatusUpdate,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    if scoped_store_id is not None and sub_order.store_id != scoped_store_id:
        raise HTTPException(
            status_code=403,
            detail="STORE_MANAGER chỉ được phép thao tác đơn hàng thuộc chi nhánh mình quản lý.",
        )

    updated = transition_sub_order_status(
        session,
        sub_order,
        body.status,
        current_user,
        tracker_stage=body.tracker_stage,
        note=body.note,
        cancel_reason=body.cancel_reason,
    )
    return _build_sub_order_public(session, updated)


@router.post(
    "/admin/orders/expire-unpaid",
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_expire_unpaid_orders(
    session: SessionDep,
    ttl_minutes: int = Query(default=15, ge=1, le=1440),
) -> dict[str, int]:
    expired = expire_unpaid_online_orders(session, ttl_minutes=ttl_minutes)
    return {"expired_count": expired}
