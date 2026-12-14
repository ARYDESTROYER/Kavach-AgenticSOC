"""The Demo inbox (Round 19 UIX SPEC 4.4).

:func:`build_demo_notifications` builds the in-app notifications every Demo recipient finds
in their inbox after Demo Mode is turned on: a system line that says what is demo data and,
when the seed holds them, an assignment, a mention and an escalation on seeded cases. Pure and
deterministic: the same seed, clock, cases and recipients give the same notifications.

Every item says what the seeded data holds (Round 19 integration review DEMO-7):

* the assignment goes only to the account that owns the open case it names ("was assigned to
  you"), dated when the owner took the case, the instant its Team activity row records. It
  follows the meaning of the Inbox's Assignments category ("A case was assigned to you"); a live
  case assignment does not itself send an Inbox item (the product writes that category when an
  AI run replaces a close and for an auto-close review disagreement). Nobody is told about a
  teammate's assignment; the seeded cases are owned by the Demo teammates, so the stock Demo has
  no assignment item;
* the mention is a real message on the case's thread (:func:`demo_mention_message`, which the
  Demo seed writes with its audit rows and activity entry before the notification goes out),
  by a teammate, naming the accounts it mentions (never its own author), on a host case when
  the seed has one (its words ask about the host). With auth off there is no account to
  mention, so there is no mention;
* the escalation is dated when the case was escalated.

Every item is in a category the product writes: no ``approval`` item (no code path emits
``NotificationCategory.APPROVAL``) and no notice of someone else's assignment. An item whose
case does not exist in the seed is left out, never a placeholder. Titles and bodies are plain text (#9); ``url`` stays ``None`` (the Inbox
opens a case by ``case_id`` and never uses ``url`` as an href).

The notifications are written into the Demo stack's own inbox only (``state.py``
``_seed_demo_inbox``), never the real inbox. Nothing here decides (#3), calls a model (#6) or
reads a log (#1).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from ..constants import (
    OPEN_CASE_STATUSES,
    USER_PREFS_DEFAULT_BUCKET,
    CaseStatus,
    EntityType,
    NotificationCategory,
)
from ..models import Case, CaseMessage, InAppNotification
from ..utils import millis_to_iso_utc

_MINUTE_MS = 60 * 1000

#: How long before ``now`` the teammate wrote the mention.
DEMO_MENTION_AGE_MS = 26 * _MINUTE_MS

DEMO_SYSTEM_TITLE = "Demo mode is on"
DEMO_SYSTEM_BODY = (
    "Agent activity is demo data; sign-ins and settings changes are real."
)
#: The mention's words on a host case, and on any other case.
DEMO_MENTION_BODY = (
    "Can you check the outbound connections on this host before we close it?"
)
DEMO_MENTION_BODY_OTHER = "Can you take a look at this one before we close it?"
#: The most accounts one message mentions (the thread route's bound).
DEMO_MENTIONS_MAX = 25
_TITLE_CUT = 80
_BODY_CUT = 140


def _status(case: Case) -> str:
    raw = getattr(case, "status", "")
    return str(getattr(raw, "value", raw) or "")


def _cut(text: str, limit: int = _TITLE_CUT) -> str:
    """``text`` on one line, cut to ``limit`` characters (an ellipsis when cut)."""
    flat = " ".join(str(text or "").split())
    if len(flat) <= limit:
        return flat
    return flat[: limit - 1].rstrip() + "…"


def _ms(value: Any, fallback_ms: int) -> int:
    """An ISO timestamp as epoch milliseconds (``fallback_ms`` when it cannot be read)."""
    if isinstance(value, str) and value.strip():
        try:
            moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=timezone.utc)
            return int(moment.timestamp() * 1000)
        except ValueError:
            pass
    return int(fallback_ms)


def _team() -> dict[str, str]:
    from .demo_generator import DEMO_SOC_ANALYSTS

    return {name.lower(): name for name in DEMO_SOC_ANALYSTS}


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


def _accounts(recipients: list[str]) -> list[str]:
    """The recipients that are accounts: every recipient but the shared no-auth bucket."""
    return [r for r in recipients if r and r != USER_PREFS_DEFAULT_BUCKET]


def _mention_author(seed: int, case: Case, team: dict[str, str]) -> str:
    """Who writes the mention on ``case``: its owner when a Demo teammate owns it, else one the
    seed chooses."""
    from .demo_generator import DEMO_SOC_ANALYSTS

    owner = team.get(str(getattr(case, "assignee", "") or "").strip().lower())
    return owner or DEMO_SOC_ANALYSTS[int(seed) % len(DEMO_SOC_ANALYSTS)]


def _is_host(case: Case) -> bool:
    entity = getattr(case, "entity", None)
    kind = getattr(entity, "type", None)
    return str(getattr(kind, "value", kind) or "") == EntityType.HOST.value


def _escalated_at(case: Case, now_millis: int) -> int:
    """When the case was escalated: its newest history move to escalated, else its creation."""
    at = None
    for entry in getattr(case, "status_history", None) or []:
        if str(getattr(entry, "to_status", "") or "") == CaseStatus.ESCALATED.value:
            at = getattr(entry, "at", None)
    created = _ms(getattr(case, "created_at", None), now_millis)
    return min(_ms(at, created) if at else created, int(now_millis))


def _plan(seed: int, now_millis: int, cases: list[Case], recipients: list[str]) -> list[dict[str, Any]]:
    """The items in build order (oldest first: the case items by when they happened, then the
    system line stamped at the enable instant), each with its per-recipient title. An item
    whose case is missing (or whose fact the seed cannot hold) is left out."""
    from .demo_generator import demo_assignment_moment

    team = _team()
    ordered = _eligible(cases)
    escalated = [c for c in ordered if _status(c) == CaseStatus.ESCALATED.value]
    accounts = _accounts(recipients)
    by_name = {r.lower(): r for r in accounts}

    def _owner(case: Case) -> str:
        """The account that owns the case, spelt as the recipient list spells it, else ``""``."""
        name = str(getattr(case, "assignee", "") or "").strip().lower()
        return by_name.get(name, "") if name else ""

    assigned = next((c for c in ordered if _status(c) in OPEN_CASE_STATUSES and _owner(c)), None)
    used = {assigned.case_id} if assigned is not None else set()
    mentioned = None
    mentioned_accounts: list[str] = []
    if accounts:
        pool = [c for c in escalated if c.case_id not in used]
        mentioned = next((c for c in pool if _is_host(c)), None) or (pool[0] if pool else None)
    if mentioned is not None:
        # Never the author's own account (the thread route drops a self-mention).
        author = _mention_author(seed, mentioned, team).lower()
        mentioned_accounts = [a for a in accounts if a.lower() != author][:DEMO_MENTIONS_MAX]
        if not mentioned_accounts:
            mentioned = None
    if mentioned is not None:
        used.add(mentioned.case_id)
    escalation = next((c for c in escalated if c.case_id not in used), None)

    items: list[dict[str, Any]] = []
    if assigned is not None:
        at = int(demo_assignment_moment(assigned, now_millis=now_millis).timestamp() * 1000)
        items.append({
            "n": 2, "category": NotificationCategory.ASSIGNMENT.value,
            "title": (lambda _r, _n=assigned.case_number: f"{_n} was assigned to you"),
            "body": _cut(assigned.title), "case": assigned, "state": "seen", "at": at,
            "to": [_owner(assigned)],
        })
    if mentioned is not None:
        message = _mention_message(seed, now_millis, mentioned, mentioned_accounts, team)
        author = message.author
        items.append({
            "n": 3, "category": NotificationCategory.MENTION.value,
            "title": (lambda _r, _a=author, _n=mentioned.case_number: f"{_a} mentioned you on {_n}"),
            "body": _cut(message.body, _BODY_CUT), "case": mentioned, "state": "unseen",
            "at": _ms(message.created_at, now_millis), "to": list(mentioned_accounts), "message": message,
        })
    if escalation is not None:
        items.append({
            "n": 4, "category": NotificationCategory.CASE_ESCALATED.value,
            "title": (lambda _r, _n=escalation.case_number: f"{_n} was escalated"),
            "body": f"The agent escalated it for an analyst: {_cut(escalation.title)}.",
            "case": escalation, "state": "unseen", "at": _escalated_at(escalation, now_millis),
            "to": list(recipients),
        })
    items.sort(key=lambda item: (int(item["at"]), int(item["n"])))
    items.append({
        "n": 1, "category": NotificationCategory.SYSTEM.value,
        "title": (lambda _r: DEMO_SYSTEM_TITLE), "body": DEMO_SYSTEM_BODY, "case": None, "state": "read",
        "at": int(now_millis), "to": list(recipients),
    })
    return items


def _mention_message(seed: int, now_millis: int, case: Case, accounts: list[str],
                     team: dict[str, str]) -> CaseMessage:
    """The teammate's thread message on ``case`` that mentions ``accounts`` (pure)."""
    author = _mention_author(seed, case, team)
    words = DEMO_MENTION_BODY if _is_host(case) else DEMO_MENTION_BODY_OTHER
    created = _ms(getattr(case, "created_at", None), now_millis)
    at = min(max(int(now_millis) - DEMO_MENTION_AGE_MS, created + _MINUTE_MS), int(now_millis))
    return CaseMessage(
        id=f"msg-demo-mention-{int(seed)}",
        case_id=case.case_id,
        author_type="human",
        author=author,
        body=" ".join([*(f"@{name}" for name in accounts), words]),
        mentions=list(accounts),
        kind="comment",
        created_at=millis_to_iso_utc(at),
    )


