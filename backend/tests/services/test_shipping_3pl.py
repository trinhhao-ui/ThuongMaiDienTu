from concurrent.futures import ThreadPoolExecutor
from datetime import time
from threading import Barrier
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.core.db import engine
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import (
    CheckoutRequest,
    Order,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.shipping import (
    CarrierStatus,
    Shipment,
    ShipmentWebhookLog,
    ShippingCarrier,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.shipping_service import (
    process_carrier_webhook,
    resolve_ghn_district_id,
)
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _setup_merchant_and_customer(
    client: TestClient, db: Session, *, district: str = "Quận 1"
) -> tuple[User, dict[str, str], User, dict[str, str], Store]:
    m_email, m_pass = random_email(), "Password123!"
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )
    m_headers = user_authentication_headers(client=client, email=m_email, password=m_pass)

    c_email, c_pass = random_email(), "Password123!"
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    c_headers = user_authentication_headers(client=client, email=c_email, password=c_pass)

    store = Store(
        owner_id=merchant.id,
        name=f"3PL Test Store {random_lower_string()[:5]}",
        address="88 Pasteur",
        district=district,
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return merchant, m_headers, customer, c_headers, store


def test_dynamic_shipping_quote_ahamove_and_ghn(
    client: TestClient, db: Session
) -> None:
    _, _, _, _, store = _setup_merchant_and_customer(client, db, district="Quận 1")

    # INSTANT same district -> AhaMove 18.000
    r_same = client.post(
        f"{settings.API_V1_STR}/shipping/quote",
        json={
            "store_id": str(store.id),
            "to_district": "Quận 1",
            "fulfillment_type": "INSTANT",
            "weight_grams": 600,
        },
    )
    assert r_same.status_code == 200
    q_same = r_same.json()
    assert q_same["carrier"] == "AHAMOVE"
    assert q_same["service_code"] == "SGN-BIKE"
    assert q_same["shipping_fee"] == 18_000

    # INSTANT cross inner district -> AhaMove 25.000
    r_inner = client.post(
        f"{settings.API_V1_STR}/shipping/quote",
        json={
            "store_id": str(store.id),
            "to_district": "Quận 3",
            "fulfillment_type": "INSTANT",
            "weight_grams": 600,
        },
    )
    assert r_inner.status_code == 200
    assert r_inner.json()["shipping_fee"] == 25_000

    # INSTANT outer district -> AhaMove 35.000
    r_outer = client.post(
        f"{settings.API_V1_STR}/shipping/quote",
        json={
            "store_id": str(store.id),
            "to_district": "TP. Thủ Đức",
            "fulfillment_type": "INSTANT",
            "weight_grams": 600,
        },
    )
    assert r_outer.status_code == 200
    assert r_outer.json()["shipping_fee"] == 35_000

    # STANDARD same district 500g -> GHN 25.000; 2000g -> 25.000 + 2*3.000 = 31.000
    r_ghn_light = client.post(
        f"{settings.API_V1_STR}/shipping/quote",
        json={
            "store_id": str(store.id),
            "to_district": "Quận 1",
            "fulfillment_type": "STANDARD",
            "weight_grams": 500,
        },
    )
    assert r_ghn_light.status_code == 200
    assert r_ghn_light.json()["carrier"] == "GHN"
    assert r_ghn_light.json()["shipping_fee"] == 25_000

    r_ghn_heavy = client.post(
        f"{settings.API_V1_STR}/shipping/quote",
        json={
            "store_id": str(store.id),
            "to_district": "Quận 1",
            "fulfillment_type": "STANDARD",
            "weight_grams": 2000,
        },
    )
    assert r_ghn_heavy.status_code == 200
    assert r_ghn_heavy.json()["shipping_fee"] == 31_000


def test_instant_dispatch_ahamove_and_idempotent_webhook_lifecycle(
    client: TestClient, db: Session
) -> None:
    _, m_headers, customer, c_headers, store = _setup_merchant_and_customer(
        client, db, district="Quận 1"
    )
    pizza = Product(
        store_id=store.id,
        name="3PL Pizza Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
        weight_grams=600,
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
            payment_method=PaymentMethod.COD,
            shipping_address={
                "recipient_name": "Minh Anh",
                "phone": "0908889999",
                "address_line": "120 Nguyễn Huệ",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    # Dynamic same-district AhaMove shipping fee should be 18.000
    assert so.shipping_fee == 18_000

    # Dispatch from PENDING must fail (422)
    r_bad_state = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=m_headers,
    )
    assert r_bad_state.status_code == 422

    # Move PENDING -> PREPARING
    r_prep = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
        headers=m_headers,
        json={"status": "PREPARING"},
    )
    assert r_prep.status_code == 200

    # Customer cannot dispatch (403)
    r_cust_dispatch = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=c_headers,
    )
    assert r_cust_dispatch.status_code == 403

    # Merchant dispatches -> creates AhaMove Shipment & moves to DELIVERING
    r_disp = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=m_headers,
    )
    assert r_disp.status_code == 200
    body = r_disp.json()
    assert body["status"] == "DELIVERING"
    assert body["shipment"] is not None
    assert body["shipment"]["carrier"] == "AHAMOVE"
    assert body["shipment"]["tracking_code"].startswith("AHA-")
    tracking_code = body["shipment"]["tracking_code"]

    # Webhook with invalid secret -> 403
    r_bad_secret = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": "wrong-secret"},
        json={"tracking_code": tracking_code, "status": "PICKED_UP"},
    )
    assert r_bad_secret.status_code == 403

    # Valid PICKED_UP webhook
    r_pickup = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"tracking_code": tracking_code, "status": "PICKED_UP"},
    )
    assert r_pickup.status_code == 200
    assert r_pickup.json()["idempotent"] is False
    assert r_pickup.json()["carrier_status"] == "PICKED_UP"
    assert r_pickup.json()["sub_order_status"] == "DELIVERING"

    # Valid DELIVERED webhook -> SubOrder COMPLETED + COD Order PAID
    r_deliv = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"tracking_code": tracking_code, "status": "COMPLETED"},
    )
    assert r_deliv.status_code == 200
    assert r_deliv.json()["idempotent"] is False
    assert r_deliv.json()["carrier_status"] == "DELIVERED"
    assert r_deliv.json()["sub_order_status"] == "COMPLETED"

    # Duplicate DELIVERED webhook -> idempotent=True and NO duplicate webhook log
    r_dup = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"tracking_code": tracking_code, "status": "COMPLETED"},
    )
    assert r_dup.status_code == 200
    assert r_dup.json()["idempotent"] is True

    db.expire_all()
    refreshed_order = db.get(Order, order.id)
    assert refreshed_order is not None
    assert refreshed_order.payment_status == PaymentStatus.PAID

    logs = db.exec(
        select(ShipmentWebhookLog).where(
            ShipmentWebhookLog.tracking_code == tracking_code,
            ShipmentWebhookLog.event_status == CarrierStatus.DELIVERED.value,
        )
    ).all()
    assert len(logs) == 1


