"""Phase 2 remediation: STORE_MANAGER managed_store_id, JWT revoked_tokens, BOM tables, media verification.

Revision ID: 0017_phase2_remediation
Revises: 0016_table_party_bookings
Create Date: 2026-12-28 03:08:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017_phase2_remediation"
down_revision: str | None = "0016_table_party_bookings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. STORE_MANAGER branch scoping column on user
    op.add_column(
        "user",
        sa.Column(
            "managed_store_id",
            sa.Uuid(),
            sa.ForeignKey("stores.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_user_managed_store_id",
        "user",
        ["managed_store_id"],
        unique=False,
    )

    # 2. JWT Token Blacklist (stores JTI only, never raw JWT)
    op.create_table(
        "revoked_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("jti", sa.String(length=64), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_revoked_tokens_jti", "revoked_tokens", ["jti"], unique=True)
    op.create_index(
        "ix_revoked_tokens_user_id", "revoked_tokens", ["user_id"], unique=False
    )
    op.create_index(
        "ix_revoked_tokens_expires_at", "revoked_tokens", ["expires_at"], unique=False
    )

    # 3. BOM: product_recipes
    op.create_table(
        "product_recipes",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "product_id",
            sa.Uuid(),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "ingredient_id",
            sa.Uuid(),
            sa.ForeignKey("ingredients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("size_code", sa.String(length=16), nullable=True),
        sa.Column("crust_code", sa.String(length=24), nullable=True),
        sa.Column("qty_per_unit", sa.Float(), nullable=False),
        sa.Column(
            "wastage_pct", sa.Float(), nullable=False, server_default="0.0"
        ),
        sa.Column("note", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_product_recipes_product_id", "product_recipes", ["product_id"], unique=False
    )
    op.create_index(
        "ix_product_recipes_ingredient_id",
        "product_recipes",
        ["ingredient_id"],
        unique=False,
    )

    # 4. BOM: order_ingredient_deductions (unique per sub_order + ingredient -> prevents double deduction)
    op.create_table(
        "order_ingredient_deductions",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column(
            "sub_order_id",
            sa.Uuid(),
            sa.ForeignKey("sub_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "ingredient_id",
            sa.Uuid(),
            sa.ForeignKey("ingredients.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("qty_deducted", sa.Float(), nullable=False),
        sa.Column(
            "status", sa.String(length=20), nullable=False, server_default="DEDUCTED"
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "sub_order_id",
            "ingredient_id",
            name="uq_order_ingredient_deduction_sub_ing",
        ),
    )
    op.create_index(
        "ix_order_ingredient_deductions_sub_order_id",
        "order_ingredient_deductions",
        ["sub_order_id"],
        unique=False,
    )

    # 5. ProductMedia verification_status (VERIFIED_REAL | LICENSED_STOCK | NEEDS_REAL_IMAGE | UNVERIFIED)
    op.add_column(
        "product_media",
        sa.Column(
            "verification_status",
            sa.String(length=30),
            nullable=False,
            server_default="UNVERIFIED",
        ),
    )


def downgrade() -> None:
    op.drop_column("product_media", "verification_status")
    op.drop_index(
        "ix_order_ingredient_deductions_sub_order_id",
        table_name="order_ingredient_deductions",
    )
    op.drop_table("order_ingredient_deductions")
    op.drop_index("ix_product_recipes_ingredient_id", table_name="product_recipes")
    op.drop_index("ix_product_recipes_product_id", table_name="product_recipes")
    op.drop_table("product_recipes")
    op.drop_index("ix_revoked_tokens_expires_at", table_name="revoked_tokens")
    op.drop_index("ix_revoked_tokens_user_id", table_name="revoked_tokens")
    op.drop_index("ix_revoked_tokens_jti", table_name="revoked_tokens")
    op.drop_table("revoked_tokens")
    op.drop_index("ix_user_managed_store_id", table_name="user")
    op.drop_column("user", "managed_store_id")
