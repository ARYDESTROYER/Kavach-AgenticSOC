"""Round 21 integration review: Help Center pages held to the code they describe.

Each case pairs a Help Center page with the constant or behaviour it states, so a page that
falls behind the code fails here rather than in front of an operator:

* CON-2: ``intelligence/runbooks.md`` documents ``pattern:`` rule entries with the bounds
  ``engine/runbook_model.py`` validates and ``engine/runbook_match.py`` matches, its examples
  are valid patterns that match what the page says, its startup log sentence says what
  ``engine/runbook_select.scan_legacy_pattern_ids`` counts, and ``reference/api.md`` names the
  validation warnings ``engine/runbook_catalog.py`` returns.
* CON-4, EXP-3, REC-2 (ruling I4, reworded under rulings I104 and I105): now that
  ``config.RUNBOOK_SELECTION_AVAILABLE_MODES`` holds Rules, Weighted score and AI picks,
  ``intelligence/runbooks.md`` and ``reference/configuration.md`` state the trial-ending save and
  the Demo session sentence without the "once another method can be chosen" qualifier, say that
  Settings shows no method field under Rules, and name the fields by the labels the Console gives
  them and the methods ``fieldsFor`` shows each under; and every public page that says Weighted
  score and AI picks can be chosen also says the G1 rule that let them through was set after the
  second set of test cases was read (ruling I105).
* SEC-1, REC-5: ``getting-started/tours.md`` and ``USAGE.md`` say what a tour saves (the
  finished tours, audited; the offer's showings and its switch, saved without an audit row, as
  ``api/routes_prefs._AUDITED_MISC_KEYS`` and the Console's tour host decide) and that a page a
  tour opens reads what it always reads (the triage tour opens a case, which reads its events
  for a viewer who can read sources, and the Search logs tour opens Logs), never that a tour
  reads no log source, and name each tour as the Console does.
* CON-3: ``operations/upgrades.md`` has a 0.2.2 section that names what the code changed for an
  upgrading operator (the ``selection_facts`` property of ``es/indices.CASES_MAPPING``, the
  key-gated abuse.ch trio, the poll bound, push severity read once, the Teams format, the
  selection block) and a rollback note for it.
* NP-DOCS-V1-2 and NP-DOCS-V1-3 (rulings I54 and I59): the root guides and the documentation
  pages say only what the pull connector manifests say (OpenSearch and the Wazuh indexer are
  registered and not read yet), and the compatibility page counts the enrichment providers.
  NP-DOCS-V4-3 (ruling I76): the read-claim guard also reads pull and pulled as verbs, the verb
  fetch in its forms and supported outside backticks. NP-DOCS-V6-2 and NP-DOCS-V6-3 (ruling I82):
  a broad denial counts only when its clause names, refers back to or contrasts Elasticsearch
  with a connector this backend cannot read, and the natural denials of the verbs it reads count.
* NP-DOCS-V2-3 (ruling I62): the README's admission gates say what event routing does by
  default, and its Console stage says both chats share one chat engine.
* NP-DOCS-V4-1 and NP-DOCS-V4-2 (rulings I74 and I75): the troubleshooting, runbook and usage
  pages say ``store_type`` names the state store wherever they read it, and that
  ``GET /api/setup/status``'s ``es_connected`` answers true from the in-memory stand-in when no
  Elasticsearch key is set. NP-DOCS-V6-1 (ruling I81): the runbook row, the compatibility page's
  state backend row and the comment on ``Secrets.es_store_enabled`` say that a store that cannot
  be reached does not fall back and name the three cases that do run on the in-memory store.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.api.routes_case_events import EVENTS_VIEW_ACTION
from app.api.routes_prefs import _AUDITED_MISC_KEYS
from app.config import RUNBOOK_SELECTION_AVAILABLE_MODES
from app.engine.runbook_catalog import (
    SHARED_RULE_WARNINGS_MAX,
    WARNING_DUPLICATES_BUILTIN,
    WARNING_SHARED_RULE,
)
from app.engine.runbook_match import RULE_PATTERN_VALUE_MAX_CHARS, glob_match, split_rule_entries
from app.engine.runbook_model import (
    RULE_PATTERN_MAX_CHARS,
    RULE_PATTERN_MAX_STARS,
    RULE_PATTERN_MIN_ALNUM,
    RULE_PATTERN_PREFIX,
    RULE_PATTERNS_MAX,
    rule_pattern_valid,
)
from app.engine.runbook_select import scan_legacy_pattern_ids
from app.enrichment.providers.abusech import (
    MalwareBazaarProvider,
    ThreatFoxProvider,
    URLhausProvider,
)
from app.es.indices import CASES_MAPPING
from app.models import TOURS_AUTO_PREF_KEY, TOURS_OFFER_PREF_KEY, TOURS_SEEN_PREF_KEY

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


def test_the_pattern_section_says_what_the_startup_log_counts(caplog) -> None:
    """The startup scan counts the patterns outside the bounds; a valid pattern past the
    twentieth is dropped by the matcher without being counted, so the page says both (second
    review, V-DOCS-2: the page said the log counts every pattern that never matches)."""
    valid = [f"{RULE_PATTERN_PREFIX}*rule{i:02d}*" for i in range(RULE_PATTERNS_MAX + 5)]
    entry = SimpleNamespace(
        id="rb-patterns", version=2,
        definition=SimpleNamespace(applies_when=SimpleNamespace(rule_ids=[*valid, f"{RULE_PATTERN_PREFIX}*"])),
    )
    with caplog.at_level(logging.WARNING, logger="tlsoc.engine.runbook_select"):
        assert scan_legacy_pattern_ids([entry]) == [("rb-patterns", 2)]
    counts = [r.getMessage() for r in caplog.records if "never match" in r.getMessage()]
    assert counts == [f"Runbook rb-patterns version 2: 1 of its {RULE_PATTERN_PREFIX} entries are not valid rule name patterns and never match"]
    _, patterns = split_rule_entries(entry.definition.applies_when.rule_ids)
    assert len(patterns) == RULE_PATTERNS_MAX
    section = _flat(_section(_page(RUNBOOKS), "### Rule name patterns"))
    assert "how many of its patterns never match" not in section
    assert f"matching reads only its first {RULE_PATTERNS_MAX} patterns within these bounds" in section
    assert "and how many of its patterns fall outside these bounds" in section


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


# --------------------------------------------------------------------------- #
# CON-4, EXP-3, REC-2 (ruling I4): the selection method sentences this release cannot reach
# --------------------------------------------------------------------------- #
CONFIGURATION = "reference/configuration.md"
METHOD_WORDS = ROOT / "webui" / "src" / "soc" / "runbooks" / "selection" / "method-words.ts"
#: The qualifier ruling I4 put before every sentence about changing the method while Rules was
#: the only method; with three methods to choose from (ruling I104) no page keeps it.
ONCE_ANOTHER = "Once a method other than the one in use can be chosen"
#: Phrases that describe a change of method, which a save can make now (ruling I104).
METHOD_CHANGE_PHRASES = (
    "ends the running trials",
    "ends the running runbook trials",
    "lasts for the Demo session",
    "held in the Demo session",
)


def _paragraphs(text: str) -> list[str]:
    return [_flat(p).strip() for p in re.split(r"\n\s*\n", text) if p.strip()]


def _console_label(constant: str) -> str:
    source = METHOD_WORDS.read_text(encoding="utf-8")
    match = re.search(rf"export const {constant} = \{{\s*label: '([^']+)'", source)
    assert match, f"{constant} not found in {METHOD_WORDS.name}"
    return match.group(1)


def _unqualified(paragraphs: list[str]) -> None:
    """Every sentence about a change of method states it plainly: a save can change the method
    now, so none keeps ruling I4's qualifier and none says Rules is the only method."""
    hits = 0
    for paragraph in paragraphs:
        assert ONCE_ANOTHER not in paragraph, paragraph[:200]
        assert "Rules is the only method" not in paragraph, paragraph[:200]
        hits += sum(1 for phrase in METHOD_CHANGE_PHRASES if phrase in paragraph)
    assert hits, "no sentence about a change of method was found"


#: How the pages name each method a person can choose (``RUNBOOK_SELECTION_AVAILABLE_MODES``).
METHOD_PAGE_NAMES = {"rules": "Rules", "scored": "Weighted score", "ai_shortlist": "AI picks from a shortlist"}
#: The sentence ending every public page that says Weighted score and AI picks can be chosen
#: carries (ruling I105): the G1 rule that let them through came after the holdout was read.
G1_RULE_TIMING = "after the second set of test cases was read"
#: The public pages that say which methods can be chosen (ruling I105).
CHOOSABLE_PAGES = (
    "intelligence/runbooks.md",
    "administration/settings.md",
    "reference/configuration.md",
    "reference/api.md",
    "USAGE.md",
    "operations/upgrades.md",
    "operations/troubleshooting.md",
    "releases/known-limitations.md",
    "releases/0.2.2.md",
    "releases/0.2.md",
    "releases/notes/0.2.2.json",
)


def test_this_release_offers_rules_weighted_score_and_ai_picks() -> None:
    """The pages below are written for Rules, Weighted score and AI picks from a shortlist, with
    Similar description held back (rulings I104 and I105). When the list changes, reword them
    and change these cases with them."""
    assert RUNBOOK_SELECTION_AVAILABLE_MODES == ("rules", "scored", "ai_shortlist")


def test_the_runbooks_page_states_every_change_of_method() -> None:
    section = _section(_page(RUNBOOKS), "### Selection methods")
    _unqualified(_paragraphs(section))
    flat = _flat(section)
    assert "with the values on the page before you save them" not in flat
    assert "Saving a different method ends the running trials recorded under another method" in flat
    assert "In Demo Mode the method you choose lasts for the Demo session and changes nothing stored" in flat
    names = [METHOD_PAGE_NAMES[m] for m in RUNBOOK_SELECTION_AVAILABLE_MODES]
    assert f"You can choose {names[0]}, {names[1]} or {names[2]}." in flat
    assert "Similar description is built but cannot be chosen" in flat
    assert "not by the margin set before testing" in flat
    assert G1_RULE_TIMING in flat


def test_the_runbooks_page_says_settings_shows_no_method_field_under_rules() -> None:
    flat = _flat(_section(_page(RUNBOOKS), "### Selection methods"))
    assert "so under Rules it shows none of them" in flat
    assert "while Rules is the only method" not in flat
    for constant in ("FIELD_MIN_SCORE", "FIELD_SOURCE_TECHNIQUES"):
        assert f"**{_console_label(constant)}**" in flat


def test_the_runbooks_page_says_when_ai_picks_asks_the_model() -> None:
    """NP-G1-V3-2: with Ask the AI only on close calls off, AI picks asks the model whenever two
    or more runbooks are on the shortlist, even when code is confident, so the page names that
    switch where it says no model is called, in the words of its Console help."""
    flat = _flat(_section(_page(RUNBOOKS), "### Selection methods"))
    label = _console_label("FIELD_AI_CLOSE_CALLS")
    assert f"when code is confident no model is called, unless **{label}** is off" in flat
    off = "whenever two or more runbooks are on the shortlist"
    assert off in flat
    assert off in METHOD_WORDS.read_text(encoding="utf-8"), "the Console help no longer says when the AI is asked"
    assert "on close calls only" not in flat


@pytest.mark.parametrize("relative", CHOOSABLE_PAGES)
def test_each_page_that_offers_the_other_methods_says_when_the_g1_rule_was_set(relative: str) -> None:
    """Ruling I105: a page that says Weighted score and AI picks can be chosen also says the G1
    rule that let them through was set after the second set of test cases was read, and none
    still says Rules is the only method or that the other three are held back for a misleading
    pick."""
    flat = _flat(_page(relative))
    assert "Weighted score" in flat and "AI picks" in flat, relative
    assert G1_RULE_TIMING in flat, relative
    for stale in ("only method you can choose", "Rules is the only way a runbook is chosen",
                  "the only method available in this release", "would have misled it",
                  "While Rules is the only method"):
        assert stale not in flat, f"{relative}: {stale}"


SELECTION_CONFIG = ROOT / "webui" / "src" / "soc" / "runbooks" / "selection" / "config.ts"
#: How the Selection methods section names each method in its brackets.
METHOD_SHORT_NAMES = {"scored": "Weighted score", "similar": "Similar description", "ai_shortlist": "AI picks"}
#: How the section names each conditional field of ``fieldsFor``.
FIELD_PHRASES = {
    "minScore": "**Least score to guide the agent**",
    "similar": "the similarity fields",
    "ai": "the shortlist fields",
    "sourceTechniques": "**Use techniques the source reports**",
}


