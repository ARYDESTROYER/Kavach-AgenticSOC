"""Round 20 (LOGS SPEC 4.1, C12): the ``investigator_logs`` configuration and the two log read caps.

Part 1 step A holds C12: repair on load for every new field (a non-dict block, out-of-range
ints, bad enums, bad bools, the two caps above their maximum); 422 on out-of-range writes with
the field named; the ``mode_version`` migration moves a stored ``v1`` once only when the constant
is patched to 1, with no audit row and no notice; a settings write keeps the stamp. The adapter's
own items (C2 to C11, C14, C15) follow, on the adapter (``agents.investigator_logs``) over the fake
Elasticsearch client: the read cap, the opening read, aged-out sources, windows and the ladder, related
cases, the enrichment allowlist, ``es_query`` by id, ``surrounding_events``, the digest rule, the caps
at every reader, the deadlines and the fan-out check.
"""

from __future__ import annotations

import pytest

from app import config as config_mod
from app.config import (
    CAPS_MAXIMUMS,
    INVESTIGATOR_LOGS_INT_BOUNDS,
    CapsConfig,
    InvestigatorLogsConfig,
    Preferences,
)
from app.preferences_roundtrip import MIGRATION_STAMP_KEYS


# --------------------------------------------------------------------------- #
# Defaults and the caps the investigation runs under
# --------------------------------------------------------------------------- #
def test_the_defaults() -> None:
    logs = Preferences().investigator_logs
    assert (logs.mode, logs.sources, logs.max_window, logs.opening_read) == ("v1", "all", "30d", True)
    assert (logs.max_tool_calls, logs.max_tokens, logs.timeout_seconds) == (8, 120_000, 300)
    assert logs.enrich_counterparts is False and logs.mode_version == 0
    caps = Preferences().caps
    assert caps.max_log_reads_per_investigation == 12 and caps.max_log_reads_per_minute_per_source == 120
    assert CAPS_MAXIMUMS["max_log_reads_per_investigation"] == 100
    assert CAPS_MAXIMUMS["max_log_reads_per_minute_per_source"] == 6_000
    assert INVESTIGATOR_LOGS_INT_BOUNDS == {"max_tool_calls": (2, 20), "max_tokens": (1_000, None),
                                            "timeout_seconds": (30, None)}


def test_v1_keeps_its_caps_and_v2_takes_its_own() -> None:
    prefs = Preferences()
    assert prefs.investigation_caps() is prefs.caps
    v2 = Preferences.model_validate({"investigator_logs": {"mode": "v2", "max_tool_calls": 10,
                                                           "max_tokens": 50_000, "timeout_seconds": 200}})
    caps = v2.investigation_caps()
    assert (caps.max_tool_calls, caps.max_tokens, caps.timeout_seconds) == (10, 50_000, 200)
    assert v2.caps.max_tool_calls == CapsConfig().max_tool_calls  # the stored caps are unchanged


# --------------------------------------------------------------------------- #
# Repair on load
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("block", [None, "v2", 7, ["mode"]])
def test_a_non_dict_block_reads_the_defaults(block) -> None:
    prefs = Preferences.model_validate({"investigator_logs": block})
    assert prefs.investigator_logs == InvestigatorLogsConfig()


def test_every_field_is_repaired_never_rejected() -> None:
    prefs = Preferences.model_validate({"investigator_logs": {
        "mode": "v3", "sources": "some", "max_window": "90d", "opening_read": "yes",
        "enrich_counterparts": 1, "max_tool_calls": 99, "max_tokens": 5, "timeout_seconds": True,
    }, "auto_close": {"false_positive": {"enabled": False}}})
    logs = prefs.investigator_logs
    assert (logs.mode, logs.sources, logs.max_window) == ("v1", "all", "30d")
    assert logs.opening_read is True and logs.enrich_counterparts is False
    assert logs.max_tool_calls == 20 and logs.max_tokens == 1_000 and logs.timeout_seconds == 300
    # The rest of the stored document is preserved.
    assert prefs.auto_close.false_positive.enabled is False
    low = Preferences.model_validate({"investigator_logs": {"max_tool_calls": 0, "timeout_seconds": 3.7}})
    assert low.investigator_logs.max_tool_calls == 2 and low.investigator_logs.timeout_seconds == 30


def test_the_two_caps_are_clamped_to_their_maximum_on_load() -> None:
    prefs = Preferences.model_validate({"caps": {"max_log_reads_per_investigation": 1_000,
                                                 "max_log_reads_per_minute_per_source": 10**6}})
    assert prefs.caps.max_log_reads_per_investigation == 100
    assert prefs.caps.max_log_reads_per_minute_per_source == 6_000
    floor = Preferences.model_validate({"caps": {"max_log_reads_per_investigation": 0,
                                                 "max_log_reads_per_minute_per_source": 1}})
    assert floor.caps.max_log_reads_per_investigation == 1
    assert floor.caps.max_log_reads_per_minute_per_source == 10


_CAPS_DEFAULTS = {"max_log_reads_per_investigation": 12, "max_log_reads_per_minute_per_source": 120}


