import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import BigInteger, Column, String
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class IngredientCategory(StrEnum):
    CRUST = "CRUST"
    SAUCE = "SAUCE"
    CHEESE = "CHEESE"
    MEAT = "MEAT"
    VEGGIE = "VEGGIE"


class IngredientBase(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    category: IngredientCategory = Field(
        sa_column=Column(String(20), nullable=False, index=True)
    )
    price: int = Field(
        default=0,
        ge=0,
        sa_column=Column(BigInteger, nullable=False, server_default="0"),
    )
    visual_key: str = Field(default="custom_topping", max_length=64)
    color_hex: str = Field(default="#D9534F", max_length=16)
    image_url: str | None = Field(default=None, max_length=500)
    layer_image_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=300)
    is_available: bool = Field(default=True)
    sort_order: int = Field(default=0)
    ingredient_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="ingredients.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    bom_qty_per_unit: float = Field(default=0.05, ge=0.0)


class Ingredient(IngredientBase, table=True):
    __tablename__ = "builder_ingredients"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class IngredientCreate(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    category: IngredientCategory
    price: int = Field(default=0, ge=0)
    visual_key: str = Field(default="custom_topping", max_length=64)
    color_hex: str = Field(default="#D9534F", max_length=16)
    image_url: str | None = Field(default=None, max_length=500)
    layer_image_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=300)
    is_available: bool = True
    sort_order: int = 0
    ingredient_id: uuid.UUID | None = None
    bom_qty_per_unit: float = Field(default=0.05, ge=0.0)


class IngredientUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: IngredientCategory | None = None
    price: int | None = Field(default=None, ge=0)
    visual_key: str | None = Field(default=None, max_length=64)
    color_hex: str | None = Field(default=None, max_length=16)
    image_url: str | None = Field(default=None, max_length=500)
    layer_image_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=300)
    is_available: bool | None = None
    sort_order: int | None = None
    ingredient_id: uuid.UUID | None = None
    bom_qty_per_unit: float | None = Field(default=None, ge=0.0)


class IngredientPublic(SQLModel):
    id: uuid.UUID
    name: str
    category: IngredientCategory
    price: int
    visual_key: str
    color_hex: str
    image_url: str | None = None
    layer_image_url: str | None = None
    description: str | None = None
    is_available: bool
    sort_order: int
    ingredient_id: uuid.UUID | None = None
    bom_qty_per_unit: float = 0.05
    created_at: datetime


class IngredientsPublic(SQLModel):
    data: list[IngredientPublic]
    count: int


class IngredientImageUploadResponse(SQLModel):
    image_url: str
    layer_image_url: str
    width: int
    height: int
    size_bytes: int
    format: str
