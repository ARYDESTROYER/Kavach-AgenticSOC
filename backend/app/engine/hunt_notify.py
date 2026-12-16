"""The daily event review's notices (Round 20, HUNT SPEC 4.9.2, HUNT-D16).

In-app (``NotificationCategory.HUNT_REPORT``), built only from counts, dates, the zone and
code-built sentences, never a log value (#7, #9):

* a run's end goes to its owner (scheduled) or its actor (manual), unless that person has
  explicitly muted the category, and to every other holder of ``hunts:read`` whose category
  entry is explicitly enabled (an absent entry is off for them: the dispatcher's default-on
  rule is not used for them);
* a pause goes to the holders of ``hunts:manage`` (a frozen audience of at most 200).

The organisation channels (email, Slack, Teams, Telegram, webhook) get the same line and a
link through ``NotificationService.dispatch_daily_review`` when
``notifications.triggers.on_daily_review`` is on. Nothing here can fail a run: every notice
is best effort.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from typing import Any

from ..constants import NotificationCategory

logger = logging.getLogger("tlsoc.engine.hunt_notify")

CATEGORY = NotificationCategory.HUNT_REPORT.value
#: The most managers a pause notice reaches (the Batch audience bound).
MAX_AUDIENCE = 200
SUCCEEDED = "Daily event review of {date} ({zone}): {n} {leads}, {m} data {problems}."
PARTIAL = "Daily event review of {date} ({zone}) finished with gaps: {what} could not be read. {n} {leads}."
FAILED = "Daily event review of {date} ({zone}) did not finish: {sentence}"
TITLE = "Daily event review"


def _plural(n: int, one: str, many: str) -> str:
    return one if int(n) == 1 else many


def run_line(summary: Mapping[str, Any], *, sentence: str = "", gap: str = "") -> str:
    """The one-line notice of a finished run (counts, the reviewed date and the zone only)."""
    date = str(summary.get("reviewed_date") or "")
    zone = str(summary.get("zone") or "UTC")
    leads = int(summary.get("leads") or 0)
    problems = int(summary.get("data_problems") or 0)
    state = str(summary.get("state") or "")
    if state == "succeeded":
        return SUCCEEDED.format(date=date, zone=zone, n=leads, leads=_plural(leads, "lead", "leads"), m=problems,
                                problems=_plural(problems, "problem", "problems"))
    if state == "partial":
        return PARTIAL.format(date=date, zone=zone, what=gap or "a source or a method", n=leads,
                              leads=_plural(leads, "lead", "leads"))
    return FAILED.format(date=date, zone=zone, sentence=sentence or "The run did not finish.")


async def _users(state: Any) -> list[Any]:
    store = getattr(state, "users", None)
    if store is None:
        return []
    try:
        return [u for u in await store.list() if getattr(u, "active", True) and getattr(u, "username", "")]
    except Exception:  # noqa: BLE001
        return []


async def _matrix(state: Any) -> Any:
    """The permission matrix with role-based access on, once per notice: the settings' custom
    roles merged with the stored custom-roles document, as the owner check and the Batch
    audience resolve it (``None`` with access off; the settings' roles alone when the stored
    document cannot be read)."""
    rbac = getattr(getattr(state, "prefs", None), "rbac", None)
    if not bool(getattr(rbac, "enabled", False)):
        return None
    from ..constants import CUSTOM_ROLES_KEY, CUSTOM_ROLES_NS
    from ..models import CustomRole
    from ..rbac.policy import resolve_matrix

    existing = list(getattr(rbac, "custom_roles", []) or [])
    stored: list[Any] = []
    try:
        getter = getattr(state.kv, "get_strict", None) or state.kv.get
        doc = await getter(CUSTOM_ROLES_NS, CUSTOM_ROLES_KEY)
        raw = ((doc if isinstance(doc, dict) else {}).get("roles", {}) or {}).get("default", [])
        stored = [CustomRole.model_validate(row) for row in raw or []]
    except Exception as exc:  # noqa: BLE001 - the settings' roles still resolve
        logger.debug("custom roles not read for a hunt notice: %s", type(exc).__name__)
    seen = {str((r.get("name") if isinstance(r, dict) else "") or "").lower() for r in existing}
    merged = existing + [r.model_dump(mode="json") for r in stored if r.name.lower() not in seen]
    return resolve_matrix(rbac.model_copy(update={"custom_roles": merged}))


def _holds(user: Any, resource: str, action: str, floor: Iterable[str], matrix: Any) -> bool:
    """Whether ``user`` holds ``resource:action`` (``matrix`` from :func:`_matrix` with access
    on, the role floor with it off)."""
    role = str(getattr(getattr(user, "role", ""), "value", getattr(user, "role", "")) or "")
    if matrix is None:
        return role in set(floor)
    try:
        from ..rbac.policy import can_for_roles

        assigned = [str(v) for v in ((getattr(user, "prefs", None) or {}).get("custom_roles") or [])]
        return bool(can_for_roles(role, assigned, resource, action, matrix=matrix))
    except Exception:  # noqa: BLE001 - an unreadable matrix grants nothing
        return False


async def _category_entry(state: Any, username: str) -> dict[str, Any] | None:
    prefs = getattr(state, "notif_prefs", None)
    if prefs is None:
        return None
    try:
        pref = await prefs.get(username)
    except Exception:  # noqa: BLE001
        return None
    entry = (getattr(pref, "categories", {}) or {}).get(CATEGORY)
    return entry if isinstance(entry, dict) else None


async def recipients(state: Any, *, principal: str) -> list[str]:
    """Who gets a run's notice: ``principal`` (the owner or the actor) unless muted, and
    every holder of ``hunts:read`` who explicitly turned the category on."""
    from .hunt_schedule import READ_FLOOR

    out: list[str] = []
    auth = getattr(state, "auth", None)
    auth_on = bool(auth is not None and getattr(auth, "is_enabled", False))
    if principal or not auth_on:
        # With sign-in off every caller is the one anonymous inbox ("").
        entry = await _category_entry(state, principal)
        if not (entry is not None and entry.get("enabled") is False):
            out.append(principal)
        if not auth_on:
            return out
    matrix = await _matrix(state)
    for user in await _users(state):
        name = str(user.username)
        if name.lower() == principal.lower():
            continue
        entry = await _category_entry(state, name)
        if entry is None or entry.get("enabled") is not True:
            continue
        if _holds(user, "hunts", "read", READ_FLOOR, matrix):
            out.append(name)
    return out[:MAX_AUDIENCE]


async def _deliver(state: Any, names: Iterable[str], *, title: str, body: str, url: str, ref: dict[str, Any],
                   severity: str | None = None) -> int:
    from ..models import InAppNotification

    inbox = getattr(state, "real_inbox", None)
    if inbox is None:
        return 0
    delivered = 0
    for name in names:
        try:
            await inbox.append(InAppNotification(recipient=name, category=CATEGORY, title=title, body=body[:600],
                                                 url=url, ref=dict(ref), severity=severity))
            delivered += 1
        except Exception as exc:  # noqa: BLE001 - one recipient never blocks the rest
            logger.debug("hunt notice for one recipient not delivered: %s", type(exc).__name__)
    return delivered


async def notify_run(state: Any, summary: Mapping[str, Any], *, principal: str, sentence: str = "",
                     gap: str = "", scheduled: bool) -> int:
    """The in-app notice of a finished run, then (scheduled runs) the channel line."""
    line = run_line(summary, sentence=sentence, gap=gap)
    run_id = str(summary.get("run_id") or "")
    url = f"#/hunts?run={run_id}"
    names = await recipients(state, principal=principal)
    severity = "error" if summary.get("state") == "failed" else None
    count = await _deliver(state, names, title=TITLE, body=line, url=url, ref={"run_id": run_id}, severity=severity)
    if scheduled:
        service = getattr(state, "notifications", None)
        dispatch = getattr(service, "dispatch_daily_review", None)
        if callable(dispatch):
            try:
                await dispatch({**dict(summary), "line": line, "url": url})
            except Exception as exc:  # noqa: BLE001
                logger.warning("daily review channel notice not sent: %s", type(exc).__name__)
    return count


async def notify_paused(state: Any, sentence: str) -> int:
    """The pause notice to the holders of ``hunts:manage`` (at most 200)."""
    from .hunt_schedule import MANAGE_FLOOR

    matrix = await _matrix(state)
    names = [str(u.username) for u in await _users(state) if _holds(u, "hunts", "manage", MANAGE_FLOOR, matrix)]
    return await _deliver(state, names[:MAX_AUDIENCE], title=TITLE, body=sentence, url="#/hunts?tab=schedule",
                          ref={"schedule": "paused"}, severity="warning")


__all__ = ["CATEGORY", "MAX_AUDIENCE", "TITLE", "notify_paused", "notify_run", "recipients", "run_line"]
