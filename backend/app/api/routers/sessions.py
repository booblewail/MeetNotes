from __future__ import annotations

from datetime import UTC, datetime

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, load_only, selectinload

from app.api.deps import get_current_user
from app.api.serializers import (
    serialize_session_detail,
    serialize_session_summary,
    serialize_speaker,
)
from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.core.redis import broker
from app.models import (
    ActionItem,
    AgendaSection,
    NoteBlock,
    Session,
    SessionSpeaker,
    TranscriptSegment,
    User,
)
from app.schemas.api_schemas import (
    AudioUrlResponse,
    ExportRequest,
    ExportResponse,
    PinMomentRequest,
    RedactWindowRequest,
    SessionCreateRequest,
    SessionDetailResponse,
    SessionSummaryResponse,
    SessionUpdateRequest,
    SpeakerRenameRequest,
)
from app.schemas.ws_events import (
    MomentPinnedEvent,
    PinnedMomentPayload,
    SessionRedactedEvent,
    SessionStatusEvent,
    SpeakerPayload,
    SpeakerUpdatedEvent,
)
from app.services.consolidation import (
    enqueue_or_run_consolidation,
    export_session_content,
    persist_session_audio_from_spool,
    redact_session_window,
)
from app.services.storage import audio_storage

router = APIRouter(prefix="/sessions", tags=["sessions"])


async def _ensure_session_owned(
    session_id: str, user_id: str, db: AsyncSession
) -> None:
    result = await db.execute(
        select(Session.id).where(
            Session.id == session_id, Session.user_id == user_id
        )
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )


async def _get_owned_session(
    session_id: str,
    user_id: str,
    db: AsyncSession,
    *,
    audio_only: bool = False,
) -> Session:
    stmt = select(Session).where(
        Session.id == session_id, Session.user_id == user_id
    )
    if audio_only:
        stmt = stmt.options(
            load_only(Session.id, Session.audio_s3_key, Session.audio_expires_at)
        )
    else:
        stmt = stmt.options(defer(Session.summary_embedding))
    result = await db.execute(stmt)
    session = result.scalar_one_or_none()
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return session


async def _load_full_session(
    session_id: str, user_id: str, db: AsyncSession
) -> Session:
    result = await db.execute(
        select(Session)
        .where(Session.id == session_id, Session.user_id == user_id)
        .options(
            defer(Session.summary_embedding),
            selectinload(Session.speakers),
            selectinload(
                Session.segments.and_(TranscriptSegment.is_redacted.is_(False))
            ),
            selectinload(Session.sections).defer(AgendaSection.embedding),
            selectinload(Session.blocks),
            selectinload(Session.action_items),
        )
        .execution_options(populate_existing=True)
    )
    session = result.scalar_one_or_none()
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return session


def _parse_byte_range(range_header: str, total_len: int) -> tuple[int, int] | None:
    """Parse an HTTP Range: bytes=... header into inclusive (start, end) offsets."""
    if total_len <= 0 or not range_header.startswith("bytes="):
        return None
    spec = range_header[len("bytes=") :].split(",")[0].strip()
    if "-" not in spec:
        return None
    start_s, _, end_s = spec.partition("-")
    start_s = start_s.strip()
    end_s = end_s.strip()
    if not start_s and not end_s:
        return None
    try:
        if not start_s:
            suffix_len = int(end_s)
            if suffix_len <= 0:
                return None
            start = max(0, total_len - suffix_len)
            end = total_len - 1
            return start, end
        start = int(start_s)
        if start < 0 or start >= total_len:
            return None
        end = int(end_s) if end_s else total_len - 1
        if end < start:
            return None
        return start, min(end, total_len - 1)
    except ValueError:
        return None


