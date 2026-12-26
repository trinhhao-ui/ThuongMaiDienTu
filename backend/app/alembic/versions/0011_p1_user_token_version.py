"""Add user.token_version for JWT & password-reset revocation

Revision ID: 0011_p1_user_token_version
Revises: 0010_p0_refund_resolution
Create Date: 2026-12-26 23:45:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = "0011_p1_user_token_version"
down_revision = "0010_p0_refund_resolution"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user",
        sa.Column(
            "token_version",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
    )


def downgrade() -> None:
    op.drop_column("user", "token_version")
