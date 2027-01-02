"""Normalize legacy user roles (MERCHANT/MARKETING/KITCHEN_STAFF/DELIVERY_STAFF) and backfill store coords.

Revision ID: 0022_normalize_legacy_roles
Revises: 0021_store_geo_coords
Create Date: 2027-01-02 07:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0022_normalize_legacy_roles"
down_revision: str | None = "0021_store_geo_coords"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DISTRICT_COORDS = [
    ("Q1", 10.7824169, 106.6944401),
    ("Q3", 10.7758788, 106.6893957),
    ("THU_DUC", 10.8029885, 106.7274172),
    ("Q7", 10.7259257, 106.7086695),
    ("BINH_THANH", 10.7950370, 106.7194332),
    ("TAN_BINH", 10.8047517, 106.6372278),
]


def upgrade() -> None:
    conn = op.get_bind()
    # 1. Remap removed legacy roles so _StrEnumType(UserRole) never crashes on existing DBs
    conn.execute(
        sa.text('UPDATE "user" SET role = \'STORE_MANAGER\' WHERE role = \'MERCHANT\'')
    )
    conn.execute(
        sa.text(
            'UPDATE "user" SET role = \'STAFF\' '
            "WHERE role IN ('MARKETING', 'KITCHEN_STAFF', 'DELIVERY_STAFF')"
        )
    )
    # 2. Backfill managed_store_id for STORE_MANAGER users who own a store
    conn.execute(
        sa.text(
            """
            UPDATE "user" u
            SET managed_store_id = s.id
            FROM stores s
            WHERE s.owner_id = u.id
              AND u.role = 'STORE_MANAGER'
              AND u.managed_store_id IS NULL
            """
        )
    )
    # 3. Fallback coordinate backfill by district_code for fresh/non-dev DBs
    for district_code, lat, lng in DISTRICT_COORDS:
        conn.execute(
            sa.text(
                "UPDATE stores SET latitude = :lat, longitude = :lng "
                "WHERE district_code = :dcode AND (latitude IS NULL OR longitude IS NULL)"
            ),
            {"lat": lat, "lng": lng, "dcode": district_code},
        )


def downgrade() -> None:
    # Data normalization is intentionally non-destructive on downgrade.
    pass
