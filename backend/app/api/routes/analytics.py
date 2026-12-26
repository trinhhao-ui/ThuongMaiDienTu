import uuid
from datetime import UTC, date, datetime, time
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlmodel import SQLModel, col, select

from app.api.deps import MerchantStoreDep, SessionDep, require_roles
from app.models.order import OrderStatus, SubOrder
from app.models.store import Store
from app.models.user import UserRole

router = APIRouter(tags=["analytics"])


class PayoutLedgerRow(SQLModel):
    sub_order_id: uuid.UUID
    status: OrderStatus
    subtotal: int
    store_discount: int
    net_after_store_voucher: int
    commission_rate_snapshot: float
    platform_fee: int
    merchant_payout: int
    customer_paid: int
    created_at: datetime


class MerchantDashboardPublic(SQLModel):
    store_id: uuid.UUID
    store_name: str
    total_orders: int
    completed_orders: int
    cancelled_orders: int
    pending_orders: int
    cancellation_rate: float
    net_gmv: int
    total_platform_fee: int
    total_merchant_payout: int
    reconciliation_diff: int
    recent_ledger: list[PayoutLedgerRow] = []


class TopStoreMetric(SQLModel):
    store_id: uuid.UUID
    store_name: str
    completed_orders: int
    gmv: int
    platform_fee: int
    merchant_payout: int


class CancelReasonStat(SQLModel):
    reason: str
    count: int


class AdminDashboardPublic(SQLModel):
    gmv: int
    total_platform_fee: int
    total_merchant_payout: int
    reconciliation_diff: int
    total_sub_orders: int
    completed_sub_orders: int
    cancelled_sub_orders: int
    cancellation_rate: float
    top_stores: list[TopStoreMetric] = []
    cancel_reasons: list[CancelReasonStat] = []


def _apply_date_range(
    stmt: Any,
    date_from: date | None,
    date_to: date | None,
) -> Any:
    if date_from is not None:
        start_dt = datetime.combine(date_from, time.min, tzinfo=UTC)
        stmt = stmt.where(col(SubOrder.created_at) >= start_dt)
    if date_to is not None:
        end_dt = datetime.combine(date_to, time.max, tzinfo=UTC)
        stmt = stmt.where(col(SubOrder.created_at) <= end_dt)
    return stmt


@router.get("/merchant/dashboard", response_model=MerchantDashboardPublic)
def get_merchant_dashboard(
    session: SessionDep,
    store: MerchantStoreDep,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
) -> Any:
    stmt = select(SubOrder).where(SubOrder.store_id == store.id)
    stmt = _apply_date_range(stmt, date_from, date_to)
    stmt = stmt.order_by(col(SubOrder.created_at).desc())
    sub_orders = session.exec(stmt).all()

    total_orders = len(sub_orders)
    completed = [so for so in sub_orders if str(so.status) == OrderStatus.COMPLETED.value]
    cancelled = [so for so in sub_orders if str(so.status) == OrderStatus.CANCELLED.value]
    pending = [so for so in sub_orders if str(so.status) == OrderStatus.PENDING.value]

    net_gmv = sum(max(0, so.subtotal - so.store_discount) for so in completed)
    total_platform_fee = sum(so.platform_fee for so in completed)
    total_merchant_payout = sum(so.merchant_payout for so in completed)
    reconciliation_diff = net_gmv - (total_platform_fee + total_merchant_payout)
    cancellation_rate = round(len(cancelled) / total_orders, 4) if total_orders > 0 else 0.0

    ledger = [
        PayoutLedgerRow(
            sub_order_id=so.id,
            status=OrderStatus(so.status),
            subtotal=so.subtotal,
            store_discount=so.store_discount,
            net_after_store_voucher=max(0, so.subtotal - so.store_discount),
            commission_rate_snapshot=so.commission_rate_snapshot,
            platform_fee=so.platform_fee,
            merchant_payout=so.merchant_payout,
            customer_paid=so.customer_paid,
            created_at=so.created_at,
        )
        for so in sub_orders[:50]
    ]

    return MerchantDashboardPublic(
        store_id=store.id,
        store_name=store.name,
        total_orders=total_orders,
        completed_orders=len(completed),
        cancelled_orders=len(cancelled),
        pending_orders=len(pending),
        cancellation_rate=cancellation_rate,
        net_gmv=net_gmv,
        total_platform_fee=total_platform_fee,
        total_merchant_payout=total_merchant_payout,
        reconciliation_diff=reconciliation_diff,
        recent_ledger=ledger,
    )


@router.get(
    "/admin/dashboard",
    response_model=AdminDashboardPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def get_admin_dashboard(
    session: SessionDep,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
) -> Any:
    stmt = select(SubOrder)
    stmt = _apply_date_range(stmt, date_from, date_to)
    sub_orders = session.exec(stmt).all()

    total_sub = len(sub_orders)
    completed = [so for so in sub_orders if str(so.status) == OrderStatus.COMPLETED.value]
    cancelled = [so for so in sub_orders if str(so.status) == OrderStatus.CANCELLED.value]

    gmv = sum(max(0, so.subtotal - so.store_discount) for so in completed)
    total_platform_fee = sum(so.platform_fee for so in completed)
    total_merchant_payout = sum(so.merchant_payout for so in completed)
    reconciliation_diff = gmv - (total_platform_fee + total_merchant_payout)
    cancellation_rate = round(len(cancelled) / total_sub, 4) if total_sub > 0 else 0.0

    # Aggregate top stores
    store_ids = list({so.store_id for so in completed})
    stores = (
        session.exec(select(Store).where(col(Store.id).in_(store_ids))).all()
        if store_ids
        else []
    )
    store_names = {s.id: s.name for s in stores}

    agg: dict[uuid.UUID, dict[str, int]] = {}
    for so in completed:
        bucket = agg.setdefault(
            so.store_id, {"completed_orders": 0, "gmv": 0, "platform_fee": 0, "merchant_payout": 0}
        )
        bucket["completed_orders"] += 1
        bucket["gmv"] += max(0, so.subtotal - so.store_discount)
        bucket["platform_fee"] += so.platform_fee
        bucket["merchant_payout"] += so.merchant_payout

    top_stores = sorted(
        [
            TopStoreMetric(
                store_id=sid,
                store_name=store_names.get(sid, "Unknown"),
                completed_orders=vals["completed_orders"],
                gmv=vals["gmv"],
                platform_fee=vals["platform_fee"],
                merchant_payout=vals["merchant_payout"],
            )
            for sid, vals in agg.items()
        ],
        key=lambda m: m.gmv,
        reverse=True,
    )[:10]

    reason_counts: dict[str, int] = {}
    for so in cancelled:
        label = (so.cancel_reason or "").strip() or "Không nêu lý do"
        reason_counts[label] = reason_counts.get(label, 0) + 1

    cancel_reasons = sorted(
        [CancelReasonStat(reason=r, count=c) for r, c in reason_counts.items()],
        key=lambda item: (-item.count, item.reason),
    )

    return AdminDashboardPublic(
        gmv=gmv,
        total_platform_fee=total_platform_fee,
        total_merchant_payout=total_merchant_payout,
        reconciliation_diff=reconciliation_diff,
        total_sub_orders=total_sub,
        completed_sub_orders=len(completed),
        cancelled_sub_orders=len(cancelled),
        cancellation_rate=cancellation_rate,
        top_stores=top_stores,
        cancel_reasons=cancel_reasons,
    )
