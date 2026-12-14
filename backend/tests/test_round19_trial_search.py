"""Round 19 TRIAL: the trial view's needed counts and the exact McNemar test stay cheap at
a trial's supported maximum (2,000 records) and give exactly the answers they gave before.

* ``stats.mcnemar_exact`` builds its binomial terms one from the last with exact integers.
  It returns the very float the old sum of ``math.comb`` terms returned, bit for bit, over
  a broad grid that includes ``n`` above 1,023 (where ``float(2 ** n)`` would overflow).
  ``engine/replay/scoring.py`` shares it, so its p values cannot have moved either.
* ``runbook_trial_stats._smallest`` binary searches the window the old value-by-value scan
  walked. Over every ``b`` and ``c`` from 0 to 60, both thresholds, before and after the
  target, and narrowed windows (the None past the window included), the two agree, the
  scan computing every p the old way, so these stand on their own. At spot values up to
  2,000 the scan uses today's exact test instead (the old sum would take minutes a scan
  there), and a separate test checks with the old sum that each answer is where p first
  falls below the threshold.
* The work is bounded by the number of exact tests, never by wall-clock time, and the
  view's and the telemetry's pure folds run off the event loop.
"""

from __future__ import annotations

import asyncio
import functools
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import pytest

from app.engine import runbook_trial_stats as S
from app.engine import stats
from app.engine.replay import scoring
from app.models import RunbookTrialMeta, RunbookTrialSettings

from tests.round19_trial_helpers import CLASSIFIED_FP, record

ALPHAS = (S.ALPHA_INTERIM, S.ALPHA_FINAL)
GRID = range(0, 61)
#: Spot values up to the supported maximum of 2,000 classified disagreements a side.
SPOTS = (61, 100, 255, 512, 1000, 2000)
#: The most values one search tests: the window plus the value past it, halved each time.
SEARCH_BOUND = math.ceil(math.log2(S.NEEDED_SEARCH_MAX + 2))


@functools.cache
def _old_mcnemar_exact(b: int, c: int) -> float:
    """The exact test as it was computed before (the reference). Remembered, since the
    reference scans ask for the same small pairs many times over."""
    n = int(b) + int(c)
    if n == 0:
        return 1.0
    k = min(int(b), int(c))
    tail = sum(math.comb(n, i) for i in range(k + 1)) / (2 ** n)
    return min(1.0, 2.0 * tail)


def _old_smallest(predicate: Any, start: int) -> int | None:
    """The value-by-value scan as it was before (the reference; the window is read at
    call time, so a narrowed window applies to both)."""
    for value in range(int(start), int(start) + S.NEEDED_SEARCH_MAX + 1):
        if predicate(value):
            return value
    return None


Exact = Callable[[int, int], float]


def _exact_for(value: int) -> Exact:
    """The exact test a reference scan computes p with: the old sum for the small grid,
    so a search test there stands on its own, and today's for a spot value, which the
    bit-for-bit tests hold to the old float (the old sum would take minutes there)."""
    return _old_mcnemar_exact if value in GRID else stats.mcnemar_exact


def _old_ahead(b: int, *, before_target: bool) -> int | None:
    exact = _exact_for(b)
    alpha = S.ALPHA_INTERIM if before_target else S.ALPHA_FINAL
    found = _old_smallest(lambda c: exact(b, c) < alpha, b + 1)
    if found is None:
        return None
    return max(found, S.MIN_CLASSIFIED_DISAGREEMENTS - int(b)) if before_target else found


def _old_behind(c: int, *, alpha: float) -> int | None:
    exact = _exact_for(c)
    return _old_smallest(lambda b: exact(b, c) < alpha, c + 1)


def _bits(value: float) -> str:
    return float(value).hex()


# --------------------------------------------------------------------------- #
# The exact test: the same float, bit for bit
# --------------------------------------------------------------------------- #
def test_the_exact_test_is_shared_with_replay_scoring() -> None:
    assert scoring.mcnemar_exact is stats.mcnemar_exact


def test_the_exact_test_returns_the_old_float_bit_for_bit_over_a_dense_grid() -> None:
    for b in range(0, 121):
        for c in range(0, 121):
            assert _bits(stats.mcnemar_exact(b, c)) == _bits(_old_mcnemar_exact(b, c)), (b, c)


