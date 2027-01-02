import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import col, delete, func, select

from app import crud
from app.api.deps import (
    CurrentUser,
    SessionDep,
    get_current_active_superuser,
)
from app.core.config import settings
from app.core.security import get_password_hash, verify_password
from app.models import (
    Message,
    Order,
    OrderStatus,
    Store,
    StoreStatus,
    SubOrder,
    UpdatePassword,
    User,
    UserAddress,
    UserCreate,
    UserPublic,
    UserRegister,
    UserRole,
    UsersPublic,
    UserUpdate,
    UserUpdateMe,
    get_datetime_utc,
)
from app.models.booking import TableBooking
from app.models.enterprise import SupportTicket
from app.models.support_chat import SupportConversation, SupportMessage
from app.utils import generate_new_account_email, send_email

router = APIRouter(prefix="/users", tags=["users"])


@router.get(
    "/",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=UsersPublic,
)
def read_users(session: SessionDep, skip: int = 0, limit: int = 100) -> Any:
    """
    Retrieve users.
    """

    count_statement = select(func.count()).select_from(User)
    count = session.exec(count_statement).one()

    statement = (
        select(User).order_by(col(User.created_at).desc()).offset(skip).limit(limit)
    )
    users = session.exec(statement).all()

    users_public = [UserPublic.model_validate(user) for user in users]
    return UsersPublic(data=users_public, count=count)


def _validate_branch_assignment(
    session: SessionDep,
    role: UserRole,
    managed_store_id: uuid.UUID | None,
) -> uuid.UUID | None:
    if role in {UserRole.STORE_MANAGER, UserRole.STAFF}:
        if managed_store_id is None:
            raise HTTPException(
                status_code=422,
                detail=f"Tài khoản {role.value} bắt buộc phải được gán chi nhánh (managed_store_id).",
            )
        store = session.get(Store, managed_store_id)
        if not store:
            raise HTTPException(
                status_code=400,
                detail="Chi nhánh được gán (managed_store_id) không tồn tại.",
            )
        return store.id
    return None


@router.post(
    "/", dependencies=[Depends(get_current_active_superuser)], response_model=UserPublic
)
def create_user(*, session: SessionDep, user_in: UserCreate) -> Any:
    """
    Create new user.
    """
    user = crud.get_user_by_email(session=session, email=user_in.email)
    if user:
        raise HTTPException(
            status_code=400,
            detail="The user with this email already exists in the system.",
        )

    validated_store_id = _validate_branch_assignment(
        session, user_in.role, user_in.managed_store_id
    )
    user_in = user_in.model_copy(update={"managed_store_id": validated_store_id})

    user = crud.create_user(session=session, user_create=user_in)
    if settings.emails_enabled and user_in.email:
        email_data = generate_new_account_email(
            email_to=user_in.email, username=user_in.email, password=user_in.password
        )
        send_email(
            email_to=user_in.email,
            subject=email_data.subject,
            html_content=email_data.html_content,
        )
    return user


@router.patch("/me", response_model=UserPublic)
def update_user_me(
    *, session: SessionDep, user_in: UserUpdateMe, current_user: CurrentUser
) -> Any:
    """
    Update own user.
    """

    if user_in.email:
        existing_user = crud.get_user_by_email(session=session, email=user_in.email)
        if existing_user and existing_user.id != current_user.id:
            raise HTTPException(
                status_code=409, detail="User with this email already exists"
            )
    user_data = user_in.model_dump(exclude_unset=True)
    current_user.sqlmodel_update(user_data)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return current_user


@router.patch("/me/password", response_model=Message)
def update_password_me(
    *, session: SessionDep, body: UpdatePassword, current_user: CurrentUser
) -> Any:
    """
    Update own password.
    """
    verified, _ = verify_password(body.current_password, current_user.hashed_password)
    if not verified:
        raise HTTPException(status_code=400, detail="Incorrect password")
    if body.current_password == body.new_password:
        raise HTTPException(
            status_code=400, detail="New password cannot be the same as the current one"
        )
    hashed_password = get_password_hash(body.new_password)
    current_user.hashed_password = hashed_password
    current_user.token_version += 1
    session.add(current_user)
    session.commit()
    return Message(message="Password updated successfully")


@router.get("/me", response_model=UserPublic)
def read_user_me(current_user: CurrentUser) -> Any:
    """
    Get current user.
    """
    return current_user


