"""Customer Engagement APIs: Loyalty Points & Tiers, In-App Notifications, Support & Complaint Tickets."""

import re
import secrets
import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import col, func, select

from app.api.deps import (
    CurrentUser,
    OptionalCurrentUser,
    SessionDep,
    require_customer_role,
    require_roles,
    resolve_scoped_store_id,
)
from app.models.enterprise import (
    LoyaltyRedeemRequest,
    LoyaltyRedeemResponse,
    LoyaltySummaryPublic,
    LoyaltyTransaction,
    Notification,
    NotificationsPublic,
    SupportTicket,
    SupportTicketCreate,
    SupportTicketResolve,
    SupportTicketsPublic,
)
from app.models.order import Order, OrderStatus, SubOrder
from app.models.store import Store
from app.models.user import Message, User, UserRole, get_datetime_utc
from app.models.voucher import DiscountType, Voucher, VoucherScope

router = APIRouter(tags=["engagement"])


def _compute_tier(total_spend: int) -> tuple[str, str, int | None]:
    if total_spend >= 5_000_000:
        return ("DIAMOND", "Thành viên Kim Cương", None)
    if total_spend >= 2_000_000:
        return ("GOLD", "Thành viên Vàng", 5_000_000)
    if total_spend >= 500_000:
        return ("SILVER", "Thành viên Bạc", 2_000_000)
    return ("NEW", "Thành viên Mới", 500_000)


# --- Loyalty Points, Tiers & Referral ---
@router.get("/loyalty/me", response_model=LoyaltySummaryPublic)
def get_my_loyalty(session: SessionDep, current_user: CurrentUser) -> Any:
    user = session.get(User, current_user.id)
    assert user is not None
    if not user.referral_code:
        user.referral_code = f"UNO-{secrets.token_hex(3).upper()}"
        session.add(user)
        session.commit()
        session.refresh(user)

    # Real SQL calculation of completed order spend
    completed_spend = int(
        session.exec(
            select(func.coalesce(func.sum(col(SubOrder.customer_paid)), 0))
            .join(Order, col(SubOrder.order_id) == col(Order.id))
            .where(
                Order.customer_id == user.id,
                SubOrder.status == OrderStatus.COMPLETED,
            )
        ).one()
    )
    completed_count = int(
        session.exec(
            select(func.count())
            .select_from(SubOrder)
            .join(Order, col(SubOrder.order_id) == col(Order.id))
            .where(
                Order.customer_id == user.id,
                SubOrder.status == OrderStatus.COMPLETED,
            )
        ).one()
    )
    tier, tier_label, next_spend = _compute_tier(completed_spend)
    txns = list(
        session.exec(
            select(LoyaltyTransaction)
            .where(LoyaltyTransaction.user_id == user.id)
            .order_by(col(LoyaltyTransaction.created_at).desc())
            .limit(30)
        ).all()
    )
    return LoyaltySummaryPublic(
        points_balance=user.loyalty_points,
        total_completed_spend=completed_spend,
        completed_orders_count=completed_count,
        tier=tier,
        tier_label=tier_label,
        next_tier_spend=next_spend,
        referral_code=user.referral_code,
        transactions=txns,
    )