@pytest.mark.parametrize("key", sorted(_CAPS_DEFAULTS))
@pytest.mark.parametrize("raw", ["lots", None, 12.5, float("nan"), float("inf"), True, False, [3], {"n": 3}])
def test_a_malformed_stored_cap_reads_its_default(key, raw, caplog) -> None:
    """OPS-4: a malformed stored value of either Round 20 cap reads its default with one
    warning; the rest of the document is kept (it never fails the whole load)."""
    with caplog.at_level("WARNING", logger="tlsoc.config"):
        prefs = Preferences.model_validate({"caps": {key: raw},
                                            "auto_close": {"false_positive": {"enabled": False}}})
    assert getattr(prefs.caps, key) == _CAPS_DEFAULTS[key]
    assert prefs.auto_close.false_positive.enabled is False
    assert any(f"Preferences.caps.{key}=" in r.getMessage() and "default" in r.getMessage()
               for r in caplog.records)


@pytest.mark.parametrize(("raw", "read"), [(40, 40), (40.0, 40), ("40", 40), (" 40 ", 40), ("40.0", 40),
                                           ("1000", 100)])
def test_a_whole_stored_cap_reads_as_that_number(raw, read) -> None:
    prefs = Preferences.model_validate({"caps": {"max_log_reads_per_investigation": raw}})
    assert prefs.caps.max_log_reads_per_investigation == read


@pytest.mark.asyncio
async def test_a_malformed_cap_keeps_the_stored_sources_through_the_loader() -> None:
    """OPS-4: through the real loader, a stored document with a source and a malformed cap
    keeps the source (it used to read the full defaults)."""
    from app.constants import CONFIG_DOC_ID, CONFIG_INDEX
    from app.es.fake import InMemoryESClient
    from app.stores.config_store import ConfigStore

    es = InMemoryESClient()
    doc = Preferences.model_validate({"sources": [{"id": "src-a", "source_type": "elasticsearch", "display_name": "Main SIEM"}],
                                      "setup_complete": True}).model_dump(mode="json")
    doc["caps"]["max_log_reads_per_investigation"] = "lots"
    doc["caps"]["max_log_reads_per_minute_per_source"] = None
    await es.index_doc(CONFIG_INDEX, doc, doc_id=CONFIG_DOC_ID, refresh=True)
    loaded = await ConfigStore(es).load()
    assert [s.id for s in loaded.sources] == ["src-a"] and loaded.setup_complete is True
    assert loaded.caps.max_log_reads_per_investigation == 12
    assert loaded.caps.max_log_reads_per_minute_per_source == 120


# --------------------------------------------------------------------------- #
# The migration marker
# --------------------------------------------------------------------------- #
def test_nothing_moves_while_the_constant_is_zero() -> None:
    assert config_mod.CURRENT_INVESTIGATOR_LOGS_VERSION == 0
    prefs = Preferences.model_validate({"investigator_logs": {"mode": "v1", "mode_version": 5}})
    assert prefs.investigator_logs.mode == "v1" and prefs.investigator_logs.mode_version == 0


def test_a_stored_v1_moves_once_when_the_constant_is_one(monkeypatch, caplog) -> None:
    monkeypatch.setattr(config_mod, "CURRENT_INVESTIGATOR_LOGS_VERSION", 1)
    moved = Preferences.model_validate({"investigator_logs": {"mode": "v1"}})
    assert moved.investigator_logs.mode == "v2" and moved.investigator_logs.mode_version == 1
    # An absent block read v1, so it moves too (an upgrade from a build without the block).
    absent = Preferences.model_validate({})
    assert absent.investigator_logs.mode == "v2" and absent.investigator_logs.mode_version == 1
    stored = Preferences.model_validate({"investigator_logs": {"mode": "v1"}}).model_dump(mode="json")
    # Once: a later choice of v1 at the current version stays v1.
    stored["investigator_logs"]["mode"] = "v1"
    again = Preferences.model_validate(stored)
    assert again.investigator_logs.mode == "v1" and again.investigator_logs.mode_version == 1
    kept = Preferences.model_validate({"investigator_logs": {"mode": "v2", "mode_version": 0}})
    assert kept.investigator_logs.mode == "v2"


def test_the_stamp_is_a_migration_key() -> None:
    assert ("investigator_logs", "mode_version") in MIGRATION_STAMP_KEYS


