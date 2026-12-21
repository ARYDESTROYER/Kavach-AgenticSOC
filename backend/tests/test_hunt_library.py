"""Round 20 HUNT-06 (HUNT SPEC 4.12.2, 4.12.3, 9.1 items 19, 22 and 23): the built-in hunt library.

Six hunts in ``app/hunts/library/*.toml`` validate, their ids are the catalogue's
``BUILTIN_HUNT_IDS`` (so ``load_catalog(known_hunts=library_ids())`` holds), every query's grammar
text passes ``check_query`` under the model policy, and the validator refuses each bad case: a
reference outside the allowlist, an unknown ATT&CK id, an unknown field, an unbounded window, reads
beyond 10, a leading wildcard (the earlier ``url.path:*upload*``) and a virtual field. The ES|QL text
is pinned per hunt; the outcome rule and the rotation are pure and pinned.
"""

from __future__ import annotations

import copy

import pytest

from app.engine import hunt_rotation as rot
from app.hunts import catalog
from app.hunts.library import (
    ESQL_MAX_CHARS,
    LibraryError,
    QueryRun,
    checked_queries,
    esql_text,
    grammar_texts,
    hunt_by_id,
    hunt_outcome,
    library_ids,
    load_library,
    read_documents,
    reference_allowed,
    validate_hunt,
    validate_library,
)

LIBRARY = load_library()
DOCS = read_documents()


def _doc(hunt_id: str = "hunt-auth-spray") -> dict:
    return copy.deepcopy(DOCS[f"{hunt_id}.toml"])


def _problems(doc: dict, hunt_id: str = "hunt-auth-spray") -> list[str]:
    return validate_hunt(doc, file_name=f"{hunt_id}.toml")


def test_the_six_hunts_validate_and_are_the_catalogue_ids() -> None:
    assert validate_library(DOCS) == []
    assert sorted(library_ids()) == sorted(catalog.BUILTIN_HUNT_IDS)
    assert len(LIBRARY) == 6
    catalog.load_catalog(known_hunts=library_ids())
    for hunt in LIBRARY:
        assert checked_queries(hunt) == [], hunt.id
        assert hunt.reads_per_source <= 10
        assert hunt_by_id(hunt.id) is hunt


def test_every_query_grammar_text_is_listed_for_the_model() -> None:
    spray = hunt_by_id("hunt-auth-spray")
    texts = grammar_texts(spray)
    assert [t["id"] for t in texts] == ["spray", "then_success"]
    assert texts[0]["grammar"] == "event.category:authentication AND event.outcome:failure"
    # A sequence holds its first or then events (AND binds tighter than OR).
    assert texts[1]["grammar"] == ("event.category:authentication AND event.outcome:failure OR "
                                   "event.category:authentication AND event.outcome:success")


def test_the_earlier_upload_wildcard_is_refused_as_a_leading_wildcard() -> None:
    doc = _doc("hunt-web-exploit-then-upload")
    doc["hunt"]["queries"][0]["then"] = "event.category:web AND event.outcome:success AND url.path:*upload*"
    problems = _problems(doc, "hunt-web-exploit-then-upload")
    assert any("leading_wildcard" in p for p in problems), problems


@pytest.mark.parametrize("mutate, expected", [
    (lambda h: h.update(references=["https://example.com/blog"]), "outside the allowed references"),
    (lambda h: h.update(mitre=["T9999"]), "is not in the bundled ATT&CK corpus"),
    (lambda h: h["queries"][0].update(target="user.password"), "user.password"),
    (lambda h: h.update(reads_per_source=11), "an integer from 1 to 10"),
    (lambda h: h["queries"][1].update(within="48h"), "at most 24h"),
    (lambda h: h["queries"][0].update(where="@role:events AND event.outcome:failure"), "@role"),
    (lambda h: h.update(id="hunt-other-name"), "disagrees with the file name"),
    (lambda h: h.update(outcome={"validated_when": ["then_success"]}), "is a context query, not a finding"),
    (lambda h: h.update(colour="red"), "unknown key"),
])
def test_the_validator_refuses_each_bad_case(mutate, expected: str) -> None:
    doc = _doc()
    mutate(doc["hunt"])
    problems = _problems(doc)
    assert any(expected in p for p in problems), problems


def test_a_reference_must_be_an_allowed_https_url() -> None:
    assert reference_allowed("https://attack.mitre.org/techniques/T1110/")
    assert not reference_allowed("http://attack.mitre.org/techniques/T1110/")
    assert not reference_allowed("https://attack.mitre.org.evil.example/")


def test_a_bad_library_file_stops_the_load(tmp_path) -> None:
    (tmp_path / "hunt-bad.toml").write_text('[hunt]\nid = "hunt-bad"\n', encoding="utf-8")
    with pytest.raises(LibraryError):
        load_library(tmp_path)


