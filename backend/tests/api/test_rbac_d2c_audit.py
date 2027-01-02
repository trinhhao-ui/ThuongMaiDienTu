"""Regression tests for D2C multi-branch RBAC, privilege boundaries, JWT revocation,
nearest-branch auto-routing, and 3PL dispatch controls."""

import uuid
from datetime import time

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.catalog import FulfillmentType, Product
from app.models.enterprise import Ingredient, SupportTicket
from app.models.order import (
    DeliveryMode,
    Order,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, UserCreate, UserRole
from tests.utils.user import user_authentication_headers
from tests.utils.utils import random_email, random_lower_string


def _mk_user(
    client: TestClient,
    db: Session,
    role: UserRole,
    *,
    managed_store_id: uuid.UUID | None = None,
    loyalty_points: int = 0,
) -> tuple[User, dict[str, str]]:
    email = random_email()
    password = random_lower_string()
    user = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=email,
            password=password,
            full_name=f"{role.value} Audit",
            role=role,
            is_superuser=(role == UserRole.ADMIN),
            managed_store_id=managed_store_id,
        ),
    )
    if loyalty_points:
        user.loyalty_points = loyalty_points
        db.add(user)
        db.commit()
        db.refresh(user)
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
    is_accepting_orders: bool = True,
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
        is_accepting_orders=is_accepting_orders,
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


def _mk_order_pair(
    db: Session,
    customer: User,
    store: Store,
    *,
    payment_method: PaymentMethod = PaymentMethod.COD,
    payment_status: PaymentStatus = PaymentStatus.UNPAID,
    sub_status: OrderStatus = OrderStatus.PENDING,
) -> tuple[Order, SubOrder]:
    order = Order(
        customer_id=customer.id,
        store_id=store.id,
        fulfillment_type=FulfillmentType.INSTANT,
        payment_method=payment_method,
        payment_status=payment_status,
        payment_txn_ref=f"UNO-AUDIT-{uuid.uuid4().hex[:10].upper()}",
        delivery_mode=DeliveryMode.DELIVERY,
        grand_total=180_000,
        shipping_address_snapshot={
            "recipient_name": "Nguyen Van Test",
            "phone": "0909123456",
            "address_line": "100 Nguyen Hue",
            "district": "Quận 1",
            "city": "TP.HCM",
        },
    )
    db.add(order)
    db.flush()
    sub = SubOrder(
        order_id=order.id,
        store_id=store.id,
        status=sub_status,
        subtotal=160_000,
        shipping_fee=20_000,
        commission_rate_snapshot=0.0,
        customer_paid=180_000,
        platform_fee=0,
        merchant_payout=160_000,
    )
    db.add(sub)
    db.commit()
    db.refresh(order)
    db.refresh(sub)
    return order, sub


