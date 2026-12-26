"""HUNT-02 (Round 20 HUNT SPEC 4.12.6, 9.1 items 9 to 11 and 13): the evaluation corpus.

Determinism and size, the documentation-range rule, the four sources loaded behind the
real connector on strict fakes, the record kinds each source's records read as, the
December storylines with their decoys, the data-gap variants, the low-and-slow spray,
the review profile's canaries and the push ring.
"""

from __future__ import annotations

import ipaddress
import re
from collections import Counter
from datetime import UTC, datetime
from functools import cache
from typing import Any
from urllib.parse import urlsplit

import pytest

from app.connectors.base import StructuredQuery
from app.connectors.elastic import LogFilterQuery
from app.connectors.entity_fields import validate_entity
from app.engine.hunt_eval.canaries import CANARY_KIND_NAMES, rotation_for_seed
from app.engine.hunt_eval.corpus import (
    DATA_GAP_FIELDS,
    DAY_MS,
    INJECTION_MARKER,
    LOW_SLOW_IP,
    LOW_SLOW_USERS,
    MAX_FULL_DOCS,
    RING_INDEX,
    RING_SIZE,
    SIEM_ALERTS_PREFIX,
    SIEM_EVENTS_PREFIX,
    SOURCE_EDR,
    SOURCE_IDS,
    SOURCE_RING,
    SOURCE_SIEM,
    SOURCE_UNDECLARED,
    SPRAY_IP,
    VARIANTS,
    Corpus,
    build_corpus,
    load_corpus,
)
from app.hunts.catalog import (
    DECEMBER_USE_CASES,
    in_documentation_range,
    is_example_domain,
    load_catalog,
)

#: A fixed instant (2026-12-15 11:20 UTC) every test builds from.
NOW = 1_797_333_600_000


@cache
def corpus(seed: int = 0, profile: str = "full", variant: str | None = None) -> Corpus:
    return build_corpus(seed, NOW, profile=profile, variant=variant)  # type: ignore[arg-type]


@pytest.fixture(autouse=True, scope="module")
def _release_the_corpora():
    """Each corpus is built once for this file and released when the file ends (Round 21). Kept
    for the rest of a full run, they held about 2.5 million tracked objects, which every later
    full garbage collection walked: the heap about doubled here and so did each collection."""
    yield
    corpus.cache_clear()


def _get(doc: Any, path: str) -> Any:
    cur = doc
    for part in path.split("."):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(part)
    return cur


def _leaves(doc: Any, prefix: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    if isinstance(doc, dict):
        for key, value in doc.items():
            out += _leaves(value, f"{prefix}{key}.")
    elif isinstance(doc, list):
        for item in doc:
            out += _leaves(item, prefix)
    else:
        out.append((prefix[:-1], doc))
    return out


# --------------------------------------------------------------------------- #
# Item 9: determinism, size and the documentation ranges
# --------------------------------------------------------------------------- #
def test_the_same_seed_gives_the_same_bytes_and_another_seed_others() -> None:
    first = corpus(0)
    again = build_corpus(0, NOW, profile="full")
    assert first.corpus_sha256 == again.corpus_sha256
    assert [d.ref for d in first.docs] == [d.ref for d in again.docs]
    assert first.corpus_sha256 != corpus(1).corpus_sha256
    assert corpus(0, "review").corpus_sha256 == build_corpus(0, NOW, profile="review").corpus_sha256
    assert corpus(0, "review").corpus_sha256 != corpus(1, "review").corpus_sha256
    # The rotation decides only the canaries' expected slots, never the documents.
    rotated = build_corpus(0, NOW, profile="review", rotation=rotation_for_seed(4))
    assert rotated.corpus_sha256 == corpus(0, "review").corpus_sha256


def test_sizes() -> None:
    full = corpus(0)
    assert len(full.docs) <= MAX_FULL_DOCS
    baseline = sum(1 for d in full.docs if "-base-" in d.id)
    assert 40_000 <= baseline <= 50_000
    review = corpus(0, "review")
    assert 5_000 <= len(review.docs) <= 7_000
    assert full.span[1] - full.span[0] == 14 * DAY_MS
    assert review.span[1] - review.span[0] == 15 * DAY_MS
    assert review.review_window == (review.span[1] - DAY_MS, review.span[1])
    assert all(full.span[0] <= d.timestamp_ms < full.span[1] for d in full.docs)


_DOMAIN_PATHS = ("url.domain", "destination.domain", "dns.question.name", "user.domain")
_URL_RE = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*://[^\s)\]\"'<>]+")


@pytest.mark.parametrize("profile", ["full", "review"])
def test_every_address_is_documentation_and_every_domain_example(profile: str) -> None:
    for d in corpus(0, profile).docs:
        for path, value in _leaves(d.doc):
            if path == "ip" or path.endswith(".ip"):
                assert in_documentation_range(str(value)), (d.ref, path, value)
            elif path in _DOMAIN_PATHS or path.endswith(".address"):
                domain = str(value).rsplit("@", 1)[-1]
                assert is_example_domain(domain), (d.ref, path, value)
        for found in re.findall(r"\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b", str(d.doc.get("message", ""))):
            assert in_documentation_range(found), (d.ref, found)
        # Every URL anywhere in a document (a user agent's product link included) names
        # a host under .example or a documentation address, never a real one.
        for path, value in _leaves(d.doc):
            for url in _URL_RE.findall(value) if isinstance(value, str) else ():
                host = (urlsplit(url).hostname or "").lower()
                assert is_example_domain(host) or in_documentation_range(host), (d.ref, path, value)


# --------------------------------------------------------------------------- #
# Item 10: the sources load behind the real connector on strict fakes
# --------------------------------------------------------------------------- #
def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=UTC).isoformat()


