"""Round 21 ruling I18: when a source holds usable severity values.

The golden table ``webui/src/soc/sources/sections/severity-values.contract.json`` is shared with
the Console's ``severityValueMap`` test, so the Console decides that a source holds severity
values (the ladder field disabled beside them, the held sentence, a stored source holding both)
by the rule the server reads them with. Here every case is what ``clean_severity_value_map``
keeps, in the order it keeps it, and the I12 reading (``reads_by_severity_values``) of a source
that receives events with that map follows it."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from app.config import SourceInstance
from app.connectors.receivers.formats import clean_severity_value_map
from app.engine.priority import reads_by_severity_values

TABLE = (Path(__file__).resolve().parents[2] / "webui" / "src" / "soc" / "sources" / "sections"
         / "severity-values.contract.json")
CASES = json.loads(TABLE.read_text(encoding="utf-8"))["cases"]


def _raw(case: dict[str, Any]) -> Any:
    return case["map"] if "map" in case else {case["key"]: case["value"]}


def test_the_table_covers_the_rule() -> None:
    names = [c["name"] for c in CASES]
    assert len(names) == len(set(names)) and len(CASES) >= 30
    assert any(c["usable"] for c in CASES) and any(not c["usable"] for c in CASES)
    # The cases the ruling names: the key pattern after lower-casing, the 0 to 1000 bound, booleans,
    # numerals in text and a map with nothing usable left.
    assert {"bad key!", "High", "x"} <= {c.get("key") for c in CASES}
    values = [c.get("value") for c in CASES if "value" in c]
    assert True in values and "50" in values and 1000.5 in values and -1 in values
    assert any("map" in c and c["map"] == {} for c in CASES)
    # Ruling I33: a JSON integer too large for a float, unusable rather than an OverflowError.
    assert any(isinstance(v, int) and not isinstance(v, bool) and len(str(v)) == 400 for v in values)
    # Ruling I32: a numeral key after a word key, whose place the table pins for the server only.
    assert any(isinstance(c.get("map"), dict) and list(c["map"]) == ["high", "1"] for c in CASES)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_golden_table(case: dict[str, Any]) -> None:
    cleaned = clean_severity_value_map(_raw(case))
    expected = case["cleaned"]
    assert (cleaned is not None) is case["usable"]
    if expected is None:
        assert cleaned is None
    else:
        assert cleaned is not None
        assert list(cleaned.items()) == [(k, float(v)) for k, v in expected.items()]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_a_receiver_reads_by_its_values_only_when_they_are_usable(case: dict[str, Any]) -> None:
    """The I12 reading: a source that receives events reads by its severity values (its ladder
    maximum ignored) exactly when the table says it holds usable ones."""
    source = SourceInstance(id="wh", source_type="webhook", ingest_mode="push_http",
                            config={"auth_mode": "none", "severity_value_map": _raw(case)},
                            severity_scale_max=10)
    assert reads_by_severity_values(source) is case["usable"]