def test_staff_strictly_scoped_to_assigned_branch_and_actions(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    branch_a = _mk_branch(
        db,
        admin,
        name="UnoPizza Q1 Audit",
        district="Quận 1",
        address="12 Nguyen Hue",
        lat=10.7769,
        lng=106.7009,
    )
    branch_b = _mk_branch(
        db,
        admin,
        name="UnoPizza Thu Duc Audit",
        district="TP. Thủ Đức",
        address="1 Vo Van Ngan",
        lat=10.8506,
        lng=106.7719,
    )

    _, staff_a_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch_a.id
    )
    _, unassigned_staff_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=None
    )

    # Unassigned STAFF must fail-closed on operational routes
    r_unassigned = client.get(
        f"{settings.API_V1_STR}/admin/orders", headers=unassigned_staff_headers
    )
    assert r_unassigned.status_code == 403

    # Orders on Branch A and Branch B
    _, sub_a_paid = _mk_order_pair(
        db,
        customer,
        branch_a,
        payment_method=PaymentMethod.VNPAY,
        payment_status=PaymentStatus.PAID,
        sub_status=OrderStatus.PENDING,
    )
    _, sub_b = _mk_order_pair(
        db,
        customer,
        branch_b,
        payment_method=PaymentMethod.COD,
        payment_status=PaymentStatus.UNPAID,
        sub_status=OrderStatus.PENDING,
    )

    # STAFF A cannot transition Branch B order
    r_cross_order = client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_b.id}/status",
        headers=staff_a_headers,
        json={"status": "PREPARING"},
    )
    assert r_cross_order.status_code == 403

    # STAFF A cannot cancel a PAID online order even on own branch
    r_cancel_paid = client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_a_paid.id}/status",
        headers=staff_a_headers,
        json={"status": "CANCELLED", "cancel_reason": "Staff test cancel"},
    )
    assert r_cancel_paid.status_code == 403

    # STAFF A CAN advance own branch order PENDING -> PREPARING
    r_prepare = client.patch(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_a_paid.id}/status",
        headers=staff_a_headers,
        json={"status": "PREPARING"},
    )
    assert r_prepare.status_code == 200
    assert r_prepare.json()["status"] == "PREPARING"

    # Inventory checks: Branch A & B ingredients
    ing_a = Ingredient(
        store_id=branch_a.id,
        name="Pho mai Mozzarella Q1",
        sku=f"SKU-A-{uuid.uuid4().hex[:6]}",
        unit="kg",
        stock_qty=20.0,
        min_threshold=5.0,
    )
    ing_b = Ingredient(
        store_id=branch_b.id,
        name="Pho mai Mozzarella TD",
        sku=f"SKU-B-{uuid.uuid4().hex[:6]}",
        unit="kg",
        stock_qty=20.0,
        min_threshold=5.0,
    )
    db.add(ing_a)
    db.add(ing_b)
    db.commit()
    db.refresh(ing_a)
    db.refresh(ing_b)

    # STAFF A cannot adjust Branch B inventory
    r_inv_cross = client.post(
        f"{settings.API_V1_STR}/admin/ingredients/{ing_b.id}/adjust",
        headers=staff_a_headers,
        json={"action": "OUT", "qty": 1.0, "note": "Cross branch"},
    )
    assert r_inv_cross.status_code == 403

    # STAFF A cannot IN or ADJUST own branch inventory
    r_inv_in = client.post(
        f"{settings.API_V1_STR}/admin/ingredients/{ing_a.id}/adjust",
        headers=staff_a_headers,
        json={"action": "IN", "qty": 5.0, "note": "Restock"},
    )
    assert r_inv_in.status_code == 403

    # STAFF A CAN OUT own branch inventory
    r_inv_out = client.post(
        f"{settings.API_V1_STR}/admin/ingredients/{ing_a.id}/adjust",
        headers=staff_a_headers,
        json={"action": "OUT", "qty": 2.0, "note": "Kitchen prep"},
    )
    assert r_inv_out.status_code == 200
    assert r_inv_out.json()["stock_qty"] == 18.0


