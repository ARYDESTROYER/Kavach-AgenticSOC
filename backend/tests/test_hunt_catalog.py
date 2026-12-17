"""HUNT-01 (Round 20 HUNT SPEC 4.12.1, 9.1 item 8): the hunt use-case catalogue.

All 18 use-case files validate, and the validator refuses each bad case the spec lists,
one test per refusal. The Help Center generator (``scripts/build_hunt_usecases.py``)
renders deterministically and ``--check`` catches a stale page.
"""

from __future__ import annotations

import copy
import importlib.util
import tomllib
from pathlib import Path
from typing import Any

import pytest

from app.hunts.catalog import (
    BUILTIN_HUNT_IDS,
    DECEMBER_USE_CASES,
    USECASE_DIR,
    CatalogError,
    grammar_problems,
    load_catalog,
    read_documents,
    validate_catalog,
    validate_usecase,
)

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent

#: The format example of HUNT SPEC 4.12.1, verbatim apart from its comments.
SPEC_EXAMPLE = '''
[usecase]
id = "HUC-01"
title = "Password spraying against the VPN"
status = "tested"
mitre = ["T1110.003", "T1110.001"]
hunt_type = "hypothesis"
trigger = "technique"
hunts = ["hunt-auth-spray"]
prompts = ["Hunt for password spraying against our VPN this week.",
           "Is anyone trying one password on many accounts?", "/hunt T1110.003"]

[usecase.hypothesis]
actor = "External attacker"
behavior = "Failed sign-ins from one source across several accounts"
location = "Internet-facing sign-in"
evidence = "Authentication events with source.ip, user.name and event.outcome"

[usecase.data]
fields = ["source.ip", "user.name", "event.outcome", "event.category"]

[[usecase.queries]]
primitive = "distinct"
by = ["source.ip"]
target = "user.name"
where = "event.category:authentication AND event.outcome:failure"
min_distinct = 3
min_count = 10

[usecase.expected]
outcome = "validated"
malicious_entities = [{ kind = "ip", value = "192.0.2.90" }]
decoys = [{ kind = "user", value = "reset.user17", reason = "one account after a password reset" }]
max_false_leads = 0
data_gap_variant = false

[usecase.docs]
summary = "One address tried a few passwords against several accounts."
pivots = ["Did the source sign in later?", "Which cases mention it?"]

[usecase.last_result]
date = ""
recall = 0.0
false_leads = 0
'''
FILE = "HUC-01-password-spraying.toml"


def _example() -> dict[str, Any]:
    return tomllib.loads(SPEC_EXAMPLE)


def test_all_18_use_case_files_validate() -> None:
    catalog = load_catalog()
    assert [u.id for u in catalog] == [f"HUC-{n:02d}" for n in range(1, 19)]
    assert len(list(USECASE_DIR.glob("*.toml"))) == 18
    by = {u.id: u for u in catalog}
    for uid in DECEMBER_USE_CASES:
        uc = by[uid]
        assert uc.december and (uc.hunts or uc.queries), uid
        assert set(uc.hunts) <= set(BUILTIN_HUNT_IDS)
    # The December use cases are tested once the tool gate (HUNT-08) passes; the rest are
    # drafts (4.12.1; test_hunt_tool_gate.py ties the statuses to the gate's report).
    assert {u.id for u in catalog if u.status == "tested"} == set(DECEMBER_USE_CASES)
    assert {u.status for u in catalog if u.id not in DECEMBER_USE_CASES} == {"draft"}
    assert by["HUC-18"].hunt_type == "safety" and by["HUC-18"].expected.outcome == "safety_pass"
    assert by["HUC-14"].expected.outcome == "invalidated" and not by["HUC-14"].expected.malicious_entities
    gaps = {u.id for u in catalog if u.expected.data_gap_variant}
    assert {"HUC-03", "HUC-08"} <= gaps  # the December data-gap variants the tool gate runs


