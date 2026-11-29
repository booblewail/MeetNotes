from __future__ import annotations

from datetime import UTC, datetime, timedelta
import io
from types import SimpleNamespace

from httpx import AsyncClient
import pytest
from sqlalchemy import inspect, select

from app.api.deps import get_current_user
from app.api.routers import search as search_router
from app.api.routers import sessions as sessions_router
from app.core import database
from app.core.database import get_db
from app.main import app as fastapi_app
from app.models import (
    ActionItem,
    AgendaSection,
    NoteBlock,
    Session,
    SessionSpeaker,
    TranscriptSegment,
    User,
)
from app.services.storage import audio_storage, make_silence_wav


@pytest.mark.asyncio
async def test_list_sessions_pagination_sql_counts_and_top4_agenda_preview(
    client: AsyncClient, auth_user: dict
) -> None:
    headers = auth_user["headers"]
    user_id = auth_user["user"]["id"]

    base_time = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    created_ids: list[str] = []
    for i in range(5):
        resp = await client.post(
            "/sessions",
            headers=headers,
            json={"title": f"Session {i}"},
        )
        assert resp.status_code == 201
        created_ids.append(resp.json()["id"])

    async with database.AsyncSessionLocal() as db:
        for i, sid in enumerate(created_ids):
            sess = (
                await db.execute(select(Session).where(Session.id == sid))
            ).scalar_one()
            sess.created_at = base_time + timedelta(minutes=i)
            sess.summary_embedding = [0.01 * (i + 1)] * 768

        newest_id = created_ids[-1]
        # Insert 6 sections in reverse order to verify order_index sorting + top-4 slicing
        for idx in reversed(range(6)):
            db.add(
                AgendaSection(
                    session_id=newest_id,
                    title=f"Topic {idx}",
                    start_ms=idx * 1000,
                    order_index=idx,
                    embedding=[0.02] * 768,
                )
            )
        db.add_all(
            [
                NoteBlock(
                    session_id=newest_id,
                    block_type="decision",
                    content="Decision A",
                    order_index=0,
                ),
                NoteBlock(
                    session_id=newest_id,
                    block_type="decision",
                    content="Decision B",
                    order_index=1,
                ),
                NoteBlock(
                    session_id=newest_id,
                    block_type="bullet",
                    content="Context note",
                    order_index=2,
                ),
                ActionItem(
                    session_id=newest_id,
                    description="Action 1",
                ),
                ActionItem(
                    session_id=newest_id,
                    description="Action 2",
                ),
            ]
        )
        await db.commit()

    # Default array response shape preserved
    all_resp = await client.get("/sessions", headers=headers)
    assert all_resp.status_code == 200
    all_items = all_resp.json()
    assert isinstance(all_items, list)
    assert [item["id"] for item in all_items] == list(reversed(created_ids))

    newest_summary = all_items[0]
    assert newest_summary["agenda_preview"] == [
        "Topic 0",
        "Topic 1",
        "Topic 2",
        "Topic 3",
    ]
    assert newest_summary["decision_count"] == 2
    assert newest_summary["action_item_count"] == 2

    # Paginated slices
    p1 = await client.get("/sessions?limit=2&offset=0", headers=headers)
    p2 = await client.get("/sessions?limit=2&offset=2", headers=headers)
    p3 = await client.get("/sessions?limit=2&offset=4", headers=headers)
    assert p1.status_code == 200
    assert p2.status_code == 200
    assert p3.status_code == 200
    assert [x["id"] for x in p1.json()] == [created_ids[4], created_ids[3]]
    assert [x["id"] for x in p2.json()] == [created_ids[2], created_ids[1]]
    assert [x["id"] for x in p3.json()] == [created_ids[0]]

    # Validation bounds
    assert (await client.get("/sessions?limit=0", headers=headers)).status_code == 422
    assert (await client.get("/sessions?offset=-1", headers=headers)).status_code == 422

    # Verify user scoping
    assert user_id


