import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from pgvector.sqlalchemy import Vector
from pydantic import field_validator
from sqlalchemy import BigInteger, CheckConstraint, Column, String
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


def _validate_safe_image_url(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    lower = cleaned.lower()
    if not (
        lower.startswith("/")
        or lower.startswith("https://")
        or lower.startswith("http://")
    ):
        raise ValueError("image_url must be a relative path or http(s) URL")
    return cleaned


class FulfillmentType(StrEnum):
    INSTANT = "INSTANT"
    STANDARD = "STANDARD"


class ProductBase(SQLModel):
    name: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    fulfillment_type: FulfillmentType = Field(
        default=FulfillmentType.INSTANT,
        sa_column=Column(String(20), nullable=False),
    )
    base_price: int = Field(
        ge=0,
        sa_column=Column(BigInteger, nullable=False),
    )
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int = Field(default=500, ge=1, le=50_000)
    is_half_eligible: bool = False
    is_active: bool = True


class ProductCreate(SQLModel):
    name: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    fulfillment_type: FulfillmentType = FulfillmentType.INSTANT
    base_price: int = Field(ge=0)
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int = Field(default=500, ge=1, le=50_000)
    is_half_eligible: bool = False
    is_active: bool = True

    @field_validator("image_url")
    @classmethod
    def _check_image_url(cls, v: str | None) -> str | None:
        return _validate_safe_image_url(v)


class ProductUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    base_price: int | None = Field(default=None, ge=0)
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int | None = Field(default=None, ge=1, le=50_000)
    is_half_eligible: bool | None = None
    is_active: bool | None = None

    @field_validator("image_url")
    @classmethod
    def _check_image_url(cls, v: str | None) -> str | None:
        return _validate_safe_image_url(v)


class Product(ProductBase, table=True):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(
            "fulfillment_type = 'INSTANT' OR (stock_quantity IS NOT NULL AND stock_quantity >= 0)",
            name="ck_products_standard_stock_non_negative",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    store_id: uuid.UUID = Field(
        foreign_key="stores.id", nullable=False, index=True, ondelete="CASCADE"
    )
    embedding: Any = Field(default=None, sa_column=Column(Vector(768), nullable=True))
    embedding_provider: str | None = Field(default=None, max_length=40)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class ModifierGroupBase(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    is_required: bool = False
    min_select: int = Field(default=0, ge=0)
    max_select: int = Field(default=1, ge=1)


class ModifierGroupCreate(ModifierGroupBase):
    pass


class ModifierGroup(ModifierGroupBase, table=True):
    __tablename__ = "modifier_groups"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE"
    )


class ModifierBase(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    price_delta: int = Field(
        default=0,
        ge=0,
        sa_column=Column(BigInteger, nullable=False, server_default="0"),
    )
    is_available: bool = True


class ModifierCreate(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    price_delta: int = Field(default=0, ge=0)
    is_available: bool = True


class ModifierUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    price_delta: int | None = Field(default=None, ge=0)
    is_available: bool | None = None


class Modifier(ModifierBase, table=True):
    __tablename__ = "modifiers"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    group_id: uuid.UUID = Field(
        foreign_key="modifier_groups.id", nullable=False, index=True, ondelete="CASCADE"
    )


class ModifierPublic(SQLModel):
    id: uuid.UUID
    group_id: uuid.UUID
    name: str
    price_delta: int
    is_available: bool


class ModifierGroupPublic(ModifierGroupBase):
    id: uuid.UUID
    product_id: uuid.UUID


class ModifierGroupWithModifiers(ModifierGroupPublic):
    modifiers: list[ModifierPublic] = []


class ProductPublic(SQLModel):
    id: uuid.UUID
    store_id: uuid.UUID
    name: str
    description: str | None = None
    image_url: str | None = None
    fulfillment_type: FulfillmentType
    base_price: int
    stock_quantity: int | None = None
    weight_grams: int = 500
    is_half_eligible: bool
    is_active: bool
    created_at: datetime


class ProductDetailPublic(ProductPublic):
    modifier_groups: list[ModifierGroupWithModifiers] = []


class ProductsPublic(SQLModel):
    data: list[ProductPublic]
    count: int
