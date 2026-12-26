"""Round 20 (LOGS SPEC 4.3, LOGS-D3): a record's kind, from its feed's declared role.

Three kinds, one rule everywhere chat, the investigator, the rule sheet and the Logs explorer
read a record:

- ``alert``: its feed's stored entry declares the alerts role, or a push source declares
  alerts (``RawEvent.index_role == "alerts"``);
- ``event``: its feed's stored entry declares the events role, or a push source declares
  events (``RawEvent.role_declared``), or a Demo simulator renders it as telemetry
  (``simulated``);
- ``undeclared``: nothing declares it (no feed, a feed without an explicit ``role``, a push
  source without ``config.role``). Such a record is never called an alert or an event: it
  is a "record whose feed declares no role".

The truth is the same as ``RawEvent.role_declared`` (stamped in ``connectors/elastic.py``
``_tag_events`` and ``engine/ingest.py``), and the rule sheet's role reads through
:func:`record_kind_of`. Pure apart from :func:`source_kind_indices`, which reads a source's
index list (a ``_field_caps`` metadata call on the read-only client: not a log read, not
audited, not metered).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Mapping

from ..constants import RECORD_KINDS, RecordKindName

#: How each kind reads in a sentence (singular).
KIND_WORDS: dict[str, str] = {
    "alert": "alert",
    "event": "event",
    "undeclared": "record whose feed declares no role",
}
_KIND_PLURALS: dict[str, str] = {
    "alert": "alerts",
    "event": "events",
    "undeclared": "records whose feed declares no role",
}


def record_kind_of(ev: Any, *, simulated: bool = False) -> RecordKindName:
    """The kind of one record (a ``RawEvent`` or anything with ``index_role`` and
    ``role_declared``): ``alert`` when its feed or push source declares alerts; ``event`` when
    it is a Demo simulator's record (``simulated``) or its feed or push source declares the
    events role; else ``undeclared``."""
    if getattr(ev, "index_role", None) == "alerts":
        return "alert"
    if simulated or bool(getattr(ev, "role_declared", False)):
        return "event"
    return "undeclared"


def feed_record_kind(feed: Any) -> RecordKindName:
    """The kind of the records one feed (an ``IndexPattern``) holds. An ``ignore`` feed's
    records are dropped at read, so asking for its kind raises ``ValueError`` (callers skip
    ignore feeds). ``alert`` for an alerts feed; ``event`` for an events feed whose stored
    entry names its role; else ``undeclared`` (a feed's role defaults to events when unset,
    which is not a declaration)."""
    role = getattr(getattr(feed, "role", None), "value", getattr(feed, "role", None))
    role = str(role or "events")
    if role == "ignore":
        raise ValueError("an ignore feed's records are not read")
    if role == "alerts":
        return "alert"
    fields_set = getattr(feed, "model_fields_set", None) or set()
    return "event" if "role" in fields_set else "undeclared"


def push_source_kind(src: Any) -> RecordKindName:
    """The kind of a push source's records: ``alert`` when it declares alerts, ``event`` when
    it declares a role that is not alerts (``events_routing.push_role_declared``), else
    ``undeclared``."""
    if src is None:
        return "undeclared"
    from .events_routing import push_role_declared
    from .ingest import _push_source_role

    try:
        if _push_source_role(src) == "alerts":
            return "alert"
        if push_role_declared(src):
            return "event"
    except Exception:  # noqa: BLE001 - a malformed source reads undeclared
        return "undeclared"
    return "undeclared"


@dataclass(frozen=True)
class KindIndices:
    """A source's concrete indices filed by kind (an ``ignore`` feed's indices are left out)."""

    alert: tuple[str, ...] = ()
    event: tuple[str, ...] = ()
    undeclared: tuple[str, ...] = ()
    #: Wall clock (epoch milliseconds) of the index list this was built from.
    fetched_at_ms: int = 0

    def kinds(self) -> tuple[str, ...]:
        """The kinds with at least one index, in :data:`RECORD_KINDS` order."""
        return tuple(kind for kind in RECORD_KINDS if self.indices(kind))

    def indices(self, kind: str) -> tuple[str, ...]:
        if kind == "alert":
            return self.alert
        if kind == "event":
            return self.event
        if kind == "undeclared":
            return self.undeclared
        return ()

    def all_indices(self) -> tuple[str, ...]:
        return self.alert + self.event + self.undeclared

    def single_kind(self) -> str | None:
        """The one kind every index of this source holds, else ``None`` (mixed or empty)."""
        kinds = self.kinds()
        return kinds[0] if len(kinds) == 1 else None

    def kind_of_index(self, index: str) -> str | None:
        for kind in RECORD_KINDS:
            if index in self.indices(kind):
                return kind
        return None


def _wall_ms() -> int:
    return int(time.time() * 1000)


async def source_kind_indices(conn: Any, prefs: Any, source_id: str, *,
                              fresh_after_ms: int | None = None) -> KindIndices | None:
    """The data view's concrete indices filed by kind (LOGS-D26, LOGS-D27).

    The list is ``engine.log_explore._index_list`` (cached 60 seconds); each index is filed by
    ``conn._feed_for_read_index(index)`` (a data stream's backing index by its stream's feed): no
    feed reads ``undeclared``, an ``ignore`` feed is left out, else :func:`feed_record_kind`.
    When the cached list was fetched before ``fresh_after_ms`` (the read window's end, capped at
    now by the caller) or in its millisecond (I24), the list is read again first, so an index
    created after a rollover is not missed. Returns ``None`` when the list cannot be read, or
    when ``conn`` cannot file an index by feed (a push ring, a Demo simulator): the caller then
    filters rows in Python."""
    if not callable(getattr(conn, "_feed_for_read_index", None)) or getattr(conn, "_es", None) is None:
        return None
    from . import log_explore

    try:
        eff = conn._effective_prefs(prefs) if callable(getattr(conn, "_effective_prefs", None)) else prefs
        indices, fetched_at_ms = await log_explore.index_list_with_time(
            conn, eff, source_id, fresh_after_ms=fresh_after_ms)
    except Exception:  # noqa: BLE001 - an unreadable list reads None, never a guess
        return None
    if indices is None:
        return None
    filed: dict[str, list[str]] = {"alert": [], "event": [], "undeclared": []}
    for index in indices:
        feed = conn._feed_for_read_index(index)
        if feed is None:
            filed["undeclared"].append(index)
            continue
        try:
            kind = feed_record_kind(feed)
        except ValueError:
            continue
        filed[kind].append(index)
    return KindIndices(
        alert=tuple(filed["alert"]), event=tuple(filed["event"]), undeclared=tuple(filed["undeclared"]),
        fetched_at_ms=int(fetched_at_ms),
    )


def kinds_sentence(counts: Mapping[str, int]) -> str:
    """``"3 alerts and 41 events"``, ``"12 records whose feed declares no role"``, ``"no
    records"``. Kinds in :data:`RECORD_KINDS` order; a zero count is left out."""
    parts: list[str] = []
    for kind in RECORD_KINDS:
        try:
            n = int(counts.get(kind, 0) or 0)
        except (TypeError, ValueError):
            n = 0
        if n <= 0:
            continue
        word = KIND_WORDS[kind] if n == 1 else _KIND_PLURALS[kind]
        parts.append(f"{n:,} {word}")
    if not parts:
        return "no records"
    if len(parts) == 1:
        return parts[0]
    return ", ".join(parts[:-1]) + " and " + parts[-1]