def test_standard_dispatch_ghn_and_webhook_cancel_restores_stock_plus_mock_sim(
    client: TestClient, db: Session
) -> None:
    _, m_headers, customer, c_headers, store = _setup_merchant_and_customer(
        client, db, district="Quận 3"
    )
    kit = Product(
        store_id=store.id,
        name="GHN DIY Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=200_000,
        stock_quantity=5,
        weight_grams=1500,
    )
    db.add(kit)
    db.commit()
    db.refresh(kit)

    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=kit.id, quantity=2, store_id=store.id)
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.MOCK,
            shipping_address={
                "recipient_name": "DIY Buyer",
                "phone": "0905556666",
                "address_line": "10 Pasteur",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        ),
    )
    # Settle MOCK payment before merchant can pack & dispatch
    r_paid = client.post(
        f"{settings.API_V1_STR}/payments/mock/complete",
        headers=c_headers,
        json={"order_id": str(order.id), "success": True},
    )
    assert r_paid.status_code == 200
    db.expire_all()
    kit_after_checkout = db.get(Product, kit.id)
    assert kit_after_checkout is not None and kit_after_checkout.stock_quantity == 3

    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    # 30.000 (Quận 3 -> Quận 1) + 4 blocks * 3.000 (3000g -> +2000g -> 4*500g) = 42.000
    assert so.shipping_fee == 42_000

    # PENDING -> PACKING -> Dispatch GHN
    assert (
        client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
            headers=m_headers,
            json={"status": "PACKING"},
        ).status_code
        == 200
    )
    r_disp = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=m_headers,
    )
    assert r_disp.status_code == 200
    ship = r_disp.json()["shipment"]
    assert ship["carrier"] == "GHN"
    assert ship["tracking_code"].startswith("GHN-")

    # Customer cannot trigger mock simulate-event (403)
    r_sim_forbidden = client.post(
        f"{settings.API_V1_STR}/shipping/mock/simulate-event",
        headers=c_headers,
        json={"sub_order_id": str(so.id), "event_status": "PICKED_UP"},
    )
    assert r_sim_forbidden.status_code == 403

    # Merchant simulates PICKED_UP then CANCELLED via mock simulator
    r_sim_pick = client.post(
        f"{settings.API_V1_STR}/shipping/mock/simulate-event",
        headers=m_headers,
        json={"sub_order_id": str(so.id), "event_status": "PICKED_UP"},
    )
    assert r_sim_pick.status_code == 200
    assert r_sim_pick.json()["shipment"]["carrier_status"] == "PICKED_UP"

    r_sim_cancel = client.post(
        f"{settings.API_V1_STR}/shipping/mock/simulate-event",
        headers=m_headers,
        json={
            "sub_order_id": str(so.id),
            "event_status": "CANCELLED",
            "cancel_reason": "Khách không nghe máy 3 lần",
        },
    )
    assert r_sim_cancel.status_code == 200
    assert r_sim_cancel.json()["status"] == "CANCELLED"
    assert r_sim_cancel.json()["cancel_reason"] == "Khách không nghe máy 3 lần"

    # Verify stock restored back from 3 -> 5
    db.expire_all()
    kit_restored = db.get(Product, kit.id)
    assert kit_restored is not None and kit_restored.stock_quantity == 5


