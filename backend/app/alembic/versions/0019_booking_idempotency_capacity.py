"""Booking idempotency_key, branch_address, duration_minutes, and store seating_capacity.

Revision ID: 0019_booking_idempotency_capacity
Revises: 0018_chain_store_model
Create Date: 2027-01-01 22:35:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0019_booking_capacity"
down_revision: str | None = "0018_chain_store_model"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Add seating_capacity to stores (default 40 seats per branch)
    op.add_column(
        "stores",
        sa.Column(
            "seating_capacity",
            sa.Integer(),
            nullable=False,
            server_default="40",
        ),
    )

    # 2. Add idempotency_key, branch_address, duration_minutes to table_bookings
    op.add_column(
        "table_bookings",
        sa.Column("branch_address", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "table_bookings",
        sa.Column("idempotency_key", sa.String(length=128), nullable=True),
    )
    op.add_column(
        "table_bookings",
        sa.Column(
            "duration_minutes",
            sa.Integer(),
            nullable=False,
            server_default="90",
        ),
    )
    op.create_index(
        "ix_table_bookings_idempotency_key",
        "table_bookings",
        ["idempotency_key"],
        unique=True,
    )

    # Backfill branch_address from stores for existing bookings
    op.execute(
        """
        UPDATE table_bookings tb
        SET branch_address = s.address || ', ' || s.district
        FROM stores s
        WHERE tb.store_id = s.id AND tb.branch_address IS NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_table_bookings_idempotency_key", table_name="table_bookings")
    op.drop_column("table_bookings", "duration_minutes")
    op.drop_column("table_bookings", "idempotency_key")
    op.drop_column("table_bookings", "branch_address")
    op.drop_column("stores", "seating_capacity")
