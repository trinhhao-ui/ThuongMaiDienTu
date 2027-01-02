"""E-commerce audit remediation: BOM-Builder link, FlashSale FK, PII consent, Refund reconciliation & RESTRICT audit FKs.

Revision ID: 0023_audit_remediation
Revises: 0022_normalize_legacy_roles
Create Date: 2027-01-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0023_audit_remediation"
down_revision: str | None = "0022_normalize_legacy_roles"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_fk_ondelete(
    table_name: str,
    column_name: str,
    ref_table: str,
    ref_column: str,
    new_ondelete: str,
    new_constraint_name: str,
) -> None:
    """Safely replace an existing FK on (table_name, column_name) with a new ON DELETE rule."""
    op.execute(
        sa.text(
            f"""
            DO $$
            DECLARE
                fk_name text;
            BEGIN
                SELECT tc.constraint_name INTO fk_name
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                WHERE tc.constraint_type = 'FOREIGN KEY'
                  AND tc.table_schema = 'public'
                  AND tc.table_name = '{table_name}'
                  AND kcu.column_name = '{column_name}'
                LIMIT 1;
                IF fk_name IS NOT NULL THEN
                    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', '{table_name}', fk_name);
                END IF;
            END $$;
            """
        )
    )
    op.create_foreign_key(
        new_constraint_name,
        table_name,
        ref_table,
        [column_name],
        [ref_column],
        ondelete=new_ondelete,
    )


def upgrade() -> None:
    # 1. Link Pizza Builder ingredients to BOM inventory ingredients (P0-1)
    op.add_column(
        "builder_ingredients",
        sa.Column(
            "ingredient_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.add_column(
        "builder_ingredients",
        sa.Column(
            "bom_qty_per_unit",
            sa.Float(),
            nullable=False,
            server_default="0.05",
        ),
    )
    op.create_foreign_key(
        "fk_builder_ingredients_ingredient_id",
        "builder_ingredients",
        "ingredients",
        ["ingredient_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_builder_ingredients_ingredient_id",
        "builder_ingredients",
        ["ingredient_id"],
    )

    # 2. Persist flash_sale_id on order_items for exact quota restoration (P1-7)
    op.add_column(
        "order_items",
        sa.Column(
            "flash_sale_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_order_items_flash_sale_id",
        "order_items",
        "flash_sales",
        ["flash_sale_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # 3. Persist PII consent timestamp on orders (NĐ 13/2023/NĐ-CP Điều 11.5 — P1-16)
    op.add_column(
        "orders",
        sa.Column(
            "pii_consent_accepted_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )

    # 4. Refund reconciliation & customer refund request fields (P0-2 & P1-8)
    op.add_column(
        "refund_records",
        sa.Column("gateway_refund_id", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "refund_records",
        sa.Column("evidence_url", sa.String(length=500), nullable=True),
    )
    op.add_column(
        "refund_records",
        sa.Column(
            "requested_by_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_refund_records_requested_by_id",
        "refund_records",
        "user",
        ["requested_by_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # 5. Protect financial & inventory audit trail from CASCADE deletion (P1-15)
    _replace_fk_ondelete(
        "payment_logs",
        "order_id",
        "orders",
        "id",
        "RESTRICT",
        "fk_payment_logs_order_id_restrict",
    )
    _replace_fk_ondelete(
        "refund_records",
        "order_id",
        "orders",
        "id",
        "RESTRICT",
        "fk_refund_records_order_id_restrict",
    )
    _replace_fk_ondelete(
        "ingredient_logs",
        "ingredient_id",
        "ingredients",
        "id",
        "RESTRICT",
        "fk_ingredient_logs_ingredient_id_restrict",
    )
    _replace_fk_ondelete(
        "voucher_usages",
        "voucher_id",
        "vouchers",
        "id",
        "RESTRICT",
        "fk_voucher_usages_voucher_id_restrict",
    )


def downgrade() -> None:
    _replace_fk_ondelete(
        "voucher_usages",
        "voucher_id",
        "vouchers",
        "id",
        "CASCADE",
        "voucher_usages_voucher_id_fkey",
    )
    _replace_fk_ondelete(
        "ingredient_logs",
        "ingredient_id",
        "ingredients",
        "id",
        "CASCADE",
        "ingredient_logs_ingredient_id_fkey",
    )
    _replace_fk_ondelete(
        "refund_records",
        "order_id",
        "orders",
        "id",
        "CASCADE",
        "refund_records_order_id_fkey",
    )
    _replace_fk_ondelete(
        "payment_logs",
        "order_id",
        "orders",
        "id",
        "CASCADE",
        "payment_logs_order_id_fkey",
    )

    op.drop_constraint(
        "fk_refund_records_requested_by_id", "refund_records", type_="foreignkey"
    )
    op.drop_column("refund_records", "requested_by_id")
    op.drop_column("refund_records", "evidence_url")
    op.drop_column("refund_records", "gateway_refund_id")

    op.drop_column("orders", "pii_consent_accepted_at")

    op.drop_constraint("fk_order_items_flash_sale_id", "order_items", type_="foreignkey")
    op.drop_column("order_items", "flash_sale_id")

    op.drop_index("ix_builder_ingredients_ingredient_id", table_name="builder_ingredients")
    op.drop_constraint(
        "fk_builder_ingredients_ingredient_id", "builder_ingredients", type_="foreignkey"
    )
    op.drop_column("builder_ingredients", "bom_qty_per_unit")
    op.drop_column("builder_ingredients", "ingredient_id")
