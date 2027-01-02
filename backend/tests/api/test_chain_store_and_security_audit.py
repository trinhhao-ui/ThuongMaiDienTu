"""Regression tests for P0 security & business-logic fixes on Chain-store UnoPizza."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import CheckoutRequest, PaymentMethod, SubOrder
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from app.models.voucher import Voucher
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _new_user(
    client: TestClient,
    db: Session,
    role: UserRole,
    *,
    managed_store_id=None,
) -> tuple[User, dict[str, str]]:
    email, pw = random_email(), "Password123!"
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email,
            password=pw,
            full_name="Audit Test User",
            role=role,
            managed_store_id=managed_store_id,
        ),
    )
    return user, user_authentication_headers(client=client, email=email, password=pw)


def _new_branch(
    db: Session,
    owner: User,
    *,
    name: str,
    seating_capacity: int = 10,
) -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address="10 Le Loi",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        seating_capacity=seating_capacity,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_self_signup_blocks_privilege_escalation(client: TestClient) -> None:
    """Public /users/signup MUST reject non-CUSTOMER roles with 403."""
    for forbidden_role in ("STAFF", "STORE_MANAGER", "ADMIN"):
        r = client.post(
            f"{settings.API_V1_STR}/users/signup",
            json={
                "email": random_email(),
                "password": "Password123!",
                "full_name": "Attacker",
                "role": forbidden_role,
            },
        )
        assert r.status_code == 403, f"Expected 403 for role={forbidden_role}, got {r.status_code}"

    r_ok = client.post(
        f"{settings.API_V1_STR}/users/signup",
        json={
            "email": random_email(),
            "password": "Password123!",
            "full_name": "Legit Customer",
            "role": "CUSTOMER",
        },
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["role"] == UserRole.CUSTOMER.value


def test_store_manager_cross_branch_idor_blocked(
    client: TestClient, db: Session
) -> None:
    """STORE_MANAGER of Branch A MUST get 403 when updating Branch B's sub-orders."""
    admin, _ = _new_user(client, db, UserRole.ADMIN)
    branch_a = _new_branch(db, admin, name="UnoPizza Branch A")
    branch_b = _new_branch(db, admin, name="UnoPizza Branch B")

    _, mgr_a_hdr = _new_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch_a.id
    )
    buyer, _ = _new_user(client, db, UserRole.CUSTOMER)

    pizza = Product(
        store_id=branch_b.id,
        name="Branch B Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=branch_b.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address={
                "recipient_name": "Buyer",
                "phone": "0901234567",
                "address_line": "10 Le Loi",
                "district": "Quan 1",
                "city": "TP.HCM",
            },
        ),
    )
    so_b = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()

    r_idor = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so_b.id}/status",
        headers=mgr_a_hdr,
        json={"status": "PREPARING"},
    )
    assert r_idor.status_code in (403, 404)

    r_admin_idor = client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{so_b.id}/status",
        headers=mgr_a_hdr,
        json={"status": "PREPARING"},
    )
    assert r_admin_idor.status_code == 403


