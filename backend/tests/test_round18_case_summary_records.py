"""Round 18 records: the case Summary redrawn as a visual incident overview (package SUM).

Each check reads a code fact first, then the record that states it, so the Help Center and
the repository docs keep saying what the Console does:

- the triage read's ``related`` field (case store only, at most five) is in the API
  reference;
- the Summary's own read is the case's events behind ``sources:read``, never the threat
  context, and the UI standard says so;
- the kinds of number the Summary may show are the ones its layout test allows, and the
  UI standard lists them;
- the inspector's Signal no longer has a factor disclosure (D3), and no page sends a reader
  to it;
- the compact case header keeps a visible word on the primary action and one overflow
  menu, and the UI standard says so;
- the Help Center pages no longer name the Round 17 modules the Summary replaced.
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
UI_STANDARD = DOCS / "development" / "ui-standard.md"
API = DOCS / "reference" / "api.md"

# The pages that describe the Summary to a reader (the published release history and the
# version-scoped known limitations are left as they shipped).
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
]

# What those pages may no longer say: the Round 17 modules the Situation band, Response,
# Attack chain, Activity, Scope and Related cases replaced, and the retired disclosure.
RETIRED = (
    "Next step** module",
    "Next step module",
    "Summary's Decision",
    "Summary's **Decision",
    "Summary Decision",
    "Summary's Timeline",
    "the Context and the Timeline",
    "five-row Timeline",
    "Show risk factors",
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _flat(path: Path) -> str:
    return " ".join(_read(path).split())


def test_the_api_reference_names_the_triage_related_field():
    route = _read(REPO_ROOT / "backend" / "app" / "api" / "routes_triage.py")
    assert '"related": await _related_cases(state.cases, case)' in route
    assert "TRIAGE_RELATED_MAX = 5" in route
    for token in ("correlated", "same_entity", "same_rule"):
        assert f'"{token}"' in route, token
    section = _read(API)
    section = section[section.index("## Explained numbers"):]
    section = " ".join(section[:section.index("\n## ", 5)].split())
    assert "`related` (Round 18): at most five other cases from the case store" in section
    assert "`correlated`, `same_entity` and `same_rule`" in section
    assert "no enrichment provider, no log read, no model call, and nothing stored" in section


def test_the_summary_reads_the_events_only_with_sources_read_and_never_the_threat_context():
    hook = _read(SUMMARY / "useSummaryEvents.ts")
    assert "getCaseEvents" in hook
    panel = _read(SUMMARY / "SummaryPanel.tsx")
    case_detail = _read(PAGES / "CaseDetail.tsx")
    assert "canReadEvents={hasPermission('sources', 'read') && hasPermission('cases', 'read')}" in case_detail
    for path in SUMMARY.glob("*.ts*"):
        assert "threat-context" not in _read(path).replace("'threat-context'", ""), path.name
        assert "threatContext(" not in _read(path), path.name
    assert "useSummaryEvents" in panel
    text = _flat(UI_STANDARD)
    assert "(`/api/cases/{id}/events?limit=50`, one coalesced audit row) only for a viewer who holds `sources:read`" in text
    assert "never the threat context (which can call enrichment providers)" in text


def test_the_ui_standard_lists_the_kinds_of_number_the_summary_allows():
    layout = _read(SUMMARY / "__tests__" / "SummaryPanel.layout.test.tsx")
    allowed = re.search(r"AS_RECORDED = new Set\(\[([^\]]*)\]\)", layout)
    assert allowed, "the layout test names the allowed kinds"
    kinds = re.findall(r"'([a-z]+)'", allowed.group(1))
    assert kinds == ["count", "time", "span", "id", "quoted", "policy", "mirror"]
    text = _flat(UI_STANDARD)
    listed = "`data-summary-value`: " + ", ".join(f"`{k}`" for k in kinds[:-1]) + f", `{kinds[-1]}`"
    assert listed in text
    assert "or sits inside an explain trigger" in text


def test_the_inspector_signal_has_no_factor_disclosure():
    signal = _read(PAGES / "casedetail" / "SignalProfile.tsx")
    assert "RiskFactorProfile" not in signal
    assert "Show risk factors" not in signal
    text = _flat(UI_STANDARD)
    assert "the inspector's Signal keeps its digest and has no factor disclosure since Round 18" in text


def test_the_compact_case_header_keeps_a_word_and_one_overflow_menu():
    case_detail = _read(PAGES / "CaseDetail.tsx")
    assert "export const PRIMARY_SHORT_LABEL" in case_detail
    assert 'data-case-compact-probe=""' in case_detail
    assert 'data-testid="case-action-copy-link"' in case_detail
    meta = _read(PAGES / "casedetail" / "CaseHeaderMeta.tsx")
    assert "export function useNameGivesWay(" in meta
    text = _flat(UI_STANDARD)
    assert "the primary action keeps a short visible word" in text
    assert "the header has one overflow menu: More options hides and Take action holds the case link" in text
    assert "a name that would show cut is hidden" in text


def _prose(path: Path) -> str:
    """The page without its image alt texts: an alt text describes the capture as it is,
    and the docs screenshots are recaptured by a records package, not by this one."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", _read(path))
    text = re.sub(r'alt="[^"]*"', "", text)
    return " ".join(text.split())


def test_the_help_center_no_longer_names_the_replaced_modules():
    for page in SUMMARY_PAGES:
        text = _prose(page)
        assert "Summary" in text, page.name
        for retired in RETIRED:
            assert retired not in text, (page.name, retired)