def _fields_for() -> dict[str, str]:
    """Each conditional field of ``fieldsFor`` in ``selection/config.ts``, with the methods it
    shows under as the page names them."""
    source = SELECTION_CONFIG.read_text(encoding="utf-8")
    body = re.search(r"export function fieldsFor\(.*?\{.*?return \{(.*?)\};", source, re.S)
    assert body, "fieldsFor not found"
    out: dict[str, str] = {}
    for key, expr in re.findall(r"(\w+): (mode [^,]+),", body.group(1)):
        if expr == "mode !== 'rules'":
            out[key] = "every method but Rules"
            continue
        modes = re.findall(r"mode === '(\w+)'", expr)
        assert modes and " || ".join(f"mode === '{m}'" for m in modes) == expr, expr
        out[key] = " and ".join(METHOD_SHORT_NAMES[m] for m in modes)
    assert set(out) == set(FIELD_PHRASES), out
    return out


def test_the_runbooks_page_names_the_methods_each_field_shows_under() -> None:
    """The brackets after each method field name the methods Settings shows it under (second
    review, V-DOCS-2: the similarity fields also show under AI picks)."""
    flat = _flat(_section(_page(RUNBOOKS), "### Selection methods"))
    for key, methods in _fields_for().items():
        phrase = FIELD_PHRASES[key]
        match = re.search(re.escape(phrase) + r" \(([^)]+)\)", flat)
        assert match, f"{phrase} has no bracket of methods"
        assert match.group(1) == methods, f"{phrase}: the page says ({match.group(1)}), Settings shows it under {methods}"


def test_the_configuration_page_states_every_change_of_method() -> None:
    page = _page(CONFIGURATION)
    start = page.index("**How a runbook is chosen** (`runbooks.selection`")
    end = page.index("**Runbook trials** (`runbooks.trial`")
    paragraphs = _paragraphs(page[start:end])
    _unqualified(paragraphs)
    flat = " ".join(paragraphs)
    assert "no write changes `mode`, so none ends a trial" not in flat
    assert "Settings shows a key's field only under a method that uses it" in flat
    assert "Saving a different `mode` ends the running runbook trials recorded under another method" in flat
    assert G1_RULE_TIMING in flat
    row = next(line for line in page.splitlines() if line.startswith("| `mode` |"))
    for mode in RUNBOOK_SELECTION_AVAILABLE_MODES:
        assert f"`{mode}`" in row.split("is built but not available")[0], mode
    assert "`similar` (Similar description) is built but not available in this release" in row


# --------------------------------------------------------------------------- #
# SEC-1, REC-5: what a tour saves and what the pages it opens read
# --------------------------------------------------------------------------- #
TOURS = "getting-started/tours.md"
USAGE = ROOT / "docs" / "USAGE.md"
TOURS_SRC = ROOT / "webui" / "src" / "soc" / "tours"
TOUR_KEYS = (TOURS_SEEN_PREF_KEY, TOURS_OFFER_PREF_KEY, TOURS_AUTO_PREF_KEY)


def _usage_tours() -> str:
    return _flat(_section(USAGE.read_text(encoding="utf-8"), "### Guided tours"))


def test_the_console_saves_the_offer_and_the_backend_does_not_audit_it() -> None:
    """The behaviour the two pages describe: the tour host counts the offer down on each
    showing, the offer's buttons clear it, and only finishing a tour is audited."""
    host = (TOURS_SRC / "TourHost.tsx").read_text(encoding="utf-8")
    toast = (TOURS_SRC / "OfferToast.tsx").read_text(encoding="utf-8")
    assert f"patch({{ {TOURS_OFFER_PREF_KEY}:" in host
    assert f"patchMisc({{ {TOURS_OFFER_PREF_KEY}: null, {TOURS_AUTO_PREF_KEY}: false }})" in toast
    assert TOURS_SEEN_PREF_KEY in _AUDITED_MISC_KEYS
    assert TOURS_OFFER_PREF_KEY not in _AUDITED_MISC_KEYS
    assert TOURS_AUTO_PREF_KEY not in _AUDITED_MISC_KEYS


def test_the_tours_page_says_the_offer_is_saved_without_an_audit_row() -> None:
    section = _flat(_section(_page(TOURS), "## What a tour records"))
    assert "showings are not recorded" not in section
    assert "The offer to new accounts is saved to your account too, without an audit row" in section
    assert "Starting, pausing and closing early are not saved" in section


def test_the_usage_guide_names_every_tour_key_and_whether_it_is_audited() -> None:
    usage = _usage_tours()
    for key in TOUR_KEYS:
        assert f"`misc.{key}`" in usage, key
    audited = [k for k in TOUR_KEYS if k in _AUDITED_MISC_KEYS]
    unaudited = [k for k in TOUR_KEYS if k not in _AUDITED_MISC_KEYS]
    assert audited == [TOURS_SEEN_PREF_KEY]
    assert f"writes `misc.{TOURS_SEEN_PREF_KEY}` through `PUT /api/prefs/user`, audited" in usage
    named = " and its switch ".join(f"(`misc.{k}`)" for k in unaudited)
    assert f"{named} are saved the same way without an audit row" in usage


def test_no_page_says_a_tour_reads_no_log_source() -> None:
    for text in (_flat(_page(TOURS)), _usage_tours()):
        assert "reads a log source" not in text
        assert "A tour calls no model and sends no query of its own" in text


CASE_DETAIL = ROOT / "webui" / "src" / "soc" / "pages" / "CaseDetail.tsx"


def _logs_tour_title() -> str:
    catalog = json.loads((TOURS_SRC / "catalog.json").read_text(encoding="utf-8"))
    tours = catalog["tours"] if isinstance(catalog, dict) else catalog
    titles = [t["title"] for t in tours if t.get("page") == "logs"]
    assert len(titles) == 1, titles
    return titles[0]


def test_the_pages_say_what_the_pages_a_tour_opens_read() -> None:
    """The triage tour's queue step opens a case (``opensCase``), whose Summary reads the
    case's events only for a viewer who can read sources, and the tour whose page is Logs is
    the one the Console calls Search logs; both pages load as they always do, so the Help
    Center says what they read (second review: it called it the Logs tour and left out the
    sources condition)."""
    triage = (TOURS_SRC / "defs" / "case-manager.ts").read_text(encoding="utf-8")
    assert "opensCase: true" in triage
    assert "canReadEvents={hasPermission('sources', 'read') && hasPermission('cases', 'read')}" in (
        CASE_DETAIL.read_text(encoding="utf-8")
    )
    title = _logs_tour_title()
    assert title == "Search logs"
    section = _flat(_section(_page(TOURS), "## What a tour records"))
    assert "if you can read sources, the case then reads its own events from its source" in section
    assert f"The **{title}** tour opens **Logs**, which runs its opening search" in section
    usage = _usage_tours()
    assert (
        "which, for a viewer with `sources:read`, reads its own events from its source "
        f"(a coalesced `{EVENTS_VIEW_ACTION}` audit row)"
    ) in usage
    assert f"the **{title}** tour opens Logs, which runs its opening search" in usage
    for text in (section, usage):
        assert "the Logs tour" not in text


# --------------------------------------------------------------------------- #
# CON-3: the upgrade page's 0.2.2 section and its rollback note
# --------------------------------------------------------------------------- #
UPGRADES = "operations/upgrades.md"


def test_the_upgrade_page_names_the_cases_property_the_mapping_adds() -> None:
    assert CASES_MAPPING["properties"]["selection_facts"] == {"type": "object", "enabled": False}
    section = _flat(_section(_page(UPGRADES), "### Changes made for 0.2.2"))
    assert "`selection_facts`, an object stored and never indexed" in section
    assert "`deploy/mappings/tlsoc-agent-cases.template.json` matches" in section
    template = (ROOT / "deploy" / "mappings" / "tlsoc-agent-cases.template.json").read_text(encoding="utf-8")
    assert '"selection_facts"' in template


def test_the_upgrade_page_says_the_abusech_trio_needs_its_key() -> None:
    for provider in (URLhausProvider, ThreatFoxProvider, MalwareBazaarProvider):
        manifest = provider.manifest()
        assert manifest.keyless is False
        assert [f.key for f in manifest.secret_fields] == ["abusech_auth_key"]
    section = _flat(_section(_page(UPGRADES), "### Changes made for 0.2.2"))
    assert "**abuse.ch lookups need a key.**" in section
    assert "`TLSOC_ABUSECH_AUTH_KEY`" in section
    env_example = (ROOT / ".env.example").read_text(encoding="utf-8")
    assert "TLSOC_ABUSECH_AUTH_KEY" in env_example


def test_the_upgrade_page_lists_the_other_changes_an_operator_meets() -> None:
    section = _flat(_section(_page(UPGRADES), "### Changes made for 0.2.2"))
    for phrase in (
        "**A poll reads up to the moment it starts.**",
        "**Held-back event investigations start again on PostgreSQL.**",
        "**A push source's severity ladder maximum is applied once.**",
        "**A pushed record without a readable time is dated.**",
        "**OpenSearch and Wazuh say they cannot be read yet.**",
        "**Teams channels keep their format.**",
        "**How a runbook is chosen.**",
        "(../intelligence/runbooks.md#rule-name-patterns)",
    ):
        assert phrase in section, phrase


def test_the_upgrade_page_has_a_rollback_note_for_0_2_2() -> None:
    section = _flat(_section(_page(UPGRADES), "### Rolling back from 0.2.2"))
    assert "`scripts/rollback_previous_release.json`" in section
    assert "drops its selection facts" in section
    assert "keeps the `runbooks.selection` block" in section
    assert "compares a `pattern:` rule as a literal" in section
    assert "`payload_format`" in section


# --------------------------------------------------------------------------- #
# V2-DOCS-2 (ruling I54): the pull connectors this backend reads
# --------------------------------------------------------------------------- #
COMPATIBILITY = "reference/compatibility.md"
#: The name the compatibility page gives each pull connector.
_PULL_NAMES = {"elasticsearch": "Elasticsearch", "opensearch": "OpenSearch", "wazuh": "Wazuh Indexer"}
_COUNT_WORDS = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five"}


def _pull_manifests() -> list:
    from app.connectors.registry import get_registry

    registry = get_registry()
    return [m for m in registry.manifests() if registry.is_pull(m.source_type)]


def test_the_compatibility_page_says_which_pull_connectors_this_backend_reads() -> None:
    """``reference/compatibility.md`` says what the connector manifests say: every registered
    pull connector is listed, the ones whose ``read_support`` is ``supported`` as read and the
    ones marked ``not_yet`` (OpenSearch and the Wazuh indexer, ``connectors/opensearch.py`` and
    ``connectors/wazuh.py``) as registered but not read yet, and no sentence says a deployment
    can read one this backend cannot. It used to say version 0.2 implements three pull
    connectors and that a PostgreSQL deployment can read Elasticsearch, OpenSearch and Wazuh."""
    manifests = _pull_manifests()
    by_support: dict[str, set[str]] = {}
    for m in manifests:
        by_support.setdefault(m.read_support, set()).add(m.source_type.value)
    assert set(_PULL_NAMES) == {m.source_type.value for m in manifests}, "a pull connector the page does not name"
    assert by_support.get("not_yet"), "every pull connector reads now: the page's not-yet lines must go"

    text = _page(COMPATIBILITY)
    section = _flat(_section(text, "## Telemetry sources"))
    read = by_support.get("supported", set())
    assert (f"Version 0.2 registers {_COUNT_WORDS[len(manifests)]} pull connectors, and this backend "
            f"reads {_COUNT_WORDS[len(read)]} of them:") in section
    for source_type in sorted(read):
        assert f"- {_PULL_NAMES[source_type]}, which it reads" in section, source_type
    for source_type in sorted(by_support["not_yet"]):
        assert f"- {_PULL_NAMES[source_type]}, registered but not read yet" in section, source_type
    assert "`read_support` `not_yet`" in section
    flat = _flat(text)
    assert "implements three pull connectors" not in flat
    for source_type in sorted(by_support["not_yet"]):
        name = _PULL_NAMES[source_type].split()[0]
        for sentence in re.split(r"(?<=[.;:])\s", flat):
            if re.search(r"\bcan (?:also )?read\b", sentence):
                assert name not in sentence, sentence


# --------------------------------------------------------------------------- #
# NP-DOCS-V1-2 (rulings I54 and I59): no read claim beyond the manifests
# --------------------------------------------------------------------------- #
#: Pages left out of the read-claim scan: the research notes, What's new (generated from the
#: notes of published releases), the hand-off record, and the design notes that tell how the
#: connectors came to be. The release pages of other versions are left out too (see below).
_READ_CLAIM_SKIPPED = re.compile(
    r"^docs/(?:research/|releases/whats-new\.md$|HANDOFF\.md$|AGNOSTIC_ARCHITECTURE\.md$"
    r"|ROADMAP_RESEARCH\.md$|VIGIL_STUDY\.md$)"
)
_RELEASE_PAGE = re.compile(r"^docs/releases/(\d+\.\d+(?:\.\d+)?)\.md$")


