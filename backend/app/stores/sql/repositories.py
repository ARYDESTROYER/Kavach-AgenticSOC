"""SQL implementations of the OWN-state repositories (Epoch A).

Each class reproduces the EXACT method signatures + query semantics of its
Elasticsearch counterpart (``CaseStore``/``AuditLogger``/``UsageStore``/
``ConfigStore``/``CursorStore``) so callers need no change. Rich docs are stored
as JSON; only the filter/sort columns are materialised + indexed.

Non-negotiable #2: :class:`SqlAuditRepository` is APPEND-ONLY — it exposes no
update/delete and never mutates a prior row.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import logging
from datetime import timezone
from typing import Any

from sqlalchemy import (
    BigInteger,
    Float,
    Integer,
    Text,
    and_,
    cast,
    delete,
    false,
    func,
    literal,
    or_,
    select,
    text,
    true,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from ...build_identity import stamp_new_record
from ...config import Preferences
from ...constants import (
    ActionType,
    BATCH_JOBS_KEY,
    BATCH_JOBS_NS,
    CASE_PIPELINE_USAGE_ROLES,
    CaseStatus,
    JOBS_KEY,
    JOBS_NS,
    OPEN_CASE_STATUSES,
    SourceSurface,
)
from ...models import (
    AuditChange,
    AuditClient,
    AuditDoc,
    AuditRecordRef,
    AuditTarget,
    Case,
    Cursor,
    UsageDoc,
)
from ...realtime import publish_case_changed
from ...stored_text import same_recorded_actor
from ...utils import (
    now_utc,
    parse_es_timestamp,
    relative_to_iso_utc_strict,
    to_millis,
)
from ..base import (
    AuditHit,
    AuditRepository,
    AuditSearchPage,
    DEFERRED_REASON_PREFIX,
    PERSON_DECIDER,
    CaseRepository,
    ConfigRepository,
    CursorRepository,
    DeferredCandidates,
    KVStore,
    UsageRepository,
    build_audit_doc_best_effort,
    is_deferred_candidate,
    status_group_statuses,
    window_bounds_proven,
)
from ..usage import (
    _empty_summary,
    _new_processing_tier_bucket,
    _processing_tier_key,
    _processing_tier_summary,
    _top,
)  # reuse the ES summary aggregation helpers
from ..update_operations import UPDATE_OPERATIONS_NS
from .json_read import readable_json
from .models import AuditRow, CaseRow, KVRow, UsageRow

logger = logging.getLogger("tlsoc.stores.sql")

# Any NON-terminal lifecycle status counts as "open" for signature idempotency (#4),
# including the F8 statuses (NEW/INVESTIGATING/ESCALATED/ON_HOLD).
_OPEN_STATUSES = list(OPEN_CASE_STATUSES)

# Config/cursor namespaces + keys for the KV store (mirror the ES doc ids).
_CONFIG_NS = "config"
_CONFIG_KEY = "preferences"
_CURSOR_NS = "cursor"
_CURSOR_KEY = "primary"


def _sessionmaker(engine: AsyncEngine) -> async_sessionmaker:
    return async_sessionmaker(engine, expire_on_commit=False)


def _entity_value(case: Case) -> str:
    try:
        return case.entity.value or ""
    except Exception:  # noqa: BLE001
        return ""


# The ONE spelling the materialised ``created_at`` COLUMN is allowed to hold:
# ``YYYY-MM-DDTHH:MM:SS[.ffffff]+00:00``, i.e. what ``iso_now()`` emits. Written by
# :func:`_canonical_created_at` on every save, and tested with two LIKE patterns (``_``
# is the single-character wildcard in both SQLite and PostgreSQL) as the never-drop
# escape hatch in :meth:`SqlCaseRepository.list_window`.
#
# BOTH halves matter. The shape alone would admit ``2026-03-02T00:00:00Z`` and
# ``2026-03-01T04:00:00+05:30``, which are perfectly readable timestamps that
# lexicographic order places WRONG — ``'Z'`` (0x5A) sorts after ``'+'`` (0x2B), so a
# row sitting exactly on the inclusive upper bound is dropped, and a non-UTC offset is
# compared as local wall-clock, up to a 14-hour error with inclusion inverted in both
# directions. Requiring the ``+00:00`` tail routes any such legacy row into the
# never-drop branch instead of mis-placing it.
#
# LIKE is character-wise and therefore collation-independent, unlike a
# ``< '0' OR >= ':'`` bracket, which an ICU collation that ignores punctuation would
# evaluate differently per deployment.
_ISO_CREATED_AT_SHAPE = "____-__-__T__:__:__%"
_ISO_CREATED_AT_UTC_TAIL = "%+00:00"


def _canonical_created_at(value: Any) -> str:
    """The materialised ``created_at`` COLUMN value for one case.

    The column is an INDEX, not the record: the authoritative ``created_at`` always
    stays byte-identical inside the JSON ``doc``, which is what :meth:`get`/:meth:`list`
    read back. Its job is to be LEXICOGRAPHICALLY comparable, and it can only do that
    job if every non-empty value shares one spelling — so this normalises a readable
    timestamp to UTC ``+00:00`` (fixing ``...Z`` and non-UTC offsets, which string
    order places wrong) and collapses an UNREADABLE one to ``""``.

    Collapsing to ``""`` is what makes the never-drop contract (#4) EXACT here rather
    than a shape heuristic. A LIKE pattern cannot tell ``2026-13-45T99:99:99+00:00``
    from a real timestamp — both are ISO-shaped — so such a row used to fall through
    to the lexicographic comparison, sort as a far-future date, and vanish from every
    historical window while the store still reported an exact count. Marking it
    "cannot be placed in time" at write time makes it agree with
    :func:`~app.stores.base.case_in_created_window`, the single definition of the
    contract, on every value.

    Microseconds are preserved (``datetime.isoformat()`` omits the fraction only when
    it is zero, on both sides of every comparison), so sort stability between two
    cases created in the same millisecond is unchanged.

    One visible side effect, and it is a convergence rather than a regression: a row
    whose ``created_at`` cannot be read now sorts at the ``""`` end of the default
    created_at-DESC listing (last) instead of wherever its raw bytes happened to fall.
    That is already what the Elasticsearch path does — ``es/fake._sort_key`` maps an
    incomparable value to ``-inf`` — so the two backends now order such a row the same
    way rather than each inventing its own answer.

    NO MIGRATION, NO BACKFILL (#12): this is a write-path change only. A pre-existing
    row keeps whatever it holds and self-heals on its next save; until then the two
    LIKE patterns above still route a non-canonical legacy value into never-drop. The
    one residual is a legacy row that is ISO-shaped, ``+00:00``-tailed AND unreadable,
    which no in-tree writer has ever produced (every ``Case.created_at`` comes from
    ``iso_now()``)."""
    dt = parse_es_timestamp(value)
    return dt.astimezone(timezone.utc).isoformat() if dt is not None else ""


def _json_bigint(doc: Any, path: str | tuple[str, ...]) -> Any:
    """A JSON integer as ``BIGINT`` on every dialect (Round 21, FIX-D1): read as text, cast once.

    ``as_integer()`` casts to ``INTEGER`` first, which overflows past 2,147,483,647 on
    PostgreSQL (an epoch in milliseconds, a large member count), and asyncpg then binds the
    compared parameter as ``int4`` as well. Text to ``BIGINT`` is exact over the whole
    64-bit range, and both fields it reads are integers in the models, so the stored JSON is
    always integer text. SQLite compiles it to ``CAST(json_extract(...) AS BIGINT)``, the
    same integer affinity as before."""
    return cast(doc[path].as_string(), BigInteger)


def _case_sort_column(sort_field: str) -> Any:
    """The ORDER BY expression for a case listing.

    The timestamp columns are materialised; ``risk_score`` is NOT a column (it lives
    inside the JSON ``doc``), so it is sorted via a numeric JSON extraction — a plain
    ``getattr(CaseRow, 'risk_score')`` returns None and SILENTLY no-ops the sort
    (BUG #13). Any other/unknown field falls back to created_at so the query never
    errors (matching ES tolerance of a missing sort field)."""
    if sort_field == "risk_score":
        # cast to Float so ordering is NUMERIC (2 < 10), not lexicographic, on both
        # SQLite (json_extract) and Postgres (->>) via the JSON accessor, which a
        # stored NUL escape cannot break (``readable_json``).
        return cast(readable_json(CaseRow.doc)["risk_score"].as_float(), Float)
    if sort_field in {"created_at", "updated_at"}:
        return getattr(CaseRow, sort_field)
    if sort_field == "member_count":
        # Round 19 (EVR, 4.10): a JSON integer; legacy rows (none stored) sort last.
        # Round 21 (FIX-D1): BIGINT, so a count past the 32-bit range sorts on PostgreSQL.
        return _json_bigint(readable_json(CaseRow.doc), "member_count")
    return CaseRow.created_at


def _case_order_by(sort_field: str, sort_order: str) -> list[Any]:
    """The full ORDER BY term list for a case listing: primary key, then TIEBREAKER.

    ``case_id`` is the table's primary key, so it is unique and totally orders any set
    of rows that tie on the primary key. Without it the SQL standard promises nothing
    about the order of equal keys, so ``LIMIT``/``OFFSET`` paging over a tied column
    (``risk_score`` clusters on a handful of round values; ``created_at`` is
    second-resolution) can repeat rows on one page and skip them on the next. SQLite
    usually falls back to rowid order and hides this in every offline test, which is why
    the contract is asserted on the emitted ORDER BY SHAPE, not on observed rows."""
    descending = sort_order == "desc"
    column = _case_sort_column(sort_field)
    tiebreaker = CaseRow.case_id
    if sort_field == "member_count":
        # Missing values last in both directions (the Elasticsearch ``missing: _last``).
        return [
            column.is_(None).asc(),
            column.desc() if descending else column.asc(),
            tiebreaker.desc() if descending else tiebreaker.asc(),
        ]
    return [
        column.desc() if descending else column.asc(),
        tiebreaker.desc() if descending else tiebreaker.asc(),
    ]


def _sql_event_activity() -> Any:
    """Round 19 (EVR, 4.10): the Event activity predicate over the JSON document (SQLite and
    PostgreSQL). Mirrors :func:`app.engine.events_routing.is_event_activity`.

    Every term is two-valued (never SQL NULL): an absent ``origin_role`` (a legacy case or one
    from a feed with no declared role) reads ``""``, so ``NOT`` of the predicate keeps that row
    in Active instead of dropping it as unknown."""
    doc = readable_json(CaseRow.doc)
    reason = func.coalesce(doc["awaiting_reason"].as_string(), "")
    return and_(
        CaseRow.status.in_(list(_OPEN_STATUSES)),
        func.coalesce(doc["origin_role"].as_string(), "") == "event",
        doc["verdict"].as_string().is_(None),
        doc["decision_by"].as_string().is_(None),
        func.coalesce(doc["assignee"].as_string(), "") == "",
        reason != "",
        ~reason.like(f"{DEFERRED_REASON_PREFIX}%"),
    )


def _sql_activity_clause(activity: str | None) -> Any | None:
    if activity == "only":
        return _sql_event_activity()
    if activity == "exclude":
        return ~_sql_event_activity()
    return None


class SqlCaseRepository(CaseRepository):
    """Cases persisted as JSON with materialised filter/sort columns."""

    #: Round 12 (WP-CM): see ``CaseStore.case_event_bus`` — one ``case.changed`` nudge
    #: on the ``cases`` realtime topic after every successful save.
    case_event_bus: Any = None
    publishes_case_events: bool = True
    #: Round 19: :meth:`aggregate` applies :func:`_sql_event_activity` to the open stock
    #: when a spec sets ``open_now_excludes_event_activity`` (see ``CaseRepository``).
    aggregate_open_now_excludes_event_activity: bool = True

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine
        self._sm = _sessionmaker(engine)

    async def save(self, case: Case) -> None:
        async with self._sm() as session:
            row = await session.get(CaseRow, case.case_id)
            # Product constructors stamp at creation and preserve the original values
            # on reconstruction.  This insert-only fallback covers direct repository
            # clients without attributing a legacy update to the process that touched it.
            if row is None:
                persisted = stamp_new_record(case)
            else:
                # Always restore the first row's pair. This covers an unchanged,
                # unstamped caller object as well as a direct caller that submits two
                # non-empty but changed values; historical nulls remain null.
                existing_doc = dict(row.doc or {})
                persisted = case.model_copy(
                    update={
                        "app_version": existing_doc.get("app_version"),
                        "build_sha": existing_doc.get("build_sha"),
                    }
                )
            doc = persisted.model_dump(mode="json")
            values = dict(
                cluster_signature=persisted.cluster_signature,
                status=persisted.status.value if persisted.status else "",
                source_surface=(
                    persisted.source_surface.value if persisted.source_surface else ""
                ),
                entity_value=_entity_value(persisted),
                # The COLUMN is a normalised index; ``doc`` keeps the raw value.
                created_at=_canonical_created_at(persisted.created_at),
                updated_at=persisted.updated_at or "",
                doc=doc,
            )
            created = row is None
            if row is None:
                session.add(CaseRow(case_id=case.case_id, **values))
            else:
                for k, v in values.items():
                    setattr(row, k, v)
            await session.commit()
        if self.publishes_case_events:
            # Ids, status and timestamps only (#7/#9); never fails the write.
            publish_case_changed(persisted, created=created, bus=self.case_event_bus)

    async def get(self, case_id: str) -> Case | None:
        async with self._sm() as session:
            row = await session.get(CaseRow, case_id)
            return Case.model_validate(row.doc) if row else None

    async def get_many(self, case_ids: Any) -> dict[str, Case]:
        """The cases with these ids in one query, keyed by id (the Case Manager
        queue's page read, Round 12 final review L1). An id with no case is absent."""
        ids = sorted({str(cid) for cid in (case_ids or []) if cid})
        if not ids:
            return {}
        async with self._sm() as session:
            rows = (await session.execute(
                select(CaseRow).where(CaseRow.case_id.in_(ids))
            )).scalars().all()
        return {row.case_id: Case.model_validate(row.doc) for row in rows}

    async def find_open_by_signature(self, signature: str) -> Case | None:
        stmt = (
            select(CaseRow)
            .where(CaseRow.cluster_signature == signature)
            .where(CaseRow.status.in_(_OPEN_STATUSES))
            .order_by(CaseRow.updated_at.desc())
            .limit(1)
        )
        async with self._sm() as session:
            row = (await session.execute(stmt)).scalars().first()
            return Case.model_validate(row.doc) if row else None

    async def list(
        self,
        *,
        status: str | None = None,
        source_surface: str | None = None,
        entity_value: str | None = None,
        limit: int = 50,
        offset: int = 0,
        sort_field: str = "created_at",
        sort_order: str = "desc",
        activity: str | None = None,
    ) -> tuple[list[Case], int]:
        stmt = select(CaseRow)
        count_stmt = select(func.count()).select_from(CaseRow)
        # Round 19 (EVR, 4.10): only or exclude Event activity.
        activity_clause = _sql_activity_clause(activity)
        if activity_clause is not None:
            stmt = stmt.where(activity_clause)
            count_stmt = count_stmt.where(activity_clause)
        if status:
            stmt = stmt.where(CaseRow.status == status)
            count_stmt = count_stmt.where(CaseRow.status == status)
        if source_surface:
            stmt = stmt.where(CaseRow.source_surface == source_surface)
            count_stmt = count_stmt.where(CaseRow.source_surface == source_surface)
        if entity_value:
            stmt = stmt.where(CaseRow.entity_value == entity_value)
            count_stmt = count_stmt.where(CaseRow.entity_value == entity_value)

        stmt = stmt.order_by(*_case_order_by(sort_field, sort_order))
        stmt = stmt.limit(limit).offset(offset)

        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
            total = int((await session.execute(count_stmt)).scalar() or 0)
        cases = [Case.model_validate(r.doc) for r in rows]
        return cases, total

    async def list_deferred_candidates(
        self, *, older_than: str, limit: int, after: Any = None, exclude_origin: str | None = None,
    ) -> list[Case]:
        """The cap-deferred candidates, oldest created first, in ONE query (Round 16
        B11): ``status = 'open'``, no ``verdict`` in the JSON document, its
        ``awaiting_reason`` starting with ``deferred:`` and ``updated_at`` before
        ``older_than`` (the materialised column, compared as text as every other
        window here). The drain no longer reads every OPEN case each tick.

        Round 16 CDX1: the page is a :class:`DeferredCandidates` whose ``next_after``
        is the last row's ``created_at`` and ``case_id`` (the ORDER BY, where the
        primary key breaks ties), and ``after`` reads the rows after it: a keyset,
        never ``OFFSET``. A full page has a marker; a short page is the end of the
        queue. A marker that is not two strings reads from the head."""
        if limit <= 0:
            return DeferredCandidates()
        awaiting = _sql_json_text("awaiting_reason")
        decider = _sql_json_text("decision_by")
        stmt = (
            select(CaseRow)
            .where(CaseRow.status == CaseStatus.OPEN.value)
            .where(_sql_json_text("verdict").is_(None))
            # Not a candidate a person acted on: it is never drained, so it must not
            # take a place on the page (``is_deferred_candidate``).
            .where(or_(decider.is_(None), decider != PERSON_DECIDER))
            .where(awaiting.like(f"{DEFERRED_REASON_PREFIX}%"))
            .where(CaseRow.updated_at < str(older_than or ""))
        )
        if exclude_origin:
            # Round 19 (EVR, C22): the first drain pass leaves event-born candidates out.
            stmt = stmt.where(func.coalesce(_sql_json_text("origin_role"), "") != str(exclude_origin))
        if (
            isinstance(after, (list, tuple)) and len(after) == 2
            and all(isinstance(part, str) for part in after)
        ):
            created, case_id = after
            stmt = stmt.where(or_(
                CaseRow.created_at > created,
                and_(CaseRow.created_at == created, CaseRow.case_id > case_id),
            ))
        stmt = stmt.order_by(*_case_order_by("created_at", "asc")).limit(int(limit))
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        cases = [Case.model_validate(row.doc) for row in rows]
        # The marker is the last ROW's key, not the last case kept below, so a row the
        # shared rule drops is never read again.
        next_after = (
            [str(rows[-1].created_at or ""), str(rows[-1].case_id)]
            if len(rows) >= int(limit) else None
        )
        # The JSON predicates are exact on SQLite and PostgreSQL; the shared rule is
        # checked again so a store quirk can never hand the drain a decided case.
        return DeferredCandidates(
            [
                case for case in cases
                if is_deferred_candidate(case, older_than=older_than)
                and not (exclude_origin and case.origin_role == exclude_origin)
            ],
            next_after=next_after,
        )

    async def list_event_deferred_candidates(
        self, *, older_than: str, decided_after_ms: int, limit: int,
    ) -> list[Case]:
        """Round 19 (EVR, C21): one page of event-born deferred candidates for the drain's second
        pass, ``routing.rank`` then ``routing.decided_at_ms`` descending (missing last), then
        ``case_id`` (SQLite and PostgreSQL through the JSON accessors)."""
        if limit <= 0:
            return []
        doc = readable_json(CaseRow.doc)
        decider = _sql_json_text("decision_by")
        rank = cast(doc[("routing", "rank")].as_integer(), Integer)
        # Round 21 (FIX-D1): epoch milliseconds overflow INTEGER; read as BIGINT.
        decided = _json_bigint(doc, ("routing", "decided_at_ms"))
        stmt = (
            select(CaseRow)
            .where(CaseRow.status == CaseStatus.OPEN.value)
            .where(_sql_json_text("verdict").is_(None))
            .where(or_(decider.is_(None), decider != PERSON_DECIDER))
            .where(_sql_json_text("awaiting_reason").like(f"{DEFERRED_REASON_PREFIX}%"))
            .where(CaseRow.updated_at < str(older_than or ""))
            .where(_sql_json_text("origin_role") == "event")
            .where(decided >= int(decided_after_ms))
            .order_by(rank.is_(None).asc(), rank.desc(), decided.is_(None).asc(), decided.desc(),
                      CaseRow.case_id.asc())
            .limit(int(limit))
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        cases = [Case.model_validate(row.doc) for row in rows]
        return [
            c for c in cases
            if is_deferred_candidate(c, older_than=older_than) and c.origin_role == "event"
        ]

    async def list_window(
        self,
        *,
        created_from: str | None = None,
        created_to: str | None = None,
        status: str | None = None,
        source_surface: str | None = None,
        entity_value: str | None = None,
        status_group: str | None = None,
        limit: int = 50,
        offset: int = 0,
        sort_field: str = "created_at",
        sort_order: str = "desc",
        activity: str | None = None,
    ) -> tuple[list[Case], int, bool]:
        """Native ``created_at`` window push-down → (cases, total, exact).

        WHERE + COUNT on the materialised, indexed ``created_at`` column, so the page
        is drawn from the WHOLE matching set (page 2 of a 30d window is the middle of
        that window, not the tail of the newest N rows) and ``total`` is a true count
        over the whole corpus rather than the length of one fetched page.

        The comparison is LEXICOGRAPHIC, the same idiom as :meth:`count_new_scans` /
        :meth:`count_created_since`. That is only sound while BOTH sides share one
        spelling, so both sides are normalised to it: the bounds by
        ``relative_to_iso_utc_strict``, and the COLUMN by :func:`_canonical_created_at`
        on every save (the raw value stays untouched in the JSON ``doc``). Without the
        write-side half the assumption was merely asserted — ``save`` stored whatever
        string it was handed — and a ``...Z`` or non-UTC-offset value was silently
        mis-placed by up to fourteen hours.

        NEVER-DROP (#4): a row whose ``created_at`` is NULL, empty, or not in that one
        canonical spelling is KEPT. Lexicographic comparison always yields an answer,
        so a value we cannot place in time would otherwise be silently dropped from
        every historical window; the two LIKE tests are what make "I cannot place this"
        visible instead. Because ``save`` writes ``""`` for an unreadable timestamp,
        this now agrees value-for-value with
        :func:`~app.stores.base.case_in_created_window` rather than approximating it
        with a shape heuristic. It costs the index on the OR branch; correctness over
        the plan.

        The residual, stated rather than glossed: a row written BEFORE the write-side
        normalisation and never re-saved may hold a readable but non-canonical spelling
        (``...Z``, a non-UTC offset). Such a row falls into the never-drop branch, so it
        is over-KEPT — it may appear in a window it does not belong to. That is the
        deliberate direction of the error (never-drop, never never-filter), it is
        strictly better than the silent mis-placement it replaces, and it disappears the
        first time the case is saved.

        An unresolvable BOUND is treated as absent rather than as "right now", and
        ``exact`` then reports ``False``: the applied window is wider than the one that
        was requested (see :func:`~app.stores.base.window_bounds_proven`).

        ``status_group`` pushes a MULTI-status lifecycle set down as a real ``IN``
        predicate over the materialised, indexed ``status`` column, resolved from the
        product's own status constants
        (:data:`~app.stores.base.CASE_STATUS_GROUPS`). It narrows WHICH rows match and
        therefore leaves the window's ``exact`` contract alone."""
        lo = relative_to_iso_utc_strict(created_from) if created_from else None
        hi = relative_to_iso_utc_strict(created_to) if created_to else None
        proven = window_bounds_proven(created_from, created_to, lo, hi)
        group = status_group_statuses(status_group)
        if lo is None and hi is None and group is None:
            cases, total = await self.list(
                status=status, source_surface=source_surface, entity_value=entity_value,
                limit=limit, offset=offset, sort_field=sort_field, sort_order=sort_order,
                activity=activity,
            )
            return cases, total, proven

        stmt = select(CaseRow)
        count_stmt = select(func.count()).select_from(CaseRow)
        for clause in (
            CaseRow.status == status if status else None,
            CaseRow.source_surface == source_surface if source_surface else None,
            CaseRow.entity_value == entity_value if entity_value else None,
            CaseRow.status.in_(list(group)) if group is not None else None,
            # Round 19 (EVR, 4.10): only or exclude Event activity.
            _sql_activity_clause(activity),
        ):
            if clause is not None:
                stmt = stmt.where(clause)
                count_stmt = count_stmt.where(clause)

        inside = [c for c in (
            CaseRow.created_at >= lo if lo is not None else None,
            CaseRow.created_at <= hi if hi is not None else None,
        ) if c is not None]
        # Only a request that actually carries a TIME bound gets the never-drop window
        # clause. A group-only request reaches this branch with no bounds at all, and
        # emitting the clause there would be an empty ``AND`` — a no-op at best and a
        # deprecation at worst — dressed up as a window that was never asked for.
        if inside:
            keep = or_(
                CaseRow.created_at.is_(None),
                CaseRow.created_at == "",
                ~CaseRow.created_at.like(_ISO_CREATED_AT_SHAPE),
                ~CaseRow.created_at.like(_ISO_CREATED_AT_UTC_TAIL),
                and_(*inside),
            )
            stmt = stmt.where(keep)
            count_stmt = count_stmt.where(keep)

        stmt = stmt.order_by(*_case_order_by(sort_field, sort_order))
        stmt = stmt.limit(limit).offset(offset)

        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
            total = int((await session.execute(count_stmt)).scalar() or 0)
        return [Case.model_validate(r.doc) for r in rows], total, proven

    async def list_scans(self, limit: int = 50) -> tuple[list[Case], int]:
        return await self.list(
            source_surface=SourceSurface.AUTOMATED_SCAN.value, limit=limit
        )

    async def count_new_scans(self, since_iso: str) -> int:
        stmt = (
            select(func.count())
            .select_from(CaseRow)
            .where(CaseRow.source_surface == SourceSurface.AUTOMATED_SCAN.value)
            .where(CaseRow.created_at > since_iso)
        )
        async with self._sm() as session:
            return int((await session.execute(stmt)).scalar() or 0)

    async def count_created_since(self, since_iso: str) -> int:
        """Native COUNT push-down on the materialized ``created_at`` column: cases
        created at/after ``since_iso`` (inclusive), across every surface/status. Same
        ISO-string comparison idiom as :meth:`count_new_scans` (the column stores the
        app's own consistently-formatted ISO timestamps)."""
        stmt = (
            select(func.count())
            .select_from(CaseRow)
            .where(CaseRow.created_at >= since_iso)
        )
        async with self._sm() as session:
            return int((await session.execute(stmt)).scalar() or 0)

    # -- Round 12 exact aggregates -------------------------------------------- #
    async def scan_page(
        self,
        *,
        limit: int = 1000,
        cursor: Any = None,
        created_from: Any = None,
        created_to: Any = None,
        raw: bool = False,
        statuses: Any = None,
        newest_first: bool = False,
        fields: Any = None,
    ) -> tuple[list[Case], Any | None, int | None, str]:
        """Keyset page over ``(created_at, case_id)`` — O(page) per call at any depth,
        unlike the inherited OFFSET export (diagnosis E7).

        The half-open window ``[created_from, created_to)`` is pushed down on the
        canonical ``created_at`` column with the same never-drop escape hatch as
        :meth:`list_window` (an empty or non-canonical column is always kept; the
        caller re-checks every row); ``statuses`` is pushed down on the indexed
        ``status`` column. ``total`` is counted once, on the first page, and carried in
        the cursor. Rows inserted mid-scan behind the keyset are not revisited, so the
        scan is ``bounded_at_start``.

        ``newest_first`` reads newest first by the REAL creation instant, then case id,
        with a ``created_at`` that cannot be placed in time last — the order the
        Elasticsearch store gets from its ``created_at`` date sort (``missing: _last``).
        See :meth:`_scan_newest_page`. ``fields`` is accepted and ignored (whole
        documents are read; a raw page's JSON is decoded in a worker thread, off the
        event loop)."""
        from ...engine.case_aggregate import iso_bound

        del fields

        cap = max(1, min(int(limit or 1000), 5000))
        state = dict(cursor) if isinstance(cursor, dict) else {}
        lo, hi = iso_bound(created_from), iso_bound(created_to)
        keep = _created_keep(lo, hi)
        wanted = sorted({str(v) for v in statuses}) if statuses is not None else None
        filters: list[Any] = []
        if keep is not None:
            filters.append(keep)
        if wanted is not None:
            filters.append(CaseRow.status.in_(wanted))
        # A raw page reads the document as TEXT and decodes it in a worker thread (see
        # ``_decode_docs``): a 1,000-row page of JSON decoded by the driver's result
        # processing would otherwise run on the event loop.
        doc_col = cast(CaseRow.doc, Text).label("doc") if raw else CaseRow.doc
        if newest_first:
            return await self._scan_newest_page(
                state=state, cap=cap, filters=filters, doc_col=doc_col, raw=raw,
                lo=lo, hi=hi,
            )
        after = state.get("after")
        stmt = select(CaseRow.created_at, CaseRow.case_id, doc_col).where(*filters)
        if isinstance(after, list) and len(after) == 2:
            stmt = stmt.where(or_(
                CaseRow.created_at > str(after[0]),
                and_(CaseRow.created_at == str(after[0]), CaseRow.case_id > str(after[1])),
            ))
        stmt = stmt.order_by(CaseRow.created_at.asc(), CaseRow.case_id.asc()).limit(cap)
        total = state.get("total")
        async with self._sm() as session:
            rows = (await session.execute(stmt)).all()
            if not isinstance(total, int):
                count_stmt = select(func.count()).select_from(CaseRow).where(*filters)
                total = int((await session.execute(count_stmt)).scalar() or 0)
        cases = await _page_cases([row.doc for row in rows], raw)
        if len(rows) < cap:
            return cases, None, total, "bounded_at_start"
        last = rows[-1]
        return (
            cases,
            {"phase": "asc", "after": [str(last.created_at), str(last.case_id)],
             "total": total},
            total,
            "bounded_at_start",
        )

    async def _scan_newest_page(
        self,
        *,
        state: dict[str, Any],
        cap: int,
        filters: list[Any],
        doc_col: Any,
        raw: bool,
        lo: str | None,
        hi: str | None,
    ) -> tuple[list[Any], Any | None, int | None, str]:
        """One ``newest_first`` page: the next ``cap`` rows of ONE stream ordered by
        ``(position, case_id)`` descending, where ``position`` is the canonical UTC
        spelling of the row's creation instant (``""`` when it cannot be placed, so
        those rows come last).

        The ``created_at`` column is lexicographically ordered only where it holds the
        canonical spelling, so the stream is merged from three sources, each read in
        that order and each bounded:

        * **canonical** rows: a descending keyset on the indexed column, at most
          ``cap`` rows with their documents;
        * **legacy** rows (a non-empty, non-canonical spelling written before the
          column was normalised; healed by their next save): only ``(created_at,
          case_id)`` is read, and each value is placed with the same parser the column
          normaliser and the engine use (:func:`_newest_position`);
        * **undated** rows (an empty column): ``case_id`` descending, at most ``cap``
          keys, read only when the canonical rows cannot fill the page.

        The legacy key read cannot use the index, so it is not repeated on every page:
        the cursor carries ``legacy_next``, the newest legacy key left behind the
        keyset (``None`` once none is left). The set of legacy rows only ever shrinks
        (a save heals a row AT its position; every new row is canonical or undated),
        so every legacy row still behind the keyset is at or behind that key, and the
        rows ahead of it are canonical rows alone. A page first reads those with the
        index only (the **head**); when the head fills the page, the page is complete
        without the legacy read. Only a page that reaches ``legacy_next`` reads the
        legacy keys again, for its remainder (the **tail**), and the tail recomputes
        ``legacy_next``. A page reads at most ``cap`` documents per source: the
        canonical ones with their keys, the chosen legacy/undated ones by id.

        The cursor stays a small keyset (``after = [position, case_id]``), so the scan
        is resumable, and a row re-saved mid-scan keeps its position (the column
        normaliser writes exactly the position the legacy read computed), so it is
        read once: the tail reads the legacy keys BEFORE its canonical page, and a row
        seen on both sides of a concurrent re-save is de-duplicated by case id."""
        bound = _newest_key(state.get("after"))
        # A cursor without ``legacy_next`` (the first page, or one written before it
        # existed) says nothing about the legacy rows, so its page reads them.
        known = bound is not None and "legacy_next" in state
        legacy_next = _newest_key(state.get("legacy_next")) if known else None
        total = state.get("total")
        async with self._sm() as session:
            taken: list[tuple[str, str, Any]] = []
            # ``bound`` is known here; past the last placed row there is no head.
            if legacy_next is not None and bound is not None and bound[0] != "":
                head = await session.execute(
                    _canonical_newest(filters, doc_col, below=bound, above=legacy_next)
                    .limit(cap)
                )
                taken = [(str(r.created_at), str(r.case_id), r.doc) for r in head.all()]
            legacy: list[tuple[str, str]] = []
            tail = len(taken) < cap
            if tail:
                # The head ran out (or there is none): every row between the keyset and
                # ``legacy_next`` is taken, so the tail continues from the last of them.
                if taken:
                    bound = (taken[-1][0], taken[-1][1])
                if not known or legacy_next is not None:
                    pairs = [(str(r.created_at), str(r.case_id)) for r in (await session.execute(
                        select(CaseRow.created_at, CaseRow.case_id).where(*filters).where(
                            CaseRow.created_at != "",
                            _not_canonical_created(),
                        )
                    )).all()]
                    if len(pairs) > _LEGACY_PLACE_OFFLOAD_AT:
                        legacy = await asyncio.to_thread(_legacy_positions, pairs, lo, hi, bound)
                    else:
                        legacy = _legacy_positions(pairs, lo, hi, bound)
                room = cap - len(taken)
                canonical: list[Any] = []
                if bound is None or bound[0] != "":
                    canonical = list((await session.execute(
                        _canonical_newest(filters, doc_col, below=bound).limit(room)
                    )).all())
                undated: list[str] = []
                if len(canonical) < room:
                    stmt = select(CaseRow.case_id).where(*filters, CaseRow.created_at == "")
                    if bound is not None and bound[0] == "":
                        stmt = stmt.where(CaseRow.case_id < bound[1])
                    undated = [str(cid) for cid in (await session.execute(
                        stmt.order_by(CaseRow.case_id.desc()).limit(room)
                    )).scalars().all()]
                taken.extend(_merge_newest(canonical, legacy, undated, room))
            fetch = [cid for _pos, cid, doc in taken if doc is _UNREAD]
            by_id: dict[str, Any] = {}
            if fetch:
                by_id = {str(r.case_id): r.doc for r in (await session.execute(
                    select(CaseRow.case_id, doc_col).where(CaseRow.case_id.in_(fetch))
                )).all()}
            if not isinstance(total, int):
                count_stmt = select(func.count()).select_from(CaseRow).where(*filters)
                total = int((await session.execute(count_stmt)).scalar() or 0)
        # A row deleted between its key read and its document read is simply absent.
        docs = [by_id[cid] if doc is _UNREAD else doc
                for _pos, cid, doc in taken if doc is not _UNREAD or cid in by_id]
        cases = await _page_cases(docs, raw)
        if len(taken) < cap:
            return cases, None, total, "bounded_at_start"
        last = (taken[-1][0], taken[-1][1])
        # The head alone filled the page: the legacy keys were not read and still sit
        # at or behind ``legacy_next``. Otherwise the tail read them (or knew none was
        # left): the newest one still behind the new keyset.
        following = (legacy_next if not tail
                     else next((key for key in legacy if key < last), None))
        return (
            cases,
            {"phase": "newest", "after": list(last),
             "legacy_next": list(following) if following is not None else None,
             "total": total},
            total,
            "bounded_at_start",
        )

    async def aggregate(self, spec: Any) -> Any | None:
        """``GROUP BY`` push-down over the JSON documents for COUNT-style specs.

        Answers ``count``/``open_now`` grouped by the materialised ``status`` /
        ``source_surface`` columns and the JSON fields ``verdict``, ``decision_by``,
        ``disposition``, ``assignee`` and ``source_id`` (``json_extract`` on SQLite,
        ``->>`` on PostgreSQL via SQLAlchemy's JSON accessor), filtered by the exact
        filters (and the ``event_activity`` filter, :func:`_sql_activity_clause`),
        windowed on the canonical ``created_at`` column. A spec with
        ``open_now_excludes_event_activity`` leaves open Event activity out of the open
        stock and of a bucket's open part by the same predicate. Calendar buckets come
        from the UTC hour (``substr(created_at, 1, 13)``) folded into ``spec.window.tz``
        periods in Python — exact whenever every UTC hour maps into one local period
        (any whole-hour offset zone); otherwise, or when a non-canonical legacy
        ``created_at`` would have to be placed in time, it returns ``None`` and the
        engine folds. Multi-valued and derived fields always fold."""
        return await _sql_case_pushdown(self._sm, spec)


def _not_canonical_created() -> Any:
    """``created_at`` the column order cannot place in time: empty, or not the canonical
    ``YYYY-MM-DDTHH:MM:SS…+00:00`` spelling (legacy rows)."""
    return or_(
        CaseRow.created_at == "",
        ~CaseRow.created_at.like(_ISO_CREATED_AT_SHAPE),
        ~CaseRow.created_at.like(_ISO_CREATED_AT_UTC_TAIL),
    )


# A newest-first page places this many legacy keys or more in a worker thread.
_LEGACY_PLACE_OFFLOAD_AT = 1000
# A row a newest-first page has chosen by key whose document is read afterwards.
_UNREAD: Any = object()


def _newest_key(value: Any) -> tuple[str, str] | None:
    """A cursor's ``[position, case_id]`` pair, or ``None`` when it holds none."""
    if isinstance(value, (list, tuple)) and len(value) == 2:
        return (str(value[0]), str(value[1]))
    return None


def _canonical_newest(
    filters: list[Any],
    doc_col: Any,
    *,
    below: tuple[str, str] | None,
    above: tuple[str, str] | None = None,
) -> Any:
    """Canonical rows with their documents, newest first by ``(created_at, case_id)``,
    strictly behind the keyset ``below`` and strictly ahead of ``above``: a range read
    on the indexed column (a canonical column value IS its stream position)."""
    stmt = select(CaseRow.created_at, CaseRow.case_id, doc_col).where(
        *filters, ~_not_canonical_created(),
    )
    if below is not None:
        stmt = stmt.where(or_(
            CaseRow.created_at < below[0],
            and_(CaseRow.created_at == below[0], CaseRow.case_id < below[1]),
        ))
    if above is not None:
        stmt = stmt.where(or_(
            CaseRow.created_at > above[0],
            and_(CaseRow.created_at == above[0], CaseRow.case_id > above[1]),
        ))
    return stmt.order_by(CaseRow.created_at.desc(), CaseRow.case_id.desc())


def _newest_position(value: Any) -> str:
    """A ``created_at``'s position in the newest-first stream: the canonical column
    spelling of its instant (exactly what :func:`_canonical_created_at` writes on the
    row's next save, via the engine's own parser), or ``""`` when it cannot be placed
    in time (such rows sort last, as Elasticsearch's ``missing: _last`` does)."""
    try:
        return _canonical_created_at(value)
    except (ValueError, OverflowError, OSError, TypeError):
        return ""


def _legacy_positions(
    pairs: list[tuple[str, str]],
    lo: str | None,
    hi: str | None,
    bound: tuple[str, str] | None,
) -> list[tuple[str, str]]:
    """Legacy ``(created_at, case_id)`` keys → ``(position, case_id)`` newest first,
    keeping only those behind the keyset ``bound``. A row now PLACED outside
    ``[lo, hi)`` is left out (the caller's own window check, on the same parser, would
    drop it); one that still cannot be placed is always kept (never-drop, #4). Pure;
    runs in a worker thread for a large set."""
    out: list[tuple[str, str]] = []
    for raw, case_id in pairs:
        position = _newest_position(raw)
        if position and ((lo is not None and position < lo)
                         or (hi is not None and position >= hi)):
            continue
        if bound is not None and (position, case_id) >= bound:
            continue
        out.append((position, case_id))
    out.sort(reverse=True)
    return out


def _merge_newest(
    canonical: list[Any],
    legacy: list[tuple[str, str]],
    undated: list[str],
    cap: int,
) -> list[tuple[str, str, Any]]:
    """The first ``cap`` distinct rows of the three newest-first sources merged by
    ``(position, case_id)`` descending → ``[(position, case_id, doc-or-_UNREAD)]``.
    Each source is already in that order (the canonical one in the database's own
    order, which the merge preserves); a case id met twice (a row re-saved between two
    of the reads) is taken once."""
    import heapq

    streams = (
        ((str(r.created_at), str(r.case_id), r.doc) for r in canonical),
        ((position, case_id, _UNREAD) for position, case_id in legacy),
        (("", case_id, _UNREAD) for case_id in undated),
    )
    taken: list[tuple[str, str, Any]] = []
    seen: set[str] = set()
    for position, case_id, doc in heapq.merge(
        *streams, key=lambda item: (item[0], item[1]), reverse=True,
    ):
        if len(taken) >= cap:
            break
        if case_id in seen:
            continue
        seen.add(case_id)
        taken.append((position, case_id, doc))
    return taken


async def _page_cases(docs: list[Any], raw: bool) -> list[Any]:
    """A page's stored documents → raw dicts (decoded in a worker thread) or ``Case``."""
    if raw:
        return await asyncio.to_thread(_decode_docs, docs)
    return [Case.model_validate(doc) for doc in docs]


# A canonical ``created_at``/``ts`` whose fields are out of range (month 13, minute 60,
# 30 February): it passes the LIKE shape, but the fold cannot place it in time, so a
# push-down that string-compared it would count what the fold calls undatable.
_PG_VALID_ISO_PREFIX = (
    r"^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]"
)


def _impossible_iso(column: Any, dialect: str) -> Any | None:
    """A predicate true for a non-empty canonical-looking timestamp that is not a real
    instant, or ``None`` when the dialect offers no check (the caller then relies on
    the shape guard alone)."""
    if dialect == "sqlite":
        return and_(column != "", or_(
            func.julianday(column).is_(None),
            func.strftime("%Y-%m-%dT%H:%M:%S", column) != func.substr(column, 1, 19),
        ))
    if dialect == "postgresql":
        return and_(column != "", ~column.op("~")(_PG_VALID_ISO_PREFIX))
    return None


def _session_dialect(session: Any) -> str:
    try:
        return str(session.get_bind().dialect.name)
    except Exception:  # noqa: BLE001
        return ""


async def _begin_snapshot(session: Any) -> bool:
    """Make every later statement of ``session`` read ONE database snapshot, so a
    multi-statement push-down (groups, total, missing count, edges, open stock) is one
    consistent answer whose total always equals the sum of its groups.

    PostgreSQL: a ``REPEATABLE READ`` transaction (its snapshot is taken at the first
    statement and held). SQLite: an explicit read transaction (the pysqlite driver
    otherwise runs each SELECT in autocommit, i.e. on its own snapshot). Returns False
    when neither could be established — the caller then declines the push-down and the
    engine folds, rather than claiming a consistency it cannot prove."""
    try:
        name = session.get_bind().dialect.name
    except Exception:  # noqa: BLE001
        return False
    try:
        if name == "postgresql":
            await session.connection(execution_options={"isolation_level": "REPEATABLE READ"})
            return True
        if name == "sqlite":
            await session.execute(text("BEGIN"))
            return True
    except Exception as exc:  # noqa: BLE001 — no snapshot: fold instead
        logger.debug("snapshot transaction unavailable: %s", exc)
    return False


def _decode_docs(values: list[Any]) -> list[dict[str, Any]]:
    """Stored case documents read as JSON text (or, from a driver that already
    decoded them, as mappings) → fresh dicts; a NULL or non-object document is ``{}``,
    as before. Pure; called in a worker thread for raw scan pages."""
    import json

    out: list[dict[str, Any]] = []
    for value in values:
        if isinstance(value, (bytes, bytearray)):
            value = value.decode("utf-8")
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except ValueError:
                value = None
        out.append(dict(value) if isinstance(value, dict) else {})
    return out


def _created_keep(lo: str | None, hi: str | None) -> Any | None:
    """The never-drop ``[lo, hi)`` predicate on the canonical ``created_at`` column."""
    inside = [c for c in (
        CaseRow.created_at >= lo if lo is not None else None,
        CaseRow.created_at < hi if hi is not None else None,
    ) if c is not None]
    if not inside:
        return None
    return or_(
        CaseRow.created_at == "",
        ~CaseRow.created_at.like(_ISO_CREATED_AT_SHAPE),
        ~CaseRow.created_at.like(_ISO_CREATED_AT_UTC_TAIL),
        and_(*inside),
    )


def _sql_json_text(key: str) -> Any:
    return readable_json(CaseRow.doc)[key].as_string()


_SQL_GROUP_FIELDS: dict[str, Any] = {
    "status": lambda: CaseRow.status,
    "status_group": lambda: CaseRow.status,
    "surface": lambda: CaseRow.source_surface,
    "verdict": lambda: _sql_json_text("verdict"),
    "decided_by": lambda: _sql_json_text("decision_by"),
    "disposition": lambda: _sql_json_text("disposition"),
    "assignee": lambda: _sql_json_text("assignee"),
    "source": lambda: _sql_json_text("source_id"),
}
_SQL_FILTER_FIELDS: dict[str, Any] = {
    "status": lambda: CaseRow.status,
    "status_group": lambda: CaseRow.status,
    "verdict": lambda: _sql_json_text("verdict"),
    "entity": lambda: CaseRow.entity_value,
    "surface": lambda: CaseRow.source_surface,
    "decided_by": lambda: _sql_json_text("decision_by"),
}
_SQL_PUSHDOWN_METRICS = frozenset({"count", "open_now"})


def _sql_group_value(name: str, raw: Any) -> Any:
    from ..base import CASE_STATUS_GROUPS

    if raw is None:
        return None
    text_value = str(raw)
    if name == "status_group":
        if text_value in CASE_STATUS_GROUPS["active"]:
            return "active"
        if text_value in CASE_STATUS_GROUPS["terminal"]:
            return "terminal"
        return None
    if name == "assignee":
        return text_value.strip() or None
    if name in ("source", "verdict", "decided_by", "disposition"):
        return text_value or None
    return text_value or None


async def _sql_case_pushdown(sessionmaker: Any, spec: Any) -> Any | None:
    from datetime import datetime as _datetime
    from datetime import timedelta as _timedelta

    from ...engine.case_aggregate import (
        MISSING_BUCKET,
        RowSet,
        build_case_result,
        iso_bound,
        normalise_case_filters,
    )
    from ...engine.time_windows import period_start, zone_for
    from ..base import CASE_STATUS_GROUPS

    metrics = set(spec.metrics)
    if not metrics <= _SQL_PUSHDOWN_METRICS:
        return None
    group_by = tuple(spec.group_by)
    if any(name not in _SQL_GROUP_FIELDS for name in group_by):
        return None
    try:
        filters = normalise_case_filters(spec.filters or {})
    except ValueError:
        return None
    if any(key not in _SQL_FILTER_FIELDS and key != "event_activity" for key in filters):
        return None

    clauses: list[Any] = []
    for key, values in filters.items():
        if key == "event_activity":
            # Round 19: the case list's ``activity`` predicate (one value, validated).
            clauses.append(_sql_activity_clause(values[0]))
            continue
        column = _SQL_FILTER_FIELDS[key]()
        if key == "status_group":
            statuses = sorted({s for v in values for s in CASE_STATUS_GROUPS.get(v, ())})
            clauses.append(column.in_(statuses))
        else:
            clauses.append(column.in_(list(values)))
    window = spec.window
    lo = iso_bound(window.start) if window.start is not None else None
    hi = None if window.open_end else iso_bound(window.end)
    # A bounded window is a positive range on the canonical column: an empty
    # ``created_at`` is not in it (disclosed in ``missing_created``), exactly the fold's
    # membership rule. Sound only once the guard below has proven every filtered row is
    # either empty or canonical.
    in_window: list[Any] = [c for c in (
        CaseRow.created_at >= lo if lo is not None else None,
        CaseRow.created_at < hi if hi is not None else None,
    ) if c is not None]
    non_canonical = and_(
        CaseRow.created_at != "",
        or_(
            ~CaseRow.created_at.like(_ISO_CREATED_AT_SHAPE),
            ~CaseRow.created_at.like(_ISO_CREATED_AT_UTC_TAIL),
        ),
    )
    want_open = "open_now" in metrics
    # Round 19: Open now as the Case Manager Active scope counts it (open Event activity out).
    open_excludes_activity = want_open and bool(getattr(spec, "open_now_excludes_event_activity", False))
    unit = spec.bucket
    zone, _ = zone_for(window.tz)
    group_cols = [_SQL_GROUP_FIELDS[name]().label(f"g{i}") for i, name in enumerate(group_by)]
    cols = list(group_cols)
    if want_open and not open_excludes_activity:
        cols.append(CaseRow.status.label("st"))
    hour = func.substr(CaseRow.created_at, 1, 13).label("hr")
    if unit:
        cols.append(hour)
    active = set(CASE_STATUS_GROUPS["active"])
    state = RowSet()
    hour_cache: dict[str, Any] = {}

    def bucket_of(raw_hour: Any) -> Any:
        """The local bucket of one UTC hour, or ``False`` when the hour straddles two."""
        text_hour = str(raw_hour or "")
        if not text_hour:
            return MISSING_BUCKET
        if text_hour in hour_cache:
            return hour_cache[text_hour]
        try:
            start = _datetime.fromisoformat(text_hour + ":00:00+00:00")
        except ValueError:  # a legacy ISO-shaped but unreadable value: let the fold place it
            hour_cache[text_hour] = False
            return False
        first = period_start(start, unit, zone)
        last = period_start(start + _timedelta(minutes=59, seconds=59, microseconds=999_999),
                            unit, zone)
        hour_cache[text_hour] = first if first == last else False
        return hour_cache[text_hour]

    async with sessionmaker() as session:
        if not await _begin_snapshot(session):
            return None  # no single snapshot: the fold answers instead
        # The guard runs over the FILTERS ONLY, never the window: a legacy spelling
        # string order misplaces (an offset that sorts outside the window but falls
        # inside it, or an unreadable ISO-shaped value) must make the push-down decline.
        impossible = _impossible_iso(CaseRow.created_at, _session_dialect(session))
        guard = non_canonical if impossible is None else or_(non_canonical, impossible)
        if int((await session.execute(
            select(func.count()).select_from(CaseRow).where(*clauses, guard)
        )).scalar() or 0):
            return None  # a legacy or impossible spelling only the fold can judge
        if cols:
            stmt = (
                select(*cols, func.count().label("n"))
                .select_from(CaseRow)
                .where(*clauses, *in_window)
                .group_by(*cols)
            )
            for row in (await session.execute(stmt)).all():
                mapping = row._mapping
                count = int(mapping["n"] or 0)
                gkey = tuple(
                    _sql_group_value(name, mapping[f"g{i}"]) for i, name in enumerate(group_by)
                )
                bkey: Any = None
                if unit:
                    bkey = bucket_of(mapping["hr"])
                    if bkey is False:
                        return None
                opened = (
                    count if want_open and not open_excludes_activity and str(mapping["st"]) in active
                    else 0
                )
                state.acc(gkey, bkey).add_counts(count, opened)
        state.total = int((await session.execute(
            select(func.count()).select_from(CaseRow).where(*clauses, *in_window)
        )).scalar() or 0)
        state.totals.add_counts(state.total, 0)
        # Matching cases with no creation date: inside an all-time total, disclosed
        # beside a bounded one (they match no range).
        state.missing = int((await session.execute(
            select(func.count()).select_from(CaseRow)
            .where(*clauses, CaseRow.created_at == "")
        )).scalar() or 0)
        edges = (await session.execute(
            select(func.min(CaseRow.created_at), func.max(CaseRow.created_at))
            .where(*clauses, *in_window, CaseRow.created_at != "")
        )).one()
        if want_open:
            open_clauses = [*clauses, CaseRow.status.in_(sorted(active))]
            if open_excludes_activity:
                open_clauses.append(~_sql_event_activity())
            if open_excludes_activity and unit:
                # A bucket's open part: the window's cases that are open now and not open
                # Event activity, the fold's ``_facts`` reading, counted per group and period.
                part_cols = [*group_cols, hour]
                stmt = (
                    select(*part_cols, func.count().label("n"))
                    .select_from(CaseRow)
                    .where(*open_clauses, *in_window)
                    .group_by(*part_cols)
                )
                for row in (await session.execute(stmt)).all():
                    mapping = row._mapping
                    gkey = tuple(
                        _sql_group_value(name, mapping[f"g{i}"]) for i, name in enumerate(group_by)
                    )
                    bkey = bucket_of(mapping["hr"])
                    if bkey is False:
                        return None
                    state.acc(gkey, bkey).add_counts(0, int(mapping["n"] or 0))
            state.open_total = int((await session.execute(
                select(func.count()).select_from(CaseRow).where(*open_clauses)
            )).scalar() or 0)
            if not unit and group_cols:
                stmt = (
                    select(*group_cols, func.count().label("n"))
                    .select_from(CaseRow)
                    .where(*open_clauses)
                    .group_by(*group_cols)
                )
                for row in (await session.execute(stmt)).all():
                    mapping = row._mapping
                    gkey = tuple(
                        _sql_group_value(name, mapping[f"g{i}"])
                        for i, name in enumerate(group_by)
                    )
                    state.open_by_group[gkey] = (
                        state.open_by_group.get(gkey, 0) + int(mapping["n"] or 0)
                    )
    state.earliest = parse_es_timestamp(edges[0]) if edges[0] else None
    state.latest = parse_es_timestamp(edges[1]) if edges[1] else None
    state.scanned = state.total
    return build_case_result(
        spec, state, exact=True, consistency="point_in_time", method="pushdown",
        expected_total=state.total,
    )


_SQL_USAGE_GROUPS = ("role", "model", "surface", "service_tier", "provider")
_SQL_USAGE_FILTERS = ("role", "model", "surface", "case_id")


async def _sql_usage_pushdown(sessionmaker: Any, spec: Any) -> Any | None:
    from datetime import datetime as _datetime
    from datetime import timedelta as _timedelta

    from ...engine.case_aggregate import (
        MISSING_USAGE_BUCKET,
        UsageRowSet,
        build_usage_result,
        iso_bound,
        usage_values,
    )
    from ...engine.time_windows import period_start, zone_for

    group_by = tuple(spec.group_by)
    if any(name not in _SQL_USAGE_GROUPS for name in group_by):
        return None
    filters: list[Any] = []
    for key, raw in (spec.filters or {}).items():
        if key not in _SQL_USAGE_FILTERS:
            return None
        values = raw if isinstance(raw, (list, tuple, set)) else [raw]
        wanted = sorted({str(v).strip() for v in values if v is not None and str(v).strip()})
        if not wanted:
            continue
        filters.append(getattr(UsageRow, key).in_(wanted))
    window = spec.window
    lo = iso_bound(window.start) if window.start is not None else None
    hi = None if window.open_end else iso_bound(window.end)
    # Positive range (an empty ``ts`` is disclosed, not counted, in a bounded window).
    in_window: list[Any] = [c for c in (
        UsageRow.ts >= lo if lo is not None else None,
        UsageRow.ts < hi if hi is not None else None,
    ) if c is not None]
    non_canonical = and_(
        UsageRow.ts != "",
        or_(~UsageRow.ts.like(_ISO_CREATED_AT_SHAPE), ~UsageRow.ts.like(_ISO_CREATED_AT_UTC_TAIL)),
    )
    unit = spec.bucket
    zone, _ = zone_for(window.tz)
    column_for = {
        "role": UsageRow.role,
        "model": UsageRow.model,
        "surface": UsageRow.surface,
        "provider": UsageRow.model,
        "service_tier": readable_json(UsageRow.doc)["processing_tier"].as_string(),
    }
    cols = [column_for[name].label(f"g{i}") for i, name in enumerate(group_by)]
    if unit:
        cols.append(func.substr(UsageRow.ts, 1, 13).label("hr"))
    sums = [
        func.count().label("calls"),
        func.sum(UsageRow.cost).label("cost"),
        func.sum(UsageRow.total_tokens).label("total_tokens"),
        func.sum(readable_json(UsageRow.doc)["prompt_tokens"].as_integer()).label("input_tokens"),
        func.sum(readable_json(UsageRow.doc)["completion_tokens"].as_integer()).label("output_tokens"),
    ]
    state = UsageRowSet()
    hour_cache: dict[str, Any] = {}

    def bucket_of(raw_hour: Any) -> Any:
        text_hour = str(raw_hour or "")
        if not text_hour:
            return MISSING_USAGE_BUCKET
        if text_hour not in hour_cache:
            try:
                start = _datetime.fromisoformat(text_hour + ":00:00+00:00")
            except ValueError:
                hour_cache[text_hour] = False
                return False
            first = period_start(start, unit, zone)
            last = period_start(
                start + _timedelta(minutes=59, seconds=59, microseconds=999_999), unit, zone
            )
            hour_cache[text_hour] = first if first == last else False
        return hour_cache[text_hour]

    def group_value(name: str, raw: Any) -> Any:
        if name == "provider":
            return usage_values({"model": raw}, "provider")
        if name == "service_tier":
            return usage_values({"processing_tier": raw}, "service_tier")
        text_value = str(raw) if raw is not None else ""
        return text_value or None

    async with sessionmaker() as session:
        if not await _begin_snapshot(session):
            return None  # no single snapshot: the fold answers instead
        # Guard over the filters only (never the window): see the case push-down.
        impossible = _impossible_iso(UsageRow.ts, _session_dialect(session))
        guard = non_canonical if impossible is None else or_(non_canonical, impossible)
        if int((await session.execute(
            select(func.count()).select_from(UsageRow).where(*filters, guard)
        )).scalar() or 0):
            return None
        stmt = select(*cols, *sums).select_from(UsageRow).where(*filters, *in_window)
        if cols:
            stmt = stmt.group_by(*cols)
        rows = (await session.execute(stmt)).all()
        missing = int((await session.execute(
            select(func.count()).select_from(UsageRow)
            .where(*filters, UsageRow.ts == "")
        )).scalar() or 0)
        edges = (await session.execute(
            select(func.min(UsageRow.ts), func.max(UsageRow.ts))
            .where(*filters, *in_window, UsageRow.ts != "")
        )).one()
    for row in rows:
        mapping = row._mapping
        calls = int(mapping["calls"] or 0)
        if not calls:
            continue
        gkey = tuple(group_value(name, mapping[f"g{i}"]) for i, name in enumerate(group_by))
        bkey: Any = None
        if unit:
            bkey = bucket_of(mapping["hr"])
            if bkey is False:
                return None
        values = (calls, int(mapping["input_tokens"] or 0), int(mapping["output_tokens"] or 0),
                  int(mapping["total_tokens"] or 0), float(mapping["cost"] or 0.0))
        state.acc(gkey, bkey).add_sums(*values)
        state.totals.add_sums(*values)
    state.missing = missing
    state.earliest = parse_es_timestamp(edges[0]) if edges[0] else None
    state.latest = parse_es_timestamp(edges[1]) if edges[1] else None
    state.scanned = state.totals.calls
    return build_usage_result(
        spec, state, exact=True, consistency="point_in_time",
        method="pushdown", expected_total=state.totals.calls,
    )


# --------------------------------------------------------------------------- #
# The audit read predicate (``app.audit.query``) as a SQL expression. Every leaf is
# two-valued (``IS NOT NULL AND ...``), so ``NOT`` means what it means in Python and
# Elasticsearch: a row without the field does not match ``Eq`` and does match
# ``Not(Eq)``. Real columns are used where they exist (``ts``, ``action_type``,
# ``case_id``); everything else is read from the JSON document through
# ``readable_json``, so a ``\u0000`` stored anywhere in a row (an older build wrote
# them; audit rows are never rewritten) cannot fail the read on PostgreSQL.
# --------------------------------------------------------------------------- #
def _audit_field(name: str) -> Any:
    if name == "action_type":
        return AuditRow.action_type
    if name == "case_id":
        return AuditRow.case_id
    path = tuple(name.split("."))
    doc = readable_json(AuditRow.doc)
    return (doc[path[0]] if len(path) == 1 else doc[path]).as_string()


def _like_escape(text_value: str) -> str:
    return text_value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _audit_sql(pred: Any) -> Any:
    from ...audit.events import ascii_lower
    from ...audit.query import And, Contains, Eq, In, Not, Or, Prefix, Present, TsRange

    if isinstance(pred, And):
        return and_(*(_audit_sql(i) for i in pred.items)) if pred.items else true()
    if isinstance(pred, Or):
        return or_(*(_audit_sql(i) for i in pred.items)) if pred.items else false()
    if isinstance(pred, Not):
        return ~_audit_sql(pred.item)
    if isinstance(pred, TsRange):
        clauses = []
        if pred.gte is not None:
            clauses.append(AuditRow.ts >= pred.gte.astimezone(timezone.utc).isoformat())
        if pred.lte is not None:
            clauses.append(AuditRow.ts <= pred.lte.astimezone(timezone.utc).isoformat())
        return and_(*clauses) if clauses else true()
    expr = _audit_field(pred.field)
    present = expr.is_not(None)
    if isinstance(pred, Present):
        return present
    if isinstance(pred, Eq):
        return and_(present, expr == pred.value)
    if isinstance(pred, In):
        return and_(present, expr.in_(list(pred.values))) if pred.values else false()
    if isinstance(pred, Prefix):
        return and_(present, func.substr(expr, 1, len(pred.prefix)) == pred.prefix)
    if isinstance(pred, Contains):
        # Both sides are lowered by the database, so the folding is the same on both:
        # ASCII on SQLite (as the Python reference), Unicode on PostgreSQL. The needle
        # is ASCII-lowered first so SQLite and the reference agree byte for byte.
        pattern = f"%{_like_escape(ascii_lower(pred.text))}%"
        return and_(present, func.lower(expr).like(func.lower(literal(pattern)), escape="\\"))
    raise TypeError(f"not an audit predicate: {pred!r}")


class SqlAuditRepository(AuditRepository):
    """Append-only audit log. INSERT only — no update/delete path exists."""

    #: Round 20 (HEALTH-D12): set only on the real writer (``AppState``).
    health_counter: Any = None

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine
        self._sm = _sessionmaker(engine)

    async def write(self, doc: AuditDoc) -> None:
        try:
            await self.write_strict(doc)
        except Exception as exc:  # noqa: BLE001
            logger.error("AUDIT WRITE FAILED (action=%s case=%s): %s",
                         doc.action_type, doc.case_id, exc)

    async def write_strict(self, doc: AuditDoc) -> None:
        """Append one row and propagate failure for privileged durability gates.

        Privileged events may supply a deterministic ``event_id``. Map it to a
        negative surrogate key (ordinary autoincrement rows are positive) so the
        database primary key provides cross-process exactly-once insertion without
        a schema migration. A duplicate is accepted only when the stored semantic
        payload is equivalent (the first append retains its timestamp); a hash
        collision fails closed.
        """
        counter = self.health_counter
        if counter is None:
            await self._append_strict(doc)
            return
        try:
            await self._append_strict(doc)
        except Exception:
            counter.note(ok=False)
            raise
        counter.note(ok=True)

    async def _append_strict(self, doc: AuditDoc) -> None:
        payload = stamp_new_record(doc).model_dump(mode="json")
        row_id: int | None = None
        if doc.event_id:
            digest = hashlib.sha256(doc.event_id.encode("utf-8")).digest()
            row_id = -(int.from_bytes(digest[:8], "big") & ((1 << 63) - 1) or 1)
        async with self._sm() as session:
            session.add(
                AuditRow(
                    **({"id": row_id} if row_id is not None else {}),
                    ts=payload.get("ts", "") or "",
                    case_id=payload.get("case_id"),
                    action_type=payload.get("action_type", "") or "",
                    doc=payload,
                )
            )
            try:
                await session.commit()
            except IntegrityError:
                await session.rollback()
                if row_id is None:
                    raise
                existing = await session.get(AuditRow, row_id)
                existing_payload = dict(existing.doc or {}) if existing else {}
                retry_metadata = {"ts", "app_version", "build_sha"}
                existing_semantic = {
                    key: value
                    for key, value in existing_payload.items()
                    if key not in retry_metadata
                }
                payload_semantic = {
                    key: value
                    for key, value in payload.items()
                    if key not in retry_metadata
                }
                # A row an older build wrote records a longer name whole; this build
                # records its key (``audit_actor_key``). The same retry, not a collision.
                if (
                    "actor" in existing_semantic
                    and "actor" in payload_semantic
                    and same_recorded_actor(existing_semantic["actor"], payload_semantic["actor"])
                ):
                    existing_semantic["actor"] = payload_semantic["actor"]
                if existing is None or existing_semantic != payload_semantic:
                    raise RuntimeError(
                        f"audit event id collision: {doc.event_id}"
                    )

    async def record(
        self,
        *,
        action_type: ActionType,
        surface: str = "",
        actor: str = "",
        case_id: str | None = None,
        source_id: str | None = None,
        model: str | None = None,
        prompt_excerpt: str | None = None,
        query_text: str | None = None,
        tool_name: str | None = None,
        tool_input: Any = None,
        tool_output_summary: str | None = None,
        result_summary: str | None = None,
        outcome: str | None = None,
        actor_type: str | None = None,
        action: str | None = None,
        actor_role: str | None = None,
        client: AuditClient | dict[str, Any] | None = None,
        session_ref: str | None = None,
        target: AuditTarget | dict[str, Any] | None = None,
        changes: list[AuditChange | dict[str, Any]] | None = None,
        request_id: str | None = None,
        run_id: str | None = None,
    ) -> None:
        try:
            doc = build_audit_doc_best_effort(
                action_type=action_type,
                surface=surface,
                actor=actor,
                case_id=case_id,
                source_id=source_id,
                model=model,
                prompt_excerpt=prompt_excerpt,
                query_text=query_text,
                tool_name=tool_name,
                tool_input=tool_input,
                tool_output_summary=tool_output_summary,
                result_summary=result_summary,
                outcome=outcome,
                actor_type=actor_type,
                action=action,
                actor_role=actor_role,
                client=client,
                session_ref=session_ref,
                target=target,
                changes=changes,
                request_id=request_id,
                run_id=run_id,
            )
        except Exception as exc:  # noqa: BLE001 (best effort: never raise into the caller)
            logger.error("AUDIT WRITE FAILED (action=%s case=%s): invalid row: %s",
                         action_type, case_id, exc)
            return
        await self.write(doc)

    async def records_for_case(self, case_id: str, limit: int = 500, *, strict: bool = False) -> list[dict[str, Any]]:
        """Newest bounded audit rows, returned oldest-first for the trace timeline. Round 20
        (LOGS SPEC 4.7 route 1): with ``strict`` a failed read raises."""
        cap = max(1, min(int(limit or 500), 500))
        stmt = (
            select(AuditRow)
            .where(AuditRow.case_id == case_id)
            .order_by(AuditRow.ts.desc(), AuditRow.id.desc())
            .limit(cap)
        )
        try:
            async with self._sm() as session:
                rows = list((await session.execute(stmt)).scalars().all())
            rows.reverse()
            return [r.doc or {} for r in rows]
        except Exception as exc:  # noqa: BLE001
            logger.warning("Audit read for case %s failed: %s", case_id, exc)
            if strict:
                raise
            return []

    async def records_for_actor(self, actor: str, limit: int = 50) -> list[dict[str, Any]]:
        """Recent audit rows attributed to ``actor`` (NEWEST first) — the per-user
        account-activity feed (Wave 3). ``actor`` lives inside the JSON ``doc``; the
        filter is pushed into SQL through a JSON accessor (Round 14), so a sparse
        actor's rows are found however far back they are. A read failure RAISES: the
        caller reports it as unavailable, never as an empty feed."""
        from ...audit.query import Eq

        if not actor:
            return []
        stmt = (
            select(AuditRow)
            .where(_audit_sql(Eq("actor", actor)))
            .order_by(AuditRow.ts.desc(), AuditRow.id.desc())
            .limit(max(1, int(limit)))
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        return [r.doc or {} for r in rows]

    async def records(
        self,
        *,
        actor: str | None = None,
        action_type: str | None = None,
        surface: str | None = None,
        case_id: str | None = None,
        source_id: str | None = None,
        ts_from: str | None = None,
        ts_to: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """Filtered, bounded listing for the admin audit viewer (W7c), NEWEST first.

        ``action_type``, ``case_id`` and the ``ts`` range use their real columns;
        ``actor``, ``surface`` and ``source_id`` (A5.3) live inside the JSON ``doc``
        and are pushed into SQL through JSON accessors (Round 14 SPEC §4.5.3) instead
        of the former paged Python scan, so the result is exact at any depth.
        Read-only. A read failure RAISES, so no caller can mistake it for no rows."""
        from ...audit.query import Eq, all_of

        parts = [
            Eq(name, value)
            for name, value in (("actor", actor), ("surface", surface), ("source_id", source_id))
            if value
        ]
        where = [_audit_sql(all_of(*parts))]
        if action_type:
            where.append(AuditRow.action_type == action_type)
        if case_id:
            where.append(AuditRow.case_id == case_id)
        if ts_from:
            where.append(AuditRow.ts >= ts_from)
        if ts_to:
            where.append(AuditRow.ts <= ts_to)
        stmt = (
            select(AuditRow)
            .where(and_(*where))
            .order_by(AuditRow.ts.desc(), AuditRow.id.desc())
            .limit(max(1, int(limit)))
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        return [r.doc or {} for r in rows]

    # ------------------------------------------------------------------ #
    # Round 14 read API (SPEC §4.5.5): filters pushed into SQL through JSON
    # accessors (no Python scan, no migration), keyset pages on ``(ts, id)`` and
    # exact counts.
    # ------------------------------------------------------------------ #
    async def search_page(
        self,
        predicate: Any,
        *,
        order: str = "desc",
        limit: int = 50,
        cursor: Any = None,
        track_total: int = 10_000,
        count: bool = True,
    ) -> AuditSearchPage:
        """Keyset page on ``(ts, id)`` (both orders) with an exact total.

        ``count=False`` (Round 15, SPEC D3.6) skips the ``COUNT`` of the matching rows,
        which this store otherwise runs on every page: a reader that streams every page
        inside one snapshot (Team activity) never shows a total, so a fold over N rows
        no longer counts all of them N/1,000 times. The page then answers its own rows
        as a lower bound (``relation`` ``gte``).

        ``cursor`` is ``{"ts": <ts>, "id": <row id>, "hw": <time>}`` of the last row
        already shown. ``hw`` is the read's snapshot: the newest row time when its
        first page was read. Every page, its total and its per-run totals are bounded
        by it, so rows appended while a person pages (in either order) neither shift
        the pages nor change the total, as an Elasticsearch point-in-time behaves. A
        row committed later with an older time than ``hw`` can still appear (a
        clock-skewed or retried keyed append); that is the documented limit."""
        size = max(1, min(int(limit or 50), 1000))
        ascending = order == "asc"
        state = dict(cursor) if isinstance(cursor, dict) else {}
        async with self._sm() as session:
            if "hw" not in state:
                state["hw"] = (await session.execute(select(func.max(AuditRow.ts)))).scalar()
            where = self._within_snapshot(_audit_sql(predicate), state)
            keyset = where
            if "ts" in state and "id" in state:
                try:
                    last_ts, last_id = str(state["ts"]), int(state["id"])
                except (TypeError, ValueError):
                    last_ts, last_id = None, None
                if last_ts is not None:
                    if ascending:
                        after = or_(AuditRow.ts > last_ts, and_(AuditRow.ts == last_ts, AuditRow.id > last_id))
                    else:
                        after = or_(AuditRow.ts < last_ts, and_(AuditRow.ts == last_ts, AuditRow.id < last_id))
                    keyset = and_(where, after)
            ordering = (
                (AuditRow.ts.asc(), AuditRow.id.asc()) if ascending else (AuditRow.ts.desc(), AuditRow.id.desc())
            )
            stmt = select(AuditRow).where(keyset).order_by(*ordering).limit(size + 1)
            rows = list((await session.execute(stmt)).scalars().all())
            total = int((await session.execute(
                select(func.count()).select_from(AuditRow).where(where)
            )).scalar() or 0) if count else 0
        more = len(rows) > size
        hw = state["hw"]
        hits = [
            AuditHit("sql", int(row.id), None, dict(row.doc or {}), {"ts": row.ts, "id": int(row.id), "hw": hw})
            for row in rows[:size]
        ]
        if not count:
            return AuditSearchPage(hits=hits, total=len(hits), relation="gte", exhausted=not more, start=state)
        return AuditSearchPage(hits=hits, total=total, relation="eq", exhausted=not more, start=state)

    @staticmethod
    def _within_snapshot(where: Any, snapshot: Any) -> Any:
        """``where`` bounded by a read's high-water time (no bound for a read of an
        empty table, or without a snapshot)."""
        hw = snapshot.get("hw") if isinstance(snapshot, dict) else None
        return and_(where, AuditRow.ts <= str(hw)) if hw is not None else where

    async def count_matching(self, predicate: Any, *, cap: int) -> tuple[int, str]:
        """Exact up to ``cap``: counts at most ``cap + 1`` matching rows."""
        cap = max(1, int(cap))
        inner = select(AuditRow.id).where(_audit_sql(predicate)).limit(cap + 1).subquery()
        async with self._sm() as session:
            count = int((await session.execute(select(func.count()).select_from(inner))).scalar() or 0)
        if count > cap:
            return cap, "gte"
        return count, "eq"

    async def run_totals(
        self, predicate: Any, run_ids: list[str], *, snapshot: Any = None,
    ) -> dict[str, int]:
        """Per run id, its matching rows, inside the page's high-water ``snapshot``
        when one is given (the same bound as the page and its total)."""
        wanted = sorted({r for r in run_ids if isinstance(r, str) and r})
        if not wanted:
            return {}
        run_expr = _audit_field("run_id")
        stmt = (
            select(run_expr, func.count())
            .where(and_(self._within_snapshot(_audit_sql(predicate), snapshot), run_expr.in_(wanted)))
            .group_by(run_expr)
        )
        async with self._sm() as session:
            pairs = (await session.execute(stmt)).all()
        return {str(run): int(count) for run, count in pairs if run is not None and count}

    async def get_record(self, ref: AuditRecordRef) -> AuditHit | None:
        if ref.store != "sql" or not isinstance(ref.ref, int):
            return None
        async with self._sm() as session:
            row = await session.get(AuditRow, ref.ref)
        if row is None:
            return None
        return AuditHit("sql", int(row.id), None, dict(row.doc or {}), None)

    async def export_page(
        self, *, limit: int = 1000, cursor: Any = None,
    ) -> tuple[list[dict[str, Any]], Any | None, int | None, str]:
        """Oldest-first bounded page plus an exact ledger snapshot count."""
        cap = max(1, min(int(limit or 1000), 5000))
        try:
            offset = max(0, int(cursor or 0))
        except (TypeError, ValueError):
            offset = 0
        stmt = (
            select(AuditRow)
            .order_by(AuditRow.ts.asc(), AuditRow.id.asc())
            .limit(cap)
            .offset(offset)
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
            total = int(
                (await session.execute(select(func.count()).select_from(AuditRow))).scalar()
                or 0
            )
        next_cursor = offset + len(rows) if offset + len(rows) < total else None
        return [dict(row.doc or {}) for row in rows], next_cursor, total, "bounded_at_start"


class SqlUsageRepository(UsageRepository):
    """Cost/token ledger. Summary aggregates in Python (same as the ES store)."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine
        self._sm = _sessionmaker(engine)
        # SQLite's in-memory shape can multiplex async sessions over one physical
        # connection. Serialise this tiny claim+insert transaction locally; the unique
        # KV claim below remains the cross-process guarantee on SQLite/PostgreSQL.
        self._strict_write_lock = asyncio.Lock()

    async def write(self, doc: UsageDoc) -> None:
        try:
            await self.write_strict(doc)
        except Exception as exc:  # noqa: BLE001
            logger.error("USAGE WRITE FAILED (role=%s model=%s): %s", doc.role, doc.model, exc)

    async def write_strict(self, doc: UsageDoc) -> None:
        """Persist a Batch ledger row retry-safely or raise on failure.

        For an idempotent Batch row, reserve a hash in the existing KV table (whose
        namespace/key pair is already a unique primary key) and insert the UsageRow in
        the SAME transaction. ``ON CONFLICT DO NOTHING`` makes concurrent workers pick
        one winner on both supported SQL dialects without a schema migration; rollback
        removes the reservation if the UsageRow insert fails. Ordinary live calls (no
        key) remain append-only.
        """
        if doc.idempotency_key:
            async with self._strict_write_lock:
                await self._write_strict_once(doc)
            return
        await self._write_strict_once(doc)

    async def _write_strict_once(self, doc: UsageDoc) -> None:
        payload = stamp_new_record(doc).model_dump(mode="json")
        key = str(doc.idempotency_key or "").strip()
        async with self._sm() as session:
            async with session.begin():
                if key:
                    claim_key = hashlib.sha256(key.encode("utf-8")).hexdigest()
                    values = {
                        "namespace": "usage_idempotency",
                        "key": claim_key,
                        "value": {"idempotency_key": key},
                    }
                    dialect = self._engine.dialect.name
                    if dialect == "sqlite":
                        from sqlalchemy.dialects.sqlite import insert as dialect_insert
                    elif dialect == "postgresql":
                        from sqlalchemy.dialects.postgresql import insert as dialect_insert
                    else:
                        raise NotImplementedError(
                            f"strict usage idempotency is unsupported on {dialect}"
                        )
                    claim = (
                        dialect_insert(KVRow)
                        .values(**values)
                        .on_conflict_do_nothing(index_elements=["namespace", "key"])
                        .returning(KVRow.key)
                    )
                    inserted = (await session.execute(claim)).scalar_one_or_none()
                    if inserted is None:
                        return
                session.add(
                    UsageRow(
                        ts=payload.get("ts", "") or "",
                        case_id=payload.get("case_id"),
                        surface=payload.get("surface", "") or "",
                        role=payload.get("role", "") or "",
                        model=payload.get("model", "") or "",
                        cost=float(payload.get("cost", 0.0) or 0.0),
                        total_tokens=int(payload.get("total_tokens", 0) or 0),
                        doc=payload,
                    )
                )

    async def records(self, *, limit: int = 1000) -> list[dict[str, Any]]:
        """Newest-first bounded ledger rows for the privileged data export."""
        try:
            return await self.records_strict(limit=limit)
        except Exception as exc:  # noqa: BLE001 — export degrades per scope
            logger.warning("usage records read failed: %s", exc)
            return []

    async def records_strict(self, *, limit: int = 1000) -> list[dict[str, Any]]:
        """Newest-first bounded rows, raising when the ledger cannot be read."""
        cap = max(1, min(int(limit or 1000), 5000))
        stmt = select(UsageRow).order_by(UsageRow.ts.desc(), UsageRow.id.desc()).limit(cap)
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        return [dict(row.doc or {}) for row in rows]

    async def records_for_case(self, case_id: str, limit: int = 500) -> list[dict[str, Any]]:
        """One case's ledger rows, newest first, at most ``limit`` (1 to 500), on the
        indexed ``case_id`` column. Raises when the ledger cannot be read (Round 16
        SPEC §4.3 WP01)."""
        if not case_id:
            return []
        cap = max(1, min(int(limit or 500), 500))
        stmt = (
            select(UsageRow)
            .where(UsageRow.case_id == str(case_id))
            .order_by(UsageRow.ts.desc(), UsageRow.id.desc())
            .limit(cap)
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
        return [dict(row.doc or {}) for row in rows]

    async def export_page(
        self, *, limit: int = 1000, cursor: Any = None,
    ) -> tuple[list[dict[str, Any]], Any | None, int | None, str]:
        """Oldest-first bounded page plus an exact usage-ledger snapshot count."""
        cap = max(1, min(int(limit or 1000), 5000))
        try:
            offset = max(0, int(cursor or 0))
        except (TypeError, ValueError):
            offset = 0
        stmt = (
            select(UsageRow)
            .order_by(UsageRow.ts.asc(), UsageRow.id.asc())
            .limit(cap)
            .offset(offset)
        )
        async with self._sm() as session:
            rows = (await session.execute(stmt)).scalars().all()
            total = int(
                (await session.execute(select(func.count()).select_from(UsageRow))).scalar()
                or 0
            )
        next_cursor = offset + len(rows) if offset + len(rows) < total else None
        return [dict(row.doc or {}) for row in rows], next_cursor, total, "bounded_at_start"

    async def scan_page(
        self,
        *,
        limit: int = 1000,
        cursor: Any = None,
        ts_from: Any = None,
        ts_to: Any = None,
    ) -> tuple[list[dict[str, Any]], Any | None, int | None, str]:
        """Keyset ledger page over ``(ts, id)`` pre-filtered to ``[ts_from, ts_to)`` on the
        indexed ``ts`` column (an empty or non-canonical ``ts`` is always kept, the
        caller re-checks every row). O(page) at any depth — the inherited OFFSET export
        is O(n²) over a long ledger — and a 35-day report reads 35 days of rows."""
        from ...engine.case_aggregate import iso_bound

        cap = max(1, min(int(limit or 1000), 5000))
        state = dict(cursor) if isinstance(cursor, dict) else {}
        lo, hi = iso_bound(ts_from), iso_bound(ts_to)
        inside = [c for c in (
            UsageRow.ts >= lo if lo is not None else None,
            UsageRow.ts < hi if hi is not None else None,
        ) if c is not None]
        filters: list[Any] = []
        if inside:
            filters.append(or_(
                UsageRow.ts == "",
                ~UsageRow.ts.like(_ISO_CREATED_AT_SHAPE),
                ~UsageRow.ts.like(_ISO_CREATED_AT_UTC_TAIL),
                and_(*inside),
            ))
        stmt = select(UsageRow.ts, UsageRow.id, UsageRow.doc).where(*filters)
        after = state.get("after")
        if isinstance(after, list) and len(after) == 2:
            stmt = stmt.where(or_(
                UsageRow.ts > str(after[0]),
                and_(UsageRow.ts == str(after[0]), UsageRow.id > int(after[1])),
            ))
        stmt = stmt.order_by(UsageRow.ts.asc(), UsageRow.id.asc()).limit(cap)
        total = state.get("total")
        async with self._sm() as session:
            rows = (await session.execute(stmt)).all()
            if not isinstance(total, int):
                total = int((await session.execute(
                    select(func.count()).select_from(UsageRow).where(*filters)
                )).scalar() or 0)
        docs = [dict(row.doc or {}) for row in rows]
        if len(rows) < cap:
            return docs, None, total, "bounded_at_start"
        last = rows[-1]
        return docs, {"after": [str(last.ts), int(last.id)], "total": total}, total, "bounded_at_start"

    async def close_scan_cursor(self, cursor: Any) -> None:
        return None

    async def aggregate_usage(self, spec: Any) -> Any | None:
        """``GROUP BY`` + ``SUM`` push-down for :func:`engine.case_aggregate.aggregate_usage`.

        Groups by the ``role``/``model``/``surface`` columns and the JSON
        ``processing_tier`` (folded into standard/flex/batch/unconfirmed in Python);
        ``provider`` is grouped by model and folded with ``llm.pricing.provider_for``
        (exact: the provider is a pure function of the model). Sums the ``cost`` /
        ``total_tokens`` columns and the JSON prompt/completion token counts. Buckets are
        the UTC hour of the ``ts`` column folded into ``spec.window.tz`` periods.
        Returns ``None`` (fold) for a ``provider``/``service_tier`` filter, a
        non-canonical legacy ``ts``, or an hour that straddles two local periods."""
        return await _sql_usage_pushdown(self._sm, spec)

    async def total_pipeline_cost_for_case(self, case_id: str) -> float | None:
        """Return all-time router/investigator/formatter spend for one case."""
        statement = select(func.sum(UsageRow.cost)).where(
            UsageRow.case_id == case_id,
            UsageRow.role.in_(CASE_PIPELINE_USAGE_ROLES),
        )
        try:
            async with self._sm() as session:
                value = (await session.execute(statement)).scalar_one_or_none()
        except Exception as exc:  # noqa: BLE001 — accounting remains fail-soft
            logger.warning("case usage reconciliation query failed for %s: %s", case_id, exc)
            return None
        return round(float(value or 0.0), 6)

    async def summary(self, window_hours: int = 24, case_id: str | None = None) -> dict[str, Any]:
        from collections import defaultdict

        now = now_utc()
        from_millis = to_millis(now) - window_hours * 3600 * 1000
        today_start_millis = to_millis(now.replace(hour=0, minute=0, second=0, microsecond=0))

        # Push the window lower bound into SQL on the indexed ISO ``ts`` column (mirrors
        # AuditRow above), so the budget-gate hot path scans ~the window instead of the
        # ENTIRE usage ledger (audit #10). Use a small buffer BEFORE from_millis so an ISO
        # format edge case can never exclude a boundary row; the exact millis filter in the
        # Python loop below still trims to [from_millis, now], keeping totals byte-identical.
        from datetime import timezone as _tz
        from datetime import datetime as _dt

        iso_from = _dt.fromtimestamp(max(0, from_millis - 1000) / 1000.0, tz=_tz.utc).isoformat()
        stmt = select(UsageRow).where(UsageRow.ts >= iso_from).order_by(UsageRow.ts.asc())
        if case_id:
            stmt = stmt.where(UsageRow.case_id == case_id)
        try:
            async with self._sm() as session:
                rows = (await session.execute(stmt)).scalars().all()
        except Exception as exc:  # noqa: BLE001
            logger.warning("usage summary query failed: %s", exc)
            return _empty_summary(window_hours)

        total_cost = 0.0
        total_tokens = 0
        today_cost = 0.0
        call_count = 0
        by_surface: dict[str, dict[str, float]] = defaultdict(lambda: {"cost": 0.0, "tokens": 0, "calls": 0})
        today_by_surface: dict[str, dict[str, float]] = defaultdict(
            lambda: {"cost": 0.0, "tokens": 0, "calls": 0})
        by_model: dict[str, dict[str, float]] = defaultdict(lambda: {"cost": 0.0, "tokens": 0, "calls": 0})
        by_role: dict[str, dict[str, float]] = defaultdict(lambda: {"cost": 0.0, "tokens": 0, "calls": 0})
        by_processing_tier = _new_processing_tier_bucket()
        over_time: dict[int, float] = defaultdict(float)

        for row in rows:
            src = row.doc or {}
            ts = parse_es_timestamp(src.get("ts"))
            ts_millis = to_millis(ts) if ts else 0
            # Apply the window filter in Python over the ISO timestamp (ts column is
            # ISO text; we keep the exact ES semantics: ts >= from_millis).
            if ts_millis and ts_millis < from_millis:
                continue
            cost = float(src.get("cost", 0.0) or 0.0)
            tokens = int(src.get("total_tokens", 0) or 0)
            total_cost += cost
            total_tokens += tokens
            call_count += 1
            if ts_millis >= today_start_millis:
                today_cost += cost
                # Round 12 (D5): today's exact per-surface spend (budget gate, chat cap).
                today = today_by_surface[src.get("surface", "unknown")]
                today["cost"] += cost
                today["tokens"] += tokens
                today["calls"] += 1
            for bucket, key in (
                (by_surface, src.get("surface", "unknown")),
                (by_model, src.get("model", "unknown")),
                (by_role, src.get("role", "unknown")),
            ):
                bucket[key]["cost"] += cost
                bucket[key]["tokens"] += tokens
                bucket[key]["calls"] += 1
            tier = _processing_tier_key(src.get("processing_tier"))
            by_processing_tier[tier]["cost"] += cost
            by_processing_tier[tier]["tokens"] += tokens
            by_processing_tier[tier]["calls"] += 1
            hour = (ts_millis // 3_600_000) * 3_600_000
            over_time[hour] += cost

        return {
            "window_hours": window_hours,
            "total_cost": round(total_cost, 6),
            "total_tokens": total_tokens,
            "today_cost": round(today_cost, 6),
            "call_count": call_count,
            "currency": "USD",
            "by_surface": _top(by_surface),
            "by_model": _top(by_model),
            "by_role": _top(by_role),
            "today_by_surface": _top(today_by_surface, limit=1000),
            **_processing_tier_summary(by_processing_tier),
            "cost_over_time": [
                {"ts": k, "cost": round(v, 6)} for k, v in sorted(over_time.items())
            ],
            "top_cost_drivers": _top(by_model, limit=5),
        }


class SqlKVStore(KVStore):
    """Single-document key/value persistence (config + cursor)."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine
        self._sm = _sessionmaker(engine)

    async def get(self, namespace: str, key: str) -> dict[str, Any] | None:
        async with self._sm() as session:
            row = await session.get(KVRow, (namespace, key))
            return dict(row.value) if row and row.value is not None else None

    async def put(self, namespace: str, key: str, value: dict[str, Any]) -> None:
        async with self._sm() as session:
            row = await session.get(KVRow, (namespace, key))
            if row is None:
                session.add(KVRow(namespace=namespace, key=key, value=value))
            else:
                row.value = value
            await session.commit()

    async def put_if(
        self, namespace: str, key: str, value: dict[str, Any], expected_rev: int
    ) -> bool:
        """Atomic compare-and-set (audit #27) across SQL sessions/processes.

        The revision predicate is part of the UPDATE itself. This matters on SQLite,
        where ``SELECT … FOR UPDATE`` is ignored: two independent Batch schedulers
        could otherwise both read the same revision and both believe they acquired a
        provider-submission lease. An absent-row expected-revision-zero write uses the
        composite primary key as the atomic arbiter.
        """
        from sqlalchemy.exc import IntegrityError

        # ``readable_json``: a NUL escape anywhere in the stored document must not fail
        # the compare-and-set on PostgreSQL (every ``kv_mutate`` goes through here).
        revision = func.coalesce(
            cast(readable_json(KVRow.value)["_rev"].as_string(), Integer), 0
        )
        stmt = (
            update(KVRow)
            .where(
                KVRow.namespace == namespace,
                KVRow.key == key,
                revision == int(expected_rev),
            )
            .values(value=value)
        )
        async with self._sm() as session:
            async with session.begin():
                result = await session.execute(stmt)
            if int(result.rowcount or 0) == 1:
                return True

        if int(expected_rev) != 0:
            return False
        try:
            async with self._sm() as session:
                async with session.begin():
                    session.add(KVRow(namespace=namespace, key=key, value=value))
            return True
        except IntegrityError:
            # Lost the absent-row INSERT race; the caller reloads the winning revision.
            return False

    async def delete_strict(self, namespace: str, key: str) -> bool:
        """Remove one (namespace, key) row (Round 15 SPEC D5.2). ``False`` means it was
        already absent; a backend failure propagates."""
        async with self._sm() as session:
            async with session.begin():
                result = await session.execute(
                    delete(KVRow).where(KVRow.namespace == namespace, KVRow.key == key)
                )
            return int(result.rowcount or 0) == 1

    async def factory_purge_strict(self) -> int:
        """Atomically purge tenant KV rows and verify protected state in-transaction.

        Round 15 (SPEC D5.8): the census and the verification read keys only, and
        values only for the protected rows, so a KV table holding screenshot content
        (megabytes a row) is never loaded into memory. Column selects (never ORM
        entities) make every read come from the database, not the session's identity
        map."""
        jobs_pk = (JOBS_NS, JOBS_KEY)
        batch_pk = (BATCH_JOBS_NS, BATCH_JOBS_KEY)
        keep = or_(
            and_(KVRow.namespace == JOBS_NS, KVRow.key == JOBS_KEY),
            and_(
                KVRow.namespace == BATCH_JOBS_NS,
                KVRow.key == BATCH_JOBS_KEY,
            ),
            KVRow.namespace == UPDATE_OPERATIONS_NS,
        )

        async def protected_values(session: Any) -> dict[tuple[str, str], Any]:
            rows = (
                await session.execute(
                    select(KVRow.namespace, KVRow.key, KVRow.value).where(keep)
                )
            ).all()
            return {
                (str(namespace), str(key)): copy.deepcopy(value)
                for namespace, key, value in rows
            }

        async with self._sm() as session:
            async with session.begin():
                if self._engine.dialect.name == "postgresql":
                    # Existing-row FOR UPDATE locks do not fence inserts into a
                    # namespace that was absent from the snapshot.  Factory reset
                    # is rare and already globally quiescent, so take the explicit
                    # table lock that makes this one transaction the whole KV
                    # privacy boundary. SQLite's first DELETE obtains its database
                    # write lock and needs no unsupported LOCK TABLE statement.
                    await session.execute(
                        text("LOCK TABLE kv IN ACCESS EXCLUSIVE MODE")
                    )
                keys = (
                    await session.execute(
                        select(KVRow.namespace, KVRow.key).with_for_update()
                    )
                ).all()
                before = {(str(namespace), str(key)) for namespace, key in keys}
                if jobs_pk not in before or batch_pk not in before:
                    raise RuntimeError(
                        "factory purge requires durable Jobs and Batch fence rows"
                    )
                protected = await protected_values(session)
                result = await session.execute(delete(KVRow).where(~keep))
                await session.flush()
                remaining = {
                    (str(namespace), str(key))
                    for namespace, key in (
                        await session.execute(select(KVRow.namespace, KVRow.key))
                    ).all()
                }
                after = await protected_values(session)
                if remaining != set(protected) or after != protected:
                    retained = len(remaining - set(protected))
                    missing = len(set(protected) - remaining)
                    changed = sum(
                        after.get(key) != protected[key]
                        for key in set(after).intersection(protected)
                    )
                    raise RuntimeError(
                        "factory KV purge verification failed "
                        f"(retained={retained}, missing={missing}, changed={changed})"
                    )
                return int(result.rowcount or 0)


class SqlConfigStore(ConfigRepository):
    """Preference store over the KV table (mirrors ``ConfigStore``)."""

    def __init__(self, kv: SqlKVStore) -> None:
        self._kv = kv

    async def load(self) -> Preferences:
        try:
            doc = await self._kv.get(_CONFIG_NS, _CONFIG_KEY)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Loading preferences failed (%s); using defaults", exc)
            return Preferences()
        if not doc:
            return Preferences()
        try:
            return Preferences.model_validate(doc)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Stored preferences invalid (%s); using defaults", exc)
            return Preferences()

    async def save(self, prefs: Preferences) -> None:
        # Keep the stored keys this build does not model (and stored values it only
        # clamped for its own use), so an older build never erases a newer build's
        # settings (:func:`app.preferences_roundtrip.preferences_document`). A failed
        # read aborts the save (it raises, nothing is written): a plain dump would
        # erase exactly what the save keeps.
        from ...preferences_roundtrip import preferences_document

        getter = getattr(self._kv, "get_strict", None) or self._kv.get
        stored = await getter(_CONFIG_NS, _CONFIG_KEY)
        await self._kv.put(_CONFIG_NS, _CONFIG_KEY, preferences_document(prefs, stored))

    async def seed_rule_catalog(self, prefs: Preferences) -> Preferences:
        """First-run seeding of the built-in rule catalog (C3-1). Idempotent."""
        changed = prefs.maybe_seed_rule_catalog()
        if changed:
            logger.info("Seeded built-in rule catalog (%d rules)", len(prefs.rule_catalog))
            try:
                await self.save(prefs)
            except Exception as exc:  # noqa: BLE001 — seeding is best-effort
                logger.warning("Persisting seeded rule catalog failed (%s); continuing", exc)
        return prefs


class SqlCursorStore(CursorRepository):
    """Durable polling cursor over the KV table (mirrors ``CursorStore``)."""

    def __init__(self, kv: SqlKVStore) -> None:
        self._kv = kv

    @staticmethod
    def _key(key: str) -> str:
        """KV key for a per-feed cursor; the primary maps to the legacy key (no
        migration — an existing single-source cursor is read unchanged)."""
        return _CURSOR_KEY if key in ("", "primary") else f"feed:{key}"

    async def load(self) -> Cursor:
        return await self.load_keyed("primary")

    async def save(self, cursor: Cursor) -> None:
        await self.save_keyed("primary", cursor)

    async def load_keyed(self, key: str) -> Cursor:
        try:
            doc = await self._kv.get(_CURSOR_NS, self._key(key))
        except Exception as exc:  # noqa: BLE001
            logger.warning("Loading cursor failed (%s); starting cold", exc)
            return Cursor()
        if not doc:
            return Cursor()
        try:
            return Cursor.model_validate(doc)
        except Exception:  # noqa: BLE001
            return Cursor()

    async def save_keyed(self, key: str, cursor: Cursor) -> None:
        await self._kv.put(_CURSOR_NS, self._key(key), cursor.model_dump(mode="json"))
