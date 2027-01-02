"""Upgrade voucher system: stacking, audience, branch/product scope, no-expiry, usage discount tracking.

Revision ID: 0020_voucher_pro_system
Revises: 0019_booking_capacity
Create Date: 2027-01-01 23:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020_voucher_pro_system"
down_revision: str | None = "0019_booking_capacity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Extend vouchers table
    op.add_column("vouchers", sa.Column("name", sa.String(length=160), nullable=True))
    op.add_column("vouchers", sa.Column("description", sa.String(length=500), nullable=True))
    op.add_column(
        "vouchers",
        sa.Column("is_stackable", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.add_column(
        "vouchers",
        sa.Column("no_expiry", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "vouchers",
        sa.Column("unlimited_usage", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "vouchers",
        sa.Column("restore_on_cancel", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.add_column(
        "vouchers",
        sa.Column("target_audience", sa.String(length=30), nullable=False, server_default="ALL"),
    )
    op.add_column(
        "vouchers",
        sa.Column("voucher_source", sa.String(length=30), nullable=False, server_default="CAMPAIGN"),
    )
    op.add_column(
        "vouchers",
        sa.Column(
            "assigned_user_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "vouchers",
        sa.Column(
            "created_by_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "vouchers",
        sa.Column("applicable_store_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "vouchers",
        sa.Column("applicable_product_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "vouchers",
        sa.Column("applicable_categories", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "vouchers",
        sa.Column("applicable_delivery_modes", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "vouchers",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_vouchers_assigned_user_id", "vouchers", ["assigned_user_id"], unique=False)

    # Relax check constraint to honor unlimited_usage = true
    op.drop_constraint("ck_vouchers_used_le_limit", "vouchers", type_="check")
    op.create_check_constraint(
        "ck_vouchers_used_le_limit",
        "vouchers",
        "unlimited_usage = true OR used_count <= usage_limit",
    )

    # Backfill friendly Vietnamese names on existing vouchers
    op.execute(
        """
        UPDATE vouchers
        SET name = CASE
            WHEN discount_type = 'FREESHIP' THEN 'Miễn phí vận chuyển ' || code
            WHEN discount_type = 'PERCENT' THEN 'Giảm ' || discount_value || '% đơn hàng (' || code || ')'
            ELSE 'Giảm ' || discount_value || 'đ (' || code || ')'
        END
        WHERE name IS NULL
        """
    )

    # 2. Extend voucher_usages with actual discount_amount
    op.add_column(
        "voucher_usages",
        sa.Column("discount_amount", sa.BigInteger(), nullable=False, server_default="0"),
    )

    # 3. Extend orders with shipping_voucher_id for dual-slot stacking (1 discount + 1 freeship)
    op.add_column(
        "orders",
        sa.Column(
            "shipping_voucher_id",
            sa.Uuid(),
            sa.ForeignKey("vouchers.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("orders", "shipping_voucher_id")
    op.drop_column("voucher_usages", "discount_amount")
    op.execute(
        "UPDATE vouchers SET usage_limit = GREATEST(usage_limit, used_count) "
        "WHERE used_count > usage_limit"
    )
    op.drop_constraint("ck_vouchers_used_le_limit", "vouchers", type_="check")
    op.create_check_constraint(
        "ck_vouchers_used_le_limit",
        "vouchers",
        "used_count <= usage_limit",
    )
    op.drop_index("ix_vouchers_assigned_user_id", table_name="vouchers")
    for col_name in (
        "updated_at",
        "applicable_delivery_modes",
        "applicable_categories",
        "applicable_product_ids",
        "applicable_store_ids",
        "created_by_id",
        "assigned_user_id",
        "voucher_source",
        "target_audience",
        "restore_on_cancel",
        "unlimited_usage",
        "no_expiry",
        "is_stackable",
        "description",
        "name",
    ):
        op.drop_column("vouchers", col_name)