def _read_claim_pages() -> list[Path]:
    """The pages held to the pull connector manifests: the root guides and every documentation
    page an operator reads for this release, with the release pages of this version and its
    line only (the others record what earlier releases said). Ruling I54 held the compatibility
    page and the README; ruling I59 added the rest, among them ``DEPLOY.md``,
    ``docs/ENVIRONMENT.md`` and ``docs/concepts/architecture.md``, which still said OpenSearch
    and the Wazuh indexer are read, and NP-DOCS-V3-5 added ``SECURITY.md`` (whose diagram listed
    them as pull sources) and ``CONTRIBUTING.md``."""
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    current = {version, ".".join(version.split(".")[:2])}
    pages = [ROOT / name for name in ("README.md", "DEPLOY.md", "INSTALL.md", "COMPATIBILITY.md", "DEMO.md",
                                      "SECURITY.md", "CONTRIBUTING.md")]
    for path in sorted(DOCS.rglob("*.md")):
        relative = path.relative_to(ROOT).as_posix()
        release = _RELEASE_PAGE.match(relative)
        if _READ_CLAIM_SKIPPED.match(relative) or (release and release.group(1) not in current):
            continue
        pages.append(path)
    return pages


_NUMBER_WORDS = {word: number for number, word in _COUNT_WORDS.items()}
#: A read verb, never the adjective in "read-only", the noun in "read path" or "read access", or
#: the privilege `read`, and the other ways the pages said a source is read: it is polled,
#: ingested from, consumed, searched, queried or browsed (the verbs, never the nouns "search" and
#: "query"), matched natively, paged through by offset, wired at boot, its search runs in the
#: source itself, its counts cover every matching event, it lists its events, or it works out of
#: the box. Ruling I76 (NP-DOCS-V4-3) adds pull as a verb: "pulls", "pulled" and "pulling" are
#: verbs only, and "pull" is one after "we", "it", "they", "can" or "will" or before "from",
#: never the noun of "a pull source", "the pull connectors", "Pull, read-only key", a diagram's
#: "pull:" label or "under Pull in Browse connectors" ("pull in" is left out for that reason);
#: the verb fetch in its forms, never the noun after "a" or "the" nor the `fetch_by_ids`
#: identifier; and "supported", never in backticks (the `read_support` value) and never after
#: "not", "not yet", "never" or "no longer" ("unsupported" is one word, so never matched).
#: NP-DOCS-V5-3 adds the forms of the verb pull it still missed: "pull" after "you", "and",
#: "then" or "to" ("Connect OpenSearch to pull its alerts"), and "pull" before what it takes
#: ("pull its alerts", "pull OpenSearch alerts"), never the noun before "sources", "connectors",
#: "group", "requests", "ingestion", "windows" or "receivers" ("applies to pull sources", "push
#: and pull connectors"), nor after "a" or "the", nor a "pull log source".
_READ_VERB = re.compile(
    r"(?<!`)\b(?:can (?:also )?read|reads?|reading)\b(?![- ](?:only|path|access|support)\b|`)"
    r"|\bpoll(?:s|ed|ing)?\b|\bingests? from\b|\bconsumes?\b|\bnatively\b"
    r"|\bsearch(?:es|ed)\b|\bquer(?:ies|ied|ying)\b(?! (?:block|DSL|language)s?\b)"
    r"|\bbrows(?:es|ed|ing)\b|\b(?:we|it|they|can|to|will) (?:search|query|browse)\b"
    r"|\bpull(?:s|ed|ing)\b|\bpull from\b"
    r"|\b(?:we|it|they|you|can|will|and|then|to) pull\b"
    r"(?![- ](?:sources?|connectors?|group|requests?|mode|side|ingestion|windows?|receivers?"
    r"|feeds?|cursors?)\b)"
    r"|(?<!\ba )(?<!\bthe )\bpull (?:(?:its|their|the|all|every|new|your|our|any) )?(?:[\w`'-]+ )?"
    r"(?:alerts?|events?|logs?|records?|data|documents?)\b"
    r"(?![- ](?:sources?|connectors?|feeds?|receivers?)\b)"
    r"|(?<!`)(?<!a )(?<!the )\bfetch(?:es|ed|ing)?\b(?!`)"
    r"|(?<!`)(?<!not )(?<!not yet )(?<!never )(?<!longer )\bsupported\b(?!`)"
    r"|\boffset (?:paging|fallback)\b|\bwired at boot\b|\bruns in the source itself\b"
    r"|\bcover every matching\b|\blists? events\b|\bworks? out of the box\b",
    re.IGNORECASE,
)
#: How the pages say a connector is not read, with the denials of the verbs ruling I76 adds
#: ("cannot pull from", "not fetched", "not supported") and, from ruling I82 (NP-DOCS-V6-3), the
#: natural denials of the verbs the guard reads: "does not pull" (or fetch, poll, read), "is not
#: polled" and "isn't read" (or pulled, fetched, polled). Each counts unless its clause names
#: another source and no not-yet connector (NP-DOCS-V5-3).
_NOT_READ = re.compile(
    r"\bnot (?:yet )?read(?:able)?\b|\bcannot (?:be )?read\b"
    r"|\bcannot (?:be )?(?:pull|fetch)(?:ed)?\b|\bnot (?:yet )?(?:pulled|fetched|polled|supported)\b"
    r"|\b(?:does|do) not (?:yet )?(?:pull|fetch|poll|read)\b"
    r"|n't (?:yet )?(?:pull|fetch|poll|read|pulled|fetched|polled|supported)\b",
    re.IGNORECASE,
)
#: The broad denials, which say what is read or that nothing is without naming what they deny
#: ("only" never the one in "read-only"): "never read" (or pulled, fetched, polled), "only
#: Elasticsearch is read" (or supported, polled, searched, pulled, fetched; never "read-only
#: Elasticsearch" nor "not only Elasticsearch"), "Elasticsearch is the only" and "reads
#: Elasticsearch only" (NP-DOCS-V5-3), and ruling I82's "nothing is pulled" (or no data, no
#: events; pulled, fetched, read or polled), "neither is read" and "reads no data". Ruling I82
#: (NP-DOCS-V6-2): one counts only when its clause names a connector this backend cannot read,
#: refers back to one (``_REFERS_BACK``) or contrasts Elasticsearch with one (``contrasts`` in
#: ``_read_claims``), so a denial about something else ("its secrets are never read back") no
#: longer clears a claim beside it.
_BROAD_NOT_READ = re.compile(
    r"\bnever (?:be )?(?:read|pulled|fetched|polled)\b"
    r"|(?<![-\w])(?<!not )only Elasticsearch(?: sources?)? (?:is|are|can be) "
    r"(?:read|supported|polled|searched|pulled|fetched)\b"
    r"|\bElasticsearch is the only\b|\breads Elasticsearch\b[^.;]*(?<!-)\bonly\b"
    r"|\b(?:nothing|no data|no events?) (?:is|are) (?:yet )?(?:pulled|fetched|read|polled)\b"
    r"|\bneither (?:is|are) (?:yet )?(?:read|pulled|fetched|polled)\b"
    r"|\breads? no (?:data|events?)\b",
    re.IGNORECASE,
)
#: The words a clause uses to refer back to a connector named before it (ruling I82).
_REFERS_BACK = re.compile(r"\b(?:it|them|neither|the source)\b", re.IGNORECASE)
#: Where one clause ends and the next begins: a comma, semicolon or colon, a word that opens a
#: contrast ("but", "unlike", "whereas", "while", "except"), or, since ruling I82, the end of a
#: sentence, so a paragraph read whole never makes one clause of two sentences.
_CLAUSE_BREAK = re.compile(r"[,;:]\s|(?<=[.!?])\s|\s(?:but|unlike|whereas|while|except)\s", re.IGNORECASE)


def _other_sources() -> re.Pattern[str]:
    """The names of the sources other than the pull connectors: every source type id (the
    reserved ones such as ``splunk`` and ``qradar`` among them, underscores read as spaces) and
    each name in the display name of a registered receiver, its bracketed note left out ("Splunk
    HEC", "Apache Kafka", "Redpanda", "Google Cloud Pub/Sub"), each a whole word or its plural.
    A denial in a clause that names one of them and no not-yet connector is about that source
    (NP-DOCS-V5-3)."""
    from app.connectors.registry import get_registry
    from app.constants import SourceType

    pull = {m.source_type.value for m in _pull_manifests()} | {"generic", "file"}
    names = {member.value.replace("_", " ") for member in SourceType if member.value not in pull}
    for manifest in get_registry().manifests():
        if manifest.source_type.value not in pull:
            names.update(part.strip() for part in manifest.display_name.split(" (")[0].split(" / "))
    alternatives = "|".join(re.escape(name) for name in sorted(names, key=len, reverse=True))
    return re.compile(rf"\b(?:{alternatives})s?\b", re.IGNORECASE)
#: A not-yet name that also names something else: the Demo's Wazuh Manager source and Wazuh
#: alerts sent by push carry "Wazuh" too, so the word names the indexer connector only beside
#: "indexer", "pull" or another pull connector.
_SHARED_NAMES = {"Wazuh"}
_PULL_CONTEXT = re.compile(r"\bindexer\b|\bpull\b|\bElastic(?:search)?\b|\bOpenSearch\b", re.IGNORECASE)
#: A count of pull connectors that read, such as "Three pull connectors read".
_COUNTED_READ = re.compile(
    r"\b(\d+|one|two|three|four|five) pull connectors? (?:\([^)]*\) )?(?:can (?:also )?)?read\b",
    re.IGNORECASE,
)
#: A list of the pull sources there are, which says they are read with no verb at all: "Pull
#: sources today: Elasticsearch / OpenSearch / Wazuh" (``docs/ENVIRONMENT.md``), "Today's pull
#: connectors are Elasticsearch, OpenSearch, and Wazuh" (``DEPLOY.md``), "Supported pull sources:
#: ...", a diagram's "pull: ... [Elastic/OpenSearch/Wazuh]" (``SECURITY.md`` too), advice to "add
#: that cluster as a pull source", or a list of the connectors "Built (3): Elasticsearch,
#: OpenSearch, Wazuh" (``docs/INGESTION.md``).
_LISTED_AS_READ = re.compile(
    r"\btoday\b.*\bpull\b|\bpull\b.*\btoday\b|\bpull:|\bas a pull source\b"
    r"|\bpull (?:sources?|connectors?)[*_]*:|\bbuilt\b(?!-in)|\bother than\b",
    re.IGNORECASE,
)
#: The source type ids of the not-yet connectors as a page writes them in code.
_NOT_YET_IDS = {"OpenSearch": "`opensearch`", "Wazuh": "`wazuh`"}
#: A name that is another part of the product, not its connector: an administrator account (the
#: credential a page says never to use), the Wazuh dashboard, the Wazuh Manager (the Demo's
#: source) and Wazuh rule levels (a severity ladder).
_PRODUCT_PART = re.compile(
    r"\b(?:OpenSearch|Wazuh)(?:/(?:OpenSearch|Wazuh))? (?:administrator|dashboard|Manager|rule levels?)\b"
)


def _sentences(text: str, *, colon: bool = True) -> list[str]:
    """The sentences of a Markdown page: each paragraph folded and split after ``.``, ``;`` or
    ``:`` (whole sentences, split only where one ends, without ``colon``), and each table row
    and each line of a fenced block on its own, so a table or a diagram never runs into one
    long sentence."""
    out: list[str] = []
    fenced = False
    prose: list[str] = []

    def flush() -> None:
        for block in re.split(r"\n\s*\n", "\n".join(prose)):
            lines = [line for line in block.splitlines() if line.strip()]
            if lines and all(line.lstrip().startswith("|") for line in lines):
                out.extend(lines)
            elif lines:
                out.extend(re.split(r"(?<=[.;:])\s" if colon else r"(?<=[.!?])\s", _flat(block).strip()))
        prose.clear()

    for line in text.splitlines():
        if line.lstrip().startswith("```"):
            flush()
            fenced = not fenced
        elif fenced:
            if line.strip():
                out.append(line)
        else:
            prose.append(line)
    flush()
    return out


_LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+\.)\s")