# --------------------------------------------------------------------------- #
# Settings writes
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("body,detail", [
    ({"investigator_logs": "v2"}, "Invalid settings: investigator_logs must be an object"),
    ({"investigator_logs": {"mode": "v3"}},
     "Invalid settings: investigator_logs.mode must be v1 or v2 (received 'v3')"),
    ({"investigator_logs": {"sources": "some"}},
     "Invalid settings: investigator_logs.sources must be all or origin (received 'some')"),
    ({"investigator_logs": {"max_window": "90d"}},
     "Invalid settings: investigator_logs.max_window must be 24h, 7d or 30d (received '90d')"),
    ({"investigator_logs": {"opening_read": "yes"}},
     "Invalid settings: investigator_logs.opening_read must be true or false (received 'yes')"),
    ({"investigator_logs": {"max_tool_calls": 21}},
     "Invalid settings: investigator_logs.max_tool_calls must be between 2 and 20 (received 21)"),
    ({"investigator_logs": {"max_tokens": 999}},
     "Invalid settings: investigator_logs.max_tokens must be at least 1000 (received 999)"),
    ({"investigator_logs": {"timeout_seconds": 29.5}},
     "Invalid settings: investigator_logs.timeout_seconds must be at least 30 (received 29.5)"),
    ({"caps": {"max_log_reads_per_investigation": 101}},
     "Invalid settings: caps.max_log_reads_per_investigation must be at most 100 (received 101)"),
    ({"caps": {"max_log_reads_per_minute_per_source": 9}},
     "Invalid settings: caps.max_log_reads_per_minute_per_source must be at least 10 (received 9)"),
    # OPS-4: the load repair would hide a malformed value, so a write refuses it.
    ({"caps": {"max_log_reads_per_investigation": "lots"}},
     "Invalid settings: caps.max_log_reads_per_investigation must be a whole number from 1 to 100 "
     "(received 'lots')"),
    ({"caps": {"max_log_reads_per_investigation": True}},
     "Invalid settings: caps.max_log_reads_per_investigation must be a whole number from 1 to 100 "
     "(received True)"),
    ({"caps": {"max_log_reads_per_minute_per_source": 12.5}},
     "Invalid settings: caps.max_log_reads_per_minute_per_source must be a whole number from 10 to 6000 "
     "(received 12.5)"),
    ({"caps": {"max_log_reads_per_minute_per_source": None}},
     "Invalid settings: caps.max_log_reads_per_minute_per_source must be a whole number from 10 to 6000 "
     "(received None)"),
    ({"caps": {"max_log_reads_per_investigation": "500"}},
     "Invalid settings: caps.max_log_reads_per_investigation must be at most 100 (received '500')"),
])
def test_settings_writes_answer_422(client, body, detail) -> None:
    res = client.put("/api/settings", json=body)
    assert res.status_code == 422, res.text
    assert res.json()["detail"] == detail


def test_a_settings_write_keeps_the_stamp(client) -> None:
    state = client.app.state.tlsoc
    res = client.put("/api/settings", json={"investigator_logs": {"mode": "v2", "mode_version": 9}})
    assert res.status_code == 200, res.text
    assert state.prefs.investigator_logs.mode == "v2"
    assert state.prefs.investigator_logs.mode_version == 0
    res = client.put("/api/settings", json={"caps": {"max_log_reads_per_investigation": 40}})
    assert res.status_code == 200 and state.prefs.caps.max_log_reads_per_investigation == 40
    assert state.prefs.investigator_logs.mode == "v2"


# =========================================================================== #
# Part 1 step B: the adapter (C2 to C11, C14, C15)
# =========================================================================== #
import asyncio  # noqa: E402
import json  # noqa: E402
import random  # noqa: E402
import time  # noqa: E402

from app.agents import investigator_logs as IL  # noqa: E402
from app.connectors.elastic import clear_field_caps_cache  # noqa: E402
from app.constants import EntityType  # noqa: E402
from app.engine import log_explore  # noqa: E402
from app.es.fake import InMemoryESClient  # noqa: E402

from tests.investigator_logs_support import (  # noqa: E402
    IP,
    Audit,
    FakeState,
    Sent,
    budget,
    cluster,
    doc,
    member,
    prefs_for,
    source,
    tenant_run,
    two_source_state,
)


@pytest.fixture(autouse=True)
def _fresh_caches():
    clear_field_caps_cache()
    log_explore.clear_index_lists()
    yield
    clear_field_caps_cache()
    log_explore.clear_index_lists()


def _seven_sources() -> tuple[FakeState, list]:
    clients: dict[str, InMemoryESClient] = {}
    sources = []
    for n in range(1, 8):
        es = InMemoryESClient()
        es.add_log(f"s{n}-logs", doc(4), doc_id=f"x{n}")
        clients[f"s{n}"] = es
        sources.append(source(f"s{n}", f"Source {n}"))
    return FakeState(clients), sources


# -- C2: reads never exceed the cap ------------------------------------------ #
@pytest.mark.parametrize("seed", range(100))
async def test_reads_never_exceed_the_cap(seed: int) -> None:
    rng = random.Random(seed)
    state, sources, clients = two_source_state()
    sent = {sid: Sent(es) for sid, es in clients.items()}
    cap = rng.randint(1, 5)
    run, audit = await tenant_run(state, cluster([member("a0")]), prefs_for(sources, cap=cap), opening="off")
    calls = [("search_logs", {"entity": IP, "size": 5}), ("log_stats", {"entity": IP, "group_by": ["host"]}),
             ("investigate_entity", {"value": IP, "kind": "ip"}), ("log_fields", {})]
    for _ in range(rng.randint(1, 8)):
        name, inp = rng.choice(calls)
        inp = dict(inp)
        if rng.random() < 0.5:
            inp["source_id"] = rng.choice(["s1", "s2"])
        if rng.random() < 0.2:
            inp.update(widen="7d", widen_reason="need_baseline")
        await run.run_log_tool(name, inp)
        assert run.reads_used <= cap
    reads = {(r["tool_input"]["read_id"], r.get("source_id")) for r in audit.pre_send()}
    assert len(reads) <= cap
    assert all(len(s.bodies) >= 0 for s in sent.values())


