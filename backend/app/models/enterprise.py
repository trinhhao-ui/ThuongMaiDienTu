"""Enterprise E-Commerce models: Campaigns, Flash Sales, Videos, Product Media, Loyalty, Notifications, Support, Ingredients, Drivers."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Literal

from sqlalchemy import BigInteger, CheckConstraint, Column, String
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class CampaignPlacement(StrEnum):
    HERO = "HERO"
    HOME_PROMO = "HOME_PROMO"
    SEARCH_SPONSORED = "SEARCH_SPONSORED"


class MarketingCampaign(SQLModel, table=True):
    __tablename__ = "marketing_campaigns"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str = Field(min_length=1, max_length=140)
    title: str = Field(min_length=1, max_length=180)
    subtitle: str | None = Field(default=None, max_length=350)
    badge_text: str | None = Field(default=None, max_length=80)
    banner_image_url: str = Field(max_length=500)
    link_url: str = Field(default="/menu", max_length=300)
    placement: str = Field(
        default=CampaignPlacement.HERO.value,
        sa_column=Column(String(30), nullable=False, server_default="HERO"),
    )
    product_id: uuid.UUID | None = Field(
        default=None, foreign_key="products.id", nullable=True, ondelete="SET NULL"
    )
    budget_vnd: int = Field(default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0"))
    is_sponsored: bool = False
    starts_at: datetime
    ends_at: datetime
    is_active: bool = True
    created_at: datetime = Field(default_factory=get_datetime_utc)


class MarketingCampaignCreate(SQLModel):
    name: str = Field(min_length=1, max_length=140)
    title: str = Field(min_length=1, max_length=180)
    subtitle: str | None = Field(default=None, max_length=350)
    badge_text: str | None = Field(default=None, max_length=80)
    banner_image_url: str = Field(max_length=500)
    link_url: str = Field(default="/menu", max_length=300)
    placement: str = CampaignPlacement.HERO.value
    product_id: uuid.UUID | None = None
    budget_vnd: int = Field(default=0, ge=0)
    is_sponsored: bool = False
    starts_at: datetime
    ends_at: datetime
    is_active: bool = True


class MarketingCampaignUpdate(SQLModel):
    title: str | None = None
    subtitle: str | None = None
    banner_image_url: str | None = None
    link_url: str | None = None
    is_active: bool | None = None


class MarketingCampaignsPublic(SQLModel):
    data: list[MarketingCampaign]
    count: int


class FlashSale(SQLModel, table=True):
    __tablename__ = "flash_sales"
    __table_args__ = (
        CheckConstraint("sold_count >= 0", name="ck_flash_sales_sold_non_negative"),
        CheckConstraint("sold_count <= stock_limit", name="ck_flash_sales_sold_le_limit"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    title: str = Field(min_length=1, max_length=160)
    product_id: uuid.UUID = Field(foreign_key="products.id", nullable=False, ondelete="CASCADE")
    flash_price: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    stock_limit: int = Field(ge=1)
    sold_count: int = Field(default=0, ge=0)
    allow_voucher_stack: bool = False
    starts_at: datetime
    ends_at: datetime
    is_active: bool = True
    created_at: datetime = Field(default_factory=get_datetime_utc)


class FlashSaleCreate(SQLModel):
    title: str = Field(min_length=1, max_length=160)
    product_id: uuid.UUID
    flash_price: int = Field(ge=0)
    stock_limit: int = Field(ge=1)
    allow_voucher_stack: bool = False
    starts_at: datetime
    ends_at: datetime
    is_active: bool = True


class FlashSalePublic(SQLModel):
    id: uuid.UUID
    title: str
    product_id: uuid.UUID
    product_name: str
    product_image_url: str | None = None
    original_price: int
    flash_price: int
    discount_percent: int
    stock_limit: int
    sold_count: int
    remaining_qty: int
    allow_voucher_stack: bool
    starts_at: datetime
    ends_at: datetime
    server_now: datetime
    is_active: bool


class FlashSalesPublic(SQLModel):
    data: list[FlashSalePublic]
    count: int


class ProductVideo(SQLModel, table=True):
    __tablename__ = "product_videos"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    title: str = Field(min_length=1, max_length=180)
    caption: str | None = Field(default=None, max_length=350)
    video_url: str = Field(max_length=500)
    thumbnail_url: str = Field(max_length=500)
    product_id: uuid.UUID = Field(foreign_key="products.id", nullable=False, ondelete="CASCADE")
    category: str = Field(default="BAKING", max_length=40)
    view_count: int = Field(default=0, ge=0)
    is_active: bool = True
    created_at: datetime = Field(default_factory=get_datetime_utc)


class ProductVideoCreate(SQLModel):
    title: str = Field(min_length=1, max_length=180)
    caption: str | None = Field(default=None, max_length=350)
    video_url: str = Field(max_length=500)
    thumbnail_url: str = Field(max_length=500)
    product_id: uuid.UUID
    category: str = "BAKING"
    is_active: bool = True


class ProductVideoPublic(SQLModel):
    id: uuid.UUID
    title: str
    caption: str | None = None
    video_url: str
    thumbnail_url: str
    product_id: uuid.UUID
    product_name: str
    product_price: int
    category: str
    view_count: int
    is_active: bool


class ProductVideosPublic(SQLModel):
    data: list[ProductVideoPublic]
    count: int


class ProductMedia(SQLModel, table=True):
    __tablename__ = "product_media"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    product_id: uuid.UUID = Field(foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE")
    url: str = Field(max_length=500)
    media_type: str = Field(default="PRIMARY", max_length=20)
    source: str = Field(default="Demo Stock", max_length=120)
    license_info: str = Field(default="Unsplash License / Demo", max_length=160)
    verification_status: str = Field(default="UNVERIFIED", max_length=30)
    is_approved: bool = False
    created_at: datetime = Field(default_factory=get_datetime_utc)


class ProductMediaCreate(SQLModel):
    product_id: uuid.UUID
    url: str = Field(max_length=500)
    media_type: str = "PRIMARY"
    source: str = "UnoPizza Kitchen"
    license_info: str = "Owned by UnoPizza"
    verification_status: str = "VERIFIED_REAL"
    is_approved: bool = True


class ProductMediaUpdate(SQLModel):
    media_type: str | None = None
    source: str | None = None
    license_info: str | None = None
    verification_status: str | None = None
    is_approved: bool | None = None


class ProductMediaPublic(SQLModel):
    data: list[ProductMedia]
    count: int


class LoyaltyTransaction(SQLModel, table=True):
    __tablename__ = "loyalty_transactions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE")
    order_id: uuid.UUID | None = Field(default=None, foreign_key="orders.id", nullable=True, ondelete="SET NULL")
    points_delta: int
    reason: str = Field(max_length=255)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class LoyaltySummaryPublic(SQLModel):
    points_balance: int
    total_completed_spend: int
    completed_orders_count: int
    tier: str
    tier_label: str
    next_tier_spend: int | None = None
    referral_code: str
    transactions: list[LoyaltyTransaction] = []


class LoyaltyRedeemRequest(SQLModel):
    points_to_redeem: int = Field(ge=100, le=5000)


class LoyaltyRedeemResponse(SQLModel):
    voucher_code: str
    discount_amount: int
    remaining_points: int


class Notification(SQLModel, table=True):
    __tablename__ = "notifications"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE")
    title: str = Field(max_length=160)
    message: str = Field(max_length=400)
    notif_type: str = Field(default="ORDER", max_length=20)
    link_url: str | None = Field(default=None, max_length=255)
    is_read: bool = False
    created_at: datetime = Field(default_factory=get_datetime_utc)


class NotificationsPublic(SQLModel):
    data: list[Notification]
    unread_count: int
    count: int


class SupportTicket(SQLModel, table=True):
    __tablename__ = "support_tickets"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="user.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    guest_name: str | None = Field(default=None, max_length=120)
    guest_phone: str | None = Field(default=None, max_length=32, index=True)
    guest_email: str | None = Field(default=None, max_length=160)
    channel: str = Field(default="DELIVERY", max_length=30)
    branch_name: str | None = Field(default=None, max_length=160)
    order_id: uuid.UUID | None = Field(default=None, foreign_key="orders.id", nullable=True, ondelete="SET NULL")
    order_code: str | None = Field(default=None, max_length=64)
    issue_type: str = Field(max_length=30)
    description: str = Field(min_length=5, max_length=1000)
    evidence_url: str | None = Field(default=None, max_length=500)
    status: str = Field(default="OPEN", max_length=20)
    resolution_note: str | None = Field(default=None, max_length=500)
    resolved_by_id: uuid.UUID | None = Field(default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL")
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class SupportTicketCreate(SQLModel):
    guest_name: str | None = Field(default=None, max_length=120)
    guest_phone: str | None = Field(default=None, max_length=32)
    guest_email: str | None = Field(default=None, max_length=160)
    channel: str = Field(default="DELIVERY", max_length=30)
    branch_name: str | None = Field(default=None, max_length=160)
    order_code: str | None = Field(default=None, max_length=64)
    issue_type: str = Field(min_length=2, max_length=30)
    description: str = Field(min_length=5, max_length=1000)
    evidence_url: str | None = Field(default=None, max_length=500)


class SupportTicketResolve(SQLModel):
    status: Literal["OPEN", "IN_PROGRESS", "RESOLVED", "REJECTED"]
    resolution_note: str | None = Field(default=None, max_length=500)
    grant_voucher: bool = False
    voucher_discount_amount: int | None = Field(default=None, ge=10_000, le=500_000)
    voucher_min_order: int = Field(default=0, ge=0)
    voucher_valid_days: int = Field(default=30, ge=1, le=180)


class SupportTicketsPublic(SQLModel):
    data: list[SupportTicket]
    count: int


class Ingredient(SQLModel, table=True):
    __tablename__ = "ingredients"
    __table_args__ = (CheckConstraint("stock_qty >= 0", name="ck_ingredients_stock_non_negative"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    store_id: uuid.UUID | None = Field(default=None, foreign_key="stores.id", nullable=True, ondelete="SET NULL")
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="INGREDIENT", max_length=40)
    unit: str = Field(default="kg", max_length=20)
    stock_qty: float = Field(default=0.0, ge=0.0)
    min_threshold: float = Field(default=5.0, ge=0.0)
    cost_per_unit: int = Field(default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0"))
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class IngredientLog(SQLModel, table=True):
    __tablename__ = "ingredient_logs"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    ingredient_id: uuid.UUID = Field(foreign_key="ingredients.id", nullable=False, ondelete="RESTRICT")
    action: str = Field(max_length=20)
    qty_delta: float
    resulting_qty: float
    note: str | None = Field(default=None, max_length=300)
    actor_id: uuid.UUID | None = Field(default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL")
    created_at: datetime = Field(default_factory=get_datetime_utc)


class IngredientCreate(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = "INGREDIENT"
    unit: str = "kg"
    stock_qty: float = Field(default=0.0, ge=0.0)
    min_threshold: float = Field(default=5.0, ge=0.0)
    cost_per_unit: int = Field(default=0, ge=0)


class IngredientAdjustRequest(SQLModel):
    action: Literal["IN", "OUT", "ADJUST"]
    qty: float = Field(gt=0)
    note: str | None = Field(default=None, max_length=300)


class IngredientsPublic(SQLModel):
    data: list[Ingredient]
    low_stock_count: int
    count: int


class Driver(SQLModel, table=True):
    __tablename__ = "drivers"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID | None = Field(default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL")
    store_id: uuid.UUID | None = Field(default=None, foreign_key="stores.id", nullable=True, ondelete="SET NULL")
    full_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=8, max_length=20)
    vehicle_plate: str = Field(min_length=3, max_length=30)
    status: str = Field(default="AVAILABLE", max_length=20)
    active_sub_order_id: uuid.UUID | None = Field(
        default=None, foreign_key="sub_orders.id", nullable=True, ondelete="SET NULL"
    )
    completed_deliveries: int = Field(default=0, ge=0)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class DriverCreate(SQLModel):
    full_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=8, max_length=20)
    vehicle_plate: str = Field(min_length=3, max_length=30)
    store_id: uuid.UUID | None = None


class DriverAssignRequest(SQLModel):
    sub_order_id: uuid.UUID | None = None
    status: Literal["AVAILABLE", "BUSY", "OFFLINE"] = "BUSY"


class DriversPublic(SQLModel):
    data: list[Driver]
    count: int
