from __future__ import annotations

from contextlib import asynccontextmanager
import logging
import re
import time
import uuid

from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.routers import auth, blocks, glossary, search, sessions, ws
from app.core.config import settings
from app.core.database import get_db
from app.core.redis import broker
from app.services.storage import audio_storage

logger = logging.getLogger("meetnotes.api")

APP_STARTED_AT = time.monotonic()
_QUERY_TOKEN_RE = re.compile(r"([?&]token=)[^&\s]+", re.IGNORECASE)
_BEARER_RE = re.compile(r"\bBearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)


def _scrub_text(value: str) -> str:
    value = _BEARER_RE.sub("Bearer [redacted-token]", value)
    return _QUERY_TOKEN_RE.sub(r"\1[redacted]", value)


def _scrub_sentry_event(event: dict, _hint: dict) -> dict:
    request = event.get("request")
    if isinstance(request, dict):
        if isinstance(request.get("query_string"), str):
            request["query_string"] = _scrub_text(request["query_string"])
        if isinstance(request.get("url"), str):
            request["url"] = _scrub_text(request["url"])
        headers = request.get("headers")
        if isinstance(headers, dict):
            for key in list(headers.keys()):
                if key.lower() in {"authorization", "cookie", "set-cookie"}:
                    headers[key] = "[redacted]"
    return event


def _init_optional_sentry() -> None:
    dsn = (settings.SENTRY_DSN or "").strip()
    if not dsn:
        return
    try:
        import sentry_sdk  # type: ignore[import-not-found]
    except ImportError:
        logger.info("SENTRY_DSN configured without optional sentry_sdk; using structured logs")
        return

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.ENVIRONMENT,
        release=f"meetnotes-api@{settings.APP_VERSION}",
        send_default_pii=False,
        traces_sample_rate=0.05,
        before_send=_scrub_sentry_event,
    )


_init_optional_sentry()


class SecurityHeadersMiddleware:
    """Attach security headers, propagate X-Request-ID, and log slow/5xx HTTP calls."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        req_headers = dict(scope.get("headers") or [])
        raw_rid = req_headers.get(b"x-request-id")
        request_id = (
            raw_rid.decode("latin-1").strip()[:64]
            if raw_rid
            else uuid.uuid4().hex[:16]
        )
        started = time.perf_counter()
        status_code = 500
        method = str(scope.get("method", "GET"))
        path = str(scope.get("path", "/"))

        async def _send_with_headers(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message.get("status", 200))
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Request-ID", request_id)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault(
                    "Referrer-Policy", "strict-origin-when-cross-origin"
                )
                headers.setdefault(
                    "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
                )
                if settings.ENVIRONMENT == "production":
                    headers.setdefault(
                        "Strict-Transport-Security",
                        "max-age=31536000; includeSubDomains",
                    )
            await send(message)

        try:
            await self.app(scope, receive, _send_with_headers)
        finally:
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            if status_code >= 500 or elapsed_ms >= 2000.0:
                log_fn = logger.error if status_code >= 500 else logger.warning
                log_fn(
                    "http_telemetry request_id=%s method=%s path=%s status=%d duration_ms=%.1f",
                    request_id,
                    method,
                    path,
                    status_code,
                    elapsed_ms,
                )


@asynccontextmanager
async def lifespan(app: FastAPI):
    await broker.init()
    await audio_storage.ensure_bucket()
    try:
        yield
    finally:
        await broker.close()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["system"])
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "uptime_seconds": round(max(0.0, time.monotonic() - APP_STARTED_AT), 1),
        "monitoring": "sentry" if (settings.SENTRY_DSN or "").strip() else "structured_logs",
        "stt_mode": "mock" if settings.is_mock_stt else "deepgram",
        "llm_mode": "mock" if settings.is_mock_llm else "gemini",
    }


@app.get("/health/ready", tags=["system"])
async def health_ready(db: AsyncSession = Depends(get_db)) -> JSONResponse:
    redis_mode = "memory" if settings.REDIS_URL.startswith("memory://") else "redis"
    try:
        await db.execute(text("SELECT 1"))
    except Exception as exc:
        logger.error("readiness_check_failed database_error=%s", type(exc).__name__)
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "unavailable",
                "database": "error",
                "redis_mode": redis_mode,
            },
        )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            "status": "ready",
            "database": "ok",
            "redis_mode": redis_mode,
        },
    )


app.include_router(auth.router)
app.include_router(sessions.router)
app.include_router(blocks.router)
app.include_router(glossary.router)
app.include_router(search.router)
app.include_router(ws.router)
