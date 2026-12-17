"""The daily event review's Help Center pages agree with the product (Round 20 integration
review: DOC-7, DOC-8, the SEC-2 ruling and CX-12).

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
