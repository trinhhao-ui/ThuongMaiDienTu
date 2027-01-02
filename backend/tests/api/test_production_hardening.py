"""Comprehensive production-hardening regression tests covering all audit P0/P1 fixes."""

import hashlib
import hmac
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from threading import Barrier
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import Settings, settings
from app.core.db import engine
from app.core.middleware import rate_limiter
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import (
    CheckoutRequest,
    Order,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    RefundRecord,
    SubOrder,
)
from app.models.shipping import CarrierStatus, Shipment
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.embedding_service import embed_text_with_provider
from app.services.state_machine import expire_unpaid_online_orders
from app.services.vnpay_service import sign_vnpay_params
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string

ADDR = {
    "recipient_name": "Hardening Buyer",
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
    full_name: str | None = "Test User",
    is_superuser: bool = False,
) -> tuple[User, dict[str, str]]:
    email, pw = random_email(), "Password123!"
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email,
            password=pw,
            full_name=full_name,
            role=role,
            is_superuser=is_superuser,
        ),
    )
    headers = user_authentication_headers(client=client, email=email, password=pw)
    return user, headers


def _new_store(
    db: Session,
    owner: User,
    *,
    name: str = "Hardening Pizza",
    district: str = "Quận 1",
    commission_rate: float = 0.15,
) -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address="10 Pasteur",
        district=district,
        phone="0901234567",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        commission_rate=commission_rate,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_same_user_concurrent_double_checkout_creates_single_order_and_idempotency(
    client: TestClient, db: Session
) -> None:
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Idem Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=10,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    # 1. Two simultaneous requests from the SAME user (no Idempotency-Key) -> only 1 succeeds
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    barrier = Barrier(2)

    def _run() -> str:
        with Session(engine) as s:
            u = s.get(User, buyer.id)
            assert u is not None
            barrier.wait(timeout=5)
            try:
                execute_checkout(
                    s,
                    u,
                    CheckoutRequest(
                        fulfillment_type=FulfillmentType.STANDARD,
                        payment_method=PaymentMethod.COD,
                        shipping_address=ADDR,
                    ),
                )
                return "OK"
            except Exception as exc:
                return f"ERR:{getattr(exc, 'status_code', type(exc).__name__)}"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted([f.result() for f in [pool.submit(_run), pool.submit(_run)]])

    assert results == ["ERR:400", "OK"]
    db.expire_all()
    p_after = db.get(Product, prod.id)
    assert p_after is not None and p_after.stock_quantity == 9

    # 2. Idempotency-Key replay returns exact same Order ID without re-deducting stock
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    idem_key = f"idem-{random_lower_string()[:8]}"
    r1 = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers={**b_hdr, "Idempotency-Key": idem_key},
        json={
            "fulfillment_type": "STANDARD",
            "payment_method": "COD",
            "shipping_address": ADDR,
        },
    )
    r2 = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers={**b_hdr, "Idempotency-Key": idem_key},
        json={
            "fulfillment_type": "STANDARD",
            "payment_method": "COD",
            "shipping_address": ADDR,
        },
    )
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"]
    db.expire_all()
    p_final = db.get(Product, prod.id)
    assert p_final is not None and p_final.stock_quantity == 8


def test_mock_payment_blocked_on_vnpay_cod_and_merchant_blocked_on_unpaid_online(
    client: TestClient, db: Session
) -> None:
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="VNPay Guard Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.VNPAY,
            shipping_address=ADDR,
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()

    # Mock payment endpoint MUST reject VNPAY order even when ENABLE_MOCK_PAYMENT=True
    with patch("app.core.config.settings.ENABLE_MOCK_PAYMENT", True):
        r_mock = client.post(
            f"{settings.API_V1_STR}/payments/mock/complete",
            headers=b_hdr,
            json={"order_id": str(order.id), "success": True},
        )
        assert r_mock.status_code == 400

    # Merchant MUST NOT be allowed to start PREPARING an UNPAID VNPAY order
    r_prep = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
        headers=m_hdr,
        json={"status": "PREPARING"},
    )
    assert r_prep.status_code == 422

    # Once VNPay IPN confirms PAID, Merchant can prepare & dispatch
    ipn_base = {
        "vnp_TxnRef": order.payment_txn_ref,
        "vnp_Amount": str(order.grand_total * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
    }
    ipn_params = {
        **ipn_base,
        "vnp_SecureHash": sign_vnpay_params(ipn_base, settings.VNPAY_HASH_SECRET),
    }
    assert client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=ipn_params).json()["RspCode"] == "00"

    r_prep_ok = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
        headers=m_hdr,
        json={"status": "PREPARING"},
    )
    assert r_prep_ok.status_code == 200


