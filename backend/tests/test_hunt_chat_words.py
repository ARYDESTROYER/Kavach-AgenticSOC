"""Review of the Round 20 integration (DEMO-5, DOC-3, CX-4, CX-5, DOC-4): chat names the daily
event review's methods, hunts, entity kinds and day with the Hunts page's words, and links the page.

``hunt_reports`` used the report's raw method ids ("random", "first_seen"), library hunt ids
("hunt-auth-spray"), entity kinds ("ip") and ISO dates, where the Hunts page shows "Random
review", the hunt's title, "Address" and "Tuesday 15 Dec 2026". The observation keeps the ids for
the model; the tables a person reads use the words. The Python word table mirrors
``webui/src/soc/hunts/text.ts`` and the golden test below keeps the two from drifting. The answer
links the Hunts page (a console link under ``hunts:read``) and its leads table opens the report.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.agents.blocks import validate_blocks
from app.agents.chat_tools.hunt import ENTITY_KIND_WORDS, METHOD_WORDS, method_word, review_day
from app.agents.chat_tools.registry import build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.es.fake import InMemoryESClient
from app.hunts.library import hunt_by_id
from app.stores.hunts import INDEX_KEY, hunt_store_for, leads_key
from app.stores.memory import EsKVStore
from tests.test_chat_tools_support import make_ctx

TEXT_TS = Path(__file__).resolve().parents[2] / "webui" / "src" / "soc" / "hunts" / "text.ts"
RUN = "hunt-0123456789ab"
SPRAY = "hunt-auth-spray"


def _ts_record(name: str, source: str) -> dict[str, str]:
    """The entries of ``export const <name>: Record<string, string> = { ... };`` in ``text.ts``,
    a ``SLOT_NAMES['n']`` value resolved through ``SLOT_NAMES``."""
    body = re.search(rf"export const {name}: Record<string, string> = \{{(.*?)\n\}};", source, re.S)
    assert body, name
    slots = _ts_record("SLOT_NAMES", source) if name != "SLOT_NAMES" else {}
    out: dict[str, str] = {}
    for key, literal, slot in re.findall(r"^\s*'?([\w]+)'?:\s*(?:'([^']*)'|SLOT_NAMES\['(\d)'\]),", body.group(1),
                                         re.M):
        out[key] = literal if literal else slots[slot]
    return out


def test_the_word_tables_are_the_hunts_pages() -> None:
    source = TEXT_TS.read_text(encoding="utf-8")
    assert METHOD_WORDS == _ts_record("METHOD_WORDS", source)
    assert ENTITY_KIND_WORDS == _ts_record("ENTITY_KIND_WORDS", source)


def test_a_method_reads_as_the_page_names_it() -> None:
    assert method_word("random") == "Random review" and method_word("first_seen") == "First-seen pairs"
    hunt = hunt_by_id(SPRAY)
    assert hunt is not None and method_word(SPRAY) == hunt.name == "Password spraying from one source"
    assert method_word("something-else") == "something-else"
    assert review_day("2026-12-15") == "Tuesday 15 Dec 2026" and review_day("not a day") == "not a day"


LEAD = {"lead_id": f"{RUN}.00112233aabbccdd", "lead_key": "00112233aabbccdd",
        "methods": ["random", "first_seen", SPRAY], "entity": {"kind": "ip", "value": "192.0.2.150"},
        "pair": {"kind": "network", "value": "203.0.113.0/24"}, "score": {"total": 40, "components": []},
        "new": True, "earlier_reports": 0, "labels": [], "event_refs": [], "refs_dropped": 0, "event_total": 3,
        "event_total_basis": "exact", "record_kind": "event", "review_sample": True}


async def _store() -> Any:
    store = hunt_store_for(EsKVStore(InMemoryESClient()))
    core = {"schema": 1, "run_id": RUN, "kind": "scheduled", "reviewed_date": "2026-12-15",
            "fire_date": "2026-12-16", "zone": "UTC",
            "window": {"from": "2026-12-15T00:00:00Z", "to": "2026-12-16T00:00:00Z", "label": ""},
            "state": "succeeded", "started_at": "2026-12-16T06:00:04Z",
            "finished_at": datetime.now(timezone.utc).isoformat(),
            "slots": [{"slot": 4, "method": "Random review", "outcome": "validated", "reads": 1, "leads": 1},
                      {"slot": 5, "method": "Library hunt", "hunt_id": SPRAY, "outcome": "invalidated",
                       "reads": 2, "leads": 0}],
            "leads": [LEAD]}
    await store.write_report(RUN, core, {"run_id": RUN, "queries": [], "random_review": None, "telemetry": []})
    summary = {k: core[k] for k in ("run_id", "kind", "reviewed_date", "fire_date", "zone", "state", "started_at",
                                    "finished_at")}
    summary.update({"leads": 1, "new_leads": 1, "data_problems": 0, "failure_code": None})
    await store.mutate(INDEX_KEY, lambda _p, _r: {"rows": [summary]})
    row = {"lead_id": LEAD["lead_id"], "run_id": RUN, "reviewed_date": "2026-12-15", "entity": LEAD["entity"],
           "pair": LEAD["pair"], "methods": LEAD["methods"], "score_total": 40, "new": True, "review_sample": True,
           "event_total": 3, "state": "open"}
    await store.mutate(leads_key("2026-12-15"), lambda _p, _r: {"rows": [row], "more_in_reports": 0})
    return store


async def _run(inp: dict[str, Any]) -> Any:
    store = await _store()

    async def provider() -> Any:
        return store

    toolbox = build_toolbox(make_ctx(hunts=provider))
    out = await toolbox.execute("hunt_reports", inp, turn_id="t1", step=1, ordinal=1,
                                taint=TaintLedger(max_log_reads=40))
    assert out.status == "ok", out.error
    return out


async def test_the_report_tables_use_the_pages_words_and_the_observation_keeps_the_ids() -> None:
    out = await _run({})
    leads, methods = out.artifacts
    assert leads.title == "Daily event review of Tuesday 15 Dec 2026 (UTC)"
    assert leads.data["rows"][0][:3] == ["Address 192.0.2.150", "Network 203.0.113.0/24",
                                         "Random review, First-seen pairs, Password spraying from one source"]
    assert [r[1] for r in methods.data["rows"]] == ["Random review", "Password spraying from one source"]
    flat = repr(leads.data["rows"]) + repr(methods.data["rows"])
    for raw in ("random", "first_seen", SPRAY, "'ip ", "2026-12-15"):
        assert raw not in flat, raw
    # The model still reads the ids (and the words beside them).
    lead = out.observation["leads"][0]
    assert lead["methods"] == ["random", "first_seen", SPRAY]
    assert lead["methods_words"] == ["Random review", "First-seen pairs", "Password spraying from one source"]
    assert [s["method"] for s in out.observation["slots"]] == ["Random review", SPRAY]


async def test_the_answer_links_the_hunts_page_and_the_table_opens_the_report() -> None:
    out = await _run({})
    assert list(out.console_links) == ["page:hunts"]
    blocks, _ = validate_blocks([{
        "type": "table", "id": "b1", "title": out.artifacts[0].title, "provenance": "source",
        "artifact_kind": "table", "allowed_views": ["table"], "columns": out.artifacts[0].data["columns"],
        "rows": out.artifacts[0].data["rows"], "open_in": out.artifacts[0].data["open_in"]}])
    assert blocks[0]["open_in"] == {"page": "hunts", "opts": {"run": RUN}}
    leads = await _run({"kind": "leads"})
    assert list(leads.console_links) == ["page:hunts.leads"]
    assert leads.observation["link"] == f"#/hunts?tab=leads&run={RUN}"
    assert "from=" not in leads.observation["link"]
    assert leads.artifacts[0].title == "Leads of Tuesday 15 Dec 2026"
    assert leads.artifacts[0].data["open_in"] == {"page": "hunts", "opts": {"tab": "leads", "run": RUN}}


async def test_the_demo_review_answer_reads_as_the_hunts_page(monkeypatch) -> None:
    """The seeded Demo's answer (the planner plays the model): the page's words, the window it
    read, a link to the Hunts page, and no advice to grade a read-only Demo report."""
    from types import SimpleNamespace

    import app.llm.providers as providers
    from app.agents.chat_tools.registry import catalogue_grant_pairs
    from app.models import ChatRequest
    from tests.test_chat_tools_support import build_demo_state

    monkeypatch.setattr(providers, "DEMO_STREAM_DELAY_S", 0)
    state = await build_demo_state()
    try:
        question = "Walk me through this morning's daily event review"
        request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(tlsoc=state)), cookies={}, headers={})
        ctx = await state.build_chat_tool_context(request, ChatRequest(message=question),
                                                  grants=catalogue_grant_pairs())
        response = await state.chat_engine.chat(question, state.execution_prefs, tool_context=ctx, origin="user")
    finally:
        await state.shutdown()
    answer = response.answer
    assert re.match(r"The daily event review of (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) "
                    r"\d{1,2} [A-Z][a-z]{2} \d{4} \(UTC\) found \*\*", answer), answer[:200]
    assert " It read the event logs from " in answer
    assert "Grade the review sample" not in answer and "Open the report on the Hunts page" in answer
    for raw in ("found by random", "found by first_seen", "found by indicators", "hunt-auth", "- ip `",
                "- user `", "found nothing; hunt-"):
        assert raw not in answer, raw
    assert re.search(r"- (Address|User|Host) `", answer)
    assert "page:hunts" in [link.id for link in response.console_links]
    table = next(b for b in response.blocks if str(b.get("title") or "").startswith("Daily event review of "))
    assert (table.get("open_in") or {}).get("page") == "hunts"
