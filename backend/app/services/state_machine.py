import uuid
from datetime import timedelta

from fastapi import HTTPException, status
from sqlmodel import Session, col, select

from app.models.catalog import FulfillmentType, Product
from app.models.order import (
    Order,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    RefundRecord,
    SubOrder,
)
from app.models.store import Store
from app.models.user import User, UserRole, get_datetime_utc
from app.models.voucher import Voucher, VoucherUsage

ALLOWED_TRANSITIONS: dict[tuple[FulfillmentType, OrderStatus], set[OrderStatus]] = {
    # INSTANT pizza flow
    (FulfillmentType.INSTANT, OrderStatus.PENDING): {
        OrderStatus.PREPARING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.INSTANT, OrderStatus.PREPARING): {
        OrderStatus.DELIVERING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.INSTANT, OrderStatus.DELIVERING): {OrderStatus.COMPLETED},
    (FulfillmentType.INSTANT, OrderStatus.COMPLETED): set(),
    (FulfillmentType.INSTANT, OrderStatus.CANCELLED): set(),
    # STANDARD DIY / Ingredients flow
    (FulfillmentType.STANDARD, OrderStatus.PENDING): {
        OrderStatus.PACKING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.STANDARD, OrderStatus.PACKING): {
        OrderStatus.DELIVERING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.STANDARD, OrderStatus.DELIVERING): {OrderStatus.COMPLETED},
    (FulfillmentType.STANDARD, OrderStatus.COMPLETED): set(),
    (FulfillmentType.STANDARD, OrderStatus.CANCELLED): set(),
}

_PAID_STATUSES = {
    PaymentStatus.PAID,
    PaymentStatus.PARTIALLY_REFUNDED,
    PaymentStatus.REFUND_REQUIRED,
}


def ensure_order_paid_for_fulfillment(order: Order) -> None:
    """Block fulfilling/dispatching online-paid orders that are still UNPAID or FAILED."""
    if (
        order.payment_method != PaymentMethod.COD
        and PaymentStatus(order.payment_status) not in _PAID_STATUSES
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"Cannot fulfill {order.payment_method} order while payment status "
                f"is {order.payment_status}. Payment confirmation is required first."
            ),
        )


