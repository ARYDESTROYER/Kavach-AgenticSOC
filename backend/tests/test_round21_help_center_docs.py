"""Round 21 integration review: Help Center pages held to the code they describe.

Each case pairs a Help Center page with the constant or behaviour it states, so a page that
falls behind the code fails here rather than in front of an operator:

* CON-2: ``intelligence/runbooks.md`` documents ``pattern:`` rule entries with the bounds
  ``engine/runbook_model.py`` validates and ``engine/runbook_match.py`` matches, its examples
  are valid patterns that match what the page says, its startup log sentence says what
  ``engine/runbook_select.scan_legacy_pattern_ids`` counts, and ``reference/api.md`` names the
  validation warnings ``engine/runbook_catalog.py`` returns.
* CON-4, EXP-3, REC-2 (ruling I4): while ``config.RUNBOOK_SELECTION_AVAILABLE_MODES`` holds
  Rules alone, ``intelligence/runbooks.md`` and ``reference/configuration.md`` say the
  trial-ending save, the Demo session sentence and the method fields apply only once another
  method can be chosen, and name the fields by the labels the Console gives them and the
  methods ``fieldsFor`` shows each under.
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
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from types import SimpleNamespace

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
#: The qualifier that opens every sentence about changing the method (ruling I4).
ONCE_ANOTHER = "Once a method other than the one in use can be chosen"
#: Phrases that describe a change of method, which no save can make with Rules alone.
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


def _qualified(paragraphs: list[str]) -> None:
    hits = 0
    for paragraph in paragraphs:
        for phrase in METHOD_CHANGE_PHRASES:
            at = paragraph.find(phrase)
            if at < 0:
                continue
            hits += 1
            start = paragraph.find(ONCE_ANOTHER)
            assert 0 <= start < at, f"'{phrase}' is not qualified by '{ONCE_ANOTHER}': {paragraph[:200]}"
    assert hits, "no sentence about a change of method was found"


def test_this_release_offers_rules_alone() -> None:
    """The pages below are written for one available method. When a second method ships,
    reword them (and the RBS AS-BUILT section 39 list) and change these cases with them."""
    assert RUNBOOK_SELECTION_AVAILABLE_MODES == ("rules",)


def test_the_runbooks_page_qualifies_every_change_of_method() -> None:
    section = _section(_page(RUNBOOKS), "### Selection methods")
    _qualified(_paragraphs(section))
    flat = _flat(section)
    assert "with the values on the page before you save them" not in flat
    assert "While Rules is the only method, as in this release, no save changes the method" in flat


def test_the_runbooks_page_says_settings_shows_no_method_field_with_rules_alone() -> None:
    flat = _flat(_section(_page(RUNBOOKS), "### Selection methods"))
    assert "while Rules is the only method it shows none of them" in flat
    for constant in ("FIELD_MIN_SCORE", "FIELD_SOURCE_TECHNIQUES"):
        assert f"**{_console_label(constant)}**" in flat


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


def test_the_configuration_page_qualifies_every_change_of_method() -> None:
    page = _page(CONFIGURATION)
    start = page.index("**How a runbook is chosen** (`runbooks.selection`")
    end = page.index("**Runbook trials** (`runbooks.trial`")
    paragraphs = _paragraphs(page[start:end])
    _qualified(paragraphs)
    flat = " ".join(paragraphs)
    assert "no write changes `mode`, so none ends a trial" in flat
    assert "it shows a key's field only under a method that uses it" in flat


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
# NP-DOCS-V1-2 (ruling I54): no read claim beyond the manifests
# --------------------------------------------------------------------------- #
#: The pages held to the pull connector manifests: the compatibility page and the README's
#: stage list, which said "Three pull connectors read your SIEM or log store".
_READ_CLAIM_PAGES = (DOCS / COMPATIBILITY, ROOT / "README.md")
_NUMBER_WORDS = {word: number for number, word in _COUNT_WORDS.items()}
#: A read verb, never the adjective in "read-only" or the noun in "read path" or "read access".
_READ_VERB = re.compile(
    r"\b(?:can (?:also )?read|reads?|reading)\b(?![- ](?:only|path|access|support)\b)", re.IGNORECASE
)
#: How the pages say a connector is not read.
_NOT_READ = re.compile(r"\bnot read(?:able)?\b|\bcannot read\b|\breads Elasticsearch only\b", re.IGNORECASE)
#: A count of pull connectors that read, such as "Three pull connectors read".
_COUNTED_READ = re.compile(
    r"\b(\d+|one|two|three|four|five) pull connectors? (?:\([^)]*\) )?(?:can (?:also )?)?read\b",
    re.IGNORECASE,
)


def _sentences(text: str) -> list[str]:
    """The sentences of a Markdown page: each paragraph folded and split after ``.``, ``;`` or
    ``:``, and each table row on its own, so a table never runs into one long sentence."""
    out: list[str] = []
    for block in re.split(r"\n\s*\n", text):
        lines = [line for line in block.splitlines() if line.strip()]
        if lines and all(line.lstrip().startswith("|") for line in lines):
            out.extend(lines)
        else:
            out.extend(re.split(r"(?<=[.;:])\s", _flat(block).strip()))
    return out


def _read_claims(text: str) -> list[str]:
    """The sentences of ``text`` that say more pull connectors are read than the manifests mark
    ``supported``: one that names a connector marked ``not_yet`` beside a read verb and does not
    say it is not read, or one that counts more pull connectors reading than read."""
    manifests = _pull_manifests()
    read = sum(1 for m in manifests if m.read_support == "supported")
    not_yet = [_PULL_NAMES[m.source_type.value].split()[0] for m in manifests if m.read_support == "not_yet"]
    claims: list[str] = []
    for sentence in _sentences(text):
        if (any(name in sentence for name in not_yet) and _READ_VERB.search(sentence)
                and not _NOT_READ.search(sentence)):
            claims.append(sentence)
            continue
        for match in _COUNTED_READ.finditer(sentence):
            word = match.group(1).lower()
            if (int(word) if word.isdigit() else _NUMBER_WORDS[word]) > read:
                claims.append(sentence)
                break
    return claims


def test_no_page_says_more_pull_connectors_are_read_than_the_manifests_mark() -> None:
    """The compatibility page and the README say only what the pull connector manifests say:
    no sentence names OpenSearch or the Wazuh indexer (``read_support`` ``not_yet``) as read,
    and none counts more pull connectors reading than read. The README's first stage said
    three pull connectors read the SIEM."""
    for path in _READ_CLAIM_PAGES:
        assert _read_claims(path.read_text(encoding="utf-8")) == [], path.name


def test_the_read_claim_guard_flags_the_shapes_the_pages_used() -> None:
    """The guard flags each shape of the claim seen on a page (a count that reads, a connector
    a deployment "can read", one a sentence says it reads through) and passes the sentences
    that say a connector is registered but not read."""
    for claim in (
        "Three pull connectors read your SIEM or log store with a read-only, scoped key.",
        "A PostgreSQL deployment can read Elasticsearch/OpenSearch/Wazuh or accept only pushed events;",
        "One deployment can read from Elasticsearch, OpenSearch, Wazuh, a webhook, syslog, Kafka, and more.",
        "Agentic SOC reads security sources through 3 pull connectors (Elasticsearch, OpenSearch, "
        "and the Wazuh indexer) with a read-only, scoped key.",
    ):
        assert _read_claims(claim) == [claim], claim
    for fine in (
        "Three pull connectors are registered: this backend reads Elasticsearch with a read-only, "
        "scoped key, and OpenSearch and the Wazuh indexer can be saved but are not read yet.",
        "An OpenSearch or Wazuh Indexer source saves, but this backend reads Elasticsearch only.",
        "Pull, read-only key for Elasticsearch, OpenSearch and Wazuh.",
        "Pull connectors read your log stores with a read-only key and never modify them.",
        "OpenSearch and Wazuh sources are not read.",
        "OpenSearch and Wazuh indexer guides wait for their read path.",
        "| SIEM and log stores | Elasticsearch, OpenSearch, Wazuh indexer | Pull, read-only key |",
    ):
        assert _read_claims(fine) == [], fine


# --------------------------------------------------------------------------- #
# NP-DOCS-V1-3 (ruling I54): the enrichment provider count
# --------------------------------------------------------------------------- #
def test_the_compatibility_page_counts_the_built_in_enrichment_providers() -> None:
    """``reference/compatibility.md`` gives the number of built-in enrichment provider classes
    the registry registers (``enrichment/providers.BUILTIN_PROVIDERS``, each registered by
    ``enrichment/registry``); it said 19, the count before Round 11's providers."""
    from app.enrichment.providers import BUILTIN_PROVIDERS
    from app.enrichment.registry import get_provider_registry

    count = len(BUILTIN_PROVIDERS)
    assert len({cls.name for cls in BUILTIN_PROVIDERS}) == count
    assert {cls.name for cls in BUILTIN_PROVIDERS} <= set(get_provider_registry().names())
    section = _flat(_section(_page(COMPATIBILITY), "## Models and enrichment"))
    assert f"Agentic SOC registers {count} built-in enrichment provider classes." in section
    assert re.findall(r"registers (\d+) (?:built-in )?enrichment provider", section) == [str(count)]
