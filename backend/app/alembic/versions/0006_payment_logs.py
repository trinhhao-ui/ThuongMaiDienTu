"""Add payment_logs table

Revision ID: 0006_payment_logs
Revises: 0005_orders_and_sub_orders
Create Date: 2026-12-26 12:45:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision = "0006_payment_logs"
down_revision = "0005_orders_and_sub_orders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "payment_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("txn_ref", sa.String(length=64), nullable=False),
        sa.Column("gateway", sa.String(length=32), nullable=False),
        sa.Column("response_code", sa.String(length=16), nullable=False),
        sa.Column(
            "raw_payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "gateway",
            "txn_ref",
            "response_code",
            name="uq_payment_logs_gateway_txn_resp",
        ),
    )
    op.create_index("ix_payment_logs_order_id", "payment_logs", ["order_id"])
    op.create_index("ix_payment_logs_txn_ref", "payment_logs", ["txn_ref"])


def downgrade() -> None:
    op.drop_index("ix_payment_logs_txn_ref", table_name="payment_logs")
    op.drop_index("ix_payment_logs_order_id", table_name="payment_logs")
    op.drop_table("payment_logs")
