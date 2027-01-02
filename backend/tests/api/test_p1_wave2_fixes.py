"""Wave 2 P1/P2 regression tests — TDD suite for security, state machine, VN law, and AI search."""

from __future__ import annotations

from datetime import time

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.models.catalog import FulfillmentType, Product
from app.models.order import Order
from app.models.store import Store, StoreStatus
from app.models.user import User, UserAddress, UserCreate, UserRole
from app.services.embedding_service import embed_text_with_provider
from app.utils import (
    generate_new_account_email,
    generate_password_reset_token,
    render_email_template,
)
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email

ADDR = {
    "recipient_name": "Wave2 Buyer",
    "phone": "0909123456",
    "address_line": "100 Lê Lợi",
    "district": "Quận 1",
    "city": "TP.HCM",
}


def _new_user(
    client: TestClient,
    db: Session,
    role: UserRole,
    *,
    is_superuser: bool = False,
) -> tuple[User, dict[str, str]]:
    email, pw = random_email(), "Password123!"
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email,
            password=pw,
            full_name="Wave2 User",
            role=role,
            is_superuser=is_superuser,
        ),
    )
    return user, user_authentication_headers(client=client, email=email, password=pw)


def _new_store(
    db: Session,
    owner: User,
    *,
    name: str = "Wave2 Pizza",
    district: str = "Quận 1",
    status: StoreStatus = StoreStatus.APPROVED,
) -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address="10 Pasteur",
        district=district,
        phone="0901234567",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=status,
        commission_rate=0.15,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_password_change_revokes_old_jwt_and_reset_token_is_single_use(
    client: TestClient, db: Session
) -> None:
    """Changing/resetting password must revoke prior JWTs, and reset tokens must be single-use & purpose-scoped."""
    user, old_headers = _new_user(client, db, UserRole.CUSTOMER)
    assert client.get(f"{settings.API_V1_STR}/users/me", headers=old_headers).status_code == 200

    # Change password -> old JWT must be revoked (403)
    r_pw = client.patch(
        f"{settings.API_V1_STR}/users/me/password",
        headers=old_headers,
        json={"current_password": "Password123!", "new_password": "NewPassword456!"},
    )
    assert r_pw.status_code == 200
    assert client.get(f"{settings.API_V1_STR}/users/me", headers=old_headers).status_code == 403

    # Access token must NOT be accepted by /reset-password/
    new_headers = user_authentication_headers(
        client=client, email=user.email, password="NewPassword456!"
    )
    raw_access_token = new_headers["Authorization"].removeprefix("Bearer ")
    assert (
        client.post(
            f"{settings.API_V1_STR}/reset-password/",
            json={"token": raw_access_token, "new_password": "HackedPassword789!"},
        ).status_code
        == 400
    )

    # Reset token works once, then fails on replay (single-use via token_version bump)
    db.expire_all()
    refreshed = db.get(User, user.id)
    assert refreshed is not None
    reset_tok = generate_password_reset_token(
        email=user.email, token_version=refreshed.token_version
    )
    r_first = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"token": reset_tok, "new_password": "ResetPassword789!"},
    )
    assert r_first.status_code == 200
    r_replay = client.post(
        f"{settings.API_V1_STR}/reset-password/",
        json={"token": reset_tok, "new_password": "ReplayPassword999!"},
    )
    assert r_replay.status_code == 400


def test_csp_header_safe_email_rendering_and_input_validators(
    client: TestClient, db: Session
) -> None:
    """CSP header present, new-account email hides plaintext password & escapes HTML, bad URLs/phones rejected."""
    r_health = client.get(f"{settings.API_V1_STR}/utils/health-check/")
    assert "Content-Security-Policy" in r_health.headers
    assert "frame-ancestors 'none'" in r_health.headers["Content-Security-Policy"]

    # New-account email must NOT embed plaintext password
    email_data = generate_new_account_email(
        email_to="alice@example.com",
        username="alice@example.com",
        password="SuperSecretPassword!999",
    )
    assert "SuperSecretPassword!999" not in email_data.html_content

    # Template autoescape prevents HTML/XSS injection
    rendered = render_email_template(
        template_name="test_email.html",
        context={"project_name": "<script>alert(1)</script>", "email": "a@b.com"},
    )
    assert "<script>alert(1)</script>" not in rendered

    # Backend rejects invalid VN phone on address creation
    _, buyer_hdr = _new_user(client, db, UserRole.CUSTOMER)
    r_bad_phone = client.post(
        f"{settings.API_V1_STR}/addresses",
        headers=buyer_hdr,
        json={
            "recipient_name": "Bad Phone",
            "phone": "not-a-phone",
            "address_line": "10 Lê Lợi",
            "district": "Quận 1",
            "city": "TP.HCM",
        },
    )
    assert r_bad_phone.status_code == 422

    # Backend rejects javascript: scheme in product image_url
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    _new_store(db, merchant)
    r_bad_img = client.post(
        f"{settings.API_V1_STR}/merchant/products",
        headers=m_hdr,
        json={
            "name": "XSS Pizza",
            "fulfillment_type": "INSTANT",
            "base_price": 150_000,
            "image_url": "javascript:alert(1)",
        },
    )
    assert r_bad_img.status_code == 422


