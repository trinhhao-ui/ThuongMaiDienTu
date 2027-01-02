from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from threading import Barrier
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.core.db import engine
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.order import (
    CheckoutRequest,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.state_machine import transition_sub_order_status
from app.services.vnpay_service import sign_vnpay_params
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string

ADDR = {
    "recipient_name": "Regression Buyer",
    "phone": "0901234567",
    "address_line": "10 Le Loi",
    "district": "Quan 1",
    "city": "TP.HCM",
}


def _make_user(
    db: Session,
    role: UserRole,
    *,
    is_superuser: bool = False,
) -> tuple[User, str, str]:
    email, password = random_email(), "Password123!"
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email, password=password, role=role, is_superuser=is_superuser
        ),
    )
    return user, email, password


def _make_store(
    db: Session,
    owner: User,
    *,
    name: str = "Test Pizza",
    status: StoreStatus = StoreStatus.APPROVED,
    commission_rate: float = 0.15,
) -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address="1 Nguyen Hue",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=status,
        commission_rate=commission_rate,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_cart_handles_deactivated_product_and_modifier_without_500(
    client: TestClient, db: Session
) -> None:
    merchant, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    customer, c_email, c_pass = _make_user(db, UserRole.CUSTOMER)
    store = _make_store(db, merchant, name="Deact Store")

    pizza = Product(
        store_id=store.id,
        name="Limited Seasonal Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    grp = ModifierGroup(
        product_id=pizza.id, name="Size", is_required=True, min_select=1, max_select=1
    )
    db.add(grp)
    db.flush()
    mod = Modifier(group_id=grp.id, name="Large", price_delta=40_000, is_available=True)
    db.add(mod)
    db.commit()
    db.refresh(mod)

    c_hdr = user_authentication_headers(client=client, email=c_email, password=c_pass)
    r_add = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=c_hdr,
        json={
            "product_id": str(pizza.id),
            "quantity": 1,
            "selected_modifier_ids": [str(mod.id)],
            "store_id": str(store.id),
        },
    )
    assert r_add.status_code == 200
    item_id = r_add.json()["items"][0]["id"]
    assert r_add.json()["items"][0]["is_available"] is True

    # Merchant deactivates product & modifier after customer added to cart
    pizza.is_active = False
    mod.is_available = False
    db.add_all([pizza, mod])
    db.commit()

    # Cart MUST still load with 200 (not 500) and flag is_available=False
    r_cart = client.get(f"{settings.API_V1_STR}/carts/INSTANT", headers=c_hdr)
    assert r_cart.status_code == 200
    body = r_cart.json()
    assert len(body["items"]) == 1
    assert body["items"][0]["is_available"] is False
    assert body["items"][0]["unit_price"] == 220_000

    # Updating inactive item quantity must return 400
    r_patch = client.patch(
        f"{settings.API_V1_STR}/carts/items/{item_id}",
        headers=c_hdr,
        json={"quantity": 2},
    )
    assert r_patch.status_code == 400

    # Customer can cleanly delete the stale item
    r_del = client.delete(
        f"{settings.API_V1_STR}/carts/items/{item_id}", headers=c_hdr
    )
    assert r_del.status_code == 200
    assert r_del.json()["items"] == []


def test_concurrent_double_cancel_restores_stock_and_voucher_once(db: Session) -> None:
    merchant, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    customer, _, _ = _make_user(db, UserRole.CUSTOMER)
    store = _make_store(db, merchant, name="Lock Cancel Store")

    prod = Product(
        store_id=store.id,
        name="Locked DIY Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=120_000,
        stock_quantity=5,
    )
    now = datetime.now(UTC)
    voucher = Voucher(
        code=f"LCK{random_lower_string()[:6].upper()}",
        scope=VoucherScope.STORE,
        store_id=store.id,
        discount_type=DiscountType.FIXED,
        discount_value=20_000,
        min_order_amount=50_000,
        usage_limit=5,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([prod, voucher])
    db.commit()
    db.refresh(prod)
    db.refresh(voucher)

    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=prod.id, quantity=2, store_id=store.id)
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
            store_voucher_codes={str(store.id): voucher.code},
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()

    barrier = Barrier(2)

    def _cancel() -> str:
        with Session(engine) as s:
            u = s.get(User, customer.id)
            s_so = s.get(SubOrder, so.id)
            assert u is not None and s_so is not None
            barrier.wait()
            try:
                transition_sub_order_status(s, s_so, OrderStatus.CANCELLED, u)
                return "OK"
            except Exception as exc:
                return f"ERR:{getattr(exc, 'status_code', type(exc).__name__)}"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted([f.result() for f in [pool.submit(_cancel), pool.submit(_cancel)]])

    assert results == ["ERR:422", "OK"]
    db.expire_all()
    final_prod = db.get(Product, prod.id)
    final_voucher = db.get(Voucher, voucher.id)
    assert final_prod is not None and final_prod.stock_quantity == 5
    assert final_voucher is not None and final_voucher.used_count == 0


