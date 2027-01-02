from datetime import datetime, time
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.services.store_service import is_store_open_now
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def _create_user_and_headers(
    client: TestClient, db: Session, role: UserRole
) -> tuple[str, dict[str, str]]:
    email = random_email()
    password = random_lower_string()
    user_in = UserCreate(
        email=email,
        password=password,
        full_name=f"{role.value} User",
        role=role,
        is_superuser=(role == UserRole.ADMIN),
    )
    crud.create_user(session=db, user_create=user_in)
    headers = user_authentication_headers(client=client, email=email, password=password)
    return email, headers


def test_is_store_open_now_logic() -> None:
    store = Store(
        name="Napoli Kitchen",
        address="12 Nguyen Hue",
        district="Quan 1",
        open_time=time(10, 0),
        close_time=time(22, 0),
        is_accepting_orders=True,
        status=StoreStatus.APPROVED,
    )
    assert is_store_open_now(store, datetime(2026, 12, 26, 12, 30, tzinfo=VN_TZ)) is True
    assert is_store_open_now(store, datetime(2026, 12, 26, 23, 0, tzinfo=VN_TZ)) is False

    store.is_accepting_orders = False
    assert is_store_open_now(store, datetime(2026, 12, 26, 12, 30, tzinfo=VN_TZ)) is False

    store.is_accepting_orders = True
    store.status = StoreStatus.PENDING
    assert is_store_open_now(store, datetime(2026, 12, 26, 12, 30, tzinfo=VN_TZ)) is False


def test_rbac_customer_forbidden_on_merchant_and_admin_routes(
    client: TestClient, db: Session
) -> None:
    _, customer_headers = _create_user_and_headers(client, db, UserRole.CUSTOMER)

    r_merchant = client.post(
        f"{settings.API_V1_STR}/merchant/store",
        headers=customer_headers,
        json={
            "name": "Unauthorized Pizza",
            "address": "1 Le Loi",
            "district": "Quan 1",
            "open_time": "09:00:00",
            "close_time": "22:00:00",
        },
    )
    assert r_merchant.status_code == 403

    r_admin = client.get(
        f"{settings.API_V1_STR}/admin/stores",
        headers=customer_headers,
    )
    assert r_admin.status_code == 403


def test_store_approval_flow_and_public_filtering(
    client: TestClient, db: Session
) -> None:
    _, merchant_headers = _create_user_and_headers(client, db, UserRole.STORE_MANAGER)
    _, admin_headers = _create_user_and_headers(client, db, UserRole.ADMIN)

    # 1. Merchant registers a new store -> starts as PENDING
    r_create = client.post(
        f"{settings.API_V1_STR}/merchant/store",
        headers=merchant_headers,
        json={
            "name": "Roma Woodfire Pizza",
            "address": "88 Pasteur",
            "district": "Quan 1",
            "open_time": "00:00:00",
            "close_time": "23:59:59",
        },
    )
    assert r_create.status_code == 201
    store_data = r_create.json()
    store_id = store_data["id"]
    assert store_data["status"] == StoreStatus.PENDING.value

    # 2. PENDING store must NOT appear in public list
    r_public_before = client.get(f"{settings.API_V1_STR}/stores")
    assert r_public_before.status_code == 200
    public_ids_before = [s["id"] for s in r_public_before.json()["data"]]
    assert store_id not in public_ids_before

    # 3. Admin approves store & sets commission_rate = 0.12
    r_approve = client.patch(
        f"{settings.API_V1_STR}/admin/stores/{store_id}/status",
        headers=admin_headers,
        json={"status": "APPROVED", "commission_rate": 0.12},
    )
    assert r_approve.status_code == 200
    approved = r_approve.json()
    assert approved["status"] == "APPROVED"
    assert approved["commission_rate"] == 0.12

    # 4. Now store appears in public list and matches district & is_open_now filters
    r_public_after = client.get(
        f"{settings.API_V1_STR}/stores",
        params={"district": "Quan 1", "is_open_now": "true"},
    )
    assert r_public_after.status_code == 200
    public_ids_after = [s["id"] for s in r_public_after.json()["data"]]
    assert store_id in public_ids_after

    # 5. Merchant toggles accepting orders OFF -> filtered out when is_open_now=true
    r_toggle = client.patch(
        f"{settings.API_V1_STR}/merchant/store",
        headers=merchant_headers,
        json={"is_accepting_orders": False},
    )
    assert r_toggle.status_code == 200
    assert r_toggle.json()["is_accepting_orders"] is False

    r_open_only = client.get(
        f"{settings.API_V1_STR}/stores",
        params={"district": "Quan 1", "is_open_now": "true"},
    )
    assert r_open_only.status_code == 200
    open_ids = [s["id"] for s in r_open_only.json()["data"]]
    assert store_id not in open_ids


def test_user_addresses_crud(client: TestClient, db: Session) -> None:
    _, customer_headers = _create_user_and_headers(client, db, UserRole.CUSTOMER)

    r_create = client.post(
        f"{settings.API_V1_STR}/addresses",
        headers=customer_headers,
        json={
            "recipient_name": "Nguyen Van A",
            "phone": "0901234567",
            "address_line": "123 Le Loi",
            "district": "Quan 1",
            "city": "TP.HCM",
            "is_default": True,
        },
    )
    assert r_create.status_code == 201
    addr = r_create.json()
    addr_id = addr["id"]
    assert addr["is_default"] is True

    r_list = client.get(f"{settings.API_V1_STR}/addresses", headers=customer_headers)
    assert r_list.status_code == 200
    assert any(a["id"] == addr_id for a in r_list.json()["data"])

    r_del = client.delete(
        f"{settings.API_V1_STR}/addresses/{addr_id}", headers=customer_headers
    )
    assert r_del.status_code == 200
