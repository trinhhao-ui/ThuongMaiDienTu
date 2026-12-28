"""Add ingredients table and custom_config JSONB columns for UnoPizza Builder

Revision ID: 0012_pizza_builder_ingredients
Revises: 0011_p1_user_token_version
Create Date: 2026-12-27 21:15:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012_pizza_builder_ingredients"
down_revision: str | None = "0017_phase2_remediation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "builder_ingredients",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("price", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column(
            "visual_key",
            sa.String(length=64),
            nullable=False,
            server_default="custom_topping",
        ),
        sa.Column(
            "color_hex",
            sa.String(length=16),
            nullable=False,
            server_default="#D9534F",
        ),
        sa.Column("image_url", sa.String(length=500), nullable=True),
        sa.Column("description", sa.String(length=300), nullable=True),
        sa.Column(
            "is_available", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_builder_ingredients_category", "builder_ingredients", ["category"])

    op.add_column(
        "cart_items",
        sa.Column("custom_config", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "order_items",
        sa.Column("custom_config", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("order_items", "custom_config")
    op.drop_column("cart_items", "custom_config")
    op.drop_index("ix_builder_ingredients_category", table_name="builder_ingredients")
    op.drop_table("builder_ingredients")
