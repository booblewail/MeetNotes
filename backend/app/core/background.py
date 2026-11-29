from __future__ import annotations

import asyncio
from collections.abc import Coroutine
import logging
from typing import Any, TypeVar

logger = logging.getLogger(__name__)

_T = TypeVar("_T")
BACKGROUND_TASKS: set[asyncio.Task[Any]] = set()


def create_tracked_task(
    coro: Coroutine[Any, Any, _T], *, label: str
) -> asyncio.Task[_T]:
    """Create a background task, keep a strong ref until done, and log any exception."""
    task = asyncio.create_task(coro)
    BACKGROUND_TASKS.add(task)

    def _on_done(done: asyncio.Task[_T]) -> None:
        BACKGROUND_TASKS.discard(done)
        if done.cancelled():
            return
        exc = done.exception()
        if exc is not None:
            logger.error(
                "Unhandled exception in background task %s",
                label,
                exc_info=exc,
            )

    task.add_done_callback(_on_done)
    return task