def test_support_ticket_scoping_and_sorry_voucher_limits(
    client: TestClient, db: Session
) -> None:
    admin, admin_headers = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    branch_a = _mk_branch(
        db,
        admin,
        name="UnoPizza Ticket Q1",
        district="Quận 1",
        address="10 Le Loi",
        lat=10.775,
        lng=106.701,
    )
    branch_b = _mk_branch(
        db,
        admin,
        name="UnoPizza Ticket Q7",
        district="Quận 7",
        address="20 Nguyen Van Linh",
        lat=10.730,
        lng=106.720,
    )
    _, mgr_a_headers = _mk_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch_a.id
    )
    _, staff_a_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch_a.id
    )

    t_a = SupportTicket(
        user_id=customer.id,
        branch_name=branch_a.name,
        issue_type="LATE_DELIVERY",
        description="Tre 20 phut",
    )
    t_b = SupportTicket(
        user_id=customer.id,
        branch_name=branch_b.name,
        issue_type="WRONG_ITEM",
        description="Thieu topping",
    )
    db.add(t_a)
    db.add(t_b)
    db.commit()
    db.refresh(t_a)
    db.refresh(t_b)

    # STAFF A only sees own branch ticket and cannot mint SORRY voucher
    r_list_staff = client.get(
        f"{settings.API_V1_STR}/support/tickets", headers=staff_a_headers
    )
    assert r_list_staff.status_code == 200
    staff_ticket_ids = {t["id"] for t in r_list_staff.json()["data"]}
    assert str(t_a.id) in staff_ticket_ids
    assert str(t_b.id) not in staff_ticket_ids

    r_staff_voucher = client.patch(
        f"{settings.API_V1_STR}/admin/support/tickets/{t_a.id}",
        headers=staff_a_headers,
        json={
            "status": "RESOLVED",
            "grant_voucher": True,
            "voucher_discount_amount": 30_000,
        },
    )
    assert r_staff_voucher.status_code == 403

    # STORE_MANAGER A cannot update Branch B ticket (IDOR blocked)
    r_mgr_cross = client.patch(
        f"{settings.API_V1_STR}/admin/support/tickets/{t_b.id}",
        headers=mgr_a_headers,
        json={"status": "IN_PROGRESS"},
    )
    assert r_mgr_cross.status_code == 403

    # STORE_MANAGER A cannot mint SORRY > 100k
    r_mgr_over_cap = client.patch(
        f"{settings.API_V1_STR}/admin/support/tickets/{t_a.id}",
        headers=mgr_a_headers,
        json={
            "status": "RESOLVED",
            "grant_voucher": True,
            "voucher_discount_amount": 150_000,
        },
    )
    assert r_mgr_over_cap.status_code == 403

    # STORE_MANAGER A CAN mint SORRY <= 100k on own branch ticket
    r_mgr_ok = client.patch(
        f"{settings.API_V1_STR}/admin/support/tickets/{t_a.id}",
        headers=mgr_a_headers,
        json={
            "status": "RESOLVED",
            "resolution_note": "Xin loi quy khach",
            "grant_voucher": True,
            "voucher_discount_amount": 50_000,
        },
    )
    assert r_mgr_ok.status_code == 200
    assert "SORRY50K-" in (r_mgr_ok.json()["resolution_note"] or "")

    # ADMIN can resolve Branch B ticket with > 100k voucher
    r_admin_ok = client.patch(
        f"{settings.API_V1_STR}/admin/support/tickets/{t_b.id}",
        headers=admin_headers,
        json={
            "status": "RESOLVED",
            "resolution_note": "Admin den bu",
            "grant_voucher": True,
            "voucher_discount_amount": 200_000,
        },
    )
    assert r_admin_ok.status_code == 200
    assert "SORRY200K-" in (r_admin_ok.json()["resolution_note"] or "")


def test_user_branch_validation_and_immediate_jwt_revocation(
    client: TestClient, db: Session
) -> None:
    admin, admin_headers = _mk_user(client, db, UserRole.ADMIN)
    branch = _mk_branch(
        db,
        admin,
        name="UnoPizza Revoke Q3",
        district="Quận 3",
        address="55 Vo Van Tan",
        lat=10.777,
        lng=106.690,
    )

    # Creating STAFF or STORE_MANAGER without managed_store_id must return 422
    for bad_role in ("STAFF", "STORE_MANAGER"):
        r_bad = client.post(
            f"{settings.API_V1_STR}/users/",
            headers=admin_headers,
            json={
                "email": random_email(),
                "password": "StrongPassword123!",
                "full_name": "Missing Branch",
                "role": bad_role,
                "is_active": True,
            },
        )
        assert r_bad.status_code == 422

    # Create valid STAFF bound to branch
    staff_email = random_email()
    staff_pw = "StrongPassword123!"
    r_create = client.post(
        f"{settings.API_V1_STR}/users/",
        headers=admin_headers,
        json={
            "email": staff_email,
            "password": staff_pw,
            "full_name": "Valid Staff",
            "role": "STAFF",
            "managed_store_id": str(branch.id),
            "is_active": True,
        },
    )
    assert r_create.status_code == 200
    staff_id = r_create.json()["id"]

    # Login as staff -> /users/me succeeds
    staff_headers = user_authentication_headers(
        client=client, email=staff_email, password=staff_pw
    )
    assert (
        client.get(f"{settings.API_V1_STR}/users/me", headers=staff_headers).status_code
        == 200
    )

    # Admin demotes staff to CUSTOMER -> token_version bumps -> old JWT immediately rejected
    r_demote = client.patch(
        f"{settings.API_V1_STR}/users/{staff_id}",
        headers=admin_headers,
        json={"role": "CUSTOMER", "managed_store_id": None},
    )
    assert r_demote.status_code == 200
    assert (
        client.get(f"{settings.API_V1_STR}/users/me", headers=staff_headers).status_code
        == 403
    )