@pytest.mark.parametrize(("b", "c"), [
    # n at and above 1,023, where ``float(2 ** n)`` would overflow.
    (0, 1023), (0, 1024), (1, 1023), (511, 512), (512, 512), (300, 1500), (600, 1400),
    # The trial view's heavy shapes and the thresholds its searches cross (at 0.05 and at
    # 0.01, for 1,000 and 2,000), and the far end of a search from 2,000.
    (1000, 1000), (1000, 1090), (1000, 1091), (1000, 1119), (1000, 1120), (1091, 1000),
    (1999, 1), (1, 1999), (0, 2000), (2000, 0), (2000, 2126), (2000, 2127),
    (2000, 2167), (2000, 2168), (2000, 4001),
    # A tail below the smallest float (it rounds to 0.0) and one just above it.
    (0, 1075), (0, 1074), (3, 3000),
    # Inputs a count never has: the old arithmetic is kept for these too.
    (-1, 5), (5, -1), (-3, 1), (-2, -2), (-1, 1), (2.0, 3.0),
])
def test_the_exact_test_returns_the_old_float_bit_for_bit_at_spot_values(b: Any, c: Any) -> None:
    assert _bits(stats.mcnemar_exact(b, c)) == _bits(_old_mcnemar_exact(b, c))


def test_the_exact_test_never_computes_a_binomial_coefficient_afresh(monkeypatch) -> None:
    """Each term is built from the one before (``k`` small multiplications), never a
    ``math.comb`` per term (``k`` coefficients, each as costly as the whole tail)."""
    calls: list[tuple[int, int]] = []
    real = math.comb

    def counted(n: int, k: int) -> int:
        calls.append((n, k))
        return real(n, k)

    monkeypatch.setattr(math, "comb", counted)
    stats.mcnemar_exact(2000, 4001)
    stats.mcnemar_exact(1000, 1000)
    assert calls == []


# --------------------------------------------------------------------------- #
# The search: the scan's answers
# --------------------------------------------------------------------------- #
def test_the_exact_p_never_rises_as_the_larger_cell_grows() -> None:
    """The precondition of the binary search, checked directly: with the smaller cell
    fixed, p never rises across the whole window (and in the heavy shape's crossing)."""
    for small in (0, 1, 2, 10, 60):
        values = [stats.mcnemar_exact(small, large)
                  for large in range(small + 1, small + 2 + S.NEEDED_SEARCH_MAX)]
        assert all(later <= earlier for earlier, later in zip(values, values[1:])), small
        assert values == [stats.mcnemar_exact(large, small)
                          for large in range(small + 1, small + 2 + S.NEEDED_SEARCH_MAX)]
    values = [stats.mcnemar_exact(1000, c) for c in range(1001, 1301)]
    assert all(later <= earlier for earlier, later in zip(values, values[1:]))


@pytest.mark.parametrize("before_target", [True, False])
def test_needed_for_ahead_matches_the_scan(before_target: bool) -> None:
    for b in (*GRID, *SPOTS):
        assert S.needed_for_ahead(b, before_target=before_target) == _old_ahead(b, before_target=before_target), b


@pytest.mark.parametrize("alpha", ALPHAS)
def test_needed_for_behind_matches_the_scan(alpha: float) -> None:
    for c in (*GRID, *SPOTS):
        assert S.needed_for_behind(c, alpha=alpha) == _old_behind(c, alpha=alpha), c


@pytest.mark.parametrize("value", SPOTS)
def test_each_spot_answer_is_where_the_old_sum_first_falls_below_the_threshold(value: int) -> None:
    """The spot values' scans above use today's exact test; this checks their answers with
    the old sum: below the threshold at the answer and not one step before it, so the old
    scan, which stops at the first value below, stops there too. Ahead and behind share
    the crossing (p depends only on ``b + c`` and the smaller cell), and the old sum is
    remembered from the bit-for-bit tests at the heavy crossings."""
    for alpha in ALPHAS:
        found = S._smallest(lambda x: stats.mcnemar_exact(value, x) < alpha, value + 1)  # noqa: SLF001
        assert found is not None and found > value + 1, (value, alpha, found)
        assert _old_mcnemar_exact(value, found) < alpha, (value, alpha, found)
        assert not _old_mcnemar_exact(value, found - 1) < alpha, (value, alpha, found)
        assert S.needed_for_behind(value, alpha=alpha) == found
        expected_ahead = max(found, S.MIN_CLASSIFIED_DISAGREEMENTS - value) if alpha == S.ALPHA_INTERIM else found
        assert S.needed_for_ahead(value, before_target=alpha == S.ALPHA_INTERIM) == expected_ahead


