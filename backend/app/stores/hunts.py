"""The daily event review's documents (Round 20 HUNT, HUNT SPEC 4.8, HUNT-D41).

Storage (the zero-migration KV pattern of ``stores/source_tests.py``; no new index or
table, #12): ONE namespace, ``hunts`` (:data:`~app.constants.HUNTS_NS`). Each document is
``{"schema": 1, "hunt_store": "hunts", "<field>": "<canonical JSON>", "_rev": n}`` with ONE
opaque JSON string field, so a log value never becomes a field name of the config index
(the eight fields are mapped stored and never indexed, ``es/indices.py``).

| Key | Field | Holds | Bound |
|---|---|---|---|
| ``schedule`` | ``hunt_schedule_json`` | state, owner, generation, salt, active run, manual-run counter, the day ring | 120 days, 64 KiB |
| ``r-<run_id>`` | ``hunt_report_json`` | the report core (header, scope, plan, slots, leads) | 256 KiB after trimming |
| ``x-<run_id>`` | ``hunt_report_detail_json`` | the report detail (queries, random review, telemetry) | 256 KiB after trimming |
| ``index`` | ``hunt_index_json`` | report summaries, newest first, and the runs the trim dropped whose documents are still to purge | 90 days, 200 rows, 96 KiB |
| ``lead_index`` | ``hunt_lead_index_json`` | ``{lead_key: [first_day, last_day, count, method_bits]}`` | 5,000 keys, 256 KiB |
| ``l-<reviewed_date>`` | ``hunt_leads_json`` | the compact lead rows of that reviewed date | 160 rows, 160 KiB |
| ``m-<YYYY-MM>`` | ``hunt_metrics_json`` | per reviewed date: method counts, reads, cost, seconds, outcomes | 64 KiB, 4 months |
| ``suppressions`` | ``hunt_suppressions_json`` | the suppressions | 500, 256 KiB |

The lead index, the lead day documents and the metrics months also hold ``applied_runs``, the
newest :data:`APPLIED_RUNS` run ids whose finalize step each holds: a ``hunt_run`` job resumed
after a restart repeats finalize's steps, and a run a document already holds changes nothing
(``engine/hunt_run.py``, HUNT-D43).

Writes are strict compare-and-set (``put_if_strict``, four retries) under a per-key lock;
reads go through ``get_strict`` and never a process cache (the schedule decides claims).
The KV has no delete: a removed document is blanked. Every document is cut to its bound
before it is written (:func:`fit`): the two report documents by the trimming orders of
HUNT SPEC 4.8, the others by a final cut that drops their oldest entries. The store is
built over the REAL KV: the review never runs on the Demo stack (Demo reports are in
memory, ``engine/demo_hunts.py``).
"""

from __future__ import annotations

import asyncio
import copy
import json
import weakref
from collections.abc import Callable, Mapping
from datetime import date, timedelta
from typing import Any

from ..constants import HUNTS_NS

STORE_TAG_FIELD = "hunt_store"
SCHEMA = 1
CAS_RETRIES = 4

SCHEDULE_KEY = "schedule"
INDEX_KEY = "index"
LEAD_INDEX_KEY = "lead_index"
SUPPRESSIONS_KEY = "suppressions"
REPORT_PREFIX = "r-"
DETAIL_PREFIX = "x-"
LEADS_PREFIX = "l-"
METRICS_PREFIX = "m-"

#: The opaque JSON field of each document kind (the config mapping's eight properties).
FIELDS: dict[str, str] = {
    "schedule": "hunt_schedule_json",
    "report": "hunt_report_json",
    "detail": "hunt_report_detail_json",
    "index": "hunt_index_json",
    "lead_index": "hunt_lead_index_json",
    "leads": "hunt_leads_json",
    "metrics": "hunt_metrics_json",
    "suppressions": "hunt_suppressions_json",
}
JSON_FIELDS: tuple[str, ...] = tuple(FIELDS.values())

