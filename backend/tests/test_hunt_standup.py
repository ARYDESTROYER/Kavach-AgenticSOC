"""Round 20 HUNT part 2 (SPEC 4.5, 5.3, 9.1 item 61): the Standup's daily event review line,
from the newest scheduled report finished in the last 36 hours, through a shared 60-second
cache of the index (no SIEM read, no model call); the permission is checked per request."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

from app.engine import hunt_standup as hs

NOW = datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc)


class _Store:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows, self.reads = rows, 0

    async def read(self, key: str) -> dict[str, Any]:
        assert key == "index"
        self.reads += 1
        return {"rows": self.rows}


def _row(kind: str, finished: datetime | None, state: str = "succeeded", run: str = "hunt-0123456789ab") -> dict:
    return {"run_id": run, "kind": kind, "reviewed_date": "2026-12-15", "zone": "UTC", "state": state, "leads": 4,
            "new_leads": 2, "data_problems": 0, "finished_at": finished.isoformat() if finished else None}


async def test_the_newest_scheduled_report_of_the_last_36_hours() -> None:
    hs.drop_cache()
    store = _Store([_row("manual", NOW - timedelta(hours=1), run="hunt-aaaaaaaaaaaa"),
                    _row("scheduled", NOW - timedelta(hours=3))])
    state = SimpleNamespace(hunt_store=store, demo_active=False)
    line = await hs.daily_review(state, now=NOW)
    assert line == {"reviewed_date": "2026-12-15", "zone": "UTC", "state": "succeeded", "leads": 4,
                    "new_leads": 2, "data_problems": 0, "run_id": "hunt-0123456789ab"}
    # Shared by every caller for 60 seconds.
    await hs.daily_review(state, now=NOW)
    assert store.reads == 1


async def test_an_old_or_running_report_reads_none() -> None:
    hs.drop_cache()
    state = SimpleNamespace(hunt_store=_Store([_row("scheduled", NOW - timedelta(hours=40)),
                                               _row("scheduled", None, state="running")]), demo_active=False)
    assert await hs.daily_review(state, now=NOW) is None
