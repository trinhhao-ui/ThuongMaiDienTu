"""Wave 1 P0 regression tests — TDD suite covering all 8 P0 blockers."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.core.middleware import InMemoryRateLimiter, rate_limiter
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
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.vnpay_service import sign_vnpay_params
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string

ADDR = {
    "recipient_name": "Wave1 Buyer",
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
            full_name="Wave1 User",
            role=role,
            is_superuser=is_superuser,
        ),
    )
    return user, user_authentication_headers(client=client, email=email, password=pw)


def _new_store(
    db: Session,
    owner: User,
    *,
    name: str = "Wave1 Pizza",
    district: str = "Quận 1",
    status: StoreStatus = StoreStatus.APPROVED,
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
        status=status,
        commission_rate=commission_rate,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_rate_limit_blocks_spoofed_testclient_and_xff_and_attaches_security_headers(
    client: TestClient,
) -> None:
    """Spoofed X-Forwarded-For: testclient or random IPs must NEVER bypass rate limit."""
    rate_limiter.reset()
    with patch.object(settings, "RATE_LIMIT_ENABLED", True):
        responses = [
            client.post(
                f"{settings.API_V1_STR}/password-recovery/nobody@example.com",
                headers={
                    "X-Forwarded-For": "testclient" if i % 2 == 0 else f"203.0.113.{i}",
                },
            )
            for i in range(12)
        ]
    rate_limiter.reset()

    throttled = [r for r in responses if r.status_code == 429]
    assert len(throttled) >= 2, (
        f"Expected 429 after 10 requests, got {[r.status_code for r in responses]}"
    )
    # 429 response must still carry X-Request-ID and OWASP Security Headers
    first_429 = throttled[0]
    assert first_429.headers.get("X-Request-ID")
    assert first_429.headers.get("X-Content-Type-Options") == "nosniff"
    assert first_429.headers.get("X-Frame-Options") == "DENY"


def test_rate_limiter_evicts_stale_keys_bounded_memory() -> None:
    """InMemoryRateLimiter must bound key cardinality to prevent OOM DoS."""
    limiter = InMemoryRateLimiter(max_keys=10)
    for idx in range(25):
        allowed, _ = limiter.allow(("/api/v1/login/access-token", f"198.51.100.{idx}"), 5, 60)
        assert allowed is True
    assert len(limiter._hits) <= 10


def test_suspended_and_pending_merchant_blocked_on_mutations_but_can_read(
    client: TestClient, db: Session
) -> None:
    """SUSPENDED and PENDING stores must get 403 on all merchant mutation/ops routes."""
    for blocked_status in (StoreStatus.SUSPENDED, StoreStatus.PENDING):
        merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
        buyer, _ = _new_user(client, db, UserRole.CUSTOMER)
        # Create APPROVED briefly to seed an order, then switch status
        store = _new_store(db, merchant, status=StoreStatus.APPROVED)
        prod = Product(
            store_id=store.id,
            name="Blocked Store Pizza",
            fulfillment_type=FulfillmentType.INSTANT,
            base_price=150_000,
        )
        db.add(prod)
        db.commit()
        db.refresh(prod)

        add_item_to_cart(db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id))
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

        store.status = blocked_status
        db.add(store)
        db.commit()

        # Read-only endpoints still allowed so merchant sees status & ledger
        assert client.get(f"{settings.API_V1_STR}/merchant/store", headers=m_hdr).status_code == 200
        assert client.get(f"{settings.API_V1_STR}/merchant/dashboard", headers=m_hdr).status_code == 200

        # All mutation & operational routes must return 403 Forbidden
        assert (
            client.patch(
                f"{settings.API_V1_STR}/merchant/store",
                headers=m_hdr,
                json={"is_accepting_orders": True},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"{settings.API_V1_STR}/merchant/products",
                headers=m_hdr,
                json={
                    "name": "Sneaky Pizza",
                    "fulfillment_type": "INSTANT",
                    "base_price": 120_000,
                },
            ).status_code
            == 403
        )
        now = datetime.now(UTC)
        assert (
            client.post(
                f"{settings.API_V1_STR}/merchant/vouchers",
                headers=m_hdr,
                json={
                    "code": f"BLK{random_lower_string()[:5].upper()}",
                    "discount_type": "FIXED",
                    "discount_value": 10_000,
                    "valid_from": (now - timedelta(days=1)).isoformat(),
                    "valid_to": (now + timedelta(days=5)).isoformat(),
                },
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
                headers=m_hdr,
                json={"status": "PREPARING"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
                headers=m_hdr,
            ).status_code
            == 403
        )


def test_partial_cancel_unpaid_multi_store_then_vnpay_ipn_creates_partial_refund(
    client: TestClient, db: Session
) -> None:
    """Cancelling 1 of 2 sub-orders while UNPAID then receiving VNPay 00 MUST create a partial RefundRecord."""
    m1, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    m2, m2_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    s1 = _new_store(db, m1, name="Shop A")
    s2 = _new_store(db, m2, name="Shop B")
    p1 = Product(
        store_id=s1.id,
        name="Kit A",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=150_000,
        stock_quantity=5,
    )
    p2 = Product(
        store_id=s2.id,
        name="Kit B",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=200_000,
        stock_quantity=5,
    )
    db.add_all([p1, p2])
    db.commit()
    db.refresh(p1)
    db.refresh(p2)

    # Seed a 2-sub-order UNPAID VNPay order directly (Chain-store carts are single-branch,
    # while order/IPN refund state machine still guarantees exact multi-sub-order reconciliation).
    order = Order(
        customer_id=buyer.id,
        fulfillment_type=FulfillmentType.STANDARD,
        payment_method=PaymentMethod.VNPAY,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=f"TXN{random_lower_string()[:10].upper()}",
        shipping_address_snapshot=ADDR,
        subtotal=350_000,
        shipping_fee=50_000,
        grand_total=400_000,
    )
    db.add(order)
    db.flush()
    sub_a = SubOrder(
        order_id=order.id,
        store_id=s1.id,
        status=OrderStatus.PENDING,
        subtotal=150_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=s1.commission_rate,
        customer_paid=175_000,
        platform_fee=22_500,
        merchant_payout=127_500,
    )
    sub_b = SubOrder(
        order_id=order.id,
        store_id=s2.id,
        status=OrderStatus.PENDING,
        subtotal=200_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=s2.commission_rate,
        customer_paid=225_000,
        platform_fee=30_000,
        merchant_payout=170_000,
    )
    db.add_all([sub_a, sub_b])
    db.commit()
    db.refresh(order)
    db.refresh(sub_a)
    db.refresh(sub_b)

    # Customer cancels Shop A while Order is still UNPAID
    r_cancel = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{sub_a.id}/cancel",
        headers=b_hdr,
        json={"cancel_reason": "Hủy bớt shop A trước khi IPN tới"},
    )
    assert r_cancel.status_code == 200

    # VNPay IPN 00 arrives for full grand_total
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
    r_ipn = client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=ipn_params)
    assert r_ipn.status_code == 200 and r_ipn.json()["RspCode"] == "00"

    db.expire_all()
    refreshed = db.get(Order, order.id)
    assert refreshed is not None
    assert refreshed.payment_status == PaymentStatus.PARTIALLY_REFUNDED
    assert refreshed.refund_required_amount == sub_a.customer_paid

    refunds = db.exec(select(RefundRecord).where(RefundRecord.order_id == order.id)).all()
    assert len(refunds) == 1
    assert refunds[0].sub_order_id == sub_a.id
    assert refunds[0].amount == sub_a.customer_paid
    assert refunds[0].status == "PENDING"

    # Shop B (still PENDING) can proceed to PACKING on PARTIALLY_REFUNDED order
    r_pack = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_b.id}/status",
        headers=m2_hdr,
        json={"status": "PACKING"},
    )
    assert r_pack.status_code == 200


def test_store_freeship_exceeding_net_keeps_exact_negative_payout_and_zero_reconciliation_diff(
    client: TestClient, db: Session
) -> None:
    """When store FREESHIP exceeds (net - platform_fee), merchant_payout must go negative so ledger reconciles to 0."""
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    admin, a_hdr = _new_user(client, db, UserRole.ADMIN, is_superuser=True)
    buyer, _ = _new_user(client, db, UserRole.CUSTOMER)
    _ = admin
    store = _new_store(db, merchant, district="Quận 1", commission_rate=0.15)
    sauce = Product(
        store_id=store.id,
        name="Small Sauce Cup",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=20_000,
        stock_quantity=10,
    )
    now = datetime.now(UTC)
    v_fs = Voucher(
        code=f"NEGFS{random_lower_string()[:5].upper()}",
        scope=VoucherScope.STORE,
        store_id=store.id,
        discount_type=DiscountType.FREESHIP,
        discount_value=25_000,
        min_order_amount=0,
        usage_limit=10,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=10),
    )
    db.add_all([sauce, v_fs])
    db.commit()
    db.refresh(sauce)
    db.refresh(v_fs)

    add_item_to_cart(db, buyer.id, CartItemAdd(product_id=sauce.id, quantity=1, store_id=store.id))
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,  # same district GHN = 25,000 VND
            store_voucher_codes={str(store.id): v_fs.code},
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    # 20,000 - 3,000 (15%) - 25,000 (store freeship) = -8,000 VND
    assert so.platform_fee == 3_000
    assert so.store_shipping_subsidy == 25_000
    assert so.merchant_payout == -8_000

    for st in ("PACKING", "DELIVERING", "COMPLETED"):
        assert (
            client.patch(
                f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
                headers=m_hdr,
                json={"status": st},
            ).status_code
            == 200
        )

    m_dash = client.get(f"{settings.API_V1_STR}/merchant/dashboard", headers=m_hdr).json()
    assert m_dash["reconciliation_diff"] == 0
    a_dash = client.get(f"{settings.API_V1_STR}/admin/dashboard", headers=a_hdr).json()
    assert a_dash["reconciliation_diff"] == 0


def test_percent_voucher_uses_decimal_round_half_up() -> None:
    """50% of 105 VND = 52.5 must round UP to 53 VND (ROUND_HALF_UP), not 52 (banker's float round)."""
    from app.services.voucher_service import calculate_discount

    now = datetime.now(UTC)
    voucher = Voucher(
        code="HALFUP50",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.PERCENT,
        discount_value=50,
        min_order_amount=0,
        usage_limit=10,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    assert calculate_discount(voucher, subtotal=105) == 53


def test_zero_grand_total_order_rejects_vnpay(
    client: TestClient, db: Session
) -> None:
    """VNPay rejects 0 VND transactions; checkout must return 400 if grand_total == 0."""
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant, district="Quận 1")
    prod = Product(
        store_id=store.id,
        name="Promo Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=100_000,
    )
    now = datetime.now(UTC)
    v_store = Voucher(
        code=f"FREE100{random_lower_string()[:4].upper()}",
        scope=VoucherScope.STORE,
        store_id=store.id,
        discount_type=DiscountType.PERCENT,
        discount_value=100,
        min_order_amount=0,
        usage_limit=10,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    v_ship = Voucher(
        code=f"FS100{random_lower_string()[:4].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FREESHIP,
        discount_value=50_000,
        min_order_amount=0,
        usage_limit=10,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([prod, v_store, v_ship])
    db.commit()
    db.refresh(prod)

    add_item_to_cart(db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id))
    resp = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=b_hdr,
        json={
            "fulfillment_type": "INSTANT",
            "payment_method": "VNPAY",
            "shipping_address": ADDR,
            "store_voucher_codes": {str(store.id): v_store.code},
            "platform_voucher_code": v_ship.code,
        },
    )
    assert resp.status_code == 400


def test_admin_refund_list_and_resolve_lifecycle(
    client: TestClient, db: Session
) -> None:
    """Admin can list & resolve PENDING RefundRecords; non-admin gets 403; double-resolve gets 409."""
    admin, a_hdr = _new_user(client, db, UserRole.ADMIN, is_superuser=True)
    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Refund Flow Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    add_item_to_cart(db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id))
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.VNPAY,
            shipping_address=ADDR,
        ),
    )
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

    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    assert (
        client.post(
            f"{settings.API_V1_STR}/orders/sub-orders/{so.id}/cancel",
            headers=b_hdr,
            json={"cancel_reason": "Hủy đơn đã trả tiền"},
        ).status_code
        == 200
    )

    # Non-admin blocked (403)
    assert client.get(f"{settings.API_V1_STR}/admin/refunds", headers=b_hdr).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/admin/refunds", headers=m_hdr).status_code == 403

    # Admin lists PENDING refunds
    r_list = client.get(
        f"{settings.API_V1_STR}/admin/refunds",
        headers=a_hdr,
        params={"status": "PENDING"},
    )
    assert r_list.status_code == 200
    rows = [row for row in r_list.json()["data"] if row["order_id"] == str(order.id)]
    assert len(rows) == 1
    refund_id = rows[0]["id"]
    assert rows[0]["payment_txn_ref"] == order.payment_txn_ref
    assert rows[0]["amount"] == order.grand_total

    # Admin resolves refund -> COMPLETED
    r_resolve = client.patch(
        f"{settings.API_V1_STR}/admin/refunds/{refund_id}",
        headers=a_hdr,
        json={"status": "COMPLETED", "resolution_note": "VNPAY-REF-2026-001"},
    )
    assert r_resolve.status_code == 200
    resolved = r_resolve.json()
    assert resolved["status"] == "COMPLETED"
    assert resolved["resolved_at"] is not None
    assert resolved["resolved_by_id"] == str(admin.id)
    assert resolved["resolution_note"] == "VNPAY-REF-2026-001"

    # Order transitions to REFUNDED with refund_required_amount == 0
    db.expire_all()
    refreshed_order = db.get(Order, order.id)
    assert refreshed_order is not None
    assert refreshed_order.payment_status == PaymentStatus.REFUNDED
    assert refreshed_order.refund_required_amount == 0

    # Double-resolve rejected (409)
    r_dup = client.patch(
        f"{settings.API_V1_STR}/admin/refunds/{refund_id}",
        headers=a_hdr,
        json={"status": "COMPLETED"},
    )
    assert r_dup.status_code == 409


