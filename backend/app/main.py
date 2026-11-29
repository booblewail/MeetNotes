from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.routers import auth, blocks, glossary, search, sessions, ws
from app.core.config import settings
from app.core.redis import broker
from app.services.storage import audio_storage


class SecurityHeadersMiddleware:
    """Attach baseline security headers to HTTP responses without buffering streams."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def _send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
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

        await self.app(scope, receive, _send_with_headers)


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
    version="0.1.0",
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
async def health() -> dict[str, str]:
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "stt_mode": "mock" if settings.is_mock_stt else "deepgram",
        "llm_mode": "mock" if settings.is_mock_llm else "gemini",
    }


app.include_router(auth.router)
app.include_router(sessions.router)
app.include_router(blocks.router)
app.include_router(glossary.router)
app.include_router(search.router)
app.include_router(ws.router)
