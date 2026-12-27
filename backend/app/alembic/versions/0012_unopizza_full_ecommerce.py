"""Add full e-commerce features: product categories/flags, notes, pickup/schedule, 8-step tracker history, favorites

Revision ID: 0012_unopizza_full_ecommerce
Revises: 0011_p1_user_token_version
Create Date: 2026-12-27 21:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = "0012_unopizza_full_ecommerce"
down_revision = "0011_p1_user_token_version"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Product catalog metadata (categories, promo price, badges, sold count)
    op.add_column(
        "products",
        sa.Column("category", sa.String(length=40), nullable=False, server_default="PIZZA_SPECIAL"),
    )
    op.add_column(
        "products",
        sa.Column("compare_at_price", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        "products",
        sa.Column("is_featured", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "products",
        sa.Column("is_new", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "products",
        sa.Column("is_combo", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "products",
        sa.Column("sold_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_products_category", "products", ["category"])

    # 2. Item-level kitchen notes
    op.add_column(
        "cart_items",
        sa.Column("note", sa.String(length=300), nullable=True),
    )
    op.add_column(
        "order_items",
        sa.Column("note", sa.String(length=300), nullable=True),
    )

    # 3. Order delivery mode (DELIVERY / PICKUP), scheduled time, customer note
    op.add_column(
        "orders",
        sa.Column("delivery_mode", sa.String(length=20), nullable=False, server_default="DELIVERY"),
    )
    op.add_column(
        "orders",
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "orders",
        sa.Column("customer_note", sa.String(length=500), nullable=True),
    )

    # 4. 8-step Pizza Tracker stage on sub_orders + history table
    op.add_column(
        "sub_orders",
        sa.Column("tracker_stage", sa.String(length=30), nullable=False, server_default="PENDING"),
    )
    op.create_table(
        "order_status_history",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("sub_order_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("tracker_stage", sa.String(length=30), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("changed_by_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["sub_order_id"], ["sub_orders.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["changed_by_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_order_status_history_sub_order_id", "order_status_history", ["sub_order_id"])

    # 5. User favorites (wishlist)
    op.create_table(
        "user_favorites",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "product_id", name="uq_user_favorites_user_product"),
    )
    op.create_index("ix_user_favorites_user_id", "user_favorites", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_user_favorites_user_id", table_name="user_favorites")
    op.drop_table("user_favorites")
    op.drop_index("ix_order_status_history_sub_order_id", table_name="order_status_history")
    op.drop_table("order_status_history")
    op.drop_column("sub_orders", "tracker_stage")
    op.drop_column("orders", "customer_note")
    op.drop_column("orders", "scheduled_at")
    op.drop_column("orders", "delivery_mode")
    op.drop_column("order_items", "note")
    op.drop_column("cart_items", "note")
    op.drop_index("ix_products_category", table_name="products")
    op.drop_column("products", "sold_count")
    op.drop_column("products", "is_combo")
    op.drop_column("products", "is_new")
    op.drop_column("products", "is_featured")
    op.drop_column("products", "compare_at_price")
    op.drop_column("products", "category")
