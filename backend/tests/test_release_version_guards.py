"""Release guards in ``scripts/check_version.py`` and the 0.2.0 release contract.

The gate runs on every ref. On ``main``, on a ``v*`` tag and on a pull request into
``main`` (``GITHUB_BASE_REF == "main"``, which GitHub sets on ``pull_request`` events)
it also requires the records a release carries: an ``[Unreleased]`` section that reads
exactly ``No changes yet.``, a GitHub Release body (the release-commit marker plus
``docs/releases/<VERSION>.md``) of at most 100,000 characters, and curated What's new
notes that read ``released``, carry the date of the dated CHANGELOG heading, and give
every update a date. Every shipping Dockerfile must declare the Apache-2.0
license label, and ``docs/releases/notes/<VERSION>.json`` (schema 1, naming
``VERSION``) must exist, on every ref.

The gate resolves its ROOT from its own path, so each case runs it from a throwaway
mirror whose files are links to the real tree. A planted file is first turned into a
real copy (and each directory above it into a real directory of links), so a test can
never write through a link into the checkout.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest
import yaml

from app import __version__


ROOT = Path(__file__).resolve().parents[2]
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
RELEASE_CONTEXT_ENV = ("TLSOC_SOURCE_REF", "TLSOC_RELEASE_CHANNEL", "GITHUB_BASE_REF")


def _mirror(tmp_path: Path) -> Path:
    mirror = tmp_path / "mirror"
    mirror.mkdir()
    for entry in ROOT.iterdir():
        if entry.name == "scripts":
            shutil.copytree(entry, mirror / entry.name, symlinks=True)
        else:
            (mirror / entry.name).symlink_to(entry)
    return mirror


def _materialize(mirror: Path, relative: str) -> Path:
    """Make ``relative`` a real, writable file in the mirror, never a link."""

    current = mirror
    parts = Path(relative).parts
    for part in parts[:-1]:
        current = current / part
        if current.is_symlink():
            target = current.resolve()
            current.unlink()
            current.mkdir()
            for child in target.iterdir():
                (current / child.name).symlink_to(child)
    planted = current / parts[-1]
    source = planted.resolve()
    if planted.is_symlink():
        planted.unlink()
        shutil.copyfile(source, planted)
    assert not planted.is_symlink()
    return planted


def _run(mirror: Path, **context: str) -> subprocess.CompletedProcess[str]:
    env = {key: value for key, value in os.environ.items() if key not in RELEASE_CONTEXT_ENV}
    env.update(context)
    return subprocess.run(
        [sys.executable, str(mirror / "scripts" / "check_version.py")],
        capture_output=True,
        text=True,
        env=env,
    )


def _set_unreleased(mirror: Path, body: str) -> None:
    """Replace the ``[Unreleased]`` body in the mirror, whatever the live one holds.

    The live CHANGELOG changes state during a release: it carries notes on
    ``Testing`` and reads ``No changes yet.`` after the frozen preparation. A case
    that needs one state plants it, so it means the same thing on every branch.
    """
    changelog = _materialize(mirror, "CHANGELOG.md")
    source = changelog.read_text(encoding="utf-8")
    replaced, count = re.subn(
        r"^## \[Unreleased\]\s*$\n.*?(?=^## )",
        lambda _match: f"## [Unreleased]\n\n{body}\n\n",
        source,
        count=1,
        flags=re.MULTILINE | re.DOTALL,
    )
    assert count == 1
    changelog.write_text(replaced, encoding="utf-8")


def _empty_unreleased(mirror: Path) -> None:
    _set_unreleased(mirror, "No changes yet.")


def _notes_under_unreleased(mirror: Path) -> None:
    _set_unreleased(mirror, "### Added\n\n- A note the frozen preparation has not moved yet.")


NOTES = f"docs/releases/notes/{VERSION}.json"


def _heading_date() -> str:
    """The date of the dated ``## [<VERSION>] - YYYY-MM-DD`` CHANGELOG heading."""
    match = re.search(
        rf"^## \[{re.escape(VERSION)}\] - (\d{{4}}-\d{{2}}-\d{{2}})$",
        (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    assert match is not None
    return match.group(1)


def _plant_notes(mirror: Path, change) -> None:
    """Rewrite the mirror's notes through ``change(notes)``, whatever the live file holds."""
    path = _materialize(mirror, NOTES)
    notes = json.loads(path.read_text(encoding="utf-8"))
    change(notes)
    path.write_text(json.dumps(notes, indent=2) + "\n", encoding="utf-8")


def _testing_skeleton(notes: dict) -> None:
    """WP07's skeleton: status ``testing``, no release date, the newest update undated."""
    notes["status"] = "testing"
    notes["date"] = None
    notes["updates"][0]["date"] = None


def _released(notes: dict) -> None:
    """What the frozen release preparation writes: released, dated like the heading."""
    date = _heading_date()
    notes["status"] = "released"
    notes["date"] = date
    for update in notes["updates"]:
        if update["date"] is None:
            update["date"] = date


def _released_with(**fields: object):
    """Released notes with ``fields`` changed afterwards, to plant one fault at a time."""

    def change(notes: dict) -> None:
        _released(notes)
        notes.update(fields)

    return change


def _with_an_earlier_update(notes: dict) -> None:
    """Give the notes a second, older update when they have one: the multi-update
    guards need an update other than the newest (the 0.2.1 notes start with one)."""
    if len(notes["updates"]) > 1:
        return
    newest = notes["updates"][0]
    notes["updates"].append({
        "id": f"{VERSION}.2000-01-02",
        "date": "2000-01-02",
        "title": "An earlier update",
        "highlights": newest["highlights"][:1],
    })


def _release_ready(mirror: Path) -> None:
    """Every record WP19's frozen release preparation writes, so the rest is tested alone."""
    _empty_unreleased(mirror)
    _plant_notes(mirror, _released)


MAIN = {"TLSOC_SOURCE_REF": "refs/heads/main", "TLSOC_RELEASE_CHANNEL": "stable"}
TAG = {"TLSOC_SOURCE_REF": f"refs/tags/v{VERSION}", "TLSOC_RELEASE_CHANNEL": "stable"}
PR_INTO_MAIN = {
    "TLSOC_SOURCE_REF": "refs/pull/7/merge",
    "TLSOC_RELEASE_CHANNEL": "testing",
    "GITHUB_BASE_REF": "main",
}
PR_INTO_TESTING = {
    "TLSOC_SOURCE_REF": "refs/pull/7/merge",
    "TLSOC_RELEASE_CHANNEL": "testing",
    "GITHUB_BASE_REF": "Testing",
}
UNRELEASED_FAILURE = "the [Unreleased] section must read exactly 'No changes yet.'"


def test_the_version_is_0_2_2_on_documentation_line_0_2() -> None:
    assert VERSION == "0.2.2" == __version__
    mkdocs = (ROOT / "mkdocs.yml").read_text(encoding="utf-8")
    assert 'product_version: "0.2.2"' in mkdocs
    assert 'docs_version: "0.2"' in mkdocs


def test_the_branch_passes(tmp_path: Path) -> None:
    result = _run(_mirror(tmp_path))
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    "context", [MAIN, TAG, PR_INTO_MAIN], ids=["main", "tag", "pull-request-into-main"]
)
def test_a_release_ref_refuses_notes_left_under_unreleased(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _plant_notes(mirror, _released)
    _notes_under_unreleased(mirror)
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert UNRELEASED_FAILURE in result.stderr
    assert NOTES not in result.stderr


@pytest.mark.parametrize(
    "context", [MAIN, TAG, PR_INTO_MAIN], ids=["main", "tag", "pull-request-into-main"]
)
def test_a_release_ref_passes_with_the_records_the_release_preparation_writes(
    tmp_path: Path, context: dict[str, str]
) -> None:
    """An empty ``[Unreleased]`` and released, dated notes: nothing else is missing."""
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    result = _run(mirror, **context)
    assert result.returncode == 0, result.stderr


def test_a_pull_request_into_testing_is_not_a_release_ref(tmp_path: Path) -> None:
    mirror = _mirror(tmp_path)
    _notes_under_unreleased(mirror)
    _plant_notes(mirror, _testing_skeleton)
    result = _run(mirror, **PR_INTO_TESTING)
    assert result.returncode == 0, result.stderr


def test_an_oversize_release_page_fails_only_on_a_release_ref(tmp_path: Path) -> None:
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    page = _materialize(mirror, f"docs/releases/{VERSION}.md")
    source = page.read_text(encoding="utf-8")
    page.write_text(source + "\n" + ("x" * 99 + "\n") * 1_000, encoding="utf-8")

    on_main = _run(mirror, **MAIN)
    assert on_main.returncode == 1
    assert f"docs/releases/{VERSION}.md: the GitHub Release body would be" in on_main.stderr
    assert "keep it at most 100,000" in on_main.stderr
    assert _run(mirror).returncode == 0


def test_the_release_body_budget_counts_the_commit_marker(tmp_path: Path) -> None:
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    page = _materialize(mirror, f"docs/releases/{VERSION}.md")
    marker = len("<!-- agentic-soc-release-commit:" + "0" * 40 + " -->\n\n")
    source = page.read_text(encoding="utf-8")
    page.write_text(source + "x" * (100_000 - marker - len(source)), encoding="utf-8")
    assert _run(mirror, **MAIN).returncode == 0
    page.write_text(source + "x" * (100_000 - marker - len(source) + 1), encoding="utf-8")
    assert _run(mirror, **MAIN).returncode == 1


TESTING_BRANCH = {"TLSOC_SOURCE_REF": "refs/heads/Testing", "TLSOC_RELEASE_CHANNEL": "testing"}
RELEASE_REFS = pytest.mark.parametrize(
    "context", [MAIN, TAG, PR_INTO_MAIN], ids=["main", "tag", "pull-request-into-main"]
)
EVERY_REF = pytest.mark.parametrize(
    "context",
    [{}, TESTING_BRANCH, PR_INTO_TESTING, MAIN, TAG, PR_INTO_MAIN],
    ids=["no-context", "testing", "pull-request-into-testing", "main", "tag", "pull-request-into-main"],
)


@pytest.mark.parametrize(
    "context",
    [{}, TESTING_BRANCH, PR_INTO_TESTING],
    ids=["no-context", "testing", "pull-request-into-testing"],
)
def test_the_testing_skeleton_passes_off_a_release_ref(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _plant_notes(mirror, _testing_skeleton)
    result = _run(mirror, **context)
    assert result.returncode == 0, result.stderr


@RELEASE_REFS
def test_a_release_ref_refuses_the_testing_skeleton(
    tmp_path: Path, context: dict[str, str]
) -> None:
    """Simulated main and tag contexts fail only on the records WP19 writes.

    An unpublished version can carry more than one undated update (0.2.1 gained a
    second one in Round 18), so every undated update is one expected line, the newest
    always among them.
    """
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)
    _plant_notes(mirror, _testing_skeleton)
    updates = json.loads((mirror / NOTES).read_text(encoding="utf-8"))["updates"]
    undated = [(index, update["id"]) for index, update in enumerate(updates) if update["date"] is None]
    assert undated and undated[0][0] == 0
    result = _run(mirror, **context)
    assert result.returncode == 1
    failures = [line for line in result.stderr.splitlines() if line.startswith("  - ")]
    assert failures == [
        f"  - {NOTES}: on a release ref the notes must have status 'released', found "
        "'testing'; the frozen release preparation sets it",
        f"  - {NOTES}: on a release ref the notes need the release date (YYYY-MM-DD), "
        "found None",
        *(
            f"  - {NOTES}: updates[{index}] ({update_id!r}) is undated; on a release ref "
            "every update carries its date"
            for index, update_id in undated
        ),
    ], result.stderr


@RELEASE_REFS
def test_a_release_ref_refuses_testing_status_on_dated_notes(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)
    _plant_notes(mirror, _released_with(status="testing"))
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert "the notes must have status 'released', found 'testing'" in result.stderr
    assert "need the release date" not in result.stderr
    assert "is undated" not in result.stderr


@RELEASE_REFS
def test_a_release_ref_refuses_a_date_that_differs_from_the_changelog_heading(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)
    _plant_notes(mirror, _released_with(date="2026-01-02"))
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert (
        f"{NOTES}: the notes date 2026-01-02 does not match the dated CHANGELOG.md heading "
        f"for '{VERSION}' ({_heading_date()})"
    ) in result.stderr


@RELEASE_REFS
@pytest.mark.parametrize("date", [None, "", "2026-02-30", "26-11-25"])
def test_a_release_ref_refuses_released_notes_without_a_real_date(
    tmp_path: Path, context: dict[str, str], date: str | None
) -> None:
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)
    _plant_notes(mirror, _released_with(date=date))
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert f"{NOTES}: on a release ref the notes need the release date" in result.stderr


@RELEASE_REFS
def test_a_release_ref_refuses_any_undated_update(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)

    def undated_last(notes: dict) -> None:
        _with_an_earlier_update(notes)
        _released(notes)
        notes["updates"][-1]["date"] = None

    _plant_notes(mirror, undated_last)
    updates = json.loads((mirror / NOTES).read_text(encoding="utf-8"))["updates"]
    assert len(updates) > 1, "the undated update is not the newest one"
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert f"updates[{len(updates) - 1}] ({updates[-1]['id']!r}) is undated" in result.stderr
    assert "updates[0]" not in result.stderr


@RELEASE_REFS
def test_a_release_ref_keeps_the_dates_earlier_updates_already_had(
    tmp_path: Path, context: dict[str, str]
) -> None:
    """Only the release date must match the heading; an earlier update keeps its own date."""
    mirror = _mirror(tmp_path)
    _empty_unreleased(mirror)

    def earlier_last(notes: dict) -> None:
        _with_an_earlier_update(notes)
        _released(notes)
        notes["updates"][-1]["date"] = "2000-01-03"

    _plant_notes(mirror, earlier_last)
    updates = json.loads((mirror / NOTES).read_text(encoding="utf-8"))["updates"]
    assert len(updates) > 1 and updates[-1]["date"] != _heading_date()
    result = _run(mirror, **context)
    assert result.returncode == 0, result.stderr


def test_the_frozen_preparation_dates_only_the_undated_updates() -> None:
    """channels.md tells the release preparation to date the undated updates, not all."""
    channels = (ROOT / "docs" / "releases" / "channels.md").read_text(encoding="utf-8")
    step = re.search(
        r"^3\. set `docs/releases/notes/X\.Y\.Z\.json`.*?(?=^4\. )",
        channels,
        re.MULTILINE | re.DOTALL,
    )
    assert step is not None, "the frozen preparation lost its notes step"
    text = " ".join(step.group(0).split())
    assert "same date on the release and on every update" not in text
    assert "give that date to each update that has none yet" in text
    assert "updates that already have a date keep it" in text


@EVERY_REF
def test_every_ref_requires_the_notes_of_the_current_version(
    tmp_path: Path, context: dict[str, str]
) -> None:
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    (mirror / NOTES).unlink()
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert (
        f"{NOTES}: missing the curated release notes for '{VERSION}' that "
        "scripts/build_release_notes.py reads"
    ) in result.stderr


@EVERY_REF
@pytest.mark.parametrize(
    ("change", "failure"),
    [
        (
            lambda notes: notes.update(version="9.9.9"),
            f"names version '9.9.9'; the file name and VERSION are '{VERSION}'",
        ),
        (lambda notes: notes.pop("version"), "names version None"),
        (lambda notes: notes.update(schema=2), "schema must be 1, found 2"),
        (lambda notes: notes.update(schema=True), "schema must be 1, found True"),
        (lambda notes: notes.update(schema="1"), "schema must be 1, found '1'"),
        (
            lambda notes: notes.update(status="draft"),
            "status must be one of ['released', 'testing'], found 'draft'",
        ),
    ],
    ids=["other-version", "no-version", "schema-2", "schema-true", "schema-string", "unknown-status"],
)
def test_every_ref_refuses_notes_that_do_not_name_this_release(
    tmp_path: Path, context: dict[str, str], change, failure: str
) -> None:
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    _plant_notes(mirror, change)
    result = _run(mirror, **context)
    assert result.returncode == 1
    assert f"{NOTES}: {failure}" in result.stderr


@pytest.mark.parametrize(
    ("text", "failure"),
    [("{not json", "not valid JSON"), ('["a list"]', "must be a JSON object")],
    ids=["broken-json", "not-an-object"],
)
def test_unreadable_notes_fail_on_every_ref(tmp_path: Path, text: str, failure: str) -> None:
    mirror = _mirror(tmp_path)
    _release_ready(mirror)
    (mirror / NOTES).write_text(text, encoding="utf-8")
    for context in ({}, MAIN):
        result = _run(mirror, **context)
        assert result.returncode == 1
        assert f"{NOTES}: {failure}" in result.stderr
        # An unreadable file is reported once, not once more for each release rule.
        assert "on a release ref the notes" not in result.stderr


@pytest.mark.parametrize(
    "dockerfile", ["backend/Dockerfile", "webui/Dockerfile", "updater/Dockerfile"]
)
def test_every_shipping_dockerfile_keeps_the_license_label(
    tmp_path: Path, dockerfile: str
) -> None:
    mirror = _mirror(tmp_path)
    planted = _materialize(mirror, dockerfile)
    source = planted.read_text(encoding="utf-8")
    label = 'org.opencontainers.image.licenses="Apache-2.0"'
    assert source.count(label) == 1
    planted.write_text(source.replace(label, 'org.opencontainers.image.vendor="x"'), encoding="utf-8")
    result = _run(mirror)
    assert result.returncode == 1
    assert f"{dockerfile}: missing license label" in result.stderr


def test_the_plan_builder_admits_the_next_minor_line() -> None:
    source = (ROOT / "scripts" / "build_upgrade_plan.py").read_text(encoding="utf-8")
    assert 'parser.add_argument("--max-version-exclusive", default="0.3.0")' in source
    assert 'parser.add_argument("--min-version", default="0.1.1")' in source


def test_dependabot_follows_the_promotion_direction() -> None:
    """D13: every block targets Testing; the Python base image keeps its 3.11 line."""
    config = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8"))
    updates = config["updates"]
    assert len(updates) == 4
    assert all(update["target-branch"] == "Testing" for update in updates)
    python_ignore = {
        "dependency-name": "python",
        "update-types": ["version-update:semver-major", "version-update:semver-minor"],
    }
    for update in updates:
        if update["package-ecosystem"] == "docker" and update["directory"] in {"/backend", "/webui"}:
            assert python_ignore in update.get("ignore", []), update["directory"]


def test_the_forward_ported_action_pins_match_main() -> None:
    """D13: the four main-only Dependabot bumps, with the same commit pins."""
    workflows = {
        name: (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
        for name in ("ci.yml", "docs.yml")
    }
    expected = {
        "actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5.0.0": 1,
        "actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d # v6.0.0": 1,
        "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1": 3,
        "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e # v7.0.0": 1,
    }
    joined = "\n".join(workflows.values())
    for pin, count in expected.items():
        assert joined.count(pin) == count, pin
    for retired in (
        "actions/upload-pages-artifact@7b1f4a764d45c48632c6b24a0339c27f5614fb0b",
        "actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b",
        "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
        "actions/setup-go@924ae3a1cded613372ab5595356fb5720e22ba16",
    ):
        assert retired not in joined, retired


def test_the_repository_identity_is_the_new_name_everywhere_it_is_a_default() -> None:
    """D2: every live default names ARYDESTROYER/Kavach-AgenticSOC."""
    new = "ARYDESTROYER/Kavach-AgenticSOC"
    assert f'required("UPDATE_TRUSTED_REPOSITORY", "{new}")' in (
        ROOT / "updater" / "agentic_soc_updater" / "__main__.py"
    ).read_text(encoding="utf-8")
    assert f"--env UPDATE_TRUSTED_REPOSITORY={new} " in (
        ROOT / ".github" / "workflows" / "ci.yml"
    ).read_text(encoding="utf-8")
    assert f"AGENTIC_SOC_UPDATE_REPOSITORY={new}\n" in (ROOT / ".env.example").read_text(
        encoding="utf-8"
    )
    mkdocs = (ROOT / "mkdocs.yml").read_text(encoding="utf-8")
    assert '"https://arydestroyer.github.io/Kavach-AgenticSOC/"' in mkdocs
    assert '"https://arydestroyer.github.io/Kavach-AgenticSOC/stable/"' in mkdocs
    assert f"repo_url: https://github.com/{new}\n" in mkdocs
    assert f"repo_name: {new}\n" in mkdocs
    for template in sorted((ROOT / ".github" / "ISSUE_TEMPLATE").glob("*.yml")):
        assert "Agentic-Kibana" not in template.read_text(encoding="utf-8"), template.name
    # The frozen Compose base is byte-identical, so it still names the former default.
    base = (ROOT / "deploy" / "docker-compose.agnostic.yml").read_text(encoding="utf-8")
    assert "${AGENTIC_SOC_UPDATE_REPOSITORY:-ARYDESTROYER/Agentic-Kibana}" in base


def test_the_backend_package_declares_apache_2() -> None:
    data = tomllib.loads((ROOT / "backend" / "pyproject.toml").read_text(encoding="utf-8"))
    assert data["project"]["license"] == "Apache-2.0"
    assert data["project"]["version"] == VERSION


def _legacy_doc_lines() -> tuple[str, ...]:
    spec = importlib.util.spec_from_file_location(
        "build_docs_bundle_for_guards", ROOT / "scripts" / "build_docs_bundle.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return tuple(module.legacy_lines(".".join(VERSION.split(".")[:2])))


def _operator_docs() -> list[Path]:
    """Operator documents that describe the running release in the present tense.

    Release records (``docs/releases/``) name each line on purpose, and the research
    folders are history, so neither is scanned.
    """
    pages = [ROOT / name for name in ("README.md", "INSTALL.md", "DEPLOY.md", "COMPATIBILITY.md")]
    for page in sorted((ROOT / "docs").rglob("*.md")):
        relative = page.relative_to(ROOT / "docs").parts
        if relative[0] in {"releases", "research"}:
            continue
        pages.append(page)
    return pages


#: The Help Center screenshot's alt text describes the image as captured; it changes
#: with the image (the screenshot refresh), not with the version move.
_SCREENSHOT_MARKER = "help-center.webp"


def test_no_operator_doc_calls_an_earlier_line_the_current_one() -> None:
    """A version move updates the sentences that name the running line.

    After 0.2.0, "This guide applies to Agentic SOC 0.1" or "Version 0.1 runs one
    backend replica" in the installed Help Center reads as though the guide described
    an older release. An earlier line may still be named as history: "the 0.1 line",
    a version such as "0.1.12" or "0.1.x", an address such as "/docs/0.1/", and the
    glossary row "**0.1**".
    """
    legacy = _legacy_doc_lines()
    assert legacy, "a 0.2 or later tree has an earlier documentation line"
    offenders: list[str] = []
    for line in legacy:
        pattern = re.compile(
            rf"(?<![\w./*-]){re.escape(line)}(?!\.?\d|\.x)(?![/%\w×])(?! line)"
        )
        for page in _operator_docs():
            for number, text in enumerate(page.read_text(encoding="utf-8").splitlines(), 1):
                if _SCREENSHOT_MARKER in text:
                    continue
                if pattern.search(text):
                    offenders.append(f"{page.relative_to(ROOT)}:{number}: {text.strip()[:120]}")
    assert not offenders, "\n".join(offenders)


#: Sentences outside the release records that name the version the source carries, each as a
#: pattern whose one group is that version. A version move updates every one of them; the Round
#: 21 move to 0.2.2 missed these, which kept saying 0.2.1 (integration review REC-4 and, in the
#: second review, V-DOCS-1). Sentences about the current Stable release (such as "Version 0.2.1
#: is Stable only when ...") name the release, not the source, and are not listed.
_HEALTH_EXAMPLE = r'\{"status":"ok","version":"(\d+\.\d+\.\d+)"'
_PROMOTION_TAG = r"Tag the accepted `main` commit `v(\d+\.\d+\.\d+)`"
_PROMOTION_SEMVER = r"Promoting `(\d+\.\d+\.\d+)` from Testing to Stable"
_BADGE_SOURCE_BUILD = r"`v(\d+\.\d+\.\d+) · Testing` for a source build"
_BADGE_THIS_SOURCE = r"`v(\d+\.\d+\.\d+) · Testing` on a build of this source"
#: Ruling I59, NP-DOCS-V3-6: what "this backend" reads in a named version. This backend is the
#: one this source builds, so a version named there is this one; ``INSTALL.md`` said "in 0.2.1"
#: four times on a source that is 0.2.2.
_THIS_BACKEND_READS_IN = r"[Ii]n (\d+\.\d+\.\d+),? this backend reads"
_THIS_BACKEND_READS_ONLY_IN = r"this backend reads (?:Elasticsearch only )?in (\d+\.\d+\.\d+)"
SOURCE_VERSION_SENTENCES: tuple[tuple[str, str], ...] = (
    ("docs/development/index.md", r"feature branch -> Testing -> main \(Stable\) -> v(\d+\.\d+\.\d+)"),
    ("docs/development/index.md", r"Semantic Version \*\*(\d+\.\d+\.\d+)\*\*"),
    ("docs/development/testing.md", r"before application version `v(\d+\.\d+\.\d+)` is tagged"),
    ("docs/development/testing.md", r"the root `VERSION` \(`(\d+\.\d+\.\d+)`\) agrees"),
    ("docs/development/design-system.md", r"Version \*\*(\d+\.\d+\.\d+) does not ship a design-system MCP server"),
    ("docs/development/screenshots.md", r"a source build reads `v(\d+\.\d+\.\d+) · Testing`"),
    ("docs/sources/support-matrix.md", r"live-vendor certification for Agentic SOC `(\d+\.\d+\.\d+)`"),
    ("docs/ENVIRONMENT.md", r"\| `TLSOC_VERSION` \| `(\d+\.\d+\.\d+)` in `\.env\.example`"),
    ("docs/reference/configuration.md", r"must match the code's Semantic Version \(`(\d+\.\d+\.\d+)`\)"),
    ("docs/reference/configuration.md", r"its Stable promotion are application `(\d+\.\d+\.\d+)`"),
    ("docs/reference/api.md", r"the public HTTP surface in application version \*\*(\d+\.\d+\.\d+)\*\*"),
    ("docs/reference/api.md", r"Stable promotion both remain `(\d+\.\d+\.\d+)`"),
    ("docs/reference/compatibility.md", r"This matrix describes application \*\*(\d+\.\d+\.\d+)\*\*"),
    ("docs/reference/compatibility.md", r"packages/images use `(\d+\.\d+\.\d+)`"),
    ("docs/reference/compatibility.md", r"currently uses Semantic Version `(\d+\.\d+\.\d+)`"),
    ("docs/operations/deployment.md", r"Backend and web images use the machine version `(\d+\.\d+\.\d+)`"),
    ("docs/operations/deployment.md", r"the accepted `main`/`v(\d+\.\d+\.\d+)` build must explicitly"),
    ("docs/operations/deployment.md", r"preserves the same `(\d+\.\d+\.\d+)` version identity"),
    ("docs/concepts/terminology.md", r"\| \*\*(\d+\.\d+\.\d+)\*\* \| SemVer version of this source"),
    # Ruling I54, V2-DOCS-1: the candidate promotion sentences name the version this source
    # promotes, which the shape scan did not catch while they said 0.2.1.
    ("docs/operations/upgrades.md", _PROMOTION_TAG),
    ("docs/operations/upgrades.md", _PROMOTION_SEMVER),
    # Ruling I54, V2-DOCS-3: the root guides' release badge examples for a build of this source.
    ("INSTALL.md", _BADGE_SOURCE_BUILD),
    ("README.md", _BADGE_THIS_SOURCE),
    ("docs/TROUBLESHOOTING.md", _HEALTH_EXAMPLE),
    ("docs/RUNBOOK.md", _HEALTH_EXAMPLE),
    ("docs/USAGE.md", _HEALTH_EXAMPLE),
)

#: The shapes those sentences take. A page outside the release records, the research folders
#: and the hand-off that states a version in one of these shapes states the version of the
#: source it documents, so a sentence written in one later, on any page, is held to
#: ``VERSION`` too, not only the sentences listed above.
SOURCE_VERSION_SHAPES: tuple[str, ...] = (
    _HEALTH_EXAMPLE,
    r"application (?:version )?\*\*(\d+\.\d+\.\d+)\*\*",
    r"(?:are|is) application `(\d+\.\d+\.\d+)`",
    r"Semantic Version \(?[`*]+(\d+\.\d+\.\d+)",
    r"machine version `(\d+\.\d+\.\d+)`",
    r"source build reads `v(\d+\.\d+\.\d+) · Testing`",
    r"packages/images use `(\d+\.\d+\.\d+)`",
    r"both remain `(\d+\.\d+\.\d+)`",
    _PROMOTION_TAG,
    _PROMOTION_SEMVER,
    _BADGE_SOURCE_BUILD,
    _BADGE_THIS_SOURCE,
    _THIS_BACKEND_READS_IN,
    _THIS_BACKEND_READS_ONLY_IN,
)


@pytest.mark.parametrize(("page", "pattern"), SOURCE_VERSION_SENTENCES)
def test_the_pages_that_name_the_source_version_name_this_one(page: str, pattern: str) -> None:
    text = (ROOT / page).read_text(encoding="utf-8")
    found = re.findall(pattern, re.sub(r"\s+", " ", text))
    assert found, f"{page}: the sentence {pattern!r} is gone; update this guard with it"
    assert set(found) == {VERSION}, f"{page}: names {sorted(set(found))}, the source is {VERSION}"


def test_no_page_states_another_version_as_the_source_version() -> None:
    """Every sentence in a shape of ``SOURCE_VERSION_SHAPES``, on any page under ``docs/``
    but the release records, the research folders and the hand-off, names ``VERSION``."""
    offenders: list[str] = []
    for page in sorted((ROOT / "docs").rglob("*.md")):
        relative = page.relative_to(ROOT / "docs")
        if relative.parts[0] in {"releases", "research"} or relative.as_posix() == "HANDOFF.md":
            continue
        flat = re.sub(r"\s+", " ", page.read_text(encoding="utf-8"))
        for shape in SOURCE_VERSION_SHAPES:
            for match in re.finditer(shape, flat):
                if match.group(1) != VERSION:
                    offenders.append(f"docs/{relative.as_posix()}: {match.group(0)!r}")
    assert not offenders, f"these name a version other than the source's {VERSION}:\n" + "\n".join(offenders)


#: The guides at the repository root that an operator reads (not the records: the Journal, the
#: CHANGELOG, the ROADMAP and AGENTS keep history in their own words).
ROOT_OPERATOR_PAGES: tuple[str, ...] = (
    "README.md", "INSTALL.md", "DEPLOY.md", "COMPATIBILITY.md", "DEMO.md", "CONTRIBUTING.md", "SECURITY.md",
)


def test_no_root_guide_states_another_version_as_the_source_version() -> None:
    """Ruling I54, V2-DOCS-3: the shape scan holds the root guides too, so the release badge
    example for a source build in ``INSTALL.md`` and ``README.md`` names ``VERSION``."""
    offenders: list[str] = []
    for name in ROOT_OPERATOR_PAGES:
        flat = re.sub(r"\s+", " ", (ROOT / name).read_text(encoding="utf-8"))
        for shape in SOURCE_VERSION_SHAPES:
            for match in re.finditer(shape, flat):
                if match.group(1) != VERSION:
                    offenders.append(f"{name}: {match.group(0)!r}")
    assert not offenders, f"these name a version other than the source's {VERSION}:\n" + "\n".join(offenders)


def test_the_install_guide_dates_the_not_read_cards_as_the_limitation_does() -> None:
    """Ruling I59, NP-DOCS-V3-6: the connector step of ``INSTALL.md`` says the OpenSearch and
    Wazuh indexer cards read **Not read by this backend yet** since the release the known
    limitation gives (the Console's ``NOT_READ_YET_TITLE``, ``key-guides/read-support.ts``). It
    said this backend reads Elasticsearch only "in 0.2.1, so their cards read" it, a card 0.2.1
    never showed."""
    title = re.search(
        r"NOT_READ_YET_TITLE = '([^']+)'",
        (ROOT / "webui/src/soc/key-guides/read-support.ts").read_text(encoding="utf-8"),
    ).group(1)
    limitations = re.sub(r"\s+", " ", (ROOT / "docs/releases/known-limitations.md").read_text(encoding="utf-8"))
    since = re.findall(r"Since (\d+\.\d+\.\d+) the connector catalogue and the connection form say so", limitations)
    assert len(since) == 1, "the known limitation that dates the not-read cards is gone; update this guard"
    rows = [line for line in (ROOT / "INSTALL.md").read_text(encoding="utf-8").splitlines() if f"**{title}**" in line]
    assert len(rows) == 1, rows
    assert f"this backend reads Elasticsearch only; since {since[0]} their cards say so, **{title}**" in rows[0]


def _install_yaml_blocks() -> list[str]:
    """The fenced YAML blocks of ``INSTALL.md``, each dedented to its own left edge."""
    import textwrap

    text = (ROOT / "INSTALL.md").read_text(encoding="utf-8")
    return [textwrap.dedent(body) for body in re.findall(r"^ *```ya?ml\n(.*?)^ *```$", text, re.MULTILINE | re.DOTALL)]


def _compose(name: str) -> dict:
    return yaml.safe_load((ROOT / "deploy" / name).read_text(encoding="utf-8"))


def _version_default(value: str) -> str | None:
    match = re.search(r"\$\{TLSOC_VERSION:-([^}]+)\}", value)
    return match.group(1) if match else None


def test_the_install_guide_compose_excerpts_match_the_compose_files_they_quote() -> None:
    """Ruling I54, V2-DOCS-3: Path D's Console service is the reference stack's ``tlsoc-webui``
    (``deploy/docker-compose.agnostic.yml``) adapted to the merged layout of
    ``deploy/docker-compose.tlsoc.yml``, so its version defaults are that file's (the backend it
    runs beside) and every other value is the reference service's; the authentication lines it
    adds to the backend are the reference stack's, line for line. The excerpt said 0.2.1 while
    the merged layout's file says 0.2.2."""
    blocks = _install_yaml_blocks()
    webui_blocks = [yaml.safe_load(b) for b in blocks if b.startswith("tlsoc-webui:")]
    assert len(webui_blocks) == 1, "Path D's Console service excerpt is gone; update this guard with it"
    excerpt = webui_blocks[0]["tlsoc-webui"]
    reference = _compose("docker-compose.agnostic.yml")["services"]["tlsoc-webui"]
    merged = _compose("docker-compose.tlsoc.yml")["services"]["tlsoc-backend"]

    merged_defaults = {_version_default(merged["build"]["args"]["TLSOC_VERSION"]), _version_default(merged["image"])}
    assert merged_defaults == {VERSION}
    assert _version_default(excerpt["build"]["args"]["TLSOC_VERSION"]) == VERSION
    assert _version_default(excerpt["image"]) == VERSION
    assert excerpt["build"]["dockerfile"] == reference["build"]["dockerfile"]
    assert excerpt["build"]["context"] == merged["build"]["context"].rsplit("/backend", 1)[0]
    assert set(excerpt["build"]["args"]) == set(reference["build"]["args"])
    for key, value in reference["build"]["args"].items():
        if key != "TLSOC_VERSION":
            assert excerpt["build"]["args"][key] == value, key
    assert excerpt["image"].split(":", 1)[0] == reference["image"].split(":", 1)[0]
    for key in ("container_name", "restart", "ports"):
        assert excerpt[key] == reference[key], key
    assert list(excerpt["depends_on"]) == list(reference["depends_on"])

    auth_blocks = [b for b in blocks if b.lstrip().startswith("- AUTH_ENABLED=")]
    assert len(auth_blocks) == 1, "Path D's authentication lines are gone; update this guard with them"
    reference_env = set(_compose("docker-compose.agnostic.yml")["services"]["tlsoc-backend"]["environment"])
    for line in yaml.safe_load(auth_blocks[0]):
        assert line in reference_env, line


def test_path_d_says_to_keep_the_console_version_equal_to_the_backend_one() -> None:
    """Ruling I60, NP-DOCS-V2-1: Path D's step 1 checks out a release tag, while the Console
    excerpt of step 6 defaults ``TLSOC_VERSION`` to this source's version, and Path D runs plain
    ``docker compose``, which sets no ``TLSOC_VERSION``; a reader who copies both builds a Console
    stamped with another version than the backend beside it. The paragraph right after the
    excerpt says to keep the excerpt's two defaults equal to the ``tlsoc-backend`` default of the
    checkout's ``deploy/docker-compose.tlsoc.yml``, which has one to read."""
    text = (ROOT / "INSTALL.md").read_text(encoding="utf-8")
    assert re.search(r"git -C agentic-kibana checkout v\d+\.\d+\.\d+", text), "step 1 no longer checks out a tag"
    match = re.search(
        r"^ *```ya?ml\n *tlsoc-webui:\n(.*?)^ *```$\n(.*?)^\d+\. ", text, re.MULTILINE | re.DOTALL
    )
    assert match, "Path D's Console service excerpt is gone; update this guard with it"
    excerpt, after = match.group(1), re.sub(r"\s+", " ", match.group(2)).strip()
    assert len(re.findall(r"\$\{TLSOC_VERSION:-[^}]+\}", excerpt)) == 2
    sentences = [sentence for sentence in re.split(r"(?<=\.)\s", after) if "`TLSOC_VERSION`" in sentence]
    assert len(sentences) == 1, after
    for phrase in (
        "Keep this block's two `TLSOC_VERSION` defaults equal to the `tlsoc-backend` default",
        "in the checkout's `agentic-kibana/deploy/docker-compose.tlsoc.yml`",
    ):
        assert phrase in sentences[0], phrase
    merged = _compose("docker-compose.tlsoc.yml")["services"]["tlsoc-backend"]
    assert _version_default(merged["build"]["args"]["TLSOC_VERSION"]) == _version_default(merged["image"])
    assert _version_default(merged["image"]) is not None


def test_the_terminology_page_names_the_source_version_and_the_current_release() -> None:
    """The glossary row for ``VERSION`` names it as this source's version, and no other row
    calls a version the current artifact version (second review, V-DOCS-1)."""
    rows = [
        line for line in (ROOT / "docs" / "concepts" / "terminology.md").read_text(encoding="utf-8").splitlines()
        if re.match(r"^\| \*\*\d+\.\d+\.\d+\*\* \|", line)
    ]
    source_rows = [line for line in rows if "SemVer version of this source" in line]
    assert len(source_rows) == 1 and source_rows[0].startswith(f"| **{VERSION}** |"), source_rows
    assert not [line for line in rows if "Current SemVer artifact version" in line]


def test_the_environment_reference_gives_the_real_image_version_defaults() -> None:
    """The ``TLSOC_VERSION`` row states what ``.env.example`` and both Compose files default to."""
    env_example = (ROOT / ".env.example").read_text(encoding="utf-8")
    env_value = re.search(r"^TLSOC_VERSION=(\S+)$", env_example, re.MULTILINE)
    assert env_value and env_value.group(1) == VERSION
    legacy = (ROOT / "deploy" / "docker-compose.tlsoc.yml").read_text(encoding="utf-8")
    agnostic = (ROOT / "deploy" / "docker-compose.agnostic.yml").read_text(encoding="utf-8")
    assert set(re.findall(r"\$\{TLSOC_VERSION:-([^}]+)\}", legacy)) == {VERSION}
    assert set(re.findall(r"\$\{TLSOC_VERSION:-([^}]+)\}", agnostic)) == {"source"}
    row = next(
        line for line in (ROOT / "docs" / "ENVIRONMENT.md").read_text(encoding="utf-8").splitlines()
        if line.startswith("| `TLSOC_VERSION` |")
    )
    assert f"`{VERSION}` in `.env.example` and the legacy ELK Compose file" in row
    assert "`source` when unset in the agnostic Compose" in row


def test_the_upgrade_page_describes_this_build_first() -> None:
    """``operations/upgrades.md`` names this build's version and opens its per-version sections
    with it (integration review CON-3: it still described 0.2.1 after the move to 0.2.2)."""
    text = (ROOT / "docs" / "operations" / "upgrades.md").read_text(encoding="utf-8")
    flat = re.sub(r"\s+", " ", text)
    assert f"This build (version `{VERSION}`," in flat
    headings = re.findall(r"^### Changes made for (\d+\.\d+\.\d+)$", text, re.MULTILINE)
    assert headings and headings[0] == VERSION, headings
