from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session

from app.core.config import settings
from app.core.db import engine, init_db
from app.core.middleware import rate_limiter
from app.main import app
from tests.utils.user import authentication_token_from_email
from tests.utils.utils import get_superuser_token_headers


def _cleanup_all_tables(session: Session) -> None:
    rows = session.execute(
        text(
            "SELECT tablename FROM pg_tables "
            "WHERE schemaname = 'public' AND tablename != 'alembic_version'"
        )
    ).all()
    table_names = [f'"{r[0]}"' for r in rows]
    if table_names:
        session.execute(
            text(f"TRUNCATE TABLE {', '.join(table_names)} RESTART IDENTITY CASCADE")
        )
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