def test_ghn_return_maps_to_delivery_failed_and_merchant_can_cancel_failed_delivering(
    client: TestClient, db: Session
) -> None:
    """GHN 'return' (in-transit) maps to DELIVERY_FAILED without premature restock; merchant can cancel DELIVERING only after DELIVERY_FAILED."""
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Bộ DIY Đế Pizza",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=120_000,
        stock_quantity=5,
        weight_grams=800,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    _, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    assert (
        client.post(
            f"{settings.API_V1_STR}/carts/items",
            headers=b_hdr,
            json={"product_id": str(prod.id), "store_id": str(store.id), "quantity": 1},
        ).status_code
        == 200
    )
    r_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=b_hdr,
        json={
            "fulfillment_type": "STANDARD",
            "payment_method": "COD",
            "shipping_address": ADDR,
        },
    )
    assert r_co.status_code == 201
    sub_id = r_co.json()["sub_orders"][0]["id"]

    # Move PENDING -> PACKING -> dispatch GHN (DELIVERING)
    assert (
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/status",
            headers=m_hdr,
            json={"status": "PACKING"},
        ).status_code
        == 200
    )
    r_disp = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/dispatch",
        headers=m_hdr,
    )
    assert r_disp.status_code == 200
    tracking_code = r_disp.json()["shipment"]["tracking_code"]

    # Cannot cancel DELIVERING while carrier status is healthy (CREATED)
    r_premature_cancel = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/status",
        headers=m_hdr,
        json={"status": "CANCELLED", "cancel_reason": "Hủy sớm"},
    )
    assert r_premature_cancel.status_code == 422

    # GHN webhook "return" (returning in transit) must map to DELIVERY_FAILED, NOT CANCELLED
    r_wh = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ghn",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"tracking_code": tracking_code, "status": "return"},
    )
    assert r_wh.status_code == 200
    assert r_wh.json()["carrier_status"] == "DELIVERY_FAILED"
    assert r_wh.json()["sub_order_status"] == "DELIVERING"

    db.expire_all()
    p_after_wh = db.get(Product, prod.id)
    assert p_after_wh is not None and p_after_wh.stock_quantity == 4

    # Now merchant CAN cancel DELIVERING after DELIVERY_FAILED (and STANDARD stock is restored)
    r_cancel = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/status",
        headers=m_hdr,
        json={"status": "CANCELLED", "cancel_reason": "Khách không nhận hàng, đã hoàn kho"},
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["status"] == "CANCELLED"
    db.expire_all()
    p_after_cancel = db.get(Product, prod.id)
    assert p_after_cancel is not None and p_after_cancel.stock_quantity == 5


def test_half_and_half_rejects_same_product_for_both_halves(
    client: TestClient, db: Session
) -> None:
    """Half-and-Half must require two distinct pizza flavors."""
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    store = _new_store(db, merchant)
    pizza = Product(
        store_id=store.id,
        name="Pizza Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
        is_half_eligible=True,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    _, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    r = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=b_hdr,
        json={
            "product_id": str(pizza.id),
            "store_id": str(store.id),
            "second_half_product_id": str(pizza.id),
            "quantity": 1,
        },
    )
    assert r.status_code == 400
    assert "different" in r.json()["detail"].lower()


