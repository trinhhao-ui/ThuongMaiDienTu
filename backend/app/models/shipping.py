import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import BigInteger, Column, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.models.catalog import FulfillmentType
from app.models.user import get_datetime_utc


class ShippingCarrier(StrEnum):
    AHAMOVE = "AHAMOVE"
    GHN = "GHN"


class CarrierStatus(StrEnum):
    CREATED = "CREATED"
    ASSIGNING = "ASSIGNING"
    ACCEPTED = "ACCEPTED"
    PICKED_UP = "PICKED_UP"
    DELIVERING = "DELIVERING"
    DELIVERY_FAILED = "DELIVERY_FAILED"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"


class Shipment(SQLModel, table=True):
    __tablename__ = "shipments"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sub_order_id: uuid.UUID = Field(
        foreign_key="sub_orders.id",
        nullable=False,
        unique=True,
        index=True,
        ondelete="CASCADE",
    )
    carrier: ShippingCarrier = Field(sa_column=Column(String(20), nullable=False))
    service_code: str = Field(max_length=50)
    tracking_code: str = Field(max_length=100, unique=True, index=True)
    carrier_order_id: str | None = Field(default=None, max_length=100)
    carrier_status: CarrierStatus = Field(
        default=CarrierStatus.CREATED,
        sa_column=Column(String(30), nullable=False, server_default="CREATED"),
    )
    shipping_fee: int = Field(
        default=0,
        ge=0,
        sa_column=Column(BigInteger, nullable=False, server_default="0"),
    )
    eta_minutes: int = Field(default=30, ge=0)
    driver_name: str | None = Field(default=None, max_length=120)
    driver_phone: str | None = Field(default=None, max_length=30)
    tracking_url: str | None = Field(default=None, max_length=500)
    is_mock: bool = Field(default=True)
    raw_response: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSONB, nullable=False, server_default="{}"),
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class ShipmentWebhookLog(SQLModel, table=True):
    __tablename__ = "shipment_webhook_logs"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    shipment_id: uuid.UUID | None = Field(
        default=None,
        foreign_key="shipments.id",
        nullable=True,
        index=True,
        ondelete="SET NULL",
    )
    carrier: ShippingCarrier = Field(sa_column=Column(String(20), nullable=False))
    idempotency_key: str = Field(max_length=180, unique=True, index=True)
    tracking_code: str = Field(max_length=100, index=True)
    event_status: str = Field(max_length=50)
    payload: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSONB, nullable=False, server_default="{}"),
    )
    processed_at: datetime = Field(default_factory=get_datetime_utc)


# --- API Schemas ---
class ShippingConfigPublic(SQLModel):
    enable_mock_shipping: bool


class ShippingQuoteRequest(SQLModel):
    store_id: uuid.UUID
    to_district: str = Field(min_length=1, max_length=100)
    to_city: str = Field(default="TP.HCM", min_length=1, max_length=100)
    fulfillment_type: FulfillmentType
    weight_grams: int = Field(default=500, ge=1, le=50_000)


class ShippingQuoteResponse(SQLModel):
    carrier: ShippingCarrier
    service_code: str
    shipping_fee: int
    eta_minutes: int
    is_mock: bool
    breakdown: str


class DeliveryDistanceCheckRequest(SQLModel):
    store_id: uuid.UUID
    address_line: str = Field(min_length=1, max_length=255)
    district: str = Field(min_length=1, max_length=100)
    city: str = Field(default="TP.HCM", min_length=1, max_length=100)


class SuggestedStorePublic(SQLModel):
    store_id: str
    store_name: str
    store_address: str
    distance_km: float


class DeliveryDistanceCheckResponse(SQLModel):
    store_id: str
    store_name: str
    store_address: str
    store_lat: float
    store_lng: float
    customer_address: str
    customer_lat: float
    customer_lng: float
    distance_km: float
    max_radius_km: float
    is_deliverable: bool
    method: str
    message: str
    suggested_stores: list[SuggestedStorePublic] = []


class NearestBranchRequest(SQLModel):
    address_line: str = Field(min_length=1, max_length=255)
    district: str = Field(min_length=1, max_length=100)
    city: str = Field(default="TP.HCM", min_length=1, max_length=100)


class NearestBranchResponse(SQLModel):
    store_id: str
    store_name: str
    store_address: str
    store_district: str
    distance_km: float
    max_radius_km: float
    is_deliverable: bool
    message: str
    alternatives: list[SuggestedStorePublic] = []


class ShipmentPublic(SQLModel):
    id: uuid.UUID
    sub_order_id: uuid.UUID
    carrier: ShippingCarrier
    service_code: str
    tracking_code: str
    carrier_order_id: str | None = None
    carrier_status: CarrierStatus
    shipping_fee: int
    eta_minutes: int
    driver_name: str | None = None
    driver_phone: str | None = None
    tracking_url: str | None = None
    is_mock: bool
    created_at: datetime
    updated_at: datetime


class WebhookSimulateRequest(SQLModel):
    sub_order_id: uuid.UUID
    event_status: CarrierStatus
    driver_name: str | None = Field(default=None, max_length=120)
    driver_phone: str | None = Field(default=None, max_length=30)
    cancel_reason: str | None = Field(default=None, max_length=500)


class WebhookAckResponse(SQLModel):
    status: str = "ok"
    idempotent: bool = False
    tracking_code: str
    carrier_status: CarrierStatus
    sub_order_status: str