def test_the_outcome_rule() -> None:
    spray = hunt_by_id("hunt-auth-spray")
    found = [QueryRun("spray", "finding", candidates=1), QueryRun("then_success", "context")]
    assert hunt_outcome(spray, found, readable_sources=1) == "validated"
    nothing = [QueryRun("spray", "finding"), QueryRun("then_success", "context")]
    assert hunt_outcome(spray, nothing, readable_sources=1) == "invalidated"
    cut = [QueryRun("spray", "finding", cut=True), QueryRun("then_success", "context")]
    assert hunt_outcome(spray, cut, readable_sources=1) == "inconclusive"
    failed = [QueryRun("spray", "finding", failed_sources=["s1"])]
    assert hunt_outcome(spray, failed, readable_sources=1) == "inconclusive"
    # A cut read that still found a candidate validates (HUNT-D8).
    assert hunt_outcome(spray, [QueryRun("spray", "finding", candidates=2, cut=True)], readable_sources=1) \
        == "validated"
    assert hunt_outcome(spray, nothing, readable_sources=0) == "failed_no_data"
    assert hunt_outcome(spray, nothing, readable_sources=1, missing_everywhere=["user.name"]) == "failed_no_data"


@pytest.mark.parametrize("hunt_id", sorted(catalog.BUILTIN_HUNT_IDS))
def test_the_esql_text_is_pinned(hunt_id: str) -> None:
    text = esql_text(hunt_by_id(hunt_id), index_pattern="logs-*")
    assert text == ESQL_GOLDEN[hunt_id]
    assert len(text) <= ESQL_MAX_CHARS


def test_the_esql_window_and_pattern_follow_the_read() -> None:
    text = esql_text(hunt_by_id("hunt-auth-spray"), index_pattern="events-*", window_days=3)
    assert "FROM events-*" in text and "NOW() - 3 days" in text and "logs-*" not in text


# --------------------------------------------------------------------------- #
# Rotation (HUNT SPEC 4.12.3)
# --------------------------------------------------------------------------- #
CASES = [
    rot.RotationHunt("hunt-auth-spray", ("T1110.003",), days_since_last_run=1),
    rot.RotationHunt("hunt-web-tier-scan", ("T1595.002",), days_since_last_run=None),
    rot.RotationHunt("hunt-new-signin-source", ("T1078",), fields_present=False, days_since_last_run=3),
    rot.RotationHunt("hunt-multi-technique-source", ("T1190", "T1110"), days_since_last_run=7),
    rot.RotationHunt("hunt-web-exploit-then-upload", ("T1190",), ready=False),
    rot.RotationHunt("hunt-auth-fail-then-success", ("T1110",), enabled=False),
]


def test_rotation_scores_are_pinned() -> None:
    picks = rot.rotate(CASES, reviewed_date="2026-12-15", top_technique="T1110", uncovered=("T1595.002",))
    scored = [(p.hunt_id, p.score, p.skipped) for p in picks]
    assert scored == [
        ("hunt-web-tier-scan", 6.0, False),            # no detection 2 + fields 2 + 14 days / 7
        ("hunt-multi-technique-source", 6.0, False),   # top technique 3 + fields 2 + 7 / 7
        ("hunt-auth-spray", 5.1429, False),            # sub-technique of the top 3 + fields 2 + 1 / 7
        ("hunt-new-signin-source", 0.4286, False),     # no fields, 3 / 7
        ("hunt-web-exploit-then-upload", 0.0, True),   # not ready: last, skipped
    ]
    # The two at 6.0 are ordered by the reviewed date's hash.
    assert rot.tie_break("2026-12-15", "hunt-web-tier-scan") < rot.tie_break("2026-12-15", "hunt-multi-technique-source")
    skipped = picks[-1]
    assert skipped.reason == "no target source holds its fields"
    assert "hunt-auth-fail-then-success" not in [p.hunt_id for p in picks]
    assert rot.top_two(picks) == [p.hunt_id for p in picks[:2]]


def test_rotation_ties_follow_the_reviewed_date_hash() -> None:
    a = rot.RotationHunt("hunt-a-one", ("T1110",), days_since_last_run=7)
    b = rot.RotationHunt("hunt-b-two", ("T1110",), days_since_last_run=7)
    for day in ("2026-12-15", "2026-12-16", "2026-12-17"):
        picks = rot.rotate([a, b], reviewed_date=day)
        expected = sorted(["hunt-a-one", "hunt-b-two"], key=lambda h: rot.tie_break(day, h))
        assert [p.hunt_id for p in picks] == expected


def test_the_fixed_order_is_used_only_when_passed() -> None:
    order = ["hunt-new-signin-source", "hunt-auth-spray"]
    picks = rot.rotate(CASES, reviewed_date="2026-12-15", fixed_order=order)
    assert [p.hunt_id for p in picks][:2] == order
    assert picks[-1].skipped


