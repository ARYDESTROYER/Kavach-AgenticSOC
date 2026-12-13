"""Round 19 (the verifiers' last code points, P1): chat's Open now stays a store push-down.

Chat's ``case_stats`` and ``compare`` ask for ``open_now`` with
``open_now_excludes_event_activity`` (Open now as the Overview and the Case Manager Active
scope count it: open Event activity left out). The bundled Elasticsearch and SQL
push-downs apply the same Event activity predicate the case list uses
(``stores/cases.EVENT_ACTIVITY_CLAUSE``, ``stores/sql/repositories._sql_event_activity``)
to the open stock and to a bucket's open part, so such a spec is answered by the store,
exactly, and equals the fold row for row. A repository that does not declare the reading
is still folded. Offline: the in-memory Elasticsearch client and SQLite."""

from __future__ import annotations

from datetime import timedelta
from itertools import product
from typing import Any

import pytest

from app.agents.chat_tools.stats import CaseStatsTool
from app.constants import OPEN_CASE_STATUSES, CaseStatus, DecisionBy, SourceSurface, Verdict
from app.engine import case_aggregate as CA
from app.engine.case_aggregate import CaseAggregateSpec, aggregate_cases, fold_cases
from app.engine.events_routing import NO_SIGNAL_REASON, is_event_activity
from app.engine.time_windows import resolve_window
from app.models import Case
from tests.test_chat_tools_support import make_ctx
from tests.test_round12_case_aggregate import (  # noqa: F401 (the engine-disposal fixture)
    NOW,
    MemoryRepo,
    _case,
    _dispose_engines,
    es_store,
    sql_store,
)

_ACTIVE = set(OPEN_CASE_STATUSES)


def corpus() -> list[Case]:
    """Every combination that decides open Event activity: status, origin role, hold
    reason, verdict and decider, assignee, plus the creation time (recent, old, none)."""
    statuses = [CaseStatus.OPEN, CaseStatus.NEW, CaseStatus.INVESTIGATING, CaseStatus.CLOSED]
    roles = ["event", "alert", None]
    reasons = [NO_SIGNAL_REASON, "deferred: daily budget", ""]
    decided = [(None, None), (Verdict.NEEDS_HUMAN, DecisionBy.AGENT)]
    assignees = ["", "bob"]
    created = [
        (NOW - timedelta(hours=5)).isoformat(),
        (NOW - timedelta(days=40)).isoformat(),
        "",
    ]
    rules = [["r-a"], ["r-a", "r-b"], []]
    surfaces = list(SourceSurface)
    out: list[Case] = []
    for i, (status, role, reason, (verdict, decider), assignee, when) in enumerate(
        product(statuses, roles, reasons, decided, assignees, created)
    ):
        out.append(_case(
            f"c{i:04d}", status=status, origin_role=role, awaiting_reason=reason,
            verdict=verdict, decision_by=decider, assignee=assignee, created_at=when,
            rule_ids=rules[i % len(rules)], source_surface=surfaces[i % len(surfaces)],
            source_id=["src-a", "src-b", None][i % 3],
        ))
    return out


def open_stock_truth(cases: list[Case], keep=lambda c: True) -> int:
    """Open now, written fresh from the documented reading: active, not open Event activity."""
    return sum(1 for c in cases if keep(c) and c.status.value in _ACTIVE and not is_event_activity(c))


class _FoldOnly:
    """The same stored rows with no push-down: ``aggregate_cases`` folds over them, the
    open stock included, so the comparison is against a whole fold."""

    def __init__(self, store: Any) -> None:
        self._store = store

    def __getattr__(self, name: str) -> Any:
        if name == "aggregate":
            raise AttributeError(name)
        return getattr(self._store, name)


def _specs(groupings: list[tuple[str, ...]], tz_bucketed: str) -> list[CaseAggregateSpec]:
    windows = [
        (resolve_window("all", now=NOW), None),
        (resolve_window("now-7d", now=NOW), None),
        (resolve_window("now-90d", tz=tz_bucketed, now=NOW), "week"),
        (resolve_window("all", now=NOW), "month"),
    ]
    filters: list[dict[str, Any]] = [
        {}, {"status_group": "active"}, {"event_activity": "exclude"}, {"event_activity": "only"},
    ]
    out = []
    for (window, bucket), group_by, flt in product(windows, groupings, filters):
        out.append(CaseAggregateSpec(
            window=window, group_by=group_by, bucket=bucket, filters=flt,
            metrics=("count", "open_now"), open_now_excludes_event_activity=True,
        ))
    return out


def _keep_for(flt: dict[str, Any]) -> Any:
    """The cases a test filter selects, written from the filter's documented meaning."""
    if "event_activity" in flt:
        only = flt["event_activity"] == "only"
        return lambda c: is_event_activity(c) == only
    if flt:  # status_group active
        return lambda c: c.status.value in _ACTIVE
    return lambda c: True