@pytest.mark.parametrize("alpha", ALPHAS)
def test_the_smallest_one_sided_count_matches_the_scan(alpha: float) -> None:
    def predicate(k: int) -> bool:
        return stats.mcnemar_exact(0, k) < alpha

    def old_predicate(k: int) -> bool:
        return _old_mcnemar_exact(0, k) < alpha

    assert S._smallest(predicate, 1) == _old_smallest(old_predicate, 1)  # noqa: SLF001 - the search itself
    assert S._smallest(predicate, 1) == (8 if alpha == S.ALPHA_INTERIM else 6)  # noqa: SLF001


def test_narrowed_windows_match_the_scan_the_none_past_the_window_included(monkeypatch) -> None:
    """Every window from 0 to 49 values past the start: the answers at the window's very
    edge and the None just past it are the scan's."""
    nones = edges = 0
    for window in range(0, 50):
        monkeypatch.setattr(S, "NEEDED_SEARCH_MAX", window)
        for value in GRID:
            for before_target in (True, False):
                got = S.needed_for_ahead(value, before_target=before_target)
                assert got == _old_ahead(value, before_target=before_target), (window, value, before_target)
            for alpha in ALPHAS:
                got = S.needed_for_behind(value, alpha=alpha)
                assert got == _old_behind(value, alpha=alpha), (window, value, alpha)
                nones += got is None
                edges += got == value + 1 + window
    assert nones > 0 and edges > 0


def test_any_monotone_predicate_gives_the_scans_answer(monkeypatch) -> None:
    for window in range(0, 12):
        monkeypatch.setattr(S, "NEEDED_SEARCH_MAX", window)
        for start in (0, 1, 7):
            for threshold in range(start - 2, start + window + 3):
                def predicate(value: int, threshold: int = threshold) -> bool:
                    return value >= threshold

                assert S._smallest(predicate, start) == _old_smallest(predicate, start)  # noqa: SLF001


# --------------------------------------------------------------------------- #
# The work, bounded by the number of exact tests
# --------------------------------------------------------------------------- #
def _count_exact_tests(monkeypatch) -> list[tuple[int, int]]:
    calls: list[tuple[int, int]] = []
    real = stats.mcnemar_exact

    def counted(b: int, c: int) -> float:
        calls.append((b, c))
        return real(b, c)

    monkeypatch.setattr(stats, "mcnemar_exact", counted)
    return calls


def test_each_search_tests_at_most_eleven_values(monkeypatch) -> None:
    assert SEARCH_BOUND == 11
    calls = _count_exact_tests(monkeypatch)
    for value in (0, 1, 2, 10, 60, 999, 1000, 1999, 2000):
        for before_target in (True, False):
            calls.clear()
            S.needed_for_ahead(value, before_target=before_target)
            assert 1 <= len(calls) <= SEARCH_BOUND, (value, before_target, len(calls))
        for alpha in ALPHAS:
            calls.clear()
            S.needed_for_behind(value, alpha=alpha)
            assert 1 <= len(calls) <= SEARCH_BOUND, (value, alpha, len(calls))


NOW = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)


def _trial() -> RunbookTrialMeta:
    return RunbookTrialMeta(
        trial_id="trial-0123456789ab", runbook_id="op-brute", version=5, content_hash="a" * 64,
        started_at="2026-12-01T09:00:00Z", started_by="pat",
        settings=RunbookTrialSettings(target_pairs=100, min_days=14, max_days=90),
    )