def test_live_adapter_http_calls_when_tokens_configured(
    client: TestClient, db: Session
) -> None:
    _, _, _, _, store = _setup_merchant_and_customer(client, db, district="Quận 1")

    mock_resp = MagicMock()
    mock_resp.raise_for_status.return_value = None
    mock_resp.json.return_value = {"total_fee": 22_000, "duration": 1500}

    with (
        patch.object(settings, "AHAMOVE_TOKEN", "live-test-token"),
        patch("app.services.shipping.adapters.httpx.Client") as mock_client_cls,
    ):
        mock_client_cls.return_value.__enter__.return_value.post.return_value = mock_resp
        r = client.post(
            f"{settings.API_V1_STR}/shipping/quote",
            json={
                "store_id": str(store.id),
                "to_district": "Quận 3",
                "fulfillment_type": "INSTANT",
                "weight_grams": 500,
            },
        )
        assert r.status_code == 200
        data = r.json()
        assert data["carrier"] == ShippingCarrier.AHAMOVE.value
        assert data["shipping_fee"] == 22_000
        assert data["is_mock"] is False
        assert data["eta_minutes"] == 25

    mock_ghn_resp = MagicMock()
    mock_ghn_resp.raise_for_status.return_value = None
    mock_ghn_resp.json.return_value = {"code": 200, "data": {"total": 28_500}}

    with (
        patch.object(settings, "GHN_TOKEN", "ghn-live-token"),
        patch.object(settings, "GHN_SHOP_ID", 191234),
        patch("app.services.shipping.adapters.httpx.Client") as mock_client_cls,
    ):
        mock_client_cls.return_value.__enter__.return_value.post.return_value = mock_ghn_resp
        r2 = client.post(
            f"{settings.API_V1_STR}/shipping/quote",
            json={
                "store_id": str(store.id),
                "to_district": "Quận 3",
                "fulfillment_type": "STANDARD",
                "weight_grams": 800,
            },
        )
        assert r2.status_code == 200
        data2 = r2.json()
        assert data2["carrier"] == ShippingCarrier.GHN.value
        assert data2["shipping_fee"] == 28_500
        assert data2["is_mock"] is False

    # Ensure Shipment model import is exercised cleanly
    assert Shipment.__tablename__ == "shipments"
    assert OrderStatus.DELIVERING.value == "DELIVERING"