# -- C15: the fan-out check --------------------------------------------------- #
async def test_a_fan_out_over_more_sources_than_reads_left_is_refused_whole() -> None:
    state, sources, clients = two_source_state()
    sent = [Sent(es) for es in clients.values()]
    run, audit = await tenant_run(state, cluster([member("a0")]), prefs_for(sources, cap=1), opening="off")
    out = await run.run_log_tool("search_logs", {"entity": IP})
    assert not out.ok
    assert out.error == "Not read: this call would read 2 sources and 1 reads are left. Name one source with source_id."
    assert out.meta["log_reads"][0]["status"] == "refused"
    assert run.reads_used == 0 and not audit.pre_send() and all(not s.bodies for s in sent)
    one = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s2"})
    assert one.ok and run.reads_used == 1
    capped = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1"})
    assert capped.error == "The read limit for this investigation is reached (1 reads). Conclude from what you have."


# -- C3: the opening read ------------------------------------------------------ #
async def test_the_opening_read_on_seven_sources_follows_the_three_passes() -> None:
    state, sources = _seven_sources()
    members = [member("m1", host="web01", user="root")]
    b = budget()
    run, audit = await tenant_run(state, cluster(members), prefs_for(sources, cap=12), the_budget=b)
    obs = await run.opening_read()
    reads = [(e["entity"]["kind"], e["source"]) for e in obs["opening_read"]]
    assert reads == [("ip", "Source 1"), ("ip", "Source 2"), ("ip", "Source 3"), ("ip", "Source 4"),
                     ("host", "Source 1"), ("user", "Source 1")]
    assert run.reads_used == 6 and b.tool_calls == 1
    limit = {(n["entity_kind"], tuple(n["sources"])) for n in obs["not_read"] if n["reason"] == IL.OPENING_LIMIT}
    assert ("ip", ("Source 5", "Source 6", "Source 7")) in limit
    rows = audit.tool_calls()
    assert len(rows) == 1 and rows[0]["tool_name"] == "opening_read"
    assert [r["read_id"] for r in rows[0]["tool_input"]["log_reads"]] == [f"R{i}" for i in range(1, 7)]
    assert len(audit.pre_send()) == 6


async def test_the_opening_read_on_two_sources_reads_host_and_user_on_both() -> None:
    state, sources, _clients = two_source_state()
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources, cap=12))
    obs = await run.opening_read()
    assert [(e["entity"]["kind"], e["source"]) for e in obs["opening_read"]] == [
        ("ip", "Corporate"), ("ip", "Firewall"), ("host", "Corporate"), ("user", "Corporate"),
        ("host", "Firewall"), ("user", "Firewall")]


async def test_a_source_with_no_field_for_the_kind_costs_no_read(monkeypatch) -> None:
    state, sources, _clients = two_source_state()
    import app.connectors.elastic as elastic

    monkeypatch.setattr(elastic, "cached_field_names",
                        lambda sid: frozenset({"@timestamp"}) if sid == "s2" else None)
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources, cap=12))
    obs = await run.opening_read()
    assert all(e["source"] == "Corporate" for e in obs["opening_read"])
    assert any(n["reason"] == "Not read: this source has no field for ip" and n["sources"] == ["Firewall"]
               for n in obs["not_read"])


async def test_a_rule_cluster_opens_with_log_stats_by_host_and_user() -> None:
    state, sources, _clients = two_source_state()
    the = cluster([member("m1")], entity=(EntityType.RULE, "linux_auth"), group_by=EntityType.RULE)
    run, audit = await tenant_run(state, the, prefs_for(sources, cap=12))
    obs = await run.opening_read()
    assert [e["entity"] for e in obs["opening_read"]] == [{"kind": "rule", "value": "linux_auth"}] * 2
    assert {r["tool_name"] for r in audit.pre_send()} == {"log_stats"}


async def test_the_opening_read_is_off_when_turned_off() -> None:
    state, sources, _clients = two_source_state()
    run, audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off")
    assert await run.opening_read() is None and not audit.rows


async def test_a_dismissed_cluster_reads_nothing(app_state, mock_provider) -> None:
    from app.constants import SourceSurface

    app_state.es.add_log("all-logs-2026.06.16", doc(3), doc_id="z1")
    prefs = app_state.prefs.model_copy(update={"investigator_logs": app_state.prefs.investigator_logs.model_copy(
        update={"mode": "v2"})})
    mock_provider.push("router", json.dumps({"bucket": "obviously_benign", "confidence": 0.95, "reason": "noise"}))
    the = cluster([member("z1", source_id=None, index="all-logs-2026.06.16")], source_id=None)
    case = await app_state.pipeline.investigate_cluster(the, SourceSurface.INVESTIGATE, prefs, force=True)
    rows = await app_state.audit.records_for_case(case.case_id)
    assert not [r for r in rows if r.get("action_type") in ("es_query", "tool_call")]


# -- C4: aged out --------------------------------------------------------------- #
async def test_aged_out_on_the_origin_and_no_events_elsewhere() -> None:
    es1, es2 = InMemoryESClient(), InMemoryESClient()
    es1.add_log("s1-logs", doc(60 * 24 * 40, ip="198.51.100.9"), doc_id="old")
    es2.add_log("s2-logs", doc(4, ip="198.51.100.1"), doc_id="b1")
    state = FakeState({"s1": es1, "s2": es2})
    sources = [source("s1", "Corporate"), source("s2", "Firewall")]
    run, _audit = await tenant_run(state, cluster([member("m1", host="", user="")]), prefs_for(sources, cap=4))
    obs = await run.opening_read()
    notes = {e["source"]: e.get("note") for e in obs["opening_read"]}
    assert notes["Corporate"] == IL.AGED_OUT
    assert notes["Firewall"].startswith("no events found in case window on Firewall")
    refused = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1", "widen": "7d",
                                                       "widen_reason": "no_activity_in_window"})
    assert refused.error == IL.AGED_OUT_WIDEN and run.reads_used == 2


