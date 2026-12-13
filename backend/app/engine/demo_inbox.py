"""The Demo inbox (Round 19 UIX SPEC 4.4).

:func:`build_demo_notifications` builds the four in-app notifications every Demo
recipient finds in their inbox after Demo Mode is turned on: a system line that says
what is demo data, an assignment, a mention and an escalation on seeded cases. Pure and
deterministic: the same seed, clock, cases and recipients give the same notifications.

Only what the product sends is shown: no ``approval`` item (no code path emits
``NotificationCategory.APPROVAL``). An item whose case does not exist in the seed is
left out, never a placeholder. Titles and bodies are plain text (#9); ``url`` stays
``None`` (the Inbox opens a case by ``case_id`` and never uses ``url`` as an href).

The notifications are written into the Demo stack's own inbox only (``state.py``
``_seed_demo_inbox``), never the real inbox. Nothing here decides (#3), calls a model
(#6) or reads a log (#1).
"""

from __future__ import annotations

from typing import Any

from ..constants import OPEN_CASE_STATUSES, CaseStatus, NotificationCategory
from ..models import Case, InAppNotification
from ..utils import millis_to_iso_utc

_MINUTE_MS = 60 * 1000
_HOUR_MS = 60 * _MINUTE_MS

#: How long before ``now`` each item was created (items 1 to 4). The system line says
#: Demo mode was just turned on, so it carries the enable instant itself (age 0) and is
#: built last, listing first; the case items keep their spread of earlier times.
DEMO_INBOX_AGES_MS: tuple[int, ...] = (
    0,
    2 * _HOUR_MS + 10 * _MINUTE_MS,
    26 * _MINUTE_MS,
    4 * _MINUTE_MS,
)

DEMO_SYSTEM_TITLE = "Demo mode is on"
DEMO_SYSTEM_BODY = (
    "Agent activity is demo data; sign-ins and settings changes are real."
)
DEMO_MENTION_BODY = (
    "Can you check the outbound connections on this host before we close it?"
)
_TITLE_CUT = 80


def _status(case: Case) -> str:
    raw = getattr(case, "status", "")
    return str(getattr(raw, "value", raw) or "")


def _cut(text: str, limit: int = _TITLE_CUT) -> str:
    """``text`` on one line, cut to ``limit`` characters (an ellipsis when cut)."""
    flat = " ".join(str(text or "").split())
    if len(flat) <= limit:
        return flat
    return flat[: limit - 1].rstrip() + "…"


def _eligible(cases: list[Case]) -> list[Case]:
    """Cases with a case number that are not event activity, ordered by number."""
    out = []
    for case in cases or []:
        number = str(getattr(case, "case_number", "") or "").strip()
        if not number:
            continue
        role = getattr(case, "origin_role", None)
        if str(getattr(role, "value", role) or "") == "event":
            continue
        out.append(case)
    return sorted(out, key=lambda c: (str(c.case_number), str(c.case_id)))


def _plan(cases: list[Case]) -> list[dict[str, Any]]:
    """The four items in build order (oldest first: the case items, then the system
    line stamped at the enable instant), each without its recipient. An item whose case
    is missing is left out."""
    ordered = _eligible(cases)
    open_cases = [c for c in ordered if _status(c) in OPEN_CASE_STATUSES]
    escalated = [c for c in ordered if _status(c) == CaseStatus.ESCALATED.value]

    assigned = open_cases[0] if open_cases else None
    used = {assigned.case_id} if assigned is not None else set()
    mentioned = next((c for c in escalated if c.case_id not in used), None)
    if mentioned is not None:
        used.add(mentioned.case_id)
    escalation = next((c for c in escalated if c.case_id not in used), None)

    items: list[dict[str, Any]] = []
    if assigned is not None:
        items.append({
            "n": 2, "category": NotificationCategory.ASSIGNMENT.value,
            "title": f"{assigned.case_number} was assigned to you",
            "body": _cut(assigned.title), "case": assigned, "state": "seen",
        })
    if mentioned is not None:
        items.append({
            "n": 3, "category": NotificationCategory.MENTION.value,
            "title": f"A teammate mentioned you on {mentioned.case_number}",
            "body": DEMO_MENTION_BODY, "case": mentioned, "state": "unseen",
        })
    if escalation is not None:
        items.append({
            "n": 4, "category": NotificationCategory.CASE_ESCALATED.value,
            "title": f"{escalation.case_number} was escalated",
            "body": f"The agent escalated it for an analyst: {_cut(escalation.title)}.",
            "case": escalation, "state": "unseen",
        })
    items.append({
        "n": 1, "category": NotificationCategory.SYSTEM.value,
        "title": DEMO_SYSTEM_TITLE, "body": DEMO_SYSTEM_BODY, "case": None, "state": "read",
    })
    return items


def build_demo_notifications(
    seed: int, now_millis: int, cases: list[Case], recipients: list[str],
) -> list[InAppNotification]:
    """The Demo inbox items for every recipient, item-major and oldest item first
    (the order one ``InboxStore.fanout`` call appends them in, so the newest, the system
    line, lists first). Pure and deterministic."""
    out: list[InAppNotification] = []
    for item in _plan(cases):
        n = int(item["n"])
        created_at = millis_to_iso_utc(int(now_millis) - DEMO_INBOX_AGES_MS[n - 1])
        case = item["case"]
        read_at = created_at if item["state"] == "read" else None
        for recipient in recipients:
            out.append(InAppNotification(
                id=f"ntf-demo-{seed}-{n}-{recipient}",
                recipient=recipient,
                category=item["category"],
                title=item["title"],
                body=item["body"],
                case_id=case.case_id if case is not None else None,
                url=None,
                state=item["state"],
                created_at=created_at,
                read_at=read_at,
                ref={"demo": True} if case is not None else {},
            ))
    return out
