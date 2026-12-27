"""Create table_bookings table for dine-in, birthday & party reservations.

Revision ID: 0016_table_party_bookings
Revises: 0015_guest_support_tickets
Create Date: 2026-12-28 02:32:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_table_party_bookings"
down_revision: str | None = "0015_guest_support_tickets"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "table_bookings",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("booking_code", sa.String(length=40), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "store_id",
            sa.Uuid(),
            sa.ForeignKey("stores.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("branch_name", sa.String(length=160), nullable=False),
        sa.Column(
            "booking_type",
            sa.String(length=30),
            nullable=False,
            server_default="TABLE",
        ),
        sa.Column("package_code", sa.String(length=40), nullable=True),
        sa.Column("guest_name", sa.String(length=120), nullable=False),
        sa.Column("guest_phone", sa.String(length=32), nullable=False),
        sa.Column("guest_email", sa.String(length=160), nullable=True),
        sa.Column("guest_count", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("booking_date", sa.String(length=16), nullable=False),
        sa.Column("booking_time", sa.String(length=16), nullable=False),
        sa.Column(
            "seating_area",
            sa.String(length=30),
            nullable=False,
            server_default="INDOOR",
        ),
        sa.Column("decor_request", sa.String(length=500), nullable=True),
        sa.Column("special_notes", sa.String(length=800), nullable=True),
        sa.Column(
            "estimated_budget",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="PENDING",
        ),
        sa.Column("staff_note", sa.String(length=500), nullable=True),
        sa.Column(
            "handled_by_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_table_bookings_booking_code",
        "table_bookings",
        ["booking_code"],
        unique=True,
    )
    op.create_index(
        "ix_table_bookings_user_id",
        "table_bookings",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_table_bookings_store_id",
        "table_bookings",
        ["store_id"],
        unique=False,
    )
    op.create_index(
        "ix_table_bookings_guest_phone",
        "table_bookings",
        ["guest_phone"],
        unique=False,
    )
    op.create_index(
        "ix_table_bookings_booking_date",
        "table_bookings",
        ["booking_date"],
        unique=False,
    )
    op.create_index(
        "ix_table_bookings_booking_type",
        "table_bookings",
        ["booking_type"],
        unique=False,
    )
    op.create_index(
        "ix_table_bookings_status",
        "table_bookings",
        ["status"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_table_bookings_status", table_name="table_bookings")
    op.drop_index("ix_table_bookings_booking_type", table_name="table_bookings")
    op.drop_index("ix_table_bookings_booking_date", table_name="table_bookings")
    op.drop_index("ix_table_bookings_guest_phone", table_name="table_bookings")
    op.drop_index("ix_table_bookings_store_id", table_name="table_bookings")
    op.drop_index("ix_table_bookings_user_id", table_name="table_bookings")
    op.drop_index("ix_table_bookings_booking_code", table_name="table_bookings")
    op.drop_table("table_bookings")
