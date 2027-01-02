from datetime import UTC, datetime, time, timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import CheckoutRequest, OrderStatus, PaymentMethod
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _seed_standard_order(client: TestClient, db: Session):
    m_email, m_pass = random_email(), random_lower_string()
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )
    c_email, c_pass = random_email(), random_lower_string()
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    store = Store(
        owner_id=merchant.id,
        name="DIY Pizza Co",
        address="10 Tran Hung Dao",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        commission_rate=0.15,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    product = Product(
        store_id=store.id,
        name="Frozen Dough Pack",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=5,
    )
    now = datetime.now(UTC)
    voucher = Voucher(
        code=f"ST{random_lower_string()[:6].upper()}",
        scope=VoucherScope.STORE,
        store_id=store.id,
        discount_type=DiscountType.FIXED,
        discount_value=20_000,
        min_order_amount=50_000,
        usage_limit=10,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([product, voucher])
    db.commit()
    db.refresh(product)
    db.refresh(voucher)

    add_item_to_cart(
        db,
        customer.id,
        CartItemAdd(product_id=product.id, quantity=2, store_id=store.id),
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address={
                "recipient_name": "Test Buyer",
                "phone": "0909123456",
                "address_line": "100 Nguyen Trai",
                "district": "Quan 1",
                "city": "TP.HCM",
            },
            store_voucher_codes={str(store.id): voucher.code},
        ),
    )
    m_headers = user_authentication_headers(client=client, email=m_email, password=m_pass)
    c_headers = user_authentication_headers(client=client, email=c_email, password=c_pass)
    return order, product, voucher, m_headers, c_headers


def test_state_machine_rejects_skip_and_late_cancel(
    client: TestClient, db: Session
) -> None:
    order, _, _, m_headers, _ = _seed_standard_order(client, db)
    r_detail = client.get(
        f"{settings.API_V1_STR}/merchant/sub-orders", headers=m_headers
    )
    assert r_detail.status_code == 200
    sub_order_id = r_detail.json()["data"][0]["id"]

    # Illegal jump PENDING -> COMPLETED => 422
    r_jump = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.COMPLETED.value},
    )
    assert r_jump.status_code == 422

    # Illegal INSTANT status PREPARING on STANDARD sub-order => 422
    r_wrong_flow = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.PREPARING.value},
    )
    assert r_wrong_flow.status_code == 422

    # Valid sequence: PENDING -> PACKING -> DELIVERING
    r_pack = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.PACKING.value},
    )
    assert r_pack.status_code == 200
    assert r_pack.json()["status"] == OrderStatus.PACKING.value

    r_deliv = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.DELIVERING.value},
    )
    assert r_deliv.status_code == 200

    # Illegal cancel while DELIVERING => 422
    r_late_cancel = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.CANCELLED.value},
    )
    assert r_late_cancel.status_code == 422

    # Valid final step DELIVERING -> COMPLETED
    r_done = client.patch(
        f"{settings.API_V1_STR}/merchant/sub-orders/{sub_order_id}/status",
        headers=m_headers,
        json={"status": OrderStatus.COMPLETED.value},
    )
    assert r_done.status_code == 200
    assert r_done.json()["status"] == OrderStatus.COMPLETED.value


def test_cancel_standard_order_restores_stock_and_voucher(
    client: TestClient, db: Session
) -> None:
    order, product, voucher, _, c_headers = _seed_standard_order(client, db)
    db.refresh(product)
    db.refresh(voucher)
    assert product.stock_quantity == 3
    assert voucher.used_count == 1

    r_orders = client.get(f"{settings.API_V1_STR}/orders", headers=c_headers)
    assert r_orders.status_code == 200
    sub_order_id = r_orders.json()["data"][0]["sub_orders"][0]["id"]

    r_cancel = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{sub_order_id}/cancel",
        headers=c_headers,
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["status"] == OrderStatus.CANCELLED.value

    db.expire_all()
    restored_product = db.get(Product, product.id)
    restored_voucher = db.get(Voucher, voucher.id)
    assert restored_product is not None and restored_product.stock_quantity == 5
    assert restored_voucher is not None and restored_voucher.used_count == 0
