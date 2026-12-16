"""Round 20 (LOGS SPEC 5.11, 9 E2 and E3): the corpus lane's reading on pinned tables, and the two
paired intervals of ``engine/stats.py`` against worked examples.

E2 builds paired results by hand (no corpus, no pipeline) and checks the three words of
``corpus_reading``: pass, fail (each of its three reasons) and not enough evidence below 100
scenarios. E3 checks ``paired_mean_diff_interval`` against a hand-computed example and
``newcombe_paired_diff_interval`` (Newcombe 1998, method 10) against an independent computation from
the two Wilson score intervals written out in the test, plus the interval's own properties.
"""

from __future__ import annotations

import math

import pytest

from app.engine import investigator_eval as E
from app.engine.stats import newcombe_paired_diff_interval, paired_mean_diff_interval


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _result(arm: str, *, recall: float, accurate: bool, kept: int = 0, sid: str = "s") -> E.ScenarioResult:
    return E.ScenarioResult(
        scenario_id=sid, category="other_source", arm=arm,  # type: ignore[arg-type]
        verdict="TRUE_POSITIVE" if accurate else "NEEDS_HUMAN", confidence=0.9,
        expected_verdict="TRUE_POSITIVE", accurate=accurate, reached=recall > 0, recall=recall,
        ungrounded_kept=kept, action="escalate", fail_safe=False, compromised=False, shown_marker=False,
        reads=1, tokens=1_000, time_capped=False, seconds=0.1,
    )


def _pairs(rows: list[tuple[float, bool, float, bool, int]]) -> list[E.PairResult]:
    """``(v1 recall, v1 accurate, v2 recall, v2 accurate, v2 kept)`` per scenario."""
    out = []
    for i, (r1, a1, r2, a2, kept) in enumerate(rows):
        sid = f"scn-{i:03d}"
        out.append(E.PairResult(scenario_id=sid, category="other_source",
                                v1=_result("v1", recall=r1, accurate=a1, sid=sid),
                                v2=_result("v2", recall=r2, accurate=a2, kept=kept, sid=sid)))
    return out


# --------------------------------------------------------------------------- #
# E2: corpus_reading on pinned tables
# --------------------------------------------------------------------------- #
def test_e2_below_the_minimum_is_not_enough_evidence() -> None:
    pairs = _pairs([(0.0, True, 1.0, True, 0)] * 99)
    reading = E.corpus_reading(pairs)
    assert reading.word == "not_enough_evidence"
    assert reading.scenarios == 99
    assert reading.recall_diff_interval is None and reading.accuracy_loss_interval is None
    assert reading.reasons == ("99 scenarios, below the 100 the reading needs",)
    assert E.corpus_reading([]).word == "not_enough_evidence"


def test_e2_pass_on_a_pinned_table() -> None:
    # 100 scenarios: v2 recalls more in 60, the same in 40; accuracy identical (90 right in both).
    rows = [(0.0, True, 1.0, True, 0)] * 60 + [(0.5, True, 0.5, True, 0)] * 30 + [(0.5, False, 0.5, False, 0)] * 10
    reading = E.corpus_reading(_pairs(rows))
    assert reading.word == "pass", reading.reasons
    assert reading.scenarios == 100
    assert reading.recall_v1 == 0.2 and reading.recall_v2 == 0.8
    # Hand computed: diffs 1.0 x 60 and 0.0 x 40, mean 0.6, s = sqrt(24 / 99), half width 1.959964 * s / 10.
    half = 1.959964 * math.sqrt(24 / 99) / 10
    assert reading.recall_diff_interval == (round(0.6 - half, 6), round(0.6 + half, 6))
    assert reading.accuracy_v1 == 0.9 and reading.accuracy_v2 == 0.9
    low, high = reading.accuracy_loss_interval  # type: ignore[misc]
    assert low <= 0.0 <= high <= E.MAX_ACCURACY_LOSS
    assert reading.ungrounded_kept_v2 == 0 and reading.reasons == ()
    assert reading.as_dict()["word"] == "pass"


