import math
from datetime import time

from fastapi.testclient import TestClient
from sqlmodel import Session

from app import crud
from app.core.config import settings
from app.models.catalog import FulfillmentType, Product
from app.models.store import Store, StoreStatus
from app.models.user import UserCreate, UserRole
from app.services.embedding_service import embed_text
from tests.utils.utils import random_email, random_lower_string


def test_embed_text_produces_768d_unit_l2_vector() -> None:
    vec = embed_text("Pizza Margherita phô mai không cay cho trẻ em", "RETRIEVAL_DOCUMENT")
    assert len(vec) == 768
    norm = math.sqrt(sum(x * x for x in vec))
    assert math.isclose(norm, 1.0, rel_tol=1e-5, abs_tol=1e-5)

    q_vec = embed_text("pizza không cay cho trẻ con", "RETRIEVAL_QUERY")
    assert len(q_vec) == 768
    q_norm = math.sqrt(sum(x * x for x in q_vec))
    assert math.isclose(q_norm, 1.0, rel_tol=1e-5, abs_tol=1e-5)


def test_semantic_search_hybrid_filters_and_ranking(
    client: TestClient, db: Session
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
    approved_store = Store(
        owner_id=m1.id,
        name="Kid Friendly Pizzeria",
        address="10 Nguyen Hue",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.APPROVED,
    )
    pending_store = Store(
        owner_id=m2.id,
        name="Unapproved Secret Kitchen",
        address="99 Hidden St",
        district="Quan 1",
        open_time=time(0, 0),
        close_time=time(23, 59, 59),
        status=StoreStatus.PENDING,
    )
    db.add_all([approved_store, pending_store])
    db.commit()
    db.refresh(approved_store)
    db.refresh(pending_store)

    p_match = Product(
        store_id=approved_store.id,
        name="Pizza Phô Mai Ngọt Không Cay Cho Trẻ Em",
        description="Bánh pizza phô mai mozzarella béo ngậy, không cay, phù hợp trẻ con",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=165_000,
        is_half_eligible=True,
        embedding=embed_text(
            "Pizza Phô Mai Ngọt Không Cay Cho Trẻ Em. Bánh pizza phô mai mozzarella béo ngậy, không cay, phù hợp trẻ con",
            "RETRIEVAL_DOCUMENT",
        ),
    )
    p_expensive = Product(
        store_id=approved_store.id,
        name="Pizza Phô Mai Không Cay Truffle Cao Cấp",
        description="Pizza không cay cho trẻ em nhưng đắt tiền",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=350_000,
        is_half_eligible=True,
        embedding=embed_text(
            "Pizza Phô Mai Không Cay Truffle Cao Cấp. Pizza không cay cho trẻ em",
            "RETRIEVAL_DOCUMENT",
        ),
    )
    p_spicy = Product(
        store_id=approved_store.id,
        name="Pizza Ớt Jalapeno Cay Nồng",
        description="Xúc xích cay nồng ớt đỏ dành cho người ăn cay",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=185_000,
        is_half_eligible=True,
        embedding=embed_text(
            "Pizza Ớt Jalapeno Cay Nồng. Xúc xích cay nồng ớt đỏ",
            "RETRIEVAL_DOCUMENT",
        ),
    )
    p_pending = Product(
        store_id=pending_store.id,
        name="Pizza Không Cay Trẻ Con Quán Chưa Duyệt",
        description="Pizza không cay cho trẻ con",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=120_000,
        embedding=embed_text(
            "Pizza Không Cay Trẻ Con Quán Chưa Duyệt. Pizza không cay cho trẻ con",
            "RETRIEVAL_DOCUMENT",
        ),
    )
    db.add_all([p_match, p_expensive, p_spicy, p_pending])
    db.commit()
    for p in (p_match, p_expensive, p_spicy, p_pending):
        db.refresh(p)

    r = client.get(
        f"{settings.API_V1_STR}/search/semantic",
        params={"q": "pizza không cay cho trẻ con", "max_price": 200000, "limit": 10},
    )
    assert r.status_code == 200
    items = r.json()["data"]
    returned_ids = [i["id"] for i in items]

    # Must include p_match, exclude > 200k and PENDING store
    assert str(p_match.id) in returned_ids
    assert str(p_expensive.id) not in returned_ids
    assert str(p_pending.id) not in returned_ids
    # Closest semantic match ranked ahead of spicy pizza
    if str(p_spicy.id) in returned_ids:
        assert returned_ids.index(str(p_match.id)) < returned_ids.index(str(p_spicy.id))


def test_cross_sell_returns_only_in_stock_standard_items_from_same_store(
    client: TestClient, db: Session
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
    store_a = Store(
        owner_id=m1.id,
        name="Store A Cross",
        address="1 A",
        district="Quan 1",
        status=StoreStatus.APPROVED,
    )
    store_b = Store(
        owner_id=m2.id,
        name="Store B Cross",
        address="2 B",
        district="Quan 1",
        status=StoreStatus.APPROVED,
    )
    db.add_all([store_a, store_b])
    db.commit()
    db.refresh(store_a)
    db.refresh(store_b)

    pizza_a = Product(
        store_id=store_a.id,
        name="Pizza Hải Sản Phô Mai",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=210_000,
        embedding=embed_text("Pizza Hải Sản Phô Mai tươi nóng", "RETRIEVAL_DOCUMENT"),
    )
    other_pizza_a = Product(
        store_id=store_a.id,
        name="Pizza Bò Bằm",
        fulfillment_type=FulfillmentType.INSTANT,
        base_price=190_000,
        embedding=embed_text("Pizza Bò Bằm tươi nóng", "RETRIEVAL_DOCUMENT"),
    )
    sauce_a_in_stock = Product(
        store_id=store_a.id,
        name="Chai Xốt Cà Chua Ý Tự Làm",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=75_000,
        stock_quantity=12,
        embedding=embed_text("Chai Xốt Cà Chua Ý cho Pizza Hải Sản Phô Mai", "RETRIEVAL_DOCUMENT"),
    )
    diy_a_out_of_stock = Product(
        store_id=store_a.id,
        name="Bộ DIY Đế Bánh Hết Hàng",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=95_000,
        stock_quantity=0,
        embedding=embed_text("Bộ DIY Đế Bánh Pizza", "RETRIEVAL_DOCUMENT"),
    )
    sauce_b_other_store = Product(
        store_id=store_b.id,
        name="Xốt Phô Mai Quán B",
        fulfillment_type=FulfillmentType.STANDARD,
        base_price=80_000,
        stock_quantity=20,
        embedding=embed_text("Xốt Phô Mai Hải Sản", "RETRIEVAL_DOCUMENT"),
    )
    db.add_all([pizza_a, other_pizza_a, sauce_a_in_stock, diy_a_out_of_stock, sauce_b_other_store])
    db.commit()
    for p in (pizza_a, other_pizza_a, sauce_a_in_stock, diy_a_out_of_stock, sauce_b_other_store):
        db.refresh(p)

    r = client.get(f"{settings.API_V1_STR}/products/{pizza_a.id}/cross-sell")
    assert r.status_code == 200
    ids = [p["id"] for p in r.json()["data"]]
    assert ids == [str(sauce_a_in_stock.id)]