def _paragraph_units(text: str) -> list[str]:
    """The paragraphs of a Markdown page, folded: each prose paragraph, each list item with its
    continuation lines, each table row, and each fenced block whole, so a claim whose names and
    verb sit in neighbouring sentences ("... connecting Elasticsearch, OpenSearch, or a Wazuh
    indexer. Agentic SOC polls each enabled source ...") is read as one."""
    out: list[str] = []
    fenced: list[str] | None = None
    prose: list[str] = []

    def flush() -> None:
        for block in re.split(r"\n\s*\n", "\n".join(prose)):
            lines = [line for line in block.splitlines() if line.strip()]
            if lines and all(line.lstrip().startswith("|") for line in lines):
                out.extend(lines)
                continue
            unit: list[str] = []
            for line in lines:
                if _LIST_ITEM.match(line) and unit:
                    out.append(_flat("\n".join(unit)).strip())
                    unit = []
                unit.append(line)
            if unit:
                out.append(_flat("\n".join(unit)).strip())
        prose.clear()

    for line in text.splitlines():
        if line.lstrip().startswith("```"):
            if fenced is None:
                flush()
                fenced = []
            else:
                if any(part.strip() for part in fenced):
                    out.append("\n".join(fenced))
                fenced = None
        elif fenced is not None:
            fenced.append(line)
        else:
            prose.append(line)
    flush()
    return out


def _read_claims(text: str) -> list[str]:
    """The sentences of ``text`` that say more pull connectors are read than the manifests mark
    ``supported``: one that names a connector marked ``not_yet`` beside a read verb, or in a list
    of the pull sources there are, and does not say it is not read, or one that counts more pull
    connectors reading than read. Each sentence is read twice: in pieces split at ``.``, ``;``
    and ``:``, and whole, so a claim that runs across a semicolon ("... Wazuh systems remain
    external data sources; Agentic SOC consumes them") is caught too. Then each paragraph (a list
    item, a table row, a fenced block) is read whole: one that names a not-yet connector and has
    a read verb or a list of the pull sources, and says nowhere that it is not read, is a claim
    too, though its names and its verb sit in neighbouring sentences."""
    manifests = _pull_manifests()
    read = sum(1 for m in manifests if m.read_support == "supported")
    not_yet = [_PULL_NAMES[m.source_type.value].split()[0] for m in manifests if m.read_support == "not_yet"]
    other_sources = _other_sources()

    def named(sentence: str) -> bool:
        sentence = _PRODUCT_PART.sub("", sentence)
        return any(
            (name in sentence and (name not in _SHARED_NAMES or _PULL_CONTEXT.search(sentence.replace(name, ""))))
            or _NOT_YET_IDS[name] in sentence
            for name in not_yet
        )

    def denied(text: str) -> bool:
        # A denial counts unless the clause that holds it names another source and no not-yet
        # connector: "OpenSearch is supported, unlike Splunk which is not supported" denies
        # Splunk, not OpenSearch (NP-DOCS-V5-3), while "OpenSearch and Wazuh indexer sources
        # save, but this backend cannot read them yet" denies them. A clause opened by "which",
        # "that" or "who" is read with the clause before it, the one it is about ("unlike QRadar
        # alerts, which are not read yet"). A broad denial counts only when its clause names a
        # not-yet connector, refers back to one, or contrasts Elasticsearch with one (ruling I82).
        breaks = [(m.start(), m.end()) for m in _CLAUSE_BREAK.finditer(text)]
        edges = [0, *(end for _begin, end in breaks)]
        clauses = [
            (edges[i], begin) for i, (begin, _end) in enumerate(breaks)
        ] + [(edges[-1], len(text))]

        def clause_of(match: re.Match[str]) -> tuple[int, int]:
            ends = [end for begin, end in breaks if end <= match.start()]
            start = ends[-1] if ends else 0
            if ends and re.match(r"\s*(?:which|that|who)\b", text[start:], re.IGNORECASE):
                start = ends[-2] if len(ends) > 1 else 0
            stop = min((begin for begin, end in breaks if begin >= match.end()), default=len(text))
            return start, stop

        def contrasts(start: int, stop: int) -> bool:
            # "Only Elasticsearch is supported; OpenSearch and the Wazuh indexer are registered":
            # the clause names Elasticsearch, and no other clause names a not-yet connector beside
            # a read verb of its own ("OpenSearch is supported, and only Elasticsearch is read by
            # the router" is a claim).
            if not re.search(r"\bElasticsearch\b", text[start:stop]):
                return False
            return not any(
                named(text[begin:end]) and _READ_VERB.search(text[begin:end])
                for begin, end in clauses
                if end <= start or begin >= stop
            )

        for match in _NOT_READ.finditer(text):
            start, stop = clause_of(match)
            clause = text[start:stop]
            if named(clause) or not other_sources.search(clause):
                return True
        for match in _BROAD_NOT_READ.finditer(text):
            start, stop = clause_of(match)
            clause = text[start:stop]
            if named(clause) or _REFERS_BACK.search(clause) or contrasts(start, stop):
                return True
        return False

    def names(sentence: str) -> bool:
        return named(sentence) and not denied(sentence)

    claims: list[str] = []
    for sentence in _sentences(text):
        if names(sentence) and _READ_VERB.search(sentence):
            claims.append(sentence)
            continue
        for match in _COUNTED_READ.finditer(sentence):
            word = match.group(1).lower()
            if (int(word) if word.isdigit() else _NUMBER_WORDS[word]) > read:
                claims.append(sentence)
                break
    for sentence in _sentences(text, colon=False):
        if any(claim in sentence for claim in claims):
            continue
        if names(sentence) and (_READ_VERB.search(sentence) or _LISTED_AS_READ.search(sentence)):
            claims.append(sentence)
    for paragraph in _paragraph_units(text):
        if any(claim in paragraph for claim in claims) or denied(paragraph):
            continue
        pieces = _sentences(paragraph, colon=False) if "\n" not in paragraph else paragraph.splitlines()
        for pair in (pieces[i:i + 2] for i in range(max(1, len(pieces) - 1))):
            joined = " ".join(pair)
            if any(names(piece) for piece in pair) and (
                _READ_VERB.search(joined) or _LISTED_AS_READ.search(joined)
            ):
                claims.append(joined)
                break
    return claims


def test_no_page_says_more_pull_connectors_are_read_than_the_manifests_mark() -> None:
    """Every page the scan holds says only what the pull connector manifests say: no sentence
    or paragraph names OpenSearch or the Wazuh indexer (``read_support`` ``not_yet``) as read,
    polled, searched, queried or browsed, or lists it among the pull sources there are (or the
    connectors built) without saying it is not read, and none counts more pull connectors reading
    than read. The README's first stage said three pull connectors read the SIEM;
    ``DEPLOY.md``, ``docs/ENVIRONMENT.md``, ``docs/concepts/architecture.md`` and nine other pages
    said OpenSearch and Wazuh are read (ruling I59), and ``docs/INGESTION.md`` and the
    ``SECURITY.md`` diagram listed them as built pull connectors (NP-DOCS-V3-1, NP-DOCS-V3-5)."""
    pages = _read_claim_pages()
    named = {path.relative_to(ROOT).as_posix() for path in pages}
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    for page in ("README.md", "DEPLOY.md", "SECURITY.md", "CONTRIBUTING.md", "docs/ENVIRONMENT.md",
                 "docs/concepts/architecture.md", "docs/INGESTION.md", "docs/sources/pull.md",
                 "docs/reference/compatibility.md", "docs/USAGE.md", "docs/analyst/chat.md",
                 "docs/releases/known-limitations.md", f"docs/releases/{version}.md"):
        assert page in named, page
    for page in ("docs/releases/0.2.1.md", "docs/releases/0.1.md", "docs/releases/whats-new.md",
                 "docs/HANDOFF.md"):
        assert page not in named, page
    for path in pages:
        assert _read_claims(path.read_text(encoding="utf-8")) == [], path.relative_to(ROOT).as_posix()