def test_concurrent_3pl_dispatch_calls_carrier_once_and_rolls_back_on_carrier_error(
    client: TestClient, db: Session
) -> None:
    """Two simultaneous dispatch clicks MUST call 3PL adapter only ONCE, and 3PL errors must revert status."""
    import time as time_mod
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from fastapi import HTTPException

    from app.core.db import engine
    from app.services.shipping.adapters import AhaMoveAdapter
    from app.services.shipping.dispatch import dispatch_sub_order_to_carrier

    merchant, m_hdr = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, _ = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant)
    prod = Product(
        store_id=store.id,
        name="Dispatch Concurrency Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=160_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    # Case 1: Carrier HTTP fails (502) -> sub_order MUST roll back from DISPATCHING to PREPARING
    add_item_to_cart(db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id))
    order_fail = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    so_fail = db.exec(select(SubOrder).where(SubOrder.order_id == order_fail.id)).one()
    assert (
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so_fail.id}/status",
            headers=m_hdr,
            json={"status": "PREPARING"},
        ).status_code
        == 200
    )

    def _boom(*_args: object, **_kwargs: object) -> dict[str, object]:
        raise HTTPException(status_code=502, detail="Simulated 3PL outage")

    with patch.object(AhaMoveAdapter, "create_shipment", side_effect=_boom):
        r_fail = client.post(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so_fail.id}/dispatch",
            headers=m_hdr,
        )
        assert r_fail.status_code == 502

    db.expire_all()
    assert db.get(SubOrder, so_fail.id).status == OrderStatus.PREPARING  # type: ignore[union-attr]

    # Case 2: Two simultaneous dispatch threads -> adapter.create_shipment called EXACTLY ONCE
    call_count = 0
    orig_create = AhaMoveAdapter.create_shipment

    def _slow_create(self: AhaMoveAdapter, *args: object, **kwargs: object) -> dict[str, object]:
        nonlocal call_count
        call_count += 1
        time_mod.sleep(0.15)
        return orig_create(self, *args, **kwargs)  # type: ignore[arg-type]

    barrier = Barrier(2)

    def _run_dispatch() -> int:
        with Session(engine) as s:
            actor = s.get(User, merchant.id)
            assert actor is not None
            barrier.wait(timeout=5)
            try:
                dispatch_sub_order_to_carrier(s, so_fail.id, actor)
                return 200
            except HTTPException as exc:
                return exc.status_code

    with patch.object(AhaMoveAdapter, "create_shipment", new=_slow_create):
        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = sorted([f.result() for f in [pool.submit(_run_dispatch), pool.submit(_run_dispatch)]])

    assert call_count == 1, f"Expected 3PL create_shipment once, got {call_count}"
    assert codes == [200, 409]