def test_vnpay_failed_restores_stock_and_cancel_paid_creates_refund_record(
    client: TestClient, db: Session
) -> None:
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Refundable Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=150_000,
        stock_quantity=5,
    )
    now = datetime.now(UTC)
    voucher = Voucher(
        code=f"RFD{random_lower_string()[:5].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=20_000,
        min_order_amount=50_000,
        usage_limit=5,
        max_uses_per_user=1,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=10),
    )
    db.add_all([prod, voucher])
    db.commit()
    db.refresh(prod)
    db.refresh(voucher)

    # 1. Failed VNPay IPN cancels sub-order & restores stock + voucher + per-user usage
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=2, store_id=store.id)
    )
    order1 = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.VNPAY,
            shipping_address=ADDR,
            platform_voucher_code=voucher.code,
        ),
    )
    fail_base = {
        "vnp_TxnRef": order1.payment_txn_ref,
        "vnp_Amount": str(order1.grand_total * 100),
        "vnp_ResponseCode": "24",
        "vnp_TransactionStatus": "02",
    }
    fail_params = {
        **fail_base,
        "vnp_SecureHash": sign_vnpay_params(fail_base, settings.VNPAY_HASH_SECRET),
    }
    assert client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=fail_params).json()["RspCode"] == "00"

    db.expire_all()
    assert db.get(Product, prod.id).stock_quantity == 5  # type: ignore[union-attr]
    assert db.get(Voucher, voucher.id).used_count == 0  # type: ignore[union-attr]

    # 2. Same user can reuse voucher since prior order failed; pay via VNPay then cancel -> REFUND_REQUIRED
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    order2 = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.VNPAY,
            shipping_address=ADDR,
            platform_voucher_code=voucher.code,
        ),
    )
    ok_base = {
        "vnp_TxnRef": order2.payment_txn_ref,
        "vnp_Amount": str(order2.grand_total * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
    }
    ok_params = {
        **ok_base,
        "vnp_SecureHash": sign_vnpay_params(ok_base, settings.VNPAY_HASH_SECRET),
    }
    assert client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=ok_params).json()["RspCode"] == "00"

    so2 = db.exec(select(SubOrder).where(SubOrder.order_id == order2.id)).one()
    r_cancel = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{so2.id}/cancel",
        headers=b_hdr,
        json={"cancel_reason": "Đổi ý sau khi trả tiền"},
    )
    assert r_cancel.status_code == 200
    db.expire_all()
    refreshed_o2 = db.get(Order, order2.id)
    assert refreshed_o2 is not None
    assert refreshed_o2.payment_status == PaymentStatus.REFUND_REQUIRED
    assert refreshed_o2.refund_required_amount == order2.grand_total
    refunds = db.exec(select(RefundRecord).where(RefundRecord.order_id == order2.id)).all()
    assert len(refunds) == 1 and refunds[0].amount == order2.grand_total


def test_store_freeship_deducts_merchant_payout_and_per_user_voucher_limit(
    client: TestClient, db: Session
) -> None:
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, _ = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant, commission_rate=0.10)
    prod = Product(
        store_id=store.id,
        name="Store Freeship Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=200_000,
    )
    now = datetime.now(UTC)
    v_fs = Voucher(
        code=f"SFS{random_lower_string()[:5].upper()}",
        scope=VoucherScope.STORE,
        store_id=store.id,
        discount_type=DiscountType.FREESHIP,
        discount_value=18_000,
        min_order_amount=100_000,
        usage_limit=10,
        max_uses_per_user=1,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=10),
    )
    db.add_all([prod, v_fs])
    db.commit()
    db.refresh(prod)
    db.refresh(v_fs)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
            store_voucher_codes={str(store.id): v_fs.code},
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    assert so.original_shipping_fee == 18_000
    assert so.store_shipping_subsidy == 18_000
    assert so.shipping_fee == 0
    assert so.platform_fee == 20_000
    # Merchant funds their own FREESHIP subsidy: 200k - 20k - 18k = 162k
    assert so.merchant_payout == 162_000

    # Complete & verify merchant dashboard reconciles to 0
    for st in ("PREPARING", "DELIVERING", "COMPLETED"):
        assert client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
            headers=m_hdr,
            json={"status": st},
        ).status_code == 200

    dash = client.get(f"{settings.API_V1_STR}/merchant/dashboard", headers=m_hdr).json()
    assert dash["total_store_shipping_subsidy"] == 18_000
    assert dash["reconciliation_diff"] == 0

    # Same user trying to reuse max_uses_per_user=1 voucher -> 409 Conflict
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    with pytest.raises(Exception) as exc_info:
        execute_checkout(
            db,
            buyer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.INSTANT,
                payment_method=PaymentMethod.COD,
                shipping_address=ADDR,
                store_voucher_codes={str(store.id): v_fs.code},
            ),
        )
    assert getattr(exc_info.value, "status_code", None) == 409


