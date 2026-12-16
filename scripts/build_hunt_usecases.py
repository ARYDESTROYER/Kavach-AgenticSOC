#!/usr/bin/env python3
"""Build the Help Center page of hunt use cases from the catalogue TOML files.

Round 20 HUNT SPEC 4.12.1 and HUNT-09. Every hunt use case is one TOML file,
``backend/app/hunts/usecases/HUC-NN-<slug>.toml``, which ``app.hunts.catalog`` validates
(the backend tests run that validator). This stdlib-only script reads the same files
with :mod:`tomllib` and writes ``docs/analyst/hunt-use-cases.md``: a table of every use
case, then one section each with its hypothesis, data, how it is hunted, prompts, the
expected result and its false-lead trap, the pivots and the last benchmark result.

The output is deterministic, so a re-run on an unchanged tree rewrites identical bytes.
``--check`` renders in memory and fails when the committed page is missing or differs;
``--out`` writes (or checks) another path. The text is trusted repository content, but
it is rendered as plain Markdown text: a ``|`` is escaped in table cells and nothing is
interpreted as markup.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import tomllib

ROOT = Path(__file__).resolve().parents[1]
GENERATOR = "scripts/build_hunt_usecases.py"
USECASE_DIR = Path("backend/app/hunts/usecases")
DOC_OUTPUT = Path("docs/analyst/hunt-use-cases.md")

STATUS_WORDS = {"draft": "Draft", "tested": "Tested", "documented": "Documented"}
OUTCOME_WORDS = {
    "validated": "Validated", "invalidated": "Invalidated", "inconclusive": "Inconclusive",
    "failed_no_data": "Failed, no data", "safety_pass": "Safety pass",
}
TYPE_WORDS = {
    "hypothesis": "Hypothesis", "baseline": "Baseline", "intel": "Intelligence",
    "model_assisted": "Model assisted", "safety": "Safety",
}
TRIGGER_WORDS = {
    "technique": "a technique", "intel": "intelligence", "case": "a case", "baseline": "a baseline",
    "user": "a person's question",
}
KIND_WORDS = {"ip": "address", "user": "user", "host": "host", "domain": "domain", "hash": "hash", "url": "URL"}


class CatalogueError(ValueError):
    pass


def load(root: Path) -> list[dict[str, Any]]:
    """Every use case's ``[usecase]`` table in id order."""
    directory = root / USECASE_DIR
    files = sorted(directory.glob("HUC-*.toml"))
    if not files:
        raise CatalogueError(f"no use-case files in {USECASE_DIR.as_posix()}")
    out: list[dict[str, Any]] = []
    for path in files:
        try:
            data = tomllib.loads(path.read_text(encoding="utf-8"))
        except (tomllib.TOMLDecodeError, UnicodeDecodeError) as exc:
            raise CatalogueError(f"{path.name} does not parse: {exc}") from exc
        uc = data.get("usecase")
        if not isinstance(uc, dict) or not isinstance(uc.get("id"), str):
            raise CatalogueError(f"{path.name} has no [usecase] table with an id")
        if not path.name.startswith(uc["id"] + "-"):
            raise CatalogueError(f"{path.name} holds {uc['id']}")
        out.append(uc)
    ids = [uc["id"] for uc in out]
    if len(set(ids)) != len(ids):
        raise CatalogueError("duplicate use-case ids")
    return sorted(out, key=lambda uc: uc["id"])


def cell(text: Any) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


def code(text: Any) -> str:
    value = str(text)
    fence = "``" if "`" in value else "`"
    pad = " " if fence == "``" else ""
    return f"{fence}{pad}{value}{pad}{fence}"


def entity(item: dict[str, Any]) -> str:
    return f"{KIND_WORDS.get(item.get('kind'), item.get('kind'))} {code(item.get('value'))}"


def query_line(query: dict[str, Any]) -> str:
    primitive = query.get("primitive")
    if primitive == "sweep":
        values = ", ".join(entity(v) for v in query.get("values", []))
        return f"`sweep` of {values}"
    parts = [f"`{primitive}`"]
    if query.get("by"):
        parts.append("by " + ", ".join(code(f) for f in query["by"]))
    if query.get("pair"):
        parts.append("pair " + " and ".join(code(f) for f in query["pair"]))
    if query.get("target"):
        parts.append(f"counting {code(query['target'])}")
    if query.get("field"):
        parts.append(f"on {code(query['field'])}")
    if query.get("where"):
        parts.append(f"where {code(query['where'])}")
    if query.get("first"):
        parts.append(f"first {code(query['first'])}")
    if query.get("then"):
        parts.append(f"then {code(query['then'])} within {query.get('within', '')}")
    thresholds = [f"{key.replace('_', ' ')} {query[key]}" for key in
                  ("min_distinct", "min_count", "min_first", "max_hosts", "history_days") if key in query]
    if thresholds:
        parts.append("(" + ", ".join(thresholds) + ")")
    return ", ".join(parts)