def _delete_or_anonymize_user(session: SessionDep, user: User) -> None:
    """Block deletion with active customer/store orders; scrub PII & suspend stores on soft-delete."""
    active_statuses = [
        OrderStatus.PENDING.value,
        OrderStatus.PREPARING.value,
        OrderStatus.PACKING.value,
        OrderStatus.DISPATCHING.value,
        OrderStatus.DELIVERING.value,
    ]
    active_order = session.exec(
        select(SubOrder.id)
        .join(Order, col(SubOrder.order_id) == col(Order.id))
        .where(
            Order.customer_id == user.id,
            col(SubOrder.status).in_(active_statuses),
        )
    ).first()
    if active_order is not None:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete account while active orders are in progress",
        )

    owned_stores = list(
        session.exec(select(Store).where(Store.owner_id == user.id)).all()
    )
    owned_store_ids = [s.id for s in owned_stores]
    if owned_store_ids:
        active_store_order = session.exec(
            select(SubOrder.id).where(
                col(SubOrder.store_id).in_(owned_store_ids),
                col(SubOrder.status).in_(active_statuses),
            )
        ).first()
        if active_store_order is not None:
            raise HTTPException(
                status_code=409,
                detail="Cannot delete merchant account while store has active orders in progress",
            )

    # Always erase saved personal address book & anonymize support/booking PII (NĐ 13/2023/NĐ-CP Điều 16)
    session.execute(delete(UserAddress).where(col(UserAddress.user_id) == user.id))

    for ticket in session.exec(
        select(SupportTicket).where(SupportTicket.user_id == user.id)
    ).all():
        ticket.guest_name = "Đã ẩn danh"
        ticket.guest_phone = None
        ticket.guest_email = None
        session.add(ticket)

    user_convs = list(
        session.exec(
            select(SupportConversation).where(SupportConversation.user_id == user.id)
        ).all()
    )
    for conv in user_convs:
        conv.customer_name = "Đã ẩn danh"
        conv.guest_name = None
        conv.guest_email = None
        conv.last_message_preview = "[Đã ẩn danh]"
        session.add(conv)
        for msg in session.exec(
            select(SupportMessage).where(SupportMessage.conversation_id == conv.id)
        ).all():
            if msg.sender_id == user.id:
                msg.content = "[Nội dung đã ẩn danh theo NĐ 13/2023/NĐ-CP]"
                session.add(msg)

    for bk in session.exec(
        select(TableBooking).where(TableBooking.user_id == user.id)
    ).all():
        bk.guest_name = "Đã ẩn danh"
        bk.guest_phone = "[REDACTED]"
        bk.guest_email = None
        session.add(bk)

    customer_orders = list(
        session.exec(select(Order).where(Order.customer_id == user.id)).all()
    )
    has_history = bool(customer_orders) or bool(owned_stores)
    if has_history:
        user.is_active = False
        user.deleted_at = get_datetime_utc()
        user.token_version += 1
        user.email = f"deleted-{user.id.hex[:12]}@anonymized.local"
        user.full_name = "Tài khoản đã xóa"
        user.phone = None
        session.add(user)

        for order in customer_orders:
            old_snap = order.shipping_address_snapshot or {}
            order.shipping_address_snapshot = {
                "recipient_name": "Đã ẩn danh",
                "phone": "[REDACTED]",
                "address_line": "[Đã ẩn danh theo NĐ 13/2023/NĐ-CP]",
                "district": old_snap.get("district", ""),
                "city": old_snap.get("city", ""),
            }
            session.add(order)

        for store in owned_stores:
            store.status = StoreStatus.SUSPENDED
            store.is_accepting_orders = False
            session.add(store)
    else:
        session.delete(user)
    session.commit()


@router.delete("/me", response_model=Message)
def delete_user_me(session: SessionDep, current_user: CurrentUser) -> Any:
    """
    Delete own user (soft-delete & anonymize PII if financial history exists).
    """
    if current_user.is_superuser:
        raise HTTPException(
            status_code=403, detail="Super users are not allowed to delete themselves"
        )
    _delete_or_anonymize_user(session, current_user)
    return Message(message="User deleted successfully")


