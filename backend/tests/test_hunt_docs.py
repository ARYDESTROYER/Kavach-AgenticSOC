"""The daily event review's Help Center pages agree with the product (Round 20 integration
review: DOC-7, DOC-8, the SEC-2 ruling and CX-12, then the verifier's NP-1, NP-2 and NP-5).

Each check reads the code that decides the behaviour and the sentences that describe it, so a
change to either without the other fails here: Run now's grants, who sees the Suppressions
list, lead triage's place outside the events share of the budget, and the zone the Standup
line names. Nothing here needs a server or the network.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REVIEW = ROOT / "docs" / "analyst" / "daily-event-review.md"
PERMISSIONS = ROOT / "docs" / "reference" / "permissions.md"
CONFIGURATION = ROOT / "docs" / "reference" / "configuration.md"
API = ROOT / "docs" / "reference" / "api.md"
ROUTES = ROOT / "backend" / "app" / "api" / "routes_hunts.py"
ENGINE = ROOT / "backend" / "app" / "engine"
LEADS_TAB = ROOT / "webui" / "src" / "soc" / "hunts" / "LeadsTab.tsx"
STANDUP = ROOT / "webui" / "src" / "soc" / "pages" / "Standup.tsx"


def _flat(text: str) -> str:
    """The text with every run of whitespace read as one space (the pages wrap at 94)."""
    return " ".join(text.split())


def _section(text: str, heading: str) -> str:
    start = text.index(heading)
    nxt = text.find("\n## ", start + len(heading))
    return text[start:] if nxt < 0 else text[start:nxt]


def _route_signature(source: str, name: str) -> str:
    match = re.search(rf"async def {name}\((.*?)\)\s*(?:->[^:]*)?:", source, re.DOTALL)
    assert match, f"{name} not found in routes_hunts.py"
    return match.group(1)


def test_run_now_needs_sources_read_wherever_its_grants_are_listed() -> None:
    """DOC-7: POST /api/hunts/runs also requires sources:read, and every table says so."""
    routes = ROUTES.read_text(encoding="utf-8")
    assert re.search(r'_SOURCES\s*=\s*require_permission\("sources",\s*"read"\)', routes)
    assert "_SOURCES" in _route_signature(routes, "run_now")

    permissions = PERMISSIONS.read_text(encoding="utf-8")
    run_row = next(line for line in permissions.splitlines() if line.startswith("| `hunts:run` |"))
    assert "**Run now** (also `sources:read`)" in run_row

    review = REVIEW.read_text(encoding="utf-8")
    table = _section(review, "## Who can do what")
    run_now = [line for line in table.splitlines() if line.startswith("| Run now")]
    assert run_now, "the Who can do what table has no Run now row"
    assert all("`hunts:run`" in line and "`sources:read`" in line for line in run_now)

    api = API.read_text(encoding="utf-8")
    runs_row = next(line for line in api.splitlines() if line.startswith("| `POST /runs` |"))
    assert "`hunts:run`, `sources:read`" in runs_row


def test_every_reader_sees_the_suppressions_list_and_only_remove_needs_manage() -> None:
    """DOC-8: the Leads tab draws the list for every hunts:read viewer; Remove needs manage."""
    tab = LEADS_TAB.read_text(encoding="utf-8")
    assert "<Suppressions demo={demo} canManage={grants.suppress} />" in tab
    routes = ROUTES.read_text(encoding="utf-8")
    listing = re.search(r'@router\.get\("/suppressions".*?\n(async def .*?) -> ', routes, re.DOTALL)
    assert listing, "GET /api/hunts/suppressions not found"
    assert "Depends(_READ)" in listing.group(1) and "_MANAGE" not in listing.group(1)

    review = _flat(REVIEW.read_text(encoding="utf-8"))
    assert "Holders of `hunts:manage` see the **Suppressions**" not in review
    assert (
        "The **Suppressions** list below the table shows every active suppression; holders of "
        "`hunts:manage` can remove one." in review
    )


def test_lead_triage_is_said_to_sit_outside_the_events_share() -> None:
    """The SEC-2 ruling: like runbook trials, lead triage has its own spend guard and is
    outside budget.events_share (a routing control). The page says so, and no hunt module
    reads the share, so the sentence stays true."""
    for path in sorted(ENGINE.glob("hunt_*.py")):
        assert "events_share" not in path.read_text(encoding="utf-8"), path.name

    triage = _flat(_section(REVIEW.read_text(encoding="utf-8"), "## Lead triage by the investigator"))
    assert "outside the events share of the budget (`budget.events_share`)" in triage
    assert "Like runbook trials, lead triage follows this spend guard of its own" in triage


def test_the_standup_line_names_the_reviews_zone_as_the_page_quotes_it() -> None:
    """CX-12: the Console's Standup line ends the reviewed date with the review's zone, and the
    Help Center quotes it that way."""
    standup = STANDUP.read_text(encoding="utf-8")
    assert "const zone = r.zone ? ` (${r.zone})` : '';" in standup
    assert "Daily event review of ${day}${zone}:" in standup

    notices = _flat(_section(REVIEW.read_text(encoding="utf-8"), "## Notices, the Standup and Jobs"))
    quoted = re.search(r'\*\*Standup\*\*: "(Daily event review of [^"]+)"', notices)
    assert quoted, "the Standup line is not quoted"
    assert re.match(r"Daily event review of \d{1,2} \w{3} \d{4} \([A-Za-z_]+(?:/[A-Za-z_]+)*\): ", quoted.group(1))


def test_lead_triage_is_said_to_show_five_samples_of_the_whole_re_read() -> None:
    """NP-2: lead triage keeps every re-read event in the lead's cluster and shows the
    investigator five of them as sample rows (render_cluster's earliest members); the page says
    so rather than that the investigator gets five events."""
    triage = (ENGINE / "hunt_triage.py").read_text(encoding="utf-8")
    assert "investigator.max_sample_events = SAMPLE_ROWS" in triage
    assert "[:SAMPLE_ROWS]" not in triage
    section = _flat(_section(REVIEW.read_text(encoding="utf-8"), "## Lead triage by the investigator"))
    assert "newest five" not in section
    assert ("(one read, up to 50 events) and tells the investigator how many there are, over what "
            "time and of which kinds, with the earliest five as sample rows" in section)


def test_a_second_promote_is_refused_and_investigate_investigates_the_open_case() -> None:
    """NP-1: while a lead's case is open, Promote answers 409 hunt_lead_already_promoted, and
    Investigate skips the promotion and starts an investigation of that case (202). The page
    says both, never that a second Investigate is refused."""
    routes = ROUTES.read_text(encoding="utf-8")
    checks = re.search(r"async def _promote_checks\(.*?(?=\n@router)", routes, re.DOTALL)
    assert checks and "hunt_lead_already_promoted" in checks.group(0)
    investigate = re.search(r"async def investigate_lead\(.*?(?=\n# -{20})", routes, re.DOTALL)
    assert investigate, "investigate_lead not found in routes_hunts.py"
    body = investigate.group(0)
    assert re.search(r"case = await hunt_leads\.promoted_case\(state, ref\)\s+done = None\s+"
                     r"if case is None:\s+actor, assignee = await _promote_checks", body)
    assert "reserve_manual_run" in body

    promote = _flat(_section(REVIEW.read_text(encoding="utf-8"), "## Grade, Promote, Investigate, Mark benign"))
    assert "a second Promote or Investigate" not in promote
    assert ('While the lead\'s case is open, a second Promote, even at the same moment from another '
            'console, answers "This lead is already case 1042.", and Investigate starts an AI '
            "investigation of that case instead" in promote)


def test_the_daily_event_review_settings_wrap_at_the_page_width() -> None:
    """NP-5: the configuration page's Daily event review section wraps its prose like the rest
    of the page (tables and code blocks keep their own lines)."""
    text = CONFIGURATION.read_text(encoding="utf-8")
    start = text.index("\n### Daily event review\n")
    end = min(i for i in (text.find("\n## ", start + 1), text.find("\n### ", start + 1)) if i > 0)
    long_lines: list[str] = []
    in_code = False
    for line in text[start:end].splitlines():
        if line.startswith("```"):
            in_code = not in_code
            continue
        if not in_code and not line.startswith("|") and len(line) > 100:
            long_lines.append(line)
    assert long_lines == []
