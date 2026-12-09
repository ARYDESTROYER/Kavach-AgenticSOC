"""Round 18 integration review: the records the three packages left out of step.

Each check reads a code fact first, then the record that states it, so the Help Center and
the repository docs keep saying what the merged tree does:

- no Help Center page links to a file the Help Center build leaves out (a link there is a
  404 in the bundled Help Center);
- the API reference and the chat SPEC give the audit rows a chat lookup really writes;
- every ``chat_agent`` key is in the configuration reference, and the Settings page lists
  the Log reads group;
- the risk breadcrumbs stay on one source line, so the knowledge corpus keeps their
  Console links;
- the Settings layout table names the renamed "Correlation, risk, auto-close" section, and
  the risk factors are placed on the Summary, not the inspector;
- the Summary descriptions match the as-built reading (techniques, the gate caption, the
  finding marks, Scope's bars, the Related dots), and the case title rule matches the
  phone header;
- the Demo page names the sixth, Elasticsearch, source.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import app
from app.agents.chat_tools.registry import MAX_READ_AUDIT_ROWS
from app.config import ChatAgentConfig

REPO_ROOT = Path(app.__file__).resolve().parents[2]
DOCS = REPO_ROOT / "docs"
WEBUI = REPO_ROOT / "webui" / "src"
KNOWLEDGE = REPO_ROOT / "backend" / "app" / "knowledge" / "app_docs.json"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def _excluded() -> list[str]:
    """The ``exclude_docs`` patterns of ``mkdocs.yml`` (comments dropped)."""
    lines = _read(REPO_ROOT / "mkdocs.yml").splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("exclude_docs:"))
    out: list[str] = []
    for line in lines[start + 1:]:
        if line and not line.startswith(" "):
            break
        entry = line.strip()
        if entry and not entry.startswith("#"):
            out.append(entry)
    return out


def _is_excluded(rel: str, patterns: list[str]) -> bool:
    return any(rel == p or (p.endswith("/") and rel.startswith(p)) for p in patterns)


def test_no_help_center_page_links_to_an_excluded_file() -> None:
    patterns = _excluded()
    assert "TROUBLESHOOTING.md" in patterns
    broken: list[str] = []
    for page in sorted(DOCS.rglob("*.md")):
        rel = page.relative_to(DOCS).as_posix()
        if _is_excluded(rel, patterns):
            continue
        for target in re.findall(r"\]\(([^)\s#]+\.md)(?:#[^)]*)?\)", _read(page)):
            if "://" in target:
                continue
            resolved = (page.parent / target).resolve()
            try:
                linked = resolved.relative_to(DOCS.resolve()).as_posix()
            except ValueError:
                continue
            if _is_excluded(linked, patterns):
                broken.append(f"{rel} -> {target}")
    assert not broken, broken


def test_the_entity_troubleshooting_entry_is_in_the_help_center() -> None:
    page = _flat(_read(DOCS / "operations" / "troubleshooting.md"))
    assert "## Chat finds nothing for an IP, user or host that is in your logs" in _read(
        DOCS / "operations" / "troubleshooting.md")
    for words in ("related.ip", "config.entity_fields", "scripts/probe_entity_fields.py", "mapped as `ip`"):
        assert words in page, words
    chat = _read(DOCS / "analyst" / "chat.md")
    assert "../operations/troubleshooting.md#chat-finds-nothing-for-an-ip-user-or-host-that-is-in-your-logs" in chat


def test_the_audit_rows_a_lookup_writes_are_stated_as_the_code_writes_them() -> None:
    field = ChatAgentConfig.model_fields["max_log_reads_per_turn"]
    most = next(m.le for m in field.metadata if getattr(m, "le", None) is not None)
    assert MAX_READ_AUDIT_ROWS == most == 400
    api_md = _flat(_read(DOCS / "reference" / "api.md"))
    spec = _flat(_read(DOCS / "research" / "2026-10-chat-revamp" / "SPEC.md"))
    for text in (api_md, spec):
        assert "at most 16 per" not in text
        assert "more_source_ids" in text and "read_window" in text
    assert "A lookup writes up to 400 rows" in api_md
    assert "up to 400 per call" in spec


def test_every_chat_agent_key_is_in_the_configuration_reference() -> None:
    reference = _read(DOCS / "reference" / "configuration.md")
    missing = [key for key in ChatAgentConfig.model_fields if f"| `{key}` |" not in reference]
    assert not missing, missing
    row = next(line for line in reference.splitlines() if line.startswith("| `max_log_reads_per_turn` |"))
    assert "| 40 | 1 to 400 | Both |" in row
    settings = _flat(_read(DOCS / "administration" / "settings.md"))
    assert "**Log reads:** **Source reads per question** (40 by default, 1 to 400)" in settings
    assert "title=\"Log reads\"" in _read(WEBUI / "soc" / "pages" / "settings" / "chat-agent.tsx")


def test_the_risk_breadcrumbs_keep_their_console_links() -> None:
    for page in ("kpi-glossary.md", "explainable-numbers.md"):
        text = _read(DOCS / "analyst" / page)
        for crumb in re.findall(r"\*\*Settings → General → Correlation, risk, auto-close[^*]*\*\*", text, re.S):
            assert "\n" not in crumb, (page, crumb)
    chunks = json.loads(_read(KNOWLEDGE))
    chunks = chunks["chunks"] if isinstance(chunks, dict) else chunks
    consoles = {c["id"]: set(c.get("console") or []) for c in chunks}
    for chunk_id in ("analyst/kpi-glossary#risk-score:0", "analyst/explainable-numbers#the-risk-score:0"):
        assert {"settings:detection.detection-risk", "settings:detection.detection-asset"} <= consoles[chunk_id]


def test_the_usage_guide_names_the_renamed_section_and_places_the_factors() -> None:
    meta = _read(WEBUI / "soc" / "pages" / "settings" / "settings-sections-meta.ts")
    assert "title: 'Correlation, risk, auto-close'" in meta
    usage = _read(DOCS / "USAGE.md")
    general = next(line for line in usage.splitlines() if line.startswith("| **General** |"))
    assert "· Correlation, risk, auto-close ·" in general and "· Detection ·" not in general
    flat = _flat(usage)
    assert "Risk factors, severity and the SLA are in the case facts' Signal section" not in flat
    assert "the recorded risk factors are drawn in the Summary's Situation band" in flat


def test_the_summary_descriptions_match_the_as_built_reading() -> None:
    chain = _read(WEBUI / "soc" / "pages" / "casedetail" / "summary" / "chain-model.ts")
    assert "export const FULL_STRIP_AT = 4;" in chain
    related = _read(WEBUI / "soc" / "pages" / "casedetail" / "summary" / "related-model.ts")
    assert "export const MIX_BAR_AT = 4;" in related
    case_manager = _flat(_read(DOCS / "analyst" / "case-manager.md"))
    assert "the full row of fifteen tactics draws from four techniques under three or more tactics" in case_manager
    assert "the full row of fifteen tactics for three or more" not in case_manager
    assert "each marked Found on a true positive or a case that needs a person, otherwise Finding" in case_manager
    assert "event count bars show only when the counts differ" in case_manager
    assert "one dot per case up to three and a bar of their verdicts from four" in case_manager
    assert "Meets bar 85% and ceiling 30 · today's policy" in case_manager
    assert "with what the policy did before it under it" not in case_manager
    investigation = _flat(_read(DOCS / "analyst" / "investigation.md"))
    assert "with one sentence saying whether the confidence and the risk together meet it" not in investigation
    demo = _flat(_read(DOCS / "getting-started" / "demo.md"))
    assert "changes the gate meter and its caption on a case's Summary" in demo


def test_the_case_title_rule_matches_the_phone_header() -> None:
    detail = _read(WEBUI / "soc" / "pages" / "CaseDetail.tsx")
    assert "line-clamp-2" in detail and "@[40rem]/case:truncate" in detail
    standard = _flat(_read(DOCS / "development" / "ui-standard.md"))
    assert "one line at every width, truncating first" not in standard
    assert "below it, up to two lines clamped inside the 44px row" in standard
    case_manager = _flat(_read(DOCS / "analyst" / "case-manager.md"))
    assert "Its first line holds the title (one line, or up to two on a phone-width pane" in case_manager


def test_the_demo_page_names_the_elasticsearch_source() -> None:
    from app.engine.demo_elastic import DemoElasticSource

    assert DemoElasticSource(1337).overlay_row()["display_name"] == "Elasticsearch (ECS logs)"
    demo = _flat(_read(DOCS / "getting-started" / "demo.md"))
    assert "A sixth source, **Elasticsearch (ECS logs)**" in demo
    assert "inspect the six sources" in demo and "inspect the five simulated source types and" not in demo
