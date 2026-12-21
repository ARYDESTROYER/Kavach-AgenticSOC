"""Round 17 records: no runbook copy or document still states a limit Round 17 changed.

Round 17 raised every runbook field limit tenfold (the titles aside), made the storage
bounds grow with them, and turned the investigator's fixed 3,000-character guidance budget
into a setting (``runbooks.investigator_guidance_max_chars``, default 6,000). This scans
the runbook pages of the Console and every operator document for the figures that no
longer hold. Past records are exempt: the dated sections of ``CHANGELOG.md`` (only its
``[Unreleased]`` section is read), the release pages ``docs/releases/0.*.md`` and the
research archive ``docs/research/**``. The 3,000 that is still true (the setting's floor,
the migration's measure and the built-ins' bound, a focus line's 3,000-character field
limit, 0.2.0's fixed limit in a rollback note) is worded so these patterns never match it.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]

#: The figures Round 17 retired, each with the words that place it in a runbook context.
OLD_FIGURES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (label, re.compile(pattern, re.IGNORECASE))
    for label, pattern in (
        ("the fixed guidance budget", r"3,000[- ]character(?:s)?\s+(?:investigator\s+)?(?:guidance\s+)?budget"),
        ("the fixed guidance budget", r"budget\s+(?:is|of)\s+3,000"),
        ("the fixed guidance budget", r"reads\s+at\s+most\s+3,000\s+characters"),
        ("the old meter example", r"guidance:\s+[\d,]+\s+of\s+3,000\s+characters"),
        ("the old meter example", r"\b[\d,]+\s+of\s+3,000\s+characters\b.{0,40}investigator"),
        ("the old step count", r"\b(?:at\s+most|up\s+to|limit\s+is)\s+40\s+steps"),
        ("the old Markdown size", r"(?:markdown|file|source)[^.\n]{0,40}\b64\s*KiB"),
        ("the old note length", r"note[^.\n]{0,40}\b4,000\s+characters"),
        ("the old history bound", r"(?:history|runbook\s+document)[^.\n]{0,40}\b2\s*MiB"),
        ("the old runs bound",
         r"(?:runbook\s+records|run\s+document|case's\s+runs)[^.\n]{0,40}\b1\s*MiB"
         r"|\b1\s*MiB\s+of\s+runbook\s+records"),
        ("the old summary length", r"summary[^.\n]{0,30}\b280\s+characters"),
        ("the old guidance line length", r"(?:focus|escalate|benign)[^.\n]{0,60}\b300\s+characters"),
    )
)

#: The runbook copy of the Console (tests aside) and the files that describe runbooks.
CONSOLE_RUNBOOK_FILES: tuple[str, ...] = (
    "webui/src/soc/runbooks",
    "webui/src/soc/pages/Runbooks.tsx",
    "webui/src/soc/pages/settings/runbooks.tsx",
    "webui/src/lib/types-runbooks.ts",
)
#: Runbook copy in the Console outside the runbook folders (the reason fields).
REASON_FILES: tuple[str, ...] = (
    "webui/src/soc/runbooks",
    "webui/src/lib/types-runbooks.ts",
)


def _console_files() -> list[Path]:
    out: list[Path] = []
    for rel in CONSOLE_RUNBOOK_FILES:
        path = ROOT / rel
        if path.is_dir():
            out += [p for p in path.rglob("*.ts*") if "__tests__" not in p.parts and ".test." not in p.name]
        else:
            out.append(path)
    return sorted(out)


def _doc_files() -> list[Path]:
    docs = [
        p for p in (ROOT / "docs").rglob("*.md")
        if "research" not in p.relative_to(ROOT / "docs").parts
        and not re.fullmatch(r"0\..*\.md", p.name)
    ]
    roots = [ROOT / name for name in ("README.md", "DEPLOY.md", "INSTALL.md", "AGENTS.md") if (ROOT / name).is_file()]
    return sorted(docs + roots)


#: The one section that must name 0.2.0's own limits: what a rollback to it refuses.
ROLLBACK_NOTE = "### Rolling back to 0.2.0 after the runbook limits grew"


def _without_rollback_note(path: Path, text: str) -> str:
    """``text`` without the rollback note of the known limitations, which states 0.2.0's
    limits on purpose (and is checked to name them as 0.2.0's)."""
    if path.name != "known-limitations.md" or ROLLBACK_NOTE not in text:
        return text
    start = text.index(ROLLBACK_NOTE)
    end = text.find("\n### ", start + 1)
    return text[:start] + (text[end:] if end != -1 else "")


def unreleased_changelog() -> str:
    """The ``[Unreleased]`` section of CHANGELOG.md: the only part that is not a past record."""
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    start = text.index("## [Unreleased]")
    end = text.index("\n## [", start + 1)
    return text[start:end]


def _hits(text: str) -> list[str]:
    found = []
    flat = re.sub(r"\s+", " ", text)
    for label, pattern in OLD_FIGURES:
        for match in pattern.finditer(flat):
            found.append(f"{label}: ...{flat[max(0, match.start() - 40):match.end() + 20]}...")
    return found


def test_the_scan_covers_the_runbook_pages_and_the_documents() -> None:
    console = _console_files()
    docs = _doc_files()
    names = {p.relative_to(ROOT).as_posix() for p in console + docs}
    for required in (
        "webui/src/soc/runbooks/editor/AnalystPreview.tsx",
        "webui/src/soc/runbooks/shared/labels.ts",
        "webui/src/soc/pages/settings/runbooks.tsx",
        "docs/intelligence/runbooks.md",
        "docs/ENVIRONMENT.md",
        "docs/development/extensions.md",
        "docs/development/testing.md",
        "docs/reference/api.md",
        "docs/releases/known-limitations.md",
        "DEPLOY.md",
    ):
        assert required in names, required
    assert not any("/research/" in n for n in names)
    assert not any(re.search(r"docs/releases/0\.[^/]*\.md$", n) for n in names)


@pytest.mark.parametrize("label, pattern", OLD_FIGURES, ids=[f"{i}-{label}" for i, (label, _p) in enumerate(OLD_FIGURES)])
def test_each_pattern_finds_the_figure_it_guards(label: str, pattern: re.Pattern[str]) -> None:
    """Each pattern matches the sentence it was written for (so a pattern that matches
    nothing can never pass the scan by accident)."""
    samples = {
        0: "Keep it within the 3,000-character investigator guidance budget.",
        1: "That guidance has a budget of 3,000 characters.",
        2: "The investigator reads at most 3,000 characters of a runbook.",
        3: 'For example "Investigator guidance: 2,140 of 3,000 characters".',
        4: "It shows 2,140 of 3,000 characters for the investigator.",
        5: "A runbook has at most 40 steps.",
        6: "A Markdown file is at most 64 KiB.",
        7: "A step's note holds up to 4,000 characters.",
        8: "This runbook's history has reached the 2 MiB storage limit.",
        9: "A case keeps up to five runbook runs and 1 MiB of runbook records.",
        10: "A summary takes 280 characters.",
        11: "Its focus, escalate and benign lines take 300 characters each.",
    }
    index = OLD_FIGURES.index((label, pattern))
    assert pattern.search(samples[index]), samples[index]


def test_no_runbook_page_of_the_console_states_a_retired_figure() -> None:
    found = {p.relative_to(ROOT).as_posix(): _hits(p.read_text(encoding="utf-8")) for p in _console_files()}
    assert {k: v for k, v in found.items() if v} == {}


def test_no_runbook_reason_in_the_console_says_500_characters() -> None:
    reason = re.compile(r"reason[^.\n]{0,60}\b500\s+characters", re.IGNORECASE)
    found = []
    for rel in REASON_FILES:
        path = ROOT / rel
        files = [p for p in path.rglob("*.ts*") if "__tests__" not in p.parts] if path.is_dir() else [path]
        for p in files:
            if reason.search(re.sub(r"\s+", " ", p.read_text(encoding="utf-8"))):
                found.append(p.relative_to(ROOT).as_posix())
    types = (ROOT / "webui" / "src" / "lib" / "types.ts").read_text(encoding="utf-8")
    flat = re.sub(r"\s+", " ", re.sub(r"\n\s*\*\s?", " ", types))
    for marker in ("required steps open (1 to", "steps still open (at most"):
        at = flat.index(marker)
        assert "5,000 characters" in flat[at:at + 80], flat[at:at + 80]
    assert found == []


def test_no_document_states_a_retired_figure() -> None:
    found = {
        p.relative_to(ROOT).as_posix(): _hits(_without_rollback_note(p, p.read_text(encoding="utf-8")))
        for p in _doc_files()
    }
    found["CHANGELOG.md [Unreleased]"] = _hits(unreleased_changelog())
    assert {k: v for k, v in found.items() if v} == {}


def test_the_rollback_note_names_the_old_limits_as_0_2_0s() -> None:
    """The one place the old figures stay: what 0.2.0 itself refuses after a rollback."""
    text = (ROOT / "docs" / "releases" / "known-limitations.md").read_text(encoding="utf-8")
    start = text.index(ROLLBACK_NOTE)
    note = re.sub(r"\s+", " ", text[start:text.index("\n### ", start + 1)])
    for figure in ("0.2.0's limit is fixed at 3,000 characters", "over 2 MiB", "over 1 MiB",
                   "over 4,000 characters", "more than 40 steps", "over 64 KiB"):
        assert figure in note, figure
    assert "**Required change:**" in note


def test_the_documents_name_the_guidance_limit_setting() -> None:
    runbooks = (ROOT / "docs" / "intelligence" / "runbooks.md").read_text(encoding="utf-8")
    env = (ROOT / "docs" / "ENVIRONMENT.md").read_text(encoding="utf-8")
    assert "Investigator guidance limit" in runbooks and "6,000" in runbooks
    assert "about 250 tokens" in runbooks and "caps.max_tokens" in runbooks
    assert "`runbooks.investigator_guidance_max_chars` | `6000` |" in env
    deploy = (ROOT / "DEPLOY.md").read_text(encoding="utf-8")
    assert "location ~ ^/api/runbooks(/|$)" in deploy and "client_max_body_size 5m" in deploy


def test_the_published_runbook_schemas_state_the_limits_in_force() -> None:
    """The model docstrings are the API schema's descriptions (``webui/openapi.json``),
    so they must state the limits the server enforces, not 0.2.0's."""
    from app import models as m

    spec = json.loads((ROOT / "webui" / "openapi.json").read_text(encoding="utf-8"))
    schemas = spec["components"]["schemas"]
    for source in (schemas["AppliesWhen"]["description"], m.AppliesWhen.__doc__ or ""):
        applies = re.sub(r"\s+", " ", source)
        for expected in (
            f"``rule_ids`` at most {m.RUNBOOK_APPLIES_MAX_RULES:,} values of 1 to "
            f"{m.RUNBOOK_APPLIES_MAX_RULE_CHARS:,} characters",
            f"``mitre`` at most {m.RUNBOOK_APPLIES_MAX_MITRE:,}",
            f"``sources`` at most {m.RUNBOOK_APPLIES_MAX_SOURCES:,}",
            f"``statuses`` at most {m.RUNBOOK_APPLIES_MAX_STATUSES:,}",
            f"``any_tags`` at most {m.RUNBOOK_APPLIES_MAX_TAGS:,} tags of at most "
            f"{m.RUNBOOK_APPLIES_MAX_TAG_CHARS:,} characters",
        ):
            assert expected in applies, expected
    for source in (schemas["RunbookDefinition"]["description"], m.RunbookDefinition.__doc__ or ""):
        definition = re.sub(r"\s+", " ", source)
        assert f"``steps`` holds 1 to {m.RUNBOOK_MAX_STEPS:,}." in definition
        assert f"at most {m.RUNBOOK_MAX_REFERENCES:,}." in definition


@pytest.mark.parametrize("name", ["INSTALL.md", "DEPLOY.md", "README.md", "docs/getting-started/install.md"])
def test_every_front_proxy_instruction_gives_runbook_writes_5_mib(name: str) -> None:
    """A runbook draft save or import is one request of up to 5 MiB (the bundled proxy's
    ``/api/runbooks`` location allows it): every page that tells an operator how large a
    body their front proxy must accept says 5 MiB, and INSTALL.md's copyable nginx
    example sets ``client_max_body_size 5m;``."""
    text = re.sub(r"\s+", " ", (ROOT / name).read_text(encoding="utf-8"))
    assert "client_max_body_size 5m" in text, name
    assert not re.search(r"at least 3 MiB", text), name
    assert "client_max_body_size 3m;" not in text, name
    assert "the bundled proxy allows 3 MiB" not in text, name


def test_the_reference_pages_document_the_guidance_limit_and_the_library_fields() -> None:
    """The configuration reference (the "full tables" ENVIRONMENT.md points to) lists
    the setting with its range and write rule, and the API reference names the library
    query and the fields that carry the limit."""
    config = re.sub(r"\s+", " ", (ROOT / "docs" / "reference" / "configuration.md").read_text(encoding="utf-8"))
    row = re.search(r"\| `investigator_guidance_max_chars` \| 6,000 \|([^|]+)\|", config)
    assert row, "configuration.md has no investigator_guidance_max_chars row"
    assert "3,000 to 30,000" in row.group(1) and "caps.max_tokens" in row.group(1)
    assert "outside 3,000 to 30,000 answers `422`" in config
    rows = {
        line.split("|")[1].strip(): line
        for line in (ROOT / "docs" / "reference" / "api.md").read_text(encoding="utf-8").splitlines()
        if line.startswith("| `GET /api/runbooks")
    }
    for name in ("`guidance_budget`", "`prompt_budget`", "`prompt_chars`", "`over_guidance_budget`"):
        assert name in rows["`GET /api/runbooks`"], name
    assert "`prompt_budget`" in rows["`GET /api/runbooks/{id}`"]