def test_the_read_claim_guard_flags_the_shapes_the_pages_used() -> None:
    """The guard flags each shape of the claim seen on a page (a count that reads, a connector
    a deployment "can read", polls, ingests from, consumes, searches natively, pages through by
    offset or lists events from, a list of today's pull sources with no verb, a diagram's pull
    label, advice to add one as a pull source, and a claim that runs across a semicolon), the
    shapes NP-DOCS-V3-1 and NP-DOCS-V3-2 found it missed (searches, queries, browses, works out of
    the box, a "pull sources:" list, the connectors "built", the sources a limitation is "other
    than", and names and verb in neighbouring sentences of one paragraph), and passes the
    sentences that say a connector is registered but not read, the nouns "search" and "query",
    and "Wazuh" or "OpenSearch" naming something other than the connector. NP-DOCS-V4-3 (ruling
    I76) adds the verbs it still missed: "pulls", "pulled" and "pull from", "fetches" and its
    other forms, and "supported" outside backticks, with the verifier's six sentences; and it
    passes the noun "pull" (a pull source, the Pull group), the backticked `supported`, a denied
    one ("not supported", "unsupported") and "fetch" as a noun or inside `fetch_by_ids`.
    NP-DOCS-V5-3 adds the forms of pull it still missed ("to pull", "and pull", "you pull", "then
    pull" and pull before what it takes) and a claim whose only denial is about another source
    ("unlike Splunk which is not supported"), and passes the true sentences it flagged ("never
    fetched", "Only Elasticsearch is supported; ..."), with the noun pull before "sources",
    "connectors" or "windows" and a "pull log source". Ruling I82 (NP-DOCS-V6-2 and NP-DOCS-V6-3)
    adds the three claims a broad denial about something else cleared ("its secrets are never
    read back", "only Elasticsearch is read by the router", "Elasticsearch is the only source with
    a template") and passes the eight natural denials of the verbs the guard reads ("does not
    pull", "isn't read", "is not polled", "nothing is pulled from them", "neither is read",
    "reads no data" and the like); every earlier sentence keeps its result."""
    fence = "```"
    for claim in (
        "Three pull connectors read your SIEM or log store with a read-only, scoped key.",
        "A PostgreSQL deployment can read Elasticsearch/OpenSearch/Wazuh or accept only pushed events;",
        "One deployment can read from Elasticsearch, OpenSearch, Wazuh, a webhook, syslog, Kafka, and more.",
        "Agentic SOC reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, "
        "and the Wazuh indexer) with a read-only, scoped key.",
        # Ruling I59: the sentences the other pages used.
        "Set `TLSOC_ES_URL` to pre-seed an Elasticsearch / OpenSearch / Wazuh **pull** log source so "
        "it's wired at boot (you can instead add it in the wizard).",
        "> **Honesty about scope.** Today's **pull** connectors are **Elasticsearch, > OpenSearch, and "
        "Wazuh** (Wazuh via its indexer).",
        "Pull sources today: Elasticsearch / OpenSearch / Wazuh (point `ES_URL` + a read-only "
        "`ES_API_KEY` at that cluster).",
        "Push receivers and the Elasticsearch, OpenSearch and Wazuh connectors list events.",
        "The suite ingests from any number of configured **sources** (pull connectors, Elasticsearch / "
        "OpenSearch / Wazuh, or push receivers).",
        "- **Pull sources** (Elasticsearch / OpenSearch / Wazuh) run a **bounded (hard-capped at 200), "
        "read-only, field-mapping-aware scoped search**, so what you see is exactly what the agent can read.",
        "Every event that holds the value is matched natively on Elasticsearch, OpenSearch and Wazuh "
        "with clauses typed by `_field_caps` on the read-only client (#1).",
        "On Elasticsearch, OpenSearch and Wazuh the search runs in the source itself;",
        "**What is exact.** On Elasticsearch, OpenSearch and Wazuh the counts, Matched as, the top "
        "values and first and last seen cover every matching record in the window.",
        "A pull source (Elasticsearch, OpenSearch, Wazuh) is searched natively over everything its "
        "index pattern holds, typed by its own field mapping and read with its read-only key.",
        "To search event logs that arrive by push, forward them to Elasticsearch or OpenSearch as "
        "well and add that cluster as a pull source.",
        "Existing Elastic/OpenSearch/Wazuh systems remain external data sources; Agentic SOC consumes "
        "them with least-privilege credentials.",
        "Elasticsearch, OpenSearch and Wazuh compile it natively, one exact clause per field typed "
        "by `_field_caps`.",
        "OpenSearch/Wazuh-compatible endpoints can fall back to offset paging when PIT is not available.",
        "| Pull | Agentic SOC polls a read/search API | Elasticsearch, OpenSearch, Wazuh indexer |",
        "The OpenSearch-compatible offset fallback is not claimed exactly-once while a live index refreshes.",
        # The "only" of "read-only" is not "reads Elasticsearch only".
        "This backend reads Elasticsearch, OpenSearch and the Wazuh indexer with a read-only key.",
        # NP-DOCS-V3-1 and NP-DOCS-V3-2: the verbs and lists the first guard missed.
        "Agentic SOC searches OpenSearch and the Wazuh indexer with a read-only key.",
        "Agentic SOC queries OpenSearch and the Wazuh indexer with a read-only key.",
        "We query OpenSearch and the Wazuh indexer with a read-only key.",
        "Supported pull sources: Elasticsearch, OpenSearch and Wazuh.",
        "The investigator browses Elasticsearch, OpenSearch and Wazuh sources.",
        "Elasticsearch, OpenSearch and Wazuh indexer sources work out of the box.",
        "OpenSearch and Wazuh indexer sources are polled on a durable cursor.",
        "**Built (3):** Elasticsearch, OpenSearch, Wazuh (its indexer reuses the OpenSearch connector).",
        "- **Built, all 3 pull connectors:** `elasticsearch`, `opensearch`, `wazuh`, plus the Demo connector.",
        "### Sources other than Elasticsearch, OpenSearch and Wazuh match an entity in their newest events",
        # NP-DOCS-V4-3 (ruling I76): pull and pulled as verbs, the verb fetch in its forms and
        # supported outside backticks, which the guard read as no claim at all.
        "Agentic SOC pulls alerts from OpenSearch and the Wazuh indexer.",
        "Agentic SOC fetches events from OpenSearch and Wazuh indexer sources.",
        "OpenSearch and the Wazuh indexer are supported pull sources.",
        "OpenSearch and Wazuh are fully supported.",
        "Pull from Elasticsearch, OpenSearch or the Wazuh indexer.",
        "| OpenSearch | Pull | Supported |",
        "Alerts are pulled from OpenSearch on a durable cursor.",
        "We pull events from the Wazuh indexer every minute.",
        "Agentic SOC can fetch alerts from an OpenSearch cluster.",
        "Events were fetched from the Wazuh indexer and correlated.",
        # NP-DOCS-V5-3: pull after "to", "and", "you" or "then" and before what it takes, and a
        # sentence whose only denial is about another source.
        "Connect OpenSearch to pull its alerts.",
        "Connect OpenSearch and pull its alerts.",
        "You pull alerts from OpenSearch.",
        "Analysts pull OpenSearch alerts into cases.",
        "Then pull events from the Wazuh indexer.",
        "OpenSearch is supported, unlike Splunk which is not supported.",
        "OpenSearch alerts are read, unlike QRadar alerts, which are not read yet.",
        "The Wazuh indexer is polled on a durable cursor, while Kafka topics are not read.",
        # Ruling I82 (NP-DOCS-V6-2): a broad denial whose clause neither names nor refers back to
        # a not-yet connector, nor contrasts Elasticsearch with one, clears no claim beside it.
        "The Wazuh indexer is polled on a durable cursor, and its secrets are never read back.",
        "OpenSearch is supported, and only Elasticsearch is read by the router.",
        "OpenSearch alerts are pulled each minute, and Elasticsearch is the only source with a template.",
    ):
        assert _read_claims(claim) == [claim], claim
    diagram = "        log source \u2500\u2500 pull: https://<your-cluster>:9200 (read-only ES_API_KEY)  [Elastic/OpenSearch/Wazuh]"
    assert _read_claims(f"{fence}\n{diagram}\n{fence}\n") == [diagram]
    # SECURITY.md's trust boundary diagram, one box line among others.
    box = "  \u2502  pull: ES/OpenSearch/    \u2502   \u2502  ES tlsoc-agent-* OR   \u2502"
    assert _read_claims(f"{fence}\n{box}\n  \u2502   Wazuh; push: webhook/  \u2502\n{fence}\n") == [box]
    # Names and verb in neighbouring sentences of one paragraph or list item (docs/sources/pull.md
    # and docs/INGESTION.md), each sentence fine on its own.
    for first, second in (
        ("This guide is for operators connecting Elasticsearch, OpenSearch, or a Wazuh indexer.",
         "Agentic SOC polls each enabled source and feed on its own cursor."),
        ("We poll a search/query API on a durable cursor.",
         "The connectors are Elasticsearch, OpenSearch and the Wazuh indexer."),
    ):
        assert _read_claims(first) == [] and _read_claims(second) == [], (first, second)
        assert _read_claims(f"{first}\n{second}\n") == [f"{first} {second}"], first
        assert _read_claims(f"- {first}\n  {second}\n") == [f"- {first} {second}"], first
        # In separate paragraphs, or with the paragraph saying they are not read, it is fine.
        assert _read_claims(f"{first}\n\n{second}\n") == [], first
        assert _read_claims(f"{first}\n{second} OpenSearch and Wazuh indexer sources are not read yet.\n") == []
    for fine in (
        "Three pull connectors are registered: this backend reads Elasticsearch with a read-only, "
        "scoped key, and OpenSearch and the Wazuh indexer can be saved but are not read yet.",
        "An OpenSearch or Wazuh Indexer source saves, but this backend reads Elasticsearch only.",
        "Pull, read-only key for Elasticsearch, OpenSearch and Wazuh.",
        "Pull connectors read your log stores with a read-only key and never modify them.",
        "OpenSearch and Wazuh sources are not read.",
        "OpenSearch and Wazuh indexer guides wait for their read path.",
        "| SIEM and log stores | Elasticsearch, OpenSearch, Wazuh indexer | Pull, read-only key |",
        # Ruling I59: the sentences the pages say now.
        "One deployment can read from Elasticsearch, a webhook, syslog, Kafka, and more. OpenSearch "
        "and Wazuh indexer sources can be saved, but this backend cannot read them yet.",
        "Today's **pull** connectors are **Elasticsearch, OpenSearch, and Wazuh** (Wazuh via its "
        "indexer), and this backend reads Elasticsearch only: an OpenSearch or Wazuh indexer source "
        "saves, but it cannot be read yet.",
        "The pull source this backend reads today is Elasticsearch (point `ES_URL` + a read-only "
        "`ES_API_KEY` at that cluster); OpenSearch and Wazuh indexer sources can be saved but are "
        "not read yet.",
        "On an Elasticsearch source the search runs in the source itself; other sources read their "
        "newest events and keep the matching ones. OpenSearch and Wazuh indexer sources cannot be read yet.",
        "An Elasticsearch source compiles it natively (OpenSearch and Wazuh indexer sources cannot be "
        "read yet), one exact clause per field.",
        "Agentic SOC registers 3 pull connectors (Elasticsearch, OpenSearch, and the Wazuh indexer). "
        "It reads Elasticsearch with a read-only, scoped key; OpenSearch and Wazuh indexer sources can "
        "be saved but are not read yet.",
        "Forward them to Elasticsearch as well and add that cluster as a pull source (OpenSearch "
        "cannot be read yet).",
        f"{fence}\n        log source \u2500\u2500 pull: https://<your-cluster>:9200 (read-only ES_API_KEY)  "
        f"[Elasticsearch]\n{fence}\n",
        # "Wazuh" alone names the Demo's Wazuh Manager source or pushed Wazuh alerts, not the indexer.
        "Each event's raw severity is read on its own source's scale, so a Wazuh 0 to 15 and a "
        "QRadar 0 to 10 source land in the same five levels.",
        "An OpenSearch or Wazuh source answers \"Hunting reads Elasticsearch sources and push sources "
        "only in this version.\" and is never counted as a zero.",
        "Use a credential limited to `read` and index metadata; never use an OpenSearch/Wazuh administrator.",
        # NP-DOCS-V3-1, NP-DOCS-V3-2 and NP-DOCS-V3-5: the sentences the pages say now, and nouns
        # and other parts of the product that are not the connector.
        "**Built (3):** Elasticsearch, which this backend reads, and OpenSearch and Wazuh (its indexer "
        "reuses the OpenSearch connector), which are registered and save but cannot be read yet "
        "(`read_support` `not_yet`); plus a 4th, `DemoPullConnector`, active only in Demo Mode.",
        "- **Built, all 3 pull connectors:** `elasticsearch`, which this backend reads, and `opensearch` "
        "and `wazuh` (reuses the OpenSearch connector), which are registered and save but are not read "
        "yet (`read_support` `not_yet`); plus the Demo-Mode-only `DemoPullConnector`.",
        "This guide is for operators connecting Elasticsearch, OpenSearch, or a Wazuh indexer. Agentic "
        "SOC polls each enabled Elasticsearch source and feed on its own cursor and also uses a primary "
        "pull source for ad-hoc read-only investigation queries. OpenSearch and Wazuh indexer sources "
        "save, but Agentic SOC cannot read them yet.",
        "### Sources other than Elasticsearch match an entity in their newest events",
        f"{fence}\n  \u2502  pull: Elasticsearch;    \u2502\n  \u2502   push: webhook/HEC/     \u2502\n{fence}\n",
        "- **19 built-in connectors:** 3 pull connectors (Elasticsearch, OpenSearch, Wazuh indexer) and 16 "
        "push receivers. OpenSearch and the Wazuh indexer can be saved but are not read yet.",
        "- **Pull sources** (Elasticsearch / OpenSearch / Wazuh): supply the cluster URL and a "
        "**read-only** API key.",
        "An OpenSearch query or a Wazuh indexer search is never sent: the Query blocks name Elasticsearch.",
        "The source credential should have only read and index-metadata access. Never supply an "
        "OpenSearch administrator, or a Wazuh administrator. The guide names the patterns the source reads.",
        "Set the ladder maximum: 16 for Wazuh rule levels. On a pull source the maximum is read each poll.",
        # NP-DOCS-V4-3 (ruling I76): the true sentences, the noun "pull" (a pull source, a pull
        # connector, the Pull group), supported in backticks or denied, and fetch as a noun or
        # inside an identifier.
        "OpenSearch and Wazuh are registered pull connectors this backend cannot read yet.",
        "Elasticsearch is the only pull source this backend reads.",
        "An OpenSearch pull connector is registered beside the Elasticsearch one.",
        "The OpenSearch and Wazuh indexer cards sit under Pull in Browse connectors.",
        "| OpenSearch | `opensearch` | Pull | Registered |",
        "OpenSearch and Wazuh indexer pull sources carry `read_support` `not_yet`, never `supported`.",
        "OpenSearch and Wazuh indexer sources are not supported yet.",
        "OpenSearch and Wazuh indexer sources are unsupported in this version.",
        "The OpenSearch manifest names `fetch_by_ids` among its capabilities.",
        "A fetch from an OpenSearch source is never sent.",
        "This backend cannot pull from OpenSearch or the Wazuh indexer yet.",
        "OpenSearch and Wazuh indexer events are not fetched yet.",
        "The same field mapping applies to pull sources such as OpenSearch and the Wazuh indexer.",
        # NP-DOCS-V5-3: the true sentences the guard flagged, and pull as a noun beside "and" or
        # "to" or before a source.
        "OpenSearch sources are never fetched.",
        "OpenSearch and Wazuh indexer sources are never pulled or polled.",
        "Only Elasticsearch is supported; OpenSearch and the Wazuh indexer are registered.",
        "Only Elasticsearch is read; OpenSearch and Wazuh indexer sources save.",
        "Elasticsearch is the only pull source this backend reads; OpenSearch and Wazuh are "
        "registered.",
        "OpenSearch and Wazuh indexer sources save, but this backend cannot read them yet.",
        "OpenSearch is not supported yet, unlike Elasticsearch, which this backend reads.",
        "OpenSearch and the Wazuh indexer sit beside push and pull sources.",
        "Push and pull connectors both list OpenSearch.",
        "- **For a PULL log source** (Elasticsearch / OpenSearch / Wazuh): a **read-only** "
        "credential (an ES-compatible API key) and the cluster URL.",
        # Ruling I82 (NP-DOCS-V6-3): the natural denials of the verbs the guard reads.
        "This backend does not pull from OpenSearch yet.",
        "This backend does not fetch events from OpenSearch yet.",
        "OpenSearch isn't read yet.",
        "The Wazuh indexer is not polled yet.",
        "No data is pulled from OpenSearch or the Wazuh indexer yet.",
        "Wazuh indexer sources can be saved, but nothing is pulled from them yet.",
        "OpenSearch and the Wazuh indexer are registered, and neither is read by this backend yet.",
        "Only Elasticsearch is read today; an OpenSearch source reads no data.",
    ):
        assert _read_claims(fine) == [], fine


#: The guard's limits as section 18 of ``docs/research/2026-12-round21/FIX/AS-BUILT.md`` records
#: them after its last Round 21 widening (ruling I82), each with its probe: a claim it clears
#: ("miss") or a true sentence it flags ("flags"). The last three are the shapes the guard of
#: ``c4dd6f57`` flagged and ruling I82's refers-back rule and natural denials let through
#: (NP-DOCS-V7-1).
_GUARD_LIMITS = (
    ("OpenSearch is polled each minute, and it is never read twice.", "miss"),
    ("The Wazuh indexer is polled on a durable cursor, and its secrets are not read back.", "miss"),
    ("OpenSearch is polled and its secrets are never read back.", "miss"),
    ("Agentic SOC collects alerts from OpenSearch and the Wazuh indexer.", "miss"),
    ("Agentic SOC ingests OpenSearch alerts.", "miss"),
    ("OpenSearch saves, but like syslog it cannot be read yet.", "flags"),
    ("Neither Splunk nor OpenSearch is read.", "flags"),
    ('OpenSearch and the Wazuh indexer stop at identity (C3 reads "The server answered, but this '
     'backend reads Elasticsearch only."):', "flags"),
    ("OpenSearch is queried, and neither is read by the router.", "miss"),
    ("OpenSearch is polled, and the Console reads no data from it.", "miss"),
    ("OpenSearch is browsed in Logs, and it isn't read twice.", "miss"),
    # Ruling I91 (NP-DOCS-V8-1): a clause break at an abbreviation, new since I82, and a denial
    # about something else in a clause that itself names the connector.
    ("OpenSearch (e.g. version 2) is never read.", "flags"),
    ("OpenSearch is polled, and OpenSearch keys are never read back.", "miss"),
)


