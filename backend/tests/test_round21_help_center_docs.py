"""Round 21 integration review: Help Center pages held to the code they describe.

Each case pairs a Help Center page with the constant or behaviour it states, so a page that
falls behind the code fails here rather than in front of an operator:

* CON-2: ``intelligence/runbooks.md`` documents ``pattern:`` rule entries with the bounds
  ``engine/runbook_model.py`` validates and ``engine/runbook_match.py`` matches, its examples
  are valid patterns that match what the page says, and ``reference/api.md`` names the
  validation warnings ``engine/runbook_catalog.py`` returns.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.engine.runbook_catalog import (
    SHARED_RULE_WARNINGS_MAX,
    WARNING_DUPLICATES_BUILTIN,
    WARNING_SHARED_RULE,
)
from app.engine.runbook_match import RULE_PATTERN_VALUE_MAX_CHARS, glob_match
from app.engine.runbook_model import (
    RULE_PATTERN_MAX_CHARS,
    RULE_PATTERN_MAX_STARS,
    RULE_PATTERN_MIN_ALNUM,
    RULE_PATTERN_PREFIX,
    RULE_PATTERNS_MAX,
    rule_pattern_valid,
)

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"


def _page(relative: str) -> str:
    return (DOCS / relative).read_text(encoding="utf-8")


def _section(text: str, heading: str) -> str:
    """The body of the Markdown section ``heading`` (its own line), up to the next heading of
    the same or a higher level."""
    level = len(heading) - len(heading.lstrip("#"))
    lines = text.splitlines()
    start = lines.index(heading)
    body: list[str] = []
    for line in lines[start + 1:]:
        match = re.match(r"^(#+) ", line)
        if match and len(match.group(1)) <= level:
            break
        body.append(line)
    return "\n".join(body)


def _flat(text: str) -> str:
    """Markdown prose with its line breaks folded, so a phrase can be found across them."""
    return re.sub(r"\s+", " ", text)


# --------------------------------------------------------------------------- #
# CON-2: rule name patterns and the validation warnings
# --------------------------------------------------------------------------- #
RUNBOOKS = "intelligence/runbooks.md"


def test_applies_when_no_longer_says_rules_are_exact_values_only() -> None:
    page = _flat(_page(RUNBOOKS))
    assert "rules (exact rule values) and" not in page
    assert f"`{RULE_PATTERN_PREFIX}` entries that match rule names" in page
    assert "(#rule-name-patterns)" in page


def test_the_pattern_section_states_the_bounds_the_code_enforces() -> None:
    section = _flat(_section(_page(RUNBOOKS), "### Rule name patterns"))
    assert f"starts with `{RULE_PATTERN_PREFIX}`, in lower case" in section
    assert "`*` stands for any text and `?` for one character, and case is ignored" in section
    assert f"the first {RULE_PATTERN_VALUE_MAX_CHARS} characters of each rule value" in section
    assert f"1 to {RULE_PATTERN_MAX_CHARS} characters" in section
    assert f"at most {RULE_PATTERN_MAX_STARS} `*`" in section
    assert f"at least {RULE_PATTERN_MIN_ALNUM} letters or digits besides `*` and `?`" in section
    assert f"at most {RULE_PATTERNS_MAX} patterns" in section
    assert "never matches" in section
    # The rollback note: an older release compares the entry as a literal.
    assert "0.2.1 and earlier compare a `pattern:` entry as a literal rule value" in section


def test_the_pattern_examples_are_valid_and_match_as_the_page_says() -> None:
    section = _section(_page(RUNBOOKS), "### Rule name patterns")
    examples = re.findall(r"`(pattern:[^`]+)`", section)
    assert examples, "the section gives no example pattern"
    for example in examples:
        glob = example[len(RULE_PATTERN_PREFIX):].strip()
        assert rule_pattern_valid(glob), f"{example} is not a valid pattern"
    assert glob_match("*phish*", "Possible Phishing link clicked")
    assert not glob_match("*phish*", "SSH brute force")
    assert glob_match("LP QRadar: *brute force*", "lp qradar: SSH Brute Force")
    assert glob_match("LP QRadar: *brute force*", "LP QRadar: SSH brute force attempts")
    assert not glob_match("LP QRadar: *brute force*", "Splunk: SSH brute force")


def test_the_limits_table_has_the_pattern_row() -> None:
    rows = [line for line in _page(RUNBOOKS).splitlines() if line.startswith("| Rule name patterns in Applies when |")]
    assert len(rows) == 1
    row = rows[0]
    assert f"{RULE_PATTERNS_MAX} per runbook" in row
    assert f"1 to {RULE_PATTERN_MAX_CHARS} characters" in row
    assert f"at most {RULE_PATTERN_MAX_STARS} `*`" in row
    assert f"at least {RULE_PATTERN_MIN_ALNUM} letters or digits" in row


def test_the_validate_row_names_the_warnings() -> None:
    rows = [line for line in _page("reference/api.md").splitlines() if line.startswith("| `POST /api/runbooks/validate` |")]
    assert len(rows) == 1
    row = rows[0]
    assert "`warnings`" in row
    assert f"`{WARNING_SHARED_RULE}`" in row
    assert f"`{WARNING_DUPLICATES_BUILTIN}`" in row
    assert f"at most {SHARED_RULE_WARNINGS_MAX}" in row
    assert "never blocks a save or a publish" in row
