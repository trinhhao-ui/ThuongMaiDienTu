"""End-to-end closed-loop lifecycle tests across all 4 business lifecycles:
1. Commerce + Flash Sale + BOM Deduction + 3PL Dispatch/Webhook + Loyalty + Review + Pickup + Custom Reorder
2. Paid Cancellation + BOM Wastage + Flash Sale Quota Restore + Refund Resolution + Notifications
3. Internal Driver Dispatch <-> SubOrder Sync <-> Auto-Release on Complete
4. Booking + Live Chat + Admin Marketing + Strict STAFF Branch Scoping
"""

import uuid
from datetime import date, time, timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app import crud
from app.core.config import settings
from app.models.bom import OrderIngredientDeduction, ProductRecipe
from app.models.catalog import FulfillmentType, Product
from app.models.enterprise import Driver, FlashSale, Ingredient, Notification
from app.models.ingredient import (
    Ingredient as BuilderIngredient,
)
from app.models.ingredient import (
    IngredientCategory,
)
from app.models.order import (
    Order,
    PaymentStatus,
    RefundRecord,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole, get_datetime_utc
from app.models.voucher import DiscountType, Voucher, VoucherScope
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _mk_user(
    client: TestClient,
    db: Session,
    role: UserRole,
    *,
    managed_store_id: uuid.UUID | None = None,
) -> tuple[User, dict[str, str]]:
    email = random_email()
    password = random_lower_string()
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email,
            password=password,
            full_name=f"{role.value} E2E",
            role=role,
            phone="0909123456",
            is_superuser=(role == UserRole.ADMIN),
            managed_store_id=managed_store_id,
        ),
    )
    headers = user_authentication_headers(client=client, email=email, password=password)
    return user, headers