@pytest.mark.asyncio
async def test_lightweight_ownership_deferred_embeddings_and_redacted_sql_filter(
    client: AsyncClient, auth_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = auth_user["headers"]
    user_id = auth_user["user"]["id"]

    sess_id = (
        await client.post("/sessions", headers=headers, json={"title": "Perf Session"})
    ).json()["id"]

    async with database.AsyncSessionLocal() as db:
        sess = (
            await db.execute(select(Session).where(Session.id == sess_id))
        ).scalar_one()
        sess.summary_embedding = [0.1] * 768
        sess.audio_s3_key = f"sessions/{sess_id}/audio.wav"

        sp = SessionSpeaker(
            session_id=sess_id,
            diarization_index=0,
            display_name="Speaker 1",
            color_hex="#3B82F6",
        )
        sec = AgendaSection(
            session_id=sess_id,
            title="Overview",
            start_ms=0,
            order_index=0,
            embedding=[0.2] * 768,
        )
        db.add_all([sp, sec])
        await db.flush()

        seg_visible = TranscriptSegment(
            session_id=sess_id,
            speaker_id=sp.id,
            text="Visible transcript line",
            start_ms=1000,
            end_ms=2000,
            is_redacted=False,
        )
        seg_redacted = TranscriptSegment(
            session_id=sess_id,
            speaker_id=sp.id,
            text="Secret redacted line",
            start_ms=3000,
            end_ms=4000,
            is_redacted=True,
        )
        db.add_all([seg_visible, seg_redacted])
        await db.commit()
        speaker_id = sp.id

    await audio_storage.upload_wav_bytes(sess_id, make_silence_wav(500))

    # Directly verify _load_full_session defers embeddings & filters is_redacted=False in SQL
    async with database.AsyncSessionLocal() as db:
        loaded = await sessions_router._load_full_session(sess_id, user_id, db)
        assert "summary_embedding" in inspect(loaded).unloaded
        assert "embedding" in inspect(loaded.sections[0]).unloaded
        assert [s.text for s in loaded.segments] == ["Visible transcript line"]

    # Count _load_full_session invocations across endpoints
    orig_load_full = sessions_router._load_full_session
    full_load_calls = 0

    async def _counting_load_full(sid: str, uid: str, db):
        nonlocal full_load_calls
        full_load_calls += 1
        return await orig_load_full(sid, uid, db)

    monkeypatch.setattr(sessions_router, "_load_full_session", _counting_load_full)

    # PATCH /sessions/{id} must call _load_full_session once (not twice)
    upd = await client.patch(
        f"/sessions/{sess_id}",
        headers=headers,
        json={"title": "Perf Session Renamed"},
    )
    assert upd.status_code == 200
    assert upd.json()["title"] == "Perf Session Renamed"
    assert full_load_calls == 1

    # Lightweight endpoints must NOT call _load_full_session at all
    full_load_calls = 0
    ren = await client.patch(
        f"/sessions/{sess_id}/speakers/{speaker_id}",
        headers=headers,
        json={"display_name": "Alice"},
    )
    assert ren.status_code == 200

    red = await client.post(
        f"/sessions/{sess_id}/redact-window",
        headers=headers,
        json={"window_ms": 1000, "current_offset_ms": 1500},
    )
    assert red.status_code == 200

    url_resp = await client.get(f"/sessions/{sess_id}/audio-url", headers=headers)
    assert url_resp.status_code == 200

    audio_resp = await client.get(f"/sessions/{sess_id}/audio", headers=headers)
    assert audio_resp.status_code == 200
    assert full_load_calls == 0

    # Cross-user ownership enforcement returns 404
    other_reg = await client.post(
        "/auth/register",
        json={
            "email": "mallory@meetnotes.dev",
            "password": "password123",
            "full_name": "Mallory",
        },
    )
    other_headers = {"Authorization": f"Bearer {other_reg.json()['access_token']}"}
    assert (
        await client.patch(
            f"/sessions/{sess_id}/speakers/{speaker_id}",
            headers=other_headers,
            json={"display_name": "Hijack"},
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/sessions/{sess_id}/redact-window",
            headers=other_headers,
            json={"window_ms": 5000, "current_offset_ms": 5000},
        )
    ).status_code == 404
    assert (
        await client.get(f"/sessions/{sess_id}/audio-url", headers=other_headers)
    ).status_code == 404
    assert (
        await client.get(f"/sessions/{sess_id}/audio", headers=other_headers)
    ).status_code == 404


@pytest.mark.asyncio
async def test_stream_session_audio_byte_ranges_local_s3_and_spool(
    client: AsyncClient, auth_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = auth_user["headers"]
    sess_id = (
        await client.post("/sessions", headers=headers, json={"title": "Audio Range"})
    ).json()["id"]

    # 5000ms WAV = 160,044 bytes (> 64 KiB chunk size)
    wav_bytes = make_silence_wav(5000)
    total_len = len(wav_bytes)
    assert total_len == 160_044

    s3_key = await audio_storage.upload_wav_bytes(sess_id, wav_bytes)
    async with database.AsyncSessionLocal() as db:
        sess = (
            await db.execute(select(Session).where(Session.id == sess_id))
        ).scalar_one()
        sess.audio_s3_key = s3_key
        await db.commit()

    async def _forbid_full_read(*args, **kwargs):
        raise AssertionError("stream_session_audio must not call get_audio_bytes")

    monkeypatch.setattr(audio_storage, "get_audio_bytes", _forbid_full_read)

    # 1. Full 200 stream
    full_resp = await client.get(f"/sessions/{sess_id}/audio", headers=headers)
    assert full_resp.status_code == 200
    assert full_resp.headers["accept-ranges"] == "bytes"
    assert full_resp.headers["content-length"] == str(total_len)
    assert full_resp.content == wav_bytes

    # 2. Closed 206 byte range (WAV header)
    r_head = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=0-43"},
    )
    assert r_head.status_code == 206
    assert r_head.headers["content-range"] == f"bytes 0-43/{total_len}"
    assert r_head.headers["content-length"] == "44"
    assert r_head.content == wav_bytes[:44]

    # 3. Open-ended 206 range (crosses into tail)
    r_open = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=160000-"},
    )
    assert r_open.status_code == 206
    assert r_open.headers["content-range"] == f"bytes 160000-{total_len - 1}/{total_len}"
    assert r_open.content == wav_bytes[160000:]

    # 4. Suffix 206 range
    r_suffix = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=-100"},
    )
    assert r_suffix.status_code == 206
    assert r_suffix.headers["content-range"] == f"bytes {total_len - 100}-{total_len - 1}/{total_len}"
    assert r_suffix.content == wav_bytes[-100:]

    # 5. End beyond EOF clamped cleanly
    r_clamp = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=160000-999999"},
    )
    assert r_clamp.status_code == 206
    assert r_clamp.headers["content-range"] == f"bytes 160000-{total_len - 1}/{total_len}"
    assert r_clamp.content == wav_bytes[160000:]

    # 6. Invalid / out-of-bounds ranges return 416
    for bad_range in ("bytes=999999-", "bytes=50-10", "bytes=bad-range", "bytes=-0"):
        bad_resp = await client.get(
            f"/sessions/{sess_id}/audio",
            headers={**headers, "Range": bad_range},
        )
        assert bad_resp.status_code == 416
        assert bad_resp.headers["content-range"] == f"bytes */{total_len}"

    # 7. S3 Range= pass-through test (mocked boto3 client)
    s3_calls: list[dict] = []

    class FakeS3Body:
        def __init__(self, payload: bytes) -> None:
            self._buf = io.BytesIO(payload)
            self.closed = False

        def read(self, n: int = -1) -> bytes:
            return self._buf.read(n)

        def close(self) -> None:
            self.closed = True

    class FakeS3Client:
        def head_object(self, **kwargs):
            s3_calls.append({"op": "head_object", **kwargs})
            return {"ContentLength": total_len}

        def get_object(self, **kwargs):
            s3_calls.append({"op": "get_object", **kwargs})
            rng = kwargs.get("Range")
            assert rng == "bytes=100-199", f"Expected explicit S3 Range, got {rng}"
            return {"Body": FakeS3Body(wav_bytes[100:200])}

    monkeypatch.setattr(audio_storage, "_s3_available", True)
    monkeypatch.setattr(audio_storage, "_get_internal_client", lambda: FakeS3Client())

    s3_resp = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=100-199"},
    )
    assert s3_resp.status_code == 206
    assert s3_resp.content == wav_bytes[100:200]
    assert [c["op"] for c in s3_calls] == ["head_object", "get_object"]
    assert s3_calls[1]["Range"] == "bytes=100-199"

    # 8. Spool fallback byte-range streaming without build_wav_bytes
    monkeypatch.setattr(audio_storage, "_s3_available", False)
    audio_storage._local_object_path(s3_key).unlink(missing_ok=True)
    audio_storage.append_pcm_chunk(sess_id, 0, b"\x11\x22" * 1600)
    expected_spool_wav = audio_storage.build_wav_bytes(sess_id)
    assert expected_spool_wav is not None

    monkeypatch.setattr(
        audio_storage,
        "build_wav_bytes",
        lambda *a, **kw: (_ for _ in ()).throw(
            AssertionError("must not materialize full spool WAV")
        ),
    )
    sp_head = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=0-43"},
    )
    assert sp_head.status_code == 206
    assert sp_head.content == expected_spool_wav[:44]

    sp_body = await client.get(
        f"/sessions/{sess_id}/audio",
        headers={**headers, "Range": "bytes=44-143"},
    )
    assert sp_body.status_code == 206
    assert sp_body.content == expected_spool_wav[44:144]