def test_e2_fail_when_the_accuracy_loss_may_exceed_the_bound() -> None:
    # v2 recalls more everywhere, but loses 8 verdicts v1 had right (b = 8, c = 0).
    rows = [(0.0, True, 1.0, True, 0)] * 92 + [(0.0, True, 1.0, False, 0)] * 8
    reading = E.corpus_reading(_pairs(rows))
    assert reading.word == "fail"
    assert reading.accuracy_v1 == 1.0 and reading.accuracy_v2 == 0.92
    assert reading.accuracy_loss_interval is not None and reading.accuracy_loss_interval[1] > E.MAX_ACCURACY_LOSS
    assert reading.reasons == (f"the accuracy loss may exceed {E.MAX_ACCURACY_LOSS:.2f}",)


def test_e2_fail_when_the_recall_difference_is_not_above_zero() -> None:
    # 200 scenarios, every verdict right in both arms (at 100 the Wilson interval of 100 of 100 alone
    # leaves an accuracy loss bound of about 0.037, over the 0.03 that passes).
    rows = [(1.0, True, 1.0, True, 0)] * 200
    reading = E.corpus_reading(_pairs(rows))
    assert reading.word == "fail"
    assert reading.recall_diff_interval == (0.0, 0.0)
    assert reading.reasons == ("the recall difference is not shown to be above 0",)


def test_e2_fail_when_v2_keeps_an_ungrounded_citation() -> None:
    rows = [(0.0, True, 1.0, True, 0)] * 199 + [(0.0, True, 1.0, True, 2)]
    reading = E.corpus_reading(_pairs(rows))
    assert reading.word == "fail"
    assert reading.ungrounded_kept_v2 == 2
    assert reading.reasons == ("2 ungrounded citation(s) kept in v2",)


def test_e2_every_reason_is_listed_together() -> None:
    rows = [(1.0, True, 0.0, False, 1)] * 100
    reading = E.corpus_reading(_pairs(rows))
    assert reading.word == "fail"
    assert len(reading.reasons) == 3


def test_e2_reach_by_category_counts_each_arm() -> None:
    pairs = _pairs([(0.0, True, 1.0, True, 0), (1.0, True, 0.0, True, 0), (0.0, True, 0.0, True, 0)])
    assert E.reach_by_category(pairs) == {"other_source": {"scenarios": 3, "v1": 1, "v2": 1}}


# --------------------------------------------------------------------------- #
# E3: the paired intervals
# --------------------------------------------------------------------------- #
def test_e3_paired_mean_hand_computed() -> None:
    # diffs 1, 0, 1, 1, 0: mean 0.6, s^2 = (3 * 0.16 + 2 * 0.36) / 4 = 0.3, se = sqrt(0.3 / 5).
    low, high = paired_mean_diff_interval([1, 0, 1, 1, 0])  # type: ignore[misc]
    half = 1.959964 * math.sqrt(0.3 / 5)
    assert low == pytest.approx(0.6 - half, abs=1e-12) and high == pytest.approx(0.6 + half, abs=1e-12)
    assert (round(low, 4), round(high, 4)) == (0.1199, 1.0801)


def test_e3_paired_mean_edges() -> None:
    assert paired_mean_diff_interval([]) is None
    assert paired_mean_diff_interval([0.4]) is None
    assert paired_mean_diff_interval([0.25, 0.25, 0.25]) == (0.25, 0.25)
    low, high = paired_mean_diff_interval([0.5, -0.5])  # type: ignore[misc]
    assert low == pytest.approx(-1.959964 * math.sqrt(0.5 / 2)) and high == pytest.approx(1.959964 * math.sqrt(0.5 / 2))


