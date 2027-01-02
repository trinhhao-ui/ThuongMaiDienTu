from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.user import UserCreate, UserRole
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _setup_approved_merchant(
    client: TestClient, db: Session
) -> tuple[dict[str, str], str]:
    m_email, m_pass = random_email(), random_lower_string()
    crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )
    m_headers = user_authentication_headers(client=client, email=m_email, password=m_pass)

    a_email, a_pass = random_email(), random_lower_string()
    crud.create_user(
        session=db,
        user_create=UserCreate(
            email=a_email, password=a_pass, role=UserRole.ADMIN, is_superuser=True
        ),
    )
    a_headers = user_authentication_headers(client=client, email=a_email, password=a_pass)

    r_store = client.post(
        f"{settings.API_V1_STR}/merchant/store",
        headers=m_headers,
        json={
            "name": "Milan Pizza Studio",
            "address": "45 Hai Ba Trung",
            "district": "Quan 1",
            "open_time": "00:00:00",
            "close_time": "23:59:59",
        },
    )
    store_id = r_store.json()["id"]
    client.patch(
        f"{settings.API_V1_STR}/admin/stores/{store_id}/status",
        headers=a_headers,
        json={"status": "APPROVED"},
    )
    return m_headers, store_id


def test_merchant_catalog_and_public_product_detail(
    client: TestClient, db: Session
) -> None:
    m_headers, store_id = _setup_approved_merchant(client, db)

    # Create INSTANT pizza
    r_pizza = client.post(
        f"{settings.API_V1_STR}/merchant/products",
        headers=m_headers,
        json={
            "name": "Diavola Spicy",
            "description": "Spicy salami woodfire pizza",
            "fulfillment_type": "INSTANT",
            "base_price": 195000,
            "is_half_eligible": True,
        },
    )
    assert r_pizza.status_code == 201
    pizza_id = r_pizza.json()["id"]

    # Create STANDARD DIY kit (requires stock_quantity >= 0)
    r_diy = client.post(
        f"{settings.API_V1_STR}/merchant/products",
        headers=m_headers,
        json={
            "name": "San Marzano Sauce Jar",
            "description": "Authentic Italian tomato sauce",
            "fulfillment_type": "STANDARD",
            "base_price": 95000,
            "stock_quantity": 25,
            "is_half_eligible": False,
        },
    )
    assert r_diy.status_code == 201

    # Add ModifierGroup + Modifiers to pizza
    r_grp = client.post(
        f"{settings.API_V1_STR}/merchant/products/{pizza_id}/modifier-groups",
        headers=m_headers,
        json={"name": "Size", "is_required": True, "min_select": 1, "max_select": 1},
    )
    assert r_grp.status_code == 201
    group_id = r_grp.json()["id"]

    r_mod = client.post(
        f"{settings.API_V1_STR}/merchant/modifier-groups/{group_id}/modifiers",
        headers=m_headers,
        json={"name": "Large 12 inch", "price_delta": 50000},
    )
    assert r_mod.status_code == 201

    # Public list filtered by INSTANT (unified chain menu includes our new pizza)
    r_list = client.get(
        f"{settings.API_V1_STR}/stores/{store_id}/products",
        params={"fulfillment_type": "INSTANT"},
    )
    assert r_list.status_code == 200
    assert r_list.json()["count"] >= 1
    assert pizza_id in [p["id"] for p in r_list.json()["data"]]

    # Public detail includes modifier_groups & modifiers
    r_detail = client.get(f"{settings.API_V1_STR}/products/{pizza_id}")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert len(detail["modifier_groups"]) == 1
    assert detail["modifier_groups"][0]["modifiers"][0]["price_delta"] == 50000
