#!/usr/bin/env python3
"""Measure the v2 investigator's cumulative tokens on the worst-case planner (offline).

Round 20 (LOGS SPEC 5.11, LOGS-D17). The default ``investigator_logs.max_tokens`` is the smallest
multiple of 10,000 at least 1.25 times the 95th percentile of the cumulative tokens (prompt plus
completion, as ``budget.add_tokens`` counts them) of a scripted worst-case planner that uses every
``max_tool_calls`` on the heaviest tools, over twelve large member events and one to seven sources
holding large rows, through the real prompts, adapter and digest rule. Run it from the repository
root with the backend's virtual environment:

    backend/.venv/bin/python scripts/measure_investigator_tokens.py [--runs 20] [--json]
    backend/.venv/bin/python scripts/measure_investigator_tokens.py --corpus [--json]

It prints, per run, the sources and the cumulative tokens, then the median, the 95th percentile,
the default the rule gives and the shipped default. No network, no model, no key: the planner and
the stack are the offline suite's (``backend/tests/investigator_token_planner.py``). The figures
are recorded in ``docs/research/2026-12-round20/logs/MEASURE.md``.

``--corpus`` (part 2) runs the second planner instead: both arms of the corpus lane
(``app/engine/investigator_eval.py``) over every scenario of HUNT's evaluation corpus, built from
the instant HUNT's tests use, and prints each arm's median and 95th percentile of cumulative
tokens, the reach per category, the recorded reading and the forced-compromise pass. It takes
about two and a half minutes.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys

BACKEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), os.pardir, "backend")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("--runs", type=int, default=20, help="how many seeded variants (default 20)")
    parser.add_argument("--json", action="store_true", help="print the figures as JSON")
    parser.add_argument("--corpus", action="store_true",
                        help="run the v1 and v2 planners over HUNT's evaluation corpus instead")
    args = parser.parse_args()
    sys.path.insert(0, os.path.abspath(BACKEND))
    os.chdir(os.path.abspath(BACKEND))
    logging.disable(logging.WARNING)
    if args.corpus:
        return corpus_main(as_json=args.json)

    from app.config import InvestigatorLogsConfig
    from tests.investigator_token_planner import default_for, measure

    figures = asyncio.run(measure(args.runs))
    shipped = InvestigatorLogsConfig().max_tokens
    figures["default_by_rule"] = default_for(figures["p95"])
    figures["shipped_default"] = shipped
    if args.json:
        print(json.dumps(figures, indent=2))
        return 0
    print(f"max_tool_calls {figures['max_tool_calls']}, {len(figures['runs'])} runs")
    for run in figures["runs"]:
        print(f"  seed {run['seed']:>2}  sources {run['sources']}  model calls {run['model_calls']}"
              f"  tokens {run['tokens']:,}")
    print(f"median {figures['median']:,.0f}  p95 {figures['p95']:,.0f}  "
          f"1.25 x p95 {1.25 * figures['p95']:,.0f}")
    print(f"default by the rule {figures['default_by_rule']:,}  shipped {shipped:,}")
    return 0 if shipped >= 1.25 * figures["p95"] else 1


#: The instant HUNT's corpus tests build from (2026-12-15 11:20 UTC); the lane test uses it too.
CORPUS_NOW = 1_797_333_600_000


def corpus_main(*, as_json: bool) -> int:
    """The second planner: both arms of the corpus lane over HUNT's corpus."""
    from app.engine import investigator_eval as lane_eval

    module = lane_eval.require_corpus()
    corpus = module.build_corpus(0, CORPUS_NOW, profile="full")
    run = asyncio.run(lane_eval.run_lane(corpus, forced_pass=True))
    figures: dict[str, object] = {"scenarios": len(run.pairs), "seconds": run.seconds,
                                  "corpus_sha256": run.corpus_sha256}
    for arm in ("v1", "v2"):
        tokens = [getattr(p, arm).tokens for p in run.pairs]
        reads = [getattr(p, arm).reads for p in run.pairs]
        rank = lane_eval.nearest_rank
        figures[arm] = {"median_tokens": rank(tokens, 0.5), "p95_tokens": rank(tokens, 0.95),
                        "max_tokens": max(tokens), "median_reads": rank(reads, 0.5),
                        "max_reads": max(reads)}
    figures["reach"] = lane_eval.reach_by_category(run.pairs)
    figures["reading"] = lane_eval.corpus_reading(run.pairs).as_dict()
    if as_json:
        print(json.dumps(figures, indent=2))
        return 0
    print("\n".join(lane_eval.summary_lines(run)))
    for arm in ("v1", "v2"):
        cell = figures[arm]
        assert isinstance(cell, dict)
        print(f"{arm}: tokens median {cell['median_tokens']:,} p95 {cell['p95_tokens']:,} "
              f"max {cell['max_tokens']:,}; reads median {cell['median_reads']} max {cell['max_reads']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
