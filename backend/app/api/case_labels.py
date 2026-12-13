"""Case labels for documents that name a case (Round 19 UIX SPEC 4.2).

The Knowledge page lists the resolved-case precedents by their storage identity
``resolved_case:<case_id>``; the case id is internal and random, and a precedent
document carries no time (only imports stamp ``added_at``). :func:`resolve_case_labels`
gives each such case its human label (the case number) and the instant it became
terminal, read from the case store's most recently updated closed cases.

Bounded by construction: two reads (one per terminal status) of at most ``limit``
cases each, run together under one deadline; the ``limit`` newest by ``updated_at``
(ties by ``case_id``) are kept. A timeout or an error returns ``{}`` so every label
stays ``None``: the page degrades to "Resolved case", it never fails. Older cases, and
a case closed then reopened, read no label (known limitation).

Plain text (#9): the label is a case number, never the internal id. Nothing here
writes, decides (#3), calls a model (#6) or reads a log (#1).
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Any, TypedDict

from ..constants import TERMINAL_CASE_STATUSES
from ..models import Case

logger = logging.getLogger("tlsoc.api.case_labels")

#: The newest closed cases whose labels are resolved (the size of two Cases pages).
CASE_LABEL_LIMIT = 200
#: The time the two case reads may take together, in seconds.
CASE_LABEL_DEADLINE_S = 0.3


class CaseLabel(TypedDict):
    """One case's label (its case number, or ``None``) and its closed instant (ISO)."""

    label: str | None
    closed_at: str | None


def _closed_at(case: Case) -> str | None:
    """The instant the case became terminal, by the rule of ``engine.metrics``
    (the first terminal transition in ``status_history``, else ``updated_at``), as
    ISO; ``None`` when the case is not terminal now (a reopened case)."""
    from ..engine.metrics import _resolved_dt

    try:
        moment = _resolved_dt(case)
    except Exception:  # noqa: BLE001 - one unreadable case reads no date
        return None
    if moment is None:
        return None
    return moment.isoformat().replace("+00:00", "Z")


def _label(case: Case) -> str | None:
    number = str(getattr(case, "case_number", "") or "").strip()
    return number or None


async def _newest_closed(store: Any, limit: int) -> list[Case]:
    """The ``limit`` most recently updated terminal cases (two reads, merged)."""
    pages = await asyncio.gather(*(
        store.list(status=status, sort_field="updated_at", sort_order="desc", limit=limit)
        for status in TERMINAL_CASE_STATUSES
    ))
    merged: list[Case] = []
    for page in pages:
        cases = page[0] if isinstance(page, tuple) else page
        merged.extend(cases or [])
    merged.sort(key=lambda c: (str(c.updated_at or ""), str(c.case_id)), reverse=True)
    return merged[:limit]


async def resolve_case_labels(
    store: Any,
    case_ids: set[str],
    *,
    visible: Callable[[Case], bool] | None = None,
    limit: int = CASE_LABEL_LIMIT,
    deadline_s: float = CASE_LABEL_DEADLINE_S,
) -> dict[str, CaseLabel]:
    """Labels for the ``case_ids`` among the ``limit`` most recently updated closed
    cases that ``visible`` accepts. ``{}`` on a timeout or an error (logged)."""
    if not case_ids or store is None:
        return {}
    try:
        newest = await asyncio.wait_for(_newest_closed(store, limit), timeout=deadline_s)
    except Exception as exc:  # noqa: BLE001 - a timeout or a store error labels nothing
        logger.warning("case labels: reading closed cases failed: %r", exc)
        return {}
    out: dict[str, CaseLabel] = {}
    for case in newest:
        cid = str(case.case_id)
        if cid not in case_ids or cid in out:
            continue
        if visible is not None:
            try:
                if not visible(case):
                    continue
            except Exception:  # noqa: BLE001 - fail closed for one row
                continue
        closed_at = _closed_at(case)
        if closed_at is None:
            continue  # not terminal now (reopened): no label
        out[cid] = CaseLabel(label=_label(case), closed_at=closed_at)
    return out
