"""Named counts of the background steps that are allowed to fail (Round 21, FIX-D13).

Some steps of the running application may fail without stopping the work around them: the
drain's read of event cases that wait for budget room, the background count of events
dated in the future, and the index list a rule filter reads to match a feed's own rule
field. Each keeps its explicit ``except`` and its 0.2.1 behaviour when it fails (the
drain waits, the count is absent, a rule filter matches as before) and calls :func:`note`
with its name, so the failure is counted instead of disappearing into a log line.

The counts live in one :class:`~app.engine.runtime_health.MinuteCounters` (process memory,
60 one-minute buckets, empty after a restart) and reach the Health page as one note,
``steps_skipped``, which names each count of the last hour and never changes the verdict.

The catalogue is closed: a name that is not in :data:`LABELS` is not counted. Adding a name
means adding it here, to ``CHECK_ARGS["steps_skipped"]`` in ``engine/health_assess.py``, to
the Console's ``STEP_LABELS`` in ``webui/src/soc/health/copy.ts`` and to the contract test,
in one change.

Imports run one way at load: this module imports :mod:`runtime_health` (which imports only
the standard library at load); the connectors import this module at their call sites, and
``runtime_health.collect()`` and ``reset()`` import it inside the function, so no module
imports the other while it loads.
"""

from __future__ import annotations

import logging

from . import runtime_health

logger = logging.getLogger("tlsoc.engine.fail_open")

#: The closed catalogue, in the order Health lists the counts.
LABELS: dict[str, str] = {
    "event_drain_read": "Reading event cases that wait for budget room",
    "future_count_read": "Counting events dated in the future",
    "rule_scope_read": "Listing a source's indices for a rule filter",
}
NAMES: tuple[str, ...] = tuple(LABELS)
COUNTERS = runtime_health.MinuteCounters(NAMES)


def note(name: str) -> None:
    """Count one failure of the step ``name``. Constant time and never raises; a name
    outside the catalogue is not counted (a DEBUG log line says so)."""
    try:
        if name not in LABELS:
            logger.debug("fail-open note for an unknown step %r was not counted", name)
            return
        COUNTERS.note(name)
    except Exception:  # noqa: BLE001 (an observer never reaches the step it observes)
        logger.debug("fail-open note failed", exc_info=True)


def totals(minutes: int = 60) -> dict[str, int]:
    """Every catalogue name with its count over the last ``minutes`` (or since this
    process started, when it is younger). Never raises: an error reads as zeros."""
    try:
        return COUNTERS.totals(runtime_health.window_minutes(minutes))
    except Exception:  # noqa: BLE001 (a health read never raises)
        logger.debug("fail-open totals failed", exc_info=True)
        return dict.fromkeys(NAMES, 0)


def reset() -> None:
    """Clear every count (tests; ``runtime_health.reset()`` calls it)."""
    COUNTERS.reset()
