"""Round 20 HUNT part 2 (SPEC 4.8.3, 4.8.4, 4.12.5 step 5, 9.1 items 67, 68, 71; HUNT-D9,
HUNT-D38, HUNT-D44): lead identity and scoring, pure."""

from __future__ import annotations

from typing import Any

import pytest

from app.engine import hunt_scoring as sc


def doc(**fields: Any) -> dict[str, Any]:
    return {k.replace("__", "."): v for k, v in fields.items()}


# --------------------------------------------------------------------------- #
# The entity of a sampled event (one test per row of the table, HUNT-D38)
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("event,expected", [
    # authentication and iam: the account, else an internal source address
    (doc(event__category=["authentication"], user__name="alice", source__ip="10.0.0.5"), ("user", "alice")),
    (doc(event__category="iam", source__ip="10.0.0.5"), ("ip", "10.0.0.5")),
    (doc(event__category="authentication", source__ip="203.0.113.9"), None),
    # process, file, registry, driver, library, package: the host
    (doc(event__category="process", host__name="wks-1", user__name="bob"), ("host", "wks-1")),
    (doc(event__category="file", host__name="wks-2"), ("host", "wks-2")),
    (doc(event__category="package", user__name="bob"), None),
    # a DNS event: the host, else an internal source address
    (doc(event__category="network", dns__question__name="x.example", host__name="wks-3"), ("host", "wks-3")),
    (doc(event__category="network", dns__question__name="x.example", source__ip="192.168.1.4"),
     ("ip", "192.168.1.4")),
    # network and web with an internal source address: the address
    (doc(event__category="network", source__ip="172.16.0.7", host__name="srv"), ("ip", "172.16.0.7")),
    (doc(event__category="web", source__ip="fe80::1"), ("ip", "fe80::1")),
    # network and web with an outside source address: the internal host reached, else none
    (doc(event__category="web", source__ip="192.0.2.200", host__name="web-01"), ("host", "web-01")),
    (doc(event__category="network", source__ip="198.51.100.7"), None),
    # anything else: the host, else the account, else none
    (doc(event__category="configuration", host__name="h1", user__name="u1"), ("host", "h1")),
    (doc(event__category="configuration", user__name="u1"), ("user", "u1")),
    (doc(event__category="configuration"), None),
])
def test_the_entity_table(event: dict[str, Any], expected: tuple[str, str] | None) -> None:
    ent = sc.entity_of(event)
    assert ((ent.kind, ent.value) if ent else None) == expected


def test_internal_follows_the_threat_context_rule() -> None:
    assert sc.is_internal("10.1.2.3") and sc.is_internal("127.0.0.1") and sc.is_internal("169.254.1.1")
    # The documentation ranges are never internal (the Demo's outside scanner uses one).
    assert not sc.is_internal("192.0.2.200") and not sc.is_internal("198.51.100.1")
    assert not sc.is_internal("203.0.113.5") and not sc.is_internal("8.8.8.8") and not sc.is_internal("x")


# --------------------------------------------------------------------------- #
# Lead identity (HUNT-D44)
# --------------------------------------------------------------------------- #
def test_a_lead_key_is_the_entity_and_the_pair() -> None:
    key = sc.lead_key("user", "alice", "network", "10.0.0.0/24")
    assert len(key) == 16 and key == sc.lead_key("user", "alice", "network", "10.0.0.0/24")
    assert key != sc.lead_key("user", "alice")
    assert sc.network_of("10.0.0.77") == "10.0.0.0/24"
    assert sc.network_of("2001:db8:1:2:3::9") == "2001:db8:1:2::/64"


def _finding(method: str, value: str, *, pair: dict[str, Any] | None = None, points: int = 25,
             name: str = "first_seen", slot: int = 2, stratum: str | None = None) -> sc.Finding:
    f = sc.Finding(method, sc.family_of(method), slot, {"kind": "user", "value": value}, pair=pair,
                   refs=[{"source_id": "s", "index": "i", "id": f"{method}-{value}", "at": None}], event_total=1,
                   stratum=stratum)
    f.score.add(sc.Component(name, points, "detail"))
    return f


def test_one_entity_and_pair_found_by_several_methods_is_one_lead() -> None:
    pair = {"kind": "network", "value": "192.0.2.0/24"}
    leads = sc.merge([_finding("first_seen", "alice", pair=pair),
                      _finding("hunt-new-signin-source", "alice", pair=pair, points=30, name="library", slot=5),
                      _finding("random", "alice", points=40, name="indicator", slot=4)])
    assert len(leads) == 2
    paired = next(lead for lead in leads if lead.pair)
    assert paired.methods == ["first_seen", "hunt-new-signin-source"]
    assert paired.score.total == 55 and len(paired.refs) == 2


