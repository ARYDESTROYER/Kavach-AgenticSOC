"""Round 20 REL: the release records the 0.2.1 promotion depends on (REL SPEC section 9).

Part 1 holds acceptance 11 (the three 0.2.1 updates, their ids and their dates, REL-D10),
16 (the 0.2.0 notes and images are byte for byte the ones ``v0.2.0`` published, REL-D8) and
17 (the rollback lane pins ``v0.2.0`` with the forward contract and plants the Round 19 data,
REL-D16; the lane itself runs in CI's rollback lane), and part 2a acceptance 12 (the Round 20
update and the Round 19 order). Part 2b adds the frozen-tree checks (14, 15, 18 and 20), which
skip until the notes read ``released``; the receipt check (20) also skips until the browser
matrix's receipt is committed, and the allowlist check of section 5.4 runs always. The notes
are read as JSON; nothing here needs git, a tag or the network.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
#: The release these records describe. The root VERSION moves on with the next candidate
#: (0.2.2 from Round 21), so every 0.2.1 record is read by this name, never by VERSION.
RELEASE = "0.2.1"
NOTES_021 = ROOT / "docs" / "releases" / "notes" / f"{RELEASE}.json"

#: The three 0.2.1 updates before Round 20, newest first, with the dates REL-D10 gave them.
#: Their ids never change once published; their dates hold through the freeze.
UPDATES_BEFORE_ROUND20 = (
    ("0.2.1.2026-12-r19", "2026-12-14"),
    ("0.2.1.2026-12-r18", "2026-12-09"),
    ("0.2.1.2026-12", "2026-12-03"),
)
#: The Round 20 update part 2a adds, first and undated until the frozen preparation.
ROUND20_UPDATE = "0.2.1.2026-12-r20"

#: Acceptance 16: sha256 over the sorted "path blob-id" lines of every file under
#: docs/assets/releases/0.2.0/ and of docs/releases/notes/0.2.0.json at the v0.2.0 tag
#: (57eab676), computed with `git ls-tree -r v0.2.0`. A blob id is git's own: sha1 over
#: "blob <size>\\0" and the bytes, so the working tree is checked without git.
FROZEN_020_DIGEST = "f797d94e16fa90a3f7b6e2762d4fd60bc8708b335de2d7ca34bcc1ddcaae4b7f"
FROZEN_020_FILES = 80

PIN = ROOT / "scripts" / "rollback_previous_release.json"
LANE = ROOT / "scripts" / "rollback_lane.py"
V020_COMMIT = "57eab67601ea04d8fe21932cca55c2799530f169"


def _notes() -> dict:
    return json.loads(NOTES_021.read_text(encoding="utf-8"))


# --------------------------------------------------------------------------- #
# Acceptance 11: the 0.2.1 updates on Testing
# --------------------------------------------------------------------------- #
def test_the_notes_name_this_release_on_its_documentation_line() -> None:
    notes = _notes()
    assert notes["version"] == RELEASE
    assert notes["docs"] == f"releases/{RELEASE}/"
    assert notes["status"] in ("testing", "released")


def test_the_updates_before_round_20_keep_their_ids_dates_and_order() -> None:
    updates = _notes()["updates"]
    ids = [u["id"] for u in updates]
    older = [u for u in updates if u["id"] != ROUND20_UPDATE]
    assert [(u["id"], u.get("date")) for u in older] == list(UPDATES_BEFORE_ROUND20)
    # Part 2a puts the Round 20 update first; nothing else is added before the freeze.
    assert set(ids) <= {ROUND20_UPDATE, *(i for i, _ in UPDATES_BEFORE_ROUND20)}
    if ROUND20_UPDATE in ids:
        assert ids[0] == ROUND20_UPDATE


def test_the_round_20_update_stays_undated_until_the_notes_read_released() -> None:
    notes = _notes()
    for update in notes["updates"]:
        if update["id"] == ROUND20_UPDATE and notes["status"] == "testing":
            assert not update.get("date"), "the Round 20 update is dated only by the frozen preparation"


def test_the_generated_notes_carry_the_same_dates() -> None:
    generated = json.loads(
        (ROOT / "webui" / "src" / "soc" / "whats-new" / "release-notes.gen.json").read_text(encoding="utf-8")
    )
    release = next(r for r in generated["releases"] if r["version"] == RELEASE)
    dated = {u["id"]: u.get("date") for u in release["updates"]}
    for update_id, date in UPDATES_BEFORE_ROUND20:
        assert dated.get(update_id) == date, update_id


# --------------------------------------------------------------------------- #
# Acceptance 12: the Round 20 update (REL SPEC 4.10 and 10.3)
# --------------------------------------------------------------------------- #
#: The Round 20 highlights in order: (id, kind, area, featured, requires, open page or None).
ROUND20_HIGHLIGHTS = (
    ("chat-page", "improved", "chat", True, None, "chat"),
    ("investigator-reads", "new", "cases", True, "cases:read", "case_manager"),
    ("daily-event-review", "new", "detection", True, "hunts:read", "hunts"),
    ("health-page", "new", "administration", True, "settings:read", None),
    ("alerts-and-events", "improved", "chat", False, None, "chat"),
    ("hunting-in-chat", "new", "chat", False, "sources:read", "chat"),
    ("investigator-log-access", "new", "automation", False, "settings:manage", None),
)


def _round20() -> dict:
    return next(u for u in _notes()["updates"] if u["id"] == ROUND20_UPDATE)


def test_the_round_20_update_has_its_seven_highlights_in_order() -> None:
    update = _round20()
    assert update["title"] == "A rebuilt chat page, the investigator's reads, a daily review and a Health page"
    got = [
        (h["id"], h["kind"], h["area"], bool(h.get("featured")), h.get("requires"), (h.get("open") or {}).get("page"))
        for h in update["highlights"]
    ]
    assert got == list(ROUND20_HIGHLIGHTS)
    for highlight in update["highlights"]:
        if "open" in highlight:
            assert set(highlight["open"]) == {"page"}, highlight["id"]


def test_each_featured_round_20_highlight_has_a_light_and_a_dark_image() -> None:
    folder = ROOT / "docs" / "assets" / "releases" / RELEASE
    for highlight in _round20()["highlights"]:
        shot = highlight.get("screenshot")
        if highlight.get("featured"):
            assert shot and shot.get("light") and shot.get("dark"), highlight["id"]
        if shot:
            assert shot["light"] == f"{highlight['id']}-light.webp", highlight["id"]
            assert shot.get("dark") in (None, f"{highlight['id']}-dark.webp"), highlight["id"]
            for theme in ("light", "dark"):
                if shot.get(theme):
                    assert (folder / shot[theme]).is_file(), shot[theme]
    assert "screenshot" not in next(h for h in _round20()["highlights"] if h["id"] == "investigator-log-access")


def test_the_round_19_highlights_lead_with_event_activity() -> None:
    update = next(u for u in _notes()["updates"] if u["id"] == "0.2.1.2026-12-r19")
    assert [h["id"] for h in update["highlights"]] == [
        "event-activity", "logs-explorer", "source-test", "runbook-trial-telemetry", "source-keys", "interface",
    ]


def test_the_release_names_round_20_in_its_title_and_summary() -> None:
    notes = _notes()
    assert notes["title"] == "A rebuilt chat page, event logs, a daily review and a Health page"
    assert notes["summary"].startswith("Event logs beside alerts and a Logs explorer")
    assert notes["docs"] == "releases/0.2.1/"


# --------------------------------------------------------------------------- #
# Acceptance 16: the 0.2.0 history is the published one (REL-D8)
# --------------------------------------------------------------------------- #
def _blob_id(path: Path) -> str:
    data = path.read_bytes()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()  # noqa: S324 - git's own id


def test_the_020_notes_and_images_are_the_ones_v0_2_0_published() -> None:
    folder = ROOT / "docs" / "assets" / "releases" / "0.2.0"
    files = [p for p in folder.rglob("*") if p.is_file()]
    files.append(ROOT / "docs" / "releases" / "notes" / "0.2.0.json")
    lines = sorted(f"{p.relative_to(ROOT).as_posix()} {_blob_id(p)}" for p in files)
    assert len(lines) == FROZEN_020_FILES
    assert hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest() == FROZEN_020_DIGEST


# --------------------------------------------------------------------------- #
# Acceptance 17: the rollback lane's pin and its Round 19 plants (static)
# --------------------------------------------------------------------------- #
def test_the_lane_pins_v0_2_0_with_the_forward_contract() -> None:
    pin = json.loads(PIN.read_text(encoding="utf-8"))
    assert pin == {"previous_release": V020_COMMIT, "forward_contract": True}


@pytest.mark.parametrize(
    "plant",
    [
        r"def plant_round19\(",
        r'"member_count"',
        r'"origin_role"',
        r'"routing"',
        r'"/api/settings", \{"events_routing"',
        r"from app\.stores\.source_tests import source_test_store_for",
    ],
)
def test_the_lane_plants_the_round_19_data(plant: str) -> None:
    assert re.search(plant, LANE.read_text(encoding="utf-8")), plant


# --------------------------------------------------------------------------- #
# Part 2b: the frozen tree (acceptance 14, 15, 18 and 20). The checks that need the
# frozen records skip until the notes read ``released``; the allowlist check runs always.
# --------------------------------------------------------------------------- #
CHANGELOG = ROOT / "CHANGELOG.md"
RELEASE_PAGE = ROOT / "docs" / "releases" / f"{RELEASE}.md"
CHECK_VERSION = ROOT / "scripts" / "check_version.py"
ACCEPTANCE = ROOT / "docs" / "research" / "2026-12-round20" / "rel" / "acceptance"
RELEASE_PAGE_BUDGET = 60_000
RELEASE_PAGE_MARKERS = (
    f"# Agentic SOC {RELEASE}",
    f"annotated tag `v{RELEASE}`",
    "Exact Stable build identity",
    "Immutable annotated-tag checklist",
    "TLSOC_RELEASE_CHANNEL=stable",
    "TLSOC_BUILD_SHA",
    "TLSOC_BUILD_DATE",
)
RELEASE_CONTEXT_ENV = ("TLSOC_SOURCE_REF", "TLSOC_RELEASE_CHANNEL", "GITHUB_BASE_REF")
#: Section 5.5 step 8: the branch, a pull request into main, main and the tag.
CHECK_VERSION_CONTEXTS = {
    "branch": {},
    "pull-request-into-main": {"GITHUB_BASE_REF": "main"},
    "main": {"TLSOC_SOURCE_REF": "refs/heads/main", "TLSOC_RELEASE_CHANNEL": "stable"},
    "tag": {"TLSOC_SOURCE_REF": f"refs/tags/v{RELEASE}", "TLSOC_RELEASE_CHANNEL": "stable"},
}
#: The CHANGELOG sub-headings the [Unreleased] notes carried, kept under [0.2.1].
SUBHEADINGS = ("Added", "Changed", "Fixed", "Deprecated", "Removed", "Security", "Upgrade notes")

#: Acceptance 18: the bold lead of every entry the [Unreleased] section held on Testing
#: before the freeze (6a2bd975, 121 entries, two leads used twice), each as the first 12
#: hex digits of sha256 over the lead text. The [0.2.1] section must hold every one, as
#: many times as before; a fix added under [0.2.1] later does not disturb the check.
PRE_FREEZE_ENTRY_LEADS = (
    "00a888c14ce1 030ced9545d4 03853f6c5deb 0555c7e81fc1 0a57ff7dce82 0cbbe284eb01 "
    "1054da60f23e 10ca66443923 11ab9672794b 142b2b77bdd6 16267697014e 1982fc55f76f "
    "19871c2feb4a 1a4e56750751 1adea516f951 1c3513ae8b34 1f2348fc2edb 1f817b61d618 "
    "2020186255be 21ba2efde98a 2241ee471030 28c7c3c1df83 2ab5da1dc359 30274eefb43c "
    "316629d9ffda 317ec15216c5 347b1da23cc7 36373dfd827e 369735eb7a9b 3949a9d2aaff "
    "3978582ea3e9 39bbf80dfcd0 3c905a541c8e 3eadaf4c2991 41d907b6162e 43407377e6b7 "
    "4af87f224e43 53665f409a89 53ea7d2e5482 57735046eeeb 5a1476d58c74 5a43c8aa9390 "
    "5bb36eb140ad 5d3caa0c64f0 5e531db83342 5ec0b1b97f41 60168f874e05 63b56c673373 "
    "64352b9e0901 6475f84fed55 67c3231d8da6 67e474497d73 691f700a56d1 6b00a43366ff "
    "6b52957b4c1e 6bd0e22894f8 6cdd50d41a66 6e20b2121981 712e6bb6bbee 747d6e9d2951 "
    "74996cec0268 76819b024912 7be90ed1390a 7c4b784b1836 7c80664bfb10 7e4aa8ac6650 "
    "7f90635a48c2 80061314fde3 8029502ce91c 81d378f2eb84 866fcbc93b55 86a3188a845e "
    "87ab5fb1830c 8a0929a28653 8e0806151609 8fd309397a6d 936a42a79ca4 93d290320957 "
    "93f58455d3f0 957e6b496763 96ace34075b7 96c81dd5da66 99932fa32fdd 9c6a392b9b39 "
    "9f3aac533ff3 a53b43d6a047 a69c4dece144 a69c4dece144 a6a28b970b0f a6a28b970b0f "
    "a742e318184f a7730064d468 aa2673204e78 ac1cef8e79c4 accbb0ea7940 aea9ed9e0439 "
    "b083f3363860 b2ebb4cb4dae b5cffaf7e1de b5d2f019100d bb7f6a9930ad bf729f13345c "
    "c493b87da9c1 c7af8e01d42b ca2f246aa8f4 ce83840bc1ce d039c4cf91bf d1c5d893a877 "
    "d290844044b8 e1903c70440e e3e558d50922 e41439cb97ec e9e54b4dae83 ea9324f3c6fc "
    "eaeac9b853d3 ebe21a223d3d ec9a987895ba f0253b05734a f2cf8b346000 f3100264644f "
    "f97f3e9d1e1d "
).split()
#: The two top-level entries of that section without a bold lead, each as the first 12 hex
#: digits of sha256 over the first 60 characters of the entry text (123 entries in all).
PRE_FREEZE_PLAIN_ENTRY_LEADS = ("33c5c9117e8c", "e42d533cf21c")

#: Section 5.4's four patterns, and three the release review added for the bootstrap
#: target (a sentence it missed named 0.2.0 as the release v0.1.1 bootstraps to), each
#: matched inside one sentence.
STALE_STATUS_PATTERNS = {
    "checkout of v0.2.0": re.compile(r"\bcheck ?out\b.*\bv0\.2\.0\b", re.IGNORECASE),
    "0.2.0 Stable only when": re.compile(r"Version 0\.2\.0 is Stable only when"),
    "0.2.1 a Testing candidate": re.compile(r"0\.2\.1\b.*\bTesting candidate"),
    "bootstrap to v0.2.0": re.compile(r"\bbootstrap.*\bto v0\.2\.0\b", re.IGNORECASE),
    "bootstrap installs 0.2.0": re.compile(
        r"\bbootstrap\b.*\bv?0\.2\.0 (?:release|plan)\b", re.IGNORECASE
    ),
    "the 0.2.0 bootstrap": re.compile(r"\bv?0\.2\.0 bootstrap\b", re.IGNORECASE),
    "running 0.2.0 cannot bootstrap": re.compile(
        r"\brunning v?0\.2\.0\b.*\bcannot bootstrap\b", re.IGNORECASE
    ),
}
#: The historical sentences the scan accepts, reviewed like code: (file, a phrase that
#: names the sentence, the pattern it trips, why it stays). Each must still exist.
STALE_STATUS_ALLOWLIST = (
    ("AGENTS.md", "**Round 20 preceded Round 21**", "0.2.1 a Testing candidate",
     "history: Round 20 folded into the untagged candidate when it merged"),
    ("AGENTS.md", "**Round 19** was a UI foundations package", "0.2.1 a Testing candidate",
     "history: Round 19 folded into the untagged candidate"),
    ("AGENTS.md", "**Round 18** (three packages", "0.2.1 a Testing candidate",
     "history: Round 18 folded into the untagged candidate"),
    ("AGENTS.md", "**Round 17** (four packages", "0.2.1 a Testing candidate",
     "history: Round 17 opened the candidate"),
    ("docs/HANDOFF.md", "**Round 20 (2026-12):**", "0.2.1 a Testing candidate",
     "history: Round 20 folded into the untagged candidate when it merged"),
    ("docs/HANDOFF.md", "**Round 19 (2026-12):**", "0.2.1 a Testing candidate",
     "history: Round 19 folded into the untagged candidate"),
    ("docs/HANDOFF.md", "**Round 18 (2026-12):**", "0.2.1 a Testing candidate",
     "history: Round 18 folded into the untagged candidate"),
    ("docs/HANDOFF.md", "**Round 17 (2026-12):**", "0.2.1 a Testing candidate",
     "history: Round 17 opened the candidate"),
    ("docs/releases/0.2.1.md", "bootstraps once, in the checkout that runs it",
     "checkout of v0.2.0",
     "the bootstrap of the v0.2.1 tag, which names v0.2.0's record and the tag it replaces"),
)
#: History the scan never reads (section 5.4): research, the Journal, the archive, the
#: release history pages and the generated What's new page.
STALE_STATUS_EXCLUDED = re.compile(
    r"^(docs/research/|archive/|Journal\.md$|docs/releases/0\.1|docs/releases/0\.2\.0\.md$"
    r"|docs/releases/whats-new\.md$)"
)


def _frozen() -> bool:
    return _notes()["status"] == "released"


frozen_only = pytest.mark.skipif(
    not _frozen(), reason="the frozen release preparation has not marked the notes released yet"
)
#: The checks of the whole frozen tree (check_version in every release context, an empty
#: [Unreleased]) hold only while the root VERSION is still this release. Once Round 21
#: moved the tree on to the next candidate, the next frozen preparation carries its own.
frozen_tree_only = pytest.mark.skipif(
    not _frozen() or VERSION != RELEASE,
    reason=f"the tree has moved on from {RELEASE} to the next candidate",
)


def _changelog_section(heading: str) -> str:
    source = CHANGELOG.read_text(encoding="utf-8")
    match = re.search(
        rf"^## {re.escape(heading)}[^\n]*\n(?P<body>.*?)(?=^## |\Z)", source, re.MULTILINE | re.DOTALL
    )
    assert match, heading
    return match.group("body")


def _tracked_markdown() -> list[str]:
    """Every Markdown file in the tree, found by walking it (no git needed)."""
    skip_dirs = {".git", "node_modules", ".docs-venv", ".venv", "dist", "site", ".claude"}
    found = []
    for path in ROOT.rglob("*.md"):
        relative = path.relative_to(ROOT)
        if skip_dirs.intersection(relative.parts[:-1]):
            continue
        found.append(relative.as_posix())
    return sorted(found)


def _sentences(text: str):
    """Paragraphs and list items, whitespace folded, split into sentences."""
    for block in re.split(r"\n\s*\n|\n(?=\s*(?:[-*+] |\d+\. |\||#|>))", text):
        flat = " ".join(block.split())
        yield from re.split(r"(?<=[.!?])\s+(?=[A-Z*`\[(])", flat)


def _scanned_text(relative: str) -> str:
    text = (ROOT / relative).read_text(encoding="utf-8")
    if relative == "CHANGELOG.md":
        older = re.search(r"^## \[0\.2\.0\]", text, re.MULTILINE)
        text = text[: older.start()] if older else text
    return text


def _stale_status_hits() -> list[tuple[str, str, str]]:
    hits = []
    for relative in _tracked_markdown():
        if STALE_STATUS_EXCLUDED.search(relative):
            continue
        for sentence in _sentences(_scanned_text(relative)):
            for name, pattern in STALE_STATUS_PATTERNS.items():
                if pattern.search(sentence):
                    hits.append((relative, name, sentence))
    return hits


def _allowed(relative: str, name: str, sentence: str) -> bool:
    return any(
        relative == file and name == pattern and phrase in sentence
        for file, phrase, pattern, _reason in STALE_STATUS_ALLOWLIST
    )


def test_every_allowlisted_historical_sentence_still_exists() -> None:
    """Runs before and after the freeze, so a stale allowlist entry cannot rot."""
    for file, phrase, pattern, reason in STALE_STATUS_ALLOWLIST:
        assert pattern in STALE_STATUS_PATTERNS, (file, phrase)
        assert reason
        sentences = [s for s in _sentences(_scanned_text(file)) if phrase in s]
        assert sentences, f"{file}: no sentence holds {phrase!r}; drop the allowlist entry"
        assert any(STALE_STATUS_PATTERNS[pattern].search(s) for s in sentences), (
            f"{file}: {phrase!r} no longer trips {pattern!r}; drop the allowlist entry"
        )


@frozen_only
def test_no_current_status_statement_still_names_the_candidate() -> None:
    stale = [hit for hit in _stale_status_hits() if not _allowed(*hit)]
    assert not stale, "\n".join(f"{f} [{n}]: {s[:160]}" for f, n, s in stale)


@frozen_only
def test_the_unreleased_section_is_empty_and_the_dates_agree() -> None:
    if VERSION == RELEASE:
        assert _changelog_section("[Unreleased]").strip() == "No changes yet."
    heading = re.search(
        rf"^## \[{re.escape(RELEASE)}\] - (\d{{4}}-\d{{2}}-\d{{2}})$",
        CHANGELOG.read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    assert heading
    notes = _notes()
    assert notes["date"] == heading.group(1) == _round20()["date"]
    assert all(update.get("date") for update in notes["updates"])


@frozen_only
def test_the_release_page_fits_and_carries_its_markers_and_the_maintainer_actions() -> None:
    page = RELEASE_PAGE.read_text(encoding="utf-8")
    assert len(page) <= RELEASE_PAGE_BUDGET, len(page)
    for marker in RELEASE_PAGE_MARKERS:
        assert marker in page, marker
    assert "Testing candidate" not in page
    actions = page.split("### Maintainer actions", 1)[1].split("\n## ", 1)[0]
    positions = [actions.find(f"- **M{n}**") for n in range(1, 8)]
    assert all(p >= 0 for p in positions), positions
    assert positions == sorted(positions), positions


@frozen_tree_only
@pytest.mark.parametrize("context", list(CHECK_VERSION_CONTEXTS), ids=list(CHECK_VERSION_CONTEXTS))
def test_check_version_passes_on_the_frozen_tree(context: str) -> None:
    env = {k: v for k, v in os.environ.items() if k not in RELEASE_CONTEXT_ENV}
    env.update(CHECK_VERSION_CONTEXTS[context])
    result = subprocess.run(
        [sys.executable, str(CHECK_VERSION)], capture_output=True, text=True, env=env
    )
    assert result.returncode == 0, result.stderr


@frozen_tree_only
@pytest.mark.parametrize("context", ["pull-request-into-main", "main", "tag"])
def test_check_version_refuses_the_pre_freeze_records_on_a_release_ref(
    tmp_path: Path, context: str
) -> None:
    """The regression: the same tree with the Testing records fails every release context."""
    mirror = tmp_path / "mirror"
    mirror.mkdir()
    for entry in ROOT.iterdir():
        if entry.name in {"scripts", "CHANGELOG.md", "docs"}:
            continue
        (mirror / entry.name).symlink_to(entry)
    shutil.copytree(ROOT / "scripts", mirror / "scripts", symlinks=True)
    (mirror / "docs").mkdir()
    for entry in (ROOT / "docs").iterdir():
        if entry.name != "releases":
            (mirror / "docs" / entry.name).symlink_to(entry)
    releases = mirror / "docs" / "releases"
    releases.mkdir()
    for entry in (ROOT / "docs" / "releases").iterdir():
        if entry.name != "notes":
            (releases / entry.name).symlink_to(entry)
    (releases / "notes").mkdir()
    for entry in (ROOT / "docs" / "releases" / "notes").iterdir():
        if entry.name != f"{VERSION}.json":
            (releases / "notes" / entry.name).symlink_to(entry)
    notes = _notes()
    notes["status"], notes["date"] = "testing", None
    notes["updates"][0]["date"] = None
    (releases / "notes" / f"{VERSION}.json").write_text(json.dumps(notes, indent=2) + "\n", encoding="utf-8")
    changelog = CHANGELOG.read_text(encoding="utf-8").replace(
        "## [Unreleased]\n\nNo changes yet.\n", "## [Unreleased]\n\n### Added\n\n- **A note** not moved yet.\n", 1
    )
    (mirror / "CHANGELOG.md").write_text(changelog, encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k not in RELEASE_CONTEXT_ENV}
    env.update(CHECK_VERSION_CONTEXTS[context])
    result = subprocess.run(
        [sys.executable, str(mirror / "scripts" / "check_version.py")], capture_output=True, text=True, env=env
    )
    assert result.returncode == 1
    assert "status 'released'" in result.stderr
    assert "No changes yet." in result.stderr
    # The same mirror still passes as the branch: the Testing records are valid there.
    plain = {k: v for k, v in os.environ.items() if k not in RELEASE_CONTEXT_ENV}
    branch = subprocess.run(
        [sys.executable, str(mirror / "scripts" / "check_version.py")], capture_output=True, text=True, env=plain
    )
    assert branch.returncode == 0, branch.stderr


@frozen_only
def test_the_021_section_keeps_every_entry_the_unreleased_section_held() -> None:
    section = _changelog_section(f"[{RELEASE}]")
    for heading in SUBHEADINGS:
        assert re.search(rf"^### {re.escape(heading)}$", section, re.MULTILINE), heading
    leads = Counter(
        hashlib.sha256(lead.encode("utf-8")).hexdigest()[:12]
        for lead in re.findall(r"^- \*\*(.+?)\*\*", section, re.MULTILINE)
    )
    expected = Counter(PRE_FREEZE_ENTRY_LEADS)
    assert sum(expected.values()) == 121
    missing = expected - leads
    assert not missing, sorted(missing)
    plain = Counter(
        hashlib.sha256(entry[:60].encode("utf-8")).hexdigest()[:12]
        for entry in re.findall(r"^- (?!\*\*)(.+)$", section, re.MULTILINE)
    )
    expected_plain = Counter(PRE_FREEZE_PLAIN_ENTRY_LEADS)
    assert sum(expected.values()) + sum(expected_plain.values()) == 123
    missing_plain = expected_plain - plain
    assert not missing_plain, sorted(missing_plain)
    for round_name in ("Round 17", "Round 18", "Round 19", "Round 20"):
        assert round_name in section, round_name


#: The commit the Round 20 closing gates ran on, before the pull request's review fixes
#: changed code (the daily event review's finalize resume, the backend CI time).
ROUND20_CLOSING_GATES_SHA = "4d42bd53"


def test_the_release_page_ties_the_closing_gate_figures_to_the_commit_they_ran_on() -> None:
    """The closing gate figures were measured before the merge's last code changes, so the
    release page never presents them as a run of the released tree."""
    page = RELEASE_PAGE.read_text(encoding="utf-8")
    blocks = [b for b in re.split(r"\n(?=- )|\n\s*\n", page) if "17,510" in b]
    assert blocks, "the release page no longer cites the closing gate figures"
    for block in blocks:
        flat = " ".join(block.split())
        assert ROUND20_CLOSING_GATES_SHA in flat, flat[:200]
        assert "before the pull request's review fixes" in flat, flat[:200]


def test_the_readme_badge_sentence_names_the_main_commit_as_stable() -> None:
    """A Stable-stamped build of the accepted main commit reads Stable before the tag exists
    (section 5.6 step 6), so the badge sentence never ties Stable to the tag alone."""
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    # Any version: the example follows the newest release, and the rule holds for each.
    sentences = [s for s in _sentences(text) if re.search(r"`v\d+\.\d+\.\d+ · Stable` on", s)]
    assert sentences, "README no longer gives the badge example"
    for sentence in sentences:
        assert "`main` commit" in sentence and "stamped Stable" in sentence, sentence[:200]


@frozen_only
def test_the_prepared_head_receipt_when_committed_names_what_it_proves() -> None:
    """Acceptance 20. The receipt comes from the browser matrix (section 5.5 step 9), which
    runs on a Stable-stamped build of the prepared head; until it is committed this skips."""
    receipts = sorted(ACCEPTANCE.glob("receipt-*.md"))
    if not receipts:
        pytest.skip("the prepared head's browser receipt is not committed yet (section 5.5 step 9)")
    for receipt in receipts:
        text = receipt.read_text(encoding="utf-8")
        sha = re.fullmatch(r"receipt-([0-9a-f]{40})\.md", receipt.name)
        assert sha and sha.group(1) in text, receipt.name
        assert "v0.2.1 · Stable" in text
        assert "TLSOC_RELEASE_CHANNEL=stable" in text
        for fact in ("1440", "390", "Light", "Dark", "System", "deferred to M5", "not applicable"):
            assert fact in text, (receipt.name, fact)
        assert re.search(r"\b0 unexplained\b", text), receipt.name
        # A receipt with deferred rows never calls the run complete (REL-D27).
        assert not re.search(r"\bcomplete\b", text, re.IGNORECASE), receipt.name


#: The current-status blocks section 5.4 flips, each found by the phrase that opens it. A block
#: runs to the next blank line or the next top-level list item.
STATUS_BLOCKS = (
    ("AGENTS.md", "**The 0.2.1 release preparation is the newest release work**"),
    ("docs/HANDOFF.md", "**0.2.1 release preparation ("),
    ("ROADMAP.md", "**Release preparation ("),
)
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _status_block(relative: str, opener: str) -> str:
    text = (ROOT / relative).read_text(encoding="utf-8")
    start = text.index(opener)
    end = min(
        (i for i in (text.find("\n\n", start), text.find("\n- **", start)) if i >= 0), default=len(text)
    )
    return " ".join(text[start:end].split())


@frozen_only
def test_the_status_blocks_name_the_tag_day_and_the_whats_new_check_on_main() -> None:
    """Section 5.9: after a re-date come a fresh promotion and a new browser check of the What's
    new date on the promoted `main` commit, and the tag is cut on the notes date. Each status
    block names both from the notes date, so a re-date that leaves a block behind fails here,
    as the 2026-12-22 re-date's first draft did (its blocks still listed the preparation's
    pull request as next and named neither)."""
    date = _notes()["date"]
    year, month, day = (int(part) for part in date.split("-"))
    shown = f"{day} {_MONTHS[month - 1]} {year}"
    for relative, opener in STATUS_BLOCKS:
        block = _status_block(relative, opener)
        assert f"on {date} UTC" in block, (relative, "the tag day, in UTC")
        assert f'"Released {shown}"' in block, (relative, "the What's new check on the main commit")
        assert "new `main` commit" in block, (relative, "the browser check names the new main commit")


#: The records a release reads from first. A line that opens a list item while a code span of
#: the line before it is still open breaks the span in two (CommonMark lets a list item
#: interrupt a paragraph), as `## [0.2.1] - <date>` split across two lines once did.
RECORDS_WITH_CODE_SPANS = ("AGENTS.md", "docs/HANDOFF.md", "ROADMAP.md", "CHANGELOG.md", f"docs/releases/{RELEASE}.md")


def test_no_record_line_opens_a_list_item_inside_a_code_span() -> None:
    broken = []
    for relative in RECORDS_WITH_CODE_SPANS:
        ticks, fenced = 0, False
        for number, line in enumerate((ROOT / relative).read_text(encoding="utf-8").split("\n"), 1):
            if line.lstrip().startswith("```"):
                fenced, ticks = not fenced, 0
                continue
            if fenced or not line.strip():
                ticks = 0
                continue
            item = re.match(r"\s*(?:[-*+]|\d+\.)\s", line)
            if item and ticks % 2:
                broken.append(f"{relative}:{number}: {line[:80]}")
            if item:
                ticks = 0
            ticks += line.count("`")
    assert not broken, "\n".join(broken)