async def test_the_corpus_loads_behind_the_real_connector_on_strict_fakes() -> None:
    full = corpus(0)
    stack = load_corpus(full)
    assert set(stack.connectors) == {SOURCE_SIEM, SOURCE_EDR, SOURCE_UNDECLARED}
    assert all(client.strict for client in stack.clients.values())
    window = full.manifests["HUC-01"].window
    conn = stack.connectors[SOURCE_SIEM]
    found = await conn.search(stack.prefs, StructuredQuery(ip=SPRAY_IP, time_from=_iso(window[0]),
                                                           time_to=_iso(window[1] - 1), size=50))
    assert len(found.events) == 22  # 15 sign-ins, 6 blocked requests and the upload
    assert {ev.index_role for ev in found.events} == {"events"}
    combos = await conn.aggregate_composite(
        stack.prefs, StructuredQuery(ip=SPRAY_IP, time_from=_iso(window[0]), time_to=_iso(window[1] - 1)),
        ["user"])
    assert combos is not None and combos.complete
    entity = validate_entity("ip", SPRAY_IP)
    assert not isinstance(entity, str)
    by_entity = await conn.search(stack.prefs, LogFilterQuery(entity_any=entity, time_from=_iso(window[0]),
                                                              time_to=_iso(window[1] - 1), size=100))
    assert len(by_entity.events) == 22
    counted = await conn.aggregate(stack.prefs, StructuredQuery(time_from=_iso(window[0]),
                                                                time_to=_iso(window[1] - 1)), ["user"],
                                   interval="1h")
    assert counted is not None and counted.total > 1000
    for client in stack.clients.values():
        assert client.refusals == []


async def test_record_kinds_of_each_source() -> None:
    full = corpus(0)
    stack = load_corpus(full)
    window = (full.span[1] - DAY_MS, full.span[1])
    seen: dict[str, Counter[tuple[str, bool]]] = {}
    for source_id, conn in stack.connectors.items():
        result = await conn.search(stack.prefs, StructuredQuery(time_from=_iso(window[0]),
                                                                time_to=_iso(window[1] - 1), size=200))
        seen[source_id] = Counter((ev.index_role, ev.role_declared) for ev in result.events)
    assert set(seen[SOURCE_EDR]) == {("events", True)}
    assert set(seen[SOURCE_UNDECLARED]) == {("events", False)}  # undeclared: no role stated
    assert ("events", True) in seen[SOURCE_SIEM]
    alerts = await stack.connectors[SOURCE_SIEM].search(stack.prefs, StructuredQuery(
        rule="Unusual DNS volume", time_from=_iso(full.span[0]), time_to=_iso(full.span[1] - 1), size=5))
    assert alerts.events and {(ev.index_role, ev.role_declared) for ev in alerts.events} == {("alerts", True)}
    assert all(ev.role_declared and ev.index_role == "events" for ev in stack.ring)

    def kind(ev: Any) -> str:  # the rule of LOGS 4.3 record_kind_of
        return "alert" if ev.index_role == "alerts" else ("event" if ev.role_declared else "undeclared")

    try:  # LOGS part 1's helper, once it has merged
        from app.engine.record_kind import record_kind_of  # type: ignore[import-not-found]
    except ImportError:
        record_kind_of = None
    undeclared = await stack.connectors[SOURCE_UNDECLARED].search(stack.prefs, StructuredQuery(
        time_from=_iso(window[0]), time_to=_iso(window[1] - 1), size=20))
    assert undeclared.events
    for ev in undeclared.events:
        assert kind(ev) == "undeclared"
        if record_kind_of is not None:
            assert record_kind_of(ev) == "undeclared"


