from datetime import time
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import CheckoutRequest, Order, PaymentMethod, PaymentStatus
from app.models.payment import PaymentLog
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.vnpay_service import sign_vnpay_params, verify_signature
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _create_vnpay_order(client: TestClient, db: Session) -> tuple[Order, dict[str, str]]:
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    c_email, c_pass = random_email(), random_lower_string()
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    store = Store(
        owner_id=merchant.id,
        name="VNPay Pizza",
        address="10 Le Lai",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    pizza = Product(
        store_id=store.id,
        name="Margherita Classic",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=150_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.VNPAY,
            shipping_address={
                "recipient_name": "VNPay Buyer",
                "phone": "0905556666",
                "address_line": "15 Ly Tu Trong",
                "district": "Quan 1",
                "city": "TP.HCM",
            },
        ),
    )
    headers = user_authentication_headers(client=client, email=c_email, password=c_pass)
    return order, headers


def test_vnpay_create_url_and_ipn_idempotency(
    client: TestClient, db: Session
) -> None:
    order, headers = _create_vnpay_order(client, db)

    # 1. Create VNPay payment URL
    r_url = client.post(
        f"{settings.API_V1_STR}/payments/vnpay/create-url",
        headers=headers,
        json={"order_id": str(order.id)},
    )
    assert r_url.status_code == 200
    pay_url = r_url.json()["payment_url"]
    parsed = urlparse(pay_url)
    qs = {k: v[0] for k, v in parse_qs(parsed.query).items()}
    assert int(qs["vnp_Amount"]) == order.grand_total * 100
    assert qs["vnp_TxnRef"] == order.payment_txn_ref
    assert verify_signature(qs, settings.VNPAY_HASH_SECRET) is True

    # 2. Tampered signature -> RspCode 97
    bad_sig_params = {
        "vnp_TxnRef": order.payment_txn_ref,
        "vnp_Amount": str(order.grand_total * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
        "vnp_SecureHash": "deadbeefinvalid",
    }
    r_bad_sig = client.get(
        f"{settings.API_V1_STR}/payments/vnpay/ipn", params=bad_sig_params
    )
    assert r_bad_sig.status_code == 200
    assert r_bad_sig.json()["RspCode"] == "97"

    # 3. Mismatched amount (with valid signature) -> RspCode 04
    wrong_amt_base = {
        "vnp_TxnRef": order.payment_txn_ref,
        "vnp_Amount": str((order.grand_total + 1000) * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
    }
    wrong_amt_params = {
        **wrong_amt_base,
        "vnp_SecureHash": sign_vnpay_params(wrong_amt_base, settings.VNPAY_HASH_SECRET),
    }
    r_wrong_amt = client.get(
        f"{settings.API_V1_STR}/payments/vnpay/ipn", params=wrong_amt_params
    )
    assert r_wrong_amt.status_code == 200
    assert r_wrong_amt.json()["RspCode"] == "04"

    # 4. Valid IPN first time -> RspCode 00, Order becomes PAID, PaymentLog written
    valid_base = {
        "vnp_TxnRef": order.payment_txn_ref,
        "vnp_Amount": str(order.grand_total * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
        "vnp_TransactionNo": "14298765",
    }
    valid_params = {
        **valid_base,
        "vnp_SecureHash": sign_vnpay_params(valid_base, settings.VNPAY_HASH_SECRET),
    }
    r_ok = client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=valid_params)
    assert r_ok.status_code == 200
    assert r_ok.json()["RspCode"] == "00"

    db.expire_all()
    updated_order = db.get(Order, order.id)
    assert updated_order is not None
    assert updated_order.payment_status == PaymentStatus.PAID

    logs = db.exec(select(PaymentLog).where(PaymentLog.order_id == order.id)).all()
    assert len(logs) == 1

    # 5. Duplicate IPN -> idempotent RspCode 02, still only 1 log
    r_dup = client.get(f"{settings.API_V1_STR}/payments/vnpay/ipn", params=valid_params)
    assert r_dup.status_code == 200
    assert r_dup.json()["RspCode"] == "02"
    logs_after = db.exec(select(PaymentLog).where(PaymentLog.order_id == order.id)).all()
    assert len(logs_after) == 1


def test_mock_payment_endpoint_respects_feature_flag(
    client: TestClient, db: Session
) -> None:
    # Create a MOCK order to test valid mock settlement + flag gating
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    c_email, c_pass = random_email(), random_lower_string()
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    store = Store(
        owner_id=merchant.id,
        name="Mock Flag Pizza",
        address="10 Le Lai",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    pizza = Product(
        store_id=store.id,
        name="Mock Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=150_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )
    with patch("app.core.config.settings.ENABLE_MOCK_PAYMENT", True):
        order = execute_checkout(
            db,
            customer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.INSTANT,
                payment_method=PaymentMethod.MOCK,
                shipping_address={
                    "recipient_name": "Mock Buyer",
                    "phone": "0905556666",
                    "address_line": "15 Ly Tu Trong",
                    "district": "Quan 1",
                    "city": "TP.HCM",
                },
            ),
        )
    headers = user_authentication_headers(client=client, email=c_email, password=c_pass)

    # Disabled -> 404
    with patch("app.core.config.settings.ENABLE_MOCK_PAYMENT", False):
        r_disabled = client.post(
            f"{settings.API_V1_STR}/payments/mock/complete",
            headers=headers,
            json={"order_id": str(order.id), "success": True},
        )
        assert r_disabled.status_code == 404

    # Enabled -> 200 & PAID
    with patch("app.core.config.settings.ENABLE_MOCK_PAYMENT", True):
        r_enabled = client.post(
            f"{settings.API_V1_STR}/payments/mock/complete",
            headers=headers,
            json={"order_id": str(order.id), "success": True},
        )
        assert r_enabled.status_code == 200
        assert r_enabled.json()["payment_status"] == PaymentStatus.PAID.value
