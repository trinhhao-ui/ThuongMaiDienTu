from datetime import time

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.order import CheckoutRequest, PaymentMethod, SubOrder
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string

ADDR = {
    "recipient_name": "Reorder Tester",
    "phone": "0909111222",
    "address_line": "100 Lê Lợi",
    "district": "Quận 1",
    "city": "TP.HCM",
}


def test_cancel_reason_saved_and_reported_on_admin_dashboard(
    client: TestClient, db: Session
) -> None:
    a_email, a_pass = random_email(), "Password123!"
    crud.create_user(
        session=db,
        user_create=UserCreate(
            email=a_email, password=a_pass, role=UserRole.ADMIN, is_superuser=True
        ),
    )
    a_headers = user_authentication_headers(client=client, email=a_email, password=a_pass)

    m_email, m_pass = random_email(), "Password123!"
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )

    c_email, c_pass = random_email(), "Password123!"
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c_email, password=c_pass, role=UserRole.CUSTOMER),
    )
    c_headers = user_authentication_headers(client=client, email=c_email, password=c_pass)

    store = Store(
        owner_id=merchant.id,
        name=f"Cancel Test Store {random_lower_string()[:5]}",
        address="15 Đồng Khởi",
        district="Quận 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    pizza = Product(
        store_id=store.id,
        name="Cancel Reason Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=170_000,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    unique_reason = f"Đổi địa chỉ giao hàng {random_lower_string()[:6]}"

    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, store_id=store.id, quantity=1)
    )
    order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    so = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).one()

    r_cancel = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{so.id}/cancel",
        headers=c_headers,
        json={"cancel_reason": unique_reason},
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["status"] == "CANCELLED"
    assert r_cancel.json()["cancel_reason"] == unique_reason

    # Admin dashboard must include this cancel reason in cancel_reasons breakdown
    r_dash = client.get(f"{settings.API_V1_STR}/admin/dashboard", headers=a_headers)
    assert r_dash.status_code == 200
    reasons = r_dash.json()["cancel_reasons"]
    matching = [row for row in reasons if row["reason"] == unique_reason]
    assert len(matching) == 1
    assert matching[0]["count"] == 1


def test_reorder_one_click_with_partial_unavailable_items_and_instant_modifiers(
    client: TestClient, db: Session
) -> None:
    m_email, m_pass = random_email(), "Password123!"
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(email=m_email, password=m_pass, role=UserRole.STORE_MANAGER),
    )
    c1_email, c1_pass = random_email(), "Password123!"
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(email=c1_email, password=c1_pass, role=UserRole.CUSTOMER),
    )
    c1_headers = user_authentication_headers(client=client, email=c1_email, password=c1_pass)

    c2_email, c2_pass = random_email(), "Password123!"
    crud.create_user(
        session=db,
        user_create=UserCreate(email=c2_email, password=c2_pass, role=UserRole.CUSTOMER),
    )
    c2_headers = user_authentication_headers(client=client, email=c2_email, password=c2_pass)

    store = Store(
        owner_id=merchant.id,
        name=f"Reorder Store {random_lower_string()[:5]}",
        address="20 Nguyễn Huệ",
        district="Quận 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    # 1. STANDARD order with 2 items -> later deactivate 1 item -> reorder skips 1, adds 1
    std_active = Product(
        store_id=store.id,
        name="Xốt Cà Chua Reorder",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=80_000,
        stock_quantity=10,
    )
    std_retired = Product(
        store_id=store.id,
        name="Bột Mì Tạm Ngừng",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=75_000,
        stock_quantity=10,
    )
    db.add_all([std_active, std_retired])
    db.commit()
    db.refresh(std_active)
    db.refresh(std_retired)

    add_item_to_cart(
        db,
        customer.id,
        CartItemAdd(product_id=std_active.id, store_id=store.id, quantity=2),
    )
    add_item_to_cart(
        db,
        customer.id,
        CartItemAdd(product_id=std_retired.id, store_id=store.id, quantity=1),
    )
    std_order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    std_so = db.exec(select(SubOrder).where(SubOrder.order_id == std_order.id)).one()

    # Deactivate one item before re-ordering
    std_retired.is_active = False
    db.add(std_retired)
    db.commit()

    # Another customer cannot reorder this sub-order -> 404
    r_other = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{std_so.id}/reorder",
        headers=c2_headers,
    )
    assert r_other.status_code == 404

    # Owner re-orders -> 1 added, 1 skipped
    r_reorder = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{std_so.id}/reorder",
        headers=c1_headers,
    )
    assert r_reorder.status_code == 200
    data = r_reorder.json()
    assert data["cart_type"] == "STANDARD"
    assert data["added_count"] == 1
    assert len(data["skipped_items"]) == 1
    assert "Bột Mì Tạm Ngừng" in data["skipped_items"][0]
    assert data["cart"]["item_count"] == 2

    # 2. INSTANT order with required modifier -> reorder preserves modifiers in INSTANT cart
    pizza = Product(
        store_id=store.id,
        name="Pizza Reorder Mod",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=160_000,
        is_half_eligible=True,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    grp = ModifierGroup(
        product_id=pizza.id, name="Size", is_required=True, min_select=1, max_select=1
    )
    db.add(grp)
    db.commit()
    db.refresh(grp)

    mod_l = Modifier(group_id=grp.id, name="Size L", price_delta=40_000)
    db.add(mod_l)
    db.commit()
    db.refresh(mod_l)

    add_item_to_cart(
        db,
        customer.id,
        CartItemAdd(
            product_id=pizza.id,
            store_id=store.id,
            quantity=1,
            selected_modifier_ids=[mod_l.id],
        ),
    )
    inst_order = execute_checkout(
        db,
        customer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=ADDR,
        ),
    )
    inst_so = db.exec(select(SubOrder).where(SubOrder.order_id == inst_order.id)).one()

    r_inst_reorder = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{inst_so.id}/reorder",
        headers=c1_headers,
    )
    assert r_inst_reorder.status_code == 200
    inst_data = r_inst_reorder.json()
    assert inst_data["cart_type"] == "INSTANT"
    assert inst_data["added_count"] == 1
    assert inst_data["skipped_items"] == []
    assert inst_data["cart"]["subtotal"] == 200_000
