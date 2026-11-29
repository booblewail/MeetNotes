from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_auth_register_login_and_me(client: AsyncClient) -> None:
    reg = await client.post(
        "/auth/register",
        json={
            "email": "bob@meetnotes.dev",
            "password": "password123",
            "full_name": "Bob Builder",
        },
    )
    assert reg.status_code == 201
    reg_data = reg.json()
    assert reg_data["user"]["email"] == "bob@meetnotes.dev"
    assert reg_data["access_token"]

    # Duplicate email returns 409
    dup = await client.post(
        "/auth/register",
        json={
            "email": "bob@meetnotes.dev",
            "password": "password123",
            "full_name": "Bob Duplicate",
        },
    )
    assert dup.status_code == 409

    # Login succeeds
    login = await client.post(
        "/auth/login",
        json={"email": "bob@meetnotes.dev", "password": "password123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    me = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert me.status_code == 200
    assert me.json()["full_name"] == "Bob Builder"

    # Update retention preference
    patch = await client.patch(
        "/auth/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"default_audio_retention": "retain_30d"},
    )
    assert patch.status_code == 200
    assert patch.json()["default_audio_retention"] == "retain_30d"


@pytest.mark.asyncio
async def test_session_crud_glossary_and_exports(
    client: AsyncClient, auth_user: dict
) -> None:
    headers = auth_user["headers"]

    # Glossary CRUD
    g_add = await client.post(
        "/glossary",
        headers=headers,
        json={"term": "pgvector", "boost": 2.5},
    )
    assert g_add.status_code == 201
    term_id = g_add.json()["id"]

    g_list = await client.get("/glossary", headers=headers)
    assert g_list.status_code == 200
    assert len(g_list.json()) == 1
    assert g_list.json()[0]["term"] == "pgvector"

    # Create session
    create = await client.post(
        "/sessions",
        headers=headers,
        json={"title": "Q4 Architecture Review"},
    )
    assert create.status_code == 201
    session_id = create.json()["id"]

    # Add manual scratchpad block (sets is_user_edited = True)
    blk = await client.post(
        f"/sessions/{session_id}/blocks",
        headers=headers,
        json={
            "block_type": "action_item",
            "content": "Share pgvector benchmark report",
            "assignee": "Alice",
            "due_date_text": "Friday",
        },
    )
    assert blk.status_code == 201
    blk_data = blk.json()
    assert blk_data["is_user_edited"] is True

    # Export Markdown, Slack, Email
    for fmt in ("markdown", "slack_recap", "followup_email"):
        exp = await client.post(
            f"/sessions/{session_id}/export",
            headers=headers,
            json={"format": fmt},
        )
        assert exp.status_code == 200
        assert "pgvector" in exp.json()["content"]

    # Delete glossary term & session
    g_del = await client.delete(f"/glossary/{term_id}", headers=headers)
    assert g_del.status_code == 204

    s_del = await client.delete(f"/sessions/{session_id}", headers=headers)
    assert s_del.status_code == 204


def test_normalize_async_database_url_for_neon_and_render() -> None:
    from app.core.database import normalize_async_database_url

    neon_pooler_url = (
        "postgresql://neondb_owner:secret%40pass@ep-cool-rain-123-pooler.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    clean_pooler, args_pooler = normalize_async_database_url(neon_pooler_url)
    assert (
        clean_pooler
        == "postgresql+asyncpg://neondb_owner:secret%40pass@ep-cool-rain-123-pooler.aws.neon.tech/neondb"
    )
    assert args_pooler == {"ssl": "require", "statement_cache_size": 0}

    neon_direct_url = (
        "postgresql://neondb_owner:secret%40pass@ep-cool-rain-123.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    clean_direct, args_direct = normalize_async_database_url(neon_direct_url)
    assert (
        clean_direct
        == "postgresql+asyncpg://neondb_owner:secret%40pass@ep-cool-rain-123.aws.neon.tech/neondb"
    )
    assert args_direct == {"ssl": "require"}

    render_url = "postgres://user:pass@dpg-xyz.oregon-postgres.render.com/meetnotes?sslmode=verify-full&application_name=api"
    clean_render, args_render = normalize_async_database_url(render_url)
    assert (
        clean_render
        == "postgresql+asyncpg://user:pass@dpg-xyz.oregon-postgres.render.com/meetnotes?application_name=api"
    )
    assert args_render == {"ssl": "require"}

    sqlite_url = "sqlite+aiosqlite:///./dev.db"
    clean_sqlite, args_sqlite = normalize_async_database_url(sqlite_url)
    assert clean_sqlite == sqlite_url
    assert args_sqlite == {"check_same_thread": False}


@pytest.mark.asyncio
async def test_neon_auth_eddsa_jwt_verification_and_jit_user_provisioning(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from types import SimpleNamespace
    from cryptography.hazmat.primitives.asymmetric import ed25519
    import jwt
    from app.core import security
    from app.core.config import settings

    priv_key = ed25519.Ed25519PrivateKey.generate()
    pub_key = priv_key.public_key()
    jwks_url = "https://ep-test.neonauth.c-2.ap-southeast-2.aws.neon.tech/neondb/auth/.well-known/jwks.json"
    base_url = "https://ep-test.neonauth.c-2.ap-southeast-2.aws.neon.tech/neondb/auth"

    monkeypatch.setattr(settings, "NEON_AUTH_JWKS_URL", jwks_url)
    monkeypatch.setattr(settings, "NEON_AUTH_BASE_URL", base_url)
    monkeypatch.setattr(
        security,
        "_get_neon_jwk_client",
        lambda url: SimpleNamespace(
            get_signing_key_from_jwt=lambda tok: SimpleNamespace(key=pub_key)
        ),
    )

    neon_user_id = "neon-user-0001-ed25519"
    token = jwt.encode(
        {
            "sub": neon_user_id,
            "email": "neon.tester@meetnotes.dev",
            "name": "Neon Tester",
            "iss": "https://ep-test.neonauth.c-2.ap-southeast-2.aws.neon.tech",
        },
        priv_key,
        algorithm="EdDSA",
        headers={"kid": "test-kid-1"},
    )
    headers = {"Authorization": f"Bearer {token}"}

    me = await client.get("/auth/me", headers=headers)
    assert me.status_code == 200
    me_data = me.json()
    assert me_data["id"] == neon_user_id
    assert me_data["email"] == "neon.tester@meetnotes.dev"
    assert me_data["full_name"] == "Neon Tester"

    sess = await client.post(
        "/sessions", headers=headers, json={"title": "Neon Auth Session"}
    )
    assert sess.status_code == 201
    assert sess.json()["title"] == "Neon Auth Session"