def test_the_guard_limits_recorded_in_section_18_still_hold() -> None:
    """Section 18 of the FIX record lists what the read-claim guard still cannot read, which
    ROADMAP section M carries. Each probe there behaves as recorded (a later widening that fixes
    one fails here until the record says so), and the record quotes every one, the three shapes
    ruling I82 let through among them (NP-DOCS-V7-1)."""
    record = (DOCS / "research" / "2026-12-round21" / "FIX" / "AS-BUILT.md").read_text(encoding="utf-8")
    section = _flat(record[record.index("## 18. I81 to I84"):])
    for probe, kind in _GUARD_LIMITS:
        assert bool(_read_claims(probe)) is (kind == "flags"), (kind, probe)
        assert _flat(probe) in section, probe
    assert "the word refers back to the connector but the denial is about something else" in section
    assert "means something else" not in section


# --------------------------------------------------------------------------- #
# NP-DOCS-V2-3 (ruling I62): the README's admission gates say what routing does by default
# --------------------------------------------------------------------------- #
def _readme_stage(number: int) -> str:
    """The README's numbered pipeline stage ``number``, folded onto one line."""
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    match = re.search(rf"^{number}\. \*\*(.*?)(?=^{number + 1}\. \*\*|^\S)", text, re.MULTILINE | re.DOTALL)
    assert match, f"README stage {number} is gone; update this guard with it"
    return _flat(match.group(1)).strip()


def test_the_readme_admission_gates_say_what_routing_does_by_default() -> None:
    """README stage 5 says what ``engine/events_routing.route_decision`` does with the defaults of
    ``config.EventsRoutingConfig``, ``Preferences`` and ``BudgetConfig``: alert clusters go on in
    any mode; a cluster from a feed declared as Events goes on when one of the six signals fires
    (``mode`` ``signal``, the default), or at the routing score floor in ``volume`` mode; one from
    a feed that declares no role keeps the floor, and an allowlisted rule; investigations of event
    clusters stop at the events share of the budget. It said "Event clusters go on at risk 70 or
    more by default", the gate Round 19 kept for undeclared feeds and ``volume`` mode only."""
    from app.config import BudgetConfig, EventsRoutingConfig, Preferences
    from app.constants import ROUTING_SIGNALS

    stage = _readme_stage(5)
    floor = Preferences().auto_investigate_risk_floor
    share = round(BudgetConfig().events_share * 100)
    assert EventsRoutingConfig().mode == "signal", "the default mode changed: stage 5 says signal"
    assert stage.startswith("Admission gates.** Alert feeds go straight on.")
    assert "A cluster from a feed declared as Events goes on when it shows a signal (" in stage
    assert f"or at a routing score of {floor} or more when `events_routing.mode` is `volume`." in stage
    assert f"A cluster from a feed that declares no role goes on at a routing score of {floor} or more, " \
           "or on an allowlisted rule." in stage
    assert f"Investigations of event clusters stop at {share}% of the daily AI budget" in stage
    assert "waits in Case Manager's **Event activity**" in stage
    signals = stage.split("shows a signal (", 1)[1].split(")", 1)[0]
    phrases = {
        "allowlist": "a rule on the auto-forward allowlist", "rule": "a detection rule mapped to ATT&CK",
        "severity": "a high or critical event", "reputation": "a known bad address",
        "anomaly": "a baseline anomaly", "asset": "a busy critical asset",
    }
    assert set(phrases) == set(ROUTING_SIGNALS), "a routing signal the README does not name"
    for phrase in phrases.values():
        assert phrase in signals, phrase
    assert "Event clusters go on at risk" not in stage


def test_the_readme_says_one_chat_engine_serves_both_chats() -> None:
    """README stage 10 says Workspace Chat and the chat on each case share the one chat engine
    (non-negotiable 5, ``agents/chat.py``); it said Workspace Chat is the one chat engine."""
    stage = _readme_stage(10)
    assert "Workspace Chat and the chat on each case share one chat engine, which uses only read-only tools." in stage
    assert "Workspace Chat is the one chat engine" not in stage


# --------------------------------------------------------------------------- #
# NP-DOCS-V3-4 (ruling I59): what the health fields report
# --------------------------------------------------------------------------- #
def _quoted_note(text: str, named: str) -> str:
    """The first block quote whose bold opening names ``named``, folded, without its ``>``
    marks."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("> **") and named in line)
    body: list[str] = []
    for line in lines[start:]:
        if not line.startswith(">"):
            break
        body.append(line[1:].strip())
    return _flat(" ".join(body))


@pytest.mark.asyncio
async def test_the_health_pages_say_what_es_connected_and_store_type_report() -> None:
    """``docs/RUNBOOK.md`` (its health table) and ``docs/TROUBLESHOOTING.md`` (the note under
    its quick triage) say what ``GET /api/health`` reports: ``es_connected`` is the alias of
    ``state_store_connected`` (``api/routes.HealthResponse``), the state store's write probe,
    never a log source, and ``store_type`` names the state store (``_state_store_probe``); and
    that ``GET /api/setup/status`` has a field of the same name that pings the deployment's own
    Elasticsearch connection, never a saved source. Both said ``es_connected`` reflects whether
    an Elasticsearch, OpenSearch or Wazuh pull source is reachable, ``false`` being benign
    without one, and that ``store_type`` is always the log-surface client's class."""
    from app.api.routes import HealthResponse, _state_store_probe, setup_status
    from app.config import Secrets
    from app.es.fake import InMemoryESClient
    from app.state import AppState

    assert HealthResponse.model_fields["es_connected"].description.startswith(
        "Compatibility alias for state_store_connected;"
    )
    stores = {}
    for backend in ("postgres", "sqlite"):
        _ready, stores[backend] = await _state_store_probe(
            SimpleNamespace(secrets=SimpleNamespace(state_backend=backend), sql_engine=None)
        )
    # A SQL state store that passes its probe while the deployment's Elasticsearch connection
    # is down: the health field follows the store, the setup status field the connection.
    state = AppState.create(
        secrets=Secrets(state_backend="sqlite", state_db_url="sqlite+aiosqlite:///:memory:"),
        es=InMemoryESClient(),
    )
    await state.startup(start_poller=False)
    try:
        async def down() -> bool:
            return False

        state.es.ping = down
        ready, store_type = await _state_store_probe(state)
        assert (ready, store_type) == (True, stores["sqlite"])
        assert (await setup_status(state))["es_connected"] is False
    finally:
        await state.shutdown()

    runbook = (DOCS / "RUNBOOK.md").read_text(encoding="utf-8").splitlines()
    connected = next(line for line in runbook if line.startswith("| `es_connected` |"))
    store_row = next(line for line in runbook if line.startswith("| `store_type` |"))
    note = _quoted_note((DOCS / "TROUBLESHOOTING.md").read_text(encoding="utf-8"), "`store_type`")
    for text in (connected, note):
        assert re.search(r"\b[Cc]ompatibility alias for `state_store_connected`", text), text
        assert "write probe" in text and "never expected" in text, text
        assert ("`GET /api/setup/status` has a field of the same name that pings the deployment's "
                "own Elasticsearch connection") in text, text
        assert "pull source" not in text and "pull log source" not in text, text
        assert "benign" not in text, text
    for text in (store_row, note):
        assert f"`{stores['postgres']}` with `STATE_BACKEND=postgres`" in text, text
        assert f"`{stores['sqlite']}` with `sqlite`" in text, text
        assert "`InMemoryESClient`" in text and "not durable" in text, text
        assert "type(state.es)" not in text and "benign" not in text, text


# --------------------------------------------------------------------------- #
# NP-DOCS-V4-1 (ruling I74): every page says `store_type` names the state store
# --------------------------------------------------------------------------- #
#: The phrases of the sentences NP-DOCS-V4-1 found, each calling `store_type` the log-surface
#: client or saying it never names the state backend.
_STORE_TYPE_OLD = re.compile(
    r"log-surface|never (?:reports|names) (?:your )?`?STATE_BACKEND|does not confirm Postgres"
    r"|ES is unreachable, the backend falls back|degraded to in-memory"
    r"|falls back to an in-memory store if ES is unreachable"
    r"|when ES is unreachable it (?:automatically )?falls back",
    re.IGNORECASE,
)


def _how_to_confirm(section: str) -> str:
    """The folded **How to confirm.** paragraph of a TROUBLESHOOTING section, with the block
    quote right after it when there is one."""
    paragraphs = re.split(r"\n\s*\n", section)
    at = next(i for i, p in enumerate(paragraphs) if p.lstrip().startswith("**How to confirm.**"))
    text = paragraphs[at]
    if at + 1 < len(paragraphs) and paragraphs[at + 1].lstrip().startswith(">"):
        text += "\n" + "\n".join(line.lstrip("> ") for line in paragraphs[at + 1].splitlines())
    return _flat(text)


def _usage_health_note() -> str:
    """The comment block under ``curl -s localhost:8088/api/health`` in ``docs/USAGE.md`` section
    32, folded."""
    lines = USAGE.read_text(encoding="utf-8").splitlines()
    start = lines.index("curl -s localhost:8088/api/health")
    note: list[str] = []
    for line in lines[start + 1:]:
        if not line.startswith("#"):
            break
        note.append(line.lstrip("# "))
    assert note, "the health example has no note"
    return _flat(" ".join(note))


