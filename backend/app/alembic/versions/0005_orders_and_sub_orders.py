"""Add orders, sub_orders, order_items and order_item_modifiers tables

Revision ID: 0005_orders_and_sub_orders
Revises: 0004_carts_and_vouchers
Create Date: 2026-12-26 12:40:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision = "0005_orders_and_sub_orders"
down_revision = "0004_carts_and_vouchers"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "orders",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("customer_id", sa.Uuid(), nullable=False),
        sa.Column("fulfillment_type", sa.String(length=20), nullable=False),
        sa.Column("payment_method", sa.String(length=20), nullable=False),
        sa.Column("payment_status", sa.String(length=20), nullable=False, server_default="UNPAID"),
        sa.Column("payment_txn_ref", sa.String(length=64), nullable=False),
        sa.Column("platform_voucher_id", sa.Uuid(), nullable=True),
        sa.Column("grand_total", sa.BigInteger(), nullable=False),
        sa.Column(
            "shipping_address_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["customer_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["platform_voucher_id"], ["vouchers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("payment_txn_ref"),
    )
    op.create_index("ix_orders_customer_id", "orders", ["customer_id"])
    op.create_index("ix_orders_payment_txn_ref", "orders", ["payment_txn_ref"])

    op.create_table(
        "sub_orders",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("store_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="PENDING"),
        sa.Column("store_voucher_id", sa.Uuid(), nullable=True),
        sa.Column("subtotal", sa.BigInteger(), nullable=False),
        sa.Column("store_discount", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("platform_discount_allocated", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("shipping_fee", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("commission_rate_snapshot", sa.Float(), nullable=False),
        sa.Column("customer_paid", sa.BigInteger(), nullable=False),
        sa.Column("platform_fee", sa.BigInteger(), nullable=False),
        sa.Column("merchant_payout", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["store_id"], ["stores.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["store_voucher_id"], ["vouchers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sub_orders_order_id", "sub_orders", ["order_id"])
    op.create_index("ix_sub_orders_store_id", "sub_orders", ["store_id"])
    op.create_index("ix_sub_orders_store_status", "sub_orders", ["store_id", "status"])

    op.create_table(
        "order_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("sub_order_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("second_half_product_id", sa.Uuid(), nullable=True),
        sa.Column("product_name_snapshot", sa.String(length=255), nullable=False),
        sa.Column("second_half_name_snapshot", sa.String(length=255), nullable=True),
        sa.Column("unit_price_snapshot", sa.BigInteger(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("line_total", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["sub_order_id"], ["sub_orders.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["second_half_product_id"], ["products.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_order_items_sub_order_id", "order_items", ["sub_order_id"])

    op.create_table(
        "order_item_modifiers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("order_item_id", sa.Uuid(), nullable=False),
        sa.Column("modifier_id", sa.Uuid(), nullable=True),
        sa.Column("modifier_name_snapshot", sa.String(length=120), nullable=False),
        sa.Column("price_delta_snapshot", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["order_item_id"], ["order_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["modifier_id"], ["modifiers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_order_item_modifiers_order_item_id", "order_item_modifiers", ["order_item_id"])


def downgrade() -> None:
    op.drop_index("ix_order_item_modifiers_order_item_id", table_name="order_item_modifiers")
    op.drop_table("order_item_modifiers")
    op.drop_index("ix_order_items_sub_order_id", table_name="order_items")
    op.drop_table("order_items")
    op.drop_index("ix_sub_orders_store_status", table_name="sub_orders")
    op.drop_index("ix_sub_orders_store_id", table_name="sub_orders")
    op.drop_index("ix_sub_orders_order_id", table_name="sub_orders")
    op.drop_table("sub_orders")
    op.drop_index("ix_orders_payment_txn_ref", table_name="orders")
    op.drop_index("ix_orders_customer_id", table_name="orders")
    op.drop_table("orders")