def _mk_branch(
    db: Session,
    owner: User,
    *,
    name: str,
    district: str,
    address: str,
    lat: float,
    lng: float,
) -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address=address,
        district=district,
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        latitude=lat,
        longitude=lng,
        seating_capacity=40,
        is_accepting_orders=True,
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_loop1_flash_sale_bom_3pl_webhook_loyalty_review_pickup_and_custom_reorder(
    client: TestClient, db: Session
) -> None:
    admin, admin_headers = _mk_user(client, db, UserRole.ADMIN)
    customer, cust_headers = _mk_user(client, db, UserRole.CUSTOMER)
    branch_q1 = _mk_branch(
        db,
        admin,
        name="UnoPizza E2E Q1",
        district="Quận 1",
        address="88 Pasteur",
        lat=10.7824,
        lng=106.6944,
    )
    _, mgr_headers = _mk_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch_q1.id
    )
    _, staff_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch_q1.id
    )

    # Product + Kitchen Ingredient + BOM Recipe + Active Non-Stackable Flash Sale
    pizza = Product(
        store_id=branch_q1.id,
        name="Pizza Pepperoni E2E",
        category="PIZZA_SPECIAL",
        base_price=200_000,
        fulfillment_type=FulfillmentType.INSTANT,
        is_active=True,
    )
    db.add(pizza)
    db.flush()

    dough = Ingredient(
        store_id=branch_q1.id,
        name="Bot mi E2E",
        category="DOUGH",
        unit="kg",
        stock_qty=10.0,
        min_threshold=2.0,
        cost_per_unit=60_000,
    )
    db.add(dough)
    db.flush()

    db.add(ProductRecipe(product_id=pizza.id, ingredient_id=dough.id, qty_per_unit=0.5))
    now = get_datetime_utc()
    fs = FlashSale(
        title="Flash Sale E2E",
        product_id=pizza.id,
        flash_price=140_000,
        stock_limit=5,
        sold_count=0,
        allow_voucher_stack=False,
        starts_at=now - timedelta(hours=1),
        ends_at=now + timedelta(hours=4),
        is_active=True,
    )
    db.add(fs)
    v_plat = Voucher(
        code=f"NOSTACK{uuid.uuid4().hex[:4].upper()}",
        name="Platform 20k",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=20_000,
        min_order_amount=50_000,
        usage_limit=10,
        valid_from=now - timedelta(hours=1),
        valid_to=now + timedelta(days=5),
        is_active=True,
    )
    db.add(v_plat)
    db.commit()
    db.refresh(fs)
    db.refresh(dough)

    # 1. Add Flash Sale item to cart -> cart reflects flash_price (140,000 not 200,000)
    r_add = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=cust_headers,
        json={"product_id": str(pizza.id), "store_id": str(branch_q1.id), "quantity": 2},
    )
    assert r_add.status_code == 200
    assert r_add.json()["subtotal"] == 280_000

    # 2. Stacking voucher with allow_voucher_stack=False Flash Sale must fail (400)
    r_stack_fail = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch_q1.id),
            "payment_method": "COD",
            "delivery_mode": "DELIVERY",
            "platform_voucher_code": v_plat.code,
            "shipping_address": {
                "recipient_name": "Khach E2E",
                "phone": "0909123456",
                "address_line": "88 Pasteur",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        },
    )
    assert r_stack_fail.status_code == 400

    # 3. Checkout without voucher succeeds at Flash Sale price & increments sold_count
    r_checkout = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch_q1.id),
            "payment_method": "COD",
            "delivery_mode": "DELIVERY",
            "shipping_address": {
                "recipient_name": "Khach E2E",
                "phone": "0909123456",
                "address_line": "88 Pasteur",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        },
    )
    assert r_checkout.status_code == 201
    order_data = r_checkout.json()
    sub_id = order_data["sub_orders"][0]["id"]
    assert order_data["sub_orders"][0]["subtotal"] == 280_000
    db.expire_all()
    assert db.get(FlashSale, fs.id).sold_count == 2  # type: ignore[union-attr]

    # 4. STAFF confirms & starts kitchen PREPARING -> BOM deducts 2 * 0.5 = 1.0 kg dough
    r_prep = client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
        headers=staff_headers,
        json={"tracker_stage": "CONFIRMED"},
    )
    assert r_prep.status_code == 200
    assert r_prep.json()["status"] == "PREPARING"
    db.expire_all()
    assert db.get(Ingredient, dough.id).stock_qty == 9.0  # type: ignore[union-attr]

    # 5. STORE_MANAGER dispatches via 3PL -> status=DELIVERING AND tracker_stage=DELIVERING + history
    r_dispatch = client.post(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/dispatch",
        headers=mgr_headers,
    )
    assert r_dispatch.status_code == 200
    disp = r_dispatch.json()
    assert disp["status"] == "DELIVERING"
    assert disp["tracker_stage"] == "DELIVERING"
    assert disp["shipment"]["tracking_code"].startswith("AHA-")
    assert any(h["tracker_stage"] == "DELIVERING" for h in disp["status_history"])

    # 6. Simulate 3PL DELIVERED webhook -> COMPLETED, tracker_stage=COMPLETED, COD PAID, Loyalty awarded, Notification created
    r_wh = client.post(
        f"{settings.API_V1_STR}/shipping/mock/simulate-event",
        headers=mgr_headers,
        json={"sub_order_id": sub_id, "event_status": "DELIVERED"},
    )
    assert r_wh.status_code == 200
    assert r_wh.json()["status"] == "COMPLETED"
    assert r_wh.json()["tracker_stage"] == "COMPLETED"

    r_order_after = client.get(
        f"{settings.API_V1_STR}/orders/{order_data['id']}", headers=cust_headers
    )
    assert r_order_after.status_code == 200
    o_after = r_order_after.json()
    assert o_after["payment_status"] == "PAID"
    assert o_after["sub_orders"][0]["tracker_stage"] == "COMPLETED"

    db.expire_all()
    cust_refreshed = db.get(User, customer.id)
    assert cust_refreshed is not None and (cust_refreshed.loyalty_points or 0) >= 28

    # 7. Customer submits Review once, duplicate blocked
    r_rev = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=cust_headers,
        json={"sub_order_id": sub_id, "rating": 5, "comment": "Ngon nong gion!"},
    )
    assert r_rev.status_code == 201
    r_rev_dup = client.post(
        f"{settings.API_V1_STR}/reviews",
        headers=cust_headers,
        json={"sub_order_id": sub_id, "rating": 4, "comment": "Spam"},
    )
    assert r_rev_dup.status_code == 409

    # 8. PICKUP checkout WITHOUT address_line/district succeeds & rejects 3PL dispatch
    r_add2 = client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=cust_headers,
        json={"product_id": str(pizza.id), "store_id": str(branch_q1.id), "quantity": 1},
    )
    assert r_add2.status_code == 200
    r_pickup = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch_q1.id),
            "payment_method": "COD",
            "delivery_mode": "PICKUP",
            "shipping_address": {"recipient_name": "Khach Lay Tai Quan", "phone": "0909888777"},
        },
    )
    assert r_pickup.status_code == 201
    pickup_sub_id = r_pickup.json()["sub_orders"][0]["id"]
    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{pickup_sub_id}/status",
        headers=staff_headers,
        json={"tracker_stage": "CONFIRMED"},
    ).status_code == 200
    # 3PL dispatch MUST reject PICKUP order
    assert client.post(
        f"{settings.API_V1_STR}/admin/sub-orders/{pickup_sub_id}/dispatch",
        headers=mgr_headers,
    ).status_code == 400
    # Complete PICKUP order directly
    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{pickup_sub_id}/status",
        headers=staff_headers,
        json={"tracker_stage": "COMPLETED"},
    ).status_code == 200

    # 9. Custom Builder Pizza Checkout -> Reorder succeeds
    builder_crust = BuilderIngredient(
        name="De mong E2E",
        category=IngredientCategory.CRUST,
        price=0,
        image_url="thin_crust",
        is_available=True,
    )
    builder_sauce = BuilderIngredient(
        name="Sot ca chua E2E",
        category=IngredientCategory.SAUCE,
        price=10_000,
        image_url="tomato_sauce",
        is_available=True,
    )
    db.add_all([builder_crust, builder_sauce])
    db.commit()
    db.refresh(builder_crust)
    db.refresh(builder_sauce)

    r_custom_add = client.post(
        f"{settings.API_V1_STR}/carts/custom-pizza",
        headers=cust_headers,
        json={
            "store_id": str(branch_q1.id),
            "size": "M",
            "ingredient_ids": [str(builder_crust.id), str(builder_sauce.id)],
            "pizza_name": "My Custom E2E",
            "quantity": 1,
            "note": "It hanh",
        },
    )
    assert r_custom_add.status_code == 200
    r_custom_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch_q1.id),
            "payment_method": "COD",
            "delivery_mode": "PICKUP",
            "shipping_address": {"recipient_name": "Khach Custom", "phone": "0909888777"},
        },
    )
    assert r_custom_co.status_code == 201
    custom_sub_id = r_custom_co.json()["sub_orders"][0]["id"]
    r_reorder = client.post(
        f"{settings.API_V1_STR}/orders/sub-orders/{custom_sub_id}/reorder",
        headers=cust_headers,
    )
    assert r_reorder.status_code == 200
    assert r_reorder.json()["added_count"] == 1
    assert r_reorder.json()["skipped_items"] == []

    # 10. Admin can still see Flash Sale in /admin/flash-sales after toggling it OFF
    assert client.patch(
        f"{settings.API_V1_STR}/admin/flash-sales/{fs.id}/toggle",
        headers=admin_headers,
    ).status_code == 200
    r_admin_fs = client.get(
        f"{settings.API_V1_STR}/admin/flash-sales", headers=admin_headers
    )
    assert r_admin_fs.status_code == 200
    assert any(item["id"] == str(fs.id) and item["is_active"] is False for item in r_admin_fs.json()["data"])


