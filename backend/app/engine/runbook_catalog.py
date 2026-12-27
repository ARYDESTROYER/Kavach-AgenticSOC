"""The runbook library catalog (Round 14 SPEC §4.10.5, §4.10.12, §4.10.13, §4.10.15).

What ``api/routes_runbooks.py`` serves, kept out of the route module so it can be
tested on its own and reused (A7c's candidates picker and the metrics read the same
catalog). This module owns:

* **Views**: the library list (:func:`library`), one runbook's detail
  (:func:`detail`) and one version (:func:`version_doc`), built from the 12 bundled
  runbooks (``engine.runbook_model.load_builtin_runbooks``, read-only, versioned by
  the release) and the operator library (``stores.runbook_library``). Draft and
  in-review versions are visible only to a holder of ``runbooks:manage`` or
  ``runbooks:publish`` (a publisher must see what it approves); a runbook that has
  never been published is invisible to everyone else.
* **Transitions** (pure functions over a :class:`StoredRunbook`): edit the draft,
  discard it, submit for review, publish, reject, retire, restore, mark reviewed and
  restore an old version as a draft. Each raises :class:`CatalogError` for an
  illegal move (``409 runbook_state``) and never writes; the route runs it once as a
  pre-check (so a refusal writes no audit row, SPEC §3.6) and again inside the
  store's compare-and-set write.
* **Governance** (SPEC §4.10.5): one working version (a draft or a version in
  review) and at most one Published version at a time; editing a Published runbook
  creates a draft (D39); publishing makes the previous live version ``superseded``.
  Only a version with no validation issues can be published, so only valid, reviewed
  text ever becomes trusted investigator guidance (#9). With
  ``runbooks.require_distinct_approver`` on, the publisher must be none of the people
  who wrote the version's text (:func:`version_editors`).
* **Match preview** (:func:`match_preview`): which of the last 500 cases of the last
  30 days a definition would get, using the same pure matcher the attachment uses
  (``engine.runbook_match``). It reads cases and writes nothing (no run, no metric).
  The preview and the metrics' rules with no runbook match against the catalog the
  ACTIVE stack attaches from: in Demo Mode the built-ins carry the Demo rule names
  (``AppState.runbook_catalog_overlay``, SPEC §3.5), as ``runbook_runs.load_catalog``
  gives the attachment path, so the figures agree with the runs Demo cases have.
* **Metrics** (:func:`metrics`): runs started, completed and abandoned per runbook,
  median times, the most skipped steps, coverage of human-handled cases, rules seen
  with no runbook and the with/without cohorts ("comparison, not cause"), from the
  run ledger and the case store. Every figure states its population; ``partial``
  says when a figure is a lower bound.
* **Markdown** export and import (SPEC §4.10.13): an import always lands as a Draft
  (#9) and reports every problem instead of dropping it.
* The one-release **compatibility** shapes: the old runbook list and detail
  (``?shape=v1``, Published text only) and the ``410 runbooks_moved`` answer for an
  old-shape write (E14), which ``routes_case_runbooks`` reuses for the retired
  procedure routes.

Nothing here calls a model (#6), reads raw logs (#7), or feeds
``case_manager.decide()`` or ``AutoClosePolicy`` (#3): runbooks are human workflow
and advisory guidance only.
"""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
import os
import re
import statistics
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Collection, Iterable, Literal, Mapping, Sequence

from fastapi.responses import JSONResponse

from ..audit.changes import diff_changes, is_secret_key, redact_text
from ..constants import TERMINAL_CASE_STATUSES
from ..models import (
    AUDIT_CHANGE_VALUE_MAX_CHARS,
    RUNBOOK_STEP_MAX_REASON_CHARS,
    MatchPreview,
    MatchPreviewCase,
    MatchPreviewCounts,
    MatchPreviewNearMiss,
    MatchPreviewOther,
    RunbookDefinition,
    RunbookDetail,
    RunbookIssue,
    RunbookGuidanceOverBudget,
    RunbookLibrary,
    RunbookMetrics,
    RunbookMetricsCohort,
    RunbookMetricsCohorts,
    RunbookMetricsCoverage,
    RunbookMetricsPhaseRow,
    RunbookMetricsRecentRun,
    RunbookMetricsRuleGap,
    RunbookMetricsRunbookRow,
    RunbookMetricsStepRow,
    RunbookRef,
    RunbookReviewNote,
    RunbookStep,
    RunbookSummary,
    RunbookTrialSummary,
    RunbookValidation,
    RunbookVersionDoc,
    RunbookVersionListItem,
)
from ..stores.runbook_library import RunbookDocumentDamaged, StoredRunbook, index_row_for
from ..stores.runbook_runs import month_of, retained_months
from ..utils import iso_now, now_utc
from .runbook_match import (
    CaseFacts,
    MatchableRunbook,
    case_facts_from_case,
    evaluate,
    is_near_miss,
    match,
    matchable_catalog,
)
from .runbook_model import (
    BUILTIN_RUNBOOK_IDS,
    ISSUE_SOURCE_SIZE,
    ISSUE_TOO_MANY,
    MAX_RUNBOOK_PROMPT_CHARS,
    VERSION_IGNORED_MESSAGE,
    BuiltinRunbook,
    applies_to,
    blocking_error_code,
    builtin_runbook,
    content_hash,
    copy_runbook_id,
    export_runbook_markdown,
    fit_id,
    is_reserved_id,
    load_builtin_runbooks,
    normalise_definition,
    parse_runbook_markdown,
    prompt_chars,
    valid_runbook_id,
    validate_runbook,
)

logger = logging.getLogger("tlsoc.engine.runbook_catalog")

# --------------------------------------------------------------------------- #
# Constants and copy (plain sentence case; never the retired word in Console copy).
# --------------------------------------------------------------------------- #
#: Who a built-in runbook's version is attributed to.
BUILTIN_AUTHOR = "Agentic SOC"
#: The match preview's population (SPEC §4.10.12): the last 500 cases of 30 days.
MATCH_PREVIEW_MAX_CASES = 500
MATCH_PREVIEW_WINDOW_DAYS = 30
#: Each match preview group lists at most this many cases (counts stay exact).
MATCH_PREVIEW_MAX_LISTED = 50
#: The metrics read at most this many cases of the window; past it every case-derived
#: figure is a lower bound and ``partial`` is set (the Round 12 exactness rule).
METRICS_MAX_CASES = 20_000
METRICS_DEFAULT_WINDOW = "now-30d"
METRICS_MAX_RULE_GAPS = 20
METRICS_MAX_STEP_ROWS = 100
METRICS_MAX_RECENT_RUNS = 10
RUNS_30D_DAYS = 30
#: A request body larger than this is refused with ``413 runbook_body_too_large``
#: before it is parsed (the route class of ``api/routes_runbooks.py`` stops reading at
#: the bound): the transport bounds of the bodies are 2,560 Ki characters of source or
#: definition, and this is twice that in bytes, so a source within its transport bound
#: passes however many of its characters JSON escapes (Round 17: tenfold, with the
#: content limits). The Web UI's nginx gives the ``/api/runbooks`` paths the same bound.
RUNBOOK_BODY_MAX_BYTES = 5 * 1024 * 1024
#: The case scan page size for the metrics read.
_SCAN_PAGE = 1000
#: Past this many cases the metrics fold runs in a worker thread.
_FOLD_OFFLOAD_AT = 2000

RUNBOOKS_MOVED_DETAIL = "Playbooks are now runbooks."
RUNBOOKS_MOVED_SEE = "/api/runbooks"
#: The one-release compatibility headers of the old read shapes (D44, E14).
DEPRECATION_HEADERS: dict[str, str] = {
    "Deprecation": "true",
    "Link": '</api/runbooks>; rel="successor-version"',
}

ViewerOrigin = Literal["builtin", "operator", "imported"]


