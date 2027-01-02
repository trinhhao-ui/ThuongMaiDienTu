"""Security headers, Request-ID correlation, and sliding-window rate limiting middleware."""

from __future__ import annotations

import logging
import re
import time
import uuid
from collections import OrderedDict, deque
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
_SAFE_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

# (path_prefix, max_requests, window_seconds)
DEFAULT_RATE_RULES: tuple[tuple[str, int, int], ...] = (
    ("/api/v1/login/access-token", 30, 60),
    ("/api/v1/users/signup", 20, 60),
    ("/api/v1/password-recovery", 10, 60),
    ("/api/v1/orders/checkout", 20, 60),
    ("/api/v1/vouchers/preview", 60, 60),
    ("/api/v1/search/semantic", 40, 60),
    ("/api/v1/shipping/quote", 80, 60),
    ("/api/v1/shipping/check-distance", 40, 60),
    ("/api/v1/shipping/nearest-branch", 40, 60),
    ("/api/v1/bookings", 30, 60),
    ("/api/v1/support/tickets/lookup", 20, 60),
    ("/api/v1/support-chat/upload", 20, 60),
)


def _resolve_client_ip(request: Request) -> str:
    """Resolve client IP without trusting spoofable X-Forwarded-For from untrusted peers."""
    direct_ip = request.client.host if request.client and request.client.host else "unknown"
    if direct_ip in settings.trusted_proxies_set:
        xff = request.headers.get("X-Forwarded-For", "")
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    return direct_ip


class InMemoryRateLimiter:
    """Thread-safe sliding window rate limiter with bounded memory eviction."""

    def __init__(self, max_keys: int = 10_000) -> None:
        self._max_keys = max(1, max_keys)
        self._hits: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()
        self._lock = Lock()

    def _evict_if_needed(self, cutoff: float) -> None:
        if len(self._hits) < self._max_keys:
            return
        stale_keys = [
            k for k, q in self._hits.items() if not q or q[-1] <= cutoff
        ]
        for k in stale_keys:
            self._hits.pop(k, None)
        while len(self._hits) >= self._max_keys:
            self._hits.popitem(last=False)

    def allow(self, key: tuple[str, str], limit: int, window_sec: int) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_sec
        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                self._evict_if_needed(cutoff)
                bucket = deque()
                self._hits[key] = bucket
            else:
                self._hits.move_to_end(key)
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
        raw_req_id = (request.headers.get("X-Request-ID") or "").strip()
        req_id = (
            raw_req_id
            if _SAFE_REQUEST_ID_RE.match(raw_req_id)
            else uuid.uuid4().hex
        )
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
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com data:; "
            "img-src 'self' data: https: blob:; "
            "media-src 'self' https: blob:; "
            "frame-src 'self' https://maps.google.com https://www.google.com; "
            "connect-src 'self' ws: wss:; frame-ancestors 'none'"
        )
        if settings.FASTAPI_ENV != "development":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        return response


class SlidingWindowRateLimitMiddleware(BaseHTTPMiddleware):
    """Protect sensitive auth, checkout, voucher, AI Search, and 3PL Quote endpoints."""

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
        client_ip = _resolve_client_ip(request)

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