@pytest.mark.asyncio
async def test_every_health_page_says_store_type_names_the_state_store() -> None:
    """``_state_store_probe`` answers ``PostgresStateStore`` or ``SQLiteStateStore`` on the SQL
    backends and the Elasticsearch client's class otherwise: ``RealESClient`` with a key, or
    ``InMemoryESClient`` when none is set, the case with no ``STATE_BACKEND`` at all, whose
    default is ``elasticsearch``. ``docs/TROUBLESHOOTING.md`` (A1 and A3's **How to confirm**,
    and section C's with its note) and the ``docs/USAGE.md`` health example say so. They said
    ``store_type`` is the unrelated log-surface client that never names ``STATE_BACKEND`` and
    does not confirm PostgreSQL, and section C's note said an unreachable cluster falls back to
    the in-memory store, which only a missing key or a client that cannot be built does.
    NP-DOCS-V5-2: ``docs/RUNBOOK.md`` section 6's "State store unreachable" row said the same
    ("Data is not durable while degraded to in-memory"); it says what the code does, a store
    that cannot be reached fails its probe (``GET /api/health`` ``degraded`` with
    ``state_store_connected`` ``false``, ``GET /api/health/ready`` ``503`` ``not_ready``) and
    nothing falls back."""
    from app.api.routes import _state_store_probe, health, health_ready
    from app.config import Secrets
    from app.es.client import RealESClient
    from app.es.fake import InMemoryESClient
    from app.state import _build_es_client

    stores = {}
    for backend in ("postgres", "sqlite"):
        _ready, stores[backend] = await _state_store_probe(
            SimpleNamespace(secrets=SimpleNamespace(state_backend=backend), sql_engine=None)
        )
    assert Secrets.model_fields["state_backend"].default == "elasticsearch"
    keyless = _build_es_client(Secrets(es_api_key=None, es_mgmt_api_key=None))
    assert isinstance(keyless, InMemoryESClient)
    elastic = SimpleNamespace(state_backend="elasticsearch")
    assert await _state_store_probe(SimpleNamespace(secrets=elastic, es=keyless)) == (True, "InMemoryESClient")
    keyed = RealESClient(Secrets(es_url="https://cluster.invalid:9200", es_mgmt_api_key="k"))
    try:
        async def unreachable() -> bool:
            return False

        keyed.ping_state = unreachable  # a cluster that cannot be reached keeps its own client
        assert await _state_store_probe(SimpleNamespace(secrets=elastic, es=keyed)) == (False, "RealESClient")
        # No store that cannot be reached falls back: health reads degraded, readiness 503.
        for unreachable_state in (
            SimpleNamespace(secrets=elastic, es=keyed, prefs=SimpleNamespace(setup_complete=True)),
            SimpleNamespace(secrets=SimpleNamespace(state_backend="postgres"), sql_engine=None,
                            prefs=SimpleNamespace(setup_complete=True)),
        ):
            reading = await health(unreachable_state)
            assert (reading.status, reading.state_store_connected) == ("degraded", False)
            ready = await health_ready(unreachable_state)
            assert ready.status_code == 503 and json.loads(ready.body)["status"] == "not_ready"
    finally:
        await keyed.close()

    page = (DOCS / "TROUBLESHOOTING.md").read_text(encoding="utf-8")
    a1 = _how_to_confirm(_section(page, "### A1. Postgres unreachable / wrong `STATE_DB_URL`"))
    a3 = _how_to_confirm(_section(page, "### A3. Chose the wrong `STATE_BACKEND`"))
    es_c = _how_to_confirm(_section(page, "## C. Backend can't reach / own its Elasticsearch state (ES backend only)"))
    usage = _usage_health_note()
    for text in (a1, a3, es_c, usage):
        assert not _STORE_TYPE_OLD.search(text), text
    assert f'`"store_type":"{stores["postgres"]}"`: `store_type` names the state store' in a1
    assert "says PostgreSQL passed the write probe" in a1
    assert "`state_backend` is the `STATE_BACKEND` in force and `store_type` names its store" in a3
    assert f"`{stores['postgres']}` for `postgres` and `{stores['sqlite']}` for `sqlite`" in a3
    assert ("With `STATE_BACKEND` not set the backend is `elasticsearch`, and `store_type` reads "
            "`RealESClient`, or `InMemoryESClient` when no Elasticsearch key is set") in a3
    assert "`store_type:RealESClient`" in es_c
    assert "the backend uses an **in-memory** store" in es_c and "reads `InMemoryESClient`" in es_c
    assert "does not fall back: the backend keeps `RealESClient` and `es_connected` reads `false`" in es_c
    assert f'"store_type" names the state store: "{stores["postgres"]}" with STATE_BACKEND=postgres' in usage
    assert f'"{stores["sqlite"]}" with sqlite' in usage
    assert ('with elasticsearch (the default when STATE_BACKEND is not set) the client class, '
            '"RealESClient", or "InMemoryESClient" when no Elasticsearch key is set') in usage
    runbook = (DOCS / "RUNBOOK.md").read_text(encoding="utf-8").splitlines()
    incident = next(line for line in runbook if line.startswith("| **State store unreachable** |"))
    assert not _STORE_TYPE_OLD.search(incident), incident
    assert "A store that cannot be reached does not fall back to an in-memory store" in incident, incident
    assert ("`GET /api/health` reads `status` `degraded` with `state_store_connected` `false`, and "
            "`GET /api/health/ready` answers `503` `not_ready`") in incident, incident
    assert "TROUBLESHOOTING §A/§C" in incident, incident


# --------------------------------------------------------------------------- #
# NP-DOCS-V6-1 (ruling I81): the pages name the cases that do run on the in-memory store
# --------------------------------------------------------------------------- #
#: The three cases ``state._build_es_client`` answers with the in-memory store, as each page
#: names them: no key, the switch off, and a client that cannot be built.
_IN_MEMORY_CASES = (
    re.compile(r"\b(?:a missing key|no key)\b"),
    re.compile(r"`es_store_enabled` off\b"),
    re.compile(r"\ba client the backend cannot build \(a CA certificate path that does not exist, "
               r"for example\)"),
)


def _config_comment(field: str) -> str:
    """The comment block right above ``field`` in ``backend/app/config.py``, folded."""
    lines = (ROOT / "backend" / "app" / "config.py").read_text(encoding="utf-8").splitlines()
    at = next(i for i, line in enumerate(lines) if line.strip().startswith(f"{field}:"))
    comment: list[str] = []
    for line in reversed(lines[:at]):
        if not line.strip().startswith("#"):
            break
        comment.insert(0, line.strip().lstrip("# "))
    assert comment, f"{field} has no comment"
    return _flat(" ".join(comment))


@pytest.mark.asyncio
async def test_the_state_store_pages_name_the_cases_that_run_in_memory() -> None:
    """``state._build_es_client`` builds the in-memory store when no Elasticsearch key is set,
    when ``es_store_enabled`` is off and when ``RealESClient`` cannot be built (a CA certificate
    path that does not exist, for example), and ``_state_store_probe`` then answers
    ``InMemoryESClient`` with its probe passing, so ``GET /api/health`` reads ``status`` ok. A
    keyed client whose cluster cannot be reached is kept and reads degraded. The
    ``docs/RUNBOOK.md`` State store unreachable row said flatly that nothing falls back, and the
    ``COMPATIBILITY.md`` state backend row and the comment on ``Secrets.es_store_enabled`` said
    an unreachable cluster falls back (NP-DOCS-V6-1); each now says both."""
    from app.api.routes import _state_store_probe, health
    from app.config import Secrets
    from app.es.fake import InMemoryESClient
    from app.state import _build_es_client

    elastic = SimpleNamespace(state_backend="elasticsearch")
    keyed = {"es_url": "https://cluster.invalid:9200", "es_mgmt_api_key": "k", "es_api_key": "r"}
    for secrets in (
        Secrets(es_api_key=None, es_mgmt_api_key=None),
        Secrets(**keyed, es_store_enabled=False),
        Secrets(**keyed, es_ca_cert=str(ROOT / "no-such-dir" / "ca.crt")),
    ):
        client = _build_es_client(secrets)
        assert isinstance(client, InMemoryESClient), secrets
        reading = await health(SimpleNamespace(secrets=elastic, es=client,
                                               prefs=SimpleNamespace(setup_complete=True)))
        assert (reading.status, reading.store_type) == ("ok", "InMemoryESClient")
        assert await _state_store_probe(SimpleNamespace(secrets=elastic, es=client)) == (
            True, "InMemoryESClient")

    runbook = (DOCS / "RUNBOOK.md").read_text(encoding="utf-8").splitlines()
    incident = next(line for line in runbook if line.startswith("| **State store unreachable** |"))
    compatibility = (ROOT / "COMPATIBILITY.md").read_text(encoding="utf-8").splitlines()
    es_row = next(line for line in compatibility if line.startswith("| `elasticsearch` (default) |"))
    comment = _config_comment("es_store_enabled")
    for text in (incident, es_row, comment):
        assert not _STORE_TYPE_OLD.search(text), text
        assert re.search(r"cannot be reached does not fall back", text), text
        assert "in-memory store" in text and "not durable" in text, text
    for text in (incident, es_row):
        for case in _IN_MEMORY_CASES:
            assert case.search(text), (case.pattern, text)
        assert "`InMemoryESClient`" in text, text
    assert "with `status` `ok` and `store_type` `InMemoryESClient`" in incident, incident
    assert re.search(r"health probe reads `degraded`", es_row), es_row
    assert "When true and an Elasticsearch key is set" in comment, comment
    for case in ("with no key", "with it off", "when the client cannot be built (a CA certificate "
                 "path that does not exist, for example)"):
        assert case in comment, comment
    assert "the health probe reads degraded" in comment, comment
    # NP-DOCS-V7-3: on the sqlite and postgres backends the suite's own state stays in SQL and the
    # probe reads the SQL store, whatever client the switch builds, so the comment's in-memory and
    # probe sentences are scoped to the elasticsearch state backend and it says the SQL case.
    for backend, store in (("sqlite", "SQLiteStateStore"), ("postgres", "PostgresStateStore")):
        sql = SimpleNamespace(secrets=SimpleNamespace(state_backend=backend), sql_engine=None,
                              es=_build_es_client(Secrets(es_api_key=None, es_mgmt_api_key=None)))
        assert isinstance(sql.es, InMemoryESClient)
        assert await _state_store_probe(sql) == (False, store)
    for sentence in re.split(r"(?<=\.)\s+(?=[A-Z])", comment):
        if "in-memory" in sentence or "reads degraded" in sentence:
            assert re.match(r"On (?:the elasticsearch state backend|that backend)\b", sentence), sentence
    assert ("On the sqlite and postgres state backends the suite's own state stays in SQL either "
            "way, and the health probe reads the SQL store") in comment, comment


# --------------------------------------------------------------------------- #
# NP-DOCS-V4-2 (ruling I75): setup status answers true from the in-memory stand-in
# --------------------------------------------------------------------------- #
#: The clause ruling I75 adds wherever a page names `GET /api/setup/status`'s `es_connected`.
_KEYLESS_CLAUSE = "With no Elasticsearch key it answers `true` from the in-memory stand-in"


def _usage_setup_status_note() -> str:
    """The comment above ``curl -s localhost:8088/api/setup/status`` in ``docs/USAGE.md``
    section 32, folded."""
    lines = USAGE.read_text(encoding="utf-8").splitlines()
    end = lines.index("curl -s localhost:8088/api/setup/status")
    note: list[str] = []
    for line in reversed(lines[:end]):
        if not line.startswith("#"):
            break
        note.insert(0, line.lstrip("# "))
    return _flat(" ".join(note))


@pytest.mark.asyncio
async def test_the_health_pages_say_setup_status_reads_true_without_a_key() -> None:
    """With no Elasticsearch key the backend builds the in-memory stand-in
    (``state._build_es_client``), whose ping always answers, so ``GET /api/setup/status``
    reads ``es_connected`` ``true`` while ``es_connection_role`` and ``es_required_for_state``
    say what that connection is for. The ``docs/RUNBOOK.md`` row, the
    ``docs/TROUBLESHOOTING.md`` note and the ``docs/USAGE.md`` example say so and point to those
    two fields and to Test connection; they said only that the field pings the deployment's own
    Elasticsearch connection (NP-DOCS-V4-2)."""
    from app.api.routes import setup_status
    from app.config import Secrets
    from app.es.fake import InMemoryESClient
    from app.state import AppState

    state = AppState.create(
        secrets=Secrets(state_backend="sqlite", state_db_url="sqlite+aiosqlite:///:memory:",
                        es_api_key=None, es_mgmt_api_key=None),
    )
    await state.startup(start_poller=False)
    try:
        assert isinstance(state.es, InMemoryESClient)
        status = await setup_status(state)
    finally:
        await state.shutdown()
    assert status["es_connected"] is True
    assert status["es_connection_role"] == "log_source_only"
    assert status["es_required_for_state"] is False

    runbook = (DOCS / "RUNBOOK.md").read_text(encoding="utf-8").splitlines()
    connected = next(line for line in runbook if line.startswith("| `es_connected` |"))
    note = _quoted_note((DOCS / "TROUBLESHOOTING.md").read_text(encoding="utf-8"), "`store_type`")
    for text in (connected, note):
        assert _KEYLESS_CLAUSE in text, text
        assert ("read `es_connection_role` and `es_required_for_state` on the same response for "
                "what that connection is for") in text, text
        assert "use **Test connection**" in text and "for a real check of a log source" in text, text
    usage = _usage_setup_status_note()
    assert "with no Elasticsearch key it answers true from the in-memory stand-in" in usage, usage
    assert '"es_connection_role" and "es_required_for_state"' in usage, usage
    assert "use Test connection for a real check of a log source" in usage, usage


# --------------------------------------------------------------------------- #
# NP-DOCS-V1-3 (ruling I54): the enrichment provider count
# --------------------------------------------------------------------------- #
#: The keyless providers on by default, as ``SECURITY.md``'s egress paragraph names them.
_KEYLESS_ON_NAMES = {
    "shodan_internetdb": "Shodan InternetDB", "ipinfo": "IPinfo", "rdap": "RDAP",
    "circl_hashlookup": "CIRCL hashlookup", "dshield": "SANS ISC DShield", "onionoo": "Onionoo",
}
_KEYLESS_ON_COUNT_WORD = "six"
#: The keyless providers off by default, as the pages that list them name them (ruling I83).
_KEYLESS_OFF_NAMES = {"spamhaus": "Spamhaus", "cymru_mhr": "Team Cymru MHR", "robtex": "Robtex", "crt_sh": "crt.sh"}
#: The name each page that lists the providers gives each registered provider class (ruling I83).
_PROVIDER_WORDS = {
    "abuseipdb": "AbuseIPDB", "virustotal": "VirusTotal", "greynoise": "GreyNoise",
    "shodan_internetdb": "Shodan InternetDB", "shodan": "Shodan", "censys": "Censys",
    "binaryedge": "BinaryEdge", "ipinfo": "IPinfo", "otx": "OTX", "pulsedive": "Pulsedive",
    "spur": "Spur", "xforce": "IBM X-Force", "urlhaus": "URLhaus", "threatfox": "ThreatFox",
    "malwarebazaar": "MalwareBazaar", "rdap": "RDAP", "urlscan": "urlscan.io", "hibp": "HIBP",
    "projecthoneypot": "Project Honeypot", "circl_hashlookup": "CIRCL hashlookup",
    "dshield": "SANS ISC DShield", "onionoo": "Onionoo", "spamhaus": "Spamhaus",
    "cymru_mhr": "Team Cymru MHR", "robtex": "Robtex", "crt_sh": "crt.sh", "crowdsec": "CrowdSec",
    "google_safebrowsing": "Google Safe Browsing", "ipqualityscore": "IPQualityScore",
    "ipdata": "ipdata", "apivoid": "APIVoid", "maltiverse": "Maltiverse",
    "securitytrails": "SecurityTrails", "criminalip": "Criminal IP", "netlas": "Netlas",
    "hybrid_analysis": "Hybrid Analysis", "metadefender": "MetaDefender", "emailrep": "EmailRep",
}


