from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, delete

from app.core.config import settings
from app.core.db import engine, init_db
from app.main import app
from app.models import (
    Cart,
    CartItem,
    Modifier,
    ModifierGroup,
    Order,
    OrderItem,
    OrderItemModifier,
    PaymentLog,
    Product,
    Review,
    Store,
    SubOrder,
    User,
    UserAddress,
    Voucher,
)
from tests.utils.user import authentication_token_from_email
from tests.utils.utils import get_superuser_token_headers


@pytest.fixture(scope="session", autouse=True)
def db() -> Generator[Session]:
    with Session(engine) as session:
        init_db(session)
        yield session
        session.execute(delete(Review))
        session.execute(delete(PaymentLog))
        session.execute(delete(OrderItemModifier))
        session.execute(delete(OrderItem))
        session.execute(delete(SubOrder))
        session.execute(delete(Order))
        session.execute(delete(CartItem))
        session.execute(delete(Cart))
        session.execute(delete(Voucher))
        session.execute(delete(Modifier))
        session.execute(delete(ModifierGroup))
        session.execute(delete(Product))
        session.execute(delete(Store))
        session.execute(delete(UserAddress))
        session.execute(delete(User))
        session.commit()


@pytest.fixture(scope="module")
def client() -> Generator[TestClient]:
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def superuser_token_headers(client: TestClient) -> dict[str, str]:
    return get_superuser_token_headers(client)


@pytest.fixture(scope="module")
def normal_user_token_headers(client: TestClient, db: Session) -> dict[str, str]:
    return authentication_token_from_email(
        client=client, email=settings.EMAIL_TEST_USER, db=db
    )
