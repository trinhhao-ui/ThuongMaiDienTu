import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import sentry_sdk
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.staticfiles import StaticFiles
from sqlmodel import Session
from starlette.middleware.cors import CORSMiddleware

from app.api.main import api_router
from app.core.config import settings
from app.core.db import engine
from app.core.middleware import (
    RequestIdAndSecurityHeadersMiddleware,
    SlidingWindowRateLimitMiddleware,
)
from app.services.state_machine import expire_unpaid_online_orders

logger = logging.getLogger(__name__)
FRONTEND_DIR = Path(__file__).parent / "frontend"
UPLOADS_DIR = Path(__file__).resolve().parent.parent / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
_EXPIRY_POLL_SECONDS = 300


def _run_expiry_pass() -> int:
    with Session(engine) as session:
        return expire_unpaid_online_orders(session, ttl_minutes=15)


async def _expiry_worker_loop() -> None:
    while True:
        await asyncio.sleep(_EXPIRY_POLL_SECONDS)
        try:
            expired = await asyncio.to_thread(_run_expiry_pass)
            if expired > 0:
                logger.info("Background worker auto-expired %s unpaid online orders", expired)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Background unpaid-order expiry pass failed")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    task: asyncio.Task[None] | None = None
    if settings.ENABLE_BACKGROUND_EXPIRY_WORKER:
        task = asyncio.create_task(_expiry_worker_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass


def custom_generate_unique_id(route: APIRoute) -> str:
    return f"{route.tags[0]}-{route.name}"


if settings.SENTRY_DSN and settings.FASTAPI_ENV != "development":
    sentry_sdk.init(dsn=str(settings.SENTRY_DSN), enable_tracing=True)

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    generate_unique_id_function=custom_generate_unique_id,
    lifespan=lifespan,
)

# Starlette executes middlewares in LIFO order: RequestIdAndSecurityHeadersMiddleware
# is registered AFTER SlidingWindowRateLimitMiddleware so 429 responses also get
# X-Request-ID and OWASP security headers.
app.add_middleware(SlidingWindowRateLimitMiddleware)
app.add_middleware(RequestIdAndSecurityHeadersMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_HOST],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
)

app.include_router(api_router, prefix=settings.API_V1_STR)
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")
if FRONTEND_DIR.is_dir():
    app.frontend("/", directory=FRONTEND_DIR)
