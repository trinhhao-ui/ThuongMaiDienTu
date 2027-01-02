import uuid
from datetime import datetime, timedelta

from fastapi import HTTPException, status
from sqlmodel import Session, col, select

from app.models.catalog import FulfillmentType, Product
from app.models.enterprise import Driver, FlashSale, LoyaltyTransaction, Notification
from app.models.order import (
    Order,
    OrderItem,
    OrderStatus,
    OrderStatusHistory,
    PaymentMethod,
    PaymentStatus,
    RefundRecord,
    RefundStatus,
    SubOrder,
    TrackerStage,
)
from app.models.shipping import CarrierStatus, Shipment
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
        OrderStatus.DISPATCHING,
        OrderStatus.DELIVERING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.INSTANT, OrderStatus.DISPATCHING): {
        OrderStatus.DELIVERING,
        OrderStatus.PREPARING,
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
        OrderStatus.DISPATCHING,
        OrderStatus.DELIVERING,
        OrderStatus.CANCELLED,
    },
    (FulfillmentType.STANDARD, OrderStatus.DISPATCHING): {
        OrderStatus.DELIVERING,
        OrderStatus.PACKING,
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
                f"Không thể xác nhận đơn thanh toán {order.payment_method} khi chưa thanh toán "
                f"(trạng thái: {order.payment_status}). Vui lòng chờ khách hoàn tất thanh toán trước."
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
    items = session.exec(
        select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
    ).all()
    qty_by_product: dict[uuid.UUID, int] = {}
    for item in items:
        qty_by_product[item.product_id] = (
            qty_by_product.get(item.product_id, 0) + item.quantity
        )

    if order.fulfillment_type == FulfillmentType.STANDARD:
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

    # Restore Flash Sale sold_count quota & Product.sold_count
    now = get_datetime_utc()
    for item in items:
        prod_ref = session.get(Product, item.product_id)
        if prod_ref is not None and (prod_ref.sold_count or 0) > 0:
            prod_ref.sold_count = max(0, (prod_ref.sold_count or 0) - item.quantity)
            session.add(prod_ref)

        if item.flash_sale_id is not None:
            exact_fs = session.exec(
                select(FlashSale)
                .where(FlashSale.id == item.flash_sale_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).first()
            if exact_fs is not None and exact_fs.sold_count > 0:
                exact_fs.sold_count = max(0, exact_fs.sold_count - item.quantity)
                session.add(exact_fs)
            continue

        if item.second_half_product_id is not None or item.custom_config:
            continue
        if prod_ref is None or item.unit_price_snapshot >= prod_ref.base_price:
            continue
        active_fs = session.exec(
            select(FlashSale)
            .where(
                FlashSale.product_id == item.product_id,
                col(FlashSale.starts_at) <= order.created_at,
                col(FlashSale.ends_at) >= now - timedelta(days=7),
                col(FlashSale.sold_count) > 0,
            )
            .order_by(col(FlashSale.id).asc())
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if active_fs is not None:
            active_fs.sold_count = max(0, active_fs.sold_count - item.quantity)
            session.add(active_fs)

    if sub_order.store_voucher_id is not None:
        sv = session.exec(
            select(Voucher)
            .where(Voucher.id == sub_order.store_voucher_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if sv and sv.restore_on_cancel:
            if sv.used_count > 0:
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

    # Refund platform & shipping vouchers if all sub-orders in the parent order are now CANCELLED
    voucher_ids_to_restore = [
        vid
        for vid in (order.platform_voucher_id, order.shipping_voucher_id)
        if vid is not None
    ]
    if voucher_ids_to_restore:
        sibling_statuses = session.exec(
            select(SubOrder.status).where(
                SubOrder.order_id == order.id,
                col(SubOrder.id) != sub_order.id,
            )
        ).all()
        if all(st == OrderStatus.CANCELLED for st in sibling_statuses):
            for vid in sorted(set(voucher_ids_to_restore)):
                pv = session.exec(
                    select(Voucher)
                    .where(Voucher.id == vid)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                ).first()
                if pv and pv.restore_on_cancel:
                    if pv.used_count > 0:
                        pv.used_count -= 1
                        session.add(pv)
                    plat_usages = session.exec(
                        select(VoucherUsage).where(
                            VoucherUsage.voucher_id == vid,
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
            status=RefundStatus.PENDING,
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
    session.add(
        Notification(
            user_id=order.customer_id,
            title=f"Đã tạo yêu cầu hoàn tiền · {order.payment_txn_ref}",
            message=(
                f"Đơn hàng {order.payment_txn_ref} đã hủy sau khi thanh toán. "
                f"Hệ thống đã ghi nhận yêu cầu hoàn {refund_amt:,}đ để Admin xử lý."
            ),
            notif_type="REFUND",
            link_url="/orders",
        )
    )


def release_driver_for_sub_order(
    session: Session,
    sub_order_id: uuid.UUID,
    *,
    increment_completed: bool = False,
) -> None:
    """Release any internal branch driver currently assigned to this sub-order."""
    assigned_drivers = list(
        session.exec(
            select(Driver).where(Driver.active_sub_order_id == sub_order_id)
        ).all()
    )
    for drv in assigned_drivers:
        drv.active_sub_order_id = None
        if drv.status == "BUSY":
            drv.status = "AVAILABLE"
        if increment_completed:
            drv.completed_deliveries = (drv.completed_deliveries or 0) + 1
        session.add(drv)


def apply_sub_order_completed_effects(
    session: Session,
    order: Order,
    sub_order: SubOrder,
    *,
    actor_id: uuid.UUID | None,
    note: str | None = None,
    now: datetime | None = None,
) -> None:
    """Shared completion side-effects for both manual transitions and 3PL DELIVERED webhooks."""
    ts = now or get_datetime_utc()
    sub_order.status = OrderStatus.COMPLETED
    sub_order.tracker_stage = TrackerStage.COMPLETED.value
    sub_order.updated_at = ts
    session.add(sub_order)

    session.add(
        OrderStatusHistory(
            sub_order_id=sub_order.id,
            status=OrderStatus.COMPLETED.value,
            tracker_stage=TrackerStage.COMPLETED.value,
            note=(note or TRACKER_STAGE_LABELS[TrackerStage.COMPLETED])[:500],
            changed_by_id=actor_id,
            created_at=ts,
        )
    )
    maybe_settle_cod_order(session, order, sub_order)
    release_driver_for_sub_order(session, sub_order.id, increment_completed=True)

    # Auto-award Loyalty Points (1 pt / 10,000 VND; 0 pts for 0 VND orders to prevent farming)
    earned_pts = int(sub_order.customer_paid) // 10_000
    cust = session.get(User, order.customer_id)
    if cust is not None:
        if earned_pts > 0:
            cust.loyalty_points = (cust.loyalty_points or 0) + earned_pts
            session.add(cust)
            session.add(
                LoyaltyTransaction(
                    user_id=cust.id,
                    order_id=order.id,
                    points_delta=earned_pts,
                    reason=f"Tích điểm hoàn thành đơn {order.payment_txn_ref}",
                )
            )
            session.add(
                Notification(
                    user_id=cust.id,
                    title=f"Đơn {order.payment_txn_ref} giao thành công! (+{earned_pts} điểm)",
                    message=f"Cảm ơn bạn đã đặt hàng tại UnoPizza. Bạn vừa nhận được +{earned_pts} điểm thành viên!",
                    notif_type="LOYALTY",
                    link_url="/loyalty",
                )
            )

        # Referral reward: grant +100 pts once to referrer when referred user completes their FIRST order
        if cust.referred_by_id is not None and cust.referred_by_id != cust.id:
            referral_reason_tag = f"REFERRAL_FIRST_ORDER:{cust.id}"
            already_rewarded = session.exec(
                select(LoyaltyTransaction.id).where(
                    LoyaltyTransaction.user_id == cust.referred_by_id,
                    col(LoyaltyTransaction.reason).contains(referral_reason_tag),
                )
            ).first()
            if already_rewarded is None:
                referrer = session.get(User, cust.referred_by_id)
                if referrer is not None and referrer.is_active:
                    referrer.loyalty_points = (referrer.loyalty_points or 0) + 100
                    session.add(referrer)
                    session.add(
                        LoyaltyTransaction(
                            user_id=referrer.id,
                            order_id=order.id,
                            points_delta=100,
                            reason=f"Thưởng giới thiệu bạn mới hoàn thành đơn đầu ({referral_reason_tag})",
                        )
                    )
                    session.add(
                        Notification(
                            user_id=referrer.id,
                            title="Bạn nhận được +100 điểm giới thiệu!",
                            message=(
                                f"Người bạn {cust.full_name or cust.email} vừa hoàn thành đơn hàng đầu tiên. "
                                "UnoPizza đã cộng +100 điểm vào ví Loyalty của bạn!"
                            ),
                            notif_type="LOYALTY",
                            link_url="/loyalty",
                        )
                    )


def apply_sub_order_cancelled_effects(
    session: Session,
    order: Order,
    sub_order: SubOrder,
    *,
    actor_id: uuid.UUID | None,
    was_already_preparing: bool,
    cancel_reason: str | None = None,
    note: str | None = None,
    now: datetime | None = None,
) -> None:
    """Shared cancellation side-effects for both manual transitions and 3PL CANCELLED webhooks."""
    from app.services.bom_service import handle_bom_on_cancel

    ts = now or get_datetime_utc()
    handle_bom_on_cancel(
        session,
        sub_order,
        actor_id=actor_id,
        was_already_preparing=was_already_preparing,
    )
    sub_order.status = OrderStatus.CANCELLED
    sub_order.tracker_stage = TrackerStage.CANCELLED.value
    if cancel_reason and cancel_reason.strip():
        sub_order.cancel_reason = cancel_reason.strip()[:500]
    sub_order.updated_at = ts
    session.add(sub_order)

    history_note = (
        note.strip()[:500]
        if note and note.strip()
        else (sub_order.cancel_reason or TRACKER_STAGE_LABELS[TrackerStage.CANCELLED])
    )
    session.add(
        OrderStatusHistory(
            sub_order_id=sub_order.id,
            status=OrderStatus.CANCELLED.value,
            tracker_stage=TrackerStage.CANCELLED.value,
            note=history_note,
            changed_by_id=actor_id,
            created_at=ts,
        )
    )
    restore_cancelled_sub_order_resources(session, order, sub_order)
    record_refund_for_cancelled_sub_order(
        session, order, sub_order, reason=sub_order.cancel_reason
    )
    maybe_settle_cod_order(session, order, sub_order)
    release_driver_for_sub_order(session, sub_order.id, increment_completed=False)


def reconcile_cancelled_sub_orders_on_payment(
    session: Session,
    order: Order,
    *,
    late_reason: str,
) -> PaymentStatus:
    """Reconcile any sub-orders cancelled while UNPAID once online payment confirms.

    Caller must hold FOR UPDATE lock on parent Order.
    """
    subs = list(
        session.exec(
            select(SubOrder)
            .where(SubOrder.order_id == order.id)
            .order_by(col(SubOrder.id).asc())
        ).all()
    )
    cancelled_subs = [
        so for so in subs if str(so.status) == OrderStatus.CANCELLED.value
    ]

    if not cancelled_subs:
        order.payment_status = PaymentStatus.PAID
        session.add(order)
        return PaymentStatus.PAID

    if subs and len(cancelled_subs) == len(subs):
        existing_full = session.exec(
            select(RefundRecord).where(
                RefundRecord.order_id == order.id,
                col(RefundRecord.sub_order_id).is_(None),
            )
        ).first()
        if not existing_full and order.grand_total > 0:
            session.add(
                RefundRecord(
                    order_id=order.id,
                    sub_order_id=None,
                    amount=order.grand_total,
                    reason=late_reason[:500],
                    status=RefundStatus.PENDING,
                )
            )
        order.refund_required_amount = order.grand_total
        order.payment_status = PaymentStatus.REFUND_REQUIRED
        session.add(order)
        return PaymentStatus.REFUND_REQUIRED

    added_refund = 0
    for so in cancelled_subs:
        refund_amt = max(0, int(so.customer_paid))
        if refund_amt <= 0:
            continue
        existing_sub_refund = session.exec(
            select(RefundRecord).where(
                RefundRecord.order_id == order.id,
                RefundRecord.sub_order_id == so.id,
            )
        ).first()
        if existing_sub_refund:
            continue
        session.add(
            RefundRecord(
                order_id=order.id,
                sub_order_id=so.id,
                amount=refund_amt,
                reason=(
                    f"{late_reason} (gian hàng đã hủy: {so.cancel_reason or 'không rõ lý do'})"
                )[:500],
                status=RefundStatus.PENDING,
            )
        )
        added_refund += refund_amt

    if added_refund > 0:
        order.refund_required_amount = min(
            order.grand_total,
            int(order.refund_required_amount) + added_refund,
        )
    final_status = (
        PaymentStatus.REFUND_REQUIRED
        if order.refund_required_amount >= order.grand_total and order.grand_total > 0
        else PaymentStatus.PARTIALLY_REFUNDED
    )
    order.payment_status = final_status
    session.add(order)
    return final_status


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
        so.tracker_stage = TrackerStage.CANCELLED.value
        so.cancel_reason = reason[:500]
        so.updated_at = now
        session.add(so)
        session.add(
            OrderStatusHistory(
                sub_order_id=so.id,
                status=OrderStatus.CANCELLED.value,
                tracker_stage=TrackerStage.CANCELLED.value,
                note=reason[:500],
                changed_by_id=None,
                created_at=now,
            )
        )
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


TRACKER_STAGE_ORDER: dict[TrackerStage, int] = {
    TrackerStage.PENDING: 0,
    TrackerStage.CONFIRMED: 1,
    TrackerStage.PREPPING: 2,
    TrackerStage.MAKING: 3,
    TrackerStage.BAKING: 4,
    TrackerStage.READY: 5,
    TrackerStage.DELIVERING: 6,
    TrackerStage.COMPLETED: 7,
    TrackerStage.CANCELLED: 99,
}

TRACKER_STAGE_LABELS: dict[TrackerStage, str] = {
    TrackerStage.PENDING: "Chờ xác nhận",
    TrackerStage.CONFIRMED: "Đã xác nhận đơn hàng",
    TrackerStage.PREPPING: "Đang chuẩn bị nguyên liệu",
    TrackerStage.MAKING: "Đang nhào bột & làm bánh",
    TrackerStage.BAKING: "Đang nướng bánh trong lò",
    TrackerStage.READY: "Bánh đã hoàn thành, sẵn sàng giao/nhận",
    TrackerStage.DELIVERING: "Đang giao hàng đến bạn",
    TrackerStage.COMPLETED: "Đã giao thành công",
    TrackerStage.CANCELLED: "Đơn hàng đã hủy",
}


def map_tracker_stage_to_status(
    stage: TrackerStage, fulfillment_type: FulfillmentType
) -> OrderStatus:
    if stage == TrackerStage.PENDING:
        return OrderStatus.PENDING
    if stage in {
        TrackerStage.CONFIRMED,
        TrackerStage.PREPPING,
        TrackerStage.MAKING,
        TrackerStage.BAKING,
        TrackerStage.READY,
    }:
        return (
            OrderStatus.PREPARING
            if fulfillment_type == FulfillmentType.INSTANT
            else OrderStatus.PACKING
        )
    if stage == TrackerStage.DELIVERING:
        return OrderStatus.DELIVERING
    if stage == TrackerStage.COMPLETED:
        return OrderStatus.COMPLETED
    return OrderStatus.CANCELLED


def default_tracker_stage_for_status(target: OrderStatus) -> TrackerStage:
    if target == OrderStatus.PENDING:
        return TrackerStage.PENDING
    if target in {OrderStatus.PREPARING, OrderStatus.PACKING}:
        return TrackerStage.CONFIRMED
    if target == OrderStatus.DISPATCHING:
        return TrackerStage.READY
    if target == OrderStatus.DELIVERING:
        return TrackerStage.DELIVERING
    if target == OrderStatus.COMPLETED:
        return TrackerStage.COMPLETED
    return TrackerStage.CANCELLED


def transition_sub_order_status(
    session: Session,
    sub_order: SubOrder,
    target: OrderStatus | None,
    actor: User,
    *,
    tracker_stage: TrackerStage | None = None,
    note: str | None = None,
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

        if tracker_stage is not None and target is None:
            target = map_tracker_stage_to_status(
                tracker_stage, FulfillmentType(order.fulfillment_type)
            )
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Either status or tracker_stage must be provided",
            )
        resolved_stage = tracker_stage or default_tracker_stage_for_status(target)

        store = session.get(Store, sub_order.store_id)
        is_admin = actor.is_superuser or actor.role == UserRole.ADMIN
        is_branch_manager = (
            actor.role == UserRole.STORE_MANAGER
            and actor.managed_store_id is not None
            and actor.managed_store_id == sub_order.store_id
        )
        is_branch_staff = (
            actor.role == UserRole.STAFF
            and actor.managed_store_id is not None
            and actor.managed_store_id == sub_order.store_id
        )
        is_merchant_owner = store is not None and store.owner_id == actor.id
        is_staff = is_branch_manager or is_branch_staff
        is_customer_owner = order.customer_id == actor.id

        if not (is_admin or is_staff or is_merchant_owner or is_customer_owner):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to modify this sub-order",
            )

        # STAFF cannot cancel already-paid online orders (refund approval requires STORE_MANAGER or ADMIN)
        if (
            is_branch_staff
            and not (is_admin or is_branch_manager or is_merchant_owner)
            and target == OrderStatus.CANCELLED
            and order.payment_method != PaymentMethod.COD
            and order.payment_status
            in {PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED}
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Nhân viên không có quyền hủy đơn online đã thanh toán. Vui lòng báo Quản lý chi nhánh hoặc Admin.",
            )

        if is_customer_owner and not (is_admin or is_staff or is_merchant_owner):
            if target != OrderStatus.CANCELLED or sub_order.status != OrderStatus.PENDING:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="Customers can only cancel PENDING orders",
                )

        allowed = ALLOWED_TRANSITIONS.get(
            (FulfillmentType(order.fulfillment_type), OrderStatus(sub_order.status)), set()
        )
        # Allow advancing granular kitchen stages within PREPARING/PACKING
        same_kitchen_progression = (
            target == OrderStatus(sub_order.status)
            and target in {OrderStatus.PREPARING, OrderStatus.PACKING}
            and tracker_stage is not None
            and TRACKER_STAGE_ORDER.get(resolved_stage, -1)
            > TRACKER_STAGE_ORDER.get(
                TrackerStage(sub_order.tracker_stage or "PENDING"), -1
            )
        )
        # Allow PICKUP orders to complete directly from READY/PREPARING/PACKING
        allow_pickup_complete = (
            order.delivery_mode == "PICKUP"
            and target == OrderStatus.COMPLETED
            and OrderStatus(sub_order.status) in {OrderStatus.PREPARING, OrderStatus.PACKING}
            and (is_admin or is_staff or is_merchant_owner)
        )
        allow_failed_delivery_cancel = False
        if (
            OrderStatus(sub_order.status) == OrderStatus.DELIVERING
            and target == OrderStatus.CANCELLED
            and (is_admin or is_staff or is_merchant_owner)
        ):
            shipment = session.exec(
                select(Shipment).where(Shipment.sub_order_id == sub_order.id)
            ).first()
            if (
                shipment is not None
                and CarrierStatus(shipment.carrier_status)
                == CarrierStatus.DELIVERY_FAILED
            ):
                allow_failed_delivery_cancel = True
                shipment.carrier_status = CarrierStatus.CANCELLED
                shipment.updated_at = get_datetime_utc()
                session.add(shipment)

        if (
            target not in allowed
            and not same_kitchen_progression
            and not allow_pickup_complete
            and not allow_failed_delivery_cancel
        ):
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

        previous_status = OrderStatus(sub_order.status)

        # Atomic transactional BOM deduction/wastage under Order & SubOrder FOR UPDATE locks
        from app.services.bom_service import deduct_bom_for_sub_order

        now = get_datetime_utc()
        if target == OrderStatus.PREPARING:
            deduct_bom_for_sub_order(session, sub_order, actor_id=actor.id)

        if target == OrderStatus.COMPLETED:
            apply_sub_order_completed_effects(
                session,
                order,
                sub_order,
                actor_id=actor.id,
                note=note,
                now=now,
            )
        elif target == OrderStatus.CANCELLED:
            was_already_prep = previous_status in {
                OrderStatus.PREPARING,
                OrderStatus.PACKING,
                OrderStatus.DISPATCHING,
                OrderStatus.DELIVERING,
            }
            apply_sub_order_cancelled_effects(
                session,
                order,
                sub_order,
                actor_id=actor.id,
                was_already_preparing=was_already_prep,
                cancel_reason=cancel_reason,
                note=note,
                now=now,
            )
        else:
            sub_order.status = target
            sub_order.tracker_stage = resolved_stage.value
            sub_order.updated_at = now
            session.add(sub_order)

            history_note = (
                note.strip()[:500]
                if note and note.strip()
                else TRACKER_STAGE_LABELS.get(resolved_stage, resolved_stage.value)
            )
            session.add(
                OrderStatusHistory(
                    sub_order_id=sub_order.id,
                    status=target.value,
                    tracker_stage=resolved_stage.value,
                    note=history_note,
                    changed_by_id=actor.id,
                    created_at=now,
                )
            )

        session.commit()
        session.refresh(sub_order)
        return sub_order
    except Exception:
        session.rollback()
        raise
