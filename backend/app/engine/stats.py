"""Shared pure statistics (Round 16 SPEC §4.5 WP10, research explainability R10).

One Wilson score interval for every caller: the threshold tuner (its unrounded lower
bound decides whether a rule clears the false-positive target), the auto-close review
summary and the agent improvement comparison (both round the interval to 4 decimals at
their own call sites). One implementation means the explanation a person reads and the
number the code compared cannot drift apart.

Pure and synchronous: no I/O, no clock, no model call (#6). Nothing here decides a
case: this module imports nothing from ``engine/case_manager.py`` (the §3.6 guard), and
no caller passes its output to ``decide()`` (#3).
"""

from __future__ import annotations

import math
from typing import Sequence

#: The z value of a two-sided 95% interval.
WILSON_Z_95 = 1.96


def wilson_interval(successes: float, n: int, *, z: float = WILSON_Z_95) -> tuple[float, float] | None:
    """The Wilson score interval ``(low, high)`` of ``successes`` out of ``n``, unrounded,
    each bound clamped to ``0..1``; ``None`` when ``n`` is 0 or less.

    With ``p = successes / n``:

    * ``centre = p + z^2 / (2n)``;
    * ``margin = z * sqrt((p * (1 - p) + z^2 / (4n)) / n)``;
    * ``low = (centre - margin) / (1 + z^2 / n)`` and ``high = (centre + margin) / (1 + z^2 / n)``.

    The operations run in the threshold tuner's order, so its lower bound is the same
    float it always was; a caller that shows the interval rounds it itself."""
    if n <= 0:
        return None
    phat = successes / n
    z2 = z * z
    denom = 1.0 + z2 / n
    centre = phat + z2 / (2 * n)
    margin = z * math.sqrt((phat * (1 - phat) + z2 / (4 * n)) / n)
    low = (centre - margin) / denom
    high = (centre + margin) / denom
    return max(0.0, min(1.0, low)), max(0.0, min(1.0, high))


def newcombe_paired_diff_interval(a: int, b: int, c: int, d: int, *,
                                  z: float = 1.959964) -> tuple[float, float] | None:
    """Round 20 (LOGS SPEC 5.11, E3): the 95% interval of ``p1 - p2`` for paired proportions,
    Newcombe's method 10 (Statistics in Medicine 17, 1998: the square-and-add "hybrid score"
    interval from the two Wilson intervals, corrected for the pairing), from the paired 2x2
    table: ``a`` both yes, ``b`` the first yes and the second no, ``c`` the first no and the
    second yes, ``d`` both no. ``p1 = (a + b) / n`` and ``p2 = (a + c) / n``.

    With ``(l1, u1)`` and ``(l2, u2)`` the Wilson intervals of ``p1`` and ``p2`` and
    ``phi = (ad - bc) / sqrt((a + b)(c + d)(a + c)(b + d))`` (0 when that product is 0):

    * ``low = (p1 - p2) - sqrt((p1 - l1)^2 - 2 phi (p1 - l1)(u2 - p2) + (u2 - p2)^2)``;
    * ``high = (p1 - p2) + sqrt((u1 - p1)^2 - 2 phi (u1 - p1)(p2 - l2) + (p2 - l2)^2)``.

    Unrounded, each bound clamped to ``-1..1``; ``None`` when ``n`` is 0 or a count is
    negative."""
    counts = (int(a), int(b), int(c), int(d))
    if any(x < 0 for x in counts):
        return None
    a, b, c, d = counts
    n = a + b + c + d
    if n == 0:
        return None
    p1, p2 = (a + b) / n, (a + c) / n
    w1 = wilson_interval(a + b, n, z=z)
    w2 = wilson_interval(a + c, n, z=z)
    assert w1 is not None and w2 is not None
    (l1, u1), (l2, u2) = w1, w2
    product = (a + b) * (c + d) * (a + c) * (b + d)
    phi = 0.0 if product == 0 else (a * d - b * c) / math.sqrt(product)
    diff = p1 - p2
    dl1, du1, dl2, du2 = p1 - l1, u1 - p1, p2 - l2, u2 - p2
    low = diff - math.sqrt(max(0.0, dl1 * dl1 - 2.0 * phi * dl1 * du2 + du2 * du2))
    high = diff + math.sqrt(max(0.0, du1 * du1 - 2.0 * phi * du1 * dl2 + dl2 * dl2))
    return max(-1.0, min(1.0, low)), max(-1.0, min(1.0, high))


def paired_mean_diff_interval(diffs: Sequence[float], *, z: float = 1.959964) -> tuple[float, float] | None:
    """Round 20 (LOGS SPEC 5.11, E3): the 95% interval of the mean of paired differences, by the
    normal approximation: ``mean +/- z * s / sqrt(n)`` with ``s`` the sample standard deviation
    (``n - 1``). Unrounded; ``None`` below 2 values."""
    values = [float(v) for v in diffs]
    n = len(values)
    if n < 2:
        return None
    mean = sum(values) / n
    variance = sum((v - mean) ** 2 for v in values) / (n - 1)
    margin = z * math.sqrt(variance / n)
    return mean - margin, mean + margin


def mcnemar_exact(b: int, c: int) -> float:
    """Two-sided EXACT binomial McNemar p over the discordant cells.

    Exact rather than the uncorrected chi-square because ``b + c`` is small here by
    construction, which is precisely where the asymptotic test is wrong.

    With ``n = b + c`` and ``k = min(b, c)`` the p value is ``min(1, 2 * T / 2^n)``, where
    ``T`` is the integer ``C(n, 0) + C(n, 1) + ... + C(n, k)``. Each term is built from the
    one before with exact integers, ``C(n, i + 1) = C(n, i) * (n - i) // (i + 1)`` (the
    division leaves no remainder, since ``C(n, i) * (n - i) = C(n, i + 1) * (i + 1)``), so
    ``T`` is the very integer a sum of ``math.comb(n, i)`` gives and the float is the same
    correctly rounded integer division, bit for bit. The cost is ``k`` multiplications by
    a small number instead of ``k`` binomial coefficients computed afresh: a runbook trial
    can hold 2,000 classified disagreements, and its progress searches call this a few
    dozen times a request (``runbook_trial_stats.needed_for_ahead``).
    """
    n = int(b) + int(c)
    if n == 0:
        return 1.0
    k = min(int(b), int(c))
    tail = 0
    term = 1  # C(n, i) at the top of each turn, starting from C(n, 0)
    for i in range(k + 1):
        tail += term
        term = term * (n - i) // (i + 1)
    # Integer true division: exact for any n (``float(2 ** n)`` overflows past n = 1023,
    # and a trial's discordant pairs can reach 2,000), and the same value below it.
    return min(1.0, 2.0 * (tail / (2 ** n)))


def mcnemar_chi2_corrected(b: int, c: int) -> float | None:
    """The continuity-corrected chi-square, reported only BESIDE the exact p."""
    n = int(b) + int(c)
    if n == 0:
        return None
    return round(((abs(int(b) - int(c)) - 1) ** 2) / float(n), 6)


__all__ = [
    "WILSON_Z_95", "mcnemar_chi2_corrected", "mcnemar_exact", "newcombe_paired_diff_interval",
    "paired_mean_diff_interval", "wilson_interval",
]