def _names_providers(text: str, names: dict[str, str]) -> list[str]:
    """The providers of ``names`` that ``text`` does not name: each as a whole name, "Shodan" never
    the start of "Shodan InternetDB"."""
    missing = []
    for provider, word in names.items():
        tail = r"(?! InternetDB)" if word == "Shodan" else ""
        if not re.search(rf"(?<![\w.]){re.escape(word)}(?![\w]){tail}", text):
            missing.append(provider)
    return missing


def _security_diagram_misaligned(security: str) -> list[str]:
    """What is out of line in the trust boundary diagram of ``SECURITY.md``, counted in
    characters: a row of the TRUST BOUNDARY 3 frame whose width differs from its top row's or
    that does not open and close on the frame's sides, a box (a ``\u250c`` to ``\u2510`` on one
    row) whose sides or bottom corners are not in the same columns on every row below it, and a
    line down from a box (``\u252c``) that leaves its column before its arrow (ruling I84)."""
    lines = security.splitlines()
    start = next(i for i, line in enumerate(lines) if "Enrich: " in line)
    top = max(i for i in range(start) if lines[i] == "```") + 1
    end = next(i for i in range(start, len(lines)) if lines[i] == "```")
    diagram = lines[top:end]
    problems: list[str] = []
    first = next(i for i, line in enumerate(diagram) if "TRUST BOUNDARY 3" in line)
    side = diagram[first].index("\u250c")
    last = next((i for i in range(first + 1, len(diagram)) if diagram[i][side:side + 1] == "\u2514"),
                len(diagram) - 1)
    width = len(diagram[first])
    for row in diagram[first:last + 1]:
        if (len(row) != width or row[side:side + 1] not in ("\u250c", "\u2502", "\u2514")
                or row[-1] not in "\u2510\u2502\u2518"):
            problems.append(f"frame row {len(row)} wide, not {width}: {row}")

    def at(row: int, col: int) -> str:
        return diagram[row][col] if row < len(diagram) and col < len(diagram[row]) else " "

    for r, row in enumerate(diagram):
        lefts = [c for c, ch in enumerate(row) if ch == "\u250c"]
        rights = [c for c, ch in enumerate(row) if ch == "\u2510"]
        for left, right in zip(lefts, rights, strict=True):
            below = r + 1
            while at(below, left) == "\u2502" and at(below, right) == "\u2502":
                below += 1
            if (at(below, left), at(below, right)) != ("\u2514", "\u2518"):
                problems.append(f"box at row {r}, columns {left} to {right}, breaks at row {below}")
        for c, ch in enumerate(row):
            if ch == "\u252c":
                below = r + 1
                while at(below, c) == "\u2502":
                    below += 1
                if at(below, c) != "\u25bc":
                    problems.append(f"line down from row {r}, column {c}, leaves its column at row {below}")
    return problems


def test_the_compatibility_page_counts_the_built_in_enrichment_providers() -> None:
    """``reference/compatibility.md`` gives the number of built-in enrichment provider classes
    the registry registers (``enrichment/providers.BUILTIN_PROVIDERS``, each registered by
    ``enrichment/registry``); it said 19, the count before Round 11's providers. Ruling I77
    holds ``SECURITY.md`` to the same count: its trust boundary diagram said "Enrich: 19
    providers" and its egress paragraph "19 registered providers", and the diagram's boxes keep
    their width. The six keyless providers on by default that the paragraph names are the
    registry's. Ruling I83 (NP-DOCS-V6-4) holds three more pages to the registry: the
    Enrichment bullet of ``docs/TROUBLESHOOTING.md`` and its pointer, the Enrichment row of the
    root ``COMPATIBILITY.md`` and the Help Center's ``intelligence/enrichment.md``, which said
    19 providers; the two that list the providers name every one, and all three name the six
    keyless providers on by default and the four off."""
    from app.enrichment.providers import BUILTIN_PROVIDERS
    from app.enrichment.registry import get_provider_registry

    count = len(BUILTIN_PROVIDERS)
    assert len({cls.name for cls in BUILTIN_PROVIDERS}) == count
    assert {cls.name for cls in BUILTIN_PROVIDERS} <= set(get_provider_registry().names())
    section = _flat(_section(_page(COMPATIBILITY), "## Models and enrichment"))
    assert f"Agentic SOC registers {count} built-in enrichment provider classes." in section
    assert re.findall(r"registers (\d+) (?:built-in )?enrichment provider", section) == [str(count)]

    security = (ROOT / "SECURITY.md").read_text(encoding="utf-8")
    assert re.findall(r"Enrich: (\d+) providers", security) == [str(count)]
    assert re.findall(r"\*\*(\d+) registered providers\*\*", security) == [str(count)]
    # The diagram's content rows around the count keep one width, so its boxes stay aligned.
    lines = security.splitlines()
    at = next(i for i, line in enumerate(lines) if "Enrich: " in line)
    rows = lines[at - 1:at + 3]
    assert all(line.lstrip().startswith("\u2502") for line in rows), rows
    assert len({len(line) for line in rows}) == 1, rows
    # Ruling I84: every row of the TRUST BOUNDARY 3 frame, its borders and the boxes inside
    # included, has one width, and every box of the diagram keeps its sides on every row.
    assert _security_diagram_misaligned(security) == []
    egress = _flat(security[security.index("**Enrichment egress.**"):].split("\n\n", 1)[0])
    keyless_on = {cls.name for cls in BUILTIN_PROVIDERS if cls.manifest().keyless and cls.manifest().default_enabled}
    assert keyless_on == set(_KEYLESS_ON_NAMES), keyless_on
    named = egress.split("**keyless** ones (", 1)[1].split(")", 1)[0]
    assert f"{_KEYLESS_ON_COUNT_WORD} **keyless** ones (" in egress
    for name in _KEYLESS_ON_NAMES.values():
        assert name in named, name

    # Ruling I83 (NP-DOCS-V6-4): the troubleshooting page, the root compatibility guide and the
    # Help Center's enrichment page said 19 providers (and three keyless ones); each gives the
    # registry's count, and the two that list the providers name every one, with the keyless
    # ones on and off by default.
    assert set(_PROVIDER_WORDS) == {cls.name for cls in BUILTIN_PROVIDERS}, "a provider no page names"
    keyless_off = {cls.name for cls in BUILTIN_PROVIDERS if cls.manifest().keyless and not cls.manifest().default_enabled}
    assert keyless_off == set(_KEYLESS_OFF_NAMES), keyless_off
    files = {cls.__module__ for cls in BUILTIN_PROVIDERS}
    stale = re.compile(r"\b(\d+)(?: registered providers|-provider\b| provider adapters| providers\b)")
    troubleshooting = _flat(_section((DOCS / "TROUBLESHOOTING.md").read_text(encoding="utf-8"),
                                     "## J. Enrichment / RAG / Standup \"degraded\""))
    root_compatibility = next(
        line for line in (ROOT / "COMPATIBILITY.md").read_text(encoding="utf-8").splitlines()
        if line.startswith("| Enrichment |")
    )
    help_center = _flat(_section(_page("intelligence/enrichment.md"), "## Built-in providers"))
    for text in (troubleshooting, root_compatibility, help_center):
        assert stale.findall(text) and set(stale.findall(text)) == {str(count)}, text
    assert f"{count} registered providers behind the `EnrichmentProvider` SPI" in troubleshooting
    assert f"for the full list of the {count} providers" in troubleshooting
    assert f"**{count} registered providers** across {len(files)} files" in root_compatibility
    assert "\u2014" not in root_compatibility and "\u2013" not in root_compatibility, root_compatibility
    assert f"Agentic SOC registers {count} provider adapters:" in help_center
    for text in (root_compatibility, help_center):
        assert _names_providers(text, _PROVIDER_WORDS) == [], text
    six, four = _KEYLESS_ON_COUNT_WORD, _COUNT_WORDS[len(_KEYLESS_OFF_NAMES)]
    keyless_lists = (
        (troubleshooting, rf"the {six} keyless ones on by default \(([^)]*)\)",
         rf"The other {four} keyless ones \(([^)]*)\) are off"),
        (root_compatibility, rf"{six} keyless ones default ON \(([^)]*)\)",
         rf"{four} keyless ones default off \(([^)]*)\)"),
        (help_center, rf"{six.capitalize()} of them are keyless and on by default: (.*?)\. ",
         rf"{four.capitalize()} more are keyless and off until you turn them on: (.*?)\. "),
    )
    for text, on_pattern, off_pattern in keyless_lists:
        on_list, off_list = re.search(on_pattern, text), re.search(off_pattern, text)
        assert on_list and off_list, text
        assert _names_providers(on_list.group(1), _KEYLESS_ON_NAMES) == [], on_list.group(1)
        assert _names_providers(off_list.group(1), _KEYLESS_OFF_NAMES) == [], off_list.group(1)

    # Ruling I90 (NP-DOCS-V7-2): the enrichment bullet of DEPLOY.md section 3.1 said 17 providers
    # and named three keyless ones on by default; it gives the registry's count and names the
    # keyless ones on and off by default, and keeps its pointer to ENVIRONMENT section 2.7.
    deploy_text = (ROOT / "DEPLOY.md").read_text(encoding="utf-8")
    start = deploy_text.index("- **More enrichment providers")
    deploy = _flat(deploy_text[start:deploy_text.index("\n- ", start)])
    assert stale.findall(deploy) and set(stale.findall(deploy)) == {str(count)}, deploy
    assert f"{count} registered providers behind an `EnrichmentProvider` SPI" in deploy
    assert "See `docs/ENVIRONMENT.md` §2.7 for every key" in deploy
    on_list = re.search(rf"The {six} keyless ones on by default \(([^)]*)\)", deploy)
    off_list = re.search(rf"the other {four} keyless ones \(([^)]*)\) are off", deploy)
    assert on_list and off_list, deploy
    assert _names_providers(on_list.group(1), _KEYLESS_ON_NAMES) == [], on_list.group(1)
    assert _names_providers(off_list.group(1), _KEYLESS_OFF_NAMES) == [], off_list.group(1)

    # Ruling I98 (NP-DOCS-V10-1): the bullet sent readers to the Help Center's **Where to find
    # other keys** "for where to create each key", but that page guides two of the thirteen keys
    # it names. It names the keys the page guides and sends the reader to each provider's sheet,
    # which lists the steps every built-in manifest carries.
    assert "for where to create each key" not in deploy
    assert "each provider's sheet lists the steps to get its key" in deploy
    assert all(cls.manifest().setup_steps for cls in BUILTIN_PROVIDERS)
    guided = re.search(r"\*\*Where to find other keys\*\* for guides to the (.*?) keys\.", deploy)
    assert guided, deploy
    keys_page = (DOCS / "administration" / "keys.md").read_text(encoding="utf-8")
    headings = " ".join(re.findall(r"^## (.+)$", keys_page, re.M))
    for name in re.split(r", | and ", guided.group(1)):
        assert name in headings, (name, headings)


# --------------------------------------------------------------------------- #
# Ruling I84: the usage guide counts the feature routers main.py mounts
# --------------------------------------------------------------------------- #
def test_the_usage_guide_counts_the_feature_routers() -> None:
    """``docs/USAGE.md`` section 32 gives the number of ``routes_*.py`` feature routers that
    ``main.py::discover_feature_routers()`` mounts beside the base router; it said 39, the count
    of an earlier round, and its opening held an em dash."""
    from app.main import discover_feature_routers

    count = len(discover_feature_routers())
    section = _flat(_section(USAGE.read_text(encoding="utf-8"), "## 32. Using the API directly (`curl`)"))
    assert re.findall(r"plus (\d+) auto-discovered `routes_\*\.py` feature routers", section) == [str(count)]
    assert ("Every surface is backed by an HTTP route under `/api`: the base monolith "
            "(`backend/app/api/routes.py`) plus") in section
    opening = section.split("Every surface is backed by an HTTP route", 1)[1].split("needed).", 1)[0]
    assert "\u2014" not in opening and "\u2013" not in opening, opening
