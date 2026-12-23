"""Round 21 (FIX-D13, B3): named counts of the background steps that are allowed to fail.

``engine/fail_open.py`` counts each failure by a closed catalogue name in process memory; the
drain's queue read is the first caller. The imports run one way at load, so the connectors and
``runtime_health`` never import it while they load."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.engine import fail_open, runtime_health
from app.engine.poller_manager import PollerManager

BACKEND = Path(__file__).resolve().parents[1]


def test_note_counts_by_name_over_the_last_hour() -> None:
    fail_open.note("event_drain_read")
    fail_open.note("event_drain_read")
    fail_open.note("rule_scope_read")
    totals = fail_open.totals(60)
    assert totals == {"event_drain_read": 2, "future_count_read": 0, "rule_scope_read": 1}
    # The default window is the last hour.
    assert fail_open.totals() == totals
    fail_open.reset()
    assert sum(fail_open.totals().values()) == 0


def test_an_unknown_name_is_not_counted() -> None:
    fail_open.note("not_a_step")
    fail_open.note("")
    assert set(fail_open.totals()) == set(fail_open.NAMES)
    assert sum(fail_open.totals().values()) == 0


def test_names_are_tokens_and_every_name_has_a_label() -> None:
    assert fail_open.NAMES == ("event_drain_read", "future_count_read", "rule_scope_read")
    for name in fail_open.NAMES:
        assert re.fullmatch(r"[a-z][a-z0-9_]{0,31}", name)
        label = fail_open.LABELS[name]
        assert label and label[0].isupper() and not label.endswith(".")
        assert "-" not in label and "\u2013" not in label and "\u2014" not in label


def test_runtime_health_reset_clears_the_counts() -> None:
    fail_open.note("future_count_read")
    runtime_health.reset()
    assert fail_open.totals()["future_count_read"] == 0


@pytest.mark.asyncio
async def test_a_failed_event_drain_read_is_counted() -> None:
    async def _lister(**_kw):
        raise RuntimeError("value out of int32 range")

    manager = PollerManager.__new__(PollerManager)
    manager._state = SimpleNamespace(  # noqa: SLF001 (the drain reads only these)
        real_cases=SimpleNamespace(list_event_deferred_candidates=_lister),
        real_pipeline=SimpleNamespace(routing_signals=None),
    )
    manager.last_drain_skipped_events_share = 0
    # The behaviour is unchanged: nothing drains and the tick carries on.
    assert await manager._drain_event_deferred(None, older_than="2099-01-01", left=5) == 0  # noqa: SLF001
    assert fail_open.totals()["event_drain_read"] == 1


def _fresh_import(code: str) -> str:
    out = subprocess.run(
        [sys.executable, "-c", code], cwd=BACKEND, capture_output=True, text=True, timeout=120,
    )
    assert out.returncode == 0, out.stderr
    return out.stdout.strip()


def test_fail_open_and_runtime_health_load_in_either_order() -> None:
    assert _fresh_import(
        "import app.engine.fail_open as f, app.engine.runtime_health as r; print(len(f.NAMES))"
    ) == "3"
    assert _fresh_import(
        "import app.engine.runtime_health as r, app.engine.fail_open as f; r.reset(); print(len(f.NAMES))"
    ) == "3"


def test_the_connectors_do_not_load_fail_open_at_import() -> None:
    assert _fresh_import(
        "import sys, app.connectors.elastic; print('app.engine.fail_open' in sys.modules)"
    ) == "False"
