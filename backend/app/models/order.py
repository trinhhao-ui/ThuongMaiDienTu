import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import BigInteger, Column, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import Field, SQLModel

from app.models.cart import CartPublic, CartType
from app.models.catalog import FulfillmentType
from app.models.shipping import ShipmentPublic
from app.models.user import get_datetime_utc


class OrderStatus(StrEnum):
    PENDING = "PENDING"
    PREPARING = "PREPARING"
    PACKING = "PACKING"
    DISPATCHING = "DISPATCHING"
    DELIVERING = "DELIVERING"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class DeliveryMode(StrEnum):
    DELIVERY = "DELIVERY"
    PICKUP = "PICKUP"


class TrackerStage(StrEnum):
    PENDING = "PENDING"
    CONFIRMED = "CONFIRMED"
    PREPPING = "PREPPING"
    MAKING = "MAKING"
    BAKING = "BAKING"
    READY = "READY"
    DELIVERING = "DELIVERING"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class PaymentMethod(StrEnum):
    COD = "COD"
    VNPAY = "VNPAY"
    MOCK = "MOCK"


class PaymentStatus(StrEnum):
    UNPAID = "UNPAID"
    PAID = "PAID"
    FAILED = "FAILED"
    REFUND_REQUIRED = "REFUND_REQUIRED"
    PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"
    REFUNDED = "REFUNDED"


class RefundStatus(StrEnum):
    PENDING = "PENDING"
    COMPLETED = "COMPLETED"
    REJECTED = "REJECTED"


class Order(SQLModel, table=True):
    __tablename__ = "orders"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    customer_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="RESTRICT"
    )
    store_id: uuid.UUID | None = Field(
        default=None, foreign_key="stores.id", nullable=True, index=True, ondelete="SET NULL"
    )
    fulfillment_type: FulfillmentType = Field(sa_column=Column(String(20), nullable=False))
    payment_method: PaymentMethod = Field(sa_column=Column(String(20), nullable=False))
    payment_status: PaymentStatus = Field(
        default=PaymentStatus.UNPAID,
        sa_column=Column(String(20), nullable=False, server_default="UNPAID"),
    )
    payment_txn_ref: str = Field(max_length=64, unique=True, index=True)
    platform_voucher_id: uuid.UUID | None = Field(
        default=None, foreign_key="vouchers.id", nullable=True, ondelete="SET NULL"
    )
    shipping_voucher_id: uuid.UUID | None = Field(
        default=None, foreign_key="vouchers.id", nullable=True, ondelete="SET NULL"
    )
    grand_total: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    refund_required_amount: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    shipping_address_snapshot: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=Column(JSONB, nullable=False, server_default="{}"),
    )
    delivery_mode: str = Field(
        default=DeliveryMode.DELIVERY.value,
        sa_column=Column(String(20), nullable=False, server_default="DELIVERY"),
    )
    scheduled_at: datetime | None = Field(default=None)
    customer_note: str | None = Field(default=None, max_length=500)
    pii_consent_accepted_at: datetime | None = Field(default=None)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class SubOrder(SQLModel, table=True):
    __tablename__ = "sub_orders"
    __table_args__ = (Index("ix_sub_orders_store_status", "store_id", "status"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    order_id: uuid.UUID = Field(
        foreign_key="orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    store_id: uuid.UUID = Field(
        foreign_key="stores.id", nullable=False, index=True, ondelete="RESTRICT"
    )
    status: OrderStatus = Field(
        default=OrderStatus.PENDING,
        sa_column=Column(String(20), nullable=False, server_default="PENDING"),
    )
    tracker_stage: str = Field(
        default=TrackerStage.PENDING.value,
        sa_column=Column(String(30), nullable=False, server_default="PENDING"),
    )
    store_voucher_id: uuid.UUID | None = Field(
        default=None, foreign_key="vouchers.id", nullable=True, ondelete="SET NULL"
    )
    subtotal: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    store_discount: int = Field(default=0, ge=0, sa_column=Column(BigInteger, nullable=False))
    platform_discount_allocated: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False)
    )
    original_shipping_fee: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    store_shipping_subsidy: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    platform_shipping_subsidy: int = Field(
        default=0, ge=0, sa_column=Column(BigInteger, nullable=False, server_default="0")
    )
    shipping_fee: int = Field(default=0, ge=0, sa_column=Column(BigInteger, nullable=False))
    commission_rate_snapshot: float = Field(ge=0.0, le=1.0)
    customer_paid: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    platform_fee: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    # Signed BigInteger: may go negative when store_shipping_subsidy exceeds net - platform_fee
    merchant_payout: int = Field(sa_column=Column(BigInteger, nullable=False))
    cancel_reason: str | None = Field(default=None, max_length=500)
    created_at: datetime = Field(default_factory=get_datetime_utc)
    updated_at: datetime = Field(default_factory=get_datetime_utc)