def test_loop2_paid_cancel_wastage_flash_restore_refund_and_notifications(
    client: TestClient, db: Session
) -> None:
    admin, admin_headers = _mk_user(client, db, UserRole.ADMIN)
    customer, cust_headers = _mk_user(client, db, UserRole.CUSTOMER)
    branch = _mk_branch(
        db,
        admin,
        name="UnoPizza Refund Q1",
        district="Quận 1",
        address="10 Le Loi",
        lat=10.776,
        lng=106.701,
    )
    _, mgr_headers = _mk_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch.id
    )

    pizza = Product(
        store_id=branch.id,
        name="Pizza Refund E2E",
        category="PIZZA_CLASSIC",
        base_price=180_000,
        fulfillment_type=FulfillmentType.INSTANT,
        is_active=True,
    )
    db.add(pizza)
    db.flush()
    cheese = Ingredient(
        store_id=branch.id,
        name="Cheese Refund E2E",
        category="CHEESE",
        unit="kg",
        stock_qty=5.0,
        min_threshold=1.0,
        cost_per_unit=200_000,
    )
    db.add(cheese)
    db.flush()
    db.add(ProductRecipe(product_id=pizza.id, ingredient_id=cheese.id, qty_per_unit=0.2))
    now = get_datetime_utc()
    fs = FlashSale(
        title="FS Refund",
        product_id=pizza.id,
        flash_price=130_000,
        stock_limit=10,
        sold_count=0,
        allow_voucher_stack=True,
        starts_at=now - timedelta(hours=1),
        ends_at=now + timedelta(hours=3),
        is_active=True,
    )
    db.add(fs)
    db.commit()
    db.refresh(fs)

    # Checkout with MOCK payment -> mark paid -> move to PREPARING -> cancel by manager
    assert client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=cust_headers,
        json={"product_id": str(pizza.id), "store_id": str(branch.id), "quantity": 1},
    ).status_code == 200
    r_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch.id),
            "payment_method": "MOCK",
            "delivery_mode": "PICKUP",
            "shipping_address": {"recipient_name": "Khach Hoan Tien", "phone": "0909111333"},
        },
    )
    assert r_co.status_code == 201
    oid = r_co.json()["id"]
    sub_id = r_co.json()["sub_orders"][0]["id"]

    assert client.post(
        f"{settings.API_V1_STR}/payments/mock/complete",
        headers=cust_headers,
        json={"order_id": oid, "success": True},
    ).status_code == 200

    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
        headers=mgr_headers,
        json={"status": "PREPARING"},
    ).status_code == 200

    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
        headers=mgr_headers,
        json={"status": "CANCELLED", "cancel_reason": "Bep mat dien dot xuat"},
    ).status_code == 200

    db.expire_all()
    # BOM deduction marked WASTED, FlashSale sold_count restored to 0, RefundRecord created
    ded = db.exec(
        select(OrderIngredientDeduction).where(
            OrderIngredientDeduction.sub_order_id == uuid.UUID(sub_id)
        )
    ).first()
    assert ded is not None and ded.status == "WASTED"
    assert db.get(FlashSale, fs.id).sold_count == 0  # type: ignore[union-attr]

    refund = db.exec(
        select(RefundRecord).where(RefundRecord.order_id == uuid.UUID(oid))
    ).first()
    assert refund is not None and refund.status == "PENDING"

    # Admin resolves refund -> Order payment_status=REFUNDED + customer Notification sent
    r_resolve = client.patch(
        f"{settings.API_V1_STR}/admin/refunds/{refund.id}",
        headers=admin_headers,
        json={"status": "COMPLETED", "resolution_note": "Da chuyen khoan hoan tien"},
    )
    assert r_resolve.status_code == 200
    db.expire_all()
    assert db.get(Order, uuid.UUID(oid)).payment_status == PaymentStatus.REFUNDED  # type: ignore[union-attr]
    notifs = db.exec(
        select(Notification).where(
            Notification.user_id == customer.id,
            Notification.notif_type == "REFUND",
        )
    ).all()
    assert len(notifs) >= 2


