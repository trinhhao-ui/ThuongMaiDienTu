import uuid
from collections.abc import Callable, Generator, Sequence
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError
from sqlmodel import Session, select

from app.core import security
from app.core.config import settings
from app.core.db import engine
from app.models import Store, StoreStatus, TokenPayload, User, UserRole
from app.models.user import RevokedToken

reusable_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token"
)
optional_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token",
    auto_error=False,
)


def get_db() -> Generator[Session]:
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_db)]
TokenDep = Annotated[str, Depends(reusable_oauth2)]
OptionalTokenDep = Annotated[str | None, Depends(optional_oauth2)]


def get_current_user(session: SessionDep, token: TokenDep) -> User:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except InvalidTokenError, ValidationError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Could not validate credentials",
        )
    if token_data.purpose != "access":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Could not validate credentials",
        )
    user = session.get(User, token_data.sub)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    if token_data.tv is None or token_data.tv != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Session expired. Please sign in again.",
        )
    if token_data.jti:
        revoked = session.exec(
            select(RevokedToken).where(RevokedToken.jti == token_data.jti)
        ).first()
        if revoked is not None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token has been revoked. Please sign in again.",
            )
    return user


def resolve_scoped_store_id(current_user: User) -> uuid.UUID | None:
    """Return mandatory store_id for STORE_MANAGER and STAFF (fail-closed if unassigned), or None for ADMIN."""
    if current_user.is_superuser or current_user.role == UserRole.ADMIN:
        return None
    if current_user.role in {UserRole.STORE_MANAGER, UserRole.STAFF}:
        if current_user.managed_store_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Tài khoản {current_user.role.value} chưa được Admin gán chi nhánh làm việc (managed_store_id)."
                ),
            )
        return current_user.managed_store_id
    return None


def require_customer_role(current_user: User) -> None:
    """Prevent internal staff/manager/admin accounts from placing customer orders, redeeming loyalty, or reviewing."""
    if current_user.is_superuser or current_user.role != UserRole.CUSTOMER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản nội bộ (Admin / Quản lý / Nhân viên) không được phép đặt hàng, đổi điểm hoặc đánh giá.",
        )


def get_optional_current_user(
    session: SessionDep, token: OptionalTokenDep
) -> User | None:
    """Resolve authenticated User if a valid, non-revoked access token is present, else None."""
    if not token:
        return None
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except (InvalidTokenError, ValidationError):
        return None
    if token_data.purpose != "access" or not token_data.sub:
        return None
    try:
        uid = uuid.UUID(token_data.sub)
    except ValueError:
        return None
    user = session.get(User, uid)
    if not user or not user.is_active:
        return None
    if token_data.tv is None or token_data.tv != user.token_version:
        return None
    if token_data.jti:
        revoked = session.exec(
            select(RevokedToken).where(RevokedToken.jti == token_data.jti)
        ).first()
        if revoked is not None:
            return None
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalCurrentUser = Annotated[User | None, Depends(get_optional_current_user)]


def get_current_active_superuser(current_user: CurrentUser) -> User:
    if not (current_user.is_superuser or current_user.role == UserRole.ADMIN):
        raise HTTPException(
            status_code=403, detail="The user doesn't have enough privileges"
        )
    return current_user


def require_roles(
    *roles: UserRole | Sequence[UserRole],
) -> Callable[[CurrentUser], User]:
    allowed: set[UserRole] = set()
    for item in roles:
        if isinstance(item, UserRole):
            allowed.add(item)
        else:
            allowed.update(item)

    def _checker(current_user: CurrentUser) -> User:
        effective_roles = {current_user.role}
        if current_user.is_superuser:
            effective_roles.add(UserRole.ADMIN)
        if not effective_roles.intersection(allowed):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The user doesn't have enough privileges",
            )
        return current_user

    return _checker


def get_current_merchant_store(
    session: SessionDep,
    current_user: Annotated[User, Depends(require_roles(UserRole.STORE_MANAGER, UserRole.ADMIN))],
) -> Store:
    store: Store | None = None
    if current_user.managed_store_id is not None:
        store = session.get(Store, current_user.managed_store_id)
    if not store:
        store = session.exec(
            select(Store).where(Store.owner_id == current_user.id)
        ).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Merchant store not found. Please register a store first.",
        )
    return store


MerchantStoreDep = Annotated[Store, Depends(get_current_merchant_store)]


def get_approved_merchant_store(store: MerchantStoreDep) -> Store:
    """Block store mutations and fulfillment when the store is PENDING or SUSPENDED."""
    if store.status != StoreStatus.APPROVED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Store must be APPROVED to perform this action "
                f"(current status: {store.status})"
            ),
        )
    return store


ApprovedMerchantStoreDep = Annotated[Store, Depends(get_approved_merchant_store)]
