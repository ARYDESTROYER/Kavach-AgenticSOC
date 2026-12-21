#!/usr/bin/env python3
"""Run the source Test against a real cluster from the command line (read-only).

Round 19 (SRC, sources SPEC 7.3 #14). CI has no Elasticsearch, so the maintainer runs
this once against a real 8.19 cluster (an API key's ``_has_privileges``, the D9
privilege names, hidden indices) and once against an OpenSearch cluster (the honest
``not_elasticsearch`` stop), and records the result:

    python3 scripts/probe_source_test.py --url https://elasticsearch:9200 \\
        --key-file ./read-only.key --index 'logs-*'
    python3 scripts/probe_source_test.py --url https://opensearch:9200 \\
        --key-file ./key --flavour opensearch

It runs the five check groups exactly as the Console does (the backend's own
``engine/source_test.py``, imported from ``backend/`` next to this script) as a draft:
nothing is saved, nothing is audited, no secret is printed. Every request is a read on
the given key (identity, ``_has_privileges``, ``_field_caps``, ``_resolve/index``,
searches, one point in time); none writes. Options: ``--ca <pem path>`` for a private
CA, ``--insecure`` to skip certificate checks (a throwaway lab only), ``--window`` (15m,
1h, 24h, 7d), ``--json`` for machine-readable output, ``--group`` to run one group.
Needs the backend's Python dependencies (``backend/.venv``).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

GLYPH = {"pass": "PASS", "warn": "WARN", "fail": "FAIL", "not_permitted": "N/P ", "skipped": "SKIP", "info": "INFO"}


async def _run(args: argparse.Namespace) -> int:
    import logging

    logging.getLogger("tlsoc.es").setLevel(logging.ERROR)  # a source client has no management key
    from app.config import Preferences, Secrets
    from app.engine import source_test as engine
    from app.models_sources import SourceTestOptions

    key = Path(args.key_file).read_text(encoding="utf-8").strip() if args.key_file else ""
    config: dict[str, object] = {"es_url": args.url, "data_view_pattern": args.index}
    if args.ca:
        config["es_ca_cert"] = Path(args.ca).read_text(encoding="utf-8")
    if args.insecure:
        config["es_verify_certs"] = False
    if args.time_field:
        config["time_field"] = args.time_field
    source_type = {"opensearch": "opensearch", "wazuh": "wazuh"}.get(args.flavour, "elasticsearch")
    options = SourceTestOptions(window=args.window)
    target = engine.build_target(
        prefs=Preferences(), secrets=Secrets(es_url="", es_api_key=None), deployment_client=None, saved=None,
        source_type=source_type, draft_config=config, draft_secrets={"es_api_key": key} if key else {},
        options=options)
    groups = [args.group] if args.group else list(engine.GROUP_ORDER)
    out: list[dict[str, object]] = []
    calls: list[dict[str, object]] = []
    try:
        for group in groups:
            outcome, feeds, more = await engine.run_group(target, group, options, run_calls=calls)
            calls.extend(outcome.latency)
            out.append({"group": group, "stop": outcome.stop, "stop_reason": outcome.stop_reason,
                        "checks": [c.model_dump(mode="json") for c in outcome.checks]})
            if outcome.stop:
                break
    finally:
        await target.close()
    if args.json:
        print(json.dumps({"endpoint": target.connection.endpoint, "groups": out}, indent=2))
    else:
        print(f"Endpoint: {target.connection.endpoint}")
        for entry in out:
            print(f"\n== {entry['group']} ==")
            for check in entry["checks"]:  # type: ignore[union-attr]
                print(f"  {GLYPH.get(check['status'], '????')}  {check['id']:<4} {check['title']}: {check['summary']}")
                if check.get("remediation"):
                    print(f"         What to do: {check['remediation']}")
            if entry["stop"]:
                print(f"  Stopped: {entry['stop_reason']}")
    failed = any(c["status"] == "fail" for e in out for c in e["checks"])  # type: ignore[union-attr]
    return 1 if failed else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--url", required=True, help="the cluster URL, for example https://elasticsearch:9200")
    parser.add_argument("--key-file", help="a file holding the read-only API key (never printed)")
    parser.add_argument("--index", default="logs-*", help="the index pattern to test (default logs-*)")
    parser.add_argument("--time-field", help="the time field (default @timestamp)")
    parser.add_argument("--flavour", choices=("elasticsearch", "opensearch", "wazuh"), default="elasticsearch")
    parser.add_argument("--ca", help="a CA certificate PEM file")
    parser.add_argument("--insecure", action="store_true", help="skip certificate verification (a lab only)")
    parser.add_argument("--window", choices=("15m", "1h", "24h", "7d"), default="24h")
    parser.add_argument("--group", choices=("connection", "identity", "indices", "data", "preview"))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    return asyncio.run(_run(args))


if __name__ == "__main__":
    raise SystemExit(main())