def test_privacy_reviews_no_email_public_stores_hide_commission_and_accentless_search(
    client: TestClient, db: Session
) -> None:
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    # Customer with NO full_name (raw email MUST NOT leak in public reviews)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER, full_name=None)
    store = _new_store(db, merchant, name="Quán Bếp Củi Sài Gòn", district="Quận 1", commission_rate=0.17)
    vec, prov = embed_text_with_provider("Pizza Phô Mai Béo Ngậy", "RETRIEVAL_DOCUMENT")
    prod = Product(
        store_id=store.id,
        name="Pizza Phô Mai Béo Ngậy",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=160_000,
        embedding=vec,
        embedding_provider=prov,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    # 1. Public store list hides commission_rate & matches accentless "quan 1" / "bep cui"
    r_pub = client.get(
        f"{settings.API_V1_STR}/stores",
        params={"district": "quan 1", "search": "bep cui"},
    )
    assert r_pub.status_code == 200
    matched = [s for s in r_pub.json()["data"] if s["id"] == str(store.id)]
    assert len(matched) == 1
    assert matched[0]["commission_rate"] is None

    # 2. Accentless semantic search district filter works
    r_ai = client.get(
        f"{settings.API_V1_STR}/search/semantic",
        params={"q": "pho mai beo", "district": "quan 1"},
    )
    assert r_ai.status_code == 200
    assert any(item["id"] == str(prod.id) for item in r_ai.json()["data"])

    # 3. Complete order, post review, verify email NEVER exposed
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    for st in ("PREPARING", "DELIVERING", "COMPLETED"):
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
            headers=m_hdr,
            json={"status": st},
        )
    r_rev = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=b_hdr,
        json={"sub_order_id": str(so.id), "rating": 5, "comment": "Ngon"},
    )
    assert r_rev.status_code == 201
    assert "@" not in (r_rev.json()["customer_name"] or "")

    r_list = client.get(f"{settings.API_V1_STR}/stores/{store.id}/reviews")
    assert r_list.status_code == 200
    assert buyer.email not in json.dumps(r_list.json())


def test_user_soft_delete_preserves_orders_and_blocks_active_order_delete(
    client: TestClient, db: Session
) -> None:
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="History Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=150_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()

    # Active order -> DELETE /users/me MUST return 409 Conflict
    assert client.delete(f"{settings.API_V1_STR}/users/me", headers=b_hdr).status_code == 409

    # Complete order -> DELETE /users/me soft-deletes & anonymizes PII while keeping Order intact
    for st in ("PREPARING", "DELIVERING", "COMPLETED"):
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
            headers=m_hdr,
            json={"status": st},
        )
    assert client.delete(f"{settings.API_V1_STR}/users/me", headers=b_hdr).status_code == 200
    db.expire_all()
    anonymized = db.get(User, buyer.id)
    assert anonymized is not None
    assert anonymized.is_active is False
    assert anonymized.deleted_at is not None
    assert anonymized.email.endswith("@anonymized.local")
    assert db.get(Order, order.id) is not None


