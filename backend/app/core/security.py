import asyncio
from datetime import UTC, datetime, timedelta
import logging
from typing import Any
from urllib.parse import urlsplit

import bcrypt
import jwt

from app.core.config import settings

logger = logging.getLogger(__name__)

_JWK_CLIENTS: dict[str, jwt.PyJWKClient] = {}


def _get_neon_jwk_client(jwks_url: str) -> jwt.PyJWKClient:
    client = _JWK_CLIENTS.get(jwks_url)
    if client is None:
        client = jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
        _JWK_CLIENTS[jwks_url] = client
    return client


def hash_password(password: str) -> str:
    """Hash a plain-text password using bcrypt directly (no passlib)."""
    pw_bytes = password.encode("utf-8")[:72]
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pw_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plain-text password against a stored bcrypt hash."""
    pw_bytes = plain_password.encode("utf-8")[:72]
    try:
        return bcrypt.checkpw(pw_bytes, hashed_password.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(
    subject: str,
    expires_delta: timedelta | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = datetime.now(UTC)
    expire = now + (
        expires_delta or timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    )
    payload: dict[str, Any] = {
        "sub": subject,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(
        payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM
    )


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        return jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.PyJWTError:
        return None


async def decode_neon_auth_token(token: str) -> dict[str, Any] | None:
    """Verify a Neon Auth (Managed Better Auth) EdDSA/asymmetric JWT using JWKS."""
    jwks_url = (settings.NEON_AUTH_JWKS_URL or "").strip()
    if not jwks_url:
        return None

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        return None

    if (header.get("alg") or "").upper() == "HS256":
        return None

    try:
        jwk_client = _get_neon_jwk_client(jwks_url)
        signing_key = await asyncio.to_thread(
            jwk_client.get_signing_key_from_jwt, token
        )
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["EdDSA", "RS256", "ES256"],
            options={"verify_aud": False},
        )
    except Exception as exc:
        logger.debug("Neon Auth token verification failed: %s", exc)
        return None

    base_url = (settings.NEON_AUTH_BASE_URL or "").strip()
    iss = payload.get("iss")
    if base_url and isinstance(iss, str) and iss:
        parts = urlsplit(base_url)
        expected_origin = f"{parts.scheme}://{parts.netloc}"
        if iss != expected_origin and not iss.startswith(base_url.rstrip("/")):
            logger.debug("Neon Auth token issuer mismatch: %s", iss)
            return None

    return payload