def demo_mention_message(seed: int, now_millis: int, cases: list[Case], recipients: list[str]) -> CaseMessage | None:
    """The thread message the mention notification is about, or None when there is no mention
    (no escalated case, or no account to mention but its author). The Demo seed writes it, with
    its audit row and activity entry, before the notifications. Pure and deterministic."""
    for item in _plan(seed, now_millis, cases, recipients):
        if item.get("message") is not None:
            return item["message"]
    return None


def build_demo_notifications(
    seed: int, now_millis: int, cases: list[Case], recipients: list[str],
) -> list[InAppNotification]:
    """The Demo inbox items for every recipient, item-major and oldest item first (the order
    one ``InboxStore.fanout`` call appends them in, so the newest, the system line, lists
    first). The mention goes only to the accounts its message mentions, the assignment only to
    the account that owns the case. Pure and deterministic."""
    out: list[InAppNotification] = []
    for item in _plan(seed, now_millis, cases, recipients):
        n = int(item["n"])
        created_at = millis_to_iso_utc(int(item["at"]))
        case = item["case"]
        read_at = created_at if item["state"] == "read" else None
        for recipient in item["to"]:
            out.append(InAppNotification(
                id=f"ntf-demo-{seed}-{n}-{recipient}",
                recipient=recipient,
                category=item["category"],
                title=item["title"](recipient),
                body=item["body"],
                case_id=case.case_id if case is not None else None,
                url=None,
                state=item["state"],
                created_at=created_at,
                read_at=read_at,
                ref=({"demo": True, "message_id": item["message"].id} if item.get("message") is not None
                     else {"demo": True} if case is not None else {}),
            ))
    return out
