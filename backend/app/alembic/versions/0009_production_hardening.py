"""Production hardening: refunds, idempotency, voucher usages, shipping subsidies, embedding provider, soft-delete & RESTRICT FKs

Revision ID: 0009_production_hardening
Revises: 0008_add_shipping_and_media
Create Date: 2026-12-26 22:05:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "0009_production_hardening"
down_revision = "0008_add_shipping_and_media"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Extend existing tables
    op.add_column("user", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("user_addresses", sa.Column("ward_code", sa.String(length=32), nullable=True))
    op.add_column("stores", sa.Column("ward_code", sa.String(length=32), nullable=True))
    op.add_column("stores", sa.Column("phone", sa.String(length=20), nullable=True))
    op.add_column(
        "products",
        sa.Column("embedding_provider", sa.String(length=40), nullable=True),
    )
    op.add_column(
        "vouchers",
        sa.Column("max_uses_per_user", sa.Integer(), nullable=True),
    )
    op.add_column(
        "orders",
        sa.Column(
            "refund_required_amount",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "sub_orders",
        sa.Column(
            "original_shipping_fee",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "sub_orders",
        sa.Column(
            "store_shipping_subsidy",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "sub_orders",
        sa.Column(
            "platform_shipping_subsidy",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.execute("UPDATE sub_orders SET original_shipping_fee = shipping_fee WHERE original_shipping_fee = 0;")

    # 2. Switch financial FKs (orders.customer_id, sub_orders.store_id) from CASCADE -> RESTRICT
    op.drop_constraint("orders_customer_id_fkey", "orders", type_="foreignkey")
    op.create_foreign_key(
        "orders_customer_id_fkey",
        "orders",
        "user",
        ["customer_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.drop_constraint("sub_orders_store_id_fkey", "sub_orders", type_="foreignkey")
    op.create_foreign_key(
        "sub_orders_store_id_fkey",
        "sub_orders",
        "stores",
        ["store_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    # 3. Create checkout_idempotency table
    op.create_table(
        "checkout_idempotency",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_checkout_idempotency_user_id", "checkout_idempotency", ["user_id"])
    op.create_index("ix_checkout_idempotency_order_id", "checkout_idempotency", ["order_id"])
    op.create_index(
        "ix_checkout_idempotency_user_key",
        "checkout_idempotency",
        ["user_id", "idempotency_key"],
        unique=True,
    )

    # 4. Create refund_records table
    op.create_table(
        "refund_records",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("sub_order_id", sa.Uuid(), nullable=True),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="PENDING"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sub_order_id"], ["sub_orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_refund_records_order_id", "refund_records", ["order_id"])
    op.create_index("ix_refund_records_sub_order_id", "refund_records", ["sub_order_id"])

    # 5. Create voucher_usages table
    op.create_table(
        "voucher_usages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("voucher_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("sub_order_id", sa.Uuid(), nullable=True),
        sa.Column("is_restored", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["voucher_id"], ["vouchers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sub_order_id"], ["sub_orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_voucher_usages_voucher_id", "voucher_usages", ["voucher_id"])
    op.create_index("ix_voucher_usages_user_id", "voucher_usages", ["user_id"])
    op.create_index("ix_voucher_usages_order_id", "voucher_usages", ["order_id"])
    op.create_index("ix_voucher_usages_sub_order_id", "voucher_usages", ["sub_order_id"])


def downgrade() -> None:
    op.drop_index("ix_voucher_usages_sub_order_id", table_name="voucher_usages")
    op.drop_index("ix_voucher_usages_order_id", table_name="voucher_usages")
    op.drop_index("ix_voucher_usages_user_id", table_name="voucher_usages")
    op.drop_index("ix_voucher_usages_voucher_id", table_name="voucher_usages")
    op.drop_table("voucher_usages")

    op.drop_index("ix_refund_records_sub_order_id", table_name="refund_records")
    op.drop_index("ix_refund_records_order_id", table_name="refund_records")
    op.drop_table("refund_records")

    op.drop_index("ix_checkout_idempotency_user_key", table_name="checkout_idempotency")
    op.drop_index("ix_checkout_idempotency_order_id", table_name="checkout_idempotency")
    op.drop_index("ix_checkout_idempotency_user_id", table_name="checkout_idempotency")
    op.drop_table("checkout_idempotency")

    op.drop_constraint("sub_orders_store_id_fkey", "sub_orders", type_="foreignkey")
    op.create_foreign_key(
        "sub_orders_store_id_fkey",
        "sub_orders",
        "stores",
        ["store_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.drop_constraint("orders_customer_id_fkey", "orders", type_="foreignkey")
    op.create_foreign_key(
        "orders_customer_id_fkey",
        "orders",
        "user",
        ["customer_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.drop_column("sub_orders", "platform_shipping_subsidy")
    op.drop_column("sub_orders", "store_shipping_subsidy")
    op.drop_column("sub_orders", "original_shipping_fee")
    op.drop_column("orders", "refund_required_amount")
    op.drop_column("vouchers", "max_uses_per_user")
    op.drop_column("products", "embedding_provider")
    op.drop_column("stores", "phone")
    op.drop_column("stores", "ward_code")
    op.drop_column("user_addresses", "ward_code")
    op.drop_column("user", "deleted_at")