def test_webhook_prevents_terminal_regression_and_redacts_pii_and_parses_ghn_reason(
    client: TestClient, db: Session
) -> None:
    _, m_headers, customer, _, store = _setup_merchant_and_customer(
        client, db, district="Quận 1"
    )
    pizza = Product(
        store_id=store.id,
        name="Regression Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
        weight_grams=600,
    )
    kit = Product(
        store_id=store.id,
        name="Regression DIY Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=150_000,
        stock_quantity=5,
        weight_grams=1000,
    )
    db.add_all([pizza, kit])
    db.commit()
    db.refresh(pizza)
    db.refresh(kit)

    addr = {
        "recipient_name": "Nguyễn Văn A",
        "phone": "0909888777",
        "address_line": "123 Lê Lợi",
        "district": "Quận 1",
        "city": "TP.HCM",
    }

    # 1. INSTANT AhaMove: DELIVERED must never regress to PICKED_UP or CANCELLED
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )
    order1 = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=addr,
        ),
    )
    so1 = db.exec(select(SubOrder).where(SubOrder.order_id == order1.id)).one()
    client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so1.id}/status",
        headers=m_headers,
        json={"status": "PREPARING"},
    )
    disp1 = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so1.id}/dispatch",
        headers=m_headers,
    ).json()
    code1 = disp1["shipment"]["tracking_code"]

    # Advance to PICKED_UP, then send stale ASSIGNING -> must stay PICKED_UP
    r_p = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"order_id": code1, "status": "PICKED_UP"},
    )
    assert r_p.status_code == 200
    assert r_p.json()["carrier_status"] == "PICKED_UP"

    r_stale = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"order_id": code1, "status": "ASSIGNING", "event_id": "late-assign-1"},
    )
    assert r_stale.status_code == 200
    assert r_stale.json()["carrier_status"] == "PICKED_UP"

    # Complete order via DELIVERED
    r_done = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"order_id": code1, "status": "COMPLETED"},
    )
    assert r_done.status_code == 200
    assert r_done.json()["sub_order_status"] == "COMPLETED"

    # Late CANCELLED after DELIVERED must NOT corrupt shipment or sub_order
    r_late_cancel = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ahamove",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={
            "order_id": code1,
            "status": "CANCELLED",
            "event_id": "late-cancel-after-delivered",
        },
    )
    assert r_late_cancel.status_code == 200
    assert r_late_cancel.json()["carrier_status"] == "DELIVERED"
    assert r_late_cancel.json()["sub_order_status"] == "COMPLETED"

    db.expire_all()
    ship1 = db.exec(select(Shipment).where(Shipment.tracking_code == code1)).one()
    so1_after = db.get(SubOrder, so1.id)
    assert ship1.carrier_status == CarrierStatus.DELIVERED
    assert so1_after is not None and so1_after.status == OrderStatus.COMPLETED

    # 2. STANDARD GHN PascalCase cancel webhook: parses Reason, redacts PII, blocks late DELIVERED
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=kit.id, quantity=1, store_id=store.id)
    )
    order2 = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=addr,
        ),
    )
    so2 = db.exec(select(SubOrder).where(SubOrder.order_id == order2.id)).one()
    client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so2.id}/status",
        headers=m_headers,
        json={"status": "PACKING"},
    )
    disp2 = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so2.id}/dispatch",
        headers=m_headers,
    ).json()
    code2 = disp2["shipment"]["tracking_code"]

    r_ghn_cancel = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ghn",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={
            "OrderCode": code2,
            "Status": "cancel",
            "Reason": "Khách từ chối nhận hàng",
            "to_phone": "0909888777",
            "to_address": "123 Lê Lợi, Quận 1",
            "to_name": "Nguyễn Văn A",
        },
    )
    assert r_ghn_cancel.status_code == 200
    assert r_ghn_cancel.json()["sub_order_status"] == "CANCELLED"

    # Late DELIVERED after CANCELLED must be ignored
    r_late_deliv = client.post(
        f"{settings.API_V1_STR}/shipping/webhooks/ghn",
        headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
        json={"OrderCode": code2, "Status": "delivered", "event_id": "late-deliv-ghn"},
    )
    assert r_late_deliv.status_code == 200
    assert r_late_deliv.json()["carrier_status"] == "CANCELLED"
    assert r_late_deliv.json()["sub_order_status"] == "CANCELLED"

    db.expire_all()
    so2_after = db.get(SubOrder, so2.id)
    assert so2_after is not None
    assert so2_after.status == OrderStatus.CANCELLED
    assert so2_after.cancel_reason == "Khách từ chối nhận hàng"

    log2 = db.exec(
        select(ShipmentWebhookLog).where(
            ShipmentWebhookLog.tracking_code == code2,
            ShipmentWebhookLog.event_status == CarrierStatus.CANCELLED.value,
        )
    ).one()
    assert "0909888777" not in str(log2.payload)
    assert "123 Lê Lợi" not in str(log2.payload)
    assert "Nguyễn Văn A" not in str(log2.payload)


