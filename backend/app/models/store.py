import uuid
from datetime import datetime, time
from enum import StrEnum

from sqlalchemy import Column, Index, String
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class StoreStatus(StrEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    SUSPENDED = "SUSPENDED"


class StoreBase(SQLModel):
    name: str = Field(min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    address: str = Field(min_length=2, max_length=255)
    district: str = Field(min_length=1, max_length=100)
    district_code: str | None = Field(default=None, max_length=32)
    ward_code: str | None = Field(default=None, max_length=32)
    phone: str | None = Field(default=None, max_length=20)
    cover_image_url: str | None = Field(default=None, max_length=500)
    open_time: time = Field(default=time(9, 0))
    close_time: time = Field(default=time(22, 0))
    is_accepting_orders: bool = True


class StoreCreate(StoreBase):
    pass


class StoreUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=500)
    address: str | None = Field(default=None, min_length=2, max_length=255)
    district: str | None = Field(default=None, min_length=1, max_length=100)
    district_code: str | None = Field(default=None, max_length=32)
    ward_code: str | None = Field(default=None, max_length=32)
    phone: str | None = Field(default=None, max_length=20)
    cover_image_url: str | None = Field(default=None, max_length=500)
    open_time: time | None = None
    close_time: time | None = None
    is_accepting_orders: bool | None = None


class StoreStatusUpdate(SQLModel):
    status: StoreStatus
    commission_rate: float | None = Field(default=None, ge=0.0, le=1.0)


class Store(StoreBase, table=True):
    __tablename__ = "stores"
    __table_args__ = (Index("ix_stores_status_district", "status", "district"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    status: StoreStatus = Field(
        default=StoreStatus.PENDING,
        sa_column=Column(String(20), nullable=False, server_default="PENDING"),
    )
    commission_rate: float | None = Field(default=None, ge=0.0, le=1.0)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class StorePublic(StoreBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    status: StoreStatus
    commission_rate: float | None = None
    is_open_now: bool = False
    created_at: datetime


class StoresPublic(SQLModel):
    data: list[StorePublic]
    count: int