KIB = 1024
#: Byte bounds of the stored canonical JSON (UTF-8), per document kind.
BOUNDS: dict[str, int] = {
    "schedule": 64 * KIB,
    "report": 256 * KIB,
    "detail": 256 * KIB,
    "index": 96 * KIB,
    "lead_index": 256 * KIB,
    "leads": 160 * KIB,
    "metrics": 64 * KIB,
    "suppressions": 256 * KIB,
}
MAX_DAY_RECORDS = 120
INDEX_DAYS = 90
INDEX_ROWS = 200
#: Runs the index trim dropped whose report, lead day and metrics documents are still to be
#: purged (INT-R5): held in the index, newest first, at most this many.
EXPIRED_MAX = 200
#: Expired runs purged per :meth:`HuntStore.purge_expired` call (the rest wait for the next).
PURGE_PER_CALL = 40
#: Metrics months older than the kept window that each purge looks for (a bounded sweep).
METRICS_SWEEP_MONTHS = 12
LEAD_INDEX_KEYS = 5_000
LEADS_PER_DAY = 160
METRICS_MONTHS = 4
METRICS_METHODS = 16
MAX_SUPPRESSIONS = 500
#: Run ids a lead index, lead day or metrics month document keeps in ``applied_runs`` (the
#: newest last). One run is active at a time, so a run that resumes is always the newest.
APPLIED_RUNS = 16
#: The report core's and detail's trimming step names (``HuntReport.trimmed``), in order.
CORE_STEPS: tuple[str, ...] = ("score_details", "ai_notes", "event_refs", "missing_fields", "last_resort")
DETAIL_STEPS: tuple[str, ...] = ("query_texts", "candidates", "telemetry", "strata", "last_resort")
#: Free-text keys the last resort halves (never an id, a date, a key or an enum).
_FREE_TEXT_KEYS = frozenset({
    "name", "label", "labels", "value", "detail", "text", "actor", "behavior", "location", "evidence",
    "sentence", "grammar", "dataset", "outcome_text", "paused_sentence", "reason_text",
})
#: ``{id(kv): (a weak reference to the KV, a weak reference to its store)}`` (I73). The KV
#: holds its store in an attribute, one cycle the collector frees with the KV, so the
#: registry never keeps a KV, or what it holds, alive: a ``weakref.finalize`` on the KV
#: removes its entry, and a lookup checks the entry is this KV's, not a dead one's.
_STORES: dict[int, tuple[Any, Any]] = {}


class HuntStoreUnavailable(RuntimeError):
    """The ``hunts`` store could not be read or written (``503 hunt_store_unavailable``)."""


def report_key(run_id: str) -> str:
    return REPORT_PREFIX + str(run_id)


def detail_key(run_id: str) -> str:
    return DETAIL_PREFIX + str(run_id)


def leads_key(reviewed_date: str) -> str:
    return LEADS_PREFIX + str(reviewed_date)


def metrics_key(month: str) -> str:
    return METRICS_PREFIX + str(month)


def kind_of_key(key: str) -> str:
    """The document kind of a store key (``schedule``, ``report``, ...)."""
    if key in (SCHEDULE_KEY, INDEX_KEY, LEAD_INDEX_KEY, SUPPRESSIONS_KEY):
        return key
    for prefix, kind in ((REPORT_PREFIX, "report"), (DETAIL_PREFIX, "detail"), (LEADS_PREFIX, "leads"),
                         (METRICS_PREFIX, "metrics")):
        if key.startswith(prefix):
            return kind
    raise ValueError(f"not a hunts store key: {key!r}")


def canonical(payload: Any) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def size_of(payload: Any) -> int:
    """Bytes of ``payload``'s stored canonical JSON (UTF-8)."""
    return len(canonical(payload).encode("utf-8"))


def _rev(doc: Mapping[str, Any] | None) -> int:
    try:
        return max(0, int((doc or {}).get("_rev", 0)))
    except (TypeError, ValueError):
        return 0


def day_number(text: str) -> int:
    """Days since 1970-01-01 of an ISO date (the lead index's day form)."""
    return (date.fromisoformat(str(text)[:10]) - date(1970, 1, 1)).days


def day_text(number: int) -> str:
    return (date(1970, 1, 1) + timedelta(days=int(number))).isoformat()


def applied_runs(payload: Mapping[str, Any]) -> list[str]:
    """The run ids a document holds the finalize step of (``applied_runs``), the newest
    :data:`APPLIED_RUNS`, oldest first."""
    raw = payload.get("applied_runs") if isinstance(payload, Mapping) else None
    return [str(r) for r in raw or [] if isinstance(r, str) and r][-APPLIED_RUNS:]


