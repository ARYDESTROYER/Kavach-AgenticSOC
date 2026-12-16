"""Round 20 HUNT-05 (HUNT-D8, HUNT SPEC 9.1 item 17): a cut read is never "nothing found".

A window composite that stops at its cap (10,001 keys), a timed-out search or a failed shard makes
the read "at least": a hunt with no candidate is then ``inconclusive``, never ``invalidated``, and
one with a candidate is still ``validated``. A cut history request (``first_seen``, ``rare``,
``rarity_history``, ``hour_of_week``) leaves its values "not seen in the part of the history read":
they are marked, never presented as new or rare from a complete history. All on the strict fake
with ``inject_partial``.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.engine import hunt_primitives as hp
from app.hunts.library import QueryRun, hunt_by_id, hunt_outcome
from tests.test_hunt_primitives import DAY, MIN, NOW, SCOPE, W0, _auth, _client


def _run(client: Any, primitive: hp.Primitive) -> hp.PrimitiveResult:
    def answer(request: hp.HuntRequest) -> hp.Reply:
        return hp.Reply.of(asyncio.run(client.search_logs("logs-*", request.body)))

    result = hp.run_plan(primitive, SCOPE, answer)
    assert client.refusals == [], client.refusals
    return result


def _is_history(_index: str, body: dict[str, Any]) -> bool:
    bounds = body["query"]["bool"]["filter"][0]["range"]["@timestamp"]
    return bounds["lt"] <= W0 or bounds["gte"] < W0


def _outcome(result: hp.PrimitiveResult) -> str:
    spray = hunt_by_id("hunt-auth-spray")
    runs = [QueryRun("spray", "finding", candidates=len(result.candidates), cut=result.cut),
            QueryRun("then_success", "context")]
    return hunt_outcome(spray, runs, readable_sources=1)


@pytest.fixture(scope="module")
def wide_window() -> list[tuple[int, dict[str, Any]]]:
    """10,001 source addresses with one failure each: more keys than ten composite pages hold."""
    return [(W0 + (i % 1000) * 60_000, _auth(f"10.{i // 65536}.{(i // 256) % 256}.{i % 256}", "u", "failure"))
            for i in range(10_001)]


def test_a_capped_window_with_no_candidate_is_inconclusive(wide_window) -> None:
    result = _run(_client(wide_window), hp.Distinct(["source.ip"], "user.name", min_distinct=3, min_count=10))
    assert result.capped and result.cut and result.basis == "at_least"
    assert result.candidates == []
    assert _outcome(result) == "inconclusive"


def test_a_capped_window_with_a_candidate_is_validated(wide_window) -> None:
    docs = wide_window + [(W0 + i * MIN, _auth("192.0.2.200", f"user{i}", "failure")) for i in range(12)]
    result = _run(_client(docs), hp.Distinct(["source.ip"], "user.name", min_distinct=3, min_count=10))
    assert result.cut and [c.key for c in result.candidates] == [{"source.ip": "192.0.2.200"}]
    assert _outcome(result) == "validated"


@pytest.mark.parametrize("partial", [{"timed_out": True}, {"failed_shards": 1}])
def test_a_timed_out_or_failed_shard_window_is_at_least(partial: dict[str, Any]) -> None:
    client = _client([(W0 + MIN, _auth("192.0.2.1", "a", "failure"))])
    client.inject_partial(**partial)
    result = _run(client, hp.Distinct(["source.ip"], "user.name", min_distinct=3))
    assert result.window_cut and result.basis == "at_least" and _outcome(result) == "inconclusive"
    assert any("lower bound" in n for n in result.notes)


def _history(days: int, doc: dict[str, Any]) -> list[tuple[int, dict[str, Any]]]:
    return [(W0 - d * DAY + 3_600_000, doc) for d in range(1, days + 1)]


@pytest.mark.parametrize("partial", [{"timed_out": True}, {"failed_shards": 1}])
def test_first_seen_with_a_cut_history_marks_its_pairs(partial: dict[str, Any]) -> None:
    docs = _history(14, _auth("10.0.0.5", "alice", "success")) + [(W0 + MIN, _auth("10.9.9.9", "alice", "success"))]
    client = _client(docs)
    client.inject_partial(**partial, when=_is_history)
    result = _run(client, hp.FirstSeen(["user.name", "source.ip"], history_days=14))
    assert result.history_cut and result.basis == "at_least"
    assert [(c.key, c.note) for c in result.candidates] == [
        ({"user.name": "alice", "source.ip": "10.9.9.9"}, hp.NOT_SEEN_IN_HISTORY_READ)]
    assert "prevalence" not in result.candidates[0].detail


def test_rare_with_a_cut_history_marks_its_values() -> None:
    docs = _history(14, {"process.name": "svchost.exe", "host": {"name": "h1"}})
    docs = [(ms, {"process": {"name": "svchost.exe"}, "host": {"name": "h1"}}) for ms, _d in docs]
    docs.append((W0 + MIN, {"process": {"name": "evil.exe"}, "host": {"name": "h1"}}))
    docs.append((W0 + MIN, {"process": {"name": "svchost.exe"}, "host": {"name": "h1"}}))
    client = _client(docs)
    client.inject_partial(timed_out=True, when=_is_history)
    result = _run(client, hp.Rare("process.name", max_hosts=2))
    assert result.history_cut
    # Only a value the cut history did not hold is kept, and it is marked.
    assert [(c.key, c.note) for c in result.candidates] == [({"process.name": "evil.exe"},
                                                             hp.NOT_SEEN_IN_HISTORY_READ)]


def test_rarity_history_and_hour_of_week_say_their_history_was_cut() -> None:
    docs = _history(3, {**_auth("192.0.2.70", "z", "success"), "process": {"name": "a.exe"}})
    for primitive in (hp.RarityHistory({"process.name": ["a.exe"]}),
                      hp.HourOfWeek([("source.ip", "192.0.2.70")], zone="UTC")):
        client = _client(docs)
        client.inject_partial(failed_shards=1, when=_is_history)
        result = _run(client, primitive)
        assert result.history_cut and result.extra["complete"] is False, primitive.name


def test_the_table_sentence_for_a_cut_history() -> None:
    assert hp.NOT_SEEN_SENTENCE == "not seen in the part of the history read"
    assert NOW > W0


# --------------------------------------------------------------------------- #
# A candidate from a cut history read never validates a hunt (HUNT-D8, review HUNT1-R2)
# --------------------------------------------------------------------------- #
def test_a_candidate_not_seen_in_the_history_read_is_never_counted() -> None:
    from app.hunts.library import counted_candidates

    seen = hp.Candidate(key={"user.name": "alice", "source.ip": "10.9.9.9"})
    cut = hp.Candidate(key={"user.name": "bob", "source.ip": "10.9.9.8"}, note=hp.NOT_SEEN_IN_HISTORY_READ)
    assert counted_candidates([seen, cut]) == 1 and counted_candidates([cut]) == 0
    new_pairs = hunt_by_id("hunt-new-signin-source")
    runs = [QueryRun("new_pairs", "finding", candidates=counted_candidates([cut]), cut=True)]
    assert hunt_outcome(new_pairs, runs, readable_sources=1) == "inconclusive"


def _is_history_body(_index: str, body: dict[str, Any]) -> bool:
    aggs = body.get("aggs") or {}
    return "pairs" in aggs or "seconds" in aggs


@pytest.fixture()
def full_corpus() -> Any:
    from app.engine.hunt_eval.corpus import build_corpus, load_corpus
    from tests.test_hunt_chat_tools import NOW as CORPUS_NOW

    return load_corpus(build_corpus(0, CORPUS_NOW, profile="full"))


async def test_run_hunt_with_a_cut_history_is_inconclusive_never_validated(full_corpus) -> None:
    from app.engine.hunt_eval.corpus import SOURCE_SIEM
    from app.engine.hunt_eval.gate import query_outcome
    from tests.test_hunt_chat_tools import WINDOW, _call

    ask = {"id": "hunt-new-signin-source", "window": WINDOW, "source_id": SOURCE_SIEM}
    whole, _ = await _call(full_corpus, "run_hunt", ask)
    assert whole.observation["outcome"] == "validated"
    assert "not_seen_in_history_read" not in whole.observation["queries"][0]

    full_corpus.clients[SOURCE_SIEM].inject_partial(timed_out=True, when=_is_history_body)
    out, _ = await _call(full_corpus, "run_hunt", ask)
    obs = out.observation
    (query,) = obs["queries"]
    # The pairs are listed, marked, and none of them counts: the hunt cannot say.
    assert query["candidates_total"] > 0 and query["not_seen_in_history_read"] == query["candidates_total"]
    assert {row.get("note") for row in query["top"]} == {hp.NOT_SEEN_IN_HISTORY_READ}
    assert query["basis"] == "at_least" and obs["outcome"] == "inconclusive"
    assert out.basis is None

    # hunt_analyze says the same, and the gate's catalogue rule reads it so.
    analysed, _ = await _call(full_corpus, "hunt_analyze", {
        "primitive": "first_seen", "pair": ["user.name", "source.ip"], "pair_range": "network",
        "where": "event.category:authentication AND event.outcome:success", "window": WINDOW,
        "source_id": SOURCE_SIEM})
    seen = analysed.observation
    assert seen["candidates_total"] > 0 and seen["not_seen_in_history_read"] == seen["candidates_total"]
    assert query_outcome(seen) == "inconclusive"
    full_corpus.clients[SOURCE_SIEM].clear_partial()
