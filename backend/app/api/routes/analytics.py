import uuid
from datetime import UTC, date, datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func
from sqlalchemy import select as sa_select
from sqlmodel import SQLModel, col, select

from app.api.deps import MerchantStoreDep, SessionDep, require_roles
from app.models.bom import OrderIngredientDeduction
from app.models.enterprise import Ingredient
from app.models.order import OrderItem, OrderStatus, SubOrder
from app.models.store import Store
from app.models.user import User, UserRole

router = APIRouter(tags=["analytics"])
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


class PayoutLedgerRow(SQLModel):
    sub_order_id: uuid.UUID
    status: OrderStatus
    subtotal: int
    store_discount: int
    store_shipping_subsidy: int = 0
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
    total_store_shipping_subsidy: int = 0
    total_merchant_payout: int
    total_cogs: int = 0
    gross_margin_vnd: int = 0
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


class DailyRevenuePoint(SQLModel):
    date: str
    orders: int
    revenue: int


class TopProductMetric(SQLModel):
    product_id: uuid.UUID
    product_name: str
    quantity_sold: int
    revenue: int


class AdminDashboardPublic(SQLModel):
    gmv: int
    total_platform_fee: int
    total_platform_subsidy: int = 0
    total_store_shipping_subsidy: int = 0
    net_platform_revenue: int = 0
    total_merchant_payout: int
    total_cogs: int = 0
    gross_margin_vnd: int = 0
    reconciliation_diff: int
    total_sub_orders: int
    pending_sub_orders: int = 0
    processing_sub_orders: int = 0
    completed_sub_orders: int
    cancelled_sub_orders: int
    total_customers: int = 0
    cancellation_rate: float
    top_stores: list[TopStoreMetric] = []
    top_products: list[TopProductMetric] = []
    daily_revenue: list[DailyRevenuePoint] = []
    cancel_reasons: list[CancelReasonStat] = []


def _date_filters(
    date_from: date | None,
    date_to: date | None,
) -> list[Any]:
    """Convert Vietnam business dates (Asia/Ho_Chi_Minh) to UTC bounds for SQL filtering."""
    filters: list[Any] = []
    if date_from is not None:
        start_utc = datetime.combine(date_from, time.min, tzinfo=VN_TZ).astimezone(UTC)
        filters.append(col(SubOrder.created_at) >= start_utc)
    if date_to is not None:
        end_utc = datetime.combine(date_to, time.max, tzinfo=VN_TZ).astimezone(UTC)
        filters.append(col(SubOrder.created_at) <= end_utc)
    return filters


