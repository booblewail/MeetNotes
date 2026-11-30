from __future__ import annotations

from httpx import AsyncClient
import pytest

from app.main import _scrub_text


@pytest.mark.asyncio
async def test_health_and_readiness_with_request_id(client: AsyncClient) -> None:
    health = await client.get("/health", headers={"X-Request-ID": "req-smoke-42"})
    assert health.status_code == 200
    assert health.headers["x-request-id"] == "req-smoke-42"

    data = health.json()
    assert data["status"] == "ok"
    assert data["app"] == "MeetNotes"
    assert data["stt_mode"] in {"mock", "deepgram"}
    assert data["llm_mode"] in {"mock", "gemini"}
    assert isinstance(data["version"], str) and data["version"]
    assert isinstance(data["uptime_seconds"], (int, float))
    assert data["monitoring"] in {"sentry", "structured_logs"}

    ready = await client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.headers.get("x-request-id")
    ready_json = ready.json()
    assert ready_json["status"] == "ready"
    assert ready_json["database"] == "ok"
    assert ready_json["redis_mode"] in {"memory", "redis"}


def test_backend_telemetry_scrubs_tokens() -> None:
    cleaned = _scrub_text(
        "GET /ws/sessions/1?token=eyJsecret&v=1 Authorization=Bearer my.jwt.tok"
    )
    assert "eyJsecret" not in cleaned
    assert "my.jwt.tok" not in cleaned
    assert "?token=[redacted]" in cleaned
    assert "Bearer [redacted-token]" in cleaned