def restore_cancelled_sub_order_resources(
    session: Session,
    order: Order,
    sub_order: SubOrder,
) -> None:
    """Restore STANDARD inventory and store/platform voucher usage on cancellation.

    Caller must hold FOR UPDATE locks on parent Order and SubOrder.
    """
    if order.fulfillment_type == FulfillmentType.STANDARD:
        items = session.exec(
            select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
        ).all()
        qty_by_product: dict[uuid.UUID, int] = {}
        for item in items:
            qty_by_product[item.product_id] = (
                qty_by_product.get(item.product_id, 0) + item.quantity
            )
        for pid in sorted(qty_by_product.keys()):
            prod = session.exec(
                select(Product)
                .where(Product.id == pid)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).first()
            if prod and prod.stock_quantity is not None:
                prod.stock_quantity += qty_by_product[pid]
                session.add(prod)

    if sub_order.store_voucher_id is not None:
        sv = session.exec(
            select(Voucher)
            .where(Voucher.id == sub_order.store_voucher_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if sv and sv.used_count > 0:
            sv.used_count -= 1
            session.add(sv)
        store_usages = session.exec(
            select(VoucherUsage).where(
                VoucherUsage.voucher_id == sub_order.store_voucher_id,
                VoucherUsage.sub_order_id == sub_order.id,
                VoucherUsage.is_restored == False,  # noqa: E712
            )
        ).all()
        for usage in store_usages:
            usage.is_restored = True
            session.add(usage)

    # Refund platform voucher if all sub-orders in the parent order are now CANCELLED
    if order.platform_voucher_id is not None:
        sibling_statuses = session.exec(
            select(SubOrder.status).where(
                SubOrder.order_id == order.id,
                col(SubOrder.id) != sub_order.id,
            )
        ).all()
        if all(st == OrderStatus.CANCELLED for st in sibling_statuses):
            pv = session.exec(
                select(Voucher)
                .where(Voucher.id == order.platform_voucher_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).first()
            if pv and pv.used_count > 0:
                pv.used_count -= 1
                session.add(pv)
            plat_usages = session.exec(
                select(VoucherUsage).where(
                    VoucherUsage.voucher_id == order.platform_voucher_id,
                    VoucherUsage.order_id == order.id,
                    VoucherUsage.is_restored == False,  # noqa: E712
                )
            ).all()
            for usage in plat_usages:
                usage.is_restored = True
                session.add(usage)


def record_refund_for_cancelled_sub_order(
    session: Session,
    order: Order,
    sub_order: SubOrder,
    reason: str | None = None,
) -> None:
    """Create an auditable RefundRecord when a PAID online sub-order is cancelled."""
    if (
        order.payment_method == PaymentMethod.COD
        or PaymentStatus(order.payment_status) not in _PAID_STATUSES
    ):
        return
    refund_amt = max(0, int(sub_order.customer_paid))
    if refund_amt <= 0:
        return

    existing_refund = session.exec(
        select(RefundRecord).where(
            RefundRecord.order_id == order.id,
            RefundRecord.sub_order_id == sub_order.id,
        )
    ).first()
    if existing_refund:
        return

    session.add(
        RefundRecord(
            order_id=order.id,
            sub_order_id=sub_order.id,
            amount=refund_amt,
            reason=(reason or "Hoàn tiền do hủy đơn đã thanh toán")[:500],
            status="PENDING",
        )
    )
    order.refund_required_amount = min(
        order.grand_total,
        int(order.refund_required_amount) + refund_amt,
    )
    order.payment_status = (
        PaymentStatus.REFUND_REQUIRED
        if order.refund_required_amount >= order.grand_total
        else PaymentStatus.PARTIALLY_REFUNDED
    )
    session.add(order)


def cancel_order_for_payment_failure(
    session: Session,
    order: Order,
    reason: str,
) -> int:
    """Cancel all PENDING sub-orders and restore stock/vouchers on payment failure.

    Caller must hold FOR UPDATE lock on parent Order.
    """
    pending_subs = list(
        session.exec(
            select(SubOrder)
            .where(
                SubOrder.order_id == order.id,
                SubOrder.status == OrderStatus.PENDING,
            )
            .order_by(col(SubOrder.id).asc())
            .with_for_update()
            .execution_options(populate_existing=True)
        ).all()
    )
    now = get_datetime_utc()
    for so in pending_subs:
        so.status = OrderStatus.CANCELLED
        so.cancel_reason = reason[:500]
        so.updated_at = now
        session.add(so)
        restore_cancelled_sub_order_resources(session, order, so)
    return len(pending_subs)


def expire_unpaid_online_orders(session: Session, *, ttl_minutes: int = 15) -> int:
    """Cancel stale UNPAID VNPAY/MOCK orders older than ttl_minutes and release inventory."""
    cutoff = get_datetime_utc() - timedelta(minutes=ttl_minutes)
    stale_orders = list(
        session.exec(
            select(Order)
            .where(
                col(Order.payment_method).in_([PaymentMethod.VNPAY, PaymentMethod.MOCK]),
                Order.payment_status == PaymentStatus.UNPAID,
                col(Order.created_at) < cutoff,
            )
            .order_by(col(Order.id).asc())
            .with_for_update()
            .execution_options(populate_existing=True)
        ).all()
    )
    expired_count = 0
    for order in stale_orders:
        order.payment_status = PaymentStatus.FAILED
        session.add(order)
        cancel_order_for_payment_failure(
            session,
            order,
            reason=f"Tự động hủy do quá hạn thanh toán ({ttl_minutes} phút)",
        )
        expired_count += 1
    if expired_count > 0:
        session.commit()
    return expired_count


def maybe_settle_cod_order(
    session: Session,
    order: Order,
    current_sub_order: SubOrder,
) -> None:
    """Mark a COD Order as PAID once all sub-orders are terminal and >=1 is COMPLETED."""
    if (
        order.payment_method != PaymentMethod.COD
        or order.payment_status == PaymentStatus.PAID
    ):
        return

    sibling_statuses = list(
        session.exec(
            select(SubOrder.status).where(
                SubOrder.order_id == order.id,
                col(SubOrder.id) != current_sub_order.id,
            )
        ).all()
    )
    all_statuses = [OrderStatus(st) for st in sibling_statuses] + [
        OrderStatus(current_sub_order.status)
    ]
    terminal = {OrderStatus.COMPLETED, OrderStatus.CANCELLED}
    if all(st in terminal for st in all_statuses) and any(
        st == OrderStatus.COMPLETED for st in all_statuses
    ):
        order.payment_status = PaymentStatus.PAID
        session.add(order)


def transition_sub_order_status(
    session: Session,
    sub_order: SubOrder,
    target: OrderStatus,
    actor: User,
    *,
    cancel_reason: str | None = None,
) -> SubOrder:
    try:
        order = session.exec(
            select(Order)
            .where(Order.id == sub_order.order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not order:
            raise HTTPException(status_code=404, detail="Parent order not found")

        locked_sub_order = session.exec(
            select(SubOrder)
            .where(SubOrder.id == sub_order.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not locked_sub_order:
            raise HTTPException(status_code=404, detail="Sub-order not found")
        sub_order = locked_sub_order

        store = session.get(Store, sub_order.store_id)
        is_admin = actor.is_superuser or actor.role == UserRole.ADMIN
        is_merchant_owner = store is not None and store.owner_id == actor.id
        is_customer_owner = order.customer_id == actor.id

        if not (is_admin or is_merchant_owner or is_customer_owner):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to modify this sub-order",
            )

        if is_customer_owner and not (is_admin or is_merchant_owner):
            if target != OrderStatus.CANCELLED or sub_order.status != OrderStatus.PENDING:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="Customers can only cancel PENDING orders",
                )

        allowed = ALLOWED_TRANSITIONS.get(
            (FulfillmentType(order.fulfillment_type), OrderStatus(sub_order.status)), set()
        )
        if target not in allowed:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Invalid status transition from {sub_order.status} "
                    f"to {target.value} for {order.fulfillment_type} order"
                ),
            )

        # Block accepting/fulfilling unpaid online orders
        if target in {OrderStatus.PREPARING, OrderStatus.PACKING, OrderStatus.DELIVERING}:
            ensure_order_paid_for_fulfillment(order)

        sub_order.status = target
        if target == OrderStatus.CANCELLED and cancel_reason and cancel_reason.strip():
            sub_order.cancel_reason = cancel_reason.strip()[:500]
        sub_order.updated_at = get_datetime_utc()
        session.add(sub_order)

        if target == OrderStatus.CANCELLED:
            restore_cancelled_sub_order_resources(session, order, sub_order)
            record_refund_for_cancelled_sub_order(
                session, order, sub_order, reason=sub_order.cancel_reason
            )

        if target in {OrderStatus.COMPLETED, OrderStatus.CANCELLED}:
            maybe_settle_cod_order(session, order, sub_order)

        session.commit()
        session.refresh(sub_order)
        return sub_order
    except Exception:
        session.rollback()
        raise
