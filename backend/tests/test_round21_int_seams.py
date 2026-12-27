"""Round 21 integration (INT): the pages the docs track owns say what the severity track's API does.

The severity track (ruling I1) gave the parse preview a per-event ``level`` and made a source with
severity values refuse a ladder maximum, and left two pages it does not own for the merge step
(its NP-2 hand-off); its verifier found the 422 row read as refusing a clear (NEW-2). These tests
hold each page to the behaviour, read from the code where the code can answer.
"""

from __future__ import annotations

import inspect
import re
from pathlib import Path
from types import SimpleNamespace

from app.api import routes_source_test
from app.api.routes_source_test import refuse_severity_map_with_ladder
from app.engine import receiver_test

ROOT = Path(__file__).resolve().parents[2]
API = ROOT / "docs" / "reference" / "api.md"
USAGE = ROOT / "docs" / "USAGE.md"

_MAP = {"1": 50, "2": 30, "3": 10, "*": 10}


def _row(text: str, starts: str) -> str:
    rows = [line for line in text.splitlines() if line.startswith(starts)]
    assert len(rows) == 1, (starts, len(rows))
    return rows[0]


def _ladder_bullet() -> str:
    text = USAGE.read_text(encoding="utf-8")
    start = text.index("- **The severity ladder**")
    end = text.index("\n- **", start + 1)
    return " ".join(text[start:end].split())


def test_the_parse_preview_row_names_each_events_level() -> None:
    # The code gives every preview event a level (ruling I1) ...
    assert re.search(r'"level":\s*level_of_raw\(', inspect.getsource(receiver_test.parse_preview))
    # ... so the API reference row says so.
    row = _row(API.read_text(encoding="utf-8"), "| `POST /api/sources/parse-preview` |")
    assert "`level`" in row
    assert "the band Logs and Case Manager show" in row


def test_the_usage_ladder_advice_leaves_out_sources_with_severity_values() -> None:
    bullet = _ladder_bullet()
    assert "(any source," not in bullet
    assert "any source without severity values" in bullet
    assert "Declare it whenever such a source" in bullet
    assert "`422 source_severity_map_invalid`" in bullet
    # The refusal the page names is the one the server gives.
    assert "source_severity_map_invalid" in inspect.getsource(routes_source_test.refuse_severity_map_with_ladder)


def test_the_422_row_says_clearing_either_one_is_accepted() -> None:
    stored = SimpleNamespace(source_type="webhook", config={"severity_value_map": dict(_MAP)},
                             severity_scale_max=10.0)
    # Clearing the ladder maximum, or removing the values, of a source holding both is accepted.
    refuse_severity_map_with_ladder("webhook", {"severity_value_map": dict(_MAP)}, None, stored=stored)
    refuse_severity_map_with_ladder("webhook", {}, 10.0, stored=stored)
    row = _row(API.read_text(encoding="utf-8"), "| `422 source_severity_map_invalid` |")
    assert "and it would still hold both" in row
    assert "clearing either one is accepted" in row