@router.post("/signup", response_model=UserPublic)
def register_user(session: SessionDep, user_in: UserRegister) -> Any:
    """
    Create new user without the need to be logged in.
    """
    from app.models.enterprise import LoyaltyTransaction, Notification

    user = crud.get_user_by_email(session=session, email=user_in.email)
    if user:
        raise HTTPException(
            status_code=400,
            detail="The user with this email already exists in the system",
        )
    if user_in.role != UserRole.CUSTOMER:
        raise HTTPException(
            status_code=403,
            detail="Self-registration is only allowed for CUSTOMER accounts",
        )

    referrer: User | None = None
    clean_ref = (user_in.referral_code or "").strip().upper()
    if clean_ref:
        referrer = session.exec(
            select(User).where(
                User.referral_code == clean_ref,
                User.role == UserRole.CUSTOMER,
                User.is_active == True,  # noqa: E712
                col(User.deleted_at).is_(None),
            )
        ).first()
        if not referrer:
            raise HTTPException(
                status_code=400,
                detail=f"Mã giới thiệu '{clean_ref}' không tồn tại hoặc không hợp lệ.",
            )

    user_create = UserCreate(
        email=user_in.email,
        password=user_in.password,
        full_name=user_in.full_name,
        phone=user_in.phone,
        role=UserRole.CUSTOMER,
        managed_store_id=None,
    )
    user = crud.create_user(session=session, user_create=user_create)
    if referrer is not None and referrer.id != user.id:
        user.referred_by_id = referrer.id
        user.loyalty_points = (user.loyalty_points or 0) + 50
        session.add(user)
        session.add(
            LoyaltyTransaction(
                user_id=user.id,
                order_id=None,
                points_delta=50,
                reason=f"Thưởng chào mừng nhập mã giới thiệu {clean_ref}",
            )
        )
        session.add(
            Notification(
                user_id=user.id,
                title="Chào mừng bạn mới! (+50 điểm thưởng)",
                message=(
                    f"Bạn đã nhận +50 điểm thưởng khi đăng ký bằng mã giới thiệu {clean_ref}. "
                    "Hoàn thành đơn đầu tiên để bạn bè của bạn cũng nhận +100 điểm!"
                ),
                notif_type="LOYALTY",
                link_url="/loyalty",
            )
        )
        session.commit()
        session.refresh(user)
    return user


@router.get("/{user_id}", response_model=UserPublic)
def read_user_by_id(
    user_id: uuid.UUID, session: SessionDep, current_user: CurrentUser
) -> Any:
    """
    Get a specific user by id.
    """
    user = session.get(User, user_id)
    if user == current_user:
        return user
    if not (current_user.is_superuser or current_user.role == UserRole.ADMIN):
        raise HTTPException(
            status_code=403,
            detail="The user doesn't have enough privileges",
        )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


@router.patch(
    "/{user_id}",
    dependencies=[Depends(get_current_active_superuser)],
    response_model=UserPublic,
)
def update_user(
    *,
    session: SessionDep,
    user_id: uuid.UUID,
    user_in: UserUpdate,
) -> Any:
    """
    Update a user.
    """

    db_user = session.get(User, user_id)
    if not db_user:
        raise HTTPException(
            status_code=404,
            detail="The user with this id does not exist in the system",
        )
    if user_in.email:
        existing_user = crud.get_user_by_email(session=session, email=user_in.email)
        if existing_user and existing_user.id != user_id:
            raise HTTPException(
                status_code=409, detail="User with this email already exists"
            )

    prev_role = db_user.role
    prev_active = db_user.is_active
    prev_super = db_user.is_superuser
    prev_store = db_user.managed_store_id

    target_role = user_in.role if user_in.role is not None else db_user.role
    update_fields = user_in.model_dump(exclude_unset=True)
    target_store_id = (
        user_in.managed_store_id
        if "managed_store_id" in update_fields
        else db_user.managed_store_id
    )
    if target_role in {UserRole.STORE_MANAGER, UserRole.STAFF}:
        validated_store_id = _validate_branch_assignment(
            session, target_role, target_store_id
        )
        user_in = user_in.model_copy(update={"managed_store_id": validated_store_id})
    elif target_role in {UserRole.ADMIN, UserRole.CUSTOMER}:
        user_in = user_in.model_copy(update={"managed_store_id": None})

    db_user = crud.update_user(session=session, db_user=db_user, user_in=user_in)
    if (
        db_user.role != prev_role
        or db_user.is_active != prev_active
        or db_user.is_superuser != prev_super
        or db_user.managed_store_id != prev_store
    ):
        db_user.token_version += 1
        session.add(db_user)
        session.commit()
        session.refresh(db_user)
    return db_user


@router.delete("/{user_id}", dependencies=[Depends(get_current_active_superuser)])
def delete_user(
    session: SessionDep, current_user: CurrentUser, user_id: uuid.UUID
) -> Message:
    """
    Delete a user.
    """
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user == current_user:
        raise HTTPException(
            status_code=403, detail="Super users are not allowed to delete themselves"
        )
    _delete_or_anonymize_user(session, user)
    return Message(message="User deleted successfully")
