import uuid

from sqlmodel import Session, col, select

from app.models.catalog import FulfillmentType, Product


def get_cross_sell_items(
    session: Session,
    product_id: uuid.UUID,
    *,
    limit: int = 3,
) -> list[Product]:
    """Recommend in-stock STANDARD items from the same store for cross-sell.

    Ranks by pgvector cosine distance to the viewed product when embeddings exist.
    """
    source = session.get(Product, product_id)
    if not source:
        return []

    base_stmt = select(Product).where(
        Product.store_id == source.store_id,
        Product.id != source.id,
        Product.fulfillment_type == FulfillmentType.STANDARD,
        Product.is_active == True,  # noqa: E712
        col(Product.stock_quantity).is_not(None),
        col(Product.stock_quantity) > 0,
    )

    if source.embedding is not None:
        ranked_stmt = (
            base_stmt.where(col(Product.embedding).is_not(None))
            .order_by(Product.embedding.cosine_distance(source.embedding))
            .limit(limit)
        )
        ranked = list(session.exec(ranked_stmt).all())
        if len(ranked) >= limit:
            return ranked
        seen_ids = {p.id for p in ranked}
        fallback_stmt = (
            base_stmt.where(col(Product.id).not_in(seen_ids))
            if seen_ids
            else base_stmt
        )
        extras = list(
            session.exec(
                fallback_stmt.order_by(col(Product.created_at).desc()).limit(
                    limit - len(ranked)
                )
            ).all()
        )
        return ranked + extras

    return list(
        session.exec(
            base_stmt.order_by(col(Product.created_at).desc()).limit(limit)
        ).all()
    )
