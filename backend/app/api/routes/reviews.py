import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, status
from sqlmodel import col, select

from app.api.deps import CurrentUser, SessionDep, require_customer_role
from app.models.order import Order, OrderStatus, SubOrder
from app.models.review import Review, ReviewCreate, ReviewPublic, ReviewsPublic
from app.models.user import User

router = APIRouter(tags=["reviews"])


@router.post(
    "/reviews",
    response_model=ReviewPublic,
    status_code=status.HTTP_201_CREATED,
)
def create_review(
    body: ReviewCreate,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    require_customer_role(current_user)
    sub_order = session.get(SubOrder, body.sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    order = session.get(Order, sub_order.order_id)
    if not order or order.customer_id != current_user.id:
        raise HTTPException(
            status_code=403, detail="You can only review your own orders"
        )
    if str(sub_order.status) != OrderStatus.COMPLETED.value:
        raise HTTPException(
            status_code=400, detail="Only COMPLETED orders can be reviewed"
        )

    existing = session.exec(
        select(Review).where(Review.sub_order_id == sub_order.id)
    ).first()
    if existing:
        raise HTTPException(
            status_code=409, detail="This sub-order has already been reviewed"
        )

    review = Review(
        sub_order_id=sub_order.id,
        store_id=sub_order.store_id,
        customer_id=current_user.id,
        rating=body.rating,
        comment=body.comment,
    )
    session.add(review)
    session.commit()
    session.refresh(review)
    return ReviewPublic(
        id=review.id,
        sub_order_id=review.sub_order_id,
        store_id=review.store_id,
        customer_id=review.customer_id,
        customer_name=(current_user.full_name or "").strip() or "Khách hàng ẩn danh",
        rating=review.rating,
        comment=review.comment,
        created_at=review.created_at,
    )


@router.get("/stores/{store_id}/reviews", response_model=ReviewsPublic)
def list_store_reviews(store_id: uuid.UUID, session: SessionDep) -> Any:
    reviews = session.exec(
        select(Review)
        .where(Review.store_id == store_id)
        .order_by(col(Review.created_at).desc())
    ).all()
    if not reviews:
        return ReviewsPublic(data=[], count=0, average_rating=0.0)

    customer_ids = list({r.customer_id for r in reviews})
    customers = session.exec(select(User).where(col(User.id).in_(customer_ids))).all()
    # Never leak raw customer email publicly (NĐ 13/2023 & Luật BVDLCN 91/2025)
    cust_map = {
        c.id: ((c.full_name or "").strip() or "Khách hàng ẩn danh")
        for c in customers
    }

    data = [
        ReviewPublic(
            id=r.id,
            sub_order_id=r.sub_order_id,
            store_id=r.store_id,
            customer_id=r.customer_id,
            customer_name=cust_map.get(r.customer_id),
            rating=r.rating,
            comment=r.comment,
            created_at=r.created_at,
        )
        for r in reviews
    ]
    avg = round(sum(r.rating for r in reviews) / len(reviews), 2)
    return ReviewsPublic(data=data, count=len(data), average_rating=avg)
