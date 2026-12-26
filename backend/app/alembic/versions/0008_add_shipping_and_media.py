"""Add 3PL shipments, webhook logs, store/product media & weight, and sub_order cancel_reason

Revision ID: 0008_add_shipping_and_media
Revises: 0007_reviews
Create Date: 2026-12-26 14:00:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision = "0008_add_shipping_and_media"
down_revision = "0007_reviews"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Extend stores, products, and sub_orders
    op.add_column("stores", sa.Column("cover_image_url", sa.String(length=500), nullable=True))
    op.add_column("stores", sa.Column("district_code", sa.String(length=32), nullable=True))
    op.add_column(
        "products",
        sa.Column(
            "weight_grams",
            sa.Integer(),
            nullable=False,
            server_default="500",
        ),
    )
    op.add_column("sub_orders", sa.Column("cancel_reason", sa.String(length=500), nullable=True))

    # 2. Create shipments table
    op.create_table(
        "shipments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("sub_order_id", sa.Uuid(), nullable=False),
        sa.Column("carrier", sa.String(length=20), nullable=False),
        sa.Column("service_code", sa.String(length=50), nullable=False),
        sa.Column("tracking_code", sa.String(length=100), nullable=False),
        sa.Column("carrier_order_id", sa.String(length=100), nullable=True),
        sa.Column(
            "carrier_status",
            sa.String(length=30),
            nullable=False,
            server_default="CREATED",
        ),
        sa.Column("shipping_fee", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("eta_minutes", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("driver_name", sa.String(length=120), nullable=True),
        sa.Column("driver_phone", sa.String(length=30), nullable=True),
        sa.Column("tracking_url", sa.String(length=500), nullable=True),
        sa.Column("is_mock", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "raw_response",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["sub_order_id"], ["sub_orders.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("sub_order_id"),
        sa.UniqueConstraint("tracking_code"),
    )
    op.create_index("ix_shipments_sub_order_id", "shipments", ["sub_order_id"])
    op.create_index("ix_shipments_tracking_code", "shipments", ["tracking_code"])

    # 3. Create shipment_webhook_logs table
    op.create_table(
        "shipment_webhook_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("shipment_id", sa.Uuid(), nullable=True),
        sa.Column("carrier", sa.String(length=20), nullable=False),
        sa.Column("idempotency_key", sa.String(length=180), nullable=False),
        sa.Column("tracking_code", sa.String(length=100), nullable=False),
        sa.Column("event_status", sa.String(length=50), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["shipment_id"], ["shipments.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("idempotency_key"),
    )
    op.create_index(
        "ix_shipment_webhook_logs_shipment_id",
        "shipment_webhook_logs",
        ["shipment_id"],
    )
    op.create_index(
        "ix_shipment_webhook_logs_idempotency_key",
        "shipment_webhook_logs",
        ["idempotency_key"],
    )
    op.create_index(
        "ix_shipment_webhook_logs_tracking_code",
        "shipment_webhook_logs",
        ["tracking_code"],
    )


def downgrade() -> None:
    op.drop_index("ix_shipment_webhook_logs_tracking_code", table_name="shipment_webhook_logs")
    op.drop_index(
        "ix_shipment_webhook_logs_idempotency_key", table_name="shipment_webhook_logs"
    )
    op.drop_index("ix_shipment_webhook_logs_shipment_id", table_name="shipment_webhook_logs")
    op.drop_table("shipment_webhook_logs")

    op.drop_index("ix_shipments_tracking_code", table_name="shipments")
    op.drop_index("ix_shipments_sub_order_id", table_name="shipments")
    op.drop_table("shipments")

    op.drop_column("sub_orders", "cancel_reason")
    op.drop_column("products", "weight_grams")
    op.drop_column("stores", "district_code")
    op.drop_column("stores", "cover_image_url")