# -- C5: windows and the ladder ---------------------------------------------- #
def test_the_case_window_and_its_edges() -> None:
    m = member("m1", minutes_ago=30)
    the = cluster([m])
    w = IL.case_window(the, "30d")
    assert w.from_ms == the.first_seen_millis - 3_600_000 and w.to_ms == the.last_seen_millis + 900_000
    assert w.label == "case window"
    old = cluster([member("o", minutes_ago=60 * 24 * 3)] + [m])
    short = IL.case_window(old, "24h")
    assert short.from_ms == old.last_seen_millis - 86_400_000
    assert short.label == "case window (shortened to the 24 hours limit)"
    zero = cluster([m]).model_copy(update={"first_seen_millis": 0, "last_seen_millis": 0})
    z = IL.case_window(zero, "30d")
    assert z.to_ms == m.timestamp_millis + 900_000 and z.from_ms == m.timestamp_millis - 3_600_000
    empty = cluster([]).model_copy(update={"first_seen_millis": 0, "last_seen_millis": 0, "member_events": []})
    e = IL.case_window(empty, "30d", now_ms=1_000_000_000_000)
    assert e.to_ms == 1_000_000_000_000 + 900_000


def test_the_ladder_never_narrows_and_needs_a_reason() -> None:
    the = cluster([member("m1", minutes_ago=30)])
    case = IL.case_window(the, "30d")
    last = the.last_seen_millis
    assert IL.widened_window(case, last, "7d", "30d", reason=None, note=None) == IL.WIDEN_NEEDS_REASON
    wide = IL.widened_window(case, last, "7d", "30d", reason="need_baseline", note="x" * 300)
    assert wide.from_ms == last - 7 * 86_400_000 and wide.to_ms == last + 900_000 and len(wide.widen_note) == 200
    assert IL.widened_window(case, last, "30d", "7d", reason="other", note=None) == (
        "This read would start before the 7 days limit for investigations. Conclude from what you have.")
    long_case = cluster([member("o", minutes_ago=60 * 30), member("m1", minutes_ago=30)])
    case2 = IL.case_window(long_case, "30d")
    assert IL.widened_window(case2, long_case.last_seen_millis, "24h", "30d", reason="other", note=None) == (
        "Not widened: the case window already covers 24 hours.")


async def test_no_v2_read_defaults_to_the_last_24_hours() -> None:
    state, sources, clients = two_source_state()
    sent = Sent(clients["s1"])
    run, audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off")
    await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1"})
    text = json.dumps(sent.bodies)
    assert "now-24h" not in text and str(run.window.from_ms) in text and str(run.window.to_ms) in text
    row = audit.pre_send()[0]["tool_input"]
    assert row["window_from"] == run.window.time_from and row["window_label"] == "case window"


async def test_a_read_beyond_max_window_is_refused_before_any_claim() -> None:
    state, sources, clients = two_source_state()
    sent = Sent(clients["s1"])
    run, audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources, max_window="7d"),
                                  opening="off")
    out = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1", "widen": "30d",
                                                 "widen_reason": "need_baseline"})
    assert out.error.startswith("This read would start before the 7 days limit")
    assert run.reads_used == 0 and not sent.bodies and not audit.pre_send()


# -- C6: no other case's verdict reaches the model ------------------------------ #
async def test_related_cases_reach_the_model_as_numbers_without_the_current_case() -> None:
    from app.constants import CaseStatus, Disposition, SourceSurface, Verdict
    from app.models import Case, Entity
    from app.stores.cases import CaseStore

    es = InMemoryESClient()
    cases = CaseStore(es)
    for n, (verdict, status) in enumerate([(Verdict.TRUE_POSITIVE, CaseStatus.CLOSED),
                                           (Verdict.FALSE_POSITIVE, CaseStatus.CLOSED),
                                           (Verdict.NEEDS_HUMAN, CaseStatus.ESCALATED)]):
        await cases.save(Case(case_id=f"case-{n}", case_number=f"C-{n}", cluster_signature=f"s{n}",
                              source_surface=SourceSurface.AUTOMATED_SCAN,
                              entity=Entity(type=EntityType.IP, value=IP), verdict=verdict, status=status,
                              disposition=Disposition.TRUE_POSITIVE if n == 0 else None))
    state, sources, _clients = two_source_state()
    state._real_cases = cases
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), case_id="case-0")
    opening = await run.opening_read()
    out = await run.run_log_tool("investigate_entity", {"value": IP, "kind": "ip", "source_id": "s1"})
    text = json.dumps([opening, out.data]).lower()
    for word in ("true_positive", "false_positive", "needs_human", "escalated", "closed", "disposition",
                 "verdict"):
        assert word not in text, word
    related = out.data["result"]["related_cases"]
    assert related == {"count": 2, "case_numbers": ["C-1", "C-2"]} or (
        related["count"] == 2 and "C-0" not in related["case_numbers"])


