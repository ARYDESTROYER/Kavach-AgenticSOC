#!/usr/bin/env python3
"""Measure the v2 investigator's cumulative tokens on the worst-case planner (offline).

Round 20 (LOGS SPEC 5.11, LOGS-D17). The default ``investigator_logs.max_tokens`` is the smallest
multiple of 10,000 at least 1.25 times the 95th percentile of the cumulative tokens (prompt plus
completion, as ``budget.add_tokens`` counts them) of a scripted worst-case planner that uses every
``max_tool_calls`` on the heaviest tools, over twelve large member events and one to seven sources
holding large rows, through the real prompts, adapter and digest rule. Run it from the repository
root with the backend's virtual environment:

    backend/.venv/bin/python scripts/measure_investigator_tokens.py [--runs 20] [--json]

It prints, per run, the sources and the cumulative tokens, then the median, the 95th percentile,
the default the rule gives and the shipped default. No network, no model, no key: the planner and
the stack are the offline suite's (``backend/tests/investigator_token_planner.py``). The figures
are recorded in ``docs/research/2026-12-round20/logs/MEASURE.md``; once HUNT's corpus is merged,
part 2 adds the v2 planner over the corpus.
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
    args = parser.parse_args()
    sys.path.insert(0, os.path.abspath(BACKEND))
    os.chdir(os.path.abspath(BACKEND))
    logging.disable(logging.WARNING)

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


if __name__ == "__main__":
    sys.exit(main())