def test_ghn_delivery_fail_no_premature_restock_hmac_webhook_and_ttl_expiry(
    client: TestClient, db: Session
) -> None:
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, _ = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    kit = Product(
        store_id=store.id,
        name="Perishable Dough",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=120_000,
        stock_quantity=5,
    )
    db.add(kit)
    db.commit()
    db.refresh(kit)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=kit.id, quantity=2, store_id=store.id)
    )
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
        headers=m_hdr,
        json={"status": "PACKING"},
    )
    disp = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=m_hdr,
    ).json()
    code = disp["shipment"]["tracking_code"]

    # Send GHN delivery_fail signed via HMAC-SHA256 X-Webhook-Signature
    raw_bytes = json.dumps({"OrderCode": code, "Status": "delivery_fail"}).encode("utf-8")
    sig = hmac.new(
        settings.SHIPPING_WEBHOOK_SECRET.encode("utf-8"),
        raw_bytes,
        hashlib.sha256,
    ).hexdigest()
    r_fail = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ghn",
        content=raw_bytes,
        headers={"Content-Type": "application/json", "X-Webhook-Signature": f"sha256={sig}"},
    )
    assert r_fail.status_code == 200
    assert r_fail.json()["carrier_status"] == CarrierStatus.DELIVERY_FAILED.value
    # Must NOT cancel or prematurely restock perishable goods!
    assert r_fail.json()["sub_order_status"] == OrderStatus.DELIVERING.value
    db.expire_all()
    assert db.get(Product, kit.id).stock_quantity == 3  # type: ignore[union-attr]
    assert db.exec(select(Shipment).where(Shipment.tracking_code == code)).one().carrier_status == CarrierStatus.DELIVERY_FAILED

    # Test TTL expiry of unpaid VNPAY order releases stock
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=kit.id, quantity=1, store_id=store.id)
    )
    stale_order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.VNPAY,
            shipping_address=ADDR,
        ),
    )
    stale_order.created_at = datetime.now(UTC) - timedelta(minutes=30)
    db.add(stale_order)
    db.commit()
    expired = expire_unpaid_online_orders(db, ttl_minutes=15)
    assert expired >= 1
    db.expire_all()
    assert db.get(Order, stale_order.id).payment_status == PaymentStatus.FAILED  # type: ignore[union-attr]
    assert db.get(Product, kit.id).stock_quantity == 3  # type: ignore[union-attr]


def test_production_config_guards_security_headers_and_rate_limit(
    client: TestClient,
) -> None:
    base = {
        "PROJECT_NAME": "Prod Guard",
        "SECRET_KEY": "real-strong-secret-key",
        "FIRST_SUPERUSER": "admin@unopizza.vn",
        "FIRST_SUPERUSER_PASSWORD": "RealStrongPassword123!",
        "DATABASE_URL": "postgresql://postgres:RealStrongDbPass123@localhost:5439/app",
        "VNPAY_HASH_SECRET": "REAL_VNPAY_SECRET_999",
        "SHIPPING_WEBHOOK_SECRET": "REAL_WEBHOOK_SECRET_999",
    }
    with pytest.raises(ValueError, match="ENABLE_MOCK_PAYMENT"):
        Settings(_env_file=None, FASTAPI_ENV=None, ENABLE_MOCK_PAYMENT=True, **base)
    with pytest.raises(ValueError, match="ENABLE_MOCK_SHIPPING"):
        Settings(_env_file=None, FASTAPI_ENV=None, ENABLE_MOCK_SHIPPING=True, **base)
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            **{**base, "SECRET_KEY": "replace-with-strong-random-secret"},
        )

    # Security headers & X-Request-ID + DB-backed health-check
    r_health = client.get(f"{settings.API_V1_STR}/utils/health-check/")
    assert r_health.status_code == 200
    assert r_health.json() is True
    assert r_health.headers.get("X-Request-ID")
    assert r_health.headers.get("X-Content-Type-Options") == "nosniff"
    assert r_health.headers.get("X-Frame-Options") == "DENY"

    # Payment config endpoint returns flag accurately
    r_pay_cfg = client.get(f"{settings.API_V1_STR}/payments/config")
    assert r_pay_cfg.status_code == 200
    assert "enable_mock_payment" in r_pay_cfg.json()

    # Rate limit triggers 429 on burst when enabled
    rate_limiter.reset()
    with patch.object(settings, "RATE_LIMIT_ENABLED", True):
        statuses = [
            client.post(
                f"{settings.API_V1_STR}/password-recovery/nobody@example.com",
            ).status_code
            for _ in range(12)
        ]
    assert 429 in statuses
    rate_limiter.reset()
