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


class ProductCategory(StrEnum):
    PIZZA_SEAFOOD = "PIZZA_SEAFOOD"
    PIZZA_BEEF = "PIZZA_BEEF"
    PIZZA_SAUSAGE = "PIZZA_SAUSAGE"
    PIZZA_CHICKEN = "PIZZA_CHICKEN"
    PIZZA_CHEESE = "PIZZA_CHEESE"
    PIZZA_VEGGIE = "PIZZA_VEGGIE"
    PIZZA_SPECIAL = "PIZZA_SPECIAL"
    COMBO = "COMBO"
    PASTA = "PASTA"
    CHICKEN_SIDES = "CHICKEN_SIDES"
    SALAD = "SALAD"
    DRINK = "DRINK"
    DESSERT = "DESSERT"
    DIY_INGREDIENT = "DIY_INGREDIENT"


class ProductBase(SQLModel):
    name: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    category: str = Field(
        default=ProductCategory.PIZZA_SPECIAL.value,
        sa_column=Column(String(40), nullable=False, server_default="PIZZA_SPECIAL", index=True),
    )
    fulfillment_type: FulfillmentType = Field(
        default=FulfillmentType.INSTANT,
        sa_column=Column(String(20), nullable=False),
    )
    base_price: int = Field(
        ge=0,
        sa_column=Column(BigInteger, nullable=False),
    )
    compare_at_price: int | None = Field(
        default=None,
        ge=0,
        sa_column=Column(BigInteger, nullable=True),
    )
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int = Field(default=500, ge=1, le=50_000)
    is_half_eligible: bool = False
    is_featured: bool = False
    is_new: bool = False
    is_combo: bool = False
    is_sponsored: bool = False
    image_verified: bool = False
    spicy_level: int = Field(default=0, ge=0, le=3)
    allergens: str | None = Field(default=None, max_length=255)
    sold_count: int = Field(default=0, ge=0)
    is_active: bool = True


class ProductCreate(SQLModel):
    name: str = Field(min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    category: str = ProductCategory.PIZZA_SPECIAL.value
    fulfillment_type: FulfillmentType = FulfillmentType.INSTANT
    base_price: int = Field(ge=0)
    compare_at_price: int | None = Field(default=None, ge=0)
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int = Field(default=500, ge=1, le=50_000)
    is_half_eligible: bool = False
    is_featured: bool = False
    is_new: bool = False
    is_combo: bool = False
    is_sponsored: bool = False
    image_verified: bool = False
    spicy_level: int = Field(default=0, ge=0, le=3)
    allergens: str | None = Field(default=None, max_length=255)
    is_active: bool = True

    @field_validator("image_url")
    @classmethod
    def _check_image_url(cls, v: str | None) -> str | None:
        return _validate_safe_image_url(v)


class ProductUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    image_url: str | None = Field(default=None, max_length=500)
    category: str | None = Field(default=None, max_length=40)
    base_price: int | None = Field(default=None, ge=0)
    compare_at_price: int | None = Field(default=None, ge=0)
    stock_quantity: int | None = Field(default=None, ge=0)
    weight_grams: int | None = Field(default=None, ge=1, le=50_000)
    is_half_eligible: bool | None = None
    is_featured: bool | None = None
    is_new: bool | None = None
    is_combo: bool | None = None
    is_sponsored: bool | None = None
    image_verified: bool | None = None
    spicy_level: int | None = Field(default=None, ge=0, le=3)
    allergens: str | None = Field(default=None, max_length=255)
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
    store_name: str | None = None
    store_district: str | None = None
    name: str
    description: str | None = None
    image_url: str | None = None
    category: str = ProductCategory.PIZZA_SPECIAL.value
    fulfillment_type: FulfillmentType
    base_price: int
    compare_at_price: int | None = None
    stock_quantity: int | None = None
    weight_grams: int = 500
    is_half_eligible: bool
    is_featured: bool = False
    is_new: bool = False
    is_combo: bool = False
    is_sponsored: bool = False
    image_verified: bool = False
    spicy_level: int = 0
    allergens: str | None = None
    sold_count: int = 0
    is_active: bool
    branch_available: bool = True
    branch_unavailable_reason: str | None = None
    created_at: datetime


class UserFavorite(SQLModel, table=True):
    __tablename__ = "user_favorites"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class ProductDetailPublic(ProductPublic):
    modifier_groups: list[ModifierGroupWithModifiers] = []


class ProductsPublic(SQLModel):
    data: list[ProductPublic]
    count: int
