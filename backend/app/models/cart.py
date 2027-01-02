import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any, Literal

from sqlalchemy import Column, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class CartType(StrEnum):
    INSTANT = "INSTANT"
    STANDARD = "STANDARD"


class Cart(SQLModel, table=True):
    __tablename__ = "carts"
    __table_args__ = (UniqueConstraint("user_id", "cart_type", name="uq_carts_user_type"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    cart_type: CartType = Field(sa_column=Column(String(20), nullable=False))
    store_id: uuid.UUID | None = Field(
        default=None, foreign_key="stores.id", nullable=True, index=True, ondelete="SET NULL"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class CartItem(SQLModel, table=True):
    __tablename__ = "cart_items"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    cart_id: uuid.UUID = Field(
        foreign_key="carts.id", nullable=False, index=True, ondelete="CASCADE"
    )
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE"
    )
    second_half_product_id: uuid.UUID | None = Field(
        default=None, foreign_key="products.id", nullable=True, ondelete="SET NULL"
    )
    quantity: int = Field(default=1, ge=1)
    selected_modifier_ids: list[str] = Field(
        default_factory=list,
        sa_column=Column(JSONB, nullable=False, server_default="[]"),
    )
    note: str | None = Field(default=None, max_length=300)
    custom_config: dict[str, Any] | None = Field(
        default=None,
        sa_column=Column(JSONB, nullable=True),
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class CartItemAdd(SQLModel):
    product_id: uuid.UUID
    store_id: uuid.UUID | None = None
    second_half_product_id: uuid.UUID | None = None
    quantity: int = Field(default=1, ge=1)
    selected_modifier_ids: list[uuid.UUID] = Field(default_factory=list)
    note: str | None = Field(default=None, max_length=300)
    replace_cart: bool = False


class CartItemUpdate(SQLModel):
    quantity: int = Field(ge=1)
    selected_modifier_ids: list[uuid.UUID] | None = None
    second_half_product_id: uuid.UUID | None = None
    clear_second_half: bool = False
    note: str | None = Field(default=None, max_length=300)
    update_note: bool = False


class CartSwitchStoreRequest(SQLModel):
    store_id: uuid.UUID
    cart_type: CartType | None = None


class CustomPizzaCartRequest(SQLModel):
    pizza_name: str = Field(default="UnoPizza Tự Tạo", min_length=1, max_length=120)
    size: Literal["S", "M", "L"] = "M"
    ingredient_ids: list[uuid.UUID] = Field(default_factory=list)
    quantity: int = Field(default=1, ge=1)
    note: str | None = Field(default=None, max_length=300)
    store_id: uuid.UUID | None = None
    replace_cart: bool = False


class CartItemPublic(SQLModel):
    id: uuid.UUID
    product_id: uuid.UUID
    store_id: uuid.UUID
    store_name: str
    product_name: str
    product_category: str | None = None
    product_image_url: str | None = None
    second_half_product_id: uuid.UUID | None = None
    second_half_product_name: str | None = None
    quantity: int
    selected_modifier_ids: list[uuid.UUID] = []
    selected_modifier_names: list[str] = []
    note: str | None = None
    custom_config: dict[str, Any] | None = None
    unit_price: int
    line_total: int
    weight_grams: int = 500
    is_available: bool = True
    unavailable_reason: str | None = None


class CartPublic(SQLModel):
    id: uuid.UUID
    cart_type: CartType
    store_id: uuid.UUID | None = None
    store_name: str | None = None
    store_address: str | None = None
    store_district: str | None = None
    items: list[CartItemPublic] = []
    subtotal: int = 0
    item_count: int = 0
    store_ids: list[uuid.UUID] = []
    meta: dict[str, Any] = {}
