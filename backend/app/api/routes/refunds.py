"""Admin refund ledger management endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, col, func, select

from app.api.deps import CurrentUser, SessionDep, require_roles
from app.models.enterprise import Notification
from app.models.order import (
    Order,
    PaymentStatus,
    RefundRecord,
    RefundRecordPublic,
    RefundRecordResolveRequest,
    RefundRecordsPublic,
    RefundStatus,
)
from app.models.user import UserRole, get_datetime_utc

router = APIRouter(tags=["refunds"])


def _to_refund_public(
    record: RefundRecord, order: Order | None
) -> RefundRecordPublic:
    return RefundRecordPublic(
        id=record.id,
        order_id=record.order_id,
        sub_order_id=record.sub_order_id,
        payment_txn_ref=order.payment_txn_ref if order else "",
        order_payment_status=PaymentStatus(order.payment_status) if order else None,
        amount=record.amount,
        reason=record.reason,
        status=RefundStatus(record.status),
        resolved_at=record.resolved_at,
        resolved_by_id=record.resolved_by_id,
        resolution_note=record.resolution_note,
        created_at=record.created_at,
    )


def _sync_order_refund_state(session: Session, order: Order) -> None:
    """Recompute order.refund_required_amount and order.payment_status from RefundRecords."""
    all_records = list(
        session.exec(
            select(RefundRecord).where(RefundRecord.order_id == order.id)
        ).all()
    )
    pending_total = sum(
        r.amount for r in all_records if str(r.status) == RefundStatus.PENDING.value
    )
    completed_total = sum(
        r.amount for r in all_records if str(r.status) == RefundStatus.COMPLETED.value
    )
    order.refund_required_amount = min(order.grand_total, pending_total)

    if pending_total > 0:
        order.payment_status = (
            PaymentStatus.REFUND_REQUIRED
            if pending_total >= order.grand_total and order.grand_total > 0
            else PaymentStatus.PARTIALLY_REFUNDED
        )
    elif completed_total >= order.grand_total and order.grand_total > 0:
        order.payment_status = PaymentStatus.REFUNDED
    elif completed_total > 0:
        order.payment_status = PaymentStatus.PARTIALLY_REFUNDED
    else:
        order.payment_status = PaymentStatus.PAID
    session.add(order)


@router.get(
    "/admin/refunds",
    response_model=RefundRecordsPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_refunds(
    session: SessionDep,
    status_filter: RefundStatus | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    where_clauses: list[Any] = []
    if status_filter is not None:
        where_clauses.append(col(RefundRecord.status) == status_filter.value)

    count_stmt = select(func.count()).select_from(RefundRecord)
    list_stmt = (
        select(RefundRecord)
        .order_by(col(RefundRecord.created_at).desc())
        .offset(skip)
        .limit(limit)
    )
    if where_clauses:
        count_stmt = count_stmt.where(*where_clauses)
        list_stmt = list_stmt.where(*where_clauses)

    total = session.exec(count_stmt).one()
    records = list(session.exec(list_stmt).all())
    order_ids = list({r.order_id for r in records})
    orders_map = (
        {
            o.id: o
            for o in session.exec(
                select(Order).where(col(Order.id).in_(order_ids))
            ).all()
        }
        if order_ids
        else {}
    )
    return RefundRecordsPublic(
        data=[_to_refund_public(r, orders_map.get(r.order_id)) for r in records],
        count=total,
    )


@router.patch(
    "/admin/refunds/{refund_id}",
    response_model=RefundRecordPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_resolve_refund(
    refund_id: uuid.UUID,
    body: RefundRecordResolveRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    if body.status not in {RefundStatus.COMPLETED, RefundStatus.REJECTED}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resolution status must be COMPLETED or REJECTED",
        )

    probe = session.get(RefundRecord, refund_id)
    if not probe:
        raise HTTPException(status_code=404, detail="Refund record not found")

    # Lock parent Order -> RefundRecord deterministically
    order = session.exec(
        select(Order)
        .where(Order.id == probe.order_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not order:
        raise HTTPException(status_code=404, detail="Parent order not found")

    record = session.exec(
        select(RefundRecord)
        .where(RefundRecord.id == refund_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not record:
        raise HTTPException(status_code=404, detail="Refund record not found")

    if str(record.status) != RefundStatus.PENDING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Refund record is already {record.status}",
        )

    record.status = body.status
    record.resolved_at = get_datetime_utc()
    record.resolved_by_id = current_user.id
    if body.resolution_note and body.resolution_note.strip():
        record.resolution_note = body.resolution_note.strip()[:500]
    session.add(record)
    session.flush()

    _sync_order_refund_state(session, order)
    is_approved = body.status == RefundStatus.COMPLETED
    session.add(
        Notification(
            user_id=order.customer_id,
            title=(
                f"Hoàn tiền thành công · {order.payment_txn_ref}"
                if is_approved
                else f"Yêu cầu hoàn tiền bị từ chối · {order.payment_txn_ref}"
            ),
            message=(
                f"Yêu cầu hoàn {record.amount:,}đ cho đơn {order.payment_txn_ref} đã được Admin xác nhận hoàn tất."
                if is_approved
                else f"Yêu cầu hoàn {record.amount:,}đ cho đơn {order.payment_txn_ref} đã bị từ chối. "
                f"Lý do: {record.resolution_note or 'Không đủ điều kiện hoàn tiền'}."
            ),
            notif_type="REFUND",
            link_url="/orders",
        )
    )
    session.commit()
    session.refresh(record)
    session.refresh(order)
    return _to_refund_public(record, order)