# -- C7: the enrichment allowlist --------------------------------------------- #
class _Enrich:
    name = "enrich"

    def __init__(self) -> None:
        self.calls: list[str] = []

    async def run(self, ip: str = "", **_kw):
        from app.tools.base import ToolResult

        self.calls.append(ip)
        return ToolResult(ok=True, summary=f"{ip}: reputation 0/100 (clean)")


async def test_enrich_looks_up_only_the_cases_own_addresses() -> None:
    state, sources, _clients = two_source_state()
    enrich = _Enrich()
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off")
    run.tools(enrich=enrich)
    assert (await run.enrich({"ip": IP})).ok and enrich.calls == [IP]
    refused = await run.enrich({"ip": "8.8.8.8"})
    assert refused.error == IL.ENRICH_REFUSED and enrich.calls == [IP]


async def test_enrich_counterparts_opt_in_allows_three() -> None:
    state, sources, _clients = two_source_state()
    enrich = _Enrich()
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off",
                                   enrich_counterparts=True)
    run.tools(enrich=enrich)
    run.counterparts = {"192.0.2.1", "192.0.2.2", "192.0.2.3", "192.0.2.4"}
    results = [await run.enrich({"ip": ip}) for ip in sorted(run.counterparts)]
    assert [r.ok for r in results] == [True, True, True, False] and len(enrich.calls) == 3


# -- C8: es_query by id ------------------------------------------------------- #
async def test_es_query_reads_member_ids_and_refs_on_their_own_sources() -> None:
    state, sources, clients = two_source_state()
    m = member("a0", index="s1-logs")
    run, audit = await tenant_run(state, cluster([m]), prefs_for(sources), opening="off")
    search = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s2"})
    ref = f"{search.data['read']}.1"
    out = await run.es_query({"ids": ["a0", ref, "nonsense"]})
    assert out.ok and out.data["returned"] == 2 and len(out.data["samples"]) == 2
    assert out.data["not_read"] == IL.ES_QUERY_UNSEEN
    rows = [r for r in audit.pre_send() if r["tool_input"]["read_id"] == out.data["read"]]
    assert sorted(r["source_id"] for r in rows) == ["s1", "s2"]
    refused = await run.es_query({"ids": ["unknown"]})
    assert refused.error == IL.ES_QUERY_UNSEEN


async def test_es_query_shows_at_most_five_rows() -> None:
    state, sources, clients = two_source_state()
    members = [member(f"a{i}", index="s1-logs") for i in range(6)]
    run, _audit = await tenant_run(state, cluster(members), prefs_for(sources), opening="off")
    out = await run.es_query({"ids": [f"a{i}" for i in range(6)]})
    assert out.data["returned"] == 6 and len(out.data["samples"]) == 5 and out.data["more"] == "1 more not shown"


# -- C9: surrounding events ---------------------------------------------------- #
async def test_surrounding_events_reads_the_anchor_source_and_host() -> None:
    state, sources, clients = two_source_state()
    sent = Sent(clients["s1"])
    m = member("a0", index="s1-logs", host="web01")
    run, audit = await tenant_run(state, cluster([m]), prefs_for(sources), opening="off")
    out = await run.surrounding_events({"ref": "a0", "minutes": 5})
    assert out.ok and run.reads_used == 1 and len(sent.bodies) >= 1
    assert "web01" in json.dumps(sent.bodies[0])
    row = audit.pre_send()[0]["tool_input"]
    assert row["window_label"] == "5 minutes either side of the event"
    no_host = member("a1", host="")
    run2, _ = await tenant_run(state, cluster([no_host]), prefs_for(sources), opening="off")
    assert (await run2.surrounding_events({"ref": "a1"})).error == IL.NO_HOST


# -- C10: the digest rule ------------------------------------------------------- #
async def test_the_digest_rule_keeps_the_newest_two_and_the_refs() -> None:
    from app.agents.investigator import _apply_digest, _first_user_content

    state, sources, _clients = two_source_state()
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources))
    opening = await run.opening_read()
    messages = [{"role": "system", "content": "s"}, {"role": "user", "content": _first_user_content("ctx", opening)}]
    entries = []
    for _ in range(4):
        out = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1"})
        entries.append([len(messages), "search_logs", {"ok": True, "summary": "", "data": out.data, "error": None},
                        False])
        messages.append({"role": "user", "content": "Tool 'search_logs' result:\nFULL " + json.dumps(out.data)})
    assert IL.digest_needed([{"c": "x" * 49_000}], tokens_used=0, max_tokens=1_000_000)
    assert IL.digest_needed([{"c": "x" * 4_000}], tokens_used=99_000, max_tokens=100_000)
    assert not IL.digest_needed([{"c": "x" * 4_000}], tokens_used=0, max_tokens=120_000)
    assert _apply_digest(messages, entries, run, "ctx", opening, False) is True
    digested = [m["content"] for m in messages[2:]]
    assert all(IL.DIGEST_NOTE in c for c in digested[:2]) and all("FULL" in c for c in digested[2:])
    assert IL.DIGEST_NOTE in messages[1]["content"] and "R1.1" in messages[1]["content"]
    first_ref = entries[0][2]["data"]["read"]
    assert f'"{first_ref}.1"' in digested[0]
    verdict = run.ground(_verdict([f"{first_ref}.1"]), run.cluster)
    assert verdict.evidence[0].event_refs and run.ungrounded == 0


