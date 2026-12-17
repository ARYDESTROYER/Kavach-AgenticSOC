"""Round 20 REL: the release records the 0.2.1 promotion depends on (REL SPEC section 9).

Part 1 holds acceptance 11 (the three 0.2.1 updates, their ids and their dates, REL-D10),
16 (the 0.2.0 notes and images are byte for byte the ones ``v0.2.0`` published, REL-D8) and
17 (the rollback lane pins ``v0.2.0`` with the forward contract and plants the Round 19 data,
REL-D16; the lane itself runs in CI's rollback lane), and part 2a acceptance 12 (the Round 20
update and the Round 19 order). Part 2b adds the frozen-tree checks (14, 15, 18 and 20), which skip until the notes
read ``released``. The notes are read as JSON; nothing here needs git, a tag or the network.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
NOTES_021 = ROOT / "docs" / "releases" / "notes" / "0.2.1.json"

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
    assert VERSION == "0.2.1"
    assert notes["version"] == VERSION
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
    release = next(r for r in generated["releases"] if r["version"] == VERSION)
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
    folder = ROOT / "docs" / "assets" / "releases" / VERSION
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