def test_internal_roles_blocked_from_customer_commerce_endpoints(
    client: TestClient, db: Session
) -> None:
    admin, admin_headers = _mk_user(client, db, UserRole.ADMIN, loyalty_points=500)
    branch = _mk_branch(
        db,
        admin,
        name="UnoPizza Guard Q1",
        district="Quận 1",
        address="15 Dong Khoi",
        lat=10.776,
        lng=106.703,
    )
    _, mgr_headers = _mk_user(
        client,
        db,
        UserRole.STORE_MANAGER,
        managed_store_id=branch.id,
        loyalty_points=500,
    )
    _, staff_headers = _mk_user(
        client, db, UserRole.STAFF, managed_store_id=branch.id, loyalty_points=500
    )

    product = Product(
        store_id=branch.id,
        name="Pizza Margherita Test",
        category="Pizza",
        base_price=159_000,
        fulfillment_type=FulfillmentType.INSTANT,
        stock_quantity=50,
    )
    db.add(product)
    db.commit()
    db.refresh(product)

    for hdrs in (admin_headers, mgr_headers, staff_headers):
        r_cart = client.post(
            f"{settings.API_V1_STR}/carts/items",
            headers=hdrs,
            json={
                "product_id": str(product.id),
                "quantity": 1,
                "store_id": str(branch.id),
            },
        )
        assert r_cart.status_code == 403

        r_checkout = client.post(
            f"{settings.API_V1_STR}/orders/checkout",
            headers=hdrs,
            json={
                "fulfillment_type": "INSTANT",
                "store_id": str(branch.id),
                "payment_method": "COD",
                "delivery_mode": "DELIVERY",
                "shipping_address": {
                    "recipient_name": "Internal",
                    "phone": "0909111222",
                    "address_line": "1 Le Loi",
                    "district": "Quận 1",
                    "city": "TP.HCM",
                },
            },
        )
        assert r_checkout.status_code == 403

        r_loyalty = client.post(
            f"{settings.API_V1_STR}/loyalty/redeem",
            headers=hdrs,
            json={"points_to_redeem": 100},
        )
        assert r_loyalty.status_code == 403


def test_nearest_branch_auto_routing_and_admin_3pl_dispatch(
    client: TestClient, db: Session
) -> None:
    admin, _ = _mk_user(client, db, UserRole.ADMIN)
    customer, _ = _mk_user(client, db, UserRole.CUSTOMER)
    branch_q1 = _mk_branch(
        db,
        admin,
        name="UnoPizza Geo Q1",
        district="Quận 1",
        address="12 Nguyen Hue",
        lat=10.7769,
        lng=106.7009,
    )
    branch_td = _mk_branch(
        db,
        admin,
        name="UnoPizza Geo Thu Duc",
        district="TP. Thủ Đức",
        address="1 Vo Van Ngan",
        lat=10.8506,
        lng=106.7719,
    )

    # Nearest branch for District 1 address should resolve to Q1 branch (or closest open Q1)
    r_nearest = client.post(
        f"{settings.API_V1_STR}/shipping/nearest-branch",
        json={
            "address_line": "12 Nguyen Hue",
            "district": "Quận 1",
            "city": "TP.HCM",
        },
    )
    assert r_nearest.status_code == 200
    body = r_nearest.json()
    assert body["is_deliverable"] is True
    assert body["distance_km"] <= 10.0
    assert body["store_district"] in {"Quận 1", "Quan 1"}

    # 3PL Dispatch endpoint: STORE_MANAGER Q1 can dispatch own PREPARING sub-order, blocked on Thu Duc
    _, mgr_q1_headers = _mk_user(
        client, db, UserRole.STORE_MANAGER, managed_store_id=branch_q1.id
    )
    _, sub_q1 = _mk_order_pair(
        db, customer, branch_q1, sub_status=OrderStatus.PREPARING
    )
    _, sub_td = _mk_order_pair(
        db, customer, branch_td, sub_status=OrderStatus.PREPARING
    )

    r_dispatch_cross = client.post(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_td.id}/dispatch",
        headers=mgr_q1_headers,
    )
    assert r_dispatch_cross.status_code == 403

    r_dispatch_ok = client.post(
        f"{settings.API_V1_STR}/admin/sub-orders/{sub_q1.id}/dispatch",
        headers=mgr_q1_headers,
    )
    assert r_dispatch_ok.status_code == 200
    assert r_dispatch_ok.json()["status"] == "DELIVERING"
    assert r_dispatch_ok.json()["shipment"] is not None
    assert r_dispatch_ok.json()["shipment"]["tracking_code"].startswith("AHA-")