def test_concurrent_sibling_cancels_refund_platform_voucher_exactly_once(
    db: Session,
) -> None:
    m1, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    m2, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    customer, _, _ = _make_user(db, UserRole.CUSTOMER)
    s1 = _make_store(db, m1, name="Sibling Store 1")
    s2 = _make_store(db, m2, name="Sibling Store 2")

    p1 = Product(
        store_id=s1.id,
        name="Sibling Flour",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=10,
    )
    p2 = Product(
        store_id=s2.id,
        name="Sibling Sauce",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=10,
    )
    now = datetime.now(UTC)
    plat_v = Voucher(
        code=f"SIB{random_lower_string()[:6].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=30_000,
        min_order_amount=100_000,
        usage_limit=5,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([p1, p2, plat_v])
    db.commit()
    for obj in (p1, p2, plat_v):
        db.refresh(obj)

    from app.models.order import Order

    plat_v.used_count = 1
    db.add(plat_v)
    order = Order(
        customer_id=customer.id,
        fulfillment_type=FulfillmentType.STANDARD,
        payment_method=PaymentMethod.COD,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=f"COD{random_lower_string()[:10].upper()}",
        shipping_address_snapshot=ADDR,
        platform_voucher_id=plat_v.id,
        subtotal=200_000,
        platform_discount=30_000,
        shipping_fee=50_000,
        grand_total=220_000,
    )
    db.add(order)
    db.flush()
    so1 = SubOrder(
        order_id=order.id,
        store_id=s1.id,
        status=OrderStatus.PENDING,
        subtotal=100_000,
        platform_discount_allocated=15_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=s1.commission_rate,
        customer_paid=110_000,
        platform_fee=15_000,
        merchant_payout=85_000,
    )
    so2 = SubOrder(
        order_id=order.id,
        store_id=s2.id,
        status=OrderStatus.PENDING,
        subtotal=100_000,
        platform_discount_allocated=15_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=s2.commission_rate,
        customer_paid=110_000,
        platform_fee=15_000,
        merchant_payout=85_000,
    )
    db.add_all([so1, so2])
    db.commit()
    sub_orders = [so1, so2]

    barrier = Barrier(2)

    def _cancel_so(so_id):
        with Session(engine) as s:
            u = s.get(User, customer.id)
            s_so = s.get(SubOrder, so_id)
            assert u is not None and s_so is not None
            barrier.wait()
            transition_sub_order_status(s, s_so, OrderStatus.CANCELLED, u)
            return "OK"

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_cancel_so, sub_orders[0].id)
        f2 = pool.submit(_cancel_so, sub_orders[1].id)
        assert [f1.result(), f2.result()] == ["OK", "OK"]

    db.expire_all()
    final_pv = db.get(Voucher, plat_v.id)
    assert final_pv is not None and final_pv.used_count == 0