def test_loyalty_voucher_is_personal_and_hidden_from_other_users(
    client: TestClient, db: Session
) -> None:
    """Redeemed loyalty voucher must bind assigned_user_id and NOT leak on public /vouchers or another user's wallet."""
    user_a, hdr_a = _new_user(client, db, UserRole.CUSTOMER)
    _, hdr_b = _new_user(client, db, UserRole.CUSTOMER)

    user_a.loyalty_points = 500
    db.add(user_a)
    db.commit()

    r_redeem = client.post(
        f"{settings.API_V1_STR}/loyalty/redeem",
        headers=hdr_a,
        json={"points_to_redeem": 200},
    )
    assert r_redeem.status_code == 200
    code = r_redeem.json()["voucher_code"]

    db.expire_all()
    voucher = db.exec(select(Voucher).where(Voucher.code == code)).one()
    assert voucher.assigned_user_id == user_a.id
    assert voucher.voucher_source == "LOYALTY"

    # Public voucher list MUST NOT expose user_a's personal voucher
    r_pub = client.get(f"{settings.API_V1_STR}/vouchers")
    assert r_pub.status_code == 200
    pub_codes = {v["code"] for v in r_pub.json()["data"]}
    assert code not in pub_codes

    # User B's wallet MUST NOT expose user_a's personal voucher
    r_wallet_b = client.get(f"{settings.API_V1_STR}/vouchers/wallet", headers=hdr_b)
    assert r_wallet_b.status_code == 200
    b_codes = {item["voucher"]["code"] for item in r_wallet_b.json()["data"]}
    assert code not in b_codes

    # User A's wallet DOES include it
    r_wallet_a = client.get(f"{settings.API_V1_STR}/vouchers/wallet", headers=hdr_a)
    assert r_wallet_a.status_code == 200
    a_codes = {item["voucher"]["code"] for item in r_wallet_a.json()["data"]}
    assert code in a_codes


def test_booking_90min_overlap_capacity_and_private_lookup_guard(
    client: TestClient, db: Session
) -> None:
    """Overlapping 90-min slots must enforce seating capacity; unauthenticated lookup must hide account bookings."""
    admin, _ = _new_user(client, db, UserRole.ADMIN)
    branch = _new_branch(db, admin, name="Cozy Branch", seating_capacity=10)
    buyer, buyer_hdr = _new_user(client, db, UserRole.CUSTOMER)
    _ = buyer

    booking_date = (datetime.now(UTC) + timedelta(days=3)).date().isoformat()
    r1 = client.post(
        f"{settings.API_V1_STR}/bookings",
        headers=buyer_hdr,
        json={
            "store_id": str(branch.id),
            "branch_name": branch.name,
            "guest_name": "Nguyen Van A",
            "guest_phone": "0901112233",
            "booking_date": booking_date,
            "booking_time": "18:00",
            "guest_count": 7,
        },
    )
    assert r1.status_code == 201
    booking_code = r1.json()["booking_code"]

    # Overlapping slot 18:30 with 4 guests => 7 + 4 = 11 > 10 capacity => 409 Conflict
    r_overlap = client.post(
        f"{settings.API_V1_STR}/bookings",
        json={
            "store_id": str(branch.id),
            "branch_name": branch.name,
            "guest_name": "Guest B",
            "guest_phone": "0904445566",
            "booking_date": booking_date,
            "booking_time": "18:30",
            "guest_count": 4,
        },
    )
    assert r_overlap.status_code == 409

    # Unauthenticated lookup MUST NOT expose account-owned booking
    r_lookup_anon = client.get(
        f"{settings.API_V1_STR}/bookings/lookup",
        params={"code": booking_code, "phone": "0901112233"},
    )
    assert r_lookup_anon.status_code == 200
    assert r_lookup_anon.json()["count"] == 0


def test_revoked_jwt_rejected_by_optional_auth_routes(
    client: TestClient, db: Session
) -> None:
    """Logging out revokes JWT; optional-auth routes must treat revoked JWT as unauthenticated."""
    user, hdr = _new_user(client, db, UserRole.CUSTOMER)
    user.loyalty_points = 300
    db.add(user)
    db.commit()

    r_redeem = client.post(
        f"{settings.API_V1_STR}/loyalty/redeem",
        headers=hdr,
        json={"points_to_redeem": 200},
    )
    assert r_redeem.status_code == 200
    personal_code = r_redeem.json()["voucher_code"]

    # Logout revokes the access token
    r_logout = client.post(f"{settings.API_V1_STR}/login/logout", headers=hdr)
    assert r_logout.status_code == 200

    # Calling optional-auth /vouchers/preview with the revoked token must NOT authenticate as user
    r_prev = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        headers=hdr,
        json={"code": personal_code, "subtotal": 200_000, "shipping_fee": 18_000},
    )
    assert r_prev.status_code == 400
    _ = random_lower_string