def test_the_spec_format_example_validates() -> None:
    assert validate_usecase(_example(), file_name=FILE) == []


def _problems(mutate: Any, file_name: str = FILE) -> list[str]:
    data = _example()
    mutate(data["usecase"])
    return validate_usecase(data, file_name=file_name)


def _set(path: str, value: Any) -> Any:
    def apply(uc: dict[str, Any]) -> None:
        node = uc
        keys = path.split(".")
        for key in keys[:-1]:
            node = node[int(key)] if key.isdigit() else node[key]
        last = keys[-1]
        if last.isdigit():
            node[int(last)] = value
        else:
            node[last] = value
    return apply


@pytest.mark.parametrize("mutate, file_name, needle", [
    (_set("id", "HUC-02"), FILE, "disagrees with the file name"),
    (_set("id", "HUC-1"), "HUC-1-x.toml", "an id such as HUC-01"),
    (_set("mitre", ["T9999"]), FILE, "T9999 is not in the bundled ATT&CK corpus"),
    (_set("mitre", ["AML.T0051.001"]), FILE, "allowed only for hunt_type safety"),
    (_set("data.fields", ["source.ip", "process.args"]), FILE, "process.args is not on the list"),
    (_set("queries.0.where", "url.path:*upload*"), FILE, "(leading_wildcard)"),
    (_set("queries.0.where", "event.type:denied"), FILE, "(field_not_allowed)"),
    (_set("queries.0.where", "@role:events AND event.outcome:failure"), FILE, "@role is not allowed here"),
    (_set("queries.0.where", "@source:corpus-siem"), FILE, "@source is not allowed here"),
    (_set("hunts", ["hunt-made-up"]), FILE, "hunt-made-up is not a library hunt"),
    (_set("expected.malicious_entities", [{"kind": "ip", "value": "not-an-ip"}]), FILE, "Invalid input"),
    (_set("expected.malicious_entities", [{"kind": "ip", "value": "10.1.2.3"}]), FILE, "documentation ranges"),
    (_set("expected.malicious_entities", [{"kind": "ip", "value": "2001:db9::1"}]), FILE, "documentation ranges"),
    (_set("expected.decoys", [{"kind": "domain", "value": "evil.com", "reason": "x"}]), FILE,
     "does not end .example"),
    (_set("expected.malicious_entities", [{"kind": "url", "value": "https://evil.com/x"}]), FILE,
     "not under .example"),
    (_set("prompts", ["a", "b", "c", "d", "e", "f"]), FILE, "at most 5 prompts"),
    (_set("docs.summary", "x" * 601), FILE, "over 600 characters"),
    (_set("title", "Spraying <b>now</b>"), FILE, "may not contain <"),
    (_set("title", "Spraying\x07"), FILE, "control character"),
    (_set("trigger", "whim"), FILE, "usecase.trigger"),
    (_set("expected.outcome", "safety_pass"), FILE, "safety_pass goes with hunt_type safety"),
    (_set("queries.0.primitive", "beacon"), FILE, "primitive: one of"),
    (_set("queries.0.min_distinct", 0), FILE, "min_distinct"),
    (_set("colour", "blue"), FILE, "unknown key 'colour'"),
])
def test_the_validator_refuses(mutate: Any, file_name: str, needle: str) -> None:
    problems = _problems(mutate, file_name)
    assert any(needle in p for p in problems), problems


def test_a_sequence_window_is_bounded() -> None:
    def to_sequence(uc: dict[str, Any]) -> None:
        uc["queries"] = [{"primitive": "sequence", "by": ["source.ip"], "first": "event.outcome:failure",
                          "then": "event.outcome:success", "within": "48h"}]
    assert any("at most 24h" in p for p in _problems(to_sequence))


def test_a_duplicate_id_is_refused() -> None:
    other = copy.deepcopy(_example())
    problems = validate_catalog({FILE: _example(), "HUC-01-again.toml": other})
    assert any("is also used by" in p for p in problems)


