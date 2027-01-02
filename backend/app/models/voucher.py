import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any, Literal, Self

from pydantic import model_validator
from sqlalchemy import BigInteger, CheckConstraint, Column, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class VoucherScope(StrEnum):
    PLATFORM = "PLATFORM"
    STORE = "STORE"


class DiscountType(StrEnum):
    PERCENT = "PERCENT"
    FIXED = "FIXED"
    FREESHIP = "FREESHIP"


TargetAudienceLiteral = Literal["ALL", "NEW_CUSTOMER", "LOYAL", "SPECIFIC_USER"]
VoucherSourceLiteral = Literal["CAMPAIGN", "APOLOGY", "LOYALTY", "APPRECIATION"]


class VoucherBase(SQLModel):
    code: str = Field(min_length=2, max_length=50, unique=True, index=True)
    name: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=500)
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
    is_stackable: bool = False
    no_expiry: bool = False
    unlimited_usage: bool = False
    restore_on_cancel: bool = True
    target_audience: str = Field(
        default="ALL",
        sa_column=Column(String(30), nullable=False, server_default="ALL"),
    )
    voucher_source: str = Field(
        default="CAMPAIGN",
        sa_column=Column(String(30), nullable=False, server_default="CAMPAIGN"),
    )
    assigned_user_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, index=True, ondelete="SET NULL"
    )
    created_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL"
    )
    applicable_store_ids: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    applicable_product_ids: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    applicable_categories: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )
    applicable_delivery_modes: list[str] | None = Field(
        default=None, sa_column=Column(JSONB, nullable=True)
    )


class Voucher(VoucherBase, table=True):
    __tablename__ = "vouchers"
    __table_args__ = (
        CheckConstraint(
            "unlimited_usage = true OR used_count <= usage_limit",
            name="ck_vouchers_used_le_limit",
        ),
        CheckConstraint("used_count >= 0", name="ck_vouchers_used_non_negative"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class VoucherUsage(SQLModel, table=True):
    __tablename__ = "voucher_usages"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    voucher_id: uuid.UUID = Field(
        foreign_key="vouchers.id", nullable=False, index=True, ondelete="RESTRICT"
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
    discount_amount: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    is_restored: bool = Field(default=False)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class VoucherCreate(SQLModel):
    code: str = Field(min_length=2, max_length=50)
    name: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=500)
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
    is_stackable: bool = False
    is_concentrated_promo: bool = False
    no_expiry: bool = False
    unlimited_usage: bool = False
    restore_on_cancel: bool = True
    target_audience: TargetAudienceLiteral = "ALL"
    voucher_source: VoucherSourceLiteral = "CAMPAIGN"
    assigned_user_id: uuid.UUID | None = None
    applicable_store_ids: list[str] | None = None
    applicable_product_ids: list[str] | None = None
    applicable_categories: list[str] | None = None
    applicable_delivery_modes: list[str] | None = None

    @model_validator(mode="after")
    def _validate_voucher_rules(self) -> Self:
        if not self.no_expiry and self.valid_to <= self.valid_from:
            raise ValueError("valid_to must be after valid_from")
        max_pct = 100 if self.is_concentrated_promo else 50
        if self.discount_type == DiscountType.PERCENT and not (
            1 <= self.discount_value <= max_pct
        ):
            raise ValueError(
                f"PERCENT discount_value must be between 1 and {max_pct} "
                "(NĐ 81/2018/NĐ-CP giới hạn khuyến mãi thông thường tối đa 50%)"
            )
        return self


class VoucherUpdate(SQLModel):
    name: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    discount_value: int | None = Field(default=None, gt=0)
    min_order_amount: int | None = Field(default=None, ge=0)
    max_discount: int | None = Field(default=None, ge=0)
    is_active: bool | None = None
    is_stackable: bool | None = None
    no_expiry: bool | None = None
    unlimited_usage: bool | None = None
    restore_on_cancel: bool | None = None
    usage_limit: int | None = Field(default=None, ge=1)
    max_uses_per_user: int | None = Field(default=None, ge=1)
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    first_order_only: bool | None = None
    target_audience: TargetAudienceLiteral | None = None
    assigned_user_id: uuid.UUID | None = None
    applicable_store_ids: list[str] | None = None
    applicable_product_ids: list[str] | None = None
    applicable_categories: list[str] | None = None
    applicable_delivery_modes: list[str] | None = None
    is_concentrated_promo: bool = False

    @model_validator(mode="after")
    def _validate_voucher_update_rules(self) -> Self:
        if (
            self.valid_from is not None
            and self.valid_to is not None
            and not self.no_expiry
            and self.valid_to <= self.valid_from
        ):
            raise ValueError("valid_to must be after valid_from")
        return self


class VoucherPublic(SQLModel):
    id: uuid.UUID
    code: str
    name: str | None = None
    description: str | None = None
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
    is_stackable: bool = True
    no_expiry: bool = False
    unlimited_usage: bool = False
    restore_on_cancel: bool = True
    target_audience: str = "ALL"
    voucher_source: str = "CAMPAIGN"
    assigned_user_id: uuid.UUID | None = None
    applicable_store_ids: list[str] | None = None
    applicable_product_ids: list[str] | None = None
    applicable_categories: list[str] | None = None
    applicable_delivery_modes: list[str] | None = None


class VouchersPublic(SQLModel):
    data: list[VoucherPublic]
    count: int


class VoucherPreviewRequest(SQLModel):
    code: str
    shipping_voucher_code: str | None = None
    subtotal: int = Field(ge=0)
    shipping_fee: int = Field(default=0, ge=0)
    store_id: uuid.UUID | None = None
    delivery_mode: str = "DELIVERY"
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    product_subtotals: dict[str, int] = Field(default_factory=dict)


class VoucherPreviewResponse(SQLModel):
    code: str
    scope: VoucherScope
    discount_type: DiscountType
    discount_amount: int
    shipping_voucher_code: str | None = None
    shipping_discount_amount: int = 0
    total_discount: int = 0


class CheckoutVoucherOption(SQLModel):
    voucher: VoucherPublic
    eligible: bool
    ineligible_reason: str | None = None
    estimated_discount: int = 0


class BestVoucherCombo(SQLModel):
    discount_voucher_code: str | None = None
    shipping_voucher_code: str | None = None
    discount_amount: int = 0
    shipping_discount_amount: int = 0
    total_savings: int = 0


class CheckoutVoucherOptionsRequest(SQLModel):
    subtotal: int = Field(ge=0)
    shipping_fee: int = Field(default=0, ge=0)
    store_id: uuid.UUID | None = None
    delivery_mode: str = "DELIVERY"
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    product_subtotals: dict[str, int] = Field(default_factory=dict)


class CheckoutVoucherOptionsResponse(SQLModel):
    discount_vouchers: list[CheckoutVoucherOption] = []
    shipping_vouchers: list[CheckoutVoucherOption] = []
    best_combo: BestVoucherCombo = Field(default_factory=BestVoucherCombo)


class WalletVoucherItem(SQLModel):
    voucher: VoucherPublic
    status_bucket: Literal["AVAILABLE", "EXPIRING_SOON", "USED", "EXPIRED"]
    used_by_me: int = 0
    remaining_uses: int | None = None
    expires_in_hours: int | None = None
    applicable_store_names: list[str] = []


class VoucherWalletPublic(SQLModel):
    data: list[WalletVoucherItem]
    counts: dict[str, Any] = {}
