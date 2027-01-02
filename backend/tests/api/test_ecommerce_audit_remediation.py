"""TDD regression suite for E-commerce Audit Remediation (P0 & P1 fixes)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, time

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.bom import ProductRecipe
from app.models.catalog import FulfillmentType, Product
from app.models.enterprise import Ingredient as BomIngredient
from app.models.enterprise import SupportTicket
from app.models.ingredient import Ingredient as BuilderIngredient
from app.models.ingredient import IngredientCategory
from app.models.order import (
    Order,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.shipping import CarrierStatus, Shipment
from app.models.store import Store, StoreStatus
from app.models.support_chat import SupportConversation
from app.models.user import User, UserCreate, UserRole
from app.services.bom_service import compute_sub_order_bom_requirements
from app.services.vnpay_service import process_ipn, sign_vnpay_params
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
            full_name=f"{role.value} Test",
            role=role,
            is_superuser=(role == UserRole.ADMIN),
            managed_store_id=managed_store_id,
        ),
    )
    return user, user_authentication_headers(client=client, email=email, password=password)


def _mk_store(db: Session, owner: User, name: str = "UnoPizza Q1") -> Store:
    store = Store(
        owner_id=owner.id,
        name=name,
        address="12 Nguyen Hue",
        district="Quận 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def test_p0_1_bom_custom_pizza_half_and_half_and_no_size_multiplication(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza BOM Test")

    dough = BomIngredient(
        store_id=store.id, name="Bột Pizza Ý", unit="kg", stock_qty=10.0, cost_per_unit=40_000
    )
    pepperoni = BomIngredient(
        store_id=store.id, name="Xúc xích Pepperoni", unit="kg", stock_qty=5.0, cost_per_unit=200_000
    )
    seafood = BomIngredient(
        store_id=store.id, name="Tôm Hải Sản", unit="kg", stock_qty=5.0, cost_per_unit=300_000
    )
    truffle = BomIngredient(
        store_id=store.id, name="Nấm Truffle", unit="kg", stock_qty=2.0, cost_per_unit=500_000
    )
    db.add_all([dough, pepperoni, seafood, truffle])
    db.commit()
    for ing in (dough, pepperoni, seafood, truffle):
        db.refresh(ing)

    p1 = Product(
        store_id=store.id,
        name="Pepperoni Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=180_000,
    )
    p2 = Product(
        store_id=store.id,
        name="Seafood Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=220_000,
    )
    p_custom = Product(
        store_id=store.id,
        name="Custom Pizza",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=89_000,
    )
    db.add_all([p1, p2, p_custom])
    db.commit()
    for p in (p1, p2, p_custom):
        db.refresh(p)

    # Size-specific recipes for p1 (S, M, L) — when item_size is None, must NOT sum S+M+L!
    db.add_all(
        [
            ProductRecipe(product_id=p1.id, ingredient_id=dough.id, size_code="S", qty_per_unit=0.2, wastage_pct=0.0),
            ProductRecipe(product_id=p1.id, ingredient_id=dough.id, size_code="M", qty_per_unit=0.3, wastage_pct=0.0),
            ProductRecipe(product_id=p1.id, ingredient_id=dough.id, size_code="L", qty_per_unit=0.4, wastage_pct=0.0),
            ProductRecipe(product_id=p1.id, ingredient_id=pepperoni.id, size_code=None, qty_per_unit=0.1, wastage_pct=0.0),
            ProductRecipe(product_id=p2.id, ingredient_id=seafood.id, size_code=None, qty_per_unit=0.2, wastage_pct=0.0),
        ]
    )
    builder_truffle = BuilderIngredient(
        name="Nấm Truffle Builder",
        category=IngredientCategory.VEGGIE,
        price=35_000,
        ingredient_id=truffle.id,
        bom_qty_per_unit=0.08,
    )
    db.add(builder_truffle)
    db.commit()
    db.refresh(builder_truffle)

    order = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.COD,
        payment_txn_ref=f"UNO-BOM-{uuid.uuid4().hex[:8].upper()}",
        grand_total=400_000,
    )
    db.add(order)
    db.flush()
    so = SubOrder(
        order_id=order.id,
        store_id=store.id,
        subtotal=400_000,
        commission_rate_snapshot=0.0,
        customer_paid=400_000,
        platform_fee=0,
        merchant_payout=400_000,
    )
    db.add(so)
    db.flush()

    # Item 1: Half-and-Half (p1 + p2), no size modifier -> must NOT sum S+M+L dough (0.9), and must take 50% pepperoni + 50% seafood
    item_half = OrderItem(
        sub_order_id=so.id,
        product_id=p1.id,
        second_half_product_id=p2.id,
        product_name_snapshot=p1.name,
        second_half_name_snapshot=p2.name,
        unit_price_snapshot=200_000,
        quantity=1,
        line_total=200_000,
    )
    # Item 2: Custom Pizza with builder_truffle
    item_custom = OrderItem(
        sub_order_id=so.id,
        product_id=p_custom.id,
        product_name_snapshot="Custom Pizza",
        unit_price_snapshot=124_000,
        quantity=2,
        line_total=248_000,
        custom_config={
            "size": "M",
            "ingredients": [{"id": str(builder_truffle.id), "name": builder_truffle.name}],
        },
    )
    db.add_all([item_half, item_custom])
    db.commit()

    req = compute_sub_order_bom_requirements(db, so)
    # Half-and-half: 50% pepperoni (0.05) + 50% seafood (0.10)
    assert req.get(pepperoni.id) == 0.05
    assert req.get(seafood.id) == 0.1
    # Must NOT sum S+M+L (0.2+0.3+0.4 = 0.9) when item_size is None (default M = 0.3 * 0.5 = 0.15)
    assert req.get(dough.id, 0.0) <= 0.3
    # Custom pizza builder ingredient linked to BOM: 0.08 * qty 2 = 0.16
    assert req.get(truffle.id) == 0.16


def test_p0_2_customer_refund_request_and_gateway_refund_id(
    client: TestClient, db: Session
) -> None:
    admin, admin_hdr = _mk_user(client, db, UserRole.ADMIN)
    customer, cust_hdr = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza Refund Test")

    order = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.VNPAY,
        payment_status=PaymentStatus.PAID,
        payment_txn_ref=f"UNO-REF-{uuid.uuid4().hex[:8].upper()}",
        grand_total=200_000,
    )
    db.add(order)
    db.flush()
    so = SubOrder(
        order_id=order.id,
        store_id=store.id,
        status=OrderStatus.COMPLETED,
        subtotal=200_000,
        commission_rate_snapshot=0.0,
        customer_paid=200_000,
        platform_fee=0,
        merchant_payout=200_000,
    )
    db.add(so)
    db.commit()

    # Over-refund must be rejected
    r_over = client.post(
        f"{settings.API_V1_STR}/orders/{order.id}/refund-request",
        headers=cust_hdr,
        json={"sub_order_id": str(so.id), "amount": 250_000, "reason": "Thiếu 1 phần bánh"},
    )
    assert r_over.status_code == 400

    # Valid partial refund request
    r_req = client.post(
        f"{settings.API_V1_STR}/orders/{order.id}/refund-request",
        headers=cust_hdr,
        json={"sub_order_id": str(so.id), "amount": 80_000, "reason": "Thiếu 1 phần bánh pizza"},
    )
    assert r_req.status_code == 201
    refund_id = r_req.json()["id"]
    assert r_req.json()["amount"] == 80_000

    # Admin resolves with gateway_refund_id
    r_res = client.patch(
        f"{settings.API_V1_STR}/admin/refunds/{refund_id}",
        headers=admin_hdr,
        json={
            "status": "COMPLETED",
            "resolution_note": "Đã hoàn qua VNPay Sandbox",
            "gateway_refund_id": "VNP-REF-20270102-001",
        },
    )
    assert r_res.status_code == 200
    assert r_res.json()["gateway_refund_id"] == "VNP-REF-20270102-001"


def test_p0_3_vnpay_ipn_rejects_wrong_tmn_code(client: TestClient, db: Session) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza VNPay Test")

    txn_ref = f"UNO-VNP-{uuid.uuid4().hex[:8].upper()}"
    order = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.VNPAY,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=txn_ref,
        grand_total=150_000,
    )
    db.add(order)
    db.commit()

    params = {
        "vnp_TmnCode": "WRONG_MERCHANT_CODE",
        "vnp_TxnRef": txn_ref,
        "vnp_Amount": str(150_000 * 100),
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
    }
    params["vnp_SecureHash"] = sign_vnpay_params(params, settings.VNPAY_HASH_SECRET)
    res = process_ipn(db, params)
    assert res["RspCode"] != "00"
    db.refresh(order)
    assert order.payment_status == PaymentStatus.UNPAID


def test_p0_4_guest_ticket_lookup_masks_sorry_voucher_and_pii(
    client: TestClient, db: Session
) -> None:
    ticket = SupportTicket(
        user_id=None,
        guest_name="Nguyen Van Khach",
        guest_phone="0901234567",
        guest_email="khach@example.com",
        issue_type="LATE_DELIVERY",
        description="Giao trễ 45 phút",
        evidence_url="https://example.com/private-photo.jpg",
        resolution_note="Tặng mã xin lỗi SORRY99ABC giảm 50.000đ",
        status="RESOLVED",
    )
    db.add(ticket)
    db.commit()

    r = client.get(f"{settings.API_V1_STR}/support/tickets/lookup?phone=0901234567")
    assert r.status_code == 200
    items = r.json()["data"]
    assert len(items) >= 1
    found = [i for i in items if i["id"] == str(ticket.id)][0]
    assert "SORRY99ABC" not in (found.get("resolution_note") or "")
    assert found.get("guest_email") is None
    assert found.get("evidence_url") is None


def test_p0_5_public_order_tracking_redacts_driver_phone_and_note(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza Track Test")

    txn_ref = f"UNO-TRK-{uuid.uuid4().hex[:8].upper()}"
    order = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.COD,
        payment_txn_ref=txn_ref,
        grand_total=120_000,
        customer_note="Gọi số vợ tôi 0988111222 khi tới cổng",
        shipping_address_snapshot={
            "recipient_name": "Tran Thi B",
            "phone": "0909000111",
            "address_line": "123 Le Loi",
            "district": "Quận 1",
            "city": "TP.HCM",
        },
    )
    db.add(order)
    db.flush()
    so = SubOrder(
        order_id=order.id,
        store_id=store.id,
        status=OrderStatus.DELIVERING,
        subtotal=120_000,
        commission_rate_snapshot=0.0,
        customer_paid=120_000,
        platform_fee=0,
        merchant_payout=120_000,
    )
    db.add(so)
    db.flush()
    ship = Shipment(
        sub_order_id=so.id,
        carrier="AHAMOVE",
        service_code="SGN-BIKE",
        tracking_code="TRK-001",
        carrier_order_id="AHA-001",
        carrier_status=CarrierStatus.DELIVERING,
        driver_name="Le Van Tai Xe",
        driver_phone="0912345678",
    )
    db.add(ship)
    db.commit()

    r = client.get(f"{settings.API_V1_STR}/orders/track/{txn_ref}")
    assert r.status_code == 200
    data = r.json()
    assert data.get("customer_note") is None
    ship_data = data["sub_orders"][0]["shipment"]
    assert ship_data["driver_phone"] != "0912345678"


def test_p0_6_support_chat_cross_branch_idor_blocked(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    branch_a = _mk_store(db, admin, "UnoPizza Branch A")
    branch_b = _mk_store(db, admin, "UnoPizza Branch B")
    _, staff_a_hdr = _mk_user(client, db, UserRole.STAFF, managed_store_id=branch_a.id)

    order_b = Order(
        customer_id=customer.id,
        store_id=branch_b.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.COD,
        payment_txn_ref=f"UNO-CHB-{uuid.uuid4().hex[:8].upper()}",
        grand_total=150_000,
    )
    db.add(order_b)
    db.flush()
    conv_b = SupportConversation(
        user_id=customer.id,
        order_id=order_b.id,
        customer_name="Khach Chi Nhanh B",
    )
    db.add(conv_b)
    db.commit()

    r_get = client.get(
        f"{settings.API_V1_STR}/support-chat/conversations/{conv_b.id}",
        headers=staff_a_hdr,
    )
    assert r_get.status_code == 403

    r_post = client.post(
        f"{settings.API_V1_STR}/support-chat/conversations/{conv_b.id}/messages",
        headers=staff_a_hdr,
        json={"content": "Can thiệp trái phép"},
    )
    assert r_post.status_code == 403


def test_p1_promo_cap_50_percent_and_voucher_defaults() -> None:
    from datetime import timedelta

    import pytest
    from pydantic import ValidationError

    from app.models.voucher import DiscountType, VoucherCreate

    now = datetime.now(UTC)
    # Default is_stackable must be False; >50% without concentrated promo must fail (NĐ 81/2018)
    with pytest.raises(ValidationError):
        VoucherCreate(
            code="ILLEGAL80",
            discount_type=DiscountType.PERCENT,
            discount_value=80,
            valid_from=now,
            valid_to=now + timedelta(days=7),
        )

    v_ok = VoucherCreate(
        code="LEGAL30",
        discount_type=DiscountType.PERCENT,
        discount_value=30,
        valid_from=now,
        valid_to=now + timedelta(days=7),
    )
    assert v_ok.is_stackable is False

    v_conc = VoucherCreate(
        code="CONC70",
        discount_type=DiscountType.PERCENT,
        discount_value=70,
        is_concentrated_promo=True,
        valid_from=now,
        valid_to=now + timedelta(days=7),
    )
    assert v_conc.discount_value == 70


def test_p1_cod_cap_and_pii_consent_persistence(
    client: TestClient, db: Session
) -> None:
    import pytest
    from fastapi import HTTPException

    from app.models.cart import CartItemAdd
    from app.models.order import CheckoutRequest
    from app.services.cart_service import add_item_to_cart
    from app.services.checkout_service import execute_checkout

    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza COD Cap")

    luxury_pizza = Product(
        store_id=store.id,
        name="Party Combo 1.2M",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=1_200_000,
    )
    small_pizza = Product(
        store_id=store.id,
        name="Small Margherita",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=120_000,
    )
    db.add_all([luxury_pizza, small_pizza])
    db.commit()
    db.refresh(luxury_pizza)
    db.refresh(small_pizza)

    addr = {
        "recipient_name": "Nguyen COD",
        "phone": "0909888777",
        "address_line": "10 Le Loi",
        "district": "Quận 1",
        "city": "TP.HCM",
    }

    # COD > 1,000,000 VND must be rejected
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=luxury_pizza.id, store_id=store.id, quantity=1)
    )
    with pytest.raises(HTTPException) as exc_info:
        execute_checkout(
            db,
            customer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.INSTANT,
                payment_method=PaymentMethod.COD,
                shipping_address=addr,
                pii_consent_accepted=True,
            ),
        )
    assert exc_info.value.status_code == 400

    # Fresh customer with small pizza -> succeeds and records pii_consent_accepted_at
    customer2, _ = _mk_user(client, db, UserRole.CUSTOMER)
    add_item_to_cart(
        db,
        customer2.id,
        CartItemAdd(
            product_id=small_pizza.id,
            store_id=store.id,
            quantity=1,
        ),
    )
    order = execute_checkout(
        db,
        customer2,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.INSTANT,
            payment_method=PaymentMethod.COD,
            shipping_address=addr,
            pii_consent_accepted=True,
        ),
    )
    assert order.pii_consent_accepted_at is not None


def test_p1_booking_state_machine_and_ai_pii_masking(
    client: TestClient, db: Session
) -> None:
    from datetime import date

    from app.models.booking import TableBooking
    from app.services.ai_support import _mask_pii_for_external_llm

    # AI PII masking (NĐ 13/2023)
    raw = "Gọi tôi số 0909123456 hoặc email test.user@gmail.com nhé"
    masked = _mask_pii_for_external_llm(raw)
    assert "0909123456" not in masked
    assert "test.user@gmail.com" not in masked
    assert "[PHONE_REDACTED]" in masked
    assert "[EMAIL_REDACTED]" in masked

    # Booking state machine rejects PENDING -> COMPLETED jump
    admin, admin_hdr = _mk_user(client, db, UserRole.ADMIN)
    store = _mk_store(db, admin, "UnoPizza Booking SM")
    bk = TableBooking(
        booking_code=f"UNO-BK-{uuid.uuid4().hex[:6].upper()}",
        store_id=store.id,
        branch_name=store.name,
        guest_name="Khach Dat Ban",
        guest_phone="0901112223",
        booking_date=date(2027, 2, 1),
        booking_time="19:00",
        guest_count=4,
        status="PENDING",
    )
    db.add(bk)
    db.commit()
    db.refresh(bk)

    r_jump = client.patch(
        f"{settings.API_V1_STR}/admin/bookings/{bk.id}",
        headers=admin_hdr,
        json={"status": "COMPLETED"},
    )
    assert r_jump.status_code == 422


def test_p1_loyalty_zero_vnd_order_and_payment_failure_tracker_stage(
    client: TestClient, db: Session
) -> None:
    from sqlmodel import select

    from app.models.order import OrderStatusHistory, TrackerStage
    from app.services.state_machine import (
        apply_sub_order_completed_effects,
        cancel_order_for_payment_failure,
    )

    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    store = _mk_store(db, admin, "UnoPizza Loyalty & SM")

    # 0 VND order must earn 0 loyalty points (no 5-pt farming)
    order_zero = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.COD,
        payment_txn_ref=f"UNO-ZERO-{uuid.uuid4().hex[:8].upper()}",
        grand_total=0,
    )
    db.add(order_zero)
    db.flush()
    so_zero = SubOrder(
        order_id=order_zero.id,
        store_id=store.id,
        status=OrderStatus.DELIVERING,
        subtotal=100_000,
        store_discount=100_000,
        commission_rate_snapshot=0.0,
        customer_paid=0,
        platform_fee=0,
        merchant_payout=0,
    )
    db.add(so_zero)
    db.commit()
    apply_sub_order_completed_effects(db, order_zero, so_zero, actor_id=admin.id)
    db.commit()
    db.refresh(customer)
    assert (customer.loyalty_points or 0) == 0

    # Payment failure cancel must update tracker_stage = CANCELLED & write history
    order_fail = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=PaymentMethod.VNPAY,
        payment_status=PaymentStatus.UNPAID,
        payment_txn_ref=f"UNO-FAIL-{uuid.uuid4().hex[:8].upper()}",
        grand_total=150_000,
    )
    db.add(order_fail)
    db.flush()
    so_fail = SubOrder(
        order_id=order_fail.id,
        store_id=store.id,
        status=OrderStatus.PENDING,
        tracker_stage=TrackerStage.PENDING.value,
        subtotal=150_000,
        commission_rate_snapshot=0.0,
        customer_paid=150_000,
        platform_fee=0,
        merchant_payout=150_000,
    )
    db.add(so_fail)
    db.commit()

    cancel_order_for_payment_failure(db, order_fail, reason="VNPay timeout")
    db.commit()
    db.refresh(so_fail)
    assert so_fail.status == OrderStatus.CANCELLED
    assert so_fail.tracker_stage == TrackerStage.CANCELLED.value
    hist = db.exec(
        select(OrderStatusHistory).where(OrderStatusHistory.sub_order_id == so_fail.id)
    ).all()
    assert len(hist) >= 1

