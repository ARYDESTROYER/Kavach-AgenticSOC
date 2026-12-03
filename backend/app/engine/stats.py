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


def mcnemar_exact(b: int, c: int) -> float:
    """Two-sided EXACT binomial McNemar p over the discordant cells.

    Exact rather than the uncorrected chi-square because ``b + c`` is small here by
    construction, which is precisely where the asymptotic test is wrong.
    """
    n = int(b) + int(c)
    if n == 0:
        return 1.0
    k = min(int(b), int(c))
    # Integer true division: exact for any n (``float(2 ** n)`` overflows past n = 1023,
    # and a trial's discordant pairs can reach 2,000), and the same value below it.
    tail = sum(math.comb(n, i) for i in range(k + 1)) / (2 ** n)
    return min(1.0, 2.0 * tail)


def mcnemar_chi2_corrected(b: int, c: int) -> float | None:
    """The continuity-corrected chi-square, reported only BESIDE the exact p."""
    n = int(b) + int(c)
    if n == 0:
        return None
    return round(((abs(int(b) - int(c)) - 1) ** 2) / float(n), 6)


__all__ = ["WILSON_Z_95", "mcnemar_chi2_corrected", "mcnemar_exact", "wilson_interval"]