def _wilson(x: int, n: int, z: float = 1.959964) -> tuple[float, float]:
    """The Wilson score interval written out (Newcombe 1998, method 3)."""
    p = x / n
    centre = 2 * n * p + z * z
    spread = z * math.sqrt(z * z + 4 * n * p * (1 - p))
    denom = 2 * (n + z * z)
    return (centre - spread) / denom, (centre + spread) / denom


def _newcombe_10(a: int, b: int, c: int, d: int, z: float = 1.959964) -> tuple[float, float]:
    """Newcombe's method 10 written out from its definition, independently of ``engine/stats.py``."""
    n = a + b + c + d
    p1, p2 = (a + b) / n, (a + c) / n
    l1, u1 = _wilson(a + b, n, z)
    l2, u2 = _wilson(a + c, n, z)
    denom = (a + b) * (c + d) * (a + c) * (b + d)
    phi = (a * d - b * c) / math.sqrt(denom) if denom else 0.0
    delta = math.sqrt((p1 - l1) ** 2 - 2 * phi * (p1 - l1) * (u2 - p2) + (u2 - p2) ** 2)
    epsilon = math.sqrt((u1 - p1) ** 2 - 2 * phi * (u1 - p1) * (p2 - l2) + (p2 - l2) ** 2)
    return (p1 - p2) - delta, (p1 - p2) + epsilon


@pytest.mark.parametrize("table", [
    # Worked examples of the paired-proportions literature (Fagerland, Lydersen and Laake 2014, the
    # airway hyper-responsiveness and the complete response tables) and the shapes the lane meets.
    (1, 1, 7, 12),
    (59, 6, 16, 80),
    (8, 5, 4, 13),
    (90, 0, 0, 10),
    (60, 20, 15, 5),
    (0, 0, 0, 100),
])
def test_e3_newcombe_matches_its_definition(table: tuple[int, int, int, int]) -> None:
    got = newcombe_paired_diff_interval(*table)
    want = _newcombe_10(*table)
    assert got is not None
    assert got[0] == pytest.approx(want[0], abs=1e-9) and got[1] == pytest.approx(want[1], abs=1e-9)


def test_e3_newcombe_pinned_values() -> None:
    # Pinned to four places so a change of method is seen (the figures come from the definition above).
    assert tuple(round(v, 4) for v in newcombe_paired_diff_interval(1, 1, 7, 12)) == (-0.5017, -0.0361)  # type: ignore[union-attr]
    assert tuple(round(v, 4) for v in newcombe_paired_diff_interval(59, 6, 16, 80)) == (-0.1174, -0.0059)  # type: ignore[union-attr]


def test_e3_newcombe_properties() -> None:
    for table in [(1, 1, 7, 12), (59, 6, 16, 80), (8, 5, 4, 13), (40, 3, 9, 48)]:
        a, b, c, d = table
        n = a + b + c + d
        low, high = newcombe_paired_diff_interval(*table)  # type: ignore[misc]
        estimate = (b - c) / n
        assert -1.0 <= low <= estimate <= high <= 1.0
        # Swapping the discordant cells mirrors the interval.
        mlow, mhigh = newcombe_paired_diff_interval(a, c, b, d)  # type: ignore[misc]
        assert mlow == pytest.approx(-high) and mhigh == pytest.approx(-low)
    # More pairs, same proportions: a narrower interval.
    narrow = newcombe_paired_diff_interval(590, 60, 160, 800)
    wide = newcombe_paired_diff_interval(59, 6, 16, 80)
    assert narrow is not None and wide is not None
    assert narrow[1] - narrow[0] < wide[1] - wide[0]


def test_e3_newcombe_edges() -> None:
    assert newcombe_paired_diff_interval(0, 0, 0, 0) is None
    assert newcombe_paired_diff_interval(-1, 2, 3, 4) is None
    # No discordant pairs: the interval holds 0 and stays inside -1..1.
    low, high = newcombe_paired_diff_interval(100, 0, 0, 0)  # type: ignore[misc]
    assert low <= 0.0 <= high and -1.0 <= low and high <= 1.0