class CheckoutIdempotency(SQLModel, table=True):
    __tablename__ = "checkout_idempotency"
    __table_args__ = (
        Index("ix_checkout_idempotency_user_key", "user_id", "idempotency_key", unique=True),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    idempotency_key: str = Field(max_length=128)
    order_id: uuid.UUID = Field(
        foreign_key="orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class RefundRecord(SQLModel, table=True):
    __tablename__ = "refund_records"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    order_id: uuid.UUID = Field(
        foreign_key="orders.id", nullable=False, index=True, ondelete="RESTRICT"
    )
    sub_order_id: uuid.UUID | None = Field(
        default=None, foreign_key="sub_orders.id", nullable=True, index=True, ondelete="SET NULL"
    )
    amount: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    reason: str = Field(max_length=500)
    status: RefundStatus = Field(
        default=RefundStatus.PENDING,
        sa_column=Column(String(20), nullable=False, server_default="PENDING"),
    )
    gateway_refund_id: str | None = Field(default=None, max_length=120)
    evidence_url: str | None = Field(default=None, max_length=500)
    requested_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL"
    )
    resolved_at: datetime | None = Field(default=None)
    resolved_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL"
    )
    resolution_note: str | None = Field(default=None, max_length=500)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class OrderItem(SQLModel, table=True):
    __tablename__ = "order_items"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sub_order_id: uuid.UUID = Field(
        foreign_key="sub_orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    product_id: uuid.UUID = Field(
        foreign_key="products.id", nullable=False, ondelete="RESTRICT"
    )
    flash_sale_id: uuid.UUID | None = Field(
        default=None, foreign_key="flash_sales.id", nullable=True, ondelete="SET NULL"
    )
    second_half_product_id: uuid.UUID | None = Field(
        default=None, foreign_key="products.id", nullable=True, ondelete="SET NULL"
    )
    product_name_snapshot: str = Field(max_length=255)
    second_half_name_snapshot: str | None = Field(default=None, max_length=255)
    unit_price_snapshot: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    quantity: int = Field(ge=1)
    line_total: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))
    note: str | None = Field(default=None, max_length=300)
    custom_config: dict[str, Any] | None = Field(
        default=None,
        sa_column=Column(JSONB, nullable=True),
    )


class OrderStatusHistory(SQLModel, table=True):
    __tablename__ = "order_status_history"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sub_order_id: uuid.UUID = Field(
        foreign_key="sub_orders.id", nullable=False, index=True, ondelete="CASCADE"
    )
    status: str = Field(max_length=20)
    tracker_stage: str = Field(max_length=30)
    note: str | None = Field(default=None, max_length=500)
    changed_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", nullable=True, ondelete="SET NULL"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class OrderItemModifier(SQLModel, table=True):
    __tablename__ = "order_item_modifiers"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    order_item_id: uuid.UUID = Field(
        foreign_key="order_items.id", nullable=False, index=True, ondelete="CASCADE"
    )
    modifier_id: uuid.UUID | None = Field(
        default=None, foreign_key="modifiers.id", nullable=True, ondelete="SET NULL"
    )
    modifier_name_snapshot: str = Field(max_length=120)
    price_delta_snapshot: int = Field(ge=0, sa_column=Column(BigInteger, nullable=False))


# --- API Schemas ---
class CheckoutRequest(SQLModel):
    fulfillment_type: FulfillmentType
    store_id: uuid.UUID | None = None
    payment_method: PaymentMethod = PaymentMethod.COD
    delivery_mode: DeliveryMode = DeliveryMode.DELIVERY
    scheduled_at: datetime | None = None
    customer_note: str | None = Field(default=None, max_length=500)
    address_id: uuid.UUID | None = None
    shipping_address: dict[str, Any] | None = None
    store_voucher_codes: dict[str, str] = Field(default_factory=dict)
    platform_voucher_code: str | None = None
    shipping_voucher_code: str | None = None
    pii_consent_accepted: bool = False


