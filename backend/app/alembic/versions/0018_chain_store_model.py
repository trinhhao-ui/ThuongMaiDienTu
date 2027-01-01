"""Chain-store model: cart.store_id, order.store_id, store_product_availability.

Revision ID: 0018_chain_store_model
Revises: 0013_ingredient_layer_url
Create Date: 2027-01-01 22:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018_chain_store_model"
down_revision: str | None = "0013_ingredient_layer_url"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Bind Cart to selected branch
    op.add_column(
        "carts",
        sa.Column(
            "store_id",
            sa.Uuid(),
            sa.ForeignKey("stores.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_carts_store_id", "carts", ["store_id"], unique=False)

    # 2. Store serving branch directly on Order & backfill safely from SubOrder
    op.add_column(
        "orders",
        sa.Column(
            "store_id",
            sa.Uuid(),
            sa.ForeignKey("stores.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_orders_store_id", "orders", ["store_id"], unique=False)
    op.execute(
        """
        UPDATE orders o
        SET store_id = sub.store_id
        FROM (
            SELECT DISTINCT ON (order_id) order_id, store_id
            FROM sub_orders
            ORDER BY order_id, created_at ASC
        ) sub
        WHERE o.id = sub.order_id AND o.store_id IS NULL
        """
    )

    # 3. Per-branch product availability override table
    op.create_table(
        "store_product_availability",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "store_id",
            sa.Uuid(),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "product_id",
            sa.Uuid(),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "is_available",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("unavailable_reason", sa.String(length=255), nullable=True),
        sa.Column("stock_override", sa.Integer(), nullable=True),
        sa.Column(
            "updated_by_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "store_id", "product_id", name="uq_store_product_availability"
        ),
    )
    op.create_index(
        "ix_store_product_availability_store_id",
        "store_product_availability",
        ["store_id"],
        unique=False,
    )
    op.create_index(
        "ix_store_product_availability_product_id",
        "store_product_availability",
        ["product_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_store_product_availability_product_id",
        table_name="store_product_availability",
    )
    op.drop_index(
        "ix_store_product_availability_store_id",
        table_name="store_product_availability",
    )
    op.drop_table("store_product_availability")
    op.drop_index("ix_orders_store_id", table_name="orders")
    op.drop_column("orders", "store_id")
    op.drop_index("ix_carts_store_id", table_name="carts")
    op.drop_column("carts", "store_id")
