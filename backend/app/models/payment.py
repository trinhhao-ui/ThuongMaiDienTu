import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Column, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.models.order import PaymentStatus
from app.models.user import get_datetime_utc


class PaymentLog(SQLModel, table=True):
    __tablename__ = "payment_logs"
    __table_args__ = (
        UniqueConstraint(
            "gateway",
            "txn_ref",
            "response_code",
            name="uq_payment_logs_gateway_txn_resp",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    order_id: uuid.UUID = Field(
        foreign_key="orders.id", nullable=False, index=True, ondelete="RESTRICT"
    )
    txn_ref: str = Field(max_length=64, index=True)
    gateway: str = Field(max_length=32)
    response_code: str = Field(max_length=16)
    raw_payload: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSONB, nullable=False, server_default="{}"),
    )
    processed_at: datetime = Field(default_factory=get_datetime_utc)


class PaymentConfigPublic(SQLModel):
    enable_mock_payment: bool


class VNPayCreateUrlRequest(SQLModel):
    order_id: uuid.UUID


class VNPayCreateUrlResponse(SQLModel):
    payment_url: str
    txn_ref: str


class MockPaymentRequest(SQLModel):
    order_id: uuid.UUID
    success: bool = True


class PaymentStatusResponse(SQLModel):
    order_id: uuid.UUID
    txn_ref: str
    payment_status: PaymentStatus
    message: str