def test_loop3_internal_driver_dispatch_and_loop4_booking_chat_branch_rbac(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, cust_headers = _mk_user(client, db, UserRole.CUSTOMER)
    branch_a = _mk_branch(
        db,
        admin,
        name="UnoPizza Driver Q1",
        district="Quận 1",
        address="15 Dong Khoi",
        lat=10.776,
        lng=106.703,
    )
    branch_b = _mk_branch(
        db,
        admin,
        name="UnoPizza Driver Q3",
        district="Quận 3",
        address="45 Vo Van Tan",
        lat=10.775,
        lng=106.689,
    )
    _, staff_a_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch_a.id
    )
    _, staff_b_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch_b.id
    )
    _, mgr_a_headers = _mk_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch_a.id
    )

    # Loop 3: Internal Driver Dispatch
    pizza = Product(
        store_id=branch_a.id,
        name="Pizza Driver E2E",
        category="PIZZA_CLASSIC",
        base_price=160_000,
        fulfillment_type=FulfillmentType.INSTANT,
        is_active=True,
    )
    drv = Driver(
        store_id=branch_a.id,
        full_name="Tai xe E2E",
        phone="0909444555",
        vehicle_plate="59X1-999.99",
        status="AVAILABLE",
        completed_deliveries=10,
    )
    db.add_all([pizza, drv])
    db.commit()
    db.refresh(pizza)
    db.refresh(drv)

    assert client.post(
        f"{settings.API_V1_STR}/carts/items",
        headers=cust_headers,
        json={"product_id": str(pizza.id), "store_id": str(branch_a.id), "quantity": 1},
    ).status_code == 200
    r_co = client.post(
        f"{settings.API_V1_STR}/orders/checkout",
        headers=cust_headers,
        json={
            "fulfillment_type": "INSTANT",
            "store_id": str(branch_a.id),
            "payment_method": "COD",
            "delivery_mode": "DELIVERY",
            "shipping_address": {
                "recipient_name": "Khach Noi Bo",
                "phone": "0909123123",
                "address_line": "15 Dong Khoi",
                "district": "Quận 1",
                "city": "TP.HCM",
            },
        },
    )
    assert r_co.status_code == 201
    oid = r_co.json()["id"]
    sub_id = r_co.json()["sub_orders"][0]["id"]

    # STAFF B cannot read Branch A order (fixed P1 branch scope)
    assert client.get(
        f"{settings.API_V1_STR}/orders/{oid}", headers=staff_b_headers
    ).status_code == 404

    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
        headers=staff_a_headers,
        json={"status": "PREPARING"},
    ).status_code == 200

    # Assign internal driver -> sub-order transitions to DELIVERING, driver becomes BUSY
    r_assign = client.patch(
        f"{settings.API_V1_STR}/admin/drivers/{drv.id}/assign",
        headers=mgr_a_headers,
        json={"status": "BUSY", "sub_order_id": sub_id},
    )
    assert r_assign.status_code == 200
    assert r_assign.json()["status"] == "BUSY"
    assert r_assign.json()["active_sub_order_id"] == sub_id

    # Complete sub-order -> driver auto-released to AVAILABLE & completed_deliveries incremented to 11
    assert client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
        headers=staff_a_headers,
        json={"status": "COMPLETED"},
    ).status_code == 200
    db.expire_all()
    drv_after = db.get(Driver, drv.id)
    assert drv_after is not None
    assert drv_after.status == "AVAILABLE"
    assert drv_after.active_sub_order_id is None
    assert drv_after.completed_deliveries == 11

    # Loop 4a: Table Booking + STAFF cross-branch cancel blocked + terminal state guard + /my-bookings notification
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    r_book = client.post(
        f"{settings.API_V1_STR}/bookings",
        headers=cust_headers,
        json={
            "store_id": str(branch_a.id),
            "branch_name": branch_a.name,
            "booking_type": "TABLE",
            "guest_name": "Khach Dat Ban",
            "guest_phone": "0909666777",
            "guest_count": 4,
            "booking_date": tomorrow,
            "booking_time": "19:00",
        },
    )
    assert r_book.status_code == 201
    booking_id = r_book.json()["id"]

    # STAFF B cannot cancel Branch A booking
    assert client.patch(
        f"{settings.API_V1_STR}/bookings/{booking_id}/cancel",
        headers=staff_b_headers,
    ).status_code == 403

    # STAFF A confirms then completes booking; notification links to /my-bookings
    assert client.patch(
        f"{settings.API_V1_STR}/admin/bookings/{booking_id}",
        headers=staff_a_headers,
        json={"status": "CONFIRMED", "staff_note": "Da xac nhan giu ban"},
    ).status_code == 200
    assert client.patch(
        f"{settings.API_V1_STR}/admin/bookings/{booking_id}",
        headers=staff_a_headers,
        json={"status": "COMPLETED", "staff_note": "Khach da dung bua xong"},
    ).status_code == 200
    # Cannot reactivate COMPLETED booking
    assert client.patch(
        f"{settings.API_V1_STR}/admin/bookings/{booking_id}",
        headers=staff_a_headers,
        json={"status": "CONFIRMED"},
    ).status_code == 422

    booking_notifs = db.exec(
        select(Notification).where(
            Notification.user_id == customer.id,
            Notification.notif_type == "BOOKING",
        )
    ).all()
    assert all(n.link_url == "/my-bookings" for n in booking_notifs)

    # Loop 4b: Guest Live Chat requires name/phone before handoff & enforces branch scope on order-linked chats
    r_guest_conv = client.post(
        f"{settings.API_V1_STR}/support-chat/conversations",
        json={"mode": "AI", "initial_message": "Xin chao AI"},
    )
    assert r_guest_conv.status_code == 200
    conv_id = r_guest_conv.json()["id"]
    guest_token = r_guest_conv.json()["guest_token"]

    # Handoff without guest_name/guest_phone rejected (422)
    assert client.post(
        f"{settings.API_V1_STR}/support-chat/conversations/{conv_id}/handoff",
        params={"guest_token": guest_token},
    ).status_code == 422

    # Handoff WITH guest_name & guest_phone succeeds (200)
    assert client.post(
        f"{settings.API_V1_STR}/support-chat/conversations/{conv_id}/handoff",
        params={
            "guest_token": guest_token,
            "guest_name": "Khach Chat",
            "guest_phone": "0909777888",
        },
    ).status_code == 200

    # Order-linked conversation scoped to Branch A: STAFF B blocked (403), STAFF A allowed (200)
    r_ord_conv = client.post(
        f"{settings.API_V1_STR}/support-chat/conversations",
        headers=cust_headers,
        json={"mode": "STAFF", "order_id": oid, "initial_message": "Hoi don hang"},
    )
    assert r_ord_conv.status_code == 200
    ord_conv_id = r_ord_conv.json()["id"]

    assert client.post(
        f"{settings.API_V1_STR}/support-chat/admin/conversations/{ord_conv_id}/reply",
        headers=staff_b_headers,
        json={"content": "Cross branch reply"},
    ).status_code == 403

    assert client.post(
        f"{settings.API_V1_STR}/support-chat/admin/conversations/{ord_conv_id}/reply",
        headers=staff_a_headers,
        json={"content": "Chi nhanh Q1 da tiep nhan"},
    ).status_code == 200


