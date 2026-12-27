"""Round 21 (FIX-D15, A6): the Console README describes the Console as it is.

It named the retired ``SourceEditor`` component, the retired word for runbooks and a two-write
source save that the Add a source flow replaced with one write to ``POST /api/sources``."""

from __future__ import annotations

import re
from pathlib import Path

README = Path(__file__).resolve().parents[2] / "webui" / "README.md"


def test_the_console_readme_names_no_retired_component_or_word() -> None:
    text = README.read_text(encoding="utf-8")
    assert "SourceEditor" not in text
    assert re.search("play" + "book", text, re.IGNORECASE) is None


def test_the_console_readme_describes_the_one_write_source_save() -> None:
    text = README.read_text(encoding="utf-8")
    assert "sources/{id}/secrets" not in text
    assert "one write to `POST /api/sources`" in text


def test_the_console_readme_has_no_dash_punctuation() -> None:
    """Review FIX-X10: the copy rules allow no em or en dash."""
    text = README.read_text(encoding="utf-8")
    assert "\u2014" not in text and "\u2013" not in text
