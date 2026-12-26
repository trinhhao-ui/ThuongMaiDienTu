import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from sqlmodel import SQLModel

from app.api.deps import SessionDep
from app.models.catalog import FulfillmentType, Product, ProductPublic, ProductsPublic
from app.models.store import Store, StoreStatus
from app.services.recommendation_service import get_cross_sell_items
from app.services.search_service import semantic_search_products

router = APIRouter(tags=["ai-search"])


class SemanticProductHit(ProductPublic):
    store_name: str
    store_district: str
    similarity_score: float


class SemanticSearchResponse(SQLModel):
    query: str
    data: list[SemanticProductHit]
    count: int


@router.get("/search/semantic", response_model=SemanticSearchResponse)
def semantic_search(
    session: SessionDep,
    q: str = Query(..., min_length=1, max_length=300),
    max_price: int | None = Query(default=None, ge=0),
    fulfillment_type: FulfillmentType | None = None,
    district: str | None = None,
    is_open_now: bool = False,
    limit: int = Query(default=10, ge=1, le=50),
) -> Any:
    hits = semantic_search_products(
        session,
        q,
        max_price=max_price,
        fulfillment_type=fulfillment_type,
        district=district,
        only_open_stores=is_open_now,
        limit=limit,
    )
    data = [
        SemanticProductHit(
            id=prod.id,
            store_id=prod.store_id,
            name=prod.name,
            description=prod.description,
            image_url=prod.image_url,
            fulfillment_type=FulfillmentType(prod.fulfillment_type),
            base_price=prod.base_price,
            stock_quantity=prod.stock_quantity,
            weight_grams=prod.weight_grams,
            is_half_eligible=prod.is_half_eligible,
            is_active=prod.is_active,
            created_at=prod.created_at,
            store_name=store.name,
            store_district=store.district,
            similarity_score=round(max(0.0, 1.0 - dist), 4),
        )
        for prod, store, dist in hits
    ]
    return SemanticSearchResponse(query=q, data=data, count=len(data))


@router.get("/products/{product_id}/cross-sell", response_model=ProductsPublic)
def product_cross_sell(
    product_id: uuid.UUID,
    session: SessionDep,
    limit: int = Query(default=3, ge=1, le=10),
) -> Any:
    product = session.get(Product, product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found")
    store = session.get(Store, product.store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Product not found")
    items = get_cross_sell_items(session, product_id, limit=limit)
    data = [
        ProductPublic(
            id=p.id,
            store_id=p.store_id,
            name=p.name,
            description=p.description,
            image_url=p.image_url,
            fulfillment_type=FulfillmentType(p.fulfillment_type),
            base_price=p.base_price,
            stock_quantity=p.stock_quantity,
            weight_grams=p.weight_grams,
            is_half_eligible=p.is_half_eligible,
            is_active=p.is_active,
            created_at=p.created_at,
        )
        for p in items
    ]
    return ProductsPublic(data=data, count=len(data))