class SubOrderStatusUpdate(SQLModel):
    status: OrderStatus | None = None
    tracker_stage: TrackerStage | None = None
    note: str | None = Field(default=None, max_length=500)
    cancel_reason: str | None = Field(default=None, max_length=500)


class OrderStatusHistoryPublic(SQLModel):
    id: uuid.UUID
    sub_order_id: uuid.UUID
    status: str
    tracker_stage: str
    note: str | None = None
    created_at: datetime


class SubOrderCancelRequest(SQLModel):
    cancel_reason: str | None = Field(default=None, max_length=500)


class ReorderResponse(SQLModel):
    cart_type: CartType
    added_count: int
    skipped_items: list[str] = []
    cart: CartPublic


class OrderItemModifierPublic(SQLModel):
    id: uuid.UUID
    modifier_name_snapshot: str
    price_delta_snapshot: int


class OrderItemPublic(SQLModel):
    id: uuid.UUID
    product_id: uuid.UUID
    second_half_product_id: uuid.UUID | None = None
    product_name_snapshot: str
    second_half_name_snapshot: str | None = None
    unit_price_snapshot: int
    quantity: int
    line_total: int
    note: str | None = None
    custom_config: dict[str, Any] | None = None
    modifiers: list[OrderItemModifierPublic] = []


class SubOrderPublic(SQLModel):
    id: uuid.UUID
    order_id: uuid.UUID
    store_id: uuid.UUID
    store_name: str = ""
    fulfillment_type: FulfillmentType | None = None
    payment_method: PaymentMethod | None = None
    payment_status: PaymentStatus | None = None
    shipping_address_snapshot: dict[str, Any] = Field(default_factory=dict)
    has_reviewed: bool = False
    status: OrderStatus
    tracker_stage: str = TrackerStage.PENDING.value
    subtotal: int
    store_discount: int
    platform_discount_allocated: int
    original_shipping_fee: int = 0
    store_shipping_subsidy: int = 0
    platform_shipping_subsidy: int = 0
    shipping_fee: int
    commission_rate_snapshot: float
    customer_paid: int
    platform_fee: int
    merchant_payout: int
    cancel_reason: str | None = None
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemPublic] = []
    shipment: ShipmentPublic | None = None
    status_history: list[OrderStatusHistoryPublic] = []


class OrderPublic(SQLModel):
    id: uuid.UUID
    customer_id: uuid.UUID
    store_id: uuid.UUID | None = None
    store_name: str | None = None
    store_address: str | None = None
    fulfillment_type: FulfillmentType
    payment_method: PaymentMethod
    payment_status: PaymentStatus
    payment_txn_ref: str
    delivery_mode: str = DeliveryMode.DELIVERY.value
    scheduled_at: datetime | None = None
    customer_note: str | None = None
    grand_total: int
    refund_required_amount: int = 0
    shipping_address_snapshot: dict[str, Any]
    pii_consent_accepted_at: datetime | None = None
    created_at: datetime
    sub_orders: list[SubOrderPublic] = []


class OrdersPublic(SQLModel):
    data: list[OrderPublic]
    count: int


class SubOrdersPublic(SQLModel):
    data: list[SubOrderPublic]
    count: int


class RefundRequestCreate(SQLModel):
    sub_order_id: uuid.UUID | None = None
    amount: int | None = Field(default=None, gt=0)
    reason: str = Field(min_length=5, max_length=500)
    evidence_url: str | None = Field(default=None, max_length=500)


class RefundRecordResolveRequest(SQLModel):
    status: RefundStatus
    resolution_note: str | None = Field(default=None, max_length=500)
    gateway_refund_id: str | None = Field(default=None, max_length=120)


class RefundRecordPublic(SQLModel):
    id: uuid.UUID
    order_id: uuid.UUID
    sub_order_id: uuid.UUID | None = None
    payment_txn_ref: str = ""
    order_payment_status: PaymentStatus | None = None
    amount: int
    reason: str
    status: RefundStatus
    gateway_refund_id: str | None = None
    evidence_url: str | None = None
    requested_by_id: uuid.UUID | None = None
    resolved_at: datetime | None = None
    resolved_by_id: uuid.UUID | None = None
    resolution_note: str | None = None
    created_at: datetime


class RefundRecordsPublic(SQLModel):
    data: list[RefundRecordPublic]
    count: int
