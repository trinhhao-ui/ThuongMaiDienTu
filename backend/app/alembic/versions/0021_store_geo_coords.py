"""Add latitude and longitude columns to stores table and populate real OSM coordinates.

Revision ID: 0021_store_geo_coords
Revises: 0020_voucher_pro_system
Create Date: 2027-01-02 01:25:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0021_store_geo_coords"
down_revision = "0020_voucher_pro_system"
branch_labels = None
depends_on = None

# Real OpenStreetMap geocoded coordinates for the 6 UnoPizza HCMC branches
STORE_COORDS = [
    ("3dd73ca8-46fa-41fd-be83-0ef4043732a2", 10.7824169, 106.6944401),  # 88 Pasteur, Q1
    ("b86e9d93-91e2-45bc-83a5-9853047b416c", 10.7758788, 106.6893957),  # 45 Võ Văn Tần, Q3
    ("c7d8703b-c88c-4125-8f36-7e5b579b7651", 10.8029885, 106.7274172),  # 12 Thảo Điền, Thủ Đức
    ("0df9c535-ecb4-4903-9f90-6387acdc1772", 10.7259257, 106.7086695),  # 105 Nguyễn Đức Cảnh, Q7
    ("966748c7-6140-4203-9fea-6d37b08899da", 10.7950370, 106.7194332),  # 208 Nguyễn Hữu Cảnh, Bình Thạnh
    ("c0252cc4-f434-40d5-b4f9-50957b964be1", 10.8047517, 106.6372278),  # 320 Cộng Hòa, Tân Bình
]


def upgrade() -> None:
    op.add_column("stores", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("stores", sa.Column("longitude", sa.Float(), nullable=True))

    conn = op.get_bind()
    for store_id, lat, lng in STORE_COORDS:
        conn.execute(
            sa.text(
                "UPDATE stores SET latitude = :lat, longitude = :lng WHERE id = :sid"
            ),
            {"lat": lat, "lng": lng, "sid": store_id},
        )


def downgrade() -> None:
    op.drop_column("stores", "longitude")
    op.drop_column("stores", "latitude")