async def _assert_pushdown_equals_fold(store: Any, cases: list[Case], groupings) -> None:
    by_id = {c.case_id: c for c in cases}
    for spec in _specs(groupings, "America/New_York"):
        pushed = await aggregate_cases(store, spec)
        assert pushed.method == "pushdown", spec
        assert pushed.exact, spec
        folded = await aggregate_cases(_FoldOnly(store), spec)
        assert folded.method == "fold", spec
        assert pushed.groups == folded.groups, spec
        assert pushed.totals == folded.totals, spec
        assert (pushed.total, pushed.missing_created, pushed.buckets, pushed.other) == (
            folded.total, folded.missing_created, folded.buckets, folded.other), spec
        # And both equal a count written from the documented reading.
        keep = _keep_for(spec.filters)
        assert pushed.totals["open_now"] == open_stock_truth(list(by_id.values()), keep), spec
    # The corpus really holds open Event activity in and out of every window.
    assert sum(1 for c in cases if is_event_activity(c)) >= 6


_ES_GROUPINGS = [(), ("verdict",), ("status_group",), ("rule",), ("surface", "decided_by")]
_SQL_GROUPINGS = [(), ("verdict",), ("status_group",), ("assignee",), ("source", "decided_by")]


async def test_es_pushdown_open_now_without_event_activity_equals_the_fold() -> None:
    cases = corpus()
    await _assert_pushdown_equals_fold(await es_store(cases), cases, _ES_GROUPINGS)


async def test_sql_pushdown_open_now_without_event_activity_equals_the_fold() -> None:
    cases = corpus()
    await _assert_pushdown_equals_fold(await sql_store(cases), cases, _SQL_GROUPINGS)


async def test_without_the_reading_the_open_stock_still_counts_event_activity() -> None:
    """The flag is what leaves it out: the same spec without it keeps every active case."""
    cases = corpus()
    for store in (await es_store(cases), await sql_store(cases)):
        spec = CaseAggregateSpec(window=resolve_window("all", now=NOW), metrics=("count", "open_now"))
        result = await aggregate_cases(store, spec)
        assert result.method == "pushdown"
        assert result.totals["open_now"] == sum(1 for c in cases if c.status.value in _ACTIVE)
        assert result.totals["open_now"] > open_stock_truth(cases)


async def test_a_repository_that_does_not_declare_the_reading_is_folded() -> None:
    """A third-party push-down written before Round 19 never sees such a spec."""
    cases = corpus()

    class _OldPushdown(MemoryRepo):
        calls = 0

        async def aggregate(self, spec: Any) -> Any:
            type(self).calls += 1
            return None

    store = _OldPushdown(cases)
    spec = CaseAggregateSpec(window=resolve_window("all", now=NOW), metrics=("count", "open_now"),
                             open_now_excludes_event_activity=True)
    result = await aggregate_cases(store, spec)
    assert result.method == "fold"
    assert result.totals["open_now"] == open_stock_truth(cases)
    # The window spec skipped it; only the open stock's own count-only spec reached it.
    assert _OldPushdown.calls == 1


