from __future__ import annotations

import asyncio
import inspect
import json
import logging
import struct
import threading
from types import SimpleNamespace

from cryptography.hazmat.primitives.asymmetric import ed25519
from fastapi.testclient import TestClient
from httpx import AsyncClient
import jwt
import pytest
from sqlalchemy import event

from app.api import deps
from app.api.routers import ws as ws_router
from app.core import database, rate_limit, security
from app.core.background import BACKGROUND_TASKS, create_tracked_task
from app.core.config import settings
from app.main import app as fastapi_app
from app.schemas.llm_patches import (
    ConsolidatedBlockSpec,
    ConsolidatedSectionSpec,
    Pass2ConsolidationOutput,
)
from app.services import consolidation as consolidation_svc
from app.services.storage import audio_storage


@pytest.mark.asyncio
async def test_async_jwks_offloading_runs_in_worker_thread(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert inspect.iscoroutinefunction(security.decode_neon_auth_token)

    priv_key = ed25519.Ed25519PrivateKey.generate()
    pub_key = priv_key.public_key()
    jwks_url = "https://ep-test.neonauth.ap-southeast-2.aws.neon.tech/neondb/auth/.well-known/jwks.json"
    base_url = "https://ep-test.neonauth.ap-southeast-2.aws.neon.tech/neondb/auth"

    monkeypatch.setattr(settings, "NEON_AUTH_JWKS_URL", jwks_url)
    monkeypatch.setattr(settings, "NEON_AUTH_BASE_URL", base_url)

    event_loop_tid = threading.get_ident()
    seen_tids: list[int] = []

    def _fake_get_signing_key(tok: str):
        seen_tids.append(threading.get_ident())
        return SimpleNamespace(key=pub_key)

    monkeypatch.setattr(
        security,
        "_get_neon_jwk_client",
        lambda url: SimpleNamespace(get_signing_key_from_jwt=_fake_get_signing_key),
    )

    token = jwt.encode(
        {
            "sub": "neon-user-thread-test",
            "email": "thread@meetnotes.dev",
            "iss": "https://ep-test.neonauth.ap-southeast-2.aws.neon.tech",
        },
        priv_key,
        algorithm="EdDSA",
        headers={"kid": "kid-1"},
    )

    payload = await security.decode_neon_auth_token(token)
    assert payload is not None
    assert payload["sub"] == "neon-user-thread-test"
    assert len(seen_tids) == 1
    assert seen_tids[0] != event_loop_tid


@pytest.mark.asyncio
async def test_user_cache_hits_ttl_eviction_and_patch_me_invalidation(
    client: AsyncClient, auth_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = auth_user["headers"]
    user_id = auth_user["user"]["id"]

    user_selects: list[str] = []

    def _count_user_selects(conn, cursor, statement, parameters, context, executemany):
        norm = " ".join(statement.lower().split())
        if norm.startswith("select") and " from users" in norm:
            user_selects.append(norm)

    event.listen(database.engine.sync_engine, "before_cursor_execute", _count_user_selects)
    try:
        # First authenticated call warms cache with 1 SELECT FROM users
        r1 = await client.get("/auth/me", headers=headers)
        assert r1.status_code == 200
        assert len(user_selects) == 1

        # Repeated API calls skip SELECT FROM users completely
        for _ in range(3):
            r_me = await client.get("/auth/me", headers=headers)
            assert r_me.status_code == 200
            r_sess = await client.get("/sessions", headers=headers)
            assert r_sess.status_code == 200
        assert len(user_selects) == 1

        # PATCH /auth/me updates DB row and invalidates cache
        patch_resp = await client.patch(
            "/auth/me",
            headers=headers,
            json={
                "full_name": "Alice Updated",
                "default_audio_retention": "retain_30d",
            },
        )
        assert patch_resp.status_code == 200
        assert patch_resp.json()["full_name"] == "Alice Updated"
        assert patch_resp.json()["default_audio_retention"] == "retain_30d"
        assert user_id not in deps._USER_CACHE

        # Next GET /auth/me reloads fresh DB state and re-warms cache
        selects_before_reload = len(user_selects)
        r_after = await client.get("/auth/me", headers=headers)
        assert r_after.status_code == 200
        assert r_after.json()["full_name"] == "Alice Updated"
        assert r_after.json()["default_audio_retention"] == "retain_30d"
        assert len(user_selects) == selects_before_reload + 1

        # Subsequent call hits re-warmed cache (no extra DB query)
        r_cached = await client.get("/auth/me", headers=headers)
        assert r_cached.status_code == 200
        assert len(user_selects) == selects_before_reload + 1

        # TTL expiry forces fresh lookup
        clock = {"now": 1000.0}
        monkeypatch.setattr(deps.time, "monotonic", lambda: clock["now"])
        deps.clear_user_cache()
        assert (await client.get("/auth/me", headers=headers)).status_code == 200
        after_warm = len(user_selects)

        clock["now"] = 1061.0  # > 60s TTL
        assert (await client.get("/auth/me", headers=headers)).status_code == 200
        assert len(user_selects) == after_warm + 1
    finally:
        event.remove(
            database.engine.sync_engine, "before_cursor_execute", _count_user_selects
        )

    # Bounded LRU eviction check
    deps.clear_user_cache()
    monkeypatch.setattr(deps, "_USER_CACHE_MAX", 2)
    from datetime import UTC, datetime
    from app.models import User

    for idx in range(3):
        u = User(
            id=f"u-{idx}",
            email=f"u{idx}@meetnotes.dev",
            hashed_password="x",
            full_name=f"User {idx}",
            default_audio_retention="retain_7d",
            created_at=datetime.now(UTC),
        )
        deps._put_cached_user(u.id, u)
    assert list(deps._USER_CACHE.keys()) == ["u-1", "u-2"]


@pytest.mark.asyncio
async def test_ws_offloads_pcm_append_and_tracks_pass1_exceptions(
    client: AsyncClient,
    auth_user: dict,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    headers = auth_user["headers"]
    token = auth_user["token"]

    sess_id = (
        await client.post("/sessions", headers=headers, json={"title": "WS Hardening"})
    ).json()["id"]

    # 1. Verify tracked task logs unhandled exception and drops strong ref
    async def _failing_coro() -> None:
        raise RuntimeError("boom in background task")

    with caplog.at_level(logging.ERROR):
        t = create_tracked_task(_failing_coro(), label="pass1:unit-test")
        assert t in BACKGROUND_TASKS
        await asyncio.gather(t, return_exceptions=True)
        await asyncio.sleep(0)
    assert t not in BACKGROUND_TASKS
    assert any(
        "Unhandled exception in background task pass1:unit-test" in rec.message
        for rec in caplog.records
    )

    # 2. Verify WS binary PCM append runs via asyncio.to_thread on a worker thread
    #    and WS _stt_consumer Pass 1 failure is caught/logged cleanly
    append_threads: list[int] = []
    loop_threads: list[int] = []
    orig_append = audio_storage.append_pcm_chunk

    def _spy_append(session_id: str, offset_ms: int, pcm_bytes: bytes) -> None:
        append_threads.append(threading.get_ident())
        return orig_append(session_id, offset_ms, pcm_bytes)

    class OneFinalSTTMock:
        mode = "mock"

        def __init__(self, keyterms=None):
            self._queue: asyncio.Queue = asyncio.Queue()

        async def start(self) -> None:
            loop_threads.append(threading.get_ident())

        async def send_audio(self, offset_ms: int, pcm_bytes: bytes) -> None:
            from app.services.stt_stream import STTTranscriptEvent

            await self._queue.put(
                STTTranscriptEvent(
                    text="Test final utterance triggering background Pass 1",
                    speaker_index=0,
                    start_ms=offset_ms,
                    end_ms=offset_ms + 500,
                    confidence=0.95,
                    words=[],
                    is_final=True,
                )
            )

        async def next_event(self):
            return await self._queue.get()

        async def close(self) -> None:
            await self._queue.put(None)

    pass1_attempted = asyncio.Event()

    async def _failing_pass1(session_id: str, force: bool = False):
        pass1_attempted.set()
        raise ValueError("simulated pass1 failure")

    monkeypatch.setattr(audio_storage, "append_pcm_chunk", _spy_append)
    monkeypatch.setattr(ws_router, "create_stt_stream", lambda keyterms=None: OneFinalSTTMock(keyterms))
    monkeypatch.setattr(ws_router, "run_pass1_if_ready", _failing_pass1)

    with caplog.at_level(logging.ERROR):
        with TestClient(fastapi_app) as sync_client:
            with sync_client.websocket_connect(
                f"/ws/sessions/{sess_id}?token={token}"
            ) as ws:
                assert ws.receive_json()["type"] == "session.ready"
                frame = struct.pack("<I", 0) + (b"\x00\x01" * 1600)
                ws.send_bytes(frame)
                final_evt = ws.receive_json()
                assert final_evt["type"] == "transcript.final"
                ws.send_text(json.dumps({"type": "sync_state"}))
                assert ws.receive_json()["type"] == "session.status"

    assert len(loop_threads) == 1
    assert len(append_threads) == 1
    assert append_threads[0] != loop_threads[0]
    assert any(
        f"Unhandled exception in background task pass1:{sess_id}" in rec.message
        for rec in caplog.records
    )


@pytest.mark.asyncio
async def test_pass2_timeout_25s_default_and_failover_to_gemini_36_flash(
    client: AsyncClient, auth_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert settings.LLM_CONSOLIDATION_TIMEOUT_MS == 25_000

    headers = auth_user["headers"]
    sess_id = (
        await client.post(
            "/sessions", headers=headers, json={"title": "Untitled Meeting"}
        )
    ).json()["id"]

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-live-key")
    monkeypatch.setattr(settings, "LLM_CONSOLIDATION_TIMEOUT_MS", 120)

    tried_models: list[str] = []
    client_timeouts: list[int] = []

    async def _fake_generate_content(*, model: str, contents: str, config=None):
        tried_models.append(model)
        if model == "gemini-4-hydrogen":
            await asyncio.sleep(5.0)
        payload = Pass2ConsolidationOutput(
            title_suggestion="Recovered via 3.6 Flash",
            executive_summary="Failover succeeded cleanly.",
            sections=[
                ConsolidatedSectionSpec(
                    existing_section_id=None,
                    title="Failover Topic",
                    start_ms=0,
                    blocks=[
                        ConsolidatedBlockSpec(
                            locked_block_id=None,
                            block_type="decision",
                            content="Failed over to gemini-3.6-flash cleanly.",
                            source_segment_ids=[],
                        )
                    ],
                )
            ],
        )
        return SimpleNamespace(text=payload.model_dump_json(), usage_metadata=None)

    fake_client = SimpleNamespace(
        aio=SimpleNamespace(
            models=SimpleNamespace(generate_content=_fake_generate_content)
        )
    )

    def _fake_get_client(timeout_ms: int = 30_000):
        client_timeouts.append(timeout_ms)
        return fake_client

    monkeypatch.setattr(consolidation_svc, "get_genai_client", _fake_get_client)

    stop = await client.post(
        f"/sessions/{sess_id}/stop?run_inline=true", headers=headers
    )
    assert stop.status_code == 200
    data = stop.json()
    assert data["status"] == "completed"
    assert data["title"] == "Recovered via 3.6 Flash"
    assert data["executive_summary"] == "Failover succeeded cleanly."
    assert data["blocks"][0]["content"] == "Failed over to gemini-3.6-flash cleanly."
    assert client_timeouts == [120]
    assert tried_models == ["gemini-4-hydrogen", "gemini-3.6-flash"]


@pytest.mark.asyncio
async def test_security_headers_and_sliding_window_rate_limiter(
    client: AsyncClient, auth_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Default pytest mode disables rate limiting automatically
    assert rate_limit.is_rate_limit_enabled() is False

    # Baseline security headers on HTTP responses
    health_dev = await client.get("/health")
    assert health_dev.status_code == 200
    assert health_dev.headers["x-content-type-options"] == "nosniff"
    assert health_dev.headers["x-frame-options"] == "DENY"
    assert health_dev.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert (
        health_dev.headers["permissions-policy"]
        == "camera=(), microphone=(), geolocation=()"
    )
    assert "strict-transport-security" not in health_dev.headers

    # Production adds Strict-Transport-Security and enforces tighter limits
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    rate_limit.clear_rate_limits()

    clock = {"now": 500.0}
    monkeypatch.setattr(rate_limit.time, "monotonic", lambda: clock["now"])

    health_prod = await client.get("/health")
    assert (
        health_prod.headers["strict-transport-security"]
        == "max-age=31536000; includeSubDomains"
    )

    # /auth/register: limit 10/min per IP
    ip_a = {"X-Forwarded-For": "198.51.100.10"}
    for idx in range(10):
        resp = await client.post(
            "/auth/register",
            headers=ip_a,
            json={
                "email": f"rl-reg-{idx}@meetnotes.dev",
                "password": "password123",
                "full_name": "RL User",
            },
        )
        assert resp.status_code == 201

    throttled_reg = await client.post(
        "/auth/register",
        headers=ip_a,
        json={
            "email": "rl-reg-10@meetnotes.dev",
            "password": "password123",
            "full_name": "RL User",
        },
    )
    assert throttled_reg.status_code == 429
    assert int(throttled_reg.headers["retry-after"]) >= 1
    assert throttled_reg.headers["x-content-type-options"] == "nosniff"

    # Distinct IP is unaffected
    ip_b = {"X-Forwarded-For": "203.0.113.77"}
    other_ip_reg = await client.post(
        "/auth/register",
        headers=ip_b,
        json={
            "email": "rl-reg-other@meetnotes.dev",
            "password": "password123",
            "full_name": "Other IP",
        },
    )
    assert other_ip_reg.status_code == 201

    # Sliding window expires after 60s
    clock["now"] += 61.0
    after_window_reg = await client.post(
        "/auth/register",
        headers=ip_a,
        json={
            "email": "rl-reg-after@meetnotes.dev",
            "password": "password123",
            "full_name": "RL User",
        },
    )
    assert after_window_reg.status_code == 201

    # /auth/login: limit 20/min per IP
    for _ in range(20):
        r_login = await client.post(
            "/auth/login",
            headers=ip_a,
            json={"email": "missing@meetnotes.dev", "password": "wrong"},
        )
        assert r_login.status_code == 401
    assert (
        await client.post(
            "/auth/login",
            headers=ip_a,
            json={"email": "missing@meetnotes.dev", "password": "wrong"},
        )
    ).status_code == 429

    # /sessions/{id}/export: limit 20/min per IP
    auth_headers = {**auth_user["headers"], **ip_a}
    sess_id = (
        await client.post(
            "/sessions", headers=auth_headers, json={"title": "Export RL"}
        )
    ).json()["id"]
    for _ in range(20):
        exp = await client.post(
            f"/sessions/{sess_id}/export",
            headers=auth_headers,
            json={"format": "markdown"},
        )
        assert exp.status_code == 200
    assert (
        await client.post(
            f"/sessions/{sess_id}/export",
            headers=auth_headers,
            json={"format": "markdown"},
        )
    ).status_code == 429

    # /search: limit 60/min per IP
    for _ in range(60):
        sr = await client.get("/search", headers=auth_headers, params={"q": "export"})
        assert sr.status_code == 200
    assert (
        await client.get("/search", headers=auth_headers, params={"q": "export"})
    ).status_code == 429

    # /auth/me: limit 120/min per IP
    for _ in range(120):
        me = await client.get("/auth/me", headers=auth_headers)
        assert me.status_code == 200
    assert (await client.get("/auth/me", headers=auth_headers)).status_code == 429
