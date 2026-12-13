"""The navigation's counts (Round 19 UIX SPEC 4.1).

* ``GET /api/nav/counts`` (``proposals:read``): the figures the Console's navigation
  rail shows beside a page name. Today one: ``approvals``, the proposals waiting for a
  decision, which is the set the Approvals page's Pending view shows (``pending`` and
  ``applying``; the store's read-time projection already reports a lapsed row as
  ``expired``, so it is not counted).

This is the navigation's count and it never writes: unlike ``GET /api/proposals`` it
does not sweep lapsed proposals (a read never writes), and it is not audited (a read).
It is Demo-aware through ``state.proposals``, as ``GET /api/proposals`` is. A store
that cannot be read answers ``{"approvals": 0}``, as the Approvals page then shows no
rows: the count degrades, it never fails with a 500.

Nothing here decides anything (#3), calls a model (#6) or reads a log (#1).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..state import AppState
from .deps import get_state, require_permission

logger = logging.getLogger("tlsoc.api.nav")

router = APIRouter(prefix="/api", tags=["navigation"])


class NavCounts(BaseModel):
    """The navigation rail's counts."""

    #: The proposals waiting for a decision (``pending`` or ``applying``).
    approvals: int = 0


@router.get("/nav/counts", response_model=NavCounts)
async def nav_counts(
    state: AppState = Depends(get_state),
    _=Depends(require_permission("proposals", "read")),
) -> NavCounts:
    """The navigation's counts. A read: it never writes and is not audited."""
    try:
        waiting = await state.proposals.list(status="pending")
    except Exception as exc:  # noqa: BLE001 - a count degrades to nothing, never a 500
        logger.warning("nav counts: reading proposals failed: %s", exc)
        waiting = []
    return NavCounts(approvals=len(waiting))
