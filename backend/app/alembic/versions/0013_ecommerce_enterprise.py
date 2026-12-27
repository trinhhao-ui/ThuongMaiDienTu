"""Enterprise E-Commerce upgrade: campaigns, flash sales, videos, loyalty, notifications, support, ingredients, drivers, product media

Revision ID: 0013_ecommerce_enterprise
Revises: 0012_unopizza_full_ecommerce
Create Date: 2026-12-27 23:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = "0013_ecommerce_enterprise"
down_revision = "0012_unopizza_full_ecommerce"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. User loyalty & referral fields
    op.add_column(
        "user",
        sa.Column("loyalty_points", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "user",
        sa.Column("referral_code", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "user",
        sa.Column("referred_by_id", sa.Uuid(), nullable=True),
    )
    op.create_index("ix_user_referral_code", "user", ["referral_code"], unique=True)

    # 2. Product extra e-commerce metadata (spicy level, allergens, verified real image flag)
    op.add_column(
        "products",
        sa.Column("spicy_level", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "products",
        sa.Column("allergens", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "products",
        sa.Column("is_sponsored", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "products",
        sa.Column("image_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )

    # 3. Voucher first-order flag
    op.add_column(
        "vouchers",
        sa.Column("first_order_only", sa.Boolean(), nullable=False, server_default=sa.false()),
    )

    # 4. Marketing Campaigns & Banners
    op.create_table(
        "marketing_campaigns",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=140), nullable=False),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("subtitle", sa.String(length=350), nullable=True),
        sa.Column("badge_text", sa.String(length=80), nullable=True),
        sa.Column("banner_image_url", sa.String(length=500), nullable=False),
        sa.Column("link_url", sa.String(length=300), nullable=False, server_default="/menu"),
        sa.Column("placement", sa.String(length=30), nullable=False, server_default="HERO"),
        sa.Column("product_id", sa.Uuid(), nullable=True),
        sa.Column("budget_vnd", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("is_sponsored", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )

    # 5. Flash Sales (server-enforced countdown & stock quota)
    op.create_table(
        "flash_sales",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("flash_price", sa.BigInteger(), nullable=False),
        sa.Column("stock_limit", sa.Integer(), nullable=False),
        sa.Column("sold_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("allow_voucher_stack", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("sold_count >= 0", name="ck_flash_sales_sold_non_negative"),
        sa.CheckConstraint("sold_count <= stock_limit", name="ck_flash_sales_sold_le_limit"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )

    # 6. Short Pizza Videos (TikTok-style product videos)
    op.create_table(
        "product_videos",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("caption", sa.String(length=350), nullable=True),
        sa.Column("video_url", sa.String(length=500), nullable=False),
        sa.Column("thumbnail_url", sa.String(length=500), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False, server_default="BAKING"),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )

    # 7. Product Media Governance
    op.create_table(
        "product_media",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("media_type", sa.String(length=20), nullable=False, server_default="PRIMARY"),
        sa.Column("source", sa.String(length=120), nullable=False, server_default="Demo Stock"),
        sa.Column("license_info", sa.String(length=160), nullable=False, server_default="Unsplash License / Demo"),
        sa.Column("is_approved", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_product_media_product_id", "product_media", ["product_id"])

    # 8. Loyalty Point Transactions
    op.create_table(
        "loyalty_transactions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=True),
        sa.Column("points_delta", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_loyalty_transactions_user_id", "loyalty_transactions", ["user_id"])

    # 9. In-App Notifications
    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("message", sa.String(length=400), nullable=False),
        sa.Column("notif_type", sa.String(length=20), nullable=False, server_default="ORDER"),
        sa.Column("link_url", sa.String(length=255), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])

    # 10. Customer Support & Complaint Tickets
    op.create_table(
        "support_tickets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=True),
        sa.Column("order_code", sa.String(length=64), nullable=True),
        sa.Column("issue_type", sa.String(length=30), nullable=False),
        sa.Column("description", sa.String(length=1000), nullable=False),
        sa.Column("evidence_url", sa.String(length=500), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="OPEN"),
        sa.Column("resolution_note", sa.String(length=500), nullable=True),
        sa.Column("resolved_by_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["orders.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resolved_by_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_support_tickets_user_id", "support_tickets", ["user_id"])

    # 11. Kitchen Ingredients Inventory & Audit Logs
    op.create_table(
        "ingredients",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("store_id", sa.Uuid(), nullable=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False, server_default="INGREDIENT"),
        sa.Column("unit", sa.String(length=20), nullable=False, server_default="kg"),
        sa.Column("stock_qty", sa.Float(), nullable=False, server_default="0"),
        sa.Column("min_threshold", sa.Float(), nullable=False, server_default="5"),
        sa.Column("cost_per_unit", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("stock_qty >= 0", name="ck_ingredients_stock_non_negative"),
        sa.ForeignKeyConstraint(["store_id"], ["stores.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "ingredient_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("ingredient_id", sa.Uuid(), nullable=False),
        sa.Column("action", sa.String(length=20), nullable=False),
        sa.Column("qty_delta", sa.Float(), nullable=False),
        sa.Column("resulting_qty", sa.Float(), nullable=False),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column("actor_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["ingredient_id"], ["ingredients.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["actor_id"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )

    # 12. Internal Delivery Drivers
    op.create_table(
        "drivers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("store_id", sa.Uuid(), nullable=True),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=20), nullable=False),
        sa.Column("vehicle_plate", sa.String(length=30), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="AVAILABLE"),
        sa.Column("active_sub_order_id", sa.Uuid(), nullable=True),
        sa.Column("completed_deliveries", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["store_id"], ["stores.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["active_sub_order_id"], ["sub_orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("drivers")
    op.drop_table("ingredient_logs")
    op.drop_table("ingredients")
    op.drop_index("ix_support_tickets_user_id", table_name="support_tickets")
    op.drop_table("support_tickets")
    op.drop_index("ix_notifications_user_id", table_name="notifications")
    op.drop_table("notifications")
    op.drop_index("ix_loyalty_transactions_user_id", table_name="loyalty_transactions")
    op.drop_table("loyalty_transactions")
    op.drop_index("ix_product_media_product_id", table_name="product_media")
    op.drop_table("product_media")
    op.drop_table("product_videos")
    op.drop_table("flash_sales")
    op.drop_table("marketing_campaigns")
    op.drop_column("vouchers", "first_order_only")
    op.drop_column("products", "image_verified")
    op.drop_column("products", "is_sponsored")
    op.drop_column("products", "allergens")
    op.drop_column("products", "spicy_level")
    op.drop_index("ix_user_referral_code", table_name="user")
    op.drop_column("user", "referred_by_id")
    op.drop_column("user", "referral_code")
    op.drop_column("user", "loyalty_points")
