"""Table Reservation, Birthday Party & Event Booking models."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import BigInteger, Column
from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc

BookingTypeLiteral = Literal[
    "TABLE",
    "BIRTHDAY",
    "FAMILY_PARTY",
    "CORPORATE",
    "KIDS_PARTY",
]

SeatingAreaLiteral = Literal[
    "INDOOR",
    "WINDOW",
    "PRIVATE_ROOM",
    "OUTDOOR",
]

BookingStatusLiteral = Literal[
    "PENDING",
    "CONFIRMED",
    "ARRIVED",
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
]


class TableBooking(SQLModel, table=True):
    __tablename__ = "table_bookings"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    booking_code: str = Field(max_length=40, unique=True, index=True)
    user_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="user.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    store_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="stores.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    branch_name: str = Field(max_length=160)
    branch_address: str | None = Field(default=None, max_length=255)
    idempotency_key: str | None = Field(default=None, max_length=128, index=True)
    duration_minutes: int = Field(default=90, ge=30, le=360)
    booking_type: str = Field(default="TABLE", max_length=30, index=True)
    package_code: str | None = Field(default=None, max_length=40)
    guest_name: str = Field(min_length=2, max_length=120)
    guest_phone: str = Field(min_length=8, max_length=32, index=True)
    guest_email: str | None = Field(default=None, max_length=160)
    guest_count: int = Field(default=2, ge=1, le=120)
    booking_date: str = Field(max_length=16, index=True)  # YYYY-MM-DD
    booking_time: str = Field(max_length=16)  # HH:MM
    seating_area: str = Field(default="INDOOR", max_length=30)
    decor_request: str | None = Field(default=None, max_length=500)
    special_notes: str | None = Field(default=None, max_length=800)
    estimated_budget: int = Field(
        default=0,
        ge=0,
        sa_column=Column(BigInteger, nullable=False, server_default="0"),
    )
    status: str = Field(default="PENDING", max_length=20, index=True)
    staff_note: str | None = Field(default=None, max_length=500)
    handled_by_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="user.id",
        nullable=True,
        ondelete="SET NULL",
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class TableBookingCreate(SQLModel):
    store_id: uuid.UUID | None = None
    branch_name: str = Field(min_length=2, max_length=160)
    booking_type: BookingTypeLiteral = "TABLE"
    package_code: str | None = Field(default=None, max_length=40)
    guest_name: str = Field(min_length=2, max_length=120)
    guest_phone: str = Field(min_length=8, max_length=32)
    guest_email: str | None = Field(default=None, max_length=160)
    guest_count: int = Field(default=2, ge=1, le=120)
    booking_date: str = Field(min_length=8, max_length=16)
    booking_time: str = Field(min_length=4, max_length=16)
    seating_area: SeatingAreaLiteral = "INDOOR"
    decor_request: str | None = Field(default=None, max_length=500)
    special_notes: str | None = Field(default=None, max_length=800)


class TableBookingUpdateAdmin(SQLModel):
    status: BookingStatusLiteral
    staff_note: str | None = Field(default=None, max_length=500)


class TableBookingCancelGuest(SQLModel):
    guest_phone: str | None = Field(default=None, max_length=32)


class TableBookingsPublic(SQLModel):
    data: list[TableBooking]
    count: int


class BookingSlotAvailability(SQLModel):
    time: str
    is_past: bool
    is_outside_hours: bool
    booked_guests: int
    seating_capacity: int
    remaining_seats: int
    is_available: bool


class BookingAvailabilityPublic(SQLModel):
    store_id: uuid.UUID
    store_name: str
    store_address: str
    open_time: str
    close_time: str
    seating_capacity: int
    booking_date: str
    server_now_vn: str
    slots: list[BookingSlotAvailability]


class PartyPackagePublic(SQLModel):
    code: str
    name: str
    booking_type: BookingTypeLiteral
    tagline: str
    price_vnd: int
    min_guests: int
    max_guests: int
    badge: str
    includes: list[str]
    default_decor: str
