from sqlmodel import Session, col, select

from app.models.catalog import FulfillmentType, Product
from app.models.store import Store, StoreStatus
from app.services.embedding_service import embed_text
from app.services.store_service import is_store_open_now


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
    """Hybrid semantic search: relational hard filters + pgvector cosine distance."""
    query_vec = embed_text(query, "RETRIEVAL_QUERY")
    distance_expr = Product.embedding.cosine_distance(query_vec).label("distance")

    stmt = (
        select(Product, Store, distance_expr)
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            Store.status == StoreStatus.APPROVED,
            Product.is_active == True,  # noqa: E712
            col(Product.embedding).is_not(None),
        )
    )
    if max_price is not None:
        stmt = stmt.where(col(Product.base_price) <= max_price)
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    if district:
        stmt = stmt.where(col(Store.district).ilike(f"%{district}%"))
    if only_open_stores:
        stmt = stmt.where(Store.is_accepting_orders == True)  # noqa: E712

    stmt = stmt.order_by(distance_expr).limit(limit * 3 if only_open_stores else limit)
    rows = session.exec(stmt).all()

    results: list[tuple[Product, Store, float]] = []
    for product, store, dist in rows:
        if only_open_stores and not is_store_open_now(store):
            continue
        results.append((product, store, float(dist)))
        if len(results) >= limit:
            break

    return results