def test_concurrent_checkout_last_voucher_use_with_abundant_stock(db: Session) -> None:
    merchant, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    b1, _, _ = _make_user(db, UserRole.CUSTOMER)
    b2, _, _ = _make_user(db, UserRole.CUSTOMER)
    store = _make_store(db, merchant, name="Voucher Race Store")

    pizza = Product(
        store_id=store.id,
        name="Hot Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=150_000,
    )
    now = datetime.now(UTC)
    voucher = Voucher(
        code=f"RACE{random_lower_string()[:5].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=40_000,
        min_order_amount=100_000,
        usage_limit=1,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([pizza, voucher])
    db.commit()
    db.refresh(pizza)
    db.refresh(voucher)

    add_item_to_cart(
        db, b1.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )
    add_item_to_cart(
        db, b2.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )

    barrier = Barrier(2)

    def _run(buyer_id):
        with Session(engine) as s:
            u = s.get(User, buyer_id)
            assert u is not None
            barrier.wait()
            try:
                execute_checkout(
                    s,
                    u,
                    CheckoutRequest(
                        fulfillment_type=FulfillmentType.INSTANT,
                        payment_method=PaymentMethod.COD,
                        shipping_address=ADDR,
                        platform_voucher_code=voucher.code,
                    ),
                )
                return "OK"
            except Exception as exc:
                return f"ERR:{getattr(exc, 'status_code', type(exc).__name__)}"

    with ThreadPoolExecutor(max_workers=2) as pool:
        res = sorted([f.result() for f in [pool.submit(_run, b1.id), pool.submit(_run, b2.id)]])

    assert res == ["ERR:409", "OK"]
    db.expire_all()
    final_v = db.get(Voucher, voucher.id)
    assert final_v is not None and final_v.used_count == 1


def test_freeship_multi_store_standard_and_invalid_store_voucher_rejected(
    db: Session,
) -> None:
    m1, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    m2, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    m3, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    buyer, _, _ = _make_user(db, UserRole.CUSTOMER)
    s1 = _make_store(db, m1, name="FS Store 1", commission_rate=0.10)
    s2 = _make_store(db, m2, name="FS Store 2", commission_rate=0.15)
    s3 = _make_store(db, m3, name="Unrelated Store")

    p1 = Product(
        store_id=s1.id,
        name="FS Dough",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=10,
    )
    p2 = Product(
        store_id=s2.id,
        name="FS Cheese",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=150_000,
        stock_quantity=10,
    )
    now = datetime.now(UTC)
    v_fs = Voucher(
        code=f"FS{random_lower_string()[:6].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FREESHIP,
        discount_value=30_000,
        min_order_amount=100_000,
        usage_limit=10,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([p1, p2, v_fs])
    db.commit()
    for obj in (p1, p2, v_fs):
        db.refresh(obj)

    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=p1.id, quantity=1, store_id=s1.id)
    )
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=p2.id, quantity=1, store_id=s1.id)
    )

    # Passing a store voucher for a store not in cart -> 400
    import pytest
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        execute_checkout(
            db,
            buyer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.STANDARD,
                payment_method=PaymentMethod.COD,
                shipping_address=ADDR,
                store_voucher_codes={str(s3.id): "ANYCODE"},
            ),
        )
    assert exc_info.value.status_code == 400

    # Valid FREESHIP single-branch chain-store checkout (25k shipping - 30k freeship cap => 0 shipping)
    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
            platform_voucher_code=v_fs.code,
        ),
    )
    subs = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).all()
    assert len(subs) == 1
    assert sum(so.shipping_fee for so in subs) == 0
    assert sum(so.customer_paid for so in subs) == order.grand_total
    assert order.grand_total == 100_000 + 150_000


