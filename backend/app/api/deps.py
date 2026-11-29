from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime
import time

from fastapi import Depends, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import decode_access_token, decode_neon_auth_token
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False)

_USER_CACHE_MAX = 1024
_USER_CACHE_TTL_SECONDS = 60.0


@dataclass(frozen=True, slots=True)
class _CachedUser:
    id: str
    email: str
    full_name: str
    default_audio_retention: str
    created_at: datetime
    cached_at: float

    def to_user(self) -> User:
        return User(
            id=self.id,
            email=self.email,
            hashed_password="",
            full_name=self.full_name,
            default_audio_retention=self.default_audio_retention,
            created_at=self.created_at,
        )


_USER_CACHE: OrderedDict[str, _CachedUser] = OrderedDict()


def clear_user_cache() -> None:
    """Clear the bounded in-memory user lookup cache."""
    _USER_CACHE.clear()


def invalidate_user_cache(user_id: str) -> None:
    """Evict cached entries for `user_id` (and any alias key pointing to it)."""
    _USER_CACHE.pop(user_id, None)
    stale_keys = [key for key, entry in _USER_CACHE.items() if entry.id == user_id]
    for key in stale_keys:
        _USER_CACHE.pop(key, None)


def _get_cached_user(user_id: str) -> User | None:
    entry = _USER_CACHE.get(user_id)
    if entry is None:
        return None
    if time.monotonic() - entry.cached_at > _USER_CACHE_TTL_SECONDS:
        _USER_CACHE.pop(user_id, None)
        return None
    _USER_CACHE.move_to_end(user_id)
    return entry.to_user()


def _put_cached_user(cache_key: str, user: User) -> None:
    _USER_CACHE[cache_key] = _CachedUser(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        default_audio_retention=user.default_audio_retention,
        created_at=user.created_at,
        cached_at=time.monotonic(),
    )
    _USER_CACHE.move_to_end(cache_key)
    while len(_USER_CACHE) > _USER_CACHE_MAX:
        _USER_CACHE.popitem(last=False)


async def _get_or_provision_neon_user(
    payload: dict, db: AsyncSession
) -> User | None:
    sub = payload.get("sub")
    if not sub:
        return None
    user_id = str(sub).strip()[:36]

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is not None:
        return user

    raw_email = payload.get("email")
    email_norm = (
        str(raw_email).strip().lower()[:255]
        if raw_email
        else f"{user_id}@neon-auth.local"
    )
    by_email = await db.execute(select(User).where(User.email == email_norm))
    user = by_email.scalar_one_or_none()
    if user is not None:
        return user

    raw_name = payload.get("name")
    full_name = (
        str(raw_name).strip()[:120]
        if raw_name and str(raw_name).strip()
        else email_norm.split("@")[0][:120]
    )

    user = User(
        id=user_id,
        email=email_norm,
        hashed_password="!neon-auth-managed!",
        full_name=full_name or "MeetNotes User",
    )
    db.add(user)
    try:
        await db.commit()
        await db.refresh(user)
        return user
    except IntegrityError:
        await db.rollback()
        retry = await db.execute(
            select(User).where((User.id == user_id) | (User.email == email_norm))
        )
        return retry.scalar_one_or_none()


async def _resolve_user_from_token(token: str, db: AsyncSession) -> User | None:
    neon_payload = await decode_neon_auth_token(token)
    if neon_payload and neon_payload.get("sub"):
        lookup_id = str(neon_payload["sub"]).strip()[:36]
        if not lookup_id:
            return None
        cached = _get_cached_user(lookup_id)
        if cached is not None:
            return cached
        user = await _get_or_provision_neon_user(neon_payload, db)
        if user is not None:
            _put_cached_user(lookup_id, user)
            if user.id != lookup_id:
                _put_cached_user(user.id, user)
        return user

    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        return None
    user_id = str(payload["sub"])
    cached = _get_cached_user(user_id)
    if cached is not None:
        return cached
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is not None:
        _put_cached_user(user_id, user)
    return user


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    token_query: str | None = Query(default=None, alias="token"),
    db: AsyncSession = Depends(get_db),
) -> User:
    raw_token = credentials.credentials if credentials else token_query
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
        )
    user = await _resolve_user_from_token(raw_token, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
        )
    return user


async def get_current_user_ws(token: str | None, db: AsyncSession) -> User | None:
    if not token:
        return None
    return await _resolve_user_from_token(token, db)
