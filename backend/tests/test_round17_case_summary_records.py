"""Round 17 records: the case Summary tab replaces the Brief.

Each check reads a code fact first, then the record that states it, so the Help Center and
the repository docs keep saying what the Console does:

- CaseDetail labels its first tab, ``value="overview"``, "Summary" on Alt+1, and the tab
  list is unchanged;
- the Help Center pages name the Summary and no longer send a reader to the Brief (the
  published release history is left as it shipped);
- the module order the Summary renders is the order the Case Manager page's tab table
  gives (Round 18 redrew the modules; the order check follows them);
- the UI standard states the one-home rule (as Round 18 amended it) and that only the
  Summary draws panels;
- the triage read's MITRE field is in the API reference.
"""
from __future__ import annotations

import re
from pathlib import Path

import app

REPO_ROOT = Path(app.__file__).resolve().parents[2]
DOCS = REPO_ROOT / "docs"
WEBUI = REPO_ROOT / "webui" / "src"
PAGES = WEBUI / "soc" / "pages"
SUMMARY = PAGES / "casedetail" / "summary"
CASE_MANAGER_MD = DOCS / "analyst" / "case-manager.md"
UI_STANDARD = DOCS / "development" / "ui-standard.md"
API = DOCS / "reference" / "api.md"

# The pages that described the Brief in 0.2.0 and describe the Summary now.
SUMMARY_PAGES = [
    DOCS / "analyst" / "case-manager.md",
    DOCS / "analyst" / "cases.md",
    DOCS / "analyst" / "investigation.md",
    DOCS / "getting-started" / "quickstart.md",
    DOCS / "getting-started" / "first-case.md",
    DOCS / "getting-started" / "demo.md",
    DOCS / "concepts" / "deterministic-decisions.md",
    DOCS / "intelligence" / "runbooks.md",
    DOCS / "USAGE.md",
    DOCS / "development" / "testing.md",
    DOCS / "development" / "ui-standard.md",
    DOCS / "releases" / "known-limitations.md",
    REPO_ROOT / "README.md",
]

# What a page may no longer say (the published history files are not in the list above):
# the Brief, and the Brief's lanes, which the Summary's modules replaced (Round 17 review).
RETIRED = ("Brief tab", "the Brief's", "Brief, Evidence", "Decision lane", "People lane", "Assessment lane", "four lanes")

# Round 18 (the visual Summary) replaced Next step, Decision, Detection, Context and
# Timeline with these; the Situation band opens the grid.
MODULE_TITLES = {
    "situation": "Situation",
    "ai-summary": "AI summary",
    "response": "Response",
    "attack-chain": "Attack chain",
    "activity": "Activity",
    "scope": "Scope",
    "related": "Related cases",
}


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _flat(path: Path) -> str:
    return " ".join(_read(path).split())


def _module_order() -> list[str]:
    model = _read(SUMMARY / "model.ts")
    order = model[model.index("SUMMARY_MODULE_ORDER = ["):]
    return re.findall(r"'([a-z-]+)'", order[:order.index("]")])


def test_case_detail_labels_the_first_tab_summary_on_alt_1():
    case_detail = _read(PAGES / "CaseDetail.tsx")
    tabs_list = case_detail[case_detail.index("<TabsList"):case_detail.index("</TabsList>")]
    trigger = tabs_list[tabs_list.index('value="overview"'):]
    trigger = trigger[:trigger.index("TabsTrigger>")]
    assert 'aria-keyshortcuts="Alt+1"' in trigger
    assert "Summary" in trigger and "Brief" not in trigger
    assert "Brief" not in case_detail
    tabs = _read(WEBUI / "soc" / "case-tabs.ts")
    assert "export const CASE_TABS = ['overview', 'evidence', 'investigation', 'runbook', 'collab', 'chat'] as const;" in tabs
    assert "export const CASE_TAB_ALIASES: Readonly<Record<string, CaseTab>> = { summary: 'overview' };" in tabs


def test_the_help_center_names_the_summary_and_never_the_brief():
    for page in SUMMARY_PAGES:
        text = _flat(page)
        assert "Summary" in text, page.name
        for retired in RETIRED:
            assert retired not in text, (page.name, retired)


def test_the_case_manager_table_gives_the_module_order_the_summary_renders():
    order = _module_order()
    assert order == list(MODULE_TITLES)
    row = next(line for line in _read(CASE_MANAGER_MD).splitlines() if line.startswith("| Summary | Alt+1 |"))
    positions = [row.index(f"**{MODULE_TITLES[mid]}**") for mid in order]
    assert positions == sorted(positions), positions
    # Each module renders the title the table names (the band names itself "Situation").
    sources = "".join(_read(f) for f in SUMMARY.glob("*.tsx"))
    for mid, title in MODULE_TITLES.items():
        assert f'"{title}"' in sources or f"'{title}'" in sources, mid


def test_the_ui_standard_states_the_narrowed_one_home_rule():
    text = _flat(UI_STANDARD)
    assert "Every tab body except the Summary is flat" in text
    # The rule that holds (Round 17 review, amended in Round 18): no current header value
    # repeated as a value, the Summary drawing the instrument behind it, and what happened
    # as an event on the Activity's case clock.
    assert (
        "no tab repeats the header meta strip's current values (severity, risk, the AI verdict "
        "and confidence, owner, SLA, and the current status or outcome) as values" in text
    )
    assert "the Summary's Situation band draws the instrument behind them (Round 18)" in text
    assert "Summary's Activity clock marks a decision, an acknowledgement or a close" in text
    for page in (CASE_MANAGER_MD, DOCS / "USAGE.md", REPO_ROOT / "CHANGELOG.md"):
        flat = _flat(page)
        assert "never repeats the header's verdict" not in flat, page.name
        assert "Summary never repeats the verdict" not in flat, page.name
    assert "The inspector is a digest beside the tabs, so a tab may name what it lists" in text
    assert "is the one case tab drawn as modules" in text
    assert "`@container/summary`" in text
    assert "`tab=summary`" in text


def test_the_api_reference_names_the_triage_mitre_field():
    route = _read(REPO_ROOT / "backend" / "app" / "api" / "routes_triage.py")
    assert '"mitre": techniques[:TRIAGE_MITRE_MAX]' in route
    assert "TRIAGE_MITRE_MAX = 8" in route
    section = _read(API)
    section = section[section.index("## Explained numbers"):]
    section = " ".join(section[:section.index("\n## ", 5)].split())
    assert "`mitre` and `mitre_total` (Round 17)" in section
    assert "at most eight" in section
    assert "calls no enrichment provider and writes nothing" in section