def test_the_caps_per_method_stratum_entity_and_run() -> None:
    seed = "seed"
    many = [_finding("random", f"u{i}", points=30, name="indicator", slot=4, stratum="a" if i < 8 else "b")
            for i in range(12)]
    kept = sc.cap_slot(many, 10, seed, per_stratum=sc.PER_STRATUM, floor=25)
    assert len([f for f in kept if f.stratum == "a"]) == 5 and len(kept) == 9
    assert sc.cap_slot(many, 10, seed, floor=35) == []
    same = [_finding("first_seen", "bob", pair={"kind": "host", "value": f"h{i}"}) for i in range(5)]
    assert len(sc.cap_run(sc.merge(same), seed)) == sc.PER_ENTITY
    lots = [_finding("first_seen", f"u{i}") for i in range(60)]
    assert len(sc.cap_run(sc.merge(lots), seed)) == sc.MAX_LEADS


def _pair_finding(user: str, kind_rank: int, prevalence: int, *, success: bool) -> sc.Finding:
    pair = {"kind": "network", "value": f"10.{prevalence}.0.0/24"} if kind_rank == 0 else \
        {"kind": "host", "value": f"host-{user}"}
    f = sc.Finding("first_seen", "first_seen", 2, {"kind": "user", "value": user}, pair=pair,
                   rank=(kind_rank, prevalence))
    f.score.add(sc.Component("first_seen", 25, "new"))
    if success:
        f.score.add(sc.Component("first_seen_success", 10, "success"))
    return f


def test_slot_two_takes_its_pair_kinds_in_turn_under_the_cap() -> None:
    """HUNT2-R9: five new sign-in pairs and two new host pairs; the cap of four keeps two of
    each, sign-in first (HUNT-D10 order), each kind by prevalence."""
    signins = [_pair_finding(f"s{i}", 0, i, success=True) for i in range(5)]
    hosts = [_pair_finding("r.alvarez", 1, 0, success=False), _pair_finding("b.lee", 1, 3, success=False)]
    seed = "seed"
    plain = sc.cap_slot([*signins, *hosts], 4, seed)
    assert [f.rank[0] for f in plain] == [0, 0, 0, 0]
    kept = sc.cap_slot([*hosts, *signins], 4, seed, interleave=True)
    assert [(f.rank[0], f.entity["value"]) for f in kept] == [(0, "s0"), (1, "r.alvarez"), (0, "s1"), (1, "b.lee")]
    # One kind alone, or one host pair, still fills the cap from the other kind.
    assert [f.entity["value"] for f in sc.cap_slot(signins, 4, seed, interleave=True)] == ["s0", "s1", "s2", "s3"]
    one = sc.cap_slot([*signins, hosts[0]], 4, seed, interleave=True)
    assert [f.entity["value"] for f in one] == ["s0", "r.alvarez", "s1", "s2"]
    # The order inside a kind is the slot's own: prevalence, then the hash; the input order is irrelevant.
    assert sc.interleave_findings(list(reversed([*signins, *hosts])), seed) == \
        sc.interleave_findings([*signins, *hosts], seed)


def test_the_review_sample_is_three_by_the_smallest_hash() -> None:
    keys = [sc.lead_key("user", f"u{i}") for i in range(10)]
    picked = sc.review_sample(keys, "seed-1")
    assert len(picked) == 3 and picked == sc.review_sample(list(reversed(keys)), "seed-1")
    assert picked != sc.review_sample(keys, "seed-2")


# --------------------------------------------------------------------------- #
# Points (4.8.4)
# --------------------------------------------------------------------------- #
def test_rarity_points() -> None:
    assert sc.rarity_points(0, 1000, complete=True) == 20
    assert sc.rarity_points(1, 1000, complete=True) == 15
    assert sc.rarity_points(1, 100_000, complete=True) == 20
    assert sc.rarity_points(500, 1000, complete=True) == 1
    # A cut history read scores nothing (HUNT-D8).
    assert sc.rarity_points(0, 1000, complete=False) == 0


def _hours(entry: dict[str, dict[str, int]]) -> dict[str, Any]:
    return {"field": "host.name", "value": "wks-1", "hours": entry}


def test_outside_hours_reads_the_other_days_only() -> None:
    assert sc.outside_hours(_hours({"2:3": {"2026-12-09": 4}}), 2, 3, "2026-12-16") is False
    assert sc.outside_hours(_hours({"2:3": {"2026-12-16": 4}}), 2, 3, "2026-12-16") is True
    assert sc.outside_hours(_hours({}), 2, 3, "2026-12-16") is True


def test_busy_needs_ten_times_the_median_and_fifty() -> None:
    assert sc.busy(_hours({"2:10": {"2026-12-16": 60, "2026-12-09": 5}}), 2, 10, "2026-12-16") is True
    assert sc.busy(_hours({"2:10": {"2026-12-16": 60, "2026-12-09": 7}}), 2, 10, "2026-12-16") is False
    assert sc.busy(_hours({"2:10": {"2026-12-16": 49}}), 2, 10, "2026-12-16") is False
    assert sc.busy(_hours({"2:10": {"2026-12-16": 50}}), 2, 10, "2026-12-16") is True


def test_the_pre_rank_reads_a_burst_with_no_rare_value() -> None:
    stats = {("host", "quiet"): (0, 1), ("host", "burst"): (0, 18), ("user", "pointy"): (25, 1)}
    order = sc.pre_rank(stats, "seed", limit=2)
    assert order == [("user", "pointy"), ("host", "burst")]