@pytest.mark.parametrize(("b", "c"), [(1000, 1000), (0, 2000), (1999, 1), (2000, 0)])
def test_the_progress_at_the_supported_maximum_takes_at_most_three_searches(monkeypatch, b: int, c: int) -> None:
    disc = S.Discordance(discordant=[], b=b, c=c, waiting=0, unlabelled=0, trial_only_missed=[])
    test = S.mcnemar_test(b, c, interim=False)
    calls = _count_exact_tests(monkeypatch)
    progress = S.progress_of(_trial(), [], {}, disc, test, now=NOW, today="2026-12-13",
                             start_day="2026-12-01", records_full=False)
    assert len(calls) <= 3 * SEARCH_BOUND
    monkeypatch.undo()
    # No records are passed, so the target is still ahead (the interim minimum applies).
    assert progress.needed_c_for_ahead == _old_ahead(b, before_target=True)
    assert progress.needed_b_for_behind == _old_behind(c, alpha=test.alpha)
    assert progress.smallest_one_sided == _old_smallest(lambda k: _old_mcnemar_exact(0, k) < test.alpha, 1)


def test_the_trial_view_over_two_thousand_classified_disagreements_is_bounded(monkeypatch) -> None:
    """The view of a trial at its record bound, 1,000 classified disagreements for each
    side: one exact test for the reading and at most three searches for the progress."""
    from fastapi.testclient import TestClient

    from tests.round19_trial_helpers import backdate, install_bulk, patch_labels, start_trial
    from tests.test_runbook_trial_api import _app

    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        meta = start_trial(client, "acme-bound")
        backdate(client, "acme-bound", meta.trial_id, days=20)
        day = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
        records = [record(meta.trial_id, i, normal="close", trial="person", day=day) for i in range(1_000)]
        records += [record(meta.trial_id, i, normal="person", trial="close", day=day) for i in range(1_000, 2_000)]
        install_bulk(client, meta.trial_id, records)
        patch_labels(monkeypatch, {f"case-{i:03d}": CLASSIFIED_FP for i in range(2_000)})
        calls = _count_exact_tests(monkeypatch)
        response = client.get("/api/runbooks/acme-bound/trial")
        assert response.status_code == 200, response.text
        body = response.json()
        assert (body["test"]["b"], body["test"]["c"]) == (1_000, 1_000)
        assert body["progress"]["needed_c_for_ahead"] == 1_091
        assert body["progress"]["needed_b_for_behind"] == 1_091
        assert len(calls) <= 1 + 3 * SEARCH_BOUND


def _watch_the_loop(monkeypatch, names: tuple[str, ...]) -> list[tuple[str, bool]]:
    """Record, for each call of the named folds, whether it ran on the event loop."""
    from app.api import routes_runbook_trials as routes

    seen: list[tuple[str, bool]] = []
    for name in names:
        real = getattr(routes.stats, name)

        def watched(*args: Any, _real: Any = real, _name: str = name, **kwargs: Any) -> Any:
            try:
                asyncio.get_running_loop()
                seen.append((_name, True))
            except RuntimeError:
                seen.append((_name, False))
            return _real(*args, **kwargs)

        monkeypatch.setattr(routes.stats, name, watched)
    return seen


@pytest.mark.parametrize(("path", "folds"), [
    ("/trial", ("figures", "progress_of")),
    ("/trial/telemetry", ("telemetry",)),
])
def test_the_views_folds_run_off_the_event_loop(monkeypatch, path: str, folds: tuple[str, ...]) -> None:
    """The view's figures and progress, and the telemetry, are computed in a worker
    thread (no running loop there); the reads and the stored reading stay on the loop."""
    from fastapi.testclient import TestClient

    from tests.round19_trial_helpers import install_bulk, patch_labels, start_trial
    from tests.test_runbook_trial_api import _app

    seen = _watch_the_loop(monkeypatch, folds)
    holder: dict[str, Any] = {}
    with TestClient(_app(holder)) as client:
        meta = start_trial(client, "acme-thread")
        install_bulk(client, meta.trial_id, [record(meta.trial_id, i) for i in range(10)])
        patch_labels(monkeypatch, {f"case-{i:03d}": CLASSIFIED_FP for i in range(10)})
        seen.clear()
        response = client.get(f"/api/runbooks/acme-thread{path}")
        assert response.status_code == 200, response.text
        body = response.json()
        paired = body["paired"] if "telemetry" in path else body["progress"]["paired"]
        assert paired == 10
    assert sorted(seen) == sorted((name, False) for name in folds)
