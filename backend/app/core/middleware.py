"""Security headers, Request-ID correlation, and sliding-window rate limiting middleware."""

from __future__ import annotations

import logging
import time
import uuid
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from threading import Lock

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp

from app.core.config import settings

logger = logging.getLogger(__name__)

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

# (path_prefix, max_requests, window_seconds)
DEFAULT_RATE_RULES: tuple[tuple[str, int, int], ...] = (
    ("/api/v1/login/access-token", 30, 60),
    ("/api/v1/users/signup", 20, 60),
    ("/api/v1/password-recovery", 10, 60),
    ("/api/v1/search/semantic", 40, 60),
    ("/api/v1/shipping/quote", 80, 60),
)


class InMemoryRateLimiter:
    """Thread-safe sliding window rate limiter keyed by (rule_prefix, client_ip)."""

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, key: tuple[str, str], limit: int, window_sec: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_sec
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(window_sec - (now - bucket[0])))
                return False, retry_after
            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


rate_limiter = InMemoryRateLimiter()


class RequestIdAndSecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach X-Request-ID correlation header and OWASP security headers."""

    def __init__(self, app: ASGIApp) -> None:
        super().__init__(app)

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        token = request_id_ctx.set(req_id)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.info(
                "req_id=%s method=%s path=%s elapsed_ms=%s",
                req_id,
                request.method,
                request.url.path,
                elapsed_ms,
            )
            request_id_ctx.reset(token)

        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if settings.FASTAPI_ENV != "development":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        return response


class SlidingWindowRateLimitMiddleware(BaseHTTPMiddleware):
    """Protect sensitive auth, AI Search, and 3PL Quote endpoints from abuse."""

    def __init__(self, app: ASGIApp) -> None:
        super().__init__(app)

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if not settings.RATE_LIMIT_ENABLED:
            return await call_next(request)

        path = request.url.path
        client_ip = (
            request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
            or (request.client.host if request.client else "unknown")
        )
        # Do not rate-limit internal pytest TestClient requests unless explicitly tested
        if client_ip == "testclient" and request.headers.get("X-Enforce-Rate-Limit") != "1":
            return await call_next(request)

        for prefix, limit, window_sec in DEFAULT_RATE_RULES:
            if path.startswith(prefix):
                allowed, retry_after = rate_limiter.allow(
                    (prefix, client_ip), limit, window_sec
                )
                if not allowed:
                    return JSONResponse(
                        status_code=429,
                        content={
                            "detail": "Too many requests. Please slow down and try again.",
                            "retry_after_seconds": retry_after,
                        },
                        headers={"Retry-After": str(retry_after)},
                    )
                break

        return await call_next(request)
