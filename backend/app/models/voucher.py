import uuid
from datetime import datetime
from enum import StrEnum
from typing import Self

from pydantic import model_validator
from sqlalchemy import BigInteger, CheckConstraint, Column, String
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class VoucherScope(StrEnum):
    PLATFORM = "PLATFORM"
    STORE = "STORE"


class DiscountType(StrEnum):
    PERCENT = "PERCENT"
    FIXED = "FIXED"
    FREESHIP = "FREESHIP"


class VoucherBase(SQLModel):
    code: str = Field(min_length=2, max_length=50, unique=True, index=True)
    scope: VoucherScope = Field(sa_column=Column(String(20), nullable=False))
    store_id: uuid.UUID | None = Field(
        default=None, foreign_key="stores.id", nullable=True, index=True, ondelete="CASCADE"
    )
    discount_type: DiscountType = Field(sa_column=Column(String(20), nullable=False))
    discount_value: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    min_order_amount: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    max_discount: int | None = Field(
        default=None, ge=0, sa_column=Column(BigInteger, nullable=True)
    )
    usage_limit: int = Field(default=100, ge=1)
    used_count: int = Field(default=0, ge=0)
    max_uses_per_user: int | None = Field(default=None, ge=1)
    valid_from: datetime
    valid_to: datetime
    first_order_only: bool = False
    is_active: bool = True


class Voucher(VoucherBase, table=True):
    __tablename__ = "vouchers"
    __table_args__ = (
        CheckConstraint("used_count <= usage_limit", name="ck_vouchers_used_le_limit"),
        CheckConstraint("used_count >= 0", name="ck_vouchers_used_non_negative"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class VoucherUsage(SQLModel, table=True):
    __tablename__ = "voucher_usages"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    voucher_id: uuid.UUID = Field(
        foreign_key="vouchers.id", nullable=False, index=True, ondelete="CASCADE"
    )
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    order_id: uuid.UUID = Field(
        foreign_key="orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    sub_order_id: uuid.UUID | None = Field(
        default=None, foreign_key="sub_orders.id", nullable=True, index=True, ondelete="SET NULL"
    )
    is_restored: bool = Field(default=False)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class VoucherCreate(SQLModel):
    code: str = Field(min_length=2, max_length=50)
    discount_type: DiscountType
    discount_value: int = Field(gt=0)
    min_order_amount: int = Field(default=0, ge=0)
    max_discount: int | None = Field(default=None, ge=0)
    usage_limit: int = Field(default=100, ge=1)
    max_uses_per_user: int | None = Field(default=None, ge=1)
    valid_from: datetime
    valid_to: datetime
    first_order_only: bool = False
    is_active: bool = True

    @model_validator(mode="after")
    def _validate_voucher_rules(self) -> Self:
        if self.valid_to <= self.valid_from:
            raise ValueError("valid_to must be after valid_from")
        if self.discount_type == DiscountType.PERCENT and not (1 <= self.discount_value <= 100):
            raise ValueError("PERCENT discount_value must be between 1 and 100")
        return self


class VoucherUpdate(SQLModel):
    is_active: bool | None = None
    usage_limit: int | None = Field(default=None, ge=1)
    max_uses_per_user: int | None = Field(default=None, ge=1)
    valid_to: datetime | None = None


class VoucherPublic(SQLModel):
    id: uuid.UUID
    code: str
    scope: VoucherScope
    store_id: uuid.UUID | None = None
    discount_type: DiscountType
    discount_value: int
    min_order_amount: int
    max_discount: int | None = None
    usage_limit: int
    used_count: int
    max_uses_per_user: int | None = None
    valid_from: datetime
    valid_to: datetime
    first_order_only: bool = False
    is_active: bool


class VouchersPublic(SQLModel):
    data: list[VoucherPublic]
    count: int


class VoucherPreviewRequest(SQLModel):
    code: str
    subtotal: int = Field(ge=0)
    shipping_fee: int = Field(default=0, ge=0)
    store_id: uuid.UUID | None = None


class VoucherPreviewResponse(SQLModel):
    code: str
    scope: VoucherScope
    discount_type: DiscountType
    discount_amount: int