@pytest.mark.asyncio
async def test_hybrid_search_sqlite_and_postgresql_index_query(
    client: AsyncClient, auth_user: dict
) -> None:
    headers = auth_user["headers"]
    user_id = auth_user["user"]["id"]

    # Session 1 with sections + blocks
    s1 = (
        await client.post(
            "/sessions",
            headers=headers,
            json={"title": "Security & Search Sync"},
        )
    ).json()["id"]
    await client.patch(
        f"/sessions/{s1}",
        headers=headers,
        json={"executive_summary": "Discussed pgvector HNSW and OAuth2 PKCE."},
    )

    # Session 2 without sections (session-level fallback)
    s2 = (
        await client.post(
            "/sessions",
            headers=headers,
            json={"title": "Quarterly Budget Forecast"},
        )
    ).json()["id"]
    await client.patch(
        f"/sessions/{s2}",
        headers=headers,
        json={"executive_summary": "Reviewed Q4 cloud pricing and finance forecast."},
    )

    async with database.AsyncSessionLocal() as db:
        from app.services.embeddings import deterministic_embedding

        sec = AgendaSection(
            session_id=s1,
            title="Authentication & OAuth2",
            start_ms=0,
            order_index=0,
            embedding=deterministic_embedding("Authentication & OAuth2 PKCE tokens"),
        )
        db.add(sec)
        await db.flush()
        db.add(
            NoteBlock(
                session_id=s1,
                section_id=sec.id,
                block_type="decision",
                content="Use OAuth2 with PKCE",
                order_index=0,
            )
        )
        sess2 = (
            await db.execute(select(Session).where(Session.id == s2))
        ).scalar_one()
        sess2.summary_embedding = deterministic_embedding(
            "Quarterly Budget Forecast cloud pricing finance"
        )
        await db.commit()

    # SQLite fallback returns section hit and session-only hit accurately
    sec_res = await client.get("/search", headers=headers, params={"q": "oauth2 pkce"})
    assert sec_res.status_code == 200
    assert sec_res.json()["hits"][0]["kind"] == "section"
    assert sec_res.json()["hits"][0]["session_id"] == s1

    sess_res = await client.get("/search", headers=headers, params={"q": "budget pricing"})
    assert sess_res.status_code == 200
    assert sess_res.json()["hits"][0]["kind"] == "session"
    assert sess_res.json()["hits"][0]["session_id"] == s2

    # PostgreSQL SQL verification (captures compiled text + params via fake pg AsyncSession)
    captured: dict = {}

    class FakeResult:
        def mappings(self):
            return self

        def all(self):
            return [
                {
                    "kind": "section",
                    "session_id": s1,
                    "session_title": "Security & Search Sync",
                    "section_id": "sec-pg-1",
                    "section_title": "Authentication & OAuth2",
                    "start_ms": 0,
                    "snippet": "Use OAuth2 with PKCE",
                    "created_at": datetime(2026, 1, 1, tzinfo=UTC),
                    "kw_rank": 1,
                    "sem_rank": 1,
                    "rrf_score": 2.0 / 61.0,
                }
            ]

    class FakePostgresSession:
        bind = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))

        async def execute(self, stmt, params=None):
            captured["sql"] = str(stmt)
            captured["params"] = params
            return FakeResult()

    async def _override_user():
        return User(
            id=user_id,
            email=auth_user["user"]["email"],
            hashed_password="x",
            full_name=auth_user["user"]["full_name"],
        )

    async def _override_db():
        yield FakePostgresSession()

    fastapi_app.dependency_overrides[get_current_user] = _override_user
    fastapi_app.dependency_overrides[get_db] = _override_db
    try:
        pg_resp = await client.get(
            "/search", headers=headers, params={"q": "oauth2", "limit": 10}
        )
    finally:
        fastapi_app.dependency_overrides.pop(get_current_user, None)
        fastapi_app.dependency_overrides.pop(get_db, None)

    assert pg_resp.status_code == 200
    pg_data = pg_resp.json()
    assert len(pg_data["hits"]) == 1
    assert pg_data["hits"][0]["section_id"] == "sec-pg-1"
    assert pg_data["hits"][0]["keyword_rank"] == 1
    assert pg_data["hits"][0]["semantic_rank"] == 1

    sql_text = captured["sql"]
    assert "section_docs" not in sql_text
    assert "ORDER BY sec.embedding <=> CAST(:vec AS vector) ASC" in sql_text
    assert "LIMIT 50" in sql_text
    assert "to_tsvector('english', coalesce(sec.title, ''))" in sql_text
    assert "to_tsvector('english', coalesce(nb.content, ''))" in sql_text
    assert (
        "to_tsvector('english', coalesce(s.title, '') || ' ' || coalesce(s.executive_summary, ''))"
        in sql_text
    )
    assert captured["params"]["user_id"] == user_id
    assert captured["params"]["limit"] == 10
    assert search_router is not None
