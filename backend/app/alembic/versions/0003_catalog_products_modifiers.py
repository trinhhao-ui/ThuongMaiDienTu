"""Add products, modifier_groups and modifiers tables with pgvector HNSW index

Revision ID: 0003_catalog_products_modifiers
Revises: 0002_user_roles_addresses_stores
Create Date: 2026-12-26 12:30:00.000000

"""
from alembic import op
import sqlalchemy as sa
from pgvector.sqlalchemy import Vector


# revision identifiers, used by Alembic.
revision = "0003_catalog_products_modifiers"
down_revision = "0002_user_roles_addresses_stores"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("store_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=180), nullable=False),
        sa.Column("description", sa.String(length=1000), nullable=True),
        sa.Column("image_url", sa.String(length=500), nullable=True),
        sa.Column("fulfillment_type", sa.String(length=20), nullable=False),
        sa.Column("base_price", sa.BigInteger(), nullable=False),
        sa.Column("stock_quantity", sa.Integer(), nullable=True),
        sa.Column("is_half_eligible", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("embedding", Vector(768), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "fulfillment_type = 'INSTANT' OR (stock_quantity IS NOT NULL AND stock_quantity >= 0)",
            name="ck_products_standard_stock_non_negative",
        ),
        sa.ForeignKeyConstraint(["store_id"], ["stores.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_products_store_id", "products", ["store_id"])
    op.execute(
        "CREATE INDEX ix_products_embedding_hnsw ON products USING hnsw (embedding vector_cosine_ops);"
    )

    op.create_table(
        "modifier_groups",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("is_required", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("min_select", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_select", sa.Integer(), nullable=False, server_default="1"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_modifier_groups_product_id", "modifier_groups", ["product_id"])

    op.create_table(
        "modifiers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("price_delta", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("is_available", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.ForeignKeyConstraint(["group_id"], ["modifier_groups.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_modifiers_group_id", "modifiers", ["group_id"])


def downgrade() -> None:
    op.drop_index("ix_modifiers_group_id", table_name="modifiers")
    op.drop_table("modifiers")
    op.drop_index("ix_modifier_groups_product_id", table_name="modifier_groups")
    op.drop_table("modifier_groups")
    op.execute("DROP INDEX IF EXISTS ix_products_embedding_hnsw;")
    op.drop_index("ix_products_store_id", table_name="products")
    op.drop_table("products")