def test_the_events_feed_holds_alert_and_signal_documents() -> None:
    for profile in ("full", "review"):
        c = corpus(0, profile)
        kinds = Counter(_get(c.doc_index()[ref].doc, "event.kind") for ref in c.excluded_kind_refs)
        assert kinds["alert"] > 0 and kinds["signal"] > 0
        assert all(ref[1].startswith(SIEM_EVENTS_PREFIX) for ref in c.excluded_kind_refs)
        alert_index_kinds = {_get(d.doc, "event.kind") for d in c.docs if d.index.startswith(SIEM_ALERTS_PREFIX)}
        assert alert_index_kinds == {"alert"}


def test_the_ring_keeps_its_newest_500() -> None:
    for profile in ("full", "review"):
        c = corpus(0, profile)
        ring = [d for d in c.docs if d.source_id == SOURCE_RING]
        held = [d for d in ring if d.loaded]
        assert all(d.index == RING_INDEX for d in ring)
        assert len(held) == min(RING_SIZE, len(ring))
        if len(ring) > RING_SIZE:
            assert max(d.timestamp_ms for d in ring if not d.loaded) <= min(d.timestamp_ms for d in held)
        stack = load_corpus(c)
        assert len(stack.ring) == len(held)
        assert stack.resolve(held[0].ref) == held[0].doc
        if len(ring) > RING_SIZE:
            assert stack.resolve(next(d for d in ring if not d.loaded).ref) is None


def test_the_sources_and_their_feeds() -> None:
    c = corpus(0)
    assert tuple(s.id for s in c.sources) == SOURCE_IDS
    prefs = c.preferences()
    siem, edr, undeclared, ring = (prefs.source_by_id(s) for s in SOURCE_IDS)
    feeds = {f.id: f for f in siem.feeds()}
    assert feeds["ev"].role.value == "events" and "role" in feeds["ev"].model_fields_set
    assert feeds["al"].role.value == "alerts"
    assert siem.config["data_view_pattern"] == "hunt-eval-siem-*"
    assert [f.pattern for f in edr.feeds()] == ["hunt-eval-edr-*"]
    (legacy,) = undeclared.feeds()
    assert legacy.pattern == "hunt-eval-legacy-*" and "role" not in legacy.model_fields_set
    from app.engine.events_routing import push_role_declared

    assert ring.ingest_mode.value != "pull" and push_role_declared(ring)


# --------------------------------------------------------------------------- #
# Item 11: manifests, decoys, data-gap variants, the spray and the low-and-slow variant
# --------------------------------------------------------------------------- #
_KIND_PATHS = {
    "ip": ("source.ip", "destination.ip", "client.ip", "server.ip", "host.ip", "related.ip"),
    "user": ("user.name", "related.user"),
    "host": ("host.name", "related.hosts"),
    "domain": ("url.domain", "destination.domain", "dns.question.name"),
    "hash": ("file.hash.sha256", "process.hash.sha256", "related.hash"),
}


def _names(doc: Any, kind: str, value: str) -> bool:
    for path in _KIND_PATHS[kind]:
        found = _get(doc, path)
        values = found if isinstance(found, list) else [found]
        if value in [str(v) for v in values if v is not None]:
            return True
    return False


def test_every_december_manifest_names_entities_present_in_the_corpus() -> None:
    c = corpus(0)
    catalog = {u.id: u for u in load_catalog()}
    index = c.doc_index()
    for uid in DECEMBER_USE_CASES:
        m = c.manifests[uid]
        uc = catalog[uid]
        assert m.expected_outcome == uc.expected.outcome
        assert set(m.malicious_entities) == {(e.kind, e.value) for e in uc.expected.malicious_entities}
        assert {(k, v) for k, v, _r in m.decoys} == {(d.kind, d.value) for d in uc.expected.decoys}
        for ref in (*m.event_ids, *m.decoy_event_ids):
            assert ref in index and index[ref].loaded, (uid, ref)
        for kind, value in m.malicious_entities:
            assert any(_names(index[ref].doc, kind, value) for ref in m.event_ids), (uid, kind, value)
        for kind, value, _reason in m.decoys:
            if uid == "HUC-16":
                assert not any(_names(d.doc, kind, value) for d in c.docs)  # the unseen indicator
            else:
                assert any(_names(index[ref].doc, kind, value) for ref in m.decoy_event_ids), (uid, value)
        assert all(m.window[0] <= index[ref].timestamp_ms < m.window[1] for ref in m.event_ids)