def test_ghn_outer_hcmc_districts_and_reject_out_of_area_instant(
    client: TestClient, db: Session
) -> None:
    """All 5 outer HCMC districts must map to real GHN IDs (not 1442); out-of-area INSTANT/GHN must return 400."""
    import pytest
    from fastapi import HTTPException

    from app.services.shipping.constants import resolve_ghn_district_id

    # All 5 outer HCMC districts have distinct non-District-1 GHN IDs
    outer_ids = {
        resolve_ghn_district_id("Huyện Bình Chánh"),
        resolve_ghn_district_id("Huyện Nhà Bè"),
        resolve_ghn_district_id("Huyện Hóc Môn"),
        resolve_ghn_district_id("Huyện Củ Chi"),
        resolve_ghn_district_id("Huyện Cần Giờ"),
    }
    assert len(outer_ids) == 5
    assert 1442 not in outer_ids

    # Unknown district must raise 400 instead of silently routing to Quận 1 (1442)
    with pytest.raises(HTTPException) as exc_info:
        resolve_ghn_district_id("Quận Hoàn Kiếm")
    assert exc_info.value.status_code == 400

    # INSTANT checkout to Hà Nội must be rejected with 400 Bad Request
    merchant, _ = _new_user(client, db, UserRole.STORE_MANAGER)
    buyer, b_hdr = _new_user(client, db, UserRole.CUSTOMER)
    store = _new_store(db, merchant, district="Quận 1")
    prod = Product(
        store_id=store.id,
        name="Hot Napoli Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)

    add_item_to_cart(db, buyer.id, CartItemAdd(product_id=prod.id, quantity=1, store_id=store.id))
    r_hanoi = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=b_hdr,
        json={
            "fulfillment_type": "INSTANT",
            "payment_method": "COD",
            "shipping_address": {
                "recipient_name": "Hanoi Customer",
                "phone": "0909123456",
                "address_line": "1 Tràng Tiền",
                "district": "Quận 1",
                "city": "Hà Nội",
            },
        },
    )
    assert r_hanoi.status_code == 400