@router.post("/loyalty/redeem", response_model=LoyaltyRedeemResponse)
def redeem_loyalty_points(
    body: LoyaltyRedeemRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    """Atomically redeem loyalty points (100 points = 10,000 VND) into a real personal Voucher."""
    require_customer_role(current_user)
    user = session.exec(
        select(User)
        .where(User.id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.loyalty_points < body.points_to_redeem:
        raise HTTPException(
            status_code=400,
            detail=f"Không đủ điểm thưởng (hiện có {user.loyalty_points} điểm)",
        )

    discount_vnd = body.points_to_redeem * 100
    code = f"LOYAL{secrets.token_hex(3).upper()}"
    now = get_datetime_utc()

    user.loyalty_points -= body.points_to_redeem
    session.add(user)
    session.add(
        LoyaltyTransaction(
            user_id=user.id,
            points_delta=-body.points_to_redeem,
            reason=f"Đổi {body.points_to_redeem} điểm lấy voucher {code} (-{discount_vnd:,}đ)",
        )
    )
    session.add(
        Voucher(
            code=code,
            name=f"Voucher đổi điểm (-{discount_vnd:,}đ)",
            scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.FIXED,
            discount_value=discount_vnd,
            min_order_amount=discount_vnd * 2,
            usage_limit=1,
            max_uses_per_user=1,
            valid_from=now - timedelta(minutes=1),
            valid_to=now + timedelta(days=30),
            is_active=True,
            target_audience="SPECIFIC_USER",
            voucher_source="LOYALTY",
            assigned_user_id=user.id,
        )
    )
    session.add(
        Notification(
            user_id=user.id,
            title="Đổi điểm thưởng thành công!",
            message=f"Bạn đã đổi {body.points_to_redeem} điểm lấy mã giảm giá {code} trị giá {discount_vnd:,}đ (hạn 30 ngày).",
            notif_type="LOYALTY",
            link_url="/checkout",
        )
    )
    session.commit()
    return LoyaltyRedeemResponse(
        voucher_code=code,
        discount_amount=discount_vnd,
        remaining_points=user.loyalty_points,
    )


# --- In-App Notifications ---
@router.get("/notifications", response_model=NotificationsPublic)
def list_my_notifications(session: SessionDep, current_user: CurrentUser) -> Any:
    items = list(
        session.exec(
            select(Notification)
            .where(Notification.user_id == current_user.id)
            .order_by(col(Notification.created_at).desc())
            .limit(40)
        ).all()
    )
    unread = sum(1 for n in items if not n.is_read)
    return NotificationsPublic(data=items, unread_count=unread, count=len(items))


@router.patch("/notifications/{notif_id}/read", response_model=Message)
def mark_notification_read(
    notif_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    notif = session.get(Notification, notif_id)
    if not notif or notif.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    session.add(notif)
    session.commit()
    return Message(message="Marked as read")


@router.post("/notifications/read-all", response_model=Message)
def mark_all_notifications_read(
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    items = session.exec(
        select(Notification).where(
            Notification.user_id == current_user.id,
            Notification.is_read == False,  # noqa: E712
        )
    ).all()
    for n in items:
        n.is_read = True
        session.add(n)
    session.commit()
    return Message(message="All notifications marked as read")


# --- Support & Complaint Tickets ---
@router.get("/support/tickets", response_model=SupportTicketsPublic)
def list_support_tickets(session: SessionDep, current_user: CurrentUser) -> Any:
    is_ops = current_user.is_superuser or current_user.role in {
        UserRole.ADMIN,
        UserRole.STAFF,
        UserRole.STORE_MANAGER,
    }
    stmt = select(SupportTicket)
    if not is_ops:
        stmt = stmt.where(SupportTicket.user_id == current_user.id)
    items = list(session.exec(stmt.order_by(col(SupportTicket.created_at).desc())).all())
    if (
        is_ops
        and current_user.role in {UserRole.STORE_MANAGER, UserRole.STAFF}
        and not current_user.is_superuser
    ):
        scoped_sid = resolve_scoped_store_id(current_user)
        store = session.get(Store, scoped_sid) if scoped_sid else None
        if store is None:
            return SupportTicketsPublic(data=[], count=0)
        order_ids = [t.order_id for t in items if t.order_id is not None]
        order_store_map = (
            {
                o.id: o.store_id
                for o in session.exec(
                    select(Order).where(col(Order.id).in_(order_ids))
                ).all()
            }
            if order_ids
            else {}
        )
        store_name_lower = store.name.strip().lower()
        items = [
            t
            for t in items
            if (t.branch_name and t.branch_name.strip().lower() == store_name_lower)
            or (t.order_id is not None and order_store_map.get(t.order_id) == scoped_sid)
        ]
    return SupportTicketsPublic(data=items, count=len(items))


@router.get("/support/tickets/lookup", response_model=SupportTicketsPublic)
def lookup_guest_support_tickets(
    session: SessionDep,
    phone: str = Query(..., min_length=8, max_length=32),
    current_user: OptionalCurrentUser = None,
) -> Any:
    """Allow guests / dine-in customers to check their own guest support tickets by phone (PII-masked)."""
    clean_phone = "".join(ch for ch in phone.strip() if ch.isdigit() or ch == "+")
    if len(clean_phone) < 8:
        raise HTTPException(
            status_code=422, detail="Vui lòng nhập số điện thoại hợp lệ (tối thiểu 8 chữ số)"
        )
    stmt = select(SupportTicket).where(SupportTicket.guest_phone == clean_phone)
    is_ops = current_user is not None and (
        current_user.is_superuser
        or current_user.role in {UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER}
    )
    if not is_ops:
        if current_user is None:
            stmt = stmt.where(col(SupportTicket.user_id).is_(None))
        else:
            stmt = stmt.where(
                col(SupportTicket.user_id).is_(None)
                | (SupportTicket.user_id == current_user.id)
            )
    raw_items = list(
        session.exec(stmt.order_by(col(SupportTicket.created_at).desc()).limit(20)).all()
    )
    sanitized: list[SupportTicket] = []
    for t in raw_items:
        copy = SupportTicket.model_validate(t)
        if not is_ops and (current_user is None or t.user_id != current_user.id):
            # Mask guest PII and apology voucher codes on unauthenticated lookup (NĐ 13/2023)
            copy.guest_email = None
            copy.evidence_url = None
            if copy.guest_name:
                parts = copy.guest_name.strip().split()
                copy.guest_name = f"{parts[0][0]}***" if parts else "***"
            if copy.resolution_note:
                copy.resolution_note = re.sub(
                    r"SORRY[A-Z0-9-]+",
                    "[Mã ưu đãi đã gửi riêng qua CSKH]",
                    copy.resolution_note,
                )
        sanitized.append(copy)
    return SupportTicketsPublic(data=sanitized, count=len(sanitized))


@router.post(
    "/support/tickets",
    response_model=SupportTicket,
    status_code=status.HTTP_201_CREATED,
)
def create_support_ticket(
    body: SupportTicketCreate,
    session: SessionDep,
    current_user: OptionalCurrentUser = None,
) -> Any:
    clean_guest_name = body.guest_name.strip() if body.guest_name else None
    clean_guest_phone = (
        "".join(ch for ch in body.guest_phone.strip() if ch.isdigit() or ch == "+")
        if body.guest_phone
        else None
    )
    clean_guest_email = body.guest_email.strip() if body.guest_email else None
    clean_channel = (body.channel or "DELIVERY").strip().upper()[:30]
    clean_branch = body.branch_name.strip()[:160] if body.branch_name else None

    if current_user is None:
        if not clean_guest_name or len(clean_guest_name) < 2:
            raise HTTPException(
                status_code=422,
                detail="Vui lòng nhập họ tên để bộ phận CSKH liên hệ hỗ trợ.",
            )
        if not clean_guest_phone or len(clean_guest_phone) < 8:
            raise HTTPException(
                status_code=422,
                detail="Vui lòng nhập số điện thoại liên hệ hợp lệ (tối thiểu 8 chữ số).",
            )
    else:
        if not clean_guest_name:
            clean_guest_name = current_user.full_name or current_user.email
        if not clean_guest_email:
            clean_guest_email = current_user.email

    order_id: uuid.UUID | None = None
    clean_code = body.order_code.strip().upper() if body.order_code else None
    if clean_code:
        stmt = select(Order).where(func.upper(Order.payment_txn_ref) == clean_code)
        if current_user is not None:
            stmt = stmt.where(Order.customer_id == current_user.id)
        order = session.exec(stmt).first()
        if order:
            order_id = order.id

    ticket = SupportTicket(
        user_id=current_user.id if current_user is not None else None,
        guest_name=clean_guest_name,
        guest_phone=clean_guest_phone,
        guest_email=clean_guest_email,
        channel=clean_channel,
        branch_name=clean_branch,
        order_id=order_id,
        order_code=clean_code,
        issue_type=body.issue_type.upper(),
        description=body.description.strip(),
        evidence_url=body.evidence_url.strip() if body.evidence_url else None,
        status="OPEN",
    )
    session.add(ticket)
    if current_user is not None:
        session.add(
            Notification(
                user_id=current_user.id,
                title="Đã tiếp nhận yêu cầu hỗ trợ",
                message=f"Yêu cầu ({ticket.issue_type}) của bạn đã được ghi nhận. Bộ phận CSKH UnoPizza sẽ phản hồi sớm nhất.",
                notif_type="SUPPORT",
                link_url="/support",
            )
        )
    session.commit()
    session.refresh(ticket)
    return ticket


@router.patch(
    "/admin/support/tickets/{ticket_id}",
    response_model=SupportTicket,
    dependencies=[
        Depends(require_roles(UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER))
    ],
)
def resolve_support_ticket(
    ticket_id: uuid.UUID,
    body: SupportTicketResolve,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    ticket = session.get(SupportTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found")

    scoped_store_id = resolve_scoped_store_id(current_user)
    if scoped_store_id is not None:
        scoped_store = session.get(Store, scoped_store_id)
        linked_order = session.get(Order, ticket.order_id) if ticket.order_id else None
        branch_matches = bool(
            (scoped_store and ticket.branch_name and ticket.branch_name.strip().lower() == scoped_store.name.strip().lower())
            or (linked_order and linked_order.store_id == scoped_store_id)
        )
        if not branch_matches:
            raise HTTPException(
                status_code=403,
                detail="Bạn chỉ được phép xử lý phiếu hỗ trợ thuộc chi nhánh mình phụ trách.",
            )

    now = get_datetime_utc()
    granted_voucher_code: str | None = None
    if body.grant_voucher and body.voucher_discount_amount:
        is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
        is_manager = current_user.role == UserRole.STORE_MANAGER
        if not (is_admin or is_manager):
            raise HTTPException(
                status_code=403,
                detail="Nhân viên (STAFF) không có quyền phát hành voucher xin lỗi. Vui lòng chuyển Quản lý chi nhánh hoặc Admin.",
            )
        if is_manager and not is_admin and body.voucher_discount_amount > 100_000:
            raise HTTPException(
                status_code=403,
                detail="Quản lý chi nhánh chỉ được phát hành voucher xin lỗi tối đa 100.000đ. Mức lớn hơn cần Admin duyệt.",
            )
        k_val = max(1, body.voucher_discount_amount // 1000)
        granted_voucher_code = f"SORRY{k_val}K-{secrets.token_hex(2).upper()}"
        while session.exec(
            select(Voucher).where(Voucher.code == granted_voucher_code)
        ).first():
            granted_voucher_code = f"SORRY{k_val}K-{secrets.token_hex(2).upper()}"

        session.add(
            Voucher(
                code=granted_voucher_code,
                name=f"Voucher xin lỗi CSKH (-{body.voucher_discount_amount:,}đ)",
                scope=VoucherScope.PLATFORM,
                store_id=None,
                discount_type=DiscountType.FIXED,
                discount_value=body.voucher_discount_amount,
                max_discount=body.voucher_discount_amount,
                min_order_amount=body.voucher_min_order,
                usage_limit=1,
                max_uses_per_user=1,
                used_count=0,
                valid_from=now - timedelta(minutes=1),
                valid_to=now + timedelta(days=body.voucher_valid_days),
                is_active=True,
                first_order_only=False,
                target_audience="SPECIFIC_USER" if ticket.user_id is not None else "ALL",
                voucher_source="APOLOGY",
                assigned_user_id=ticket.user_id,
                created_by_id=current_user.id,
            )
        )

    ticket.status = body.status
    base_note = (body.resolution_note or "").strip()
    if granted_voucher_code and body.voucher_discount_amount:
        voucher_suffix = (
            f" [Tặng Voucher xin lỗi: {granted_voucher_code} "
            f"- giảm {body.voucher_discount_amount:,}đ, HSD {body.voucher_valid_days} ngày]"
        )
        combined = f"{base_note}{voucher_suffix}".strip()
        ticket.resolution_note = combined[:500]
    elif body.resolution_note is not None:
        ticket.resolution_note = base_note[:500]

    ticket.resolved_by_id = current_user.id
    ticket.updated_at = now
    session.add(ticket)

    if ticket.user_id is not None:
        if granted_voucher_code and body.voucher_discount_amount:
            notif_title = f"UnoPizza tặng bạn Voucher {granted_voucher_code} ({body.voucher_discount_amount:,}đ)"
            notif_msg = (
                f"Thành thật xin lỗi về sự cố sản phẩm! UnoPizza gửi tặng bạn mã giảm giá "
                f"{granted_voucher_code} trị giá {body.voucher_discount_amount:,}đ "
                f"(đơn từ {body.voucher_min_order:,}đ, HSD {body.voucher_valid_days} ngày)."
            )
        else:
            notif_title = f"Cập nhật yêu cầu hỗ trợ ({ticket.status})"
            notif_msg = (
                ticket.resolution_note
                or f"Trạng thái khiếu nại đã chuyển sang {ticket.status}."
            )
        session.add(
            Notification(
                user_id=ticket.user_id,
                title=notif_title,
                message=notif_msg,
                notif_type="SUPPORT",
                link_url="/support",
            )
        )
    session.commit()
    session.refresh(ticket)
    return ticket