def test_concurrent_duplicate_ghn_pascalcase_webhooks_idempotency(
    client: TestClient, db: Session
) -> None:
    _, m_headers, customer, _, store = _setup_merchant_and_customer(
        client, db, district="Quận 1"
    )
    kit = Product(
        store_id=store.id,
        name="Concurrent Webhook Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=160_000,
        stock_quantity=5,
        weight_grams=800,
    )
    db.add(kit)
    db.commit()
    db.refresh(kit)

    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=kit.id, quantity=1, store_id=store.id)
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address={
                "recipient_name": "Race Tester",
                "phone": "0907778888",
                "address_line": "50 Hàm Nghi",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()
    client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/status",
        headers=m_headers,
        json={"status": "PACKING"},
    )
    disp = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so.id}/dispatch",
        headers=m_headers,
    ).json()
    tracking_code = disp["shipment"]["tracking_code"]

    barrier = Barrier(2)

    def _fire_webhook() -> tuple[bool, str]:
        barrier.wait(timeout=5)
        with Session(engine) as worker_session:
            ack = process_carrier_webhook(
                session=worker_session,
                carrier=ShippingCarrier.GHN,
                payload={"OrderCode": tracking_code, "Status": "delivered"},
                secret_header=settings.SHIPPING_WEBHOOK_SECRET,
            )
            return ack.idempotent, ack.sub_order_status

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_fire_webhook)
        f2 = pool.submit(_fire_webhook)
        results = [f1.result(timeout=15), f2.result(timeout=15)]

    idempotent_flags = sorted(r[0] for r in results)
    sub_statuses = [r[1] for r in results]
    assert idempotent_flags == [False, True]
    assert sub_statuses == ["COMPLETED", "COMPLETED"]

    db.expire_all()
    logs = db.exec(
        select(ShipmentWebhookLog).where(
            ShipmentWebhookLog.tracking_code == tracking_code,
            ShipmentWebhookLog.event_status == CarrierStatus.DELIVERED.value,
        )
    ).all()
    assert len(logs) == 1


