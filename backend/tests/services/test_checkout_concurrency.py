from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from threading import Barrier

import pytest
from fastapi import HTTPException
from sqlmodel import Session

from app import crud
from app.core.db import engine
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Product
from app.models.order import CheckoutRequest, PaymentMethod
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from tests.utils.utils import random_email, random_lower_string


def test_concurrent_checkout_last_stock_item_only_one_succeeds(db: Session) -> None:
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    buyer_1 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.CUSTOMER
        ),
    )
    buyer_2 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.CUSTOMER
        ),
    )

    store = Store(
        owner_id=merchant.id,
        name="Limited Stock Store",
        address="1 Vo Van Tan",
        district="Quan 3",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    product = Product(
        store_id=store.id,
        name="Rare Truffle Oil",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=250_000,
        stock_quantity=1,
    )
    now = datetime.now(UTC)
    voucher = Voucher(
        code=f"ONE{random_lower_string()[:6].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=30_000,
        min_order_amount=100_000,
        usage_limit=1,
        used_count=0,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([product, voucher])
    db.commit()
    db.refresh(product)
    db.refresh(voucher)

    # Both buyers add the last remaining unit to their own STANDARD carts
    add_item_to_cart(
        db, buyer_1.id, CartItemAdd(product_id=product.id, quantity=1, store_id=store.id)
    )
    add_item_to_cart(
        db, buyer_2.id, CartItemAdd(product_id=product.id, quantity=1, store_id=store.id)
    )

    barrier = Barrier(2)

    def _run_checkout(buyer_id):
        with Session(engine) as thread_session:
            from app.models.user import User

            buyer = thread_session.get(User, buyer_id)
            assert buyer is not None
            barrier.wait()
            try:
                order = execute_checkout(
                    thread_session,
                    buyer,
                    CheckoutRequest(
                        fulfillment_type=FulfillmentType.STANDARD,
                        payment_method=PaymentMethod.COD,
                        shipping_address={
                            "recipient_name": "Buyer",
                            "phone": "0901112222",
                            "address_line": "99 Le Thanh Ton",
                            "district": "Quan 1",
                            "city": "TP.HCM",
                        },
                        platform_voucher_code=voucher.code,
                    ),
                )
                return ("OK", order.id)
            except HTTPException as exc:
                return ("ERR", exc.status_code)

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_run_checkout, buyer_1.id)
        f2 = pool.submit(_run_checkout, buyer_2.id)
        results = [f1.result(), f2.result()]

    statuses = sorted(r[0] for r in results)
    assert statuses == ["ERR", "OK"], f"Expected 1 OK and 1 ERR, got {results}"
    err_codes = [r[1] for r in results if r[0] == "ERR"]
    assert err_codes == [409]

    db.expire_all()
    final_prod = db.get(Product, product.id)
    final_voucher = db.get(Voucher, voucher.id)
    assert final_prod is not None and final_prod.stock_quantity == 0
    assert final_voucher is not None and final_voucher.used_count == 1


def test_instant_checkout_fails_when_store_pauses_before_submit(db: Session) -> None:
    merchant = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    customer = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.CUSTOMER
        ),
    )
    store = Store(
        owner_id=merchant.id,
        name="Flash Close Pizza",
        address="55 Dong Khoi",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        is_accepting_orders=True,
        status=StoreStatus.APPROVED,
    )
    db.add(store)
    db.commit()
    db.refresh(store)

    pizza = Product(
        store_id=store.id,
        name="Quattro Formaggi",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=210_000,
        is_half_eligible=True,
    )
    db.add(pizza)
    db.commit()
    db.refresh(pizza)

    # Customer adds pizza while store is open
    add_item_to_cart(
        db, customer.id, CartItemAdd(product_id=pizza.id, quantity=1, store_id=store.id)
    )

    # Merchant pauses kitchen right before checkout
    store.is_accepting_orders = False
    db.add(store)
    db.commit()

    with pytest.raises(HTTPException) as exc_info:
        execute_checkout(
            db,
            customer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.INSTANT,
                payment_method=PaymentMethod.COD,
                shipping_address={
                    "recipient_name": "Hungry Buyer",
                    "phone": "0908887777",
                    "address_line": "12 Ngo Duc Ke",
                    "district": "Quan 1",
                    "city": "TP.HCM",
                },
            ),
        )
    assert exc_info.value.status_code == 400


