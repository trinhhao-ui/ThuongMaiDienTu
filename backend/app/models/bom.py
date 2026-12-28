"""Bill of Materials (BOM) models: ProductRecipe & OrderIngredientDeduction."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class ProductRecipe(SQLModel, table=True):
    __tablename__ = "product_recipes"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE"
    )
    ingredient_id: uuid.UUID = Field(
        foreign_key="ingredients.id", nullable=False, index=True, ondelete="CASCADE"
    )
    size_code: str | None = Field(default=None, max_length=16)  # S, M, L or None (all)
    crust_code: str | None = Field(default=None, max_length=24)  # thin, thick, cheese, sausage
    qty_per_unit: float = Field(gt=0)
    wastage_pct: float = Field(default=0.0, ge=0.0, le=50.0)
    note: str | None = Field(default=None, max_length=255)
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class ProductRecipeCreate(SQLModel):
    product_id: uuid.UUID
    ingredient_id: uuid.UUID
    size_code: str | None = Field(default=None, max_length=16)
    crust_code: str | None = Field(default=None, max_length=24)
    qty_per_unit: float = Field(gt=0)
    wastage_pct: float = Field(default=0.0, ge=0.0, le=50.0)
    note: str | None = Field(default=None, max_length=255)


class ProductRecipePublic(SQLModel):
    id: uuid.UUID
    product_id: uuid.UUID
    product_name: str | None = None
    ingredient_id: uuid.UUID
    ingredient_name: str | None = None
    ingredient_unit: str | None = None
    size_code: str | None = None
    crust_code: str | None = None
    qty_per_unit: float
    wastage_pct: float
    note: str | None = None
    created_at: datetime


class ProductRecipesPublic(SQLModel):
    data: list[ProductRecipePublic]
    count: int


class OrderIngredientDeduction(SQLModel, table=True):
    __tablename__ = "order_ingredient_deductions"
    __table_args__ = (
        UniqueConstraint(
            "sub_order_id",
            "ingredient_id",
            name="uq_order_ingredient_deduction_sub_ing",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sub_order_id: uuid.UUID = Field(
        foreign_key="sub_orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    ingredient_id: uuid.UUID = Field(
        foreign_key="ingredients.id", nullable=False, index=True, ondelete="CASCADE"
    )
    qty_deducted: float = Field(ge=0.0)
    status: str = Field(default="DEDUCTED", max_length=20)  # DEDUCTED | RELEASED | WASTED
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class BomConsumptionReportItem(SQLModel):
    ingredient_id: uuid.UUID
    ingredient_name: str
    unit: str
    total_deducted: float
    total_wasted: float
    current_stock: float
    min_threshold: float


class BomConsumptionReportPublic(SQLModel):
    data: list[BomConsumptionReportItem]
    count: int
