"""Add layer_image_url column to ingredients for custom uploaded transparent PNG layers

Revision ID: 0013_ingredient_layer_url
Revises: 0012_pizza_builder_ingredients
Create Date: 2026-12-28 09:42:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_ingredient_layer_url"
down_revision: str | None = "0012_pizza_builder_ingredients"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "builder_ingredients",
        sa.Column("layer_image_url", sa.String(length=500), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("builder_ingredients", "layer_image_url")
