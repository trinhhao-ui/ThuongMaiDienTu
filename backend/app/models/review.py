import uuid
from datetime import datetime

from sqlmodel import Field, SQLModel

from app.models.user import get_datetime_utc


class ReviewBase(SQLModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=1000)


class ReviewCreate(ReviewBase):
    sub_order_id: uuid.UUID


class Review(ReviewBase, table=True):
    __tablename__ = "reviews"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sub_order_id: uuid.UUID = Field(
        foreign_key="sub_orders.id",
        nullable=False,
        unique=True,
        index=True,
        ondelete="CASCADE",
    )
    store_id: uuid.UUID = Field(
        foreign_key="stores.id", nullable=False, index=True, ondelete="CASCADE"
    )
    customer_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, index=True, ondelete="CASCADE"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class ReviewPublic(ReviewBase):
    id: uuid.UUID
    sub_order_id: uuid.UUID
    store_id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str | None = None
    created_at: datetime


class ReviewsPublic(SQLModel):
    data: list[ReviewPublic]
    count: int
    average_rating: float = 0.0
