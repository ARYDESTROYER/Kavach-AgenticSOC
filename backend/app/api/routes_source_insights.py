"""``GET /api/sources/{id}/insights`` (Round 19 SRC, sources SPEC 4.7, 4.11).

The source page's figures: volume, polls, cases, feeds with their cursors, the last
stored test, the key posture and the receiver state (:mod:`app.engine.source_insights`).
``sources:read``; the ``cases`` part needs ``cases:read`` as well and is removed after
the cache read for a viewer without it. Not audited: it reads no customer system and
writes nothing.
"""

from __future__ import annotations

import copy
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from ..engine import source_insights
from ..state import AppState
from .deps import get_state, has_permission, require_permission

router = APIRouter(prefix="/api")


@router.get("/sources/{source_id}/insights")
async def source_insights_route(
    source_id: str,
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("sources", "read")),
) -> dict[str, Any]:
    result = await source_insights.build_insights(state, source_id)
    if result is None:
        raise HTTPException(status_code=404, detail={"code": "source_not_found",
                                                     "message": "This source does not exist or was removed."})
    out = copy.deepcopy(result)
    if not await has_permission(request, "cases", "read"):
        out["cases"] = {"available": False, "reason": "no_permission"}
    return out
