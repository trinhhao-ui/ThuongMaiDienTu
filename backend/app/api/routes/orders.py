import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, col, select

from app.api.deps import CurrentUser, MerchantStoreDep, SessionDep, require_roles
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
    SubOrder,
    SubOrderPublic,
    SubOrdersPublic,
    SubOrderStatusUpdate,
)
from app.models.store import Store
from app.models.user import UserRole
from app.services.checkout_service import execute_checkout
from app.services.state_machine import transition_sub_order_status

router = APIRouter(tags=["orders"])


def _build_sub_order_public(session: Session, sub_order: SubOrder) -> SubOrderPublic:
    store = session.get(Store, sub_order.store_id)
    order = session.get(Order, sub_order.order_id)
    items = session.exec(
        select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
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

    items_public = [
        OrderItemPublic(
            id=i.id,
            product_id=i.product_id,
            second_half_product_id=i.second_half_product_id,
            product_name_snapshot=i.product_name_snapshot,
            second_half_name_snapshot=i.second_half_name_snapshot,
            unit_price_snapshot=i.unit_price_snapshot,
            quantity=i.quantity,
            line_total=i.line_total,
            modifiers=mods_by_item[i.id],
        )
        for i in items
    ]
    return SubOrderPublic(
        id=sub_order.id,
        order_id=sub_order.order_id,
        store_id=sub_order.store_id,
        store_name=store.name if store else "",
        fulfillment_type=order.fulfillment_type if order else None,
        status=sub_order.status,
        subtotal=sub_order.subtotal,
        store_discount=sub_order.store_discount,
        platform_discount_allocated=sub_order.platform_discount_allocated,
        shipping_fee=sub_order.shipping_fee,
        commission_rate_snapshot=sub_order.commission_rate_snapshot,
        customer_paid=sub_order.customer_paid,
        platform_fee=sub_order.platform_fee,
        merchant_payout=sub_order.merchant_payout,
        created_at=sub_order.created_at,
        updated_at=sub_order.updated_at,
        items=items_public,
    )


def _build_order_public(session: Session, order: Order) -> OrderPublic:
    sub_orders = session.exec(
        select(SubOrder)
        .where(SubOrder.order_id == order.id)
        .order_by(col(SubOrder.created_at).asc())
    ).all()
    return OrderPublic(
        id=order.id,
        customer_id=order.customer_id,
        fulfillment_type=order.fulfillment_type,
        payment_method=order.payment_method,
        payment_status=order.payment_status,
        payment_txn_ref=order.payment_txn_ref,
        grand_total=order.grand_total,
        shipping_address_snapshot=order.shipping_address_snapshot,
        created_at=order.created_at,
        sub_orders=[_build_sub_order_public(session, so) for so in sub_orders],
    )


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
) -> Any:
    order = execute_checkout(session, current_user, req)
    return _build_order_public(session, order)


@router.get("/orders", response_model=OrdersPublic)
def list_my_orders(
    session: SessionDep,
    current_user: CurrentUser,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    orders = session.exec(
        select(Order)
        .where(Order.customer_id == current_user.id)
        .order_by(col(Order.created_at).desc())
    ).all()
    data = [_build_order_public(session, o) for o in orders[skip : skip + limit]]
    return OrdersPublic(data=data, count=len(orders))


@router.get("/orders/{order_id}", response_model=OrderPublic)
def get_my_order(
    order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    order = session.get(Order, order_id)
    is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
    if not order or (order.customer_id != current_user.id and not is_admin):
        raise HTTPException(status_code=404, detail="Order not found")
    return _build_order_public(session, order)


@router.post("/orders/sub-orders/{sub_order_id}/cancel", response_model=SubOrderPublic)
def customer_cancel_sub_order(
    sub_order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    updated = transition_sub_order_status(
        session, sub_order, OrderStatus.CANCELLED, current_user
    )
    return _build_sub_order_public(session, updated)


# --- Merchant Sub-Order Endpoints ---
@router.get("/merchant/sub-orders", response_model=SubOrdersPublic)
def merchant_list_sub_orders(
    session: SessionDep,
    store: MerchantStoreDep,
    status_filter: OrderStatus | None = Query(default=None, alias="status"),
) -> Any:
    stmt = select(SubOrder).where(SubOrder.store_id == store.id)
    if status_filter is not None:
        stmt = stmt.where(SubOrder.status == status_filter)
    stmt = stmt.order_by(col(SubOrder.created_at).desc())
    sub_orders = session.exec(stmt).all()
    data = [_build_sub_order_public(session, so) for so in sub_orders]
    return SubOrdersPublic(data=data, count=len(data))


@router.patch("/merchant/sub-orders/{sub_order_id}/status", response_model=SubOrderPublic)
def merchant_update_sub_order_status(
    sub_order_id: uuid.UUID,
    body: SubOrderStatusUpdate,
    session: SessionDep,
    store: MerchantStoreDep,
    current_user: CurrentUser,
) -> Any:
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order or sub_order.store_id != store.id:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    updated = transition_sub_order_status(session, sub_order, body.status, current_user)
    return _build_sub_order_public(session, updated)


# --- Admin Order Overview ---
@router.get(
    "/admin/orders",
    response_model=OrdersPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_orders(
    session: SessionDep,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    orders = session.exec(
        select(Order).order_by(col(Order.created_at).desc())
    ).all()
    data = [_build_order_public(session, o) for o in orders[skip : skip + limit]]
    return OrdersPublic(data=data, count=len(orders))