def kind_label(kind: str | None) -> str:
    """The Console and table cell word for a kind: ``Alert``, ``Event`` or ``Undeclared``."""
    return {"alert": "Alert", "event": "Event", "undeclared": "Undeclared"}.get(str(kind or ""), "")


def normalise_kind_filter(value: Any) -> str | None:
    """A record kind filter as a model or a person writes it: ``alert``, ``event`` or
    ``undeclared``; ``any`` (and empty) is no filter; ``alerts``, ``alert logs``, ``events``,
    ``event logs``, ``raw logs`` and ``telemetry`` read as their kind. Anything else is
    returned unchanged for the caller's validation to refuse."""
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    text = " ".join(value.strip().lower().replace("_", " ").split())
    if text in ("", "any", "all", "both"):
        return None
    if text in ("alert", "alerts", "alert logs", "alert log", "detections", "detection"):
        return "alert"
    if text in ("event", "events", "event logs", "event log", "telemetry", "raw logs", "raw log",
                "activity"):
        return "event"
    if text in ("undeclared", "undeclared records", "records whose feed declares no role"):
        return "undeclared"
    return value


__all__ = [
    "KIND_WORDS", "KindIndices", "feed_record_kind", "kind_label", "kinds_sentence",
    "normalise_kind_filter", "push_source_kind", "record_kind_of", "source_kind_indices",
]