@router.get("/merchant/dashboard", response_model=MerchantDashboardPublic)
def get_merchant_dashboard(
    session: SessionDep,
    store: MerchantStoreDep,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
) -> Any:
    where_clauses: list[Any] = [
        col(SubOrder.store_id) == store.id,
        *_date_filters(date_from, date_to),
    ]
    is_completed = col(SubOrder.status) == OrderStatus.COMPLETED.value
    net_expr = case(
        (
            col(SubOrder.subtotal) - col(SubOrder.store_discount) > 0,
            col(SubOrder.subtotal) - col(SubOrder.store_discount),
        ),
        else_=0,
    )

    agg_row = session.execute(
        sa_select(
            func.count().label("total_orders"),
            func.coalesce(func.sum(case((is_completed, 1), else_=0)), 0).label("completed_orders"),
            func.coalesce(
                func.sum(case((col(SubOrder.status) == OrderStatus.CANCELLED.value, 1), else_=0)),
                0,
            ).label("cancelled_orders"),
            func.coalesce(
                func.sum(case((col(SubOrder.status) == OrderStatus.PENDING.value, 1), else_=0)),
                0,
            ).label("pending_orders"),
            func.coalesce(func.sum(case((is_completed, net_expr), else_=0)), 0).label("net_gmv"),
            func.coalesce(
                func.sum(case((is_completed, col(SubOrder.platform_fee)), else_=0)), 0
            ).label("total_platform_fee"),
            func.coalesce(
                func.sum(case((is_completed, col(SubOrder.store_shipping_subsidy)), else_=0)), 0
            ).label("total_store_shipping_subsidy"),
            func.coalesce(
                func.sum(case((is_completed, col(SubOrder.merchant_payout)), else_=0)), 0
            ).label("total_merchant_payout"),
        ).where(*where_clauses)
    ).one()

    total_orders = int(agg_row.total_orders)
    completed_orders = int(agg_row.completed_orders)
    cancelled_orders = int(agg_row.cancelled_orders)
    pending_orders = int(agg_row.pending_orders)
    net_gmv = int(agg_row.net_gmv)
    total_platform_fee = int(agg_row.total_platform_fee)
    total_store_ship_sub = int(agg_row.total_store_shipping_subsidy)
    total_merchant_payout = int(agg_row.total_merchant_payout)

    reconciliation_diff = net_gmv - (
        total_platform_fee + total_merchant_payout + total_store_ship_sub
    )
    cancellation_rate = (
        round(cancelled_orders / total_orders, 4) if total_orders > 0 else 0.0
    )

    recent_subs = session.exec(
        select(SubOrder)
        .where(*where_clauses)
        .order_by(col(SubOrder.created_at).desc())
        .limit(50)
    ).all()
    ledger = [
        PayoutLedgerRow(
            sub_order_id=so.id,
            status=OrderStatus(so.status),
            subtotal=so.subtotal,
            store_discount=so.store_discount,
            store_shipping_subsidy=so.store_shipping_subsidy,
            net_after_store_voucher=max(0, so.subtotal - so.store_discount),
            commission_rate_snapshot=so.commission_rate_snapshot,
            platform_fee=so.platform_fee,
            merchant_payout=so.merchant_payout,
            customer_paid=so.customer_paid,
            created_at=so.created_at,
        )
        for so in recent_subs
    ]

    return MerchantDashboardPublic(
        store_id=store.id,
        store_name=store.name,
        total_orders=total_orders,
        completed_orders=completed_orders,
        cancelled_orders=cancelled_orders,
        pending_orders=pending_orders,
        cancellation_rate=cancellation_rate,
        net_gmv=net_gmv,
        total_platform_fee=total_platform_fee,
        total_store_shipping_subsidy=total_store_ship_sub,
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
    where_clauses = _date_filters(date_from, date_to)
    is_completed = col(SubOrder.status) == OrderStatus.COMPLETED.value
    net_expr = case(
        (
            col(SubOrder.subtotal) - col(SubOrder.store_discount) > 0,
            col(SubOrder.subtotal) - col(SubOrder.store_discount),
        ),
        else_=0,
    )

    agg_stmt = sa_select(
        func.count().label("total_sub"),
        func.coalesce(func.sum(case((is_completed, 1), else_=0)), 0).label("completed_sub"),
        func.coalesce(
            func.sum(case((col(SubOrder.status) == OrderStatus.CANCELLED.value, 1), else_=0)), 0
        ).label("cancelled_sub"),
        func.coalesce(func.sum(case((is_completed, net_expr), else_=0)), 0).label("gmv"),
        func.coalesce(
            func.sum(case((is_completed, col(SubOrder.platform_fee)), else_=0)), 0
        ).label("total_platform_fee"),
        func.coalesce(
            func.sum(
                case(
                    (
                        is_completed,
                        col(SubOrder.platform_discount_allocated)
                        + col(SubOrder.platform_shipping_subsidy),
                    ),
                    else_=0,
                )
            ),
            0,
        ).label("total_platform_subsidy"),
        func.coalesce(
            func.sum(case((is_completed, col(SubOrder.store_shipping_subsidy)), else_=0)), 0
        ).label("total_store_shipping_subsidy"),
        func.coalesce(
            func.sum(case((is_completed, col(SubOrder.merchant_payout)), else_=0)), 0
        ).label("total_merchant_payout"),
    )
    if where_clauses:
        agg_stmt = agg_stmt.where(*where_clauses)
    agg = session.execute(agg_stmt).one()

    total_sub = int(agg.total_sub)
    completed_sub = int(agg.completed_sub)
    cancelled_sub = int(agg.cancelled_sub)
    gmv = int(agg.gmv)
    total_platform_fee = int(agg.total_platform_fee)
    total_platform_subsidy = int(agg.total_platform_subsidy)
    total_store_ship_sub = int(agg.total_store_shipping_subsidy)
    total_merchant_payout = int(agg.total_merchant_payout)
    net_platform_revenue = total_platform_fee - total_platform_subsidy
    reconciliation_diff = gmv - (
        total_platform_fee + total_merchant_payout + total_store_ship_sub
    )
    cancellation_rate = round(cancelled_sub / total_sub, 4) if total_sub > 0 else 0.0

    # SQL GROUP BY top 10 stores
    top_stmt = (
        sa_select(
            col(SubOrder.store_id).label("store_id"),
            col(Store.name).label("name"),
            func.count().label("completed_orders"),
            func.coalesce(func.sum(net_expr), 0).label("gmv"),
            func.coalesce(func.sum(col(SubOrder.platform_fee)), 0).label("platform_fee"),
            func.coalesce(func.sum(col(SubOrder.merchant_payout)), 0).label("merchant_payout"),
        )
        .join(Store, col(SubOrder.store_id) == col(Store.id))
        .where(is_completed, *where_clauses)
        .group_by(col(SubOrder.store_id), col(Store.name))
        .order_by(func.coalesce(func.sum(net_expr), 0).desc())
        .limit(10)
    )
    top_rows = session.execute(top_stmt).all()
    top_stores = [
        TopStoreMetric(
            store_id=row.store_id,
            store_name=row.name,
            completed_orders=int(row.completed_orders),
            gmv=int(row.gmv),
            platform_fee=int(row.platform_fee),
            merchant_payout=int(row.merchant_payout),
        )
        for row in top_rows
    ]

    # SQL GROUP BY cancel reasons (zero Python-side full scan)
    reason_expr = func.coalesce(
        func.nullif(func.trim(col(SubOrder.cancel_reason)), ""),
        "Không nêu lý do",
    ).label("reason")
    cancel_stmt = (
        sa_select(
            reason_expr,
            func.count().label("cnt"),
        )
        .where(
            col(SubOrder.status) == OrderStatus.CANCELLED.value,
            *where_clauses,
        )
        .group_by(reason_expr)
        .order_by(func.count().desc(), reason_expr.asc())
        .limit(20)
    )
    cancel_reasons = [
        CancelReasonStat(reason=str(row.reason), count=int(row.cnt))
        for row in session.execute(cancel_stmt).all()
    ]

    # Pending & processing counts
    pending_sub = int(
        session.exec(
            select(func.count())
            .select_from(SubOrder)
            .where(col(SubOrder.status) == OrderStatus.PENDING.value, *where_clauses)
        ).one()
    )
    processing_sub = int(
        session.exec(
            select(func.count())
            .select_from(SubOrder)
            .where(
                col(SubOrder.status).in_(
                    [
                        OrderStatus.PREPARING.value,
                        OrderStatus.PACKING.value,
                        OrderStatus.DISPATCHING.value,
                        OrderStatus.DELIVERING.value,
                    ]
                ),
                *where_clauses,
            )
        ).one()
    )

    total_customers = int(
        session.exec(
            select(func.count())
            .select_from(User)
            .where(User.role == UserRole.CUSTOMER, col(User.deleted_at).is_(None))
        ).one()
    )

    # Top selling products from COMPLETED order_items only (reconciled with GMV)
    top_prod_stmt: Any = (
        sa_select(
            col(OrderItem.product_id).label("product_id"),
            col(OrderItem.product_name_snapshot).label("product_name"),
            func.coalesce(func.sum(col(OrderItem.quantity)), 0).label("qty"),
            func.coalesce(func.sum(col(OrderItem.line_total)), 0).label("rev"),
        )
        .join(SubOrder, col(OrderItem.sub_order_id) == col(SubOrder.id))
        .where(col(SubOrder.status) == OrderStatus.COMPLETED.value, *where_clauses)
        .group_by(col(OrderItem.product_id), col(OrderItem.product_name_snapshot))
        .order_by(func.coalesce(func.sum(col(OrderItem.quantity)), 0).desc())
        .limit(8)
    )
    top_products = [
        TopProductMetric(
            product_id=row.product_id,
            product_name=str(row.product_name),
            quantity_sold=int(row.qty),
            revenue=int(row.rev),
        )
        for row in session.execute(top_prod_stmt).all()
    ]

    # Daily revenue chart points (most recent 30 Vietnam dates, COMPLETED orders only)
    day_expr = func.to_char(
        func.timezone("Asia/Ho_Chi_Minh", col(SubOrder.created_at)), "YYYY-MM-DD"
    ).label("day")
    daily_stmt = (
        sa_select(
            day_expr,
            func.coalesce(func.sum(case((is_completed, 1), else_=0)), 0).label("orders"),
            func.coalesce(func.sum(case((is_completed, net_expr), else_=0)), 0).label(
                "revenue"
            ),
        )
        .where(*where_clauses)
        .group_by(day_expr)
        .order_by(day_expr.desc())
        .limit(30)
    )
    daily_revenue = list(
        reversed(
            [
                DailyRevenuePoint(
                    date=str(row.day),
                    orders=int(row.orders),
                    revenue=int(row.revenue),
                )
                for row in session.execute(daily_stmt).all()
            ]
        )
    )

    # BOM COGS & Gross Margin across COMPLETED sub-orders
    cogs_stmt = (
        sa_select(
            func.coalesce(
                func.sum(
                    col(OrderIngredientDeduction.qty_deducted)
                    * col(Ingredient.cost_per_unit)
                ),
                0,
            )
        )
        .select_from(OrderIngredientDeduction)
        .join(SubOrder, col(OrderIngredientDeduction.sub_order_id) == col(SubOrder.id))
        .join(
            Ingredient,
            col(OrderIngredientDeduction.ingredient_id) == col(Ingredient.id),
        )
        .where(
            col(SubOrder.status) == OrderStatus.COMPLETED.value,
            col(OrderIngredientDeduction.status) == "DEDUCTED",
            *where_clauses,
        )
    )
    total_cogs = int(round(float(session.execute(cogs_stmt).scalar() or 0)))
    gross_margin_vnd = int(gmv) - total_cogs

    return AdminDashboardPublic(
        gmv=gmv,
        total_platform_fee=total_platform_fee,
        total_platform_subsidy=total_platform_subsidy,
        total_store_shipping_subsidy=total_store_ship_sub,
        net_platform_revenue=net_platform_revenue,
        total_merchant_payout=total_merchant_payout,
        total_cogs=total_cogs,
        gross_margin_vnd=gross_margin_vnd,
        reconciliation_diff=reconciliation_diff,
        total_sub_orders=total_sub,
        pending_sub_orders=pending_sub,
        processing_sub_orders=processing_sub,
        completed_sub_orders=completed_sub,
        cancelled_sub_orders=cancelled_sub,
        total_customers=total_customers,
        cancellation_rate=cancellation_rate,
        top_stores=top_stores,
        top_products=top_products,
        daily_revenue=daily_revenue,
        cancel_reasons=cancel_reasons,
    )