@router.get("", response_model=list[SessionSummaryResponse])
async def list_sessions(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SessionSummaryResponse]:
    decision_count_sq = (
        select(func.count(NoteBlock.id))
        .where(
            NoteBlock.session_id == Session.id,
            NoteBlock.block_type == "decision",
        )
        .correlate(Session)
        .scalar_subquery()
    )
    action_count_sq = (
        select(func.count(ActionItem.id))
        .where(ActionItem.session_id == Session.id)
        .correlate(Session)
        .scalar_subquery()
    )
    result = await db.execute(
        select(
            Session,
            decision_count_sq.label("decision_count"),
            action_count_sq.label("action_item_count"),
        )
        .where(Session.user_id == current_user.id)
        .options(
            defer(Session.summary_embedding),
            defer(Session.pinned_moments),
        )
        .order_by(Session.created_at.desc(), Session.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = result.all()
    if not rows:
        return []

    session_ids = [row[0].id for row in rows]
    ranked_sections = (
        select(
            AgendaSection.session_id.label("session_id"),
            AgendaSection.title.label("title"),
            AgendaSection.order_index.label("order_index"),
            AgendaSection.start_ms.label("start_ms"),
            func.row_number()
            .over(
                partition_by=AgendaSection.session_id,
                order_by=(
                    AgendaSection.order_index.asc(),
                    AgendaSection.start_ms.asc(),
                ),
            )
            .label("rn"),
        )
        .where(AgendaSection.session_id.in_(session_ids))
        .subquery()
    )
    sec_res = await db.execute(
        select(ranked_sections.c.session_id, ranked_sections.c.title)
        .where(ranked_sections.c.rn <= 4)
        .order_by(
            ranked_sections.c.session_id,
            ranked_sections.c.order_index.asc(),
            ranked_sections.c.start_ms.asc(),
        )
    )
    previews_by_session: dict[str, list[str]] = {}
    for sid, sec_title in sec_res.all():
        previews_by_session.setdefault(sid, []).append(sec_title)

    return [
        serialize_session_summary(
            sess,
            agenda_preview=previews_by_session.get(sess.id, []),
            decision_count=int(decision_cnt or 0),
            action_item_count=int(action_cnt or 0),
        )
        for sess, decision_cnt, action_cnt in rows
    ]


@router.post(
    "", response_model=SessionDetailResponse, status_code=status.HTTP_201_CREATED
)
async def create_session(
    payload: SessionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SessionDetailResponse:
    session = Session(
        user_id=current_user.id,
        title=payload.title.strip() or "Untitled Meeting",
        status="created",
        audio_retention=payload.audio_retention or current_user.default_audio_retention,
        pinned_moments=[],
    )
    db.add(session)
    await db.commit()
    loaded = await _load_full_session(session.id, current_user.id, db)
    return serialize_session_detail(loaded)


@router.get("/{session_id}", response_model=SessionDetailResponse)
async def get_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SessionDetailResponse:
    session = await _load_full_session(session_id, current_user.id, db)
    return serialize_session_detail(session)


@router.patch("/{session_id}", response_model=SessionDetailResponse)
async def update_session(
    session_id: str,
    payload: SessionUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SessionDetailResponse:
    session = await _get_owned_session(session_id, current_user.id, db)
    if payload.title is not None:
        session.title = payload.title.strip() or session.title
    if payload.executive_summary is not None:
        session.executive_summary = payload.executive_summary
    if payload.audio_retention is not None:
        session.audio_retention = payload.audio_retention
    await db.commit()
    loaded = await _load_full_session(session_id, current_user.id, db)
    return serialize_session_detail(loaded)


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    session = await _get_owned_session(
        session_id, current_user.id, db, audio_only=True
    )
    s3_key = session.audio_s3_key
    await db.delete(session)
    await db.commit()
    if s3_key:
        await audio_storage.delete_object(s3_key)
    audio_storage.delete_spool_file(session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch(
    "/{session_id}/speakers/{speaker_id}", response_model=SpeakerPayload
)
async def rename_speaker(
    session_id: str,
    speaker_id: str,
    payload: SpeakerRenameRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SpeakerPayload:
    await _ensure_session_owned(session_id, current_user.id, db)
    res = await db.execute(
        select(SessionSpeaker).where(
            SessionSpeaker.id == speaker_id,
            SessionSpeaker.session_id == session_id,
        )
    )
    speaker = res.scalar_one_or_none()
    if speaker is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Speaker not found"
        )
    speaker.display_name = payload.display_name.strip()
    await db.commit()
    await db.refresh(speaker)
    speaker_dto = serialize_speaker(speaker)
    await broker.publish_session_event(
        session_id,
        SpeakerUpdatedEvent(session_id=session_id, speaker=speaker_dto).model_dump(),
    )
    return speaker_dto


@router.post("/{session_id}/pin-moment", response_model=PinnedMomentPayload)
async def pin_moment(
    session_id: str,
    payload: PinMomentRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PinnedMomentPayload:
    session = await _get_owned_session(session_id, current_user.id, db)
    moment = PinnedMomentPayload(
        offset_ms=payload.offset_ms,
        label=payload.label.strip() if payload.label else None,
        created_at=datetime.now(UTC).isoformat(),
    )
    moments = list(session.pinned_moments or [])
    moments.append(moment.model_dump())
    session.pinned_moments = moments
    await db.commit()
    await broker.publish_session_event(
        session_id,
        MomentPinnedEvent(session_id=session_id, moment=moment).model_dump(),
    )
    return moment


@router.post("/{session_id}/redact-window", response_model=SessionRedactedEvent)
async def redact_window(
    session_id: str,
    payload: RedactWindowRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SessionRedactedEvent:
    await _ensure_session_owned(session_id, current_user.id, db)
    event = await redact_session_window(
        db=db,
        session_id=session_id,
        window_ms=payload.window_ms,
        current_offset_ms=payload.current_offset_ms,
    )
    await broker.publish_session_event(session_id, event.model_dump())
    return event


@router.post("/{session_id}/stop", response_model=SessionDetailResponse)
async def stop_session(
    session_id: str,
    run_inline: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SessionDetailResponse:
    session = await _get_owned_session(session_id, current_user.id, db)
    if session.status in ("created", "recording", "paused"):
        session.status = "processing"
        await persist_session_audio_from_spool(db, session)
        await db.commit()
        await broker.publish_session_event(
            session_id,
            SessionStatusEvent(
                session_id=session_id,
                status="processing",
                duration_ms=session.duration_ms,
            ).model_dump(),
        )
        await enqueue_or_run_consolidation(session_id, run_inline=run_inline)
    loaded = await _load_full_session(session_id, current_user.id, db)
    return serialize_session_detail(loaded)


@router.get("/{session_id}/audio-url", response_model=AudioUrlResponse)
async def get_session_audio_url(
    session_id: str,
    request: Request,
    token: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AudioUrlResponse:
    session = await _get_owned_session(
        session_id, current_user.id, db, audio_only=True
    )
    if not session.audio_s3_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Audio is not stored for this session",
        )
    if session.audio_expires_at and session.audio_expires_at < datetime.now(UTC):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Audio retention period has expired",
        )
    auth_header = request.headers.get("authorization", "")
    raw_token = token or (
        auth_header.removeprefix("Bearer ").strip()
        if auth_header.startswith("Bearer ")
        else ""
    )
    base_url = str(request.base_url).rstrip("/")
    stream_url = f"{base_url}/sessions/{session_id}/audio?token={raw_token}"
    presigned = await audio_storage.generate_presigned_get_url(session.audio_s3_key)
    return AudioUrlResponse(
        url=presigned or stream_url,
        stream_url=stream_url,
        expires_at=session.audio_expires_at,
    )


@router.get("/{session_id}/audio")
async def stream_session_audio(
    session_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    session = await _get_owned_session(
        session_id, current_user.id, db, audio_only=True
    )
    if not session.audio_s3_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Audio is not stored for this session",
        )
    total_len = await audio_storage.get_audio_size(session.audio_s3_key, session_id)
    if total_len is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found"
        )

    range_header = request.headers.get("range")
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Type": "audio/wav",
        "Cache-Control": "private, max-age=300",
    }

    is_range = bool(range_header and range_header.startswith("bytes="))
    if is_range:
        assert range_header is not None
        parsed = _parse_byte_range(range_header, total_len)
        if parsed is None:
            return Response(
                status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
                headers={"Content-Range": f"bytes */{total_len}"},
            )
        start, end = parsed
        headers["Content-Range"] = f"bytes {start}-{end}/{total_len}"
        headers["Content-Length"] = str(end - start + 1)
    else:
        start = 0
        end = total_len - 1
        headers["Content-Length"] = str(total_len)

    stream = await audio_storage.open_audio_range(
        session.audio_s3_key,
        start=start,
        end=end,
        session_id=session_id,
        use_range_header=is_range,
    )
    if stream is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found"
        )

    return StreamingResponse(
        stream,
        status_code=status.HTTP_206_PARTIAL_CONTENT if is_range else status.HTTP_200_OK,
        headers=headers,
        media_type="audio/wav",
    )


@router.post(
    "/{session_id}/export",
    response_model=ExportResponse,
    dependencies=[rate_limit("session_export", max_requests=20)],
)
async def export_session(
    session_id: str,
    payload: ExportRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ExportResponse:
    session = await _load_full_session(session_id, current_user.id, db)
    return await export_session_content(session, payload.format)
