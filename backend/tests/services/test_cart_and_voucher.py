from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.catalog import FulfillmentType, Product
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.voucher_service import (
    allocate_platform_discount,
    calculate_discount,
)
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def test_allocate_platform_discount_exact_sum_no_rounding_loss() -> None:
    alloc = allocate_platform_discount([100_000, 100_000, 100_000], 50_000)
    assert len(alloc) == 3
    assert sum(alloc) == 50_000
    assert all(a >= 0 for a in alloc)

    # Uneven split + cap at total net
    alloc2 = allocate_platform_discount([30_000, 70_000], 150_000)
    assert alloc2 == [30_000, 70_000]

    # Zero discount
    assert allocate_platform_discount([100_000, 50_000], 0) == [0, 0]


def test_calculate_discount_percent_fixed_and_freeship() -> None:
    now = datetime.now(UTC)
    v_pct = Voucher(
        code="PIZZA20",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.PERCENT,
        discount_value=20,
        min_order_amount=100_000,
        max_discount=50_000,
        usage_limit=100,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    assert calculate_discount(v_pct, subtotal=200_000, shipping_fee=25_000) == 40_000
    assert calculate_discount(v_pct, subtotal=400_000, shipping_fee=25_000) == 50_000

    with pytest.raises(ValueError, match="tối thiểu"):
        calculate_discount(v_pct, subtotal=80_000, shipping_fee=25_000)

    v_fixed = Voucher(
        code="FLAT30K",
        scope=VoucherScope.STORE,
        discount_type=DiscountType.FIXED,
        discount_value=30_000,
        min_order_amount=50_000,
        usage_limit=10,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    assert calculate_discount(v_fixed, subtotal=100_000, shipping_fee=20_000) == 30_000

    v_ship = Voucher(
        code="FREESHIP",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FREESHIP,
        discount_value=30_000,
        min_order_amount=0,
        max_discount=20_000,
        usage_limit=10,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    assert calculate_discount(v_ship, subtotal=100_000, shipping_fee=25_000) == 20_000


def test_dual_carts_instant_single_store_and_standard_multi_store(
    client: TestClient, db: Session
) -> None:
    # Create 2 merchants + 2 approved stores + 1 customer
    m1 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    m2 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    c_email, c_pass = random_email(), random_lower_string()
    crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    c_headers = user_authentication_headers(client=client, email=c_email, password=c_pass)

    store_a = Store(
        owner_id=m1.id,
        name="Store A",
        address="1 A St",
        district="Quan 1",
        status=StoreStatus.APPROVED,
    )
    store_b = Store(
        owner_id=m2.id,
        name="Store B",
        address="2 B St",
        district="Quan 3",
        status=StoreStatus.APPROVED,
    )
    db.add(store_a)
    db.add(store_b)
    db.commit()
    db.refresh(store_a)
    db.refresh(store_b)

    pizza_a = Product(
        store_id=store_a.id,
        name="Pizza A",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
        is_half_eligible=True,
    )
    pizza_b = Product(
        store_id=store_b.id,
        name="Pizza B",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=200_000,
        is_half_eligible=True,
    )
    diy_a = Product(
        store_id=store_a.id,
        name="DIY Dough A",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=75_000,
        stock_quantity=10,
    )
    sauce_b = Product(
        store_id=store_b.id,
        name="Tomato Sauce B",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=90_000,
        stock_quantity=10,
    )
    db.add_all([pizza_a, pizza_b, diy_a, sauce_b])
    db.commit()
    for p in (pizza_a, pizza_b, diy_a, sauce_b):
        db.refresh(p)

    # 1. Add Pizza A at branch A -> goes into INSTANT cart bound to store_a
    r1 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(pizza_a.id),
            "store_id": str(store_a.id),
            "quantity": 1,
            "selected_modifier_ids": [],
        },
    )
    assert r1.status_code == 200
    assert r1.json()["cart_type"] == "INSTANT"
    assert len(r1.json()["items"]) == 1

    # 2. Try adding Pizza B at branch B without replace_cart -> 409 Conflict (single-branch rule)
    r2 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(pizza_b.id),
            "store_id": str(store_b.id),
            "quantity": 1,
            "selected_modifier_ids": [],
        },
    )
    assert r2.status_code == 409

    # 3. Try adding Half-and-Half with same product on both halves -> 400 Bad Request
    r_bad_half = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(pizza_a.id),
            "store_id": str(store_a.id),
            "second_half_product_id": str(pizza_a.id),
            "quantity": 1,
            "selected_modifier_ids": [],
        },
    )
    assert r_bad_half.status_code == 400

    # 4. Add STANDARD DIY Kit + STANDARD Sauce at branch A -> both in STANDARD cart!
    r3 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(diy_a.id),
            "store_id": str(store_a.id),
            "quantity": 2,
            "selected_modifier_ids": [],
        },
    )
    assert r3.status_code == 200
    assert r3.json()["cart_type"] == "STANDARD"

    r4 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(sauce_b.id),
            "store_id": str(store_a.id),
            "quantity": 1,
            "selected_modifier_ids": [],
        },
    )
    assert r4.status_code == 200
    assert r4.json()["cart_type"] == "STANDARD"
    assert len(r4.json()["items"]) == 2

    # 5. Verify INSTANT cart remained untouched with only Pizza A
    r_instant = client.get(f"{settings.API_V1_STR}/carts/INSTANT", headers=c_headers)
    assert r_instant.status_code == 200
    assert len(r_instant.json()["items"]) == 1
    assert r_instant.json()["items"][0]["product_id"] == str(pizza_a.id)

    # 6. Replace INSTANT cart with Pizza B at branch B using replace_cart=True
    r5 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_headers,
        json={
            "product_id": str(pizza_b.id),
            "store_id": str(store_b.id),
            "quantity": 1,
            "selected_modifier_ids": [],
            "replace_cart": True,
        },
    )
    assert r5.status_code == 200
    assert len(r5.json()["items"]) == 1
    assert r5.json()["items"][0]["product_id"] == str(pizza_b.id)
