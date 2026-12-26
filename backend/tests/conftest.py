from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, delete

from app.core.config import settings
from app.core.db import engine, init_db
from app.core.middleware import rate_limiter
from app.main import app
from app.models import (
    Cart,
    CartItem,
    CheckoutIdempotency,
    Modifier,
    ModifierGroup,
    Order,
    OrderItem,
    OrderItemModifier,
    PaymentLog,
    Product,
    RefundRecord,
    Review,
    Shipment,
    ShipmentWebhookLog,
    Store,
    SubOrder,
    User,
    UserAddress,
    Voucher,
    VoucherUsage,
)
from tests.utils.user import authentication_token_from_email
from tests.utils.utils import get_superuser_token_headers


def _cleanup_all_tables(session: Session) -> None:
    session.execute(delete(RefundRecord))
    session.execute(delete(CheckoutIdempotency))
    session.execute(delete(VoucherUsage))
    session.execute(delete(ShipmentWebhookLog))
    session.execute(delete(Shipment))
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


@pytest.fixture(scope="session", autouse=True)
def db() -> Generator[Session]:
    # Enable deterministic offline 3PL & mock payment simulators for automated tests
    # (production defaults in app.core.config remain fail-closed = False).
    # Disable rate limiting across unrelated tests; rate-limit tests explicitly re-enable it.
    settings.ENABLE_MOCK_SHIPPING = True
    settings.ENABLE_MOCK_PAYMENT = True
    settings.RATE_LIMIT_ENABLED = False
    settings.ENABLE_BACKGROUND_EXPIRY_WORKER = False
    with Session(engine) as session:
        _cleanup_all_tables(session)
        init_db(session)
        yield session
        _cleanup_all_tables(session)
        rate_limiter.reset()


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