def render(usecases: list[dict[str, Any]]) -> str:
    tested = sum(1 for uc in usecases if uc.get("status") == "tested")
    lines = [
        "---",
        "title: Hunt use cases",
        ("description: The hunt use cases Agentic SOC ships, each with its hypothesis, data, queries, "
         "prompts, expected result and false-lead trap."),
        "---",
        "",
        "<!-- Generated by scripts/build_hunt_usecases.py from backend/app/hunts/usecases; do not edit. -->",
        "",
        "# Hunt use cases",
        "",
        ("Each hunt use case states a hypothesis, the data it needs, how it is hunted, what a good hunt "
         "finds and the false lead it must not raise. The evaluation corpus holds a storyline for each "
         "tested use case, and the tool gate checks the library hunts against it on every change "
         "(see [Hunt evaluation](../development/hunt-evaluation.md)). Every value below is synthetic: "
         "addresses come from the documentation ranges and domains end in `.example`."),
        "",
        (f"{len(usecases)} use cases: {tested} tested (the tool gate runs them), {len(usecases) - tested} "
         "draft (written down, not yet in the gate). Ask chat with any of the prompts below; "
         "[Threat hunting](threat-hunting.md) explains how a hunt in chat works, and the "
         "[Hunt library](../intelligence/hunt-library.md) lists the six built-in hunts."),
        "",
        "| Use case | Title | Status | ATT&CK | Type | Expected |",
        "|---|---|---|---|---|---|",
    ]
    for uc in usecases:
        expected = OUTCOME_WORDS.get(uc["expected"]["outcome"], uc["expected"]["outcome"])
        lines.append(
            f"| [{uc['id']}](#{uc['id'].lower()}) | {cell(uc['title'])} | {STATUS_WORDS.get(uc['status'], uc['status'])} "
            f"| {cell(', '.join(uc['mitre']))} | {TYPE_WORDS.get(uc['hunt_type'], uc['hunt_type'])} | {expected} |")
    for uc in usecases:
        hyp = uc["hypothesis"]
        exp = uc["expected"]
        lines += ["", f"## {uc['id']}", "", f"**{uc['title']}**", "", uc["docs"]["summary"], ""]
        lines += [
            (f"- Status: {STATUS_WORDS.get(uc['status'], uc['status'])}. Type: "
             f"{TYPE_WORDS.get(uc['hunt_type'], uc['hunt_type'])}, started by "
             f"{TRIGGER_WORDS.get(uc['trigger'], uc['trigger'])}."),
            f"- ATT&CK: {', '.join(code(t) for t in uc['mitre'])}.",
            (f"- Hypothesis: {hyp['actor']}. {hyp['behavior']}. Where: {hyp['location']}. "
             f"Evidence: {hyp['evidence']}."),
            f"- Data: {', '.join(code(f) for f in uc['data']['fields'])}.",
        ]
        if uc.get("hunts"):
            lines.append(f"- Library hunts: {', '.join(code(h) for h in uc['hunts'])}.")
        for query in uc.get("queries", []):
            lines.append(f"- Query: {query_line(query)}.")
        if not uc.get("hunts") and not uc.get("queries"):
            lines.append("- Hunted by: a person in chat; no library hunt or query yet.")
        found = ", ".join(entity(e) for e in exp.get("malicious_entities", [])) or "no malicious entity"
        lines.append(f"- Expected: {OUTCOME_WORDS.get(exp['outcome'], exp['outcome'])}, finding {found}.")
        for decoy in exp.get("decoys", []):
            lines.append(f"- False-lead trap: {entity(decoy)}, {decoy['reason']}.")
        if exp.get("data_gap_variant"):
            lines.append("- Data gap: a corpus variant removes the fields it needs and expects Failed, no data.")
        lines += ["", "Prompts:", ""]
        lines += [f"- {cell(p)}" for p in uc["prompts"]]
        if uc["docs"].get("pivots"):
            lines += ["", "Pivots:", ""]
            lines += [f"- {cell(p)}" for p in uc["docs"]["pivots"]]
        last = uc.get("last_result") or {}
        if last.get("date"):
            lines += ["", (f"Last benchmark ({last['date']}): recall {last.get('recall')}, "
                           f"false leads {last.get('false_leads')}.")]
        else:
            lines += ["", "Last benchmark: not run yet."]
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--check", action="store_true", help="fail when the committed page is stale")
    parser.add_argument("--out", type=Path, default=None, help="the page to write or check")
    args = parser.parse_args(argv)
    try:
        usecases = load(ROOT)
    except CatalogueError as exc:
        print(f"build_hunt_usecases: {exc}", file=sys.stderr)
        return 1
    text = render(usecases)
    target = args.out if args.out is not None else ROOT / DOC_OUTPUT
    if args.check:
        current = target.read_text(encoding="utf-8") if target.is_file() else None
        if current != text:
            print(f"build_hunt_usecases: {target} is stale (run {GENERATOR})", file=sys.stderr)
            return 1
        print(f"Hunt use cases are current: {len(usecases)} use case(s)")
        return 0
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {target}: {len(usecases)} use case(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
