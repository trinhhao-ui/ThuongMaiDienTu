import re
import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import EmailStr, field_validator
from sqlalchemy import Column, Integer, String, TypeDecorator
from sqlmodel import Field, SQLModel

VN_PHONE_RE = re.compile(r"^(0|\+84)[35789]\d{8}$")


def validate_vn_phone(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = re.sub(r"\s+", "", value.strip())
    if not VN_PHONE_RE.match(cleaned):
        raise ValueError("Invalid Vietnamese phone number (expected 10 digits, e.g. 0909123456)")
    return cleaned


def get_datetime_utc() -> datetime:
    return datetime.now(UTC)


class _StrEnumType(TypeDecorator[StrEnum]):
    impl = String
    cache_ok = True

    def __init__(self, enum_cls: type[StrEnum], length: int = 20) -> None:
        super().__init__(length)
        self._enum_cls = enum_cls

    def process_bind_param(self, value: Any, dialect: Any) -> str | None:
        if value is None:
            return None
        return str(value.value if isinstance(value, StrEnum) else value)

    def process_result_value(self, value: Any, dialect: Any) -> StrEnum | None:
        if value is None:
            return None
        return self._enum_cls(value)


class UserRole(StrEnum):
    CUSTOMER = "CUSTOMER"
    MERCHANT = "MERCHANT"
    STAFF = "STAFF"
    MARKETING = "MARKETING"
    STORE_MANAGER = "STORE_MANAGER"
    KITCHEN_STAFF = "KITCHEN_STAFF"
    DELIVERY_STAFF = "DELIVERY_STAFF"
    ADMIN = "ADMIN"


# Shared properties
class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True, max_length=255)
    is_active: bool = True
    is_superuser: bool = False
    full_name: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    role: UserRole = Field(
        default=UserRole.CUSTOMER,
        sa_column=Column(_StrEnumType(UserRole, 20), nullable=False, server_default="CUSTOMER"),
    )


class UserCreate(SQLModel):
    email: EmailStr = Field(max_length=255)
    password: str = Field(min_length=8, max_length=128)
    is_active: bool = True
    is_superuser: bool = False
    full_name: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    role: UserRole = UserRole.CUSTOMER
    managed_store_id: uuid.UUID | None = None


class UserRegister(SQLModel):
    email: EmailStr = Field(max_length=255)
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    role: UserRole = UserRole.CUSTOMER


class UserUpdate(SQLModel):
    email: EmailStr | None = Field(default=None, max_length=255)
    is_active: bool | None = None
    is_superuser: bool | None = None
    full_name: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=20)
    role: UserRole | None = None
    managed_store_id: uuid.UUID | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserUpdateMe(SQLModel):
    full_name: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=20)


class UpdatePassword(SQLModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class User(UserBase, table=True):
    __tablename__ = "user"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    hashed_password: str
    token_version: int = Field(
        default=0,
        sa_column=Column(Integer, nullable=False, server_default="0"),
    )
    loyalty_points: int = Field(
        default=0,
        sa_column=Column(Integer, nullable=False, server_default="0"),
    )
    managed_store_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="stores.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    referral_code: str | None = Field(default=None, max_length=32, unique=True, index=True)
    referred_by_id: uuid.UUID | None = Field(default=None)
    created_at: datetime | None = Field(default_factory=get_datetime_utc)
    deleted_at: datetime | None = Field(default=None)


class UserPublic(SQLModel):
    id: uuid.UUID
    email: EmailStr
    is_active: bool
    is_superuser: bool
    full_name: str | None = None
    phone: str | None = None
    role: UserRole
    managed_store_id: uuid.UUID | None = None
    loyalty_points: int = 0
    referral_code: str | None = None
    created_at: datetime | None = None


class UsersPublic(SQLModel):
    data: list[UserPublic]
    count: int


# User Address Book
class UserAddressBase(SQLModel):
    recipient_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=8, max_length=20)
    address_line: str = Field(min_length=1, max_length=255)
    district: str = Field(min_length=1, max_length=100)
    ward_code: str | None = Field(default=None, max_length=32)
    city: str = Field(default="TP.HCM", min_length=1, max_length=100)
    is_default: bool = False


class UserAddressCreate(UserAddressBase):
    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, v: str) -> str:
        res = validate_vn_phone(v)
        assert res is not None
        return res


class UserAddressUpdate(SQLModel):
    recipient_name: str | None = Field(default=None, min_length=1, max_length=120)
    phone: str | None = Field(default=None, min_length=8, max_length=20)
    address_line: str | None = Field(default=None, min_length=1, max_length=255)
    district: str | None = Field(default=None, min_length=1, max_length=100)
    ward_code: str | None = Field(default=None, max_length=32)
    city: str | None = Field(default=None, min_length=1, max_length=100)
    is_default: bool | None = None

    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, v: str | None) -> str | None:
        return validate_vn_phone(v)


class UserAddress(UserAddressBase, table=True):
    __tablename__ = "user_addresses"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE")
    created_at: datetime = Field(default_factory=get_datetime_utc)


class UserAddressPublic(UserAddressBase):
    id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime


class UserAddressesPublic(SQLModel):
    data: list[UserAddressPublic]
    count: int


# Generic message & auth schemas
class Message(SQLModel):
    message: str


class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"


class TokenPayload(SQLModel):
    sub: str | None = None
    tv: int | None = None
    purpose: str | None = None
    jti: str | None = None
    exp: int | None = None


class LogoutRequest(SQLModel):
    all_sessions: bool = False


class RevokedToken(SQLModel, table=True):
    __tablename__ = "revoked_tokens"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    jti: str = Field(max_length=64, unique=True, index=True)
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    expires_at: datetime = Field(index=True)
    revoked_at: datetime = Field(default_factory=get_datetime_utc)


class NewPassword(SQLModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)
