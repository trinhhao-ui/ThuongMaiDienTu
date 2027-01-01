"""Per-branch product availability overrides for UnoPizza chain-store model."""

import uuid
from datetime import datetime

from sqlalchemy import UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class StoreProductAvailability(SQLModel, table=True):
    __tablename__ = "store_product_availability"
    __table_args__ = (
        UniqueConstraint(
            "store_id", "product_id", name="uq_store_product_availability"
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    store_id: uuid.UUID = Field(
        foreign_key="stores.id", nullable=False, index=True, ondelete="CASCADE"
    )
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, index=True, ondelete="CASCADE"
    )
    is_available: bool = Field(default=True)
    unavailable_reason: str | None = Field(default=None, max_length=255)
    stock_override: int | None = Field(default=None, ge=0)
    updated_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL"
    )
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class StoreProductAvailabilityUpdate(SQLModel):
    store_id: uuid.UUID | None = None
    is_available: bool = True
    unavailable_reason: str | None = Field(default=None, max_length=255)
    stock_override: int | None = Field(default=None, ge=0)


class BranchProductStatusPublic(SQLModel):
    product_id: uuid.UUID
    product_name: str
    category: str
    base_price: int
    image_url: str | None = None
    is_active_global: bool
    store_id: uuid.UUID
    store_name: str
    is_available: bool
    unavailable_reason: str | None = None
    bom_shortage_reason: str | None = None
    effective_available: bool
    stock_override: int | None = None


class BranchProductStatusesPublic(SQLModel):
    store_id: uuid.UUID
    store_name: str
    data: list[BranchProductStatusPublic]
    count: int