def _verdict(cites: list[str], verdict: str = "TRUE_POSITIVE", confidence: float = 0.8):
    from app.models import EvidenceItem, VerdictResult

    return VerdictResult(verdict=verdict, confidence=confidence,
                         evidence=[EvidenceItem(summary="s", event_ids=cites)])


# -- C11: the effective caps at every reader -------------------------------- #
def test_v2_caps_reach_the_budget_registry_trial_bound_and_replay_pins_v1() -> None:
    from app.agents.pipeline import effective_caps
    from app.engine.cost_gate import CaseBudget
    from app.engine.replay.stack import replay_prefs
    from app.engine.runbook_trial_shadow import _trial_timeout, _with_mode

    v2 = prefs_for(mode="v2", max_tool_calls=9, max_tokens=90_000, timeout_seconds=250)
    caps = effective_caps(v2)
    assert (caps.max_tool_calls, caps.max_tokens, caps.timeout_seconds) == (9, 90_000, 250)
    assert CaseBudget(caps).max_tool_calls == 9 and CaseBudget(caps).max_tokens == 90_000
    v1 = prefs_for(mode="v1")
    assert effective_caps(v1) is v1.caps
    assert _trial_timeout(v2) == 250.0 and _trial_timeout(v1) == float(v1.caps.timeout_seconds)
    assert _trial_timeout(_with_mode(v1, "v2")) == 300.0

    class _Fixture:
        mapping_overrides: dict = {}
        evidence_fields: list = []
        evidence_max_chars = 1000

    class _Arm:
        caps_max_tool_calls = 4

    pinned = replay_prefs(v2, _Fixture(), _Arm())
    assert pinned.investigator_logs.mode == "v1"
    assert effective_caps(pinned).max_tool_calls == 4


def test_the_registry_time_cap_is_the_effective_one() -> None:
    from app.agents.pipeline import _run_started

    class _Registry:
        def phase(self, *_a):
            pass

        def started(self, _handle, *, time_cap_seconds):
            self.cap = time_cap_seconds

    reg = _Registry()
    _run_started(reg, object(), prefs_for(mode="v2", timeout_seconds=260))
    assert reg.cap == 260


# -- C14: deadlines --------------------------------------------------------------- #
async def test_no_sent_body_timeout_exceeds_the_call_deadline() -> None:
    state, sources, clients = two_source_state()
    sent = Sent(clients["s1"])
    b = budget(seconds=40.0)
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off", the_budget=b)
    started = time.monotonic()
    await run.run_log_tool("log_stats", {"entity": IP, "source_id": "s1", "group_by": ["host"]})
    await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1"})
    deadline_s = min(b.remaining() + (time.monotonic() - started) - 5.0, 45.0)
    timeouts = [int(str(body["timeout"]).rstrip("ms")) / 1000 for body in sent.bodies if "timeout" in body]
    assert timeouts and all(t <= deadline_s for t in timeouts), timeouts


async def test_no_case_deadline_uses_the_lookup_time(earlier_heap_frozen) -> None:
    state, sources, _clients = two_source_state()
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off",
                                   the_budget=budget(seconds=None))
    deadline = run.call_deadline()
    assert deadline is not None and 44.0 <= deadline - time.monotonic() <= 45.5
    browse, aggregate = run.read_timeouts_for(deadline)
    assert browse <= 8.0 and aggregate <= 43.5


async def test_a_call_with_no_time_left_reads_nothing() -> None:
    state, sources, clients = two_source_state()
    sent = Sent(clients["s1"])
    run, _audit = await tenant_run(state, cluster([member("m1")]), prefs_for(sources), opening="off",
                                   the_budget=budget(seconds=4.0))
    out = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1"})
    assert out.error == IL.TIME_UP and not sent.bodies
    await asyncio.sleep(0)


# -- Lead mode (LOGS 4.12, HUNT REV-08) ---------------------------------------- #
def _lead_options(entities, cap: int = 3) -> IL.LogAccessOptions:
    from app.constants import READ_CLASS_REVIEW

    return IL.LogAccessOptions(cap=cap, max_window="30d", opening="entity_only", opening_entities=tuple(entities),
                               actor="daily_event_review", actor_type="service", on_behalf_of="owner",
                               surface="hunt", read_class=READ_CLASS_REVIEW)


async def test_lead_mode_reads_its_entities_as_the_review_on_behalf_of_its_owner() -> None:
    state, sources, _clients = two_source_state()
    audit = Audit()
    opts = _lead_options([("ip", IP), ("host", "fw01")], cap=6)
    run = await IL.build_log_access_run(IL.tenant_log_tool_context_factory(state), cluster([member("a0")]),
                                        prefs_for(sources), case_id=None, audit=audit, options=opts,
                                        budget=budget())
    await run.opening_read()
    rows = audit.pre_send()
    # Half the cap (three reads), the entities taken in turn as primary entities.
    assert len({r["tool_input"]["read_id"] for r in rows}) == 3
    assert [r["tool_input"]["entity"]["value"] for r in rows][:2] == [IP, "fw01"]
    for row in rows:
        assert row["actor"] == "daily_event_review" and row["actor_type"] == "service"
        assert row["surface"] == "hunt" and row["tool_input"]["read_class"] == "review"
        assert row["tool_input"]["on_behalf_of"] == "owner"
    (opening,) = audit.tool_calls()
    assert opening["tool_name"] == "opening_read" and opening["actor"] == "daily_event_review"