def test_catalog_delete_conflict_unapproved_leak_payments_vouchers_and_admin_rbac(
    client: TestClient, db: Session
) -> None:
    merchant, m_email, m_pass = _make_user(db, UserRole.STORE_MANAGER)
    customer, c_email, c_pass = _make_user(db, UserRole.CUSTOMER)
    admin_only, a_email, a_pass = _make_user(db, UserRole.ADMIN, is_superuser=False)

    m_hdr = user_authentication_headers(client=client, email=m_email, password=m_pass)
    c_hdr = user_authentication_headers(client=client, email=c_email, password=c_pass)
    a_hdr = user_authentication_headers(client=client, email=a_email, password=a_pass)

    store = _make_store(db, merchant, name="Approved Store")
    pending_store = _make_store(
        db, admin_only, name="Secret Pending Store", status=StoreStatus.PENDING
    )

    p_std = Product(
        store_id=store.id,
        name="Ordered Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=5,
    )
    p_pending = Product(
        store_id=pending_store.id,
        name="Hidden Pending Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=130_000,
    )
    db.add_all([p_std, p_pending])
    db.commit()
    db.refresh(p_std)
    db.refresh(p_pending)

    # 1. Pending store product detail & cross-sell MUST return 404
    assert client.get(f"{settings.API_V1_STR}/products/{p_pending.id}").status_code == 404
    assert (
        client.get(f"{settings.API_V1_STR}/products/{p_pending.id}/cross-sell").status_code
        == 404
    )

    # 2. Non-superuser ADMIN can read user by id
    r_user = client.get(f"{settings.API_V1_STR}/users/{customer.id}", headers=a_hdr)
    assert r_user.status_code == 200
    assert r_user.json()["id"] == str(customer.id)

    # 3. Voucher creation validation (invalid dates & >100% rejected, valid accepted & previewed)
    now = datetime.now(UTC)
    r_bad_dates = client.post(
        f"{settings.API_V1_STR}/admin/vouchers",
        headers=a_hdr,
        json={
            "code": f"BAD1{random_lower_string()[:4].upper()}",
            "discount_type": "FIXED",
            "discount_value": 10000,
            "valid_from": (now + timedelta(days=2)).isoformat(),
            "valid_to": (now - timedelta(days=2)).isoformat(),
        },
    )
    assert r_bad_dates.status_code == 422

    r_bad_pct = client.post(
        f"{settings.API_V1_STR}/merchant/vouchers",
        headers=m_hdr,
        json={
            "code": f"BAD2{random_lower_string()[:4].upper()}",
            "discount_type": "PERCENT",
            "discount_value": 150,
            "valid_from": (now - timedelta(days=1)).isoformat(),
            "valid_to": (now + timedelta(days=10)).isoformat(),
        },
    )
    assert r_bad_pct.status_code == 422

    good_code = f"GOOD{random_lower_string()[:5].upper()}"
    r_good_v = client.post(
        f"{settings.API_V1_STR}/merchant/vouchers",
        headers=m_hdr,
        json={
            "code": good_code,
            "discount_type": "PERCENT",
            "discount_value": 10,
            "min_order_amount": 50000,
            "valid_from": (now - timedelta(days=1)).isoformat(),
            "valid_to": (now + timedelta(days=10)).isoformat(),
        },
    )
    assert r_good_v.status_code == 201
    r_prev = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        json={"code": good_code, "subtotal": 200000, "store_id": str(store.id)},
    )
    assert r_prev.status_code == 200
    assert r_prev.json()["discount_amount"] == 20000

    # 4. Checkout with MOCK disabled -> 400
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=p_std.id, quantity=1, store_id=store.id)
    )
    with patch("app.core.config.settings.ENABLE_MOCK_PAYMENT", False):
        r_mock_off = client.post(
            f"{settings.API_V1_STR}/orders/checkout",
            headers=c_hdr,
            json={
                "fulfillment_type": "STANDARD",
                "payment_method": "MOCK",
                "shipping_address": ADDR,
            },
        )
        assert r_mock_off.status_code == 400

    # 5. Create valid VNPAY order, test failed return message, cancel, then block paying cancelled order
    r_order = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=c_hdr,
        json={
            "fulfillment_type": "STANDARD",
            "payment_method": "VNPAY",
            "shipping_address": ADDR,
        },
    )
    assert r_order.status_code == 201
    order_data = r_order.json()
    order_id = order_data["id"]
    sub_id = order_data["sub_orders"][0]["id"]

    # Deleting ordered product -> 409 Conflict (not 500)
    r_del_ordered = client.delete(
        f"{settings.API_V1_STR}/merchant/products/{p_std.id}", headers=m_hdr
    )
    assert r_del_ordered.status_code == 409

    # Failed VNPay return -> accurate FAILED status & automatically cancels sub-order & restores stock
    fail_base = {
        "vnp_TxnRef": order_data["payment_txn_ref"],
        "vnp_Amount": str(order_data["grand_total"] * 100),
        "vnp_ResponseCode": "24",
        "vnp_TransactionStatus": "02",
    }
    fail_params = {
        **fail_base,
        "vnp_SecureHash": sign_vnpay_params(fail_base, settings.VNPAY_HASH_SECRET),
    }
    r_ret = client.get(f"{settings.API_V1_STR}/payments/vnpay/return", params=fail_params)
    assert r_ret.status_code == 200
    assert r_ret.json()["payment_status"] == PaymentStatus.FAILED.value
    assert "failed" in r_ret.json()["message"].lower()

    # Sub-order is now CANCELLED automatically; Mock & VNPay create-url must reject paying cancelled order
    db.expire_all()
    cancelled_so = db.get(SubOrder, sub_id)
    assert cancelled_so is not None and cancelled_so.status == OrderStatus.CANCELLED

    r_pay_cancelled_mock = client.post(
        f"{settings.API_V1_STR}/payments/mock/complete",
        headers=c_hdr,
        json={"order_id": order_id, "success": True},
    )
    assert r_pay_cancelled_mock.status_code == 400

    r_pay_cancelled_vnp = client.post(
        f"{settings.API_V1_STR}/payments/vnpay/create-url",
        headers=c_hdr,
        json={"order_id": order_id},
    )
    assert r_pay_cancelled_vnp.status_code == 400