def _trim_applied(out: dict[str, Any]) -> None:
    if "applied_runs" in out:
        out["applied_runs"] = applied_runs(out)


# --------------------------------------------------------------------------- #
# Fitting each document to its bound
# --------------------------------------------------------------------------- #
def _halve_free_text(node: Any, key: str | None = None) -> Any:
    """Every free-text string (by its key) cut to half its length (at least 8 characters)."""
    if isinstance(node, dict):
        return {k: _halve_free_text(v, k) for k, v in node.items()}
    if isinstance(node, list):
        return [_halve_free_text(v, key) for v in node]
    if isinstance(node, str) and key in _FREE_TEXT_KEYS and len(node) > 8:
        return node[: max(8, len(node) // 2)]
    return node


def _last_resort(payload: dict[str, Any], bound: int) -> dict[str, Any]:
    for _ in range(12):
        if size_of(payload) <= bound:
            break
        payload = _halve_free_text(payload)
    return payload


def fit_core(core: Mapping[str, Any]) -> dict[str, Any]:
    """The report core within 256 KiB by HUNT SPEC 4.8's order: (1) score details to 60
    characters, (2) AI note texts to 280, (3) lead event refs beyond the newest 3 dropped,
    (4) slot missing fields beyond 4 sources merged, (5) the last resort. Every applied
    step is listed in ``trimmed`` (a step that changed nothing is not listed)."""
    out = copy.deepcopy(dict(core))
    bound = BOUNDS["report"]
    trimmed: list[str] = [s for s in (out.get("trimmed") or []) if s in CORE_STEPS]
    leads = out.get("leads") or []

    def step(name: str, apply: Callable[[], bool]) -> None:
        if size_of(out) <= bound:
            return
        if apply() and name not in trimmed:
            trimmed.append(name)

    def score_details() -> bool:
        changed = False
        for lead in leads:
            for comp in ((lead.get("score") or {}).get("components") or []):
                if isinstance(comp.get("detail"), str) and len(comp["detail"]) > 60:
                    comp["detail"], changed = comp["detail"][:60], True
        return changed

    def ai_notes() -> bool:
        changed = False
        for lead in leads:
            note = lead.get("ai_note")
            if isinstance(note, dict) and isinstance(note.get("text"), str) and len(note["text"]) > 280:
                note["text"], note["text_truncated"], changed = note["text"][:280], True, True
        return changed

    def event_refs() -> bool:
        changed = False
        for lead in leads:
            refs = lead.get("event_refs") or []
            if len(refs) > 3:
                ordered = sorted(refs, key=lambda r: str(r.get("at") or ""), reverse=True)
                lead["event_refs"] = ordered[:3]
                lead["refs_dropped"] = int(lead.get("refs_dropped") or 0) + len(refs) - 3
                changed = True
        return changed

    def missing_fields() -> bool:
        changed = False
        for slot in out.get("slots") or []:
            gaps = slot.get("missing_fields") or []
            if len(gaps) > 4:
                rest = len(gaps) - 4
                slot["missing_fields"] = [*gaps[:4], {"source_id": f"and {rest} more sources", "fields": []}]
                changed = True
        return changed

    step("score_details", score_details)
    step("ai_notes", ai_notes)
    step("event_refs", event_refs)
    step("missing_fields", missing_fields)
    if size_of(out) > bound:
        out = _last_resort(out, bound)
        trimmed.append("last_resort")
        _core_final_cut(out, bound)
    out["trimmed"] = trimmed
    return out


def _core_final_cut(out: dict[str, Any], bound: int) -> None:
    """Past the halving (identifiers are never cut, so long non-ASCII ids can still not
    fit): each lead keeps its newest event reference only, then slots keep their first two
    read and failed sources, then the lowest-ranked leads are dropped (they stay in the
    reviewed date's lead document)."""
    leads = out.get("leads") or []
    if size_of(out) > bound:
        for lead in leads:
            refs = lead.get("event_refs") or []
            if len(refs) > 1:
                lead["refs_dropped"] = int(lead.get("refs_dropped") or 0) + len(refs) - 1
                lead["event_refs"] = refs[:1]
            note = lead.get("ai_note")
            if isinstance(note, dict) and len(note.get("event_refs") or []) > 1:
                note["event_refs"] = note["event_refs"][:1]
    if size_of(out) > bound:
        for slot in out.get("slots") or []:
            slot["sources_read"] = list(slot.get("sources_read") or [])[:2]
            slot["sources_failed"] = list(slot.get("sources_failed") or [])[:2]
    while leads and size_of(out) > bound:
        leads.pop()
        out["leads"] = leads


def fit_detail(detail: Mapping[str, Any]) -> dict[str, Any]:
    """The report detail within 256 KiB by HUNT SPEC 4.8's order: (1) query texts and
    grammar beyond each slot's first entry cut to 512 characters, (2) candidates cut to
    the 25 highest, (3) telemetry cut to the 20 largest changes, (4) strata beyond 12 per
    source merged into ``other`` (their fill rates dropped), (5) the last resort."""
    out = copy.deepcopy(dict(detail))
    bound = BOUNDS["detail"]
    trimmed: list[str] = [s for s in (out.get("trimmed") or []) if s in DETAIL_STEPS]
    review = out.get("random_review") if isinstance(out.get("random_review"), dict) else None

    def step(name: str, apply: Callable[[], bool]) -> None:
        if size_of(out) <= bound:
            return
        if apply() and name not in trimmed:
            trimmed.append(name)

    def query_texts() -> bool:
        changed = False
        seen_slots: set[Any] = set()
        for query in out.get("queries") or []:
            slot = query.get("slot")
            if slot not in seen_slots:
                seen_slots.add(slot)
                continue
            for key in ("text", "grammar"):
                if isinstance(query.get(key), str) and len(query[key]) > 512:
                    query[key], query["truncated"], changed = query[key][:512], True, True
        return changed

    def candidates() -> bool:
        if review is None or len(review.get("candidates") or []) <= 25:
            return False
        review["candidates"] = sorted(review["candidates"], key=lambda c: -int(c.get("total") or 0))[:25]
        return True

    def telemetry() -> bool:
        rows = out.get("telemetry") or []
        if len(rows) <= 20:
            return False

        def change(row: Mapping[str, Any]) -> float:
            before, now = row.get("before"), row.get("now")
            if isinstance(before, (int, float)) and isinstance(now, (int, float)):
                return abs(float(before) - float(now))
            return 0.0

        out["telemetry"] = sorted(rows, key=change, reverse=True)[:20]
        return True

    def strata() -> bool:
        if review is None:
            return False
        changed = False
        for source_id, rows in list((review.get("strata") or {}).items()):
            if len(rows) <= 12:
                continue
            keep, rest = rows[:12], rows[12:]
            other = {"feed": "other", "dataset": "", "outcome": "", "count": sum(int(r.get("count") or 0) for r in rest),
                     "count_basis": "at_least" if any(r.get("count_basis") != "exact" for r in rest) else "exact",
                     "sampled": sum(int(r.get("sampled") or 0) for r in rest), "fill": None}
            review["strata"][source_id] = [*keep, other]
            changed = True
        return changed

    step("query_texts", query_texts)
    step("candidates", candidates)
    step("telemetry", telemetry)
    step("strata", strata)
    if size_of(out) > bound:
        out = _last_resort(out, bound)
        trimmed.append("last_resort")
    out["trimmed"] = trimmed
    return out


def _cut_list_to_bound(payload: dict[str, Any], key: str, bound: int, *, drop_first: bool) -> dict[str, Any]:
    """Drop entries of ``payload[key]`` (the oldest: the first when ``drop_first``) until it fits."""
    rows = payload.get(key)
    while isinstance(rows, list) and rows and size_of(payload) > bound:
        cut = max(1, len(rows) // 20)
        rows = rows[cut:] if drop_first else rows[:-cut]
        payload[key] = rows
    return payload


def fit_schedule(doc: Mapping[str, Any]) -> dict[str, Any]:
    """The newest 120 day records (by fire date); the oldest dropped first to fit 64 KiB."""
    out = copy.deepcopy(dict(doc))
    days = sorted((d for d in out.get("days") or [] if isinstance(d, dict)), key=lambda d: str(d.get("fire_date")))
    out["days"] = days[-MAX_DAY_RECORDS:]
    return _cut_list_to_bound(out, "days", BOUNDS["schedule"], drop_first=True)


def fit_index(doc: Mapping[str, Any]) -> dict[str, Any]:
    """Summaries newest first, within 90 days of the newest and at most 200 rows. A run the
    trim drops is listed in ``expired`` (its run id and reviewed date, newest first, at most
    200) until :meth:`HuntStore.purge_expired` removes its documents (INT-R5)."""
    out = copy.deepcopy(dict(doc))
    held = [{"run_id": str(e.get("run_id")), "reviewed_date": str(e.get("reviewed_date") or "")}
            for e in out.pop("expired", None) or [] if isinstance(e, dict) and e.get("run_id")]
    candidates = [r for r in out.get("rows") or [] if isinstance(r, dict) and r.get("reviewed_date")]
    candidates.sort(key=lambda r: (str(r.get("reviewed_date")), str(r.get("started_at") or "")), reverse=True)
    rows = candidates
    if rows:
        newest = day_number(rows[0]["reviewed_date"])
        rows = [r for r in rows if newest - day_number(r["reviewed_date"]) < INDEX_DAYS]
    out["rows"] = rows[:INDEX_ROWS]
    out = _cut_list_to_bound(out, "rows", BOUNDS["index"], drop_first=False)
    kept = {str(r.get("run_id")) for r in out["rows"]}
    dropped = [{"run_id": str(r.get("run_id")), "reviewed_date": str(r.get("reviewed_date"))}
               for r in candidates if r.get("run_id") and str(r.get("run_id")) not in kept]
    expired: list[dict[str, str]] = []
    seen: set[str] = set(kept)
    for entry in [*dropped, *held]:
        if entry["run_id"] not in seen:
            seen.add(entry["run_id"])
            expired.append(entry)
    if expired:
        out["expired"] = expired[:EXPIRED_MAX]
        out = _cut_list_to_bound(out, "expired", BOUNDS["index"], drop_first=False)
    return out


def fit_lead_index(doc: Mapping[str, Any]) -> dict[str, Any]:
    """At most 5,000 keys, the least recently seen evicted first."""
    out = copy.deepcopy(dict(doc))
    _trim_applied(out)
    keys = out.get("keys") if isinstance(out.get("keys"), dict) else {}
    if len(keys) > LEAD_INDEX_KEYS or size_of(out) > BOUNDS["lead_index"]:
        ordered = sorted(keys.items(), key=lambda kv: (int((kv[1] or [0, 0])[1]), kv[0]), reverse=True)
        limit = LEAD_INDEX_KEYS
        while True:
            kept = dict(ordered[:limit])
            out["keys"] = kept
            if size_of(out) <= BOUNDS["lead_index"] or limit <= 0:
                break
            limit -= max(1, limit // 20)
    else:
        out["keys"] = keys
    return out


def fit_leads(doc: Mapping[str, Any]) -> dict[str, Any]:
    """At most 160 rows; rows past the bound stay in their report and are counted in
    ``more_in_reports``."""
    out = copy.deepcopy(dict(doc))
    _trim_applied(out)
    rows = [r for r in out.get("rows") or [] if isinstance(r, dict)]
    more = int(out.get("more_in_reports") or 0)
    if len(rows) > LEADS_PER_DAY:
        more += len(rows) - LEADS_PER_DAY
        rows = rows[:LEADS_PER_DAY]
    out["rows"] = rows
    while rows and size_of({**out, "more_in_reports": more}) > BOUNDS["leads"]:
        cut = max(1, len(rows) // 20)
        rows, more = rows[:-cut], more + cut
        out["rows"] = rows
    out["more_in_reports"] = more
    return out


def fit_metrics(doc: Mapping[str, Any]) -> dict[str, Any]:
    """At most 16 method names; the oldest days dropped first to fit 64 KiB."""
    out = copy.deepcopy(dict(doc))
    _trim_applied(out)
    methods = [str(m) for m in out.get("methods") or []][:METRICS_METHODS]
    out["methods"] = methods
    days = out.get("days") if isinstance(out.get("days"), dict) else {}
    ordered = dict(sorted(days.items()))
    out["days"] = ordered
    while ordered and size_of(out) > BOUNDS["metrics"]:
        ordered.pop(next(iter(ordered)))
        out["days"] = ordered
    return out


def fit_suppressions(doc: Mapping[str, Any], *, now_iso: str | None = None) -> dict[str, Any]:
    """Expired entries dropped (when ``now_iso`` is given), at most 500, the soonest to
    expire dropped first to fit 256 KiB."""
    out = copy.deepcopy(dict(doc))
    rows = [r for r in out.get("rows") or [] if isinstance(r, dict)]
    if now_iso:
        rows = [r for r in rows if str(r.get("expires_at") or "") > now_iso]
    rows.sort(key=lambda r: str(r.get("expires_at") or ""))
    out["rows"] = rows[-MAX_SUPPRESSIONS:]
    return _cut_list_to_bound(out, "rows", BOUNDS["suppressions"], drop_first=True)


_FITTERS: dict[str, Callable[[Mapping[str, Any]], dict[str, Any]]] = {
    "schedule": fit_schedule, "report": fit_core, "detail": fit_detail, "index": fit_index,
    "lead_index": fit_lead_index, "leads": fit_leads, "metrics": fit_metrics, "suppressions": fit_suppressions,
}


def fit(kind: str, payload: Mapping[str, Any]) -> dict[str, Any]:
    """``payload`` cut to the bound of its document kind."""
    return _FITTERS[kind](payload)


# --------------------------------------------------------------------------- #
# The store
# --------------------------------------------------------------------------- #
def _forget(stack: int, kv_ref: Any) -> None:
    """The KV registered under ``stack`` went: drop its entry, never one a KV that took
    its id since holds (I73)."""
    entry = _STORES.get(stack)
    if entry is not None and entry[0] is kv_ref:
        _STORES.pop(stack, None)


def hunt_store_for(kv: Any) -> "HuntStore":
    """THE store over ``kv`` (one per KV, so its per-key locks serialise this process)."""
    stack = id(kv)
    entry = _STORES.get(stack)
    if entry is not None and entry[0]() is kv:
        store = entry[1]()
        if store is not None:
            return store
    kv_ref = weakref.ref(kv)
    store = HuntStore(kv)
    try:
        vars(kv)["_own_hunt_store"] = store
    except TypeError:  # no attributes of its own: the registry holds the store, as before I73
        _STORES[stack] = (kv_ref, lambda: store)
    else:
        _STORES[stack] = (kv_ref, weakref.ref(store))
    weakref.finalize(kv, _forget, stack, kv_ref).atexit = False
    return store


class HuntStore:
    """Strict reads and compare-and-set writes of the ``hunts`` documents."""

    def __init__(self, kv: Any) -> None:
        self._kv = kv
        self._locks: dict[str, asyncio.Lock] = {}

    @property
    def kv(self) -> Any:
        return self._kv

    def _lock_for(self, key: str) -> asyncio.Lock:
        lock = self._locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[key] = lock
        return lock

    async def _get(self, key: str) -> dict[str, Any] | None:
        getter = getattr(self._kv, "get_strict", None)
        try:
            value = await getter(HUNTS_NS, key) if callable(getter) else await self._kv.get(HUNTS_NS, key)
        except Exception as exc:  # noqa: BLE001
            raise HuntStoreUnavailable("The daily event review's store cannot be read right now.") from exc
        if value is not None and not isinstance(value, dict):
            raise HuntStoreUnavailable("The daily event review's store returned an invalid document.")
        return copy.deepcopy(value)

    async def _put_if(self, key: str, value: dict[str, Any], expected: int) -> bool:
        writer = getattr(self._kv, "put_if_strict", None)
        try:
            return bool(await writer(HUNTS_NS, key, value, expected) if callable(writer)
                        else await self._kv.put_if(HUNTS_NS, key, value, expected))
        except Exception as exc:  # noqa: BLE001
            raise HuntStoreUnavailable("The daily event review's store could not be saved.") from exc

    @staticmethod
    def _decode(doc: Mapping[str, Any] | None, field: str) -> dict[str, Any]:
        raw = (doc or {}).get(field)
        if not isinstance(raw, str) or not raw:
            return {}
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError):
            return {}
        return parsed if isinstance(parsed, dict) else {}

    async def read_doc(self, key: str) -> tuple[dict[str, Any], int]:
        """``(payload, revision)`` of a document (``({}, 0)`` when absent or blank)."""
        kind = kind_of_key(key)
        doc = await self._get(key)
        return self._decode(doc, FIELDS[kind]), _rev(doc)

    async def read(self, key: str) -> dict[str, Any]:
        return (await self.read_doc(key))[0]

    async def mutate(self, key: str, change: Callable[[dict[str, Any], int], dict[str, Any] | None], *,
                     expected_rev: int | None = None) -> tuple[dict[str, Any], int]:
        """Read, ``change(payload, revision)``, cut to the bound and write with compare-and-set,
        retrying on a concurrent write. ``change`` returns the new payload, or ``None`` to
        blank the document; it may raise to abort (nothing is written). With
        ``expected_rev``, a document whose revision moved raises :class:`RevisionConflict`
        instead of retrying. Returns ``(payload written, new revision)``."""
        kind = kind_of_key(key)
        field = FIELDS[kind]
        async with self._lock_for(key):
            for _attempt in range(CAS_RETRIES):
                current = await self._get(key)
                rev = _rev(current)
                if expected_rev is not None and rev != int(expected_rev):
                    raise RevisionConflict(rev)
                payload = change(self._decode(current, field), rev)
                doc: dict[str, Any] = {"schema": SCHEMA, STORE_TAG_FIELD: HUNTS_NS, "_rev": rev + 1}
                written: dict[str, Any] = {}
                if payload is not None:
                    written = fit(kind, payload)
                    doc[field] = canonical(written)
                if await self._put_if(key, doc, rev):
                    return written, rev + 1
                if expected_rev is not None:
                    raise RevisionConflict(rev + 1)
        raise HuntStoreUnavailable("The daily event review's store changed too quickly; retry.")

    async def blank(self, key: str) -> bool:
        """Blank a document (the KV has no delete). True when there was one."""
        payload, rev = await self.read_doc(key)
        if not payload and rev == 0:
            return False
        await self.mutate(key, lambda _p, _r: None)
        return True

    # -- convenience readers ------------------------------------------------ #
    async def read_report(self, run_id: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
        """The report core and detail, or ``None`` when the core is absent."""
        core = await self.read(report_key(run_id))
        if not core:
            return None
        return core, await self.read(detail_key(run_id))

    async def purge_expired(self, *, today: date, limit: int = PURGE_PER_CALL) -> int:
        """Remove the documents of runs the index trim dropped (INT-R5): for at most ``limit``
        of the index's ``expired`` runs, their report core and detail, and the lead day
        document of a reviewed date no kept summary names; then the metrics months older than
        the four the Metrics tab reads (``today``'s month and the three before), looking back
        12 months. The processed runs leave ``expired``. Idempotent (a document already gone
        is skipped) and bounded per call. Returns the documents removed."""
        async def gone(key: str) -> int:
            # A document already blanked (or never written) is left as it is.
            if not await self.read(key):
                return 0
            await self.mutate(key, lambda _p, _r: None)
            return 1

        index = await self.read(INDEX_KEY)
        expired = [e for e in index.get("expired") or [] if isinstance(e, dict) and e.get("run_id")]
        batch = expired[:max(0, int(limit))]
        kept_dates = {str(r.get("reviewed_date")) for r in index.get("rows") or [] if isinstance(r, dict)}
        removed = 0
        for entry in batch:
            run_id = str(entry.get("run_id"))
            removed += await gone(report_key(run_id)) + await gone(detail_key(run_id))
            day = str(entry.get("reviewed_date") or "")
            if day and day not in kept_dates:
                removed += await gone(leads_key(day))
        if batch:
            done = {str(e.get("run_id")) for e in batch}

            def drop(payload: dict[str, Any], _rev: int) -> dict[str, Any]:
                out = dict(payload)
                out["expired"] = [e for e in payload.get("expired") or []
                                  if isinstance(e, dict) and str(e.get("run_id")) not in done]
                if not out["expired"]:
                    out.pop("expired")
                return out

            await self.mutate(INDEX_KEY, drop)
        year, month = today.year, today.month
        for back in range(METRICS_MONTHS + METRICS_SWEEP_MONTHS):
            if back >= METRICS_MONTHS:
                removed += await gone(metrics_key(f"{year:04d}-{month:02d}"))
            month -= 1
            if month == 0:
                year, month = year - 1, 12
        return removed

    async def write_report(self, run_id: str, core: Mapping[str, Any], detail: Mapping[str, Any]) -> tuple[
            dict[str, Any], dict[str, Any]]:
        """Write the detail, then the core (the core is what makes a report visible)."""
        written_detail, _ = await self.mutate(detail_key(run_id), lambda _p, _r: dict(detail))
        written_core, _ = await self.mutate(report_key(run_id), lambda _p, _r: dict(core))
        return written_core, written_detail


    async def export_rows(self, plan: Mapping[str, Any] | None = None) -> list[dict[str, Any]]:
        """The Intelligence export's ``hunts`` group (HUNT SPEC 4.8 "Resets and export"): the
        plan, the schedule state and day ring without the owner and without the seed salt,
        the report summaries and reports (references and aggregates), the lead rows, the
        suppressions and the metrics months. Strict: a read that fails raises."""
        rows: list[dict[str, Any]] = []
        if plan is not None:
            rows.append({"kind": "plan", "plan": dict(plan)})
        schedule = await self.read(SCHEDULE_KEY)
        if schedule:
            hidden = {"owner", "owner_display", "owner_generation", "owner_auth_off", "salt", "waiting"}
            rows.append({"kind": "schedule", "schedule": {k: v for k, v in schedule.items() if k not in hidden}})
        index = await self.read(INDEX_KEY)
        summaries = [r for r in index.get("rows") or [] if isinstance(r, dict)]
        dates: list[str] = []
        for summary in summaries:
            rows.append({"kind": "report_summary", "summary": dict(summary)})
            run_id = str(summary.get("run_id") or "")
            found = await self.read_report(run_id) if run_id else None
            if found is not None:
                rows.append({"kind": "report", "report": report_payload(*found)})
            date = str(summary.get("reviewed_date") or "")
            if date and date not in dates:
                dates.append(date)
        for date in dates:
            day = await self.read(leads_key(date))
            for row in day.get("rows") or []:
                if isinstance(row, dict):
                    rows.append({"kind": "lead_row", "row": dict(row)})
        for row in (await self.read(SUPPRESSIONS_KEY)).get("rows") or []:
            if isinstance(row, dict):
                rows.append({"kind": "suppression", "row": dict(row)})
        for month in sorted({d[:7] for d in dates}, reverse=True)[:METRICS_MONTHS]:
            metrics = await self.read(metrics_key(month))
            if metrics:
                # ``applied_runs`` is the store's own bookkeeping of the runs it holds, not data.
                rows.append({"kind": "metrics_month", "month": month,
                             "metrics": {k: v for k, v in metrics.items() if k != "applied_runs"}})
        return rows


class RevisionConflict(Exception):
    """The document's revision is not the one the caller expected."""

    def __init__(self, current: int) -> None:
        super().__init__(f"revision is {current}")
        self.current = current


def report_payload(core: Mapping[str, Any], detail: Mapping[str, Any]) -> dict[str, Any]:
    """The served report (``HuntReport``): the core and detail documents as one, without the
    run's private working keys (``_pending``, ``_ai_notes``, ``_history_days``, ``_final``)."""
    out = {k: v for k, v in core.items() if not str(k).startswith("_")}
    out["queries"] = list(detail.get("queries") or [])
    out["random_review"] = detail.get("random_review")
    out["telemetry"] = list(detail.get("telemetry") or [])
    out["trimmed"] = [*list(core.get("trimmed") or []),
                      *[f"detail:{s}" for s in detail.get("trimmed") or []]][:16]
    return out


def split_report(report: Mapping[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """A report as its core and detail documents."""
    detail_keys = ("queries", "random_review", "telemetry")
    core = {k: v for k, v in report.items() if k not in detail_keys}
    detail = {k: report.get(k) for k in detail_keys}
    detail["run_id"] = report.get("run_id")
    core["trimmed"] = [s for s in core.get("trimmed") or [] if s in CORE_STEPS]
    return core, detail


__all__ = [
    "APPLIED_RUNS", "BOUNDS", "CORE_STEPS", "DETAIL_STEPS", "FIELDS", "HuntStore", "HuntStoreUnavailable",
    "INDEX_KEY", "JSON_FIELDS", "LEAD_INDEX_KEY", "RevisionConflict", "SCHEDULE_KEY", "STORE_TAG_FIELD",
    "SUPPRESSIONS_KEY", "applied_runs", "canonical", "day_number", "day_text", "detail_key", "fit", "fit_core", "fit_detail", "hunt_store_for",
    "kind_of_key", "leads_key", "metrics_key", "report_key", "report_payload", "size_of", "split_report",
]
