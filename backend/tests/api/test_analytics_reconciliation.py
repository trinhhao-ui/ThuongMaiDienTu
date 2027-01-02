from datetime import time

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import CheckoutRequest, OrderStatus, PaymentMethod, SubOrder
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def test_admin_and_merchant_reconciliation_exact_zero_diff_and_reviews(
    client: TestClient, db: Session
) -> None:
    a_email, a_pass = random_email(), random_lower_string()
    crud.create_user(
        session=db,
        user_create=UserCreate(
            email=a_email, password=a_pass, role=UserRole.ADMIN, is_superuser=True
        ),
    )
    a_headers = user_authentication_headers(client=client, email=a_email, password=a_pass)

    m_email, m_pass = random_email(), random_lower_string()
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )
    m_headers = user_authentication_headers(client=client, email=m_email, password=m_pass)

    c_email, c_pass = random_email(), random_lower_string()
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    c_headers = user_authentication_headers(client=client, email=c_email, password=c_pass)

    store = Store(
        owner_id=merchant.id,
        name="Reconcile Pizza",
        address="20 Nguyen Dinh Chieu",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        commission_rate=0.15,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    pizza = Product(
        store_id=store.id,
        name="Burrata Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=200_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    addr = {
        "recipient_name": "Ana",
        "phone": "0907778888",
        "address_line": "50 Le Van Sy",
        "district": "Quan 3",
        "city": "TP.HCM",
    }

    # Order 1 -> will be COMPLETED
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, store_id=store.id, quantity=1)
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

    # Order 2 -> will be CANCELLED (must NOT count in revenue, MUST count in cancellation_rate)
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, store_id=store.id, quantity=2)
    )
    order2 = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=addr,
        ),
    )

    from sqlmodel import select

    so1 = db.exec(select(SubOrder).where(SubOrder.order_id == order1.id)).one()
    so2 = db.exec(select(SubOrder).where(SubOrder.order_id == order2.id)).one()

    # Reviewing before COMPLETED must fail (400)
    r_early_rev = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=c_headers,
        json={"sub_order_id": str(so1.id), "rating": 5, "comment": "Too early"},
    )
    assert r_early_rev.status_code == 400

    # Complete order 1 & cancel order 2
    for target in (OrderStatus.PREPARING, OrderStatus.DELIVERING, OrderStatus.COMPLETED):
        r_step = client.patch(
            f"{settings.API_V1_STR}/merchant/sub-orders/{so1.id}/status",
            headers=m_headers,
            json={"status": target.value},
        )
        assert r_step.status_code == 200

    r_cancel = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{so2.id}/cancel",
        headers=c_headers,
    )
    assert r_cancel.status_code == 200

    # Now review succeeds
    r_rev = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=c_headers,
        json={"sub_order_id": str(so1.id), "rating": 5, "comment": "Amazing crust!"},
    )
    assert r_rev.status_code == 201

    # Duplicate review on same sub_order rejected (409)
    r_dup_rev = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=c_headers,
        json={"sub_order_id": str(so1.id), "rating": 4, "comment": "Again"},
    )
    assert r_dup_rev.status_code == 409

    # Merchant dashboard check
    r_m_dash = client.get(
        f"{settings.API_V1_STR}/merchant/dashboard", headers=m_headers
    )
    assert r_m_dash.status_code == 200
    m_dash = r_m_dash.json()
    assert m_dash["net_gmv"] == 200_000
    assert m_dash["total_platform_fee"] == 30_000
    assert m_dash["total_merchant_payout"] == 170_000
    assert (
        m_dash["total_platform_fee"] + m_dash["total_merchant_payout"]
        == m_dash["net_gmv"]
    )
    assert m_dash["completed_orders"] == 1
    assert m_dash["cancelled_orders"] == 1
    assert m_dash["cancellation_rate"] == 0.5

    # Admin dashboard check (exact zero reconciliation diff across all completed orders)
    r_a_dash = client.get(
        f"{settings.API_V1_STR}/admin/dashboard", headers=a_headers
    )
    assert r_a_dash.status_code == 200
    a_dash = r_a_dash.json()
    assert (
        a_dash["total_platform_fee"]
        + a_dash["total_merchant_payout"]
        + a_dash.get("total_store_shipping_subsidy", 0)
        == a_dash["gmv"]
    )
    assert a_dash["reconciliation_diff"] == 0
    assert a_dash["cancelled_sub_orders"] >= 1
    assert a_dash["cancellation_rate"] > 0
