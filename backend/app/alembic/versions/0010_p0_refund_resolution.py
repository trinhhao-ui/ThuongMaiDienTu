"""Add refund resolution audit columns (resolved_at, resolved_by_id, resolution_note)

Revision ID: 0010_p0_refund_resolution
Revises: 0009_production_hardening
Create Date: 2026-12-26 23:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "0010_p0_refund_resolution"
down_revision = "0009_production_hardening"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "refund_records",
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "refund_records",
        sa.Column("resolved_by_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "refund_records",
        sa.Column("resolution_note", sa.String(length=500), nullable=True),
    )
    op.create_foreign_key(
        "refund_records_resolved_by_id_fkey",
        "refund_records",
        "user",
        ["resolved_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_refund_records_status", "refund_records", ["status"])


def downgrade() -> None:
    op.drop_index("ix_refund_records_status", table_name="refund_records")
    op.drop_constraint(
        "refund_records_resolved_by_id_fkey", "refund_records", type_="foreignkey"
    )
    op.drop_column("refund_records", "resolution_note")
    op.drop_column("refund_records", "resolved_by_id")
    op.drop_column("refund_records", "resolved_at")