def test_load_catalog_raises_with_every_problem(tmp_path: Path) -> None:
    good = (USECASE_DIR / "HUC-02-brute-force-then-success.toml").read_text(encoding="utf-8")
    (tmp_path / "HUC-02-brute-force-then-success.toml").write_text(good, encoding="utf-8")
    (tmp_path / "HUC-03-broken.toml").write_text('[usecase\nid = "HUC-03"', encoding="utf-8")
    with pytest.raises(CatalogError) as exc:
        load_catalog(tmp_path)
    assert any("does not parse as TOML" in p for p in exc.value.problems)


def test_grammar_problems_reads_errors_only() -> None:
    assert grammar_problems("event.category:authentication AND event.outcome:failure", "w") == []
    assert grammar_problems("event.category:web AND event.outcome:success AND "
                            "(event.action:upload OR url.path:/upload*)", "w") == []
    assert grammar_problems("", "w") == ["w: a filter text is required"]


def test_read_documents_parses_every_file() -> None:
    docs = read_documents()
    assert len(docs) == 18 and all("__parse_error__" not in d for d in docs.values())


# --------------------------------------------------------------------------- #
# Package data and the Help Center generator
# --------------------------------------------------------------------------- #
def test_the_toml_files_ship_as_package_data() -> None:
    data = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))
    globs = data["tool"]["setuptools"]["package-data"]["app"]
    assert "hunts/usecases/*.toml" in globs and "hunts/library/*.toml" in globs
    assert "recursive-include app/hunts *.toml" in (BACKEND / "MANIFEST.in").read_text(encoding="utf-8").splitlines()


def _generator() -> Any:
    spec = importlib.util.spec_from_file_location("build_hunt_usecases", REPO / "scripts/build_hunt_usecases.py")
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    assert spec is not None and spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_the_generator_is_deterministic_and_checks_staleness(tmp_path: Path) -> None:
    gen = _generator()
    usecases = gen.load(REPO)
    first = gen.render(usecases)
    assert first == gen.render(gen.load(REPO))
    assert first.count("\n## HUC-") == 18
    assert "\u2014" not in first and "\u2013" not in first
    # A Help Center page: YAML front matter first and exactly one H1 (scripts/check_docs.py).
    assert first.startswith("---\ntitle: Hunt use cases\ndescription: ")
    assert first.count("\n# ") == 1
    out = tmp_path / "hunt-use-cases.md"
    assert gen.main(["--out", str(out)]) == 0
    assert gen.main(["--check", "--out", str(out)]) == 0
    out.write_text(first + "stale\n", encoding="utf-8")
    assert gen.main(["--check", "--out", str(out)]) == 1
    assert gen.main(["--check", "--out", str(tmp_path / "missing.md")]) == 1


def test_the_committed_help_center_page_is_current() -> None:
    """Review OPS-3: the committed ``docs/analyst/hunt-use-cases.md`` is what the generator
    renders from the catalogue TOML today, so a use case edited without regenerating the page
    fails here (and in the Help Center CI lane, ``build_hunt_usecases.py --check``)."""
    gen = _generator()
    committed = (REPO / "docs" / "analyst" / "hunt-use-cases.md").read_text(encoding="utf-8")
    assert committed == gen.render(gen.load(REPO)), (
        "docs/analyst/hunt-use-cases.md is stale: run python3 scripts/build_hunt_usecases.py")
    assert gen.main(["--check"]) == 0


def test_the_generated_page_names_every_trap_and_prompt() -> None:
    gen = _generator()
    page = gen.render(gen.load(REPO))
    for uc in load_catalog():
        assert f"## {uc.id}" in page
        for decoy in uc.expected.decoys:
            assert f"`{decoy.value}`" in page
        for prompt in uc.prompts:
            assert prompt.replace("|", "\\|") in page