def test_multistore_cod_order_settled_when_sibling_cancelled_and_other_completed(
    client: TestClient, db: Session
) -> None:
    _, m1_headers, customer, c_headers, store1 = _setup_merchant_and_customer(
        client, db, district="Quận 1"
    )
    m2_email, m2_pass = random_email(), "Password123!"
    m2 = crud.create_user(
        session=db,
        user_create=UserCreate(email=m2_email, password=m2_pass, role=UserRole.STORE_MANAGER),
    )
    m2_headers = user_authentication_headers(client=client, email=m2_email, password=m2_pass)
    store2 = Store(
        owner_id=m2.id,
        name=f"3PL Store 2 {random_lower_string()[:5]}",
        address="22 Võ Văn Tần",
        district="Quận 3",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store2)
    db.commit()
    db.refresh(store2)

    p1 = Product(
        store_id=store1.id,
        name="COD Sauce 1",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=90_000,
        stock_quantity=10,
    )
    p2 = Product(
        store_id=store2.id,
        name="COD Kit 2",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=120_000,
        stock_quantity=10,
    )
    db.add_all([p1, p2])
    db.commit()
    db.refresh(p1)
    db.refresh(p2)

    addr = {
        "recipient_name": "COD Multi",
        "phone": "0901234567",
        "address_line": "10 Nguyễn Huệ",
        "district": "Quận 1",
        "city": "TP.HCM",
    }

    # Case A: Cancel SubOrder 1 first, then deliver SubOrder 2 via GHN webhook -> PAID
    order_a = Order(
        customer_id=customer.id,
        fulfillment_type=FulfillmentType.STANDARD,
        payment_method=PaymentMethod.COD,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=f"CODA{random_lower_string()[:10].upper()}",
        shipping_address_snapshot=addr,
        subtotal=210_000,
        shipping_fee=55_000,
        grand_total=265_000,
    )
    db.add(order_a)
    db.flush()
    so_a1 = SubOrder(
        order_id=order_a.id,
        store_id=store1.id,
        status=OrderStatus.PENDING,
        subtotal=90_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=0.15,
        customer_paid=115_000,
        platform_fee=13_500,
        merchant_payout=76_500,
    )
    so_a2 = SubOrder(
        order_id=order_a.id,
        store_id=store2.id,
        status=OrderStatus.PENDING,
        subtotal=120_000,
        original_shipping_fee=30_000,
        shipping_fee=30_000,
        commission_rate_snapshot=0.15,
        customer_paid=150_000,
        platform_fee=18_000,
        merchant_payout=102_000,
    )
    db.add_all([so_a1, so_a2])
    db.commit()
    db.refresh(order_a)
    db.refresh(so_a1)
    db.refresh(so_a2)

    assert (
        client.post(
            f"{settings.API_V1_STR}/orders/sub-orders/{so_a1.id}/cancel",
            headers=c_headers,
            json={"cancel_reason": "Chỉ lấy shop 2"},
        ).status_code
        == 200
    )
    client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so_a2.id}/status",
        headers=m2_headers,
        json={"status": "PACKING"},
    )
    disp_a2 = client.post(
        f"{settings.API_V1_STR}/merchant/sub-orders/{so_a2.id}/dispatch",
        headers=m2_headers,
    ).json()
    assert (
        client.post(
            f"{settings.API_V1_STR}/shipping/webhooks/ghn",
            headers={"X-Webhook-Secret": settings.SHIPPING_WEBHOOK_SECRET},
            json={"OrderCode": disp_a2["shipment"]["tracking_code"], "Status": "delivered"},
        ).status_code
        == 200
    )
    db.expire_all()
    oa_refreshed = db.get(Order, order_a.id)
    assert oa_refreshed is not None and oa_refreshed.payment_status == PaymentStatus.PAID

    # Case B: Complete SubOrder 1 manually first (still UNPAID), then cancel SubOrder 2 -> PAID
    order_b = Order(
        customer_id=customer.id,
        fulfillment_type=FulfillmentType.STANDARD,
        payment_method=PaymentMethod.COD,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=f"CODB{random_lower_string()[:10].upper()}",
        shipping_address_snapshot=addr,
        subtotal=210_000,
        shipping_fee=55_000,
        grand_total=265_000,
    )
    db.add(order_b)
    db.flush()
    so_b1 = SubOrder(
        order_id=order_b.id,
        store_id=store1.id,
        status=OrderStatus.PENDING,
        subtotal=90_000,
        original_shipping_fee=25_000,
        shipping_fee=25_000,
        commission_rate_snapshot=0.15,
        customer_paid=115_000,
        platform_fee=13_500,
        merchant_payout=76_500,
    )
    so_b2 = SubOrder(
        order_id=order_b.id,
        store_id=store2.id,
        status=OrderStatus.PENDING,
        subtotal=120_000,
        original_shipping_fee=30_000,
        shipping_fee=30_000,
        commission_rate_snapshot=0.15,
        customer_paid=150_000,
        platform_fee=18_000,
        merchant_payout=102_000,
    )
    db.add_all([so_b1, so_b2])
    db.commit()
    db.refresh(order_b)
    db.refresh(so_b1)
    db.refresh(so_b2)

    for st in ("PACKING", "DELIVERING", "COMPLETED"):
        assert (
            client.patch(
                f"{settings.API_V1_STR}/merchant/sub-orders/{so_b1.id}/status",
                headers=m1_headers,
                json={"status": st},
            ).status_code
            == 200
        )
    db.expire_all()
    ob_mid = db.get(Order, order_b.id)
    assert ob_mid is not None and ob_mid.payment_status == PaymentStatus.UNPAID

    assert (
        client.post(
            f"{settings.API_V1_STR}/orders/sub-orders/{so_b2.id}/cancel",
            headers=c_headers,
            json={"cancel_reason": "Hết nhu cầu"},
        ).status_code
        == 200
    )
    db.expire_all()
    ob_final = db.get(Order, order_b.id)
    assert ob_final is not None and ob_final.payment_status == PaymentStatus.PAID

    # Case C: Cancel ALL sub-orders -> must stay UNPAID
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=p1.id, quantity=1, store_id=store1.id)
    )
    order_c = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=addr,
        ),
    )
    so_c = db.exec(select(SubOrder).where(SubOrder.order_id == order_c.id)).one()
    client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{so_c.id}/cancel",
        headers=c_headers,
    )
    db.expire_all()
    oc_final = db.get(Order, order_c.id)
    assert oc_final is not None and oc_final.payment_status == PaymentStatus.UNPAID


def test_ghn_district_id_map_has_distinct_ids_for_hcmc_districts() -> None:
    assert resolve_ghn_district_id("Quận 12") != resolve_ghn_district_id("Tân Bình")
    assert resolve_ghn_district_id("Phú Nhuận") != resolve_ghn_district_id("Gò Vấp")