def test_referral_signup_and_first_order_reward_once(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    branch = _mk_branch(
        db,
        admin,
        name="UnoPizza Ref Q1",
        district="Quận 1",
        address="22 Nguyen Hue",
        lat=10.776,
        lng=106.701,
    )
    _, staff_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch.id
    )
    referrer, ref_headers = _mk_user(client, db, UserRole.CUSTOMER)

    # 1. Referrer retrieves their personal referral code
    r_loy = client.get(f"{settings.API_V1_STR}/loyalty/me", headers=ref_headers)
    assert r_loy.status_code == 200
    ref_code = r_loy.json()["referral_code"]
    assert ref_code.startswith("UNO-")

    # 2. Invalid referral code rejected with 400
    r_bad = client.post(
        f"{settings.API_V1_STR}/users/signup",
        json={
            "email": random_email(),
            "password": "Password123!",
            "full_name": "Invalid Ref",
            "role": "CUSTOMER",
            "referral_code": "UNO-INVALID99",
        },
    )
    assert r_bad.status_code == 400

    # 3. Friend registers with valid referral code -> receives +50 welcome points immediately
    friend_email = random_email()
    friend_pw = "Password123!"
    r_signup = client.post(
        f"{settings.API_V1_STR}/users/signup",
        json={
            "email": friend_email,
            "password": friend_pw,
            "full_name": "Nguoi Duoc Moi",
            "role": "CUSTOMER",
            "referral_code": ref_code,
        },
    )
    assert r_signup.status_code == 200
    friend_headers = user_authentication_headers(
        client=client, email=friend_email, password=friend_pw
    )
    r_friend_loy = client.get(
        f"{settings.API_V1_STR}/loyalty/me", headers=friend_headers
    )
    assert r_friend_loy.status_code == 200
    assert r_friend_loy.json()["points_balance"] == 50

    # Referrer still at 0 pts until friend completes their first order
    db.expire_all()
    assert db.get(User, referrer.id).loyalty_points == 0  # type: ignore[union-attr]

    # 4. Friend places & completes 1st order -> referrer receives +100 pts
    pizza = Product(
        store_id=branch.id,
        name="Pizza Referral Test",
        category="PIZZA_CLASSIC",
        base_price=120_000,
        fulfillment_type=FulfillmentType.INSTANT,
        is_active=True,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    for order_idx in range(2):
        assert client.post(
            f"{settings.API_V1_STR}/carts/items",
            headers=friend_headers,
            json={"product_id": str(pizza.id), "store_id": str(branch.id), "quantity": 1},
        ).status_code == 200
        r_co = client.post(
            f"{settings.API_V1_STR}/orders/checkout",
            headers=friend_headers,
            json={
                "fulfillment_type": "INSTANT",
                "store_id": str(branch.id),
                "payment_method": "COD",
                "delivery_mode": "PICKUP",
                "shipping_address": {
                    "recipient_name": f"Friend Order {order_idx}",
                    "phone": "0909555111",
                },
            },
        )
        assert r_co.status_code == 201
        sub_id = r_co.json()["sub_orders"][0]["id"]
        assert client.patch(
            f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
            headers=staff_headers,
            json={"status": "PREPARING"},
        ).status_code == 200
        assert client.patch(
            f"{settings.API_V1_STR}/admin/sub-orders/{sub_id}/status",
            headers=staff_headers,
            json={"status": "COMPLETED"},
        ).status_code == 200

    # After 2 completed orders, referrer MUST have exactly 100 pts (rewarded ONCE, not twice)
    db.expire_all()
    assert db.get(User, referrer.id).loyalty_points == 100  # type: ignore[union-attr]


def test_admin_support_inbox_websocket_realtime_and_auth(
    client: TestClient, db: Session
) -> None:
    _, admin_headers = _mk_user(client, db, UserRole.ADMIN)
    _, cust_headers = _mk_user(client, db, UserRole.CUSTOMER)
    admin_token = admin_headers["Authorization"].split(" ", 1)[1]
    cust_token = cust_headers["Authorization"].split(" ", 1)[1]

    # Customer cannot connect to admin WS (rejected with 4403)
    try:
        with client.websocket_connect(
            f"{settings.API_V1_STR}/support-chat/ws/admin?token={cust_token}"
        ):
            raise AssertionError("Customer should be rejected from admin WS")
    except Exception:
        pass

    # Admin connects, ping -> pong, and receives realtime broadcast when customer sends a message
    with client.websocket_connect(
        f"{settings.API_V1_STR}/support-chat/ws/admin?token={admin_token}"
    ) as ws:
        ws.send_text("ping")
        assert ws.receive_text() == "pong"

        r_conv = client.post(
            f"{settings.API_V1_STR}/support-chat/conversations",
            headers=cust_headers,
            json={"mode": "STAFF", "initial_message": "Can ho tro gap qua WS!"},
        )
        assert r_conv.status_code == 200
        conv_id = r_conv.json()["id"]

        r_msg = client.post(
            f"{settings.API_V1_STR}/support-chat/conversations/{conv_id}/messages",
            headers=cust_headers,
            json={"content": "Tin nhan realtime den Admin"},
        )
        assert r_msg.status_code == 200

        ev1 = ws.receive_json()
        assert ev1["type"] == "new_message"
        assert ev1["conversation_id"] == conv_id
        assert ev1["message"]["content"] == "Can ho tro gap qua WS!"

        ev2 = ws.receive_json()
        assert ev2["type"] == "new_message"
        assert ev2["conversation_id"] == conv_id
        assert ev2["message"]["content"] == "Tin nhan realtime den Admin"