def test_multi_store_standard_checkout_splits_sub_orders_and_reconciles_totals(
    db: Session,
) -> None:
    m1 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    m2 = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.STORE_MANAGER
        ),
    )
    buyer = crud.create_user(
        session=db,
        user_create=UserCreate(
            email=random_email(), password=random_lower_string(), role=UserRole.CUSTOMER
        ),
    )
    store1 = Store(
        owner_id=m1.id,
        name="Dough House",
        address="1 A",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        commission_rate=0.10,
    )
    store2 = Store(
        owner_id=m2.id,
        name="Cheese Craft",
        address="2 B",
        district="Quan 2",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
        commission_rate=0.20,
    )
    db.add_all([store1, store2])
    db.commit()
    db.refresh(store1)
    db.refresh(store2)

    p1 = Product(
        store_id=store1.id,
        name="Dough Kit",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=100_000,
        stock_quantity=10,
    )
    p2 = Product(
        store_id=store2.id,
        name="Mozzarella Block",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=200_000,
        stock_quantity=10,
    )
    now = datetime.now(UTC)
    v_store1 = Voucher(
        code=f"S1{random_lower_string()[:5].upper()}",
        scope=VoucherScope.STORE,
        store_id=store1.id,
        discount_type=DiscountType.FIXED,
        discount_value=10_000,
        min_order_amount=50_000,
        usage_limit=10,
        used_count=0,
        is_stackable=True,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    v_plat = Voucher(
        code=f"PL{random_lower_string()[:5].upper()}",
        scope=VoucherScope.PLATFORM,
        discount_type=DiscountType.FIXED,
        discount_value=50_000,
        min_order_amount=100_000,
        usage_limit=10,
        used_count=0,
        is_stackable=True,
        valid_from=now - timedelta(days=1),
        valid_to=now + timedelta(days=1),
    )
    db.add_all([p1, p2, v_store1, v_plat])
    db.commit()
    for obj in (p1, p2, v_store1, v_plat):
        db.refresh(obj)

    # Chain-store model: unified menu served by 1 selected branch per cart.
    # Adding a different branch without replace_cart raises 409 Conflict.
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=p1.id, quantity=1, store_id=store1.id)
    )
    with pytest.raises(HTTPException) as conflict_exc:
        add_item_to_cart(
            db, buyer.id, CartItemAdd(product_id=p2.id, quantity=1, store_id=store2.id)
        )
    assert conflict_exc.value.status_code == 409

    # Serving both unified-menu items from store1 succeeds and reconciles commission & vouchers
    add_item_to_cart(
        db, buyer.id, CartItemAdd(product_id=p2.id, quantity=1, store_id=store1.id)
    )

    order = execute_checkout(
        db,
        buyer,
        CheckoutRequest(
            fulfillment_type=FulfillmentType.STANDARD,
            payment_method=PaymentMethod.COD,
            shipping_address={
                "recipient_name": "Chain Buyer",
                "phone": "0903334444",
                "address_line": "88 CMT8",
                "district": "Quan 3",
                "city": "TP.HCM",
            },
            store_voucher_codes={str(store1.id): v_store1.code},
            platform_voucher_code=v_plat.code,
        ),
    )

    from sqlmodel import select

    from app.models.order import SubOrder

    sub_orders = db.exec(select(SubOrder).where(SubOrder.order_id == order.id)).all()
    assert len(sub_orders) == 1

    so1 = sub_orders[0]
    assert so1.store_id == store1.id
    assert so1.subtotal == 300_000
    assert so1.store_discount == 10_000
    # Commission calculated on net_after_store_voucher (before platform voucher)
    assert so1.platform_fee == round(290_000 * 0.10)  # 29_000
    assert so1.merchant_payout == 290_000 - 29_000  # 261_000
    assert so1.platform_discount_allocated == 50_000
    assert so1.customer_paid == order.grand_total