#: ES|QL golden texts per hunt (index pattern logs-*, 7 days; HUNT SPEC 9.1 item 22).
ESQL_GOLDEN: dict[str, str] = {
    'hunt-auth-fail-then-success': (
        '// hunt-auth-fail-then-success: seq (finding)\n'
        '// Agentic SOC checks that a then event follows the first events within 30m.\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND ((event.category == "authentication" AND event.outcome == "failure") OR (event.category == "authentication" AND event.outcome == "success"))\n'
        '| EVAL is_first = CASE(event.category == "authentication" AND event.outcome == "failure", 1, 0), is_then = CASE(event.category == "authentication" AND event.outcome == "success", 1, 0)\n'
        '| STATS firsts = SUM(is_first), thens = SUM(is_then), first_at = MIN(@timestamp), last_at = MAX(@timestamp) BY source.ip, user.name\n'
        '| WHERE firsts >= 5 AND thens >= 1\n'
        '| SORT firsts DESC\n'
        '| LIMIT 100'
    ),
    'hunt-auth-spray': (
        '// hunt-auth-spray: spray (finding)\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND (event.category == "authentication" AND event.outcome == "failure")\n'
        '| STATS events = COUNT(*), distinct_values = COUNT_DISTINCT(user.name) BY source.ip\n'
        '| WHERE distinct_values >= 3 AND events >= 10\n'
        '| SORT distinct_values DESC\n'
        '| LIMIT 500\n'
        '\n'
        '// hunt-auth-spray: then_success (context)\n'
        '// Agentic SOC checks that a then event follows the first events within 30m.\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND ((event.category == "authentication" AND event.outcome == "failure") OR (event.category == "authentication" AND event.outcome == "success"))\n'
        '| EVAL is_first = CASE(event.category == "authentication" AND event.outcome == "failure", 1, 0), is_then = CASE(event.category == "authentication" AND event.outcome == "success", 1, 0)\n'
        '| STATS firsts = SUM(is_first), thens = SUM(is_then), first_at = MIN(@timestamp), last_at = MAX(@timestamp) BY source.ip\n'
        '| WHERE firsts >= 1 AND thens >= 1\n'
        '| SORT firsts DESC\n'
        '| LIMIT 100'
    ),
    'hunt-multi-technique-source': (
        '// hunt-multi-technique-source: multi (finding)\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND (event.outcome == "failure")\n'
        '| STATS events = COUNT(*), distinct_values = COUNT_DISTINCT(event.category) BY source.ip\n'
        '| WHERE distinct_values >= 2 AND events >= 10\n'
        '| SORT distinct_values DESC\n'
        '| LIMIT 500'
    ),
    'hunt-new-signin-source': (
        '// hunt-new-signin-source: new_pairs (finding)\n'
        '// Agentic SOC compares source.ip as its /24 or /64 range.\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 21 days AND (event.category == "authentication" AND event.outcome == "success")\n'
        '| STATS first_at = MIN(@timestamp), events = COUNT(*) BY user.name, source.ip\n'
        '| WHERE first_at >= NOW() - 7 days\n'
        '| SORT first_at DESC\n'
        '| LIMIT 500'
    ),
    'hunt-web-exploit-then-upload': (
        '// hunt-web-exploit-then-upload: seq (finding)\n'
        '// Agentic SOC checks that a then event follows the first events within 1h.\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND ((event.category == "web" AND event.outcome == "failure") OR (event.category == "web" AND event.outcome == "success" AND (event.action == "upload" OR url.path LIKE "/upload*")))\n'
        '| EVAL is_first = CASE(event.category == "web" AND event.outcome == "failure", 1, 0), is_then = CASE(event.category == "web" AND event.outcome == "success" AND (event.action == "upload" OR url.path LIKE "/upload*"), 1, 0)\n'
        '| STATS firsts = SUM(is_first), thens = SUM(is_then), first_at = MIN(@timestamp), last_at = MAX(@timestamp) BY source.ip, host.name\n'
        '| WHERE firsts >= 3 AND thens >= 1\n'
        '| SORT firsts DESC\n'
        '| LIMIT 100'
    ),
    'hunt-web-tier-scan': (
        '// hunt-web-tier-scan: ports (context)\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND (event.category == "network" AND event.outcome == "failure")\n'
        '| STATS events = COUNT(*), distinct_values = COUNT_DISTINCT(destination.port) BY source.ip\n'
        '| WHERE distinct_values >= 20 AND events >= 20\n'
        '| SORT distinct_values DESC\n'
        '| LIMIT 500\n'
        '\n'
        '// hunt-web-tier-scan: access (finding)\n'
        '// Agentic SOC checks that a then event follows the first events within 1h.\n'
        'FROM logs-*\n'
        '| WHERE @timestamp >= NOW() - 7 days AND ((event.category == "network" AND event.outcome == "failure") OR (event.outcome == "success"))\n'
        '| EVAL is_first = CASE(event.category == "network" AND event.outcome == "failure", 1, 0), is_then = CASE(event.outcome == "success", 1, 0)\n'
        '| STATS firsts = SUM(is_first), thens = SUM(is_then), first_at = MIN(@timestamp), last_at = MAX(@timestamp) BY source.ip, destination.ip\n'
        '| WHERE firsts >= 1 AND thens >= 1\n'
        '| SORT firsts DESC\n'
        '| LIMIT 100'
    ),
}