async def test_investigate_takes_a_lead_run_whatever_the_mode(app_state, mock_provider) -> None:
    """``Investigator.investigate(..., logs=run)`` runs the v2 tools even when
    ``investigator_logs.mode`` is v1 (HUNT-D18)."""
    from app.agents.prompts import INVESTIGATOR_V2_LOG_SECTION

    from tests.investigator_logs_support import final

    state, sources, _clients = two_source_state()
    prefs = app_state.prefs
    assert prefs.investigator_logs.mode == "v1"
    run = await IL.build_log_access_run(IL.tenant_log_tool_context_factory(state), cluster([member("a0")]),
                                        prefs_for(sources, mode="v1"), case_id=None, audit=Audit(),
                                        options=_lead_options([("ip", IP)]), budget=budget())
    investigator, _enrich = app_state.pipeline._build_investigator(prefs)
    mock_provider.push("investigator", final("NEEDS_HUMAN", 0.4, []))
    mock_provider.push("formatter", json.dumps({"verdict": "NEEDS_HUMAN", "confidence": 0.4, "evidence": [],
                                                "mitre": [], "recommended_action": "review"}))
    before = len(mock_provider.calls)
    verdict, _cost = await investigator.investigate(cluster([member("a0")]), None, None, prefs, budget(),
                                                    surface="hunt", logs=run)
    system = next(c for c in mock_provider.calls[before:] if c["role"] == "investigator")["messages"][0]["content"]
    assert INVESTIGATOR_V2_LOG_SECTION.splitlines()[0] in system and verdict.verdict.value == "NEEDS_HUMAN"


def test_the_lead_mode_call_as_the_contract_writes_it_needs_no_window() -> None:
    """LOGS 4.12 and HUNT-D18 write the lead-mode options without ``max_window``: it defaults to
    ``investigator_logs.max_window``'s default."""
    from app.constants import READ_CLASS_REVIEW

    opts = IL.LogAccessOptions(opening="entity_only", opening_entities=(("ip", "10.0.0.5"),), cap=3,
                               actor="daily_event_review", actor_type="service", on_behalf_of="owner",
                               surface="hunt", read_class=READ_CLASS_REVIEW)
    assert opts.max_window == "30d" == Preferences().investigator_logs.max_window


# -- HUNT-D27: one line in ADAPTER_PASSTHROUGH_KEYS admits and forwards a filter -- #
def test_where_has_joined_the_passthrough_keys() -> None:
    # HUNT part 2 added ``where`` (the filter grammar) to search_logs and log_stats through
    # the one ADAPTER_PASSTHROUGH_KEYS line; the other tools still refuse it.
    assert "where" in IL.ADAPTER_PASSTHROUGH_KEYS
    for name in ("search_logs", "log_stats"):
        assert IL.LogAccessRun.check_keys(name, {"where": 'event.outcome:"failure"'}) is None
        assert IL._schema(name)["properties"]["where"] == {"type": "string", "maxLength": 2048}
    problem = IL.LogAccessRun.check_keys("investigate_entity", {"value": "x", "where": 'event.outcome:"failure"'})
    assert problem is not None and "does not take where" in problem


async def test_a_filter_added_to_the_passthrough_keys_is_admitted_and_forwarded(monkeypatch) -> None:
    from app.agents.chat_tools import logs as chat_logs

    monkeypatch.setattr(IL, "ADAPTER_PASSTHROUGH_KEYS", (*IL.ADAPTER_PASSTHROUGH_KEYS, "where"))
    for name in ("search_logs", "log_stats"):
        assert "where" in IL.tool_keys(name)
        assert IL.LogAccessRun.check_keys(name, {"where": "x"}) is None
        assert IL._schema(name)["properties"]["where"] == {"type": "string", "maxLength": 2048}
    for name in ("investigate_entity", "log_fields", "surrounding_events", "es_query", "enrich"):
        assert "where" not in IL.tool_keys(name) and "where" not in IL._schema(name)["properties"]
    # The filters keep their order and their own schemas.
    assert IL.filter_keys()[:10] == ("entity", "entity_kind", "entity_role", "ip", "user", "host", "rule",
                                     "severity_gte", "contains", "record_kind")
    assert IL._schema("log_stats")["properties"]["record_kind"]["enum"] == ["alert", "event", "undeclared"]

    seen: list[dict] = []
    original = chat_logs.SearchLogsTool.run

    async def spy(self, ctx, **inp):
        seen.append(dict(inp))
        inp.pop("where", None)  # the chat tool takes it once HUNT-05 adds it
        return await original(self, ctx, **inp)

    monkeypatch.setattr(chat_logs.SearchLogsTool, "run", spy)
    state, sources, _clients = two_source_state()
    run, _audit = await tenant_run(state, cluster([member("a0")]), prefs_for(sources), opening="off")
    tools = {t.name: t for t in run.tools()}
    assert "where" in tools["search_logs"].input_schema["properties"]
    out = await run.run_log_tool("search_logs", {"entity": IP, "source_id": "s1",
                                                 "where": 'event.outcome:"failure"'})
    assert out.ok and seen and seen[0]["where"] == 'event.outcome:"failure"'
    assert run.read_refs[out.data["read"]].where == 'event.outcome:"failure"'