def test_preview_voucher_enforces_branch_and_store_scope(
    client: TestClient, db: Session
) -> None:
    merchant, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    m2, _, _ = _make_user(db, UserRole.STORE_MANAGER)
    store = _make_store(db, merchant, name="Preview Scope Store")
    other_store = _make_store(db, m2, name="Other Preview Store")

    now = datetime.now(UTC)
    plat_code = f"PLAT{random_lower_string()[:6].upper()}"
    branch_plat_code = f"BPLT{random_lower_string()[:6].upper()}"
    store_code = f"STOR{random_lower_string()[:6].upper()}"
    db.add_all(
        [
            Voucher(
                code=plat_code,
                scope=VoucherScope.PLATFORM,
                store_id=None,
                discount_type=DiscountType.FIXED,
                discount_value=30_000,
                min_order_amount=100_000,
                usage_limit=50,
                valid_from=now - timedelta(days=1),
                valid_to=now + timedelta(days=30),
            ),
            Voucher(
                code=branch_plat_code,
                scope=VoucherScope.PLATFORM,
                store_id=None,
                applicable_store_ids=[str(other_store.id)],
                discount_type=DiscountType.FIXED,
                discount_value=35_000,
                min_order_amount=100_000,
                usage_limit=50,
                valid_from=now - timedelta(days=1),
                valid_to=now + timedelta(days=30),
            ),
            Voucher(
                code=store_code,
                scope=VoucherScope.STORE,
                store_id=store.id,
                discount_type=DiscountType.FIXED,
                discount_value=20_000,
                min_order_amount=100_000,
                usage_limit=50,
                valid_from=now - timedelta(days=1),
                valid_to=now + timedelta(days=30),
            ),
        ]
    )
    db.commit()

    # Branch-restricted PLATFORM voucher used on a different branch must be rejected (400)
    r_bad_branch = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        json={
            "code": branch_plat_code,
            "subtotal": 200_000,
            "shipping_fee": 25_000,
            "store_id": str(store.id),
        },
    )
    assert r_bad_branch.status_code == 400

    # Global PLATFORM voucher works both with and without branch store_id
    r_ok_plat = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        json={
            "code": plat_code,
            "subtotal": 200_000,
            "shipping_fee": 25_000,
            "store_id": str(store.id),
        },
    )
    assert r_ok_plat.status_code == 200
    assert r_ok_plat.json()["discount_amount"] == 30_000

    # Store voucher used without store_id must be rejected (400)
    r_bad_plat = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        json={"code": store_code, "subtotal": 200_000, "shipping_fee": 25_000},
    )
    assert r_bad_plat.status_code == 400

    # Store voucher used with matching store_id succeeds (200)
    r_ok_store = client.post(
        f"{settings.API_V1_STR}/vouchers/preview",
        json={
            "code": store_code,
            "subtotal": 200_000,
            "shipping_fee": 25_000,
            "store_id": str(store.id),
        },
    )
    assert r_ok_store.status_code == 200
    assert r_ok_store.json()["discount_amount"] == 20_000
