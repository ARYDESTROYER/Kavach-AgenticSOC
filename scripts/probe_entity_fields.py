#!/usr/bin/env python3
"""Show how chat entity queries will search your Elasticsearch data (read-only).

Round 18 (LOGQ SPEC §11). The chat's "investigate all logs from <value>" matches a
value on every role field of its kind (``source.ip``, ``destination.ip``, ``related.ip``
and the rest) and types each clause by the field's mapping. CI has no Elasticsearch, so
run this once against your own data view to see, per kind, which fields exist, their
mapping type, and the exact clause the connector will send:

    ES_URL=https://elasticsearch:9200 ES_API_KEY=<read-only key> \\
        python3 scripts/probe_entity_fields.py --index 'all-logs-*'

Options: ``--ca <pem path>`` for a private CA, ``--insecure`` to skip certificate checks
(a throwaway lab only), ``--source-ip-field``/``--user-field``/``--host-field`` for a
source whose mapping is not ECS (a Wazuh source: ``data.srcip``, ``data.srcuser``,
``agent.name``), ``--json`` for machine-readable output.

It makes ONE request, ``GET <index>/_field_caps``, which needs only the ``read`` or
``view_index_metadata`` privilege the documented read-only key already holds. It reads no
document and writes nothing. Standard library only, plus the backend's own pure
``connectors/entity_fields.py`` (imported from ``backend/`` next to this script).
"""

from __future__ import annotations

import argparse
import json
import os
import ssl
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

SAMPLES = {
    "ip": "203.0.113.7", "user": "alice", "host": "web-01", "domain": "evil.example",
    "hash": "d41d8cd98f00b204e9800998ecf8427e", "url": "https://evil.example/a",
}
#: A network (CIDR) as a separate sample: it matches ``ip``-typed fields only, so a source
#: whose address fields are ``keyword`` or ``text`` searches nothing for it (chat then
#: answers "Not searched" for that source instead of reporting zero events).
NETWORK_SAMPLE = ("ip network", "ip", "203.0.113.0/24")


def _field_caps(url: str, key: str, index: str, fields: list[str], context: ssl.SSLContext | None) -> dict:
    query = urllib.parse.urlencode({"fields": ",".join(fields), "ignore_unavailable": "true",
                                    "allow_no_indices": "true"})
    request = urllib.request.Request(
        f"{url.rstrip('/')}/{urllib.parse.quote(index, safe='*,-_.')}/_field_caps?{query}",
        method="GET", headers={"Authorization": f"ApiKey {key}", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, context=context, timeout=30) as response:  # noqa: S310 (operator URL)
        return json.loads(response.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    from app.connectors.entity_fields import (
        ENTITY_KINDS,
        candidate_paths,
        entity_clause,
        entity_fields_for,
        parse_field_caps,
        validate_entity,
    )

    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--index", required=True, help="The source's data view, e.g. all-logs-*")
    parser.add_argument("--ca", help="PEM file of a private CA")
    parser.add_argument("--insecure", action="store_true", help="Skip certificate checks (a lab only)")
    parser.add_argument("--source-ip-field", default="source.ip")
    parser.add_argument("--user-field", default="user.name")
    parser.add_argument("--host-field", default="host.name")
    parser.add_argument("--json", action="store_true", help="Print JSON")
    args = parser.parse_args(argv)
    url, key = os.environ.get("ES_URL", ""), os.environ.get("ES_API_KEY", "")
    if not url or not key:
        print("Set ES_URL and ES_API_KEY (a read-only key).", file=sys.stderr)
        return 2
    context = None
    if args.insecure:
        context = ssl._create_unverified_context()  # noqa: S323 (explicit lab opt-in)
    elif args.ca:
        context = ssl.create_default_context(cafile=args.ca)
    prefs = SimpleNamespace(source_ip_field=args.source_ip_field, user_field=args.user_field,
                            host_field=args.host_field)
    fields_by_kind = {kind: entity_fields_for(kind, prefs=prefs) for kind in ENTITY_KINDS}
    wanted = candidate_paths([f for fields in fields_by_kind.values() for f in fields])
    try:
        caps = parse_field_caps(_field_caps(url, key, args.index, wanted, context))
    except Exception as exc:  # noqa: BLE001 (report and stop)
        print(f"The _field_caps read failed: {exc}", file=sys.stderr)
        return 1
    report = {}
    samples = [(kind, kind, SAMPLES[kind]) for kind in fields_by_kind] + [NETWORK_SAMPLE]
    for label, kind, sample in samples:
        fields = fields_by_kind[kind]
        match = validate_entity(kind, sample)
        built = entity_clause(fields, match, caps)
        report[label] = {
            "fields": {f.path: sorted(caps[f.path].types) if f.path in caps else None for f in fields},
            "searched": built.fields_searched,
            "skipped": {path: reason for path, reason in built.skipped},
            "kql": built.kql,
            "clause": built.clause,
        }
    if args.json:
        print(json.dumps(report, indent=2))
        return 0
    for kind, row in report.items():
        print(f"\n{kind}: searched on {', '.join(row['searched']) or 'nothing (no such field here)'}")
        for path, types in row["fields"].items():
            mark = ", ".join(types) if types else "absent"
            reason = row["skipped"].get(path)
            print(f"  {path:<28} {mark:<20}{'  skipped: ' + reason if reason else ''}")
        print(f"  KQL: {row['kql']}")
    print("\nNo field searched for a kind means a chat entity query on it reads nothing here; "
          "map the field or add it under the source's entity_fields overlay.")
    if not report[NETWORK_SAMPLE[0]]["searched"]:
        print("No ip-typed address field: a network (CIDR) question is answered 'Not searched' for this "
              "source; ask about single addresses, or map the address fields as ip.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