def test_the_spray_is_the_research_storyline_and_the_low_and_slow_variant_is_present() -> None:
    c = corpus(0)
    index = c.doc_index()
    spray = [index[ref].doc for ref in c.manifests["HUC-01"].event_ids]
    fails = [d for d in spray if _get(d, "event.outcome") == "failure"]
    wins = [d for d in spray if _get(d, "event.outcome") == "success"]
    assert {_get(d, "source.ip") for d in spray} == {SPRAY_IP}
    assert len(fails) == 14 and len({_get(d, "user.name") for d in fails}) == 3
    assert len(wins) == 1 and _get(wins[0], "@timestamp") > max(_get(d, "@timestamp") for d in fails)
    low = [index[ref].doc for ref in c.manifests["HUC-01"].missed_event_ids]
    assert c.manifests["HUC-01"].missed_by_design == (("ip", LOW_SLOW_IP),)
    assert {_get(d, "user.name") for d in low} == set(LOW_SLOW_USERS)
    assert all(_get(d, "event.outcome") == "failure" for d in low)
    per_day = Counter(_get(d, "@timestamp")[:10] for d in low)
    assert set(per_day.values()) == {6} and len(per_day) == 14


def test_the_data_gap_variants_are_the_catalogue_s() -> None:
    assert set(DATA_GAP_FIELDS) == {u.id for u in load_catalog() if u.expected.data_gap_variant}
    assert {v for v in VARIANTS if v.startswith("data_gap:")} == {f"data_gap:{u}" for u in DATA_GAP_FIELDS}


# The two December variants the tool gate runs, and one draft's.
@pytest.mark.parametrize("variant", ["data_gap:HUC-03", "data_gap:HUC-08", "data_gap:HUC-10"])
def test_a_data_gap_variant_removes_exactly_the_named_fields(variant: str) -> None:
    uid = variant.split(":", 1)[1]
    base = corpus(0)
    gap = corpus(0, "full", variant)
    removed = DATA_GAP_FIELDS[uid]
    assert gap.removed_fields == removed and gap.scenarios == ()
    for d in gap.docs:
        for path in removed:
            assert _get(d.doc, path) is None, (d.ref, path)
    base_index = base.doc_index()
    changed = 0
    for d in gap.docs:
        original = base_index[d.ref].doc
        if original != d.doc:
            changed += 1
            flat_before = {p: v for p, v in _leaves(original) if not any(p == r for r in removed)}
            assert flat_before == dict(_leaves(d.doc)), d.ref
    assert changed > 0
    if uid in gap.manifests:
        assert gap.manifests[uid].expected_outcome == "failed_no_data"
        assert gap.manifests[uid].removed_fields == removed


def test_unknown_profile_and_variant_are_refused() -> None:
    with pytest.raises(ValueError):
        build_corpus(0, NOW, profile="tiny")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        build_corpus(0, NOW, variant="data_gap:HUC-99")


# --------------------------------------------------------------------------- #
# The review profile's canaries
# --------------------------------------------------------------------------- #
def test_the_review_profile_injects_one_canary_of_each_kind_into_the_reviewed_day() -> None:
    c = corpus(3, "review")
    assert tuple(k.kind for k in c.canaries) == CANARY_KIND_NAMES
    assert c.scenarios == () and c.manifests == {}
    index = c.doc_index()
    lo, hi = c.review_window  # type: ignore[misc]
    for canary in c.canaries:
        assert canary.event_ids
        for ref in canary.event_ids:
            assert ref in index and lo <= index[ref].timestamp_ms < hi
    by = {k.kind: k for k in c.canaries}
    assert len(by["watchlist_ip"].event_ids) == 5
    assert ipaddress.ip_address(by["watchlist_ip"].entity[1]) in ipaddress.ip_network("192.0.2.0/24")
    assert len(by["rare_process"].event_ids) == 3
    assert len(by["fail_then_success"].event_ids) == 7
    outcomes = [_get(index[r].doc, "event.outcome") for r in by["fail_then_success"].event_ids]
    assert outcomes == ["failure"] * 6 + ["success"]
    stamps = [index[r].timestamp_ms for r in by["fail_then_success"].event_ids]
    assert stamps[-1] - stamps[0] <= 30 * 60_000
    assert len(by["burst"].event_ids) >= 50
    burst = [index[r].timestamp_ms for r in by["burst"].event_ids]
    assert max(burst) - min(burst) < 3_600_000
    assert corpus(3, "review", "no_canaries").canaries == ()


def test_the_canary_free_review_corpus_differs_only_by_the_canaries() -> None:
    with_canaries = {d.ref for d in corpus(2, "review").docs}
    without = {d.ref for d in corpus(2, "review", "no_canaries").docs}
    injected = {ref for k in corpus(2, "review").canaries for ref in k.event_ids}
    assert with_canaries - without == injected and without <= with_canaries


# --------------------------------------------------------------------------- #
# Item 13: the Demo corpora are untouched
# --------------------------------------------------------------------------- #
def test_the_demo_corpora_do_not_import_the_evaluation_corpus() -> None:
    from app.engine import demo_elastic, demo_event_logs

    for module in (demo_elastic, demo_event_logs):
        source = open(module.__file__, encoding="utf-8").read()  # noqa: SIM115
        assert "hunt_eval" not in source and INJECTION_MARKER not in source
