"""Allow guest and dine-in support tickets without login.

Revision ID: 0015_guest_support_tickets
Revises: 0014_support_chat_and_hero_video
Create Date: 2026-12-28 02:23:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_guest_support_tickets"
down_revision: str | None = "0014_support_chat_and_hero_video"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "support_tickets",
        "user_id",
        existing_type=sa.Uuid(),
        nullable=True,
    )
    op.add_column(
        "support_tickets",
        sa.Column("guest_name", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "support_tickets",
        sa.Column("guest_phone", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "support_tickets",
        sa.Column("guest_email", sa.String(length=160), nullable=True),
    )
    op.add_column(
        "support_tickets",
        sa.Column(
            "channel",
            sa.String(length=30),
            nullable=False,
            server_default="DELIVERY",
        ),
    )
    op.add_column(
        "support_tickets",
        sa.Column("branch_name", sa.String(length=160), nullable=True),
    )
    op.create_index(
        "ix_support_tickets_guest_phone",
        "support_tickets",
        ["guest_phone"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_support_tickets_guest_phone", table_name="support_tickets")
    op.drop_column("support_tickets", "branch_name")
    op.drop_column("support_tickets", "channel")
    op.drop_column("support_tickets", "guest_email")
    op.drop_column("support_tickets", "guest_phone")
    op.drop_column("support_tickets", "guest_name")
    op.alter_column(
        "support_tickets",
        "user_id",
        existing_type=sa.Uuid(),
        nullable=False,
    )
