import re

from sqlmodel import Session, col, or_, select

from app.core.logging_utils import normalize_vietnamese_text
from app.models.catalog import FulfillmentType, Product
from app.models.store import Store, StoreStatus
from app.services.embedding_service import (
    OFFLINE_PROVIDER,
    embed_text_with_provider,
)
from app.services.store_service import is_store_open_now


def _lexical_fallback_search(
    session: Session,
    query: str,
    *,
    max_price: int | None,
    fulfillment_type: FulfillmentType | None,
    district: str | None,
    only_open_stores: bool,
    limit: int,
) -> list[tuple[Product, Store, float]]:
    """Accent-insensitive lexical fallback when query embedding provider differs from DB vectors."""
    stmt = (
        select(Product, Store)
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            Store.status == StoreStatus.APPROVED,
            Product.is_active == True,  # noqa: E712
        )
    )
    if max_price is not None:
        stmt = stmt.where(col(Product.base_price) <= max_price)
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    if only_open_stores:
        stmt = stmt.where(Store.is_accepting_orders == True)  # noqa: E712

    rows = session.exec(stmt).all()
    q_tokens = set(re.findall(r"\w+", normalize_vietnamese_text(query)))
    norm_district = normalize_vietnamese_text(district) if district else ""

    scored: list[tuple[Product, Store, float]] = []
    for product, store in rows:
        if only_open_stores and not is_store_open_now(store):
            continue
        if norm_district and norm_district not in normalize_vietnamese_text(store.district):
            continue
        doc = normalize_vietnamese_text(f"{product.name} {product.description or ''}")
        doc_tokens = set(re.findall(r"\w+", doc))
        overlap = len(q_tokens & doc_tokens) / max(1, len(q_tokens))
        if overlap > 0:
            scored.append((product, store, max(0.0, 1.0 - overlap)))

    scored.sort(key=lambda item: item[2])
    return scored[:limit]


def semantic_search_products(
    session: Session,
    query: str,
    *,
    max_price: int | None = None,
    fulfillment_type: FulfillmentType | None = None,
    district: str | None = None,
    only_open_stores: bool = False,
    limit: int = 10,
) -> list[tuple[Product, Store, float]]:
    """Hybrid semantic search with vector-space isolation & accentless Vietnamese district filter."""
    query_vec, query_provider = embed_text_with_provider(query, "RETRIEVAL_QUERY")
    distance_expr = Product.embedding.cosine_distance(query_vec).label("distance")

    # Enforce vector-space compatibility: never compute cosine distance between incompatible spaces
    if query_provider == OFFLINE_PROVIDER:
        provider_clause = or_(
            col(Product.embedding_provider) == OFFLINE_PROVIDER,
            col(Product.embedding_provider).is_(None),
        )
    else:
        provider_clause = col(Product.embedding_provider) == query_provider

    stmt = (
        select(Product, Store, distance_expr)
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            Store.status == StoreStatus.APPROVED,
            Product.is_active == True,  # noqa: E712
            col(Product.embedding).is_not(None),
            provider_clause,
        )
    )
    if max_price is not None:
        stmt = stmt.where(col(Product.base_price) <= max_price)
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    if only_open_stores:
        stmt = stmt.where(Store.is_accepting_orders == True)  # noqa: E712

    fetch_limit = limit * 5 if (only_open_stores or district) else limit
    stmt = stmt.order_by(distance_expr).limit(fetch_limit)
    rows = session.exec(stmt).all()

    norm_district = normalize_vietnamese_text(district) if district else ""
    results: list[tuple[Product, Store, float]] = []
    for product, store, dist in rows:
        if only_open_stores and not is_store_open_now(store):
            continue
        if norm_district and norm_district not in normalize_vietnamese_text(store.district):
            continue
        results.append((product, store, float(dist)))
        if len(results) >= limit:
            break

    if not results:
        return _lexical_fallback_search(
            session,
            query,
            max_price=max_price,
            fulfillment_type=fulfillment_type,
            district=district,
            only_open_stores=only_open_stores,
            limit=limit,
        )

    return results