def test_soft_delete_customer_erases_addresses_and_scrubs_order_pii(
    client: TestClient, db: Session
) -> None:
    """NĐ 13/2023 Điều 16: deleting a customer with order history must delete UserAddress rows and scrub PII from Order.shipping_address_snapshot."""
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Pizza Phô Mai PII Test",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=160_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    assert (
        client.post(
            f"{settings.API_V1_STR}/addresses",
            headers=b_hdr,
            json={
                "label": "Nhà riêng",
                "recipient_name": "Nguyễn Văn Bí Mật",
                "phone": "0909888777",
                "address_line": "88 Đồng Khởi",
                "district": "Quận 1",
                "city": "TP.HCM",
                "is_default": True,
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"{settings.API_V1_STR}/carts/items",
            headers=b_hdr,
            json={"product_id": str(prod.id), "store_id": str(store.id), "quantity": 1},
        ).status_code
        == 200
    )
    r_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=b_hdr,
        json={
            "fulfillment_type": "INSTANT",
            "payment_method": "COD",
            "shipping_address": {
                "recipient_name": "Nguyễn Văn Bí Mật",
                "phone": "0909888777",
                "address_line": "88 Đồng Khởi",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        },
    )
    assert r_co.status_code == 201
    order_id = r_co.json()["id"]
    sub_id = r_co.json()["sub_orders"][0]["id"]

    # Complete or cancel order so no active orders block account deletion
    assert (
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/status",
            headers=m_hdr,
            json={"status": "CANCELLED", "cancel_reason": "Khách yêu cầu hủy"},
        ).status_code
        == 200
    )

    r_del = client.delete(f"{settings.API_V1_STR}/users/me", headers=b_hdr)
    assert r_del.status_code == 200

    db.expire_all()
    remaining_addrs = db.exec(
        select(UserAddress).where(UserAddress.user_id == buyer.id)
    ).all()
    assert len(remaining_addrs) == 0

    order = db.get(Order, order_id)
    assert order is not None
    snap = order.shipping_address_snapshot or {}
    assert "Nguyễn Văn Bí Mật" not in str(snap.get("recipient_name", ""))
    assert "0909888777" not in str(snap.get("phone", ""))
    assert "88 Đồng Khởi" not in str(snap.get("address_line", ""))
    assert snap.get("district") == "Quận 1"
    assert snap.get("city") == "TP.HCM"


def test_delete_merchant_blocks_active_store_orders_and_suspends_store_after_completion(
    client: TestClient, db: Session
) -> None:
    """Merchant with active store SubOrders cannot delete account (409); after orders end, deletion suspends their store."""
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    store = _new_store(db, merchant, name="Merchant Delete Test")
    prod = Product(
        store_id=store.id,
        name="Pizza Hải Sản",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=210_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    _, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    assert (
        client.post(
            f"{settings.API_V1_STR}/carts/items",
            headers=b_hdr,
            json={"product_id": str(prod.id), "store_id": str(store.id), "quantity": 1},
        ).status_code
        == 200
    )
    r_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=b_hdr,
        json={
            "fulfillment_type": "INSTANT",
            "payment_method": "COD",
            "shipping_address": ADDR,
        },
    )
    assert r_co.status_code == 201
    sub_id = r_co.json()["sub_orders"][0]["id"]

    # Active store order -> 409 Conflict
    r_blocked = client.delete(f"{settings.API_V1_STR}/users/me", headers=m_hdr)
    assert r_blocked.status_code == 409

    # Cancel active order -> now deletion succeeds and suspends store
    assert (
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{sub_id}/status",
            headers=m_hdr,
            json={"status": "CANCELLED", "cancel_reason": "Đóng quán"},
        ).status_code
        == 200
    )
    r_ok = client.delete(f"{settings.API_V1_STR}/users/me", headers=m_hdr)
    assert r_ok.status_code == 200

    db.expire_all()
    refreshed_store = db.get(Store, store.id)
    assert refreshed_store is not None
    assert str(refreshed_store.status) == StoreStatus.SUSPENDED.value
    assert refreshed_store.is_accepting_orders is False


def test_semantic_search_filters_out_negated_spicy_products(
    client: TestClient, db: Session
) -> None:
    """Query 'pizza không cay' must exclude spicy/chili/diavola pizzas while keeping mild Margherita."""
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    store = _new_store(db, merchant, name="AI Negation Pizzeria")

    items = [
        ("Pizza Margherita Phô Mai", "Phô mai mozzarella béo ngậy, xốt cà chua Ý, hợp trẻ em"),
        ("Pizza Diavola Ớt Cay Nồng", "Xúc xích cay, ớt đỏ và xốt cay đặc trưng"),
        ("Pizza Bò Cay Tiêu Đen", "Thịt bò nướng sốt tiêu đen cay nồng"),
    ]
    for name, desc in items:
        vec, prov = embed_text_with_provider(f"{name} {desc}", "RETRIEVAL_DOCUMENT")
        db.add(
            Product(
                store_id=store.id,
                name=name,
                description=desc,
                fulfillment_type=FulfillmentType.INSTANT,
                base_price=190_000,
                embedding=vec,
                embedding_provider=prov,
            )
        )
    db.commit()

    r = client.get(
        f"{settings.API_V1_STR}/search/semantic",
        params={"q": "pizza không cay", "limit": 10},
    )
    assert r.status_code == 200
    names = [item["name"] for item in r.json()["data"]]
    assert "Pizza Margherita Phô Mai" in names
    assert "Pizza Diavola Ớt Cay Nồng" not in names
    assert "Pizza Bò Cay Tiêu Đen" not in names
