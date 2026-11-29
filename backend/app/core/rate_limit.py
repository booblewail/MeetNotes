from __future__ import annotations

from collections import OrderedDict, deque
import math
import sys
import time

from fastapi import Depends, HTTPException, Request, status

from app.core.config import settings

_MAX_BUCKETS = 4096


def is_rate_limit_enabled() -> bool:
    """Return True when rate limiting is enabled (auto-disabled under pytest)."""
    if settings.RATE_LIMIT_ENABLED is not None:
        return settings.RATE_LIMIT_ENABLED
    return "pytest" not in sys.modules


def get_client_ip(request: Request) -> str:
    """Extract client IP, honoring reverse-proxy forwarding headers."""
    xff = request.headers.get("x-forwarded-for")
    if xff:
        first = xff.split(",")[0].strip()
        if first:
            return first
    xri = request.headers.get("x-real-ip")
    if xri and xri.strip():
        return xri.strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    """Bounded in-memory per-(bucket, ip) sliding-window rate limiter."""

    def __init__(self, max_buckets: int = _MAX_BUCKETS) -> None:
        self._max_buckets = max_buckets
        self._buckets: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()

    def clear(self) -> None:
        self._buckets.clear()

    def check(
        self,
        *,
        bucket: str,
        client_ip: str,
        limit: int,
        window_seconds: int = 60,
    ) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, client_ip)
        timestamps = self._buckets.get(key)
        if timestamps is None:
            timestamps = deque()
            self._buckets[key] = timestamps
        else:
            self._buckets.move_to_end(key)

        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()

        if len(timestamps) >= limit:
            retry_after = max(1, math.ceil(timestamps[0] + window_seconds - now))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        timestamps.append(now)
        while len(self._buckets) > self._max_buckets:
            self._buckets.popitem(last=False)


rate_limiter = SlidingWindowRateLimiter()


def clear_rate_limits() -> None:
    """Clear all rate-limiter buckets (used between tests)."""
    rate_limiter.clear()


def rate_limit(
    bucket: str,
    *,
    max_requests: int,
    window_seconds: int = 60,
    dev_multiplier: int = 5,
):
    """Build a FastAPI dependency enforcing a per-IP sliding-window limit."""

    async def _dependency(request: Request) -> None:
        if not is_rate_limit_enabled():
            return
        effective_limit = (
            max_requests
            if settings.ENVIRONMENT == "production"
            else max_requests * dev_multiplier
        )
        rate_limiter.check(
            bucket=bucket,
            client_ip=get_client_ip(request),
            limit=effective_limit,
            window_seconds=window_seconds,
        )

    return Depends(_dependency)