# --------------------------------------------------------------------------- #
# Errors.
# --------------------------------------------------------------------------- #
class CatalogError(Exception):
    """A refusal with its HTTP status, stable ``code`` and plain ``message``.

    ``extra`` is merged into the response detail (``issues`` for ``runbook_invalid``,
    ``revision`` and ``latest`` for ``runbook_conflict``)."""

    def __init__(self, status: int, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra

    def detail(self) -> dict[str, Any]:
        return {"code": self.code, "message": self.message, **self.extra}


def not_found(runbook_id: str = "") -> CatalogError:
    return CatalogError(404, "runbook_not_found", "This runbook does not exist or you cannot see it.")


def version_not_found(version: int) -> CatalogError:
    return CatalogError(
        404, "runbook_version_not_found",
        f"Version {version:,} of this runbook does not exist or you cannot see it.",
    )


def readonly_builtin() -> CatalogError:
    return CatalogError(
        409, "runbook_readonly",
        "Built-in runbooks are read-only. Duplicate it to make your own copy.",
    )


def state_error(message: str) -> CatalogError:
    return CatalogError(409, "runbook_state", message)


def demo_readonly() -> CatalogError:
    return CatalogError(409, "runbook_demo_readonly", "Runbooks cannot be edited in Demo Mode.")


def invalid(issues: Iterable[RunbookIssue], message: str | None = None) -> CatalogError:
    items = [i.model_dump(mode="json") for i in issues]
    count = len(items)
    text = message or (
        "Fix 1 problem and try again." if count == 1 else f"Fix {count:,} problems and try again."
    )
    return CatalogError(422, "runbook_invalid", text, issues=items)


def issues_error(issues: list[RunbookIssue], defn: RunbookDefinition | None, version: int | None) -> CatalogError:
    """The 422 a write answers for blocking ``issues`` (``blocking_error_code``)."""
    code = blocking_error_code(issues) or "runbook_invalid"
    items = [i.model_dump(mode="json") for i in issues]
    if code == "runbook_id_reserved":
        reserved = next((i for i in issues if i.path == "id"), issues[0])
        return CatalogError(422, code, reserved.message, issues=items)
    return invalid(issues)


def runbooks_moved_response() -> JSONResponse:
    """``410 runbooks_moved`` (SPEC §4.10.16, E14): an old-shape write cannot be
    honoured without making unreviewed text trusted (#9), so it is refused with a
    pointer to the new routes. Shared with the retired procedure routes."""
    return JSONResponse(
        status_code=410,
        content={"detail": RUNBOOKS_MOVED_DETAIL, "code": "runbooks_moved", "see": RUNBOOKS_MOVED_SEE},
        headers=dict(DEPRECATION_HEADERS),
    )


# --------------------------------------------------------------------------- #
# Small helpers.
# --------------------------------------------------------------------------- #
def _parse_ts(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str) and value.strip():
        try:
            moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat()


def _minutes(start: Any, end: Any) -> float | None:
    a, b = _parse_ts(start), _parse_ts(end)
    if a is None or b is None or b < a:
        return None
    return (b - a).total_seconds() / 60.0


def _median(values: list[float]) -> float | None:
    return round(float(statistics.median(values)), 1) if values else None


def _sentence_label(label: str) -> str:
    text = (label or "").strip()
    return text[:1].upper() + text[1:] if text else text


def _clip(text: Any, limit: int) -> str:
    value = "" if text is None else str(text)
    return value if len(value) <= limit else value[: max(0, limit - 1)].rstrip() + "…"


# --------------------------------------------------------------------------- #
# Views: built-ins.
# --------------------------------------------------------------------------- #
def builtin_version_doc(item: BuiltinRunbook) -> RunbookVersionDoc:
    """A built-in as the one Published version it carries (versioned by release)."""
    return RunbookVersionDoc(
        version=item.version,
        state="published",
        definition=item.definition,
        source=export_runbook_markdown(item.definition, version=item.version),
        content_hash=item.content_hash,
        author=BUILTIN_AUTHOR,
        prompt_chars=item.prompt_chars,
    )


def builtin_summary(
    item: BuiltinRunbook, *, replaced_by: str | None = None, runs_30d: int | None = None,
) -> RunbookSummary:
    defn = item.definition
    return RunbookSummary(
        id=item.id,
        title=defn.title,
        summary=defn.summary,
        origin="builtin",
        state="published",
        live_version=item.version,
        owner=defn.owner,
        phases=list(defn.phases),
        step_count=len(defn.steps),
        applies_to=applies_to(defn),
        replaced_by=replaced_by,
        runs_30d=runs_30d,
        prompt_chars=item.prompt_chars,
    )


def builtin_detail(item: BuiltinRunbook, *, replaced_by: str | None, runs_30d: int | None,
                   open_runs: Mapping[int, int] | None = None) -> RunbookDetail:
    doc = builtin_version_doc(item)
    return RunbookDetail(
        summary=builtin_summary(item, replaced_by=replaced_by, runs_30d=runs_30d),
        live=doc,
        versions=[RunbookVersionListItem(version=doc.version, state="published")],
        open_runs_by_version=dict(open_runs or {}),
        revision=0,
    )


# --------------------------------------------------------------------------- #
# Views: operator runbooks.
# --------------------------------------------------------------------------- #
def _visible_state(*, live: int | None, retired: bool, in_review: int | None,
                   draft: int | None, trial: bool = False) -> str | None:
    """The most advanced visible state. ``trial`` (Round 17): an active trial on the
    in-review version of a runbook with no live version reads ``trial``; with a live
    version the row stays ``published`` and carries the trial chip."""
    if live is not None:
        return "published"
    if retired:
        return "retired"
    if trial and in_review is not None:
        return "trial"
    if in_review is not None:
        return "in_review"
    if draft is not None:
        return "draft"
    return None


def summary_from_row(row: Any, *, can_see_unpublished: bool, runs_30d: int | None = None,
                     trial: RunbookTrialSummary | None = None,
                     can_read_cases: bool = True) -> RunbookSummary | None:
    """A library row (``stores.runbook_library.RunbookIndexRow``) as the viewer may see
    it, or ``None`` when nothing of it is visible (a never-published runbook seen
    without ``manage`` or ``publish``). The row's title and summary describe the live
    version when there is one, else the retired one, so a read-only viewer never
    reads unpublished text; nor does such a viewer learn who worked on a hidden draft
    or when (:func:`_public_touch`).

    ``trial`` (Round 17) is the runbook's current trial: the row reads ``trial`` when
    it has no live version, and carries the chip as the viewer may see it
    (``runbook_trial.visible_trial``: a never-published runbook in trial stays hidden
    from a viewer without ``manage`` or ``publish``, critique 14; a viewer without
    ``cases:read`` gets the version and phase only)."""
    draft = row.draft_version if can_see_unpublished else None
    in_review = row.in_review_version if can_see_unpublished else None
    active_trial = trial is not None and trial.phase != "ended"
    state = _visible_state(live=row.live_version, retired=bool(row.retired), in_review=in_review, draft=draft,
                           trial=active_trial and in_review == trial.version)
    if state is None:
        return None
    updated_at, updated_by = row.updated_at, row.updated_by
    if not can_see_unpublished:
        updated_at, updated_by = _public_touch(row)
    return RunbookSummary(
        id=row.id,
        title=row.title,
        summary=row.summary,
        origin=row.origin,
        state=state,
        live_version=row.live_version,
        draft_version=draft,
        in_review_version=in_review,
        retired=bool(row.retired),
        replaces=row.replaces,
        derived_from=row.derived_from,
        owner=row.owner,
        phases=list(row.phases),
        step_count=row.step_count,
        applies_to=row.applies_to,
        runs_30d=runs_30d,
        review_due_at=row.review_due_at,
        last_reviewed_at=row.last_reviewed_at,
        last_reviewed_by=row.last_reviewed_by,
        updated_at=updated_at,
        updated_by=updated_by,
        migrated_from=row.migrated_from,
        trial=(_visible_trial(trial, can_see_unpublished=can_see_unpublished,
                              has_public_version=row.live_version is not None or bool(row.retired),
                              can_read_cases=can_read_cases)
               if active_trial else None),
    )


def _visible_trial(trial: RunbookTrialSummary | None, **kwargs: bool) -> RunbookTrialSummary | None:
    from .runbook_trial import visible_trial

    return visible_trial(trial, **kwargs)


def _public_touch(row: Any) -> tuple[str | None, str | None]:
    """``updated_at`` and ``updated_by`` for a viewer without ``manage`` or ``publish``:
    the later of the live version's publication and the last review, and the reviewer
    when the review is the later one (publishing records its publisher as the
    reviewer); both ``None`` when the row knows of no such change.

    The row's own ``updated_at`` and ``updated_by`` are the document's last touch,
    which a draft save, a submit, a rejection or a discard also sets. Draft activity
    is visible only to holders of ``manage`` or ``publish`` (SPEC §4.10.15), so such a
    viewer always reads the published record instead: the figure never moves when
    someone works on a hidden version, before, during or after it."""
    published = _parse_ts(row.published_at)
    reviewed = _parse_ts(row.last_reviewed_at)
    if reviewed is not None and (published is None or reviewed >= published):
        return row.last_reviewed_at, row.last_reviewed_by
    if published is not None:
        return row.published_at, None
    return None, None


def _visible_versions(doc: Any, can_see_unpublished: bool) -> list[RunbookVersionDoc]:
    return [
        v for v in doc.versions
        if can_see_unpublished or v.state not in ("draft", "in_review")
    ]


def operator_detail(
    doc: Any, revision: int, *, can_see_unpublished: bool, runs_30d: int | None,
    open_runs: Mapping[int, int] | None = None, trial: RunbookTrialSummary | None = None,
    can_read_cases: bool = True,
) -> RunbookDetail:
    """One operator runbook as the viewer may see it. Raises :func:`not_found` when
    nothing of it is visible. ``trial`` is its current trial (Round 17)."""
    summary = summary_from_row(index_row_for(doc, revision), can_see_unpublished=can_see_unpublished,
                               runs_30d=runs_30d, trial=trial, can_read_cases=can_read_cases)
    if summary is None:
        raise not_found(doc.id)
    if doc.live is not None:
        summary.prompt_chars = int(doc.live.prompt_chars)
    versions = _visible_versions(doc, can_see_unpublished)
    return RunbookDetail(
        summary=summary,
        live=doc.live,
        draft=doc.draft if can_see_unpublished else None,
        in_review=doc.in_review if can_see_unpublished else None,
        # A retired runbook still opens: read only, on the version Restore brings back.
        retired=doc.retired_version if doc.retired else None,
        versions=[
            RunbookVersionListItem(version=v.version, state=v.state, published_by=v.published_by,
                                   published_at=v.published_at, review_notes=list(v.review_notes),
                                   withdrawn_by=v.withdrawn_by, withdrawn_at=v.withdrawn_at,
                                   withdrawn_reason=v.withdrawn_reason, reinstated_by=v.reinstated_by,
                                   reinstated_at=v.reinstated_at, copied_from=v.copied_from)
            for v in sorted(versions, key=lambda v: v.version, reverse=True)
        ],
        open_runs_by_version=dict(open_runs or {}),
        revision=revision,
        trial=summary.trial,
    )


# --------------------------------------------------------------------------- #
# The catalog snapshot (built-ins + the operator library).
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class CatalogSnapshot:
    """Every built-in and every operator library row, with which built-ins a
    Published operator copy replaces (``replaced_by``: built-in id -> copy id)."""

    builtins: tuple[BuiltinRunbook, ...]
    rows: tuple[Any, ...]
    replaced_by: dict[str, str] = field(default_factory=dict)

    def row(self, runbook_id: str) -> Any | None:
        for row in self.rows:
            if row.id == runbook_id:
                return row
        return None

    def title_of(self, runbook_id: str) -> str:
        item = builtin_runbook(runbook_id)
        if item is not None:
            return item.title
        row = self.row(runbook_id)
        return row.title if row is not None and row.title else runbook_id

    def taken_ids(self) -> set[str]:
        return {r.id for r in self.rows} | set(BUILTIN_RUNBOOK_IDS)


def _replaced_by(rows: Iterable[Any]) -> dict[str, str]:
    """A built-in stops matching once a Published operator copy replaces it (SPEC
    §4.10.5). When several do, the first by id is named."""
    out: dict[str, str] = {}
    builtin_ids = set(BUILTIN_RUNBOOK_IDS)
    for row in sorted(rows, key=lambda r: r.id):
        if row.live_version is not None and row.replaces in builtin_ids:
            out.setdefault(row.replaces, row.id)
    return out


async def snapshot(library: Any) -> CatalogSnapshot:
    rows = tuple(await library.list_rows())
    return CatalogSnapshot(builtins=load_builtin_runbooks(), rows=rows, replaced_by=_replaced_by(rows))


async def stored_revision(library: Any, runbook_id: str) -> int:
    """The revision the runbook document of ``runbook_id`` holds now, ``0`` when none
    was ever written. A discarded runbook leaves a tombstone, so a new runbook of that
    id is written at the tombstone's revision plus one, not at 1: the create's audit
    row names that revision (SPEC §3.6). A read failure is
    ``RunbookStoreUnavailable`` (``503``), and nothing is audited."""
    from ..constants import RUNBOOK_LIBRARY_NS
    from ..stores.runbook_library import REV_FIELD, RunbookStoreUnavailable, doc_key

    kv = getattr(library, "kv", None)
    if kv is None:
        return 0
    getter = getattr(kv, "get_strict", None)
    try:
        raw = (await getter(RUNBOOK_LIBRARY_NS, doc_key(runbook_id)) if callable(getter)
               else await kv.get(RUNBOOK_LIBRARY_NS, doc_key(runbook_id)))
    except Exception as exc:  # noqa: BLE001 - every read failure means "unknown"
        raise RunbookStoreUnavailable("The runbook library could not be read.") from exc
    if not isinstance(raw, Mapping):
        return 0
    try:
        return max(0, int(raw.get(REV_FIELD, 0) or 0))
    except (TypeError, ValueError):
        return 0


#: The active stack's view of the matchable built-ins (``AppState.
#: runbook_catalog_overlay``): the entries unchanged on the real stack, and with the
#: Demo rule names added to the built-ins that cover them while Demo Mode is on.
BuiltinOverlay = Callable[[Iterable[MatchableRunbook]], Iterable[MatchableRunbook]]


def builtin_overlay_of(state: Any) -> BuiltinOverlay | None:
    """``state``'s built-in overlay (``AppState.runbook_catalog_overlay``), or ``None``
    when it has none: the hook ``runbook_runs.load_catalog`` applies for the
    attachment path, handed to :func:`matchable` so the match preview and the metrics
    match against the same catalog."""
    overlay = getattr(state, "runbook_catalog_overlay", None)
    return overlay if callable(overlay) else None


def _overlay_one(entry: MatchableRunbook, builtin_overlay: BuiltinOverlay | None) -> MatchableRunbook:
    """``entry`` as ``builtin_overlay`` sees it (itself without an overlay, or when the
    overlay does not give back exactly one entry of the same id)."""
    if builtin_overlay is None:
        return entry
    out = tuple(builtin_overlay((entry,)))
    if len(out) != 1 or getattr(out[0], "id", None) != entry.id:
        return entry
    return out[0]


async def matchable(library: Any, *, overlay: MatchableRunbook | None = None,
                    overlay_replaces: str | None = None,
                    builtin_overlay: BuiltinOverlay | None = None) -> tuple[MatchableRunbook, ...]:
    """The matcher's catalog (``runbook_match.matchable_catalog``): every built-in not
    replaced by a Published operator copy and every Published operator runbook; never a
    draft, a version in review or a retired runbook.

    ``builtin_overlay`` is the active stack's view of the built-ins
    (:func:`builtin_overlay_of`): in Demo Mode it adds the Demo rule names to the
    built-ins that cover them, as the attachment path's ``runbook_runs.load_catalog``
    does. Operator runbooks are matched exactly as written.

    ``overlay`` substitutes one runbook as if it were Published now (the match
    preview): it takes the place of any runbook with its id, and ``overlay_replaces``
    names the built-in it would replace."""
    published = await library.published_catalog()
    builtins = [
        MatchableRunbook(id=b.id, version=b.version, definition=b.definition, origin="builtin")
        for b in load_builtin_runbooks()
    ]
    if builtin_overlay is not None:
        builtins = list(builtin_overlay(builtins))
    operators = [
        MatchableRunbook(id=p.runbook.id, version=p.live.version, definition=p.live.definition,
                         origin=p.runbook.origin, published_at=p.live.published_at)
        for p in published
    ]
    replaced = {p.runbook.replaces for p in published if p.runbook.replaces}
    if overlay is not None:
        builtins = [b for b in builtins if b.id != overlay.id]
        operators = [o for o in operators if o.id != overlay.id]
        replaced.discard(overlay.id)
        if overlay_replaces:
            replaced.add(overlay_replaces)
        operators.append(overlay)
    return matchable_catalog(builtins, operators, replaced_builtin_ids=replaced)


async def validation_warnings_for(
    library: Any,
    defn: RunbookDefinition,
    *,
    replaces: str | None = None,
    builtin_overlay: BuiltinOverlay | None = None,
) -> list[RunbookIssue]:
    """:func:`validation_warnings` against the active library view (Round 21, RBS-D14): the
    matchable catalogue as the active stack sees it, and the built-ins Rules can still give a
    case to, compared as they ship. A library that cannot be read gives no warnings, never an
    error."""
    try:
        catalogue = await matchable(library, builtin_overlay=builtin_overlay)
    except Exception as exc:  # noqa: BLE001 - warnings are advice; a read failure gives none
        logger.info("runbook validation warnings not computed: %s", str(exc)[:200])
        return []
    live_builtin_ids = {e.id for e in catalogue if e.origin == "builtin"}
    shipped = [
        MatchableRunbook(id=b.id, version=b.version, definition=b.definition, origin="builtin")
        for b in load_builtin_runbooks() if b.id in live_builtin_ids
    ]
    try:
        return validation_warnings(defn, published=catalogue, builtins=shipped, replaces=replaces)
    except Exception as exc:  # noqa: BLE001 - never turn advice into an error
        logger.info("runbook validation warnings not computed: %s", str(exc)[:200])
        return []


# --------------------------------------------------------------------------- #
# Library list.
# --------------------------------------------------------------------------- #
def _matches_query(summary: RunbookSummary, query: str) -> bool:
    if not query:
        return True
    haystack = " ".join([
        summary.id, summary.title, summary.summary, summary.owner or "",
        *summary.applies_to.rule_ids, *summary.applies_to.mitre,
    ]).casefold()
    return all(term in haystack for term in query.casefold().split())


def _matches_state(summary: RunbookSummary, wanted: str | None) -> bool:
    if not wanted:
        return True
    if wanted == "draft":
        return summary.draft_version is not None
    if wanted == "in_review":
        return summary.in_review_version is not None
    if wanted == "trial":
        # Round 17: every runbook with a trial that has not ended, published or not.
        return summary.trial is not None and summary.trial.phase != "ended"
    if wanted == "published":
        return summary.live_version is not None
    if wanted == "retired":
        return summary.retired
    return False


def library(
    snap: CatalogSnapshot,
    *,
    can_see_unpublished: bool,
    runs_30d: Mapping[str, int] | None,
    q: str = "",
    state: str | None = None,
    origin: str | None = None,
    show_replaced: bool = False,
    migration: Any = None,
    trials: Mapping[str, RunbookTrialSummary] | None = None,
    can_read_cases: bool = True,
) -> RunbookLibrary:
    """``GET /api/runbooks`` (the new shape). Built-ins are always listed (there is no
    empty library) except those a Published copy replaces, which appear only with
    ``show_replaced``. ``runs_30d`` is ``None`` when the viewer cannot read cases.
    ``trials`` maps a runbook id to its current trial (Round 17)."""
    out: list[RunbookSummary] = []

    def _runs(runbook_id: str) -> int | None:
        return None if runs_30d is None else int(runs_30d.get(runbook_id, 0))

    for item in snap.builtins:
        replaced_by = snap.replaced_by.get(item.id)
        if replaced_by and not show_replaced:
            continue
        out.append(builtin_summary(item, replaced_by=replaced_by, runs_30d=_runs(item.id)))
    for row in snap.rows:
        if row.id in BUILTIN_RUNBOOK_IDS:
            continue  # a built-in always wins an id collision; never listed twice
        summary = summary_from_row(row, can_see_unpublished=can_see_unpublished, runs_30d=_runs(row.id),
                                   trial=(trials or {}).get(row.id), can_read_cases=can_read_cases)
        if summary is not None:
            out.append(summary)
    query = (q or "").strip()
    picked = [
        s for s in out
        if _matches_query(s, query) and _matches_state(s, state) and (not origin or s.origin == origin)
    ]
    picked.sort(key=lambda s: (s.title.casefold(), s.id))
    return RunbookLibrary(runbooks=picked, migration=migration)


# --------------------------------------------------------------------------- #
# Definitions from a request body.
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class BodyDefinition:
    """A definition read from ``{definition}`` or ``{source}``: the definition, the
    parser's own issues (unknown keys, malformed values), whether it came from source,
    and the front matter version (ignored by every write)."""

    definition: RunbookDefinition
    parse_issues: tuple[RunbookIssue, ...] = ()
    from_source: bool = False
    version: int | None = None


def _one_of(definition: Any, source: Any) -> None:
    if definition is not None and source is not None:
        raise invalid([RunbookIssue(path="source", code="invalid",
                                    message="Send either a definition or Markdown source, not both.")])
    if definition is None and source is None:
        raise invalid([RunbookIssue(path="source", code="required",
                                    message="Send a definition or Markdown source.")])


def definition_from_body(definition: RunbookDefinition | None, source: str | None) -> BodyDefinition:
    """The definition a body carries. Markdown that cannot be turned into a definition
    is ``422 runbook_invalid`` with the parser's issues (nothing is stored)."""
    _one_of(definition, source)
    if definition is not None:
        return BodyDefinition(definition=definition)
    parsed = parse_runbook_markdown(str(source))
    if parsed.definition is None:
        raise invalid(list(parsed.issues) or [RunbookIssue(
            path="source", code="parse", message="The Markdown could not be read as a runbook.",
        )])
    return BodyDefinition(definition=parsed.definition, parse_issues=tuple(parsed.issues),
                          from_source=True, version=parsed.version)


def _informational(issue: RunbookIssue) -> bool:
    """A parser note that never stops a write: the front matter ``version``, which
    every write ignores (the server numbers versions), so its "ignored" note informs
    and refuses nothing."""
    return issue.path == "version" and issue.message == VERSION_IGNORED_MESSAGE


def blocking_parse_issues(parsed: BodyDefinition) -> list[RunbookIssue]:
    """The parser issues that refuse a create or a draft save (``422 runbook_invalid``):
    every issue except the informational ones (:func:`_informational`). An unknown key
    or a malformed value still refuses, so nothing in the source is silently dropped."""
    return [i for i in parsed.parse_issues if not _informational(i)]


def with_review_default(defn: RunbookDefinition, default_days: int) -> RunbookDefinition:
    """A new operator runbook takes the configured review cadence (E6) unless its
    definition states one."""
    if "review_every_days" in defn.model_fields_set:
        return defn
    return defn.model_copy(update={"review_every_days": int(default_days)})


def with_review_carried(defn: RunbookDefinition, doc: Any, default_days: int) -> RunbookDefinition:
    """A saved draft that does not state its review cadence keeps the one the runbook
    already has (its working version's, else the live or retired one's), and only a
    runbook with none takes the configured default: leaving the field out of an edit
    never resets the cadence to the model's 180 days."""
    if "review_every_days" in defn.model_fields_set:
        return defn
    current = working_version(doc) or doc.live or doc.retired_version
    days = current.definition.review_every_days if current is not None else default_days
    return defn.model_copy(update={"review_every_days": int(days)})


def validation_origin(defn: RunbookDefinition) -> ViewerOrigin:
    """The origin a definition is checked as: ``builtin`` for a built-in's own bundled
    text (its Source and Preview are checked as what they are, so the read-only view
    never reports the built-in's id as taken), else ``operator``. A built-in's id with
    any other text is an operator runbook claiming a taken id, and is reported."""
    item = builtin_runbook(defn.id)
    if item is not None and content_hash(normalise_definition(defn)) == item.content_hash:
        return "builtin"
    return "operator"


def draft_blocking_issues(defn: RunbookDefinition, *, origin: str) -> list[RunbookIssue]:
    """The issues that stop a DRAFT from being stored: its identity (a missing,
    reserved, built-in or malformed id), its size and the 400-step limit (SPEC
    §4.10.5). Every other content problem is allowed in a draft (the editor lists it)
    and blocks only submit and publish."""
    issues = validate_runbook(defn, origin=origin)
    return [
        i for i in issues
        if i.path == "id" or i.code == ISSUE_SOURCE_SIZE or (i.path == "steps" and i.code == ISSUE_TOO_MANY)
    ]


def validation(defn: RunbookDefinition, parse_issues: Iterable[RunbookIssue] = (),
               *, origin: str = "operator", version: int | None = None,
               prompt_budget: int = MAX_RUNBOOK_PROMPT_CHARS,
               warnings: Iterable[RunbookIssue] = ()) -> RunbookValidation:
    """``POST /api/runbooks/validate``: every issue (the parser's first) and the
    investigator guidance length against ``prompt_budget``, the investigator guidance
    limit in force (``runbooks.investigator_guidance_max_chars``, read by the route at
    run time). The length is a measure for the editor's meter, never an issue: a
    version over the limit can be published for people, and the investigator is not
    given it. ``warnings`` (Round 21, :func:`validation_warnings`) never block anything.
    Nothing is written."""
    issues = [*parse_issues, *validate_runbook(defn, origin=origin, version=version)]
    return RunbookValidation(issues=issues, prompt_chars=prompt_chars(defn, version),
                             prompt_budget=int(prompt_budget), warnings=list(warnings))


#: Round 21 (R21-RBS SPEC 9.6): the most shared-rule warnings listed one by one.
SHARED_RULE_WARNINGS_MAX = 10
WARNING_SHARED_RULE = "shared_rule"
WARNING_DUPLICATES_BUILTIN = "duplicates_builtin"


def _rule_entries(defn: RunbookDefinition) -> list[str]:
    out: list[str] = []
    for raw in defn.applies_when.rule_ids or []:
        if isinstance(raw, str) and raw.strip() and raw.strip() not in out:
            out.append(raw.strip())
    return out


def validation_warnings(
    defn: RunbookDefinition,
    *,
    published: Iterable[MatchableRunbook],
    builtins: Iterable[MatchableRunbook],
    replaces: str | None = None,
) -> list[RunbookIssue]:
    """The editor's non-blocking warnings for ``defn`` (Round 21, R21-RBS, RBS-D14, SPEC 9.6).
    Pure.

    * ``shared_rule``: a rule value ``defn`` names that a Published runbook (``published``, the
      matchable catalogue as the active stack sees it) also names, other than ``defn`` itself
      and the built-in it replaces: Rules gives the case to the runbook with the higher
      priority. At most 10, then one line with the count of the others.
    * ``duplicates_builtin``: ``defn`` names the same rules and priority as a built-in
      (``builtins``, as they ship) and does not replace it: cases go to whichever was published
      last."""
    out: list[RunbookIssue] = []
    entries = _rule_entries(defn)
    if not entries:
        return out
    others = [
        e for e in published
        if e.id != defn.id and e.id != replaces and not e.definition.applies_when.always
    ]
    by_rule: dict[str, list[MatchableRunbook]] = {}
    for other in others:
        for rule in _rule_entries(other.definition):
            by_rule.setdefault(rule, []).append(other)
    shared: list[tuple[int, str, MatchableRunbook]] = []
    for index, rule in enumerate(defn.applies_when.rule_ids or []):
        if not isinstance(rule, str) or not rule.strip():
            continue
        holders = by_rule.get(rule.strip())
        if not holders or any(s[1] == rule.strip() for s in shared):
            continue
        holder = sorted(holders, key=lambda e: (-int(e.definition.priority), e.id))[0]
        shared.append((index, rule.strip(), holder))
    for index, rule, holder in shared[:SHARED_RULE_WARNINGS_MAX]:
        out.append(RunbookIssue(
            path=f"applies_when.rule_ids[{index}]", code=WARNING_SHARED_RULE,
            message=(f"Rule {rule} is also in {holder.title}, which is published. Rules gives it to the "
                     "runbook with the higher priority; the other methods let techniques and words decide."),
        ))
    if len(shared) > SHARED_RULE_WARNINGS_MAX:
        more = len(shared) - SHARED_RULE_WARNINGS_MAX
        out.append(RunbookIssue(
            path="applies_when.rule_ids", code=WARNING_SHARED_RULE,
            message=(f"{more:,} more rule is shared with other runbooks." if more == 1
                     else f"{more:,} more rules are shared with other runbooks."),
        ))
    wanted = set(entries)
    for builtin in builtins:
        if builtin.id in (defn.id, replaces) or builtin.definition.applies_when.always:
            continue
        theirs = set(_rule_entries(builtin.definition))
        if theirs and theirs == wanted and int(builtin.definition.priority) == int(defn.priority):
            out.append(RunbookIssue(
                path="applies_when.rule_ids", code=WARNING_DUPLICATES_BUILTIN,
                message=(f"This runbook has the same rules and priority as the built-in {builtin.title} and "
                         "does not replace it. Cases go to whichever was published last. Set Replaces to "
                         "the built-in, or change the rules or the priority."),
            ))
            break
    return out


def _builtin_fallback(runbook_id: str) -> bool:
    item = builtin_runbook(runbook_id)
    return item is not None and bool(item.definition.applies_when.always)


def apply_guidance_budget(summaries: Iterable[RunbookSummary], live_chars: Mapping[str, int],
                          budget: int, fallback_ids: Collection[str] = frozenset()) -> None:
    """Mark each library row with its live version's investigator rendering length and
    whether it is over ``budget`` (Round 17): such a runbook guides people only.
    ``live_chars`` maps an operator runbook id to its live version's ``prompt_chars``
    (a built-in row already carries its own). A row without a live version is never
    marked, and neither is a fallback (Applies when: always, ``fallback_ids`` for the
    operator runbooks): the investigator is never given a fallback, at any length, so
    its length is never the reason."""
    for summary in summaries:
        if summary.live_version is None or summary.state != "published":
            summary.prompt_chars = None
            summary.over_guidance_budget = False
            continue
        if summary.origin != "builtin":
            chars = live_chars.get(summary.id)
            summary.prompt_chars = int(chars) if chars is not None else None
            fallback = summary.id in fallback_ids
        else:
            fallback = _builtin_fallback(summary.id)
        summary.over_guidance_budget = (
            not fallback and summary.prompt_chars is not None and summary.prompt_chars > int(budget)
        )


def guidance_over_budget(snap: "CatalogSnapshot", live_chars: Mapping[str, int],
                         budget: int, fallback_ids: Collection[str] = frozenset()) -> RunbookGuidanceOverBudget:
    """The Published runbooks the investigator would not be given at ``budget`` (Round
    17): every live operator version and every built-in no Published copy replaces
    whose investigator rendering is longer than ``budget``, a fallback aside (Applies
    when: always, ``fallback_ids`` for the operator runbooks; the investigator is never
    given one at any length). Counted from the stored ``prompt_chars``; nothing is
    rendered or written."""
    over: list[str] = []
    for item in snap.builtins:
        if (item.id not in snap.replaced_by and not item.definition.applies_when.always
                and int(item.prompt_chars) > int(budget)):
            over.append(item.id)
    for row in snap.rows:
        if row.id in BUILTIN_RUNBOOK_IDS or row.live_version is None or row.id in fallback_ids:
            continue
        chars = live_chars.get(row.id)
        if chars is not None and int(chars) > int(budget):
            over.append(row.id)
    over.sort()
    return RunbookGuidanceOverBudget(budget=int(budget), count=len(over), runbook_ids=over)


def publishable_issues(defn: RunbookDefinition, *, origin: str, version: int) -> list[RunbookIssue]:
    return validate_runbook(defn, origin=origin, version=version)


# --------------------------------------------------------------------------- #
# Version documents.
# --------------------------------------------------------------------------- #
def new_version(defn: RunbookDefinition, *, number: int, state: str, author: str, now: str,
                import_notes: Iterable[str] = ()) -> RunbookVersionDoc:
    """A stored version of ``defn`` in its canonical form: the normalised definition,
    its Markdown export, its content hash and its guidance length."""
    canonical = normalise_definition(defn)
    return RunbookVersionDoc(
        version=number,
        state=state,  # type: ignore[arg-type]
        definition=canonical,
        source=export_runbook_markdown(canonical, version=number),
        content_hash=content_hash(canonical),
        author=author,
        created_at=now,
        import_notes=list(import_notes),
        prompt_chars=prompt_chars(canonical, number),
    )


def _replace_version(doc: Any, number: int, new: RunbookVersionDoc | None) -> list[RunbookVersionDoc]:
    out = [v for v in doc.versions if v.version != number]
    if new is not None:
        out.append(new)
    return sorted(out, key=lambda v: v.version)


def working_version(doc: Any) -> RunbookVersionDoc | None:
    """The version being written or reviewed (a draft, else one in review)."""
    return doc.draft or doc.in_review


def stored_hash(version: RunbookVersionDoc) -> str:
    return version.content_hash or content_hash(version.definition)


# --------------------------------------------------------------------------- #
# Who wrote a version (separation of duties, D35).
# --------------------------------------------------------------------------- #
#: The stored runbook's record of every person who saved each version's text, as
#: ``{"<version>": [username, ...]}`` in first-save order. ``StoredRunbook`` keeps
#: fields it does not declare, so this is additive: a document written before it
#: existed (or by the migration) falls back to the version's ``author``.
EDITORS_FIELD = "version_editors"


def version_editors(doc: Any, number: int) -> tuple[str, ...]:
    """Everyone who wrote version ``number``'s text: each person who saved it, and its
    ``author`` (the last one). With ``runbooks.require_distinct_approver`` on, none of
    them may publish it (D35): a one-word edit by a second person never lets the first
    writer approve their own text, and the second writer cannot approve it either."""
    names: list[str] = []
    raw = (getattr(doc, "model_extra", None) or {}).get(EDITORS_FIELD)
    if isinstance(raw, Mapping):
        listed = raw.get(str(int(number)))
        if isinstance(listed, list):
            names = [n for n in listed if isinstance(n, str) and n]
    version = doc.version(int(number))
    if version is not None and version.author:
        names.append(version.author)
    return tuple(dict.fromkeys(names))


def with_editors(doc: Any, number: int, names: Iterable[str]) -> Any:
    """``doc`` with version ``number``'s writers set to ``names`` (blank names, such as
    the anonymous caller of the no-auth profile, are not recorded). Entries of versions
    the document no longer holds are dropped."""
    raw = (getattr(doc, "model_extra", None) or {}).get(EDITORS_FIELD)
    held = {str(v.version) for v in doc.versions}
    out: dict[str, list[str]] = {}
    if isinstance(raw, Mapping):
        for key, listed in raw.items():
            if key in held and isinstance(listed, list):
                kept = [n for n in listed if isinstance(n, str) and n]
                if kept:
                    out[str(key)] = kept
    cleaned = list(dict.fromkeys(n for n in names if isinstance(n, str) and n))
    if cleaned and str(int(number)) in held:
        out[str(int(number))] = cleaned
    else:
        out.pop(str(int(number)), None)
    return doc.model_copy(update={EDITORS_FIELD: out})


# --------------------------------------------------------------------------- #
# Transitions (pure; never write).
# --------------------------------------------------------------------------- #
def _touch(doc: Any, actor: str, now: str) -> dict[str, Any]:
    return {"updated_by": actor, "updated_at": now}


def t_save_draft(doc: Any, defn: RunbookDefinition, *, actor: str, now: str) -> Any:
    """Edit the working version in place (a version in review goes back to draft:
    editing withdraws it from review), or create the next version as a draft when
    there is none (editing a Published runbook creates a draft, D39). The saver joins
    the version's writers (:func:`version_editors`); a new draft's only writer is the
    saver, because the live text it starts from was already approved."""
    if defn.id != doc.id:
        raise invalid([RunbookIssue(path="id", code="invalid",
                                    message=f"The id cannot change. Keep '{doc.id}'.")])
    working = working_version(doc)
    if working is not None:
        number = working.version
        notes = list(working.import_notes)
        review_notes = list(working.review_notes)
        editors = [*version_editors(doc, number), actor]
    else:
        number = doc.next_version_number()
        notes, review_notes = [], []
        editors = [actor]
    version = new_version(defn, number=number, state="draft", author=actor, now=now, import_notes=notes)
    version = version.model_copy(update={"review_notes": review_notes})
    updated = doc.model_copy(update={"versions": _replace_version(doc, number, version), **_touch(doc, actor, now)})
    return with_editors(updated, number, editors)


def unchanged_save(doc: Any, defn: RunbookDefinition) -> bool:
    """True when saving ``defn`` would change no text: it equals the working version
    (a draft or a version in review), or, when there is none, the live version. Such a
    save (an autosave, a Save pressed twice) writes nothing and records nothing; in
    particular it never takes a version out of review or opens an identical draft."""
    current = working_version(doc) or doc.live
    return current is not None and stored_hash(current) == content_hash(normalise_definition(defn))


def t_discard_draft(doc: Any, *, actor: str, now: str) -> tuple[Any | None, RunbookVersionDoc]:
    """Remove the working version. Returns ``(new document, removed version)``; the new
    document is ``None`` when nothing else is left (a never-published runbook
    disappears). Published history is never deleted.

    Round 19: when the removed version is a Move back to trial copy (``copied_from``
    M) and the runbook is left with no live, retired or working version (it was moved
    back with No version meanwhile), version M becomes ``retired``, so the runbook reads
    Retired and can be restored instead of vanishing from every list
    (:func:`discard_retired_version` names it)."""
    working = working_version(doc)
    if working is None:
        raise state_error("There is no draft to discard.")
    remaining = [v for v in doc.versions if v.version != working.version]
    if not remaining:
        return None, working
    left = doc.model_copy(update={"versions": remaining, **_touch(doc, actor, now)})
    copied = working.copied_from
    if (copied is not None and left.live is None and left.retired_version is None
            and working_version(left) is None):
        source = left.version(int(copied))
        if source is not None and source.state == "superseded":
            retired = source.model_copy(update={"state": "retired", "retired_by": actor, "retired_at": now})
            left = left.model_copy(update={"versions": _replace_version(left, int(copied), retired)})
    return with_editors(left, working.version, ()), working


def discard_retired_version(before: Any, after: Any | None) -> int | None:
    """The version a discard retired (Round 19, :func:`t_discard_draft`), or None."""
    if after is None:
        return None
    was = {v.version: v.state for v in before.versions}
    for item in after.versions:
        if item.state == "retired" and was.get(item.version) == "superseded":
            return int(item.version)
    return None


def _require_version(doc: Any, number: int) -> RunbookVersionDoc:
    version = doc.version(int(number))
    if version is None:
        raise version_not_found(int(number))
    return version


def t_submit(doc: Any, number: int, *, actor: str, now: str) -> Any:
    """A valid draft goes to review."""
    version = _require_version(doc, number)
    if version.state != "draft":
        raise state_error(f"Only a draft can be sent for review; version {number:,} is "
                          f"{_STATE_WORDS[version.state]}.")
    if doc.in_review is not None:
        raise state_error(f"Version {doc.in_review.version:,} is already in review.")
    issues = publishable_issues(version.definition, origin=doc.origin, version=number)
    if issues:
        raise issues_error(issues, version.definition, number)
    updated = version.model_copy(update={"state": "in_review", "submitted_by": actor, "submitted_at": now})
    return doc.model_copy(update={"versions": _replace_version(doc, number, updated), **_touch(doc, actor, now)})


_STATE_WORDS = {
    "draft": "a draft", "in_review": "in review", "published": "published",
    "superseded": "an earlier version", "retired": "retired",
}


def t_publish(doc: Any, number: int, *, actor: str, now: str, expected_hash: str | None,
              require_distinct_approver: bool) -> Any:
    """Make a draft or in-review version the live one (``runbooks:publish``).

    Refused when the version is not a draft or in review (``runbook_state``), when
    ``expected_hash`` names other text than the stored version (``runbook_conflict``),
    when a second approver is required and the publisher wrote any of the version
    (``runbook_distinct_approver``, :func:`version_editors`), and when the version has
    any validation issue (``runbook_invalid``): only valid, reviewed text is ever
    trusted (#9). A version over the investigator guidance limit can be published
    (Round 17): people run it, and the investigator is not given it (``over_budget``).
    The previous live version becomes ``superseded``; a retired one is superseded too (publishing un-retires the
    runbook). Publishing counts as a review: the next review falls due
    ``review_every_days`` from now."""
    version = _require_version(doc, number)
    if version.state not in ("draft", "in_review"):
        raise state_error(f"Version {number:,} is {_STATE_WORDS[version.state]}, so it cannot be published.")
    if expected_hash is not None and expected_hash != stored_hash(version):
        raise CatalogError(409, "runbook_conflict",
                           "This version changed after you reviewed it. Reload it and review it again.")
    if require_distinct_approver:
        if not actor:
            raise CatalogError(403, "runbook_distinct_approver",
                               "Publishing needs a second person, and this request is not signed in.")
        if actor in version_editors(doc, number):
            raise CatalogError(403, "runbook_distinct_approver",
                               "You wrote or edited this version, so another person with publish rights "
                               "must publish it.")
    issues = publishable_issues(version.definition, origin=doc.origin, version=number)
    if issues:
        raise issues_error(issues, version.definition, number)
    stamp = _parse_ts(now) or now_utc()
    versions: list[RunbookVersionDoc] = []
    for item in doc.versions:
        if item.version == number:
            item = item.model_copy(update={
                "state": "published", "published_by": actor, "published_at": now,
                "prompt_chars": prompt_chars(item.definition, number),
                "content_hash": stored_hash(item),
            })
        elif item.state in ("published", "retired"):
            item = item.model_copy(update={"state": "superseded", "superseded_at": now})
        versions.append(item)
    due = stamp + timedelta(days=int(version.definition.review_every_days))
    return doc.model_copy(update={
        "versions": versions,
        "last_reviewed_at": now,
        "last_reviewed_by": actor,
        "review_due_at": _iso(due),
        **_touch(doc, actor, now),
    })


def t_reject(doc: Any, number: int, reason: str, *, actor: str, now: str) -> Any:
    """A version in review goes back to draft with the reviewer's reason (required:
    a blank one tells the author nothing, ``422 runbook_invalid``)."""
    text = (reason or "").strip()
    if not text:
        raise invalid([RunbookIssue(path="reason", code="required",
                                    message="Give a reason so the author knows what to change.")])
    version = _require_version(doc, number)
    if version.state != "in_review":
        raise state_error(f"Only a version in review can be sent back; version {number:,} is "
                          f"{_STATE_WORDS[version.state]}.")
    note = RunbookReviewNote(by=actor, at=now, text=text)
    updated = version.model_copy(update={
        "state": "draft", "review_notes": [*version.review_notes, note],
    })
    return doc.model_copy(update={"versions": _replace_version(doc, number, updated), **_touch(doc, actor, now)})


def t_retire(doc: Any, *, actor: str, now: str) -> Any:
    """The live version is retired: the runbook stops matching; runs keep working."""
    live = doc.live
    if live is None:
        raise state_error("Only a published runbook can be retired.")
    updated = live.model_copy(update={"state": "retired", "retired_by": actor, "retired_at": now})
    return doc.model_copy(update={"versions": _replace_version(doc, live.version, updated), **_touch(doc, actor, now)})


def t_restore(doc: Any, *, actor: str, now: str) -> Any:
    """The retired version is live again (``runbooks:publish``). It is checked again
    first: only valid text is ever made live."""
    retired = doc.retired_version
    if retired is None or doc.live is not None:
        raise state_error("Only a retired runbook can be restored.")
    issues = publishable_issues(retired.definition, origin=doc.origin, version=retired.version)
    if issues:
        raise issues_error(issues, retired.definition, retired.version)
    updated = retired.model_copy(update={"state": "published", "retired_by": None, "retired_at": None})
    return doc.model_copy(update={"versions": _replace_version(doc, retired.version, updated), **_touch(doc, actor, now)})


def t_reviewed(doc: Any, *, actor: str, now: str) -> Any:
    """Mark reviewed: records the reviewer and time without a new version."""
    live = doc.live
    if live is None:
        raise state_error("Only a published runbook can be marked reviewed.")
    stamp = _parse_ts(now) or now_utc()
    due = stamp + timedelta(days=int(live.definition.review_every_days))
    return doc.model_copy(update={
        "last_reviewed_at": now, "last_reviewed_by": actor, "review_due_at": _iso(due),
        **_touch(doc, actor, now),
    })


def t_restore_version(doc: Any, number: int, *, actor: str, now: str) -> Any:
    """A new draft from version ``number`` (any state). Refused while another draft or
    a version in review exists, so nobody's work is overwritten."""
    source = _require_version(doc, number)
    working = working_version(doc)
    if working is not None:
        raise state_error(f"Version {working.version:,} is still {_STATE_WORDS[working.state]}. "
                          "Discard or publish it first.")
    created = new_version(source.definition, number=doc.next_version_number(), state="draft",
                          author=actor, now=now)
    updated = doc.model_copy(update={"versions": _replace_version(doc, created.version, created),
                                     **_touch(doc, actor, now)})
    # The restored text was published once, so it was approved; the restorer is its
    # only new writer.
    return with_editors(updated, created.version, [actor])


# --------------------------------------------------------------------------- #
# Round 19: Move back to trial (D28: the live text is copied, never edited in place).
# --------------------------------------------------------------------------- #
RETURN_ONLY_LIVE = "Only the live version can be moved back to trial."
RETURN_HAS_WORKING = (
    "This runbook has a draft or a version in review. Discard it, or publish it, before moving the "
    "live version back to trial."
)
RETURN_NO_PREVIOUS = "There is no earlier published version to make live. Choose No version meanwhile."


def previous_published(doc: Any, number: int) -> RunbookVersionDoc | None:
    """The highest-numbered version below ``number`` that was published once and is
    now ``superseded`` (what Move back to trial makes live again), or None."""
    found = [
        v for v in doc.versions
        if v.version < int(number) and v.state == "superseded" and v.published_at
    ]
    return max(found, key=lambda v: v.version) if found else None


def previous_invalid(version: RunbookVersionDoc) -> CatalogError:
    return invalid(
        publishable_issues(version.definition, origin="operator", version=version.version),
        message=(f"Version {version.version:,} has problems to fix, so it cannot be made live again. "
                 "Choose No version meanwhile."),
    )


def t_return_to_trial(doc: Any, number: int, *, meanwhile: str, reason: str, actor: str, now: str) -> Any:
    """Move the live version ``number`` back to trial (``runbooks:publish``, D28).

    Version ``number`` is withdrawn (``superseded`` with ``withdrawn_by``, ``_at`` and
    ``_reason``); its text is copied to the next version number, in review, with
    ``copied_from`` ``number`` (published text never changes in place, so a later Send
    back and edit never rewrites it). With ``meanwhile`` ``previous`` the highest earlier
    published version is checked again and made live (``reinstated_by``, ``_at``); with
    ``none`` no version of this runbook is live. The copy's writers are the live text's
    writers (:func:`version_editors`), so its later publish keeps the distinct-approver
    rule; the withdrawer is not added. Review dates are not changed."""
    live = doc.live
    if live is None or int(live.version) != int(number):
        raise state_error(RETURN_ONLY_LIVE)
    if working_version(doc) is not None:
        raise state_error(RETURN_HAS_WORKING)
    restored = None
    if meanwhile == "previous":
        restored = previous_published(doc, number)
        if restored is None:
            raise state_error(RETURN_NO_PREVIOUS)
        if publishable_issues(restored.definition, origin=doc.origin, version=restored.version):
            raise previous_invalid(restored)
    next_number = doc.next_version_number()
    copy = new_version(live.definition, number=next_number, state="in_review", author=live.author, now=now)
    copy = copy.model_copy(update={
        "submitted_by": actor, "submitted_at": now, "copied_from": int(number), "review_notes": [],
    })
    versions: list[RunbookVersionDoc] = []
    for item in doc.versions:
        if item.version == live.version:
            item = item.model_copy(update={
                "state": "superseded", "superseded_at": now, "withdrawn_by": actor, "withdrawn_at": now,
                "withdrawn_reason": (reason or "").strip()[:RUNBOOK_STEP_MAX_REASON_CHARS] or None,
            })
        elif restored is not None and item.version == restored.version:
            item = item.model_copy(update={"state": "published", "reinstated_by": actor, "reinstated_at": now})
        versions.append(item)
    versions.append(copy)
    editors = version_editors(doc, int(number))
    updated = doc.model_copy(update={
        "versions": sorted(versions, key=lambda v: v.version), **_touch(doc, actor, now),
    })
    return with_editors(updated, next_number, editors)


def t_undo_return_to_trial(doc: Any, *, copied: int, number: int, restored: int | None, actor: str,
                           now: str) -> Any:
    """Undo :func:`t_return_to_trial` when its trial could not start (D4): the copy
    ``copied`` (in review, ``copied_from`` ``number``) is removed, version ``number``
    is live again with its withdrawn fields cleared, and ``restored`` (if any) is
    ``superseded`` again with its reinstated fields cleared."""
    copy = doc.version(int(copied))
    if copy is None or copy.state != "in_review" or copy.copied_from != int(number):
        raise state_error("The version moved back to trial changed, so the move cannot be undone.")
    source = doc.version(int(number))
    if source is None or source.state != "superseded":
        raise state_error("The withdrawn version changed, so the move cannot be undone.")
    versions: list[RunbookVersionDoc] = []
    for item in doc.versions:
        if item.version == int(copied):
            continue
        if restored is not None and item.version == int(restored) and item.state == "published":
            item = item.model_copy(update={"state": "superseded", "reinstated_by": None, "reinstated_at": None})
        elif item.version == int(number):
            item = item.model_copy(update={
                "state": "published", "superseded_at": None, "withdrawn_by": None, "withdrawn_at": None,
                "withdrawn_reason": None,
            })
        versions.append(item)
    if sum(1 for v in versions if v.state == "published") != 1:
        raise state_error("Another version is live now, so the move cannot be undone.")
    updated = doc.model_copy(update={"versions": versions, **_touch(doc, actor, now)})
    return with_editors(updated, int(copied), ())


def new_operator_runbook(defn: RunbookDefinition, *, actor: str, now: str, origin: str = "operator",
                         replaces: str | None = None, derived_from: RunbookRef | None = None,
                         import_notes: Iterable[str] = (), editors: Iterable[str] = (),
                         review_due_at: str | None = None) -> Any:
    """A new library document holding ``defn`` as its version 1 draft, written by
    ``actor`` and ``editors`` (the writers of unapproved text it copies).
    ``review_due_at`` is set for imported content, which is due at once (D38)."""
    version = new_version(defn, number=1, state="draft", author=actor, now=now, import_notes=import_notes)
    doc = StoredRunbook(
        id=version.definition.id,
        origin=origin,  # type: ignore[arg-type]
        versions=[version],
        replaces=replaces,
        derived_from=derived_from,
        review_due_at=review_due_at,
        created_at=now,
        created_by=actor,
        updated_at=now,
        updated_by=actor,
    )
    return with_editors(doc, 1, [*editors, actor])


# --------------------------------------------------------------------------- #
# Duplicate and import.
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class CopyPlan:
    definition: RunbookDefinition
    derived_from: RunbookRef
    replaces: str | None
    #: The writers of the copied text when it was never approved (a draft or a version
    #: in review): they stay its writers in the copy, so copying a draft never lets its
    #: own writer publish it alone (D35).
    editors: tuple[str, ...] = ()


def duplicate_plan(source_id: str, source_doc: Any | None, taken: set[str]) -> CopyPlan:
    """The copy "Duplicate to customise" makes: a built-in's copy is ``<id>-custom``
    and replaces the built-in once Published; an operator runbook's copy is
    ``<id>-custom`` too, titled "(copy)", and replaces nothing. The copy is of the
    live version, else the working version, else the retired one."""
    item = builtin_runbook(source_id)
    if item is not None:
        new_id = copy_runbook_id(item.id, taken)
        defn = item.definition.model_copy(update={"id": new_id})
        return CopyPlan(defn, RunbookRef(id=item.id, version=item.version), item.id)
    if source_doc is None:
        raise not_found(source_id)
    version = source_doc.live or working_version(source_doc) or source_doc.retired_version
    if version is None:  # pragma: no cover - a stored runbook always has a version
        raise not_found(source_id)
    new_id = copy_runbook_id(source_doc.id, taken)
    title = version.definition.title
    copy_title = f"{title} (copy)"
    defn = version.definition.model_copy(update={
        "id": new_id, "title": copy_title if len(copy_title) <= 120 else title,
    })
    unapproved = version.state in ("draft", "in_review")
    return CopyPlan(defn, RunbookRef(id=source_doc.id, version=version.version), None,
                    editors=version_editors(source_doc, version.version) if unapproved else ())


def _unique_suffixed(base: str, suffix: str, taken: set[str]) -> str:
    candidate, n = fit_id(base, suffix), 2
    while candidate in taken or is_reserved_id(candidate):
        candidate = fit_id(base, f"{suffix}-{n}")
        n += 1
    return candidate


@dataclass(frozen=True)
class ImportPlan:
    definition: RunbookDefinition
    replaces: str | None
    notes: tuple[str, ...]


def import_plan(source: str, taken: set[str], *, review_default: int) -> ImportPlan:
    """What ``POST /api/runbooks/import`` stores (SPEC §4.10.13): always a new Draft,
    never published (#9). The front matter ``version`` is ignored. An id that is
    reserved, that a built-in holds or that the library already holds is renamed
    (a built-in's copy records that it replaces the built-in), and every parse and
    content problem is kept as an import note instead of being dropped. Markdown that
    cannot be read as a runbook, or whose id is malformed, is ``422 runbook_invalid``."""
    parsed = parse_runbook_markdown(source)
    if parsed.definition is None:
        raise invalid(list(parsed.issues) or [RunbookIssue(
            path="source", code="parse", message="The Markdown could not be read as a runbook.",
        )])
    defn = with_review_default(parsed.definition, review_default)
    notes: list[str] = []
    replaces: str | None = None
    rid = defn.id
    if is_reserved_id(rid):
        rid = _unique_suffixed(rid, "-imported", taken)
        notes.append(f"Renamed to '{rid}' because the id '{defn.id}' is reserved.")
    elif rid in BUILTIN_RUNBOOK_IDS:
        replaces = rid
        rid = copy_runbook_id(rid, taken)
        notes.append(f"Renamed to '{rid}' because a built-in runbook has the id '{defn.id}'. "
                     "Publishing it replaces that built-in.")
    elif rid in taken:
        rid = _unique_suffixed(rid, "-imported", taken)
        notes.append(f"Renamed to '{rid}' because a runbook with the id '{defn.id}' already exists.")
    elif not valid_runbook_id(rid, "operator"):
        raise invalid(draft_blocking_issues(defn, origin="imported") or [RunbookIssue(
            path="id", code="invalid", message="The id is not valid.",
        )])
    if rid != defn.id:
        defn = defn.model_copy(update={"id": rid})
    blocking = draft_blocking_issues(defn, origin="imported")
    if blocking:
        raise issues_error(blocking, defn, None)
    notes += [i.message for i in parsed.issues]
    notes += [i.message for i in validate_runbook(defn, origin="imported")]
    return ImportPlan(defn, replaces, tuple(dict.fromkeys(notes)))


# --------------------------------------------------------------------------- #
# Export.
# --------------------------------------------------------------------------- #
def export_file_name(runbook_id: str, version: int) -> str:
    safe = re.sub(r"[^a-z0-9_-]", "-", runbook_id.lower())[:64] or "runbook"
    return f"{safe}-v{int(version)}.md"


def export_markdown(version: RunbookVersionDoc) -> str:
    """The native Markdown form of one version (SPEC §4.10.13), with its version."""
    return export_runbook_markdown(version.definition, version=version.version)


# --------------------------------------------------------------------------- #
# The run ledger: runs in the last 30 days, open runs per version.
# --------------------------------------------------------------------------- #
async def _ledger_rows(runs_store: Any, months: Iterable[str] | None = None) -> tuple[list[Any], bool]:
    """Every ledger row of the retained months (or ``months``), and whether any month
    reached its cap (rows missing, so counts are lower bounds)."""
    rows, capped = await _ledger_months(runs_store, months)
    return rows, bool(capped)


async def _ledger_months(runs_store: Any, months: Iterable[str] | None = None) -> tuple[list[Any], set[str]]:
    """Every ledger row of the retained months (or ``months``), and the months that
    reached their cap (``yyyy-mm``). Each month is its own document, so the months are
    read at once (at most the 13 retained), oldest first."""
    wanted = sorted(set(months if months is not None else retained_months()))
    if not wanted:
        return [], set()
    parts = await asyncio.gather(*(runs_store.read_ledger([month]) for month in wanted))
    rows: list[Any] = []
    capped: set[str] = set()
    for part in parts:
        for month in part:
            rows.extend(month.rows)
            if month.partial:
                capped.add(month.month)
    return rows, capped


def _months_between(start: datetime | None, end: datetime) -> set[str]:
    """The ``yyyy-mm`` months a ``[start, end)`` window touches, within the retained
    ledger months (an open start reaches back to the oldest one)."""
    kept = retained_months()
    first = month_of(_iso(start)) if start is not None else min(kept)
    last = month_of(_iso(end))
    return {m for m in kept if first <= m <= last}


async def ledger_rows(runs_store: Any) -> list[Any]:
    """Every ledger row of the retained months, read once so one request can derive
    several figures from it (a runbook's detail needs both its runs of the last 30 days
    and its open runs per version)."""
    rows, _partial = await _ledger_rows(runs_store)
    return rows


async def runs_started_since(runs_store: Any, since: datetime, *, rows: list[Any] | None = None) -> dict[str, int]:
    """Runs started at or after ``since``, per runbook id (the library's "Runs (30
    days)" column). ``rows`` is a ledger read the caller already holds
    (:func:`ledger_rows`); without it only the months from ``since`` are read."""
    if rows is None:
        first = month_of(_iso(since))
        months = [m for m in retained_months() if m >= first]
        rows, _partial = await _ledger_rows(runs_store, months)
    out: dict[str, int] = {}
    for row in rows:
        started = _parse_ts(row.started_at)
        if started is not None and started >= since:
            out[row.runbook_id] = out.get(row.runbook_id, 0) + 1
    return out


async def open_runs_by_version(runs_store: Any, runbook_id: str, *, rows: list[Any] | None = None) -> dict[int, int]:
    """Active runs pinned to each version of one runbook ("3 open cases stay on v4").
    An active run can have started in any retained month, so every one is read unless
    the caller passes the ``rows`` it already holds (:func:`ledger_rows`)."""
    if rows is None:
        rows = await ledger_rows(runs_store)
    out: dict[int, int] = {}
    for row in rows:
        if row.runbook_id == runbook_id and row.status == "active":
            out[int(row.version)] = out.get(int(row.version), 0) + 1
    return dict(sorted(out.items()))


# --------------------------------------------------------------------------- #
# Cases (read-only).
# --------------------------------------------------------------------------- #
def _as_case(row: Any) -> Any | None:
    if isinstance(row, dict):
        from ..models import Case

        try:
            return Case.model_validate(row)
        except Exception:  # noqa: BLE001 - one damaged document never fails a read
            return None
    return row


def source_types_of(prefs: Any) -> dict[str, str]:
    """Each configured source id to its ``SourceType`` value (``type:`` criteria)."""
    out: dict[str, str] = {}
    for source in getattr(prefs, "sources", None) or []:
        sid = getattr(source, "id", None)
        stype = getattr(source, "source_type", None)
        value = getattr(stype, "value", stype)
        if isinstance(sid, str) and isinstance(value, str):
            out[sid] = value
    return out


async def recent_cases(cases_store: Any, *, days: int, limit: int, activity: str | None = None) -> list[Any]:
    """The newest ``limit`` cases created in the last ``days`` days, newest first. ``activity``
    (``exclude``, Round 19) is passed to a store whose window listing takes it, so open Event
    activity does not fill the read; a store that cannot leaves it to the caller."""
    since = _iso(now_utc() - timedelta(days=days))
    window_args: dict[str, Any] = {}
    if activity is not None:
        try:
            if "activity" in inspect.signature(cases_store.list_window).parameters:
                window_args["activity"] = activity
        except (TypeError, ValueError):
            pass
    rows, _total, _exact = await cases_store.list_window(
        created_from=since, limit=limit, sort_field="created_at", sort_order="desc", **window_args,
    )
    out = []
    for row in rows:
        case = _as_case(row)
        if case is not None:
            out.append(case)
    return out


async def cases_in_window(cases_store: Any, start: datetime | None, end: datetime,
                          *, cap: int = METRICS_MAX_CASES) -> tuple[list[Any], bool]:
    """Every case created in ``[start, end)`` (at most ``cap``) and whether the read
    stopped at the cap. A case whose creation time cannot be placed is left out (it
    cannot be said to fall in any window)."""
    out: list[Any] = []
    cursor: Any = None
    started = False
    truncated = False
    try:
        while not started or cursor is not None:
            started = True
            rows, cursor, _total, _consistency = await cases_store.scan_page(
                limit=_SCAN_PAGE, cursor=cursor, created_from=start, created_to=end,
            )
            for row in rows:
                case = _as_case(row)
                if case is None:
                    continue
                created = _parse_ts(getattr(case, "created_at", None))
                if created is None or created >= end or (start is not None and created < start):
                    continue
                if len(out) >= cap:
                    truncated = True
                    break
                out.append(case)
            if truncated:
                break
    finally:
        if truncated and cursor is not None:
            closer = getattr(cases_store, "close_export_cursor", None)
            if callable(closer):
                try:
                    await closer(cursor)
                except Exception:  # noqa: BLE001 - releasing a scan is best-effort
                    pass
    return out, truncated


def _status(case: Any) -> str:
    raw = getattr(case, "status", None)
    return str(getattr(raw, "value", raw) or "")


def _decided_by(case: Any) -> str:
    raw = getattr(case, "decision_by", None)
    return str(getattr(raw, "value", raw) or "")


def human_handled(case: Any) -> bool:
    """A case that needed a person: still open (automatic closes are terminal at once,
    even inside their objection window), or closed by an analyst. Cases the agent or
    an analyst policy closed are not human-handled."""
    if _status(case) not in TERMINAL_CASE_STATUSES:
        return True
    return _decided_by(case) == "analyst"


def _primary_rule(facts: CaseFacts) -> str | None:
    return facts.rule_values[0] if facts.rule_values else None


# --------------------------------------------------------------------------- #
# Match preview.
# --------------------------------------------------------------------------- #
def _preview_near_miss(evaluation: Any) -> bool:
    """A near miss for the editor: the matcher's rule (at least one criterion matched,
    exactly one failed, ``runbook_match.is_near_miss``), except when the one that
    failed is the rule list. A case from another detection is not "almost" this
    runbook's case; counting every such case would bury the useful near misses (a
    rule that matched with the wrong entity type or severity) under unrelated ones."""
    if not is_near_miss(evaluation):
        return False
    return all(item.criterion != "rule_ids" for item in evaluation.missed)


async def match_preview(
    *,
    library_store: Any,
    cases_store: Any,
    prefs: Any,
    definition: RunbookDefinition,
    origin: ViewerOrigin,
    replaces: str | None,
    fallback: bool,
    builtin_overlay: BuiltinOverlay | None = None,
    method: str | None = None,
    run: Callable[..., Awaitable[Any]] | None = None,
) -> MatchPreview:
    """Which of the last 500 cases of 30 days ``definition`` would get if it were
    Published now (SPEC §4.10.12): "Gets it" (it would win), "Another wins" (it
    matches but another runbook ranks higher, named) and "Near misses" (one criterion
    failed). Pure read: nothing is attached and no metric changes.

    ``builtin_overlay`` is the active stack's view of the built-ins
    (:func:`builtin_overlay_of`). A previewed built-in goes through it too, and its
    own criteria (Another wins, Near misses) are checked as overlaid, so in Demo Mode
    a built-in is previewed with the Demo rule names it is attached on.

    Round 21 (R21-RBS 5.3): ``method`` is the selection method to preview with (the method
    in force when ``None``). Under a method other than Rules the cases are chosen on their
    code path in a worker thread (RBS-D21: the caller holds a selection work slot); AI picks'
    close calls are counted in ``close_calls``, never decided (no model call). ``run`` runs that
    thread (the caller's :meth:`runbook_select.SelectionSlot.run`, so the slot is held until the
    thread returns); :func:`asyncio.to_thread` when ``None``."""
    overlay = MatchableRunbook(id=definition.id, version=1, definition=definition,
                               origin=origin, published_at=iso_now())
    if origin == "builtin":
        overlay = _overlay_one(overlay, builtin_overlay)
        definition = overlay.definition
    catalog = await matchable(library_store, overlay=overlay, overlay_replaces=replaces,
                              builtin_overlay=builtin_overlay)
    cases = await recent_cases(cases_store, days=MATCH_PREVIEW_WINDOW_DAYS, limit=MATCH_PREVIEW_MAX_CASES)
    from .runbook_select import context_from_prefs

    context = replace(context_from_prefs(prefs, method=method), fallback=fallback)
    chosen_method = context.effective_method
    if chosen_method == "rules":
        return _match_preview_cases(cases, catalog, definition, prefs=prefs, fallback=fallback, context=None)
    runner = run if run is not None else asyncio.to_thread
    return await runner(_match_preview_cases, cases, catalog, definition, prefs=prefs,
                        fallback=fallback, context=context)


def _match_preview_cases(
    cases: Sequence[Any], catalog: Sequence[MatchableRunbook], definition: RunbookDefinition, *,
    prefs: Any, fallback: bool, context: Any,
) -> MatchPreview:
    """The match preview's loop over the cases (pure): Rules' matcher (``context`` None), or the
    selection method of ``context`` on each case after its verdict."""
    from .runbook_select import select, selection_input_from_case

    mapping = source_types_of(prefs)
    titles = {item.id: item.title for item in catalog}
    gets: list[MatchPreviewCase] = []
    others: list[MatchPreviewOther] = []
    near: list[MatchPreviewNearMiss] = []
    counts = MatchPreviewCounts()
    close_calls = 0
    for case in cases:
        facts = case_facts_from_case(case, prefs=prefs, source_types=mapping)
        own = evaluate(facts, definition)
        if context is None:
            result = match(facts, catalog, fallback=fallback)
            winner, explanation = result.winner, result.explanation
        else:
            chosen = select(selection_input_from_case(case, prefs, pre_verdict=False, source_types=mapping),
                            catalog, context)
            winner = chosen.winner if chosen.posture != "none" else None
            explanation = chosen.explanation
            close_calls += int(chosen.needs_model)
        case_id = str(getattr(case, "case_id", ""))
        number = str(getattr(case, "case_number", "") or "")
        title = _clip(getattr(case, "title", "") or getattr(case, "summary", "") or "", 200)
        if winner is not None and winner.id == definition.id:
            counts.gets_it += 1
            if len(gets) < MATCH_PREVIEW_MAX_LISTED:
                gets.append(MatchPreviewCase(case_id=case_id, case_number=number, title=title,
                                             explanation=explanation))
        elif own.matches and not (definition.applies_when.always and not fallback):
            counts.another_wins += 1
            if len(others) < MATCH_PREVIEW_MAX_LISTED and winner is not None:
                others.append(MatchPreviewOther(case_id=case_id, case_number=number, title=title,
                                                winner_id=winner.id,
                                                winner_title=titles.get(winner.id, winner.id)))
        elif _preview_near_miss(own):
            counts.near_misses += 1
            if len(near) < MATCH_PREVIEW_MAX_LISTED:
                near.append(MatchPreviewNearMiss(case_id=case_id, case_number=number, title=title,
                                                 failed=list(own.missed)))
    truncated = (counts.gets_it > len(gets) or counts.another_wins > len(others)
                 or counts.near_misses > len(near))
    return MatchPreview(
        considered=len(cases),
        window_label=(f"The last {len(cases):,} cases of the last {MATCH_PREVIEW_WINDOW_DAYS} days"
                      if len(cases) >= MATCH_PREVIEW_MAX_CASES
                      else f"Last {MATCH_PREVIEW_WINDOW_DAYS} days"),
        gets_it=gets, another_wins=others, near_misses=near, counts=counts, truncated=truncated,
        method=context.effective_method if context is not None else "rules",  # type: ignore[arg-type]
        close_calls=close_calls,
    )


# --------------------------------------------------------------------------- #
# Metrics.
# --------------------------------------------------------------------------- #
def _definition_for(snap_docs: Mapping[str, Any], runbook_id: str, version: int) -> RunbookDefinition | None:
    item = builtin_runbook(runbook_id)
    if item is not None:
        return item.definition
    doc = snap_docs.get(runbook_id)
    if doc is None:
        return None
    found = doc.version(int(version))
    if found is not None:
        return found.definition
    live = doc.live or doc.retired_version
    return live.definition if live is not None else None


def _step_index(defn: RunbookDefinition | None) -> dict[str, tuple[str, str]]:
    if defn is None:
        return {}
    return {s.id: (s.phase, s.title) for s in defn.steps}


async def metrics(
    *,
    library_store: Any,
    runs_store: Any,
    cases_store: Any,
    prefs: Any,
    window: Any,
    builtin_overlay: BuiltinOverlay | None = None,
) -> RunbookMetrics:
    """``GET /api/runbooks/metrics`` (SPEC §4.10.15, §4.10.15a).

    Populations, stated so no figure claims more than it measures:

    * per runbook, per phase and per step: the runs STARTED in the window (from the
      run ledger, written on run-level transitions only); medians over the completed
      ones; skips are the steps marked Not applicable in completed runs;
    * coverage: the human-handled cases CREATED in the window (open, or closed by an
      analyst) and how many of them have a run (from the ledger, any time after);
    * rules without a runbook: rules of cases created in the window for which no
      Published runbook other than the fallback matched, over the catalog the active
      stack attaches from (``builtin_overlay``: in Demo Mode the built-ins carry the
      Demo rule names, so a rule a Demo case's runbook was attached on is not a gap);
    * cohorts: the human-handled cases of the window with a measured resolution time,
      split by whether they have a completed run. A comparison, never a cause.

    ``partial`` is true when a ledger month that can hold a run of the window's
    figures reached its cap (any month from the window's first to now: the runs
    started in the window, and the later runs attached to the window's cases that
    coverage counts), when the window reaches back past the ledger's retention, or
    when the case read stopped at :data:`METRICS_MAX_CASES`: every affected figure is
    then a lower bound. A capped month before the window changes none of its figures
    (a run never starts before its case)."""
    from .metrics import lifecycle_intervals

    start: datetime | None = window.start
    end: datetime = window.end
    now = now_utc()
    # Only the months that can hold a run these figures count: from the window's first
    # month to now (the runs started in the window, and the later runs on the window's
    # cases that coverage counts). The figures stay exact: a run never starts before
    # its case, and a run is filed in the month it started.
    rows, capped = await _ledger_months(runs_store, _months_between(start, max(end, now)))
    ledger_partial = bool(capped)
    oldest_month = min(retained_months())
    retention_cut = start is None or start.strftime("%Y-%m") < oldest_month
    snap = await snapshot(library_store)

    def in_window(value: Any) -> bool:
        moment = _parse_ts(value)
        return moment is not None and moment < end and (start is None or moment >= start)

    window_rows = [r for r in rows if in_window(r.started_at)]
    docs: dict[str, Any] = {}
    for runbook_id in sorted({r.runbook_id for r in window_rows}):
        if builtin_runbook(runbook_id) is None:
            try:
                record = await library_store.get(runbook_id)
            except RunbookDocumentDamaged as exc:
                # One damaged runbook never disables the figures of the others: its
                # definition only names steps and phases, so its runs keep their counts
                # and its steps are shown by id.
                logger.warning("runbook metrics: %s left out of step titles: %s", runbook_id[:80], exc)
                continue
            if record is not None:
                docs[runbook_id] = record.runbook

    per_runbook: dict[str, RunbookMetricsRunbookRow] = {}
    durations: dict[str, list[float]] = {}
    phase_minutes: dict[tuple[str, str], list[float]] = {}
    step_minutes: dict[tuple[str, str], list[float]] = {}
    step_skips: dict[tuple[str, str], int] = {}
    step_titles: dict[tuple[str, str], str] = {}
    for row in window_rows:
        entry = per_runbook.setdefault(row.runbook_id, RunbookMetricsRunbookRow(
            id=row.runbook_id, title=snap.title_of(row.runbook_id)))
        entry.started += 1
        if row.status == "abandoned":
            entry.abandoned += 1
        if row.status != "completed":
            continue
        entry.completed += 1
        minutes = _minutes(row.started_at, row.completed_at)
        if minutes is not None:
            durations.setdefault(row.runbook_id, []).append(minutes)
        steps = _step_index(_definition_for(docs, row.runbook_id, row.version))
        phase_sum: dict[str, float] = {}
        for step_id, seconds in (row.step_durations or {}).items():
            if not isinstance(seconds, (int, float)) or seconds < 0:
                continue
            key = (row.runbook_id, step_id)
            step_minutes.setdefault(key, []).append(seconds / 60.0)
            if step_id in steps:
                phase, title = steps[step_id]
                step_titles.setdefault(key, title)
                phase_sum[phase] = phase_sum.get(phase, 0.0) + seconds / 60.0
        for phase, total in phase_sum.items():
            phase_minutes.setdefault((row.runbook_id, phase), []).append(total)
        for step_id in row.skipped_step_ids or []:
            key = (row.runbook_id, step_id)
            step_skips[key] = step_skips.get(key, 0) + 1
            if step_id in steps:
                step_titles.setdefault(key, steps[step_id][1])
    for runbook_id, entry in per_runbook.items():
        entry.median_minutes_to_complete = _median(durations.get(runbook_id, []))

    step_rows = [
        RunbookMetricsStepRow(
            runbook_id=rid, step_id=sid, title=step_titles.get((rid, sid), sid),
            median_minutes=_median(step_minutes.get((rid, sid), [])),
            skipped=step_skips.get((rid, sid), 0),
        )
        for (rid, sid) in set(step_minutes) | set(step_skips)
    ]
    step_rows.sort(key=lambda r: (-r.skipped, r.runbook_id, r.step_id))

    phase_rows = [
        RunbookMetricsPhaseRow(runbook_id=rid, phase=phase, median_minutes=_median(values))
        for (rid, phase), values in sorted(phase_minutes.items())
    ]

    # Cases created in the window.
    cases, case_cap = await cases_in_window(cases_store, start, end)
    case_runs: dict[str, set[str]] = {}
    for row in rows:
        case_runs.setdefault(row.case_id, set()).add(row.status)
    catalog = await matchable(library_store, builtin_overlay=builtin_overlay)
    mapping = source_types_of(prefs)

    def fold() -> tuple[dict[str, int], int, int, list[Any], list[Any]]:
        gaps: dict[str, int] = {}
        handled = with_run = 0
        completed_cohort: list[Any] = []
        other_cohort: list[Any] = []
        for case in cases:
            facts = case_facts_from_case(case, prefs=prefs, source_types=mapping)
            rule = _primary_rule(facts)
            if rule is not None and match(facts, catalog, fallback=False).winner is None:
                gaps[rule] = gaps.get(rule, 0) + 1
            if not human_handled(case):
                continue
            handled += 1
            statuses = case_runs.get(str(getattr(case, "case_id", "")), set())
            if statuses:
                with_run += 1
            (completed_cohort if "completed" in statuses else other_cohort).append(case)
        return gaps, handled, with_run, completed_cohort, other_cohort

    # The fold is pure; a large window runs off the event loop.
    if len(cases) > _FOLD_OFFLOAD_AT:
        gaps, handled, with_run, completed_cohort, other_cohort = await asyncio.to_thread(fold)
    else:
        gaps, handled, with_run, completed_cohort, other_cohort = fold()

    def cohort(group: list[Any]) -> RunbookMetricsCohort:
        if not group:
            return RunbookMetricsCohort(cases=0, mttr_p50_minutes=None)
        block = lifecycle_intervals(group)["mttr_minutes"]
        count = int(block.get("count") or 0)
        p50 = block.get("p50")
        return RunbookMetricsCohort(
            cases=count,
            mttr_p50_minutes=float(p50) if isinstance(p50, (int, float)) and count else None,
        )

    gap_rows = [
        RunbookMetricsRuleGap(rule=rule, cases=count)
        for rule, count in sorted(gaps.items(), key=lambda item: (-item[1], item[0]))[:METRICS_MAX_RULE_GAPS]
    ]

    recent = await _recent_runs(window_rows, runs_store=runs_store, cases_store=cases_store,
                                snap=snap, now=now)
    return RunbookMetrics(
        window_label=_sentence_label(window.label),
        partial=bool(ledger_partial or retention_cut or case_cap),
        per_runbook=sorted(per_runbook.values(), key=lambda r: (-r.started, r.title.casefold(), r.id)),
        per_phase=phase_rows,
        per_step=step_rows[:METRICS_MAX_STEP_ROWS],
        coverage=RunbookMetricsCoverage(cases_with_run=with_run, human_handled_cases=handled),
        rules_without_runbook=gap_rows,
        cohorts=RunbookMetricsCohorts(with_completed_run=cohort(completed_cohort), without=cohort(other_cohort)),
        recent_runs=recent,
    )


async def _recent_runs(rows: list[Any], *, runs_store: Any, cases_store: Any, snap: CatalogSnapshot,
                       now: datetime) -> list[RunbookMetricsRecentRun]:
    """The newest :data:`METRICS_MAX_RECENT_RUNS` runs of the window, with the case
    number and who attached each run (read from at most that many case documents)."""
    newest = sorted(rows, key=lambda r: (_parse_ts(r.started_at) or now, r.run_id), reverse=True)
    newest = newest[:METRICS_MAX_RECENT_RUNS]
    if not newest:
        return []
    case_ids = list(dict.fromkeys(r.case_id for r in newest))
    numbers: dict[str, str] = {}
    actors: dict[str, str] = {}
    try:
        found = await cases_store.get_many(case_ids)
        numbers = {cid: str(getattr(case, "case_number", "") or "") for cid, case in (found or {}).items()}
    except Exception as exc:  # noqa: BLE001 - case numbers are a convenience
        logger.warning("runbook metrics: case numbers not read: %s", exc)
    try:
        for case_runs in (await runs_store.get_many(case_ids)).values():
            for run in case_runs.runs:
                actors[run.run_id] = run.attached_actor
    except Exception as exc:  # noqa: BLE001 - the actor is a convenience
        logger.warning("runbook metrics: run documents not read: %s", exc)
    out: list[RunbookMetricsRecentRun] = []
    for r in newest:
        minutes = _minutes(r.started_at, r.completed_at) if r.status == "completed" else None
        out.append(RunbookMetricsRecentRun(
            run_id=r.run_id, case_id=r.case_id, case_number=numbers.get(r.case_id, ""),
            runbook_id=r.runbook_id, title=snap.title_of(r.runbook_id), version=r.version,
            status=r.status, attached_actor=actors.get(r.run_id, ""), started_at=r.started_at,
            completed_at=r.completed_at, duration_minutes=round(minutes, 1) if minutes is not None else None,
        ))
    return out


# --------------------------------------------------------------------------- #
# The one-release old shape (``?shape=v1``).
# --------------------------------------------------------------------------- #
def _split_front_matter(text: str) -> str:
    if text.startswith("---\n"):
        end = text.find("\n---", 4)
        if end != -1:
            return text[end + 4:].lstrip("\n")
    return text


def _index_status(runbook_id: str, version: int, *, enabled: bool, projection: Mapping[str, int]) -> tuple[str, int | None]:
    if not enabled:
        return "disabled", None
    projected = int(projection.get(runbook_id, 0) or 0)
    if projected == version:
        return "ready", projected
    if projected:
        return "stale", projected
    return "pending", None


def v1_item(*, runbook_id: str, version: RunbookVersionDoc, builtin: BuiltinRunbook | None, doc: Any | None,
            enabled: bool, projection: Mapping[str, int], include_content: bool) -> dict[str, Any]:
    """One Published runbook in the old runbook item shape (read-only: ``editable`` is
    false because old-shape writes answer ``410``)."""
    defn = version.definition
    content = export_markdown(version)
    body = _split_front_matter(content)
    status, indexed = _index_status(runbook_id, version.version, enabled=enabled, projection=projection)
    techniques = list(dict.fromkeys([*defn.mitre, *defn.applies_when.mitre]))
    # The alias serves Published text to every ``runbooks:read`` holder, so its
    # ``updated_at`` and ``updated_by`` describe the published record, as the new
    # shape does for a reader (:func:`_public_touch`): the document's own last touch
    # also moves on a hidden draft save, submit, rejection or discard, and draft
    # activity is visible only to holders of ``manage`` or ``publish`` (SPEC §4.10.15).
    touched_at, touched_by = _public_touch(index_row_for(doc, 0)) if doc is not None else (None, None)
    out: dict[str, Any] = {
        "id": runbook_id,
        "title": defn.title,
        "summary": defn.summary,
        "persona": defn.owner or "",
        "applies_to_rules": list(defn.applies_when.rule_ids),
        "applies_to_techniques": techniques,
        "applies_to_entities": list(defn.applies_when.entity_types),
        "keywords": list(defn.applies_when.any_tags),
        "body_characters": len(body),
        "source_type": "bundled" if builtin is not None else "operator",
        "protected": builtin is not None,
        "editable": False,
        # The old shape's types are kept for the clients it exists for: a file name,
        # an integer revision of the index and a string time, never null.
        "file_name": builtin.file_name if builtin is not None else f"{runbook_id}.md",
        "revision": version.version,
        "created_at": (doc.created_at if doc is not None else "") or "",
        "updated_at": touched_at or "",
        "created_by": (doc.created_by if doc is not None else "") or "",
        "updated_by": touched_by or "",
        "index_status": status,
        "indexed_revision": indexed if indexed is not None else 0,
        "last_indexed_at": "",
        "index_error": "",
    }
    if include_content:
        out["content"] = content
        out["body"] = body
    return out


async def published_versions(library_store: Any) -> list[tuple[str, RunbookVersionDoc, BuiltinRunbook | None, Any | None]]:
    """Every Published runbook (built-ins and live operator versions), by id."""
    out: list[tuple[str, RunbookVersionDoc, BuiltinRunbook | None, Any | None]] = [
        (b.id, builtin_version_doc(b), b, None) for b in load_builtin_runbooks()
    ]
    builtin_ids = set(BUILTIN_RUNBOOK_IDS)
    for item in await library_store.published_catalog():
        if item.runbook.id not in builtin_ids:
            out.append((item.runbook.id, item.live, None, item.runbook))
    out.sort(key=lambda entry: entry[0])
    return out


# --------------------------------------------------------------------------- #
# The RAG reprojection hook.
# --------------------------------------------------------------------------- #
async def reproject(rag: Any, ids: set[str]) -> dict[str, Any] | None:
    """Ask the retrieval index to reproject ``ids`` after a publish, retire or restore
    (SPEC §4.10.18), so a retired runbook's text stops being retrieved and a newly
    published one starts. Runs only once the retrieval service carries the
    Published-only runbook projection (``project_runbook_corpus``): before it, the
    projection still reads the retired documents, and reindexing them could serve
    legacy text as trusted (#9). Best-effort: the change is saved and audited whatever
    happens here, and a failure is logged (the next full reindex repairs it)."""
    if rag is None or not callable(getattr(rag, "project_runbook_corpus", None)):
        return None
    reindex = getattr(rag, "reindex_runbooks", None)
    if not callable(reindex):
        return None
    try:
        return await reindex(set(ids))
    except Exception as exc:  # noqa: BLE001 - the write is saved; retrieval catches up
        logger.warning("runbook retrieval reprojection failed for %s: %s", sorted(ids)[:5], exc)
        return None


# --------------------------------------------------------------------------- #
# Audit changes.
# --------------------------------------------------------------------------- #
def audit_change(field_name: str, before: Any, after: Any) -> dict[str, Any] | None:
    """One ``changes`` entry, or ``None`` when nothing moved. Values are recorded as
    the person wrote them (a review note that starts with a date is kept verbatim):
    the audit row holds the actual value. The audit mapping stores ``changes``
    unindexed with date detection off (SPEC §4.5.3, ``es.indices.AUDIT_MAPPING``), so
    no value can turn a field into a date. No change here is a timestamp."""
    def text(value: Any) -> str | None:
        return None if value is None else str(value)

    if before == after:
        return None
    return {"field": field_name, "before": text(before), "after": text(after)}


#: The most definition changes one audit row records. The rest are counted in the
#: row's summary (:func:`count_definition_changes`); the room left under the row's
#: 50 (``AUDIT_MAX_CHANGES``) is for the version-state changes recorded beside them.
RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES = 45
#: The definition's own fields, in the order a row lists them (the editor's order).
_DEFINITION_TEXT_FIELDS: tuple[str, ...] = (
    "title", "summary", "use_when", "prerequisites", "owner", "priority", "review_every_days",
)
#: The list fields recorded before the steps (what the runbook covers) and after them
#: (what the investigator retrieves and reads further).
_DEFINITION_HEAD_LISTS: tuple[str, ...] = ("mitre", "phases")
_DEFINITION_TAIL_LISTS: tuple[str, ...] = ("retrieval_queries", "references")
#: A step's fields, in the order a row lists them. ``lookup`` and ``options`` are
#: recorded field by field (``steps[look].lookup.window``,
#: ``steps[pick].options[noise].label``).
_STEP_FIELDS: tuple[str, ...] = (
    "title", "phase", "kind", "required", "instructions", "focus", "escalate_if", "benign_if",
    "evidence", "owner_role", "approval_role", "target_minutes", "lookup", "options", "react", "d3fend",
)
#: Characters of unchanged text a long value keeps before its first difference, so
#: the characters an audit change stores (``AUDIT_CHANGE_VALUE_MAX_CHARS``) hold the
#: change itself (:func:`_focused`).
_CHANGE_CONTEXT_CHARS = 100
#: What stands for the part of a long value a change entry leaves out.
_ELIDED = "…"
#: What stands for a value the row withholds (the audit log's own placeholder).
_REDACTED = "[REDACTED]"


def _canonical(value: Any) -> str:
    """A value as the text an audit change stores it (``models._audit_change_text``)."""
    if value is None or isinstance(value, str):
        return value or ""
    return json.dumps(value, sort_keys=True, ensure_ascii=False, default=str)


def _flat_list(value: Any) -> bool:
    return isinstance(value, list) and all(v is None or isinstance(v, (str, int, float, bool)) for v in value)


def _focused(before: Any, after: Any) -> tuple[Any, Any, bool]:
    """``(before, after, redacted)``: a changed value too long for the characters an
    audit change stores (``AUDIT_CHANGE_VALUE_MAX_CHARS``), cut on both sides so the
    stored text starts :data:`_CHANGE_CONTEXT_CHARS` before the first difference.
    Without the cut, an edit near the end of long instructions, a rule appended to a
    long Applies when list or a reorder at the end of a long step list would store the
    same first 500 characters twice (FX7b review). Text is cut by character, after the
    audit log's secret patterns are applied (so a cut never splits a token away from
    the pattern that finds it; ``redacted`` says one was found); a flat list by item,
    keeping the item before the first difference. ``…`` stands for what was cut. A
    value that fits, whose first difference falls inside what is stored, or whose
    only difference lies inside text the secret patterns remove (a rotated token,
    which then reads as a secret change, never as no change), is returned as it is."""
    limit = AUDIT_CHANGE_VALUE_MAX_CHARS
    shown = limit - _CHANGE_CONTEXT_CHARS
    if isinstance(before, str) and isinstance(after, str):
        if max(len(before), len(after)) <= limit:
            return before, after, False
        b_text, b_cut = redact_text(before)
        a_text, a_cut = redact_text(after)
        if b_text == a_text:
            # The change lies inside text the secret patterns remove (a rotated
            # token): there is no readable difference to focus on, and two equal cut
            # sides would read as no change at all. The whole values go on, so the
            # field is recorded with both sides redacted and marked secret, as a
            # short value is.
            return before, after, False
        same = len(os.path.commonprefix([b_text, a_text]))
        if same <= shown:
            return before, after, False
        start = same - _CHANGE_CONTEXT_CHARS
        return _ELIDED + b_text[start:], _ELIDED + a_text[start:], b_cut or a_cut
    if _flat_list(before) and _flat_list(after):
        if max(len(_canonical(before)), len(_canonical(after))) <= limit:
            return before, after, False
        same = 0
        while same < min(len(before), len(after)) and before[same] == after[same]:
            same += 1
        if len(_canonical(before[:same])) <= shown:
            return before, after, False
        start = max(0, same - 1)
        return [_ELIDED, *before[start:]], [_ELIDED, *after[start:]], False
    return before, after, False


def _recorded(path: str, before: Any, after: Any, *, withheld: Iterable[str] = ()) -> list[dict[str, Any]]:
    """The audit entries for one definition value that moved, written the way every
    other audit row writes its changes (:func:`app.audit.changes.diff_changes`): a
    field whose name is secret is withheld, text passes through the data export's
    secret patterns and loses any ``user:password@``, a mapping is recorded leaf by
    leaf and a list whose items carry ids item by item. A long value is cut to show
    its change (:func:`_focused`). ``path`` is the dotted name
    (``applies_when.rule_ids``, ``steps[isolate].title``); ``withheld`` names the
    entries from which a value was left out before this call (a lookup filter on a
    field whose name is secret), which are marked ``secret`` as a redaction is."""
    head, dot, leaf = path.rpartition(".")
    if not dot:
        head, leaf = "", path
    before, after, redacted = _focused(before, after)
    marked = set(withheld)
    out = [c.model_dump() for c in diff_changes({leaf: before}, {leaf: after}, prefix=head)]
    for change in out:
        if redacted or change["field"] in marked:
            change["secret"] = True
    return out


def _filter_lines(value: Any) -> tuple[list[str], bool]:
    """``(lines, withheld)``: a lookup filter as sorted ``field = value`` lines. Its keys
    are evidence field names (``user.name``, ``event.created_at``), so the map is never
    walked as a document: a dotted key would read as nested fields and a key named
    like store bookkeeping (``updated_at``) would be dropped from the change (FX7b
    review). A field whose name is secret keeps its name and loses its value."""
    lines: list[str] = []
    withheld = False
    for key, item in sorted(dict(value or {}).items()):
        name = str(key)
        secret = is_secret_key(name.rpartition(".")[2], item) or is_secret_key(name, item)
        withheld = withheld or secret
        lines.append(f"{name} = {_REDACTED if secret else item}")
    return lines, withheld


def _dumped(model: Any, name: str) -> Any:
    value = getattr(model, name, None)
    if hasattr(value, "model_dump"):
        value = value.model_dump(mode="json")
    elif isinstance(value, list):
        value = [v.model_dump(mode="json") if hasattr(v, "model_dump") else v for v in value]
    if name == "lookup" and isinstance(value, dict):
        value = {**value, "filter": _filter_lines(value.get("filter"))[0]}
    return value


def _filter_withheld(*steps: Any) -> bool:
    return any(step is not None and step.lookup is not None and _filter_lines(step.lookup.filter)[1]
               for step in steps)


def _option_line(option: Any) -> str:
    """A decision option as one line: ``noise: Noise; marks not applicable: a, b``."""
    line = f"{option.id}: {option.label}"
    if option.marks_not_applicable:
        line += f"; marks not applicable: {', '.join(option.marks_not_applicable)}"
    return line


def _steps_by_key(defn: RunbookDefinition) -> dict[str, Any] | None:
    """``{step id: step}``, or ``None`` when a draft repeats a step id (a draft may hold
    content problems): such a list is then compared step by step in order."""
    out = {step.id: step for step in defn.steps}
    return out if len(out) == len(defn.steps) else None


def _removed_step(key: str, step: Any, compared: tuple[str, ...]) -> list[dict[str, Any]]:
    """What a removed step held, field by field, from its value to nothing: its phase
    and kind, and every other field it set (``steps[<id>].instructions``); its lookup
    as one entry (the template as canonical JSON, the filter as ``field = value``
    lines) and its options as one entry (``noise: Noise; marks not applicable: …``).
    A draft is overwritten in place, so this row is the only record of that text
    (FX7b review); a field left at its default is not listed."""
    blank = RunbookStep(id=step.id, phase=step.phase, kind=step.kind, title="")
    out: list[dict[str, Any]] = []
    for name in compared:
        value = _dumped(step, name)
        # The id is compared only when steps are compared by position (a repeated id).
        if name == "title" or (name not in ("id", "phase", "kind") and value == _dumped(blank, name)):
            continue
        path = f"steps[{key}].{name}"
        withheld: list[str] = []
        if name == "lookup" and isinstance(value, dict):
            value = _canonical({k: v for k, v in value.items() if v not in (None, "", [], {})})
            withheld = [path] if _filter_withheld(step) else []
        elif name == "options":
            value = [_option_line(option) for option in step.options]
        out += _recorded(path, value, None, withheld=withheld)
    return out


def _step_changes(before: RunbookDefinition, after: RunbookDefinition) -> list[dict[str, Any]]:
    """The steps that came, went or changed: an added step is ``steps[<id>]`` from
    nothing to its title; a removed one from its title to nothing, followed by the
    fields it held (:func:`_removed_step`); a changed one names each field that moved
    (``steps[<id>].instructions``; a lookup and the options leaf by leaf:
    ``steps[<id>].lookup.window``, ``steps[<id>].lookup.filter``,
    ``steps[<id>].options[<id>].label``)."""
    old, new = _steps_by_key(before), _steps_by_key(after)
    compared = _STEP_FIELDS
    if old is None or new is None:
        # By position (``steps[#2]``), so the step id is one of the compared fields.
        old = {f"#{n}": s for n, s in enumerate(before.steps, start=1)}
        new = {f"#{n}": s for n, s in enumerate(after.steps, start=1)}
        compared = ("id", *_STEP_FIELDS)
    out: list[dict[str, Any]] = []
    for key in [*new, *(k for k in old if k not in new)]:
        was, now = old.get(key), new.get(key)
        if was is None or now is None:
            out += _recorded(f"steps[{key}]", was.title if was is not None else None,
                             now.title if now is not None else None)
            if now is None:
                out += _removed_step(key, was, compared)
            continue
        for name in compared:
            b_value, a_value = _dumped(was, name), _dumped(now, name)
            if b_value != a_value:
                path = f"steps[{key}].{name}"
                withheld = [f"{path}.filter"] if name == "lookup" and _filter_withheld(was, now) else []
                out += _recorded(path, b_value, a_value, withheld=withheld)
    return out


def _full_definition_changes(before: RunbookDefinition | None, after: RunbookDefinition) -> list[dict[str, Any]]:
    """Every change between two definitions, in the row's order, the content hash
    last. A new runbook (``before`` is ``None``) lists what it was created with: the
    fields it sets, its Applies when, its step count and order, never each step's text
    (the definition is stored in full with the version)."""
    defaults = RunbookDefinition(id=after.id, title="", summary="")
    out: list[dict[str, Any]] = []

    def value(defn: RunbookDefinition | None, name: str) -> Any:
        return None if defn is None else _dumped(defn, name)

    def moved(name: str, b_value: Any, a_value: Any, default: Any) -> bool:
        if before is None:
            return a_value != default or name in ("title", "summary")
        return b_value != a_value

    for name in _DEFINITION_TEXT_FIELDS:
        b_value, a_value = value(before, name), value(after, name)
        if moved(name, b_value, a_value, _dumped(defaults, name)):
            out += _recorded(name, b_value, a_value)
    blank_criteria = defaults.applies_when.model_dump(mode="json")
    old_criteria = before.applies_when.model_dump(mode="json") if before is not None else {}
    new_criteria = after.applies_when.model_dump(mode="json")
    for name in new_criteria:
        b_value, a_value = old_criteria.get(name), new_criteria.get(name)
        if moved(name, b_value, a_value, blank_criteria.get(name)):
            out += _recorded(f"applies_when.{name}", b_value, a_value)
    for name in _DEFINITION_HEAD_LISTS:
        b_value, a_value = value(before, name), value(after, name)
        if moved(name, b_value, a_value, []):
            out += _recorded(name, b_value, a_value)
    b_count = len(before.steps) if before is not None else None
    if b_count != len(after.steps):
        out += _recorded("steps", b_count, len(after.steps))
    b_order = [s.id for s in before.steps] if before is not None else None
    a_order = [s.id for s in after.steps]
    if b_order != a_order:
        out += _recorded("step_order", b_order, a_order)
    if before is not None:
        out += _step_changes(before, after)
    for name in _DEFINITION_TAIL_LISTS:
        b_value, a_value = value(before, name), value(after, name)
        if moved(name, b_value, a_value, []):
            out += _recorded(name, b_value, a_value)
    b_hash = content_hash(before) if before is not None else None
    a_hash = content_hash(after)
    if b_hash != a_hash:
        out += _recorded("content_hash", b_hash, a_hash)
    return out


def definition_changes(before: RunbookDefinition | None, after: RunbookDefinition) -> list[dict[str, Any]]:
    """What changed between two definitions, as audit ``changes`` (SPEC §4.5.3,
    §4.10.15): every field the draft can change, each with its before and after. The
    title, summary, use when, prerequisites, owner, priority and review cadence; each
    Applies when criterion (``applies_when.rule_ids``); the techniques and phases; the
    step count and ``step_order`` (the step ids in order); each step added, removed
    or changed, field by field (``steps[<id>].instructions``); the retrieval queries
    and references; and the content hash, always last.

    A draft save overwrites the working draft in place (drafts are not versions), so
    this row is the only record of the text a save replaced; a removed step is
    therefore recorded with every field it held. Values are bounded as every audit
    change is (500 characters each), a long value cut to show where it changed
    (:func:`_focused`), and secrets are withheld and redacted the same way
    (:func:`_recorded`). At most :data:`RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES` entries
    are kept: when more fields changed, the first 44 and the content hash;
    :func:`count_definition_changes` gives the number of fields that changed."""
    full = _full_definition_changes(before, after)
    if len(full) <= RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES:
        return full
    kept = full[: RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES - 1]
    last = full[-1]
    return [*kept, last] if last.get("field") == "content_hash" else full[:RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES]


def count_definition_changes(before: RunbookDefinition | None, after: RunbookDefinition) -> int:
    """How many fields changed between two definitions, uncapped. The content hash is
    not a field: it names the whole text. For a summary such as "63 fields changed;
    the first 44 are recorded with the content hash" (:func:`recorded_field_count`
    gives the second number)."""
    return recorded_field_count(_full_definition_changes(before, after))


def recorded_field_count(changes: Iterable[Mapping[str, Any]]) -> int:
    """How many of ``changes`` are fields (every entry but the content hash)."""
    return sum(1 for change in changes if change.get("field") != "content_hash")


def state_changes(before: Any, after: Any) -> list[dict[str, Any]]:
    """The version states that moved between two documents (``version 4 state``)."""
    old = {v.version: v.state for v in (before.versions if before is not None else [])}
    new = {v.version: v.state for v in (after.versions if after is not None else [])}
    out: list[dict[str, Any]] = []
    for number in sorted(set(old) | set(new)):
        change = audit_change(f"version {number} state", old.get(number), new.get(number))
        if change is not None:
            out.append(change)
    return out


__all__ = [
    "BUILTIN_AUTHOR",
    "BuiltinOverlay",
    "CatalogError",
    "CatalogSnapshot",
    "DEPRECATION_HEADERS",
    "MATCH_PREVIEW_MAX_CASES",
    "METRICS_DEFAULT_WINDOW",
    "RUNBOOK_AUDIT_MAX_DEFINITION_CHANGES",
    "RUNBOOK_BODY_MAX_BYTES",
    "audit_change",
    "builtin_detail",
    "builtin_overlay_of",
    "builtin_summary",
    "blocking_parse_issues",
    "builtin_version_doc",
    "cases_in_window",
    "count_definition_changes",
    "definition_changes",
    "definition_from_body",
    "draft_blocking_issues",
    "duplicate_plan",
    "export_file_name",
    "export_markdown",
    "human_handled",
    "import_plan",
    "issues_error",
    "ledger_rows",
    "library",
    "match_preview",
    "matchable",
    "metrics",
    "new_operator_runbook",
    "open_runs_by_version",
    "operator_detail",
    "published_versions",
    "recorded_field_count",
    "reproject",
    "runbooks_moved_response",
    "runs_started_since",
    "snapshot",
    "state_changes",
    "summary_from_row",
    "t_discard_draft",
    "discard_retired_version",
    "previous_published",
    "t_return_to_trial",
    "t_undo_return_to_trial",
    "t_publish",
    "t_reject",
    "t_restore",
    "t_restore_version",
    "t_retire",
    "t_reviewed",
    "t_save_draft",
    "t_submit",
    "v1_item",
    "validation",
    "with_review_default",
    "working_version",
]