@pytest.mark.parametrize("backend", ["es", "sql"])
async def test_case_stats_open_now_takes_the_pushdown(backend, monkeypatch) -> None:
    """``case_stats(metrics=['open_now'])`` over the default window (all time) is a count
    on the store, not a scan of every case: the fold is never reached."""
    cases = corpus()
    store = await (es_store if backend == "es" else sql_store)(cases)

    async def no_fold(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("the aggregate folded instead of pushing down")

    monkeypatch.setattr(CA, "fold_cases", no_fold)
    ctx = make_ctx(cases=store)
    out = await CaseStatsTool().run(ctx, metrics=["open_now"])
    assert out.ok, out.error
    assert out.observation["totals"]["open_now"] == open_stock_truth(cases)
    assert out.observation["exact"] is True
    # The open filter (the Active scope) and a grouped read push down the same way.
    active = await CaseStatsTool().run(ctx, status_group="open", metrics=["open_now"])
    assert active.ok, active.error
    assert active.observation["total"] == open_stock_truth(cases)
    grouped = await CaseStatsTool().run(ctx, group_by=["verdict"], metrics=["open_now"])
    assert grouped.ok, grouped.error
    assert sum(g["metrics"]["open_now"] for g in grouped.observation["groups"]) == open_stock_truth(cases)


async def test_fold_reference_still_matches_on_the_same_store() -> None:
    """``fold_cases`` on the store itself (its open stock now a push-down) agrees too."""
    cases = corpus()
    store = await sql_store(cases)
    spec = CaseAggregateSpec(window=resolve_window("now-7d", now=NOW), group_by=("assignee",),
                             metrics=("count", "open_now"), open_now_excludes_event_activity=True)
    folded = await fold_cases(store, spec)
    pushed = await aggregate_cases(store, spec)
    assert (folded.method, pushed.method) == ("fold", "pushdown")
    assert folded.groups == pushed.groups and folded.totals == pushed.totals


# --------------------------------------------------------------------------- #
# Chat's open list: search_cases with the open filter is the Active scope too.
# --------------------------------------------------------------------------- #
async def _store_for(backend: str, cases: list[Case]) -> Any:
    if backend == "es":
        return await es_store(cases)
    if backend == "sql":
        return await sql_store(cases)
    return MemoryRepo(cases)  # a third-party store: its listing takes no ``activity``


@pytest.mark.parametrize("backend", ["es", "sql", "third_party"])
async def test_search_cases_open_filter_lists_and_counts_the_active_scope(backend) -> None:
    """Round 19 (chat's open list): ``search_cases`` with the open filter lists and counts the
    Case Manager Active scope, as ``case_stats`` with the open filter and Open now count it,
    so one answer's open count and its open list agree: no open Event activity in the rows
    or in any figure. The bundled stores push ``activity=exclude`` into the listing; a
    third-party store, whose listing takes no ``activity``, is listed from a case scan with
    the same predicate. A status filter still lists open Event activity with its status,
    and without a filter the open part of the list is by status and says so."""
    from app.agents.chat_tools.cases import (
        SEARCH_ACTIVE_NOTE,
        SEARCH_OPEN_SPLIT_NOTE,
        SearchCasesTool,
        _lists_activity,
    )

    cases = corpus()
    by_id = {c.case_id: c for c in cases}
    store = await _store_for(backend, cases)
    assert _lists_activity(store) is (backend != "third_party")
    ctx = make_ctx(cases=store)
    truth = open_stock_truth(cases)
    assert sum(1 for c in cases if is_event_activity(c)) >= 6   # the reading is not vacuous

    def in_active_scope(item: dict[str, Any]) -> bool:
        case = by_id[item["case_id"]]
        return case.status.value in _ACTIVE and not is_event_activity(case)

    listed = await SearchCasesTool().run(ctx, status_group="open", limit=50)
    assert listed.ok, listed.error
    obs = listed.observation
    assert (obs["count"], obs["exact"], obs["open"]) == (truth, True, truth)
    assert obs["status_group_note"] == SEARCH_ACTIVE_NOTE and "open_note" not in obs
    items = listed.artifacts[0].data["items"]
    assert len(items) == 25 and obs["returned"] == 50
    assert all(in_active_scope(row) for row in [*items, *obs["cases"]])
    # The same answer's open count: case_stats with the open filter counts the same cases.
    counted = await CaseStatsTool().run(ctx, status_group="open")
    assert counted.ok, counted.error
    assert counted.observation["total"] == obs["count"]

    # A filter applied in memory (a rule) leaves open Event activity out the same way.
    ruled = await SearchCasesTool().run(ctx, status_group="open", rule="r-b", limit=50)
    assert ruled.ok, ruled.error
    assert ruled.observation["count"] == open_stock_truth(cases, lambda c: "r-b" in c.rule_ids)
    assert all(in_active_scope(row) for row in ruled.artifacts[0].data["items"])

    # A status filter keeps open Event activity: it is listed with the other open cases.
    status_open = await SearchCasesTool().run(ctx, status="open", limit=50)
    assert status_open.ok, status_open.error
    every_open = sum(1 for c in cases if c.status.value == "open")
    assert status_open.observation["count"] == status_open.observation["open"] == every_open
    assert every_open > open_stock_truth(cases, lambda c: c.status.value == "open")
    assert "status_group_note" not in status_open.observation

    # No filter: the open part of an open-and-closed list is by status, and says so.
    plain = await SearchCasesTool().run(ctx, limit=50)
    assert plain.ok, plain.error
    assert plain.observation["count"] == len(cases)
    assert plain.observation["open"] == sum(1 for c in cases if c.status.value in _ACTIVE) > truth
    assert plain.observation["open_note"] == SEARCH_OPEN_SPLIT_NOTE


@pytest.mark.parametrize("backend", ["es", "sql", "third_party"])
async def test_search_cases_open_filter_leaves_the_newest_event_activity_out_of_the_rows(backend) -> None:
    """The listing itself leaves open Event activity out, not only the counts: here the
    newest open cases are all open Event activity, so a listing that did not push
    ``activity=exclude`` down (or filter it in memory) would return them first."""
    from app.agents.chat_tools.cases import SearchCasesTool

    cases = []
    for i in range(6):  # the newest six: open Event activity
        cases.append(_case(
            f"ea{i}", status=CaseStatus.OPEN, origin_role="event", awaiting_reason=NO_SIGNAL_REASON,
            created_at=(NOW - timedelta(minutes=i + 1)).isoformat(),
        ))
    for i in range(4):  # older open work in the Active scope
        cases.append(_case(
            f"ac{i}", status=CaseStatus.OPEN, origin_role="alert",
            created_at=(NOW - timedelta(hours=i + 2)).isoformat(),
        ))
    assert sum(1 for c in cases if is_event_activity(c)) == 6
    store = await _store_for(backend, cases)
    ctx = make_ctx(cases=store)

    listed = await SearchCasesTool().run(ctx, status_group="open", limit=5)
    assert listed.ok, listed.error
    rows = listed.artifacts[0].data["items"]
    assert sorted(row["case_id"] for row in rows) == ["ac0", "ac1", "ac2", "ac3"]
    assert listed.observation["count"] == 4
