"""Round 20 HUNT part 2 (SPEC 4.10.1, 4.10.4, 9.1 items 26 and 27, HUNT-D14, HUNT-D27): chat
reads the daily event review, the ``daily_review`` starter offers it, and ``search_logs`` and
``log_stats`` take a ``where`` condition in the filter grammar.

``hunt_reports`` needs ``hunts:read``, reads the ``hunts`` store only (never a source), and
its lead values are log data: they never license a third-party lookup. ``where`` is checked
under ``FieldPolicy.MODEL`` (``@role``, ``@source`` and ``@feed`` refused), compiled for one
Elasticsearch source with bound values, and admitted by the investigator's adapter through
its one ``ADAPTER_PASSTHROUGH_KEYS`` line."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest

from app.agents.chat_tools.hunt import HuntReportsTool
from app.agents.chat_tools.registry import LOG_TOOLS, build_toolbox
from app.agents.chat_tools.taint import TaintLedger
from app.engine.hunt_eval.corpus import SOURCE_SIEM, build_corpus, load_corpus
from app.es.fake import InMemoryESClient
from app.stores.hunts import INDEX_KEY, hunt_store_for, leads_key
from app.stores.memory import EsKVStore
from tests.test_chat_tools_support import RecordingAudit, make_ctx
from tests.test_hunt_chat_tools import NOW, WINDOW, _call

RUN = "hunt-0123456789ab"
LEAD = {"lead_id": f"{RUN}.00112233aabbccdd", "lead_key": "00112233aabbccdd", "methods": ["indicators"],
        "entity": {"kind": "ip", "value": "192.0.2.150"}, "pair": None, "score": {"total": 40, "components": []},
        "new": True, "earlier_reports": 0, "labels": [], "event_refs": [], "refs_dropped": 0, "event_total": 3,
        "event_total_basis": "exact", "record_kind": "event", "review_sample": True,
        "ai_note": {"text": "model text never shown to chat", "status": "written"}}


@pytest.fixture(scope="module")
def stack():
    return load_corpus(build_corpus(0, NOW, profile="review"))


async def _store(finished: datetime, *, kind: str = "scheduled", leads: int = 1) -> Any:
    store = hunt_store_for(EsKVStore(InMemoryESClient()))
    core = {"schema": 1, "run_id": RUN, "kind": kind, "reviewed_date": "2026-12-15", "fire_date": "2026-12-16",
            "zone": "UTC", "window": {"from": "2026-12-15T00:00:00Z", "to": "2026-12-16T00:00:00Z", "label": ""},
            "state": "succeeded", "started_at": "2026-12-16T06:00:04Z", "finished_at": finished.isoformat(),
            "slots": [{"slot": 1, "method": "Indicator sweep", "outcome": "validated", "reads": 1, "leads": 1}],
            "leads": [LEAD] if leads else []}
    await store.write_report(RUN, core, {"run_id": RUN, "queries": [], "random_review": None, "telemetry": []})
    summary = {k: core[k] for k in ("run_id", "kind", "reviewed_date", "fire_date", "zone", "state", "started_at",
                                    "finished_at")}
    summary.update({"leads": leads, "new_leads": leads, "data_problems": 0, "failure_code": None})
    await store.mutate(INDEX_KEY, lambda _p, _r: {"rows": [summary]})
    row = {"lead_id": LEAD["lead_id"], "run_id": RUN, "reviewed_date": "2026-12-15", "entity": LEAD["entity"],
           "pair": None, "methods": ["indicators"], "score_total": 40, "new": True, "review_sample": True,
           "event_total": 3, "state": "open"}
    await store.mutate(leads_key("2026-12-15"), lambda _p, _r: {"rows": [row] if leads else [],
                                                                  "more_in_reports": 0})
    return store


async def _provider_for(store: Any) -> Any:
    async def provider() -> Any:
        return store
    return provider


async def test_hunt_reports_reads_the_store_and_never_licenses_a_lookup() -> None:
    store = await _store(datetime.now(timezone.utc))
    audit = RecordingAudit()
    ctx = make_ctx(audit=audit, hunts=await _provider_for(store))
    toolbox = build_toolbox(ctx)
    ledger = TaintLedger(max_log_reads=40)
    out = await toolbox.execute("hunt_reports", {}, turn_id="t1", step=1, ordinal=1, taint=ledger)
    assert out.status == "ok", out.error
    obs = out.observation
    assert obs["report"]["run_id"] == RUN and obs["leads"][0]["entity"]["value"] == "192.0.2.150"
    assert obs["link"] == f"#/hunts?run={RUN}"
    assert "ai_note" not in str(obs) and "model text never shown" not in str(obs)
    ledger.observe(out.artifacts) if hasattr(out, "artifacts") else None
    assert not ledger.permits("192.0.2.150")
    assert "hunt_reports" not in LOG_TOOLS and HuntReportsTool.requires == (("hunts", "read"),)
    leads = await toolbox.execute("hunt_reports", {"kind": "leads"}, turn_id="t1", step=2, ordinal=1, taint=ledger)
    assert leads.status == "ok" and leads.observation["leads"][0]["lead_id"] == LEAD["lead_id"]
    missing = await toolbox.execute("hunt_reports", {"kind": "report"}, turn_id="t1", step=3, ordinal=1,
                                    taint=ledger)
    assert missing.status != "ok"


async def test_hunt_reports_needs_hunts_read() -> None:
    store = await _store(datetime.now(timezone.utc))
    ctx = make_ctx(hunts=await _provider_for(store),
                   grants=frozenset(g for g in make_ctx().grants if g != ("hunts", "read")))
    names = {t.name for t in build_toolbox(ctx).tools} if hasattr(build_toolbox(ctx), "tools") else set()
    out = await build_toolbox(ctx).execute("hunt_reports", {}, turn_id="t1", step=1, ordinal=1,
                                           taint=TaintLedger(max_log_reads=40))
    assert out.status != "ok" and "hunt_reports" not in names


async def test_the_daily_review_starter_reads_a_fresh_scheduled_report() -> None:
    from app.engine import chat_starters as cs
    from app.engine.chat_starters import starter_from_template

    now = datetime.now(timezone.utc)
    fresh = await _store(now - timedelta(hours=2))
    b = SimpleNamespace(ctx=SimpleNamespace(hunts=await _provider_for(fresh)), now=now)
    row = await cs._daily_review_summary(b)  # noqa: SLF001
    assert row is not None and row["leads"] == 1
    stale = await _store(now - timedelta(hours=40))
    b.ctx.hunts = await _provider_for(stale)
    assert await cs._daily_review_summary(b) is None  # noqa: SLF001
    empty = await _store(now - timedelta(hours=1), leads=0)
    b.ctx.hunts = await _provider_for(empty)
    assert await cs._daily_review_summary(b) is None  # noqa: SLF001
    demo = await _store(now - timedelta(days=5), kind="demo")
    b.ctx.hunts = await _provider_for(demo)
    assert (await cs._daily_review_summary(b))["kind"] == "demo"  # noqa: SLF001
    card = starter_from_template("daily_review", {"n": 3, "k": 1}, reason_slots={"date": "2026-12-15"})
    assert card.prompt.startswith("Walk me through this morning's daily event review: 3 leads, 1 new.")
    assert card.reason == "Review of 2026-12-15" and list(card.tools) == ["hunt_reports"]
    needs = cs.FAMILY_NEEDS["daily_review"]
    assert needs.kind == "platform" and needs.permissions == (("hunts", "read"),) and needs.tools == ("hunt_reports",)
    assert cs.FAMILY_ORDER.index("daily_review") == cs.FAMILY_ORDER.index("platform") + 1
    assert cs.BASE["daily_review"] == 38 and cs.FAMILY_NEEDS["hunt"].permissions == (("sources", "read"),)


async def test_a_one_lead_morning_offers_the_one_lead_wording() -> None:
    """Review of the Round 20 integration (DOC-5): one lead reads "1 lead", never "1 leads"."""
    from app.engine import chat_starters as cs
    from app.engine.chat_starters import starter_from_template

    now = datetime.now(timezone.utc)
    store = await _store(now - timedelta(hours=2), leads=1)
    asked: list[str] = []

    def card(template_id: str, slots: Any = None, **kw: Any) -> Any:
        asked.append(template_id)
        return starter_from_template(template_id, slots, **kw)

    b = SimpleNamespace(ctx=SimpleNamespace(hunts=await _provider_for(store)), now=now, card=card)
    built = await cs._family_daily_review(b)  # noqa: SLF001
    assert asked == ["daily_review_one"]
    starter = built.candidate.starter
    assert starter.prompt.startswith("Walk me through this morning's daily event review: 1 lead, 1 new.")


# --------------------------------------------------------------------------- #
# ``where`` on search_logs and log_stats (HUNT-D27)
# --------------------------------------------------------------------------- #
def _where_in(body: dict[str, Any], field: str) -> bool:
    return field in str(body.get("query"))


async def test_search_logs_compiles_where_for_one_source(stack, monkeypatch) -> None:
    sent: list[dict[str, Any]] = []
    client = stack.clients[SOURCE_SIEM]
    original = client.search_logs

    async def spy(index: str, body: dict[str, Any]) -> Any:
        sent.append(body)
        return await original(index, body)

    monkeypatch.setattr(client, "search_logs", spy)
    out, audit = await _call(stack, "search_logs", {"source_id": SOURCE_SIEM, "window": WINDOW,
                                                    "where": 'event.outcome:failure AND user.name:"svc-backup"'})
    assert out.status == "ok", out.error
    assert sent and any(_where_in(b, "svc-backup") for b in sent)
    stats, _ = await _call(stack, "log_stats", {"source_id": SOURCE_SIEM, "window": WINDOW, "group_by": ["user"],
                                               "where": "event.outcome:failure"})
    assert stats.status == "ok", stats.error


@pytest.mark.parametrize("where", ["@role:alerts", "@source:corpus-siem", "not.a.model.field:x"])
async def test_where_refuses_role_source_and_fields_outside_the_list(stack, where) -> None:
    out, _ = await _call(stack, "search_logs", {"source_id": SOURCE_SIEM, "window": WINDOW, "where": where})
    assert out.status != "ok" and "where" in (out.error or "")


async def test_where_needs_one_elasticsearch_source(stack) -> None:
    out, _ = await _call(stack, "log_stats", {"all_sources": True, "window": WINDOW, "where": "event.outcome:failure"})
    assert out.status != "ok" and "one Elasticsearch source" in (out.error or "")


def test_the_adapter_admits_where_through_its_one_line() -> None:
    from app.agents.investigator_logs import ADAPTER_PASSTHROUGH_KEYS, _schema, tool_keys

    assert "where" in ADAPTER_PASSTHROUGH_KEYS
    assert "where" in tool_keys("search_logs") and "where" in tool_keys("log_stats")
    assert "where" not in tool_keys("investigate_entity")
    assert _schema("log_stats")["properties"]["where"] == {"type": "string", "maxLength": 2048}


def test_the_compiled_where_rides_the_log_filter_query() -> None:
    from app.agents.chat_tools.logs import SearchLogsInput, _structured_query, where_scope
    from app.agents.chat_tools.common import Window
    from app.config import Preferences
    from app.connectors.elastic import LogFilterQuery, _log_filter_clauses

    args = SearchLogsInput(where="event.outcome:failure")
    clause = {"term": {"event.outcome": "failure"}}
    conn = SimpleNamespace(carve_outs_native=lambda: True)
    now = datetime.now(timezone.utc)
    window = Window(time_from="now-1d", time_to="now", start=now - timedelta(days=1), end=now, hours=24, label="1 day",
                    source="input")
    with where_scope((clause, "event.outcome : \"failure\"")):
        query = _structured_query(args, window, size=10, conn=conn)
    assert isinstance(query, LogFilterQuery) and query.where_clause == clause
    clauses, kql = _log_filter_clauses(Preferences(), query)
    assert clause in clauses and 'event.outcome : "failure"' in kql
    plain = _structured_query(args, window, size=10, conn=conn)
    assert not isinstance(plain, LogFilterQuery) or plain.where_clause is None
