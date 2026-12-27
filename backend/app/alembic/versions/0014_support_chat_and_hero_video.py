"""Add hero_video_configs, support_conversations, and support_messages tables

Revision ID: 0014_support_chat_and_hero_video
Revises: 0013_ecommerce_enterprise
Create Date: 2026-12-28 00:55:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = "0014_support_chat_and_hero_video"
down_revision = "0013_ecommerce_enterprise"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hero_video_configs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("subtitle", sa.String(length=400), nullable=False),
        sa.Column("video_url", sa.String(length=500), nullable=True),
        sa.Column("poster_url", sa.String(length=500), nullable=False),
        sa.Column("cta_primary_label", sa.String(length=60), nullable=False),
        sa.Column("cta_primary_url", sa.String(length=255), nullable=False),
        sa.Column("cta_secondary_label", sa.String(length=60), nullable=False),
        sa.Column("cta_secondary_url", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by_id", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(["updated_by_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "support_conversations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("guest_name", sa.String(length=120), nullable=True),
        sa.Column("guest_phone", sa.String(length=30), nullable=True),
        sa.Column("guest_email", sa.String(length=255), nullable=True),
        sa.Column("guest_token", sa.String(length=64), nullable=True),
        sa.Column("order_id", sa.Uuid(), nullable=True),
        sa.Column("mode", sa.String(length=20), nullable=False, server_default="AI"),
        sa.Column("status", sa.String(length=30), nullable=False, server_default="NEW"),
        sa.Column("assigned_staff_id", sa.Uuid(), nullable=True),
        sa.Column("unread_by_customer", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unread_by_staff", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_message_preview", sa.String(length=240), nullable=True),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["assigned_staff_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_support_conversations_user_id", "support_conversations", ["user_id"])
    op.create_index("ix_support_conversations_guest_token", "support_conversations", ["guest_token"])
    op.create_index("ix_support_conversations_order_id", "support_conversations", ["order_id"])
    op.create_index("ix_support_conversations_status", "support_conversations", ["status"])
    op.create_index("ix_support_conversations_last_message_at", "support_conversations", ["last_message_at"])

    op.create_table(
        "support_messages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("sender_role", sa.String(length=20), nullable=False),
        sa.Column("sender_id", sa.Uuid(), nullable=True),
        sa.Column("sender_name", sa.String(length=120), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("image_url", sa.String(length=500), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["conversation_id"], ["support_conversations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sender_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_support_messages_conversation_id", "support_messages", ["conversation_id"])
    op.create_index("ix_support_messages_created_at", "support_messages", ["created_at"])


def downgrade() -> None:
    op.drop_table("support_messages")
    op.drop_table("support_conversations")
    op.drop_table("hero_video_configs")
