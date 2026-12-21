#!/usr/bin/env python3
"""Check how the Logs explorer's queries run on your Elasticsearch data (read-only).

Round 19 (EVT SPEC 7.1). The explorer compiles the filter grammar into Query DSL typed by
your mapping. CI has no Elasticsearch, so run this once against your own data view to see
that each kind of request the explorer sends is accepted and answers in time:

    ES_URL=https://elasticsearch:9200 ES_API_KEY=<read-only key> \\
        python3 scripts/probe_log_explore.py --index 'all-logs-*'

It reads ``_field_caps`` once, then sends eight searches (``size: 5``, sorted, and one
next page the way the explorer pages: time below the boundary millisecond plus one, the
shown keys left out), the three histogram splits (level, role, source) and one field
statistics read (with ``random_sampler`` when the total is over 1,000,000). For each
request it prints the HTTP status, ``took``, the total and its relation, and the error
type of a refused request (``allow_expensive_queries`` shows here). It never prints a
document value, and it writes nothing: only ``_field_caps`` and ``_search``, which the
documented read-only key allows.

Options: ``--ca <pem path>`` for a private CA, ``--insecure`` to skip certificate checks
(a throwaway lab only), ``--time-field``, ``--severity-field``, ``--alerts-pattern`` (an
alerts feed pattern, so the role split sends one request per role), ``--json``.
Standard library only, plus the backend's own pure ``connectors/filter_grammar.py``.
"""

from __future__ import annotations

import argparse
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

#: The eight searches: the kinds of condition the explorer compiles.
QUERIES: tuple[tuple[str, str], ...] = (
    ("everything", ""),
    ("level", "@level>=high"),
    ("keyword value", "event.outcome:failure"),
    ("value list", "event.outcome:(failure OR unknown)"),
    ("pattern", "process.name:power*"),
    ("number range", "destination.port >= 1024"),
    ("entity in any role", "@ip:203.0.113.7"),
    ("free text", '"failed"'),
)
SAMPLE_OVER = 1_000_000


class Http:
    """A minimal read-only Elasticsearch client: ``GET _field_caps``, ``POST _search``."""

    def __init__(self, url: str, key: str, context: ssl.SSLContext | None,
                 opener: Callable[..., Any] | None = None) -> None:
        self.url = url.rstrip("/")
        self.key = key
        self.context = context
        self.opener = opener or urllib.request.urlopen

    def call(self, method: str, path: str, body: dict[str, Any] | None = None) -> tuple[int, dict[str, Any], float]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        request = urllib.request.Request(f"{self.url}{path}", data=data, method=method, headers={
            "Authorization": f"ApiKey {self.key}", "Accept": "application/json",
            **({"Content-Type": "application/json"} if data is not None else {})})
        started = time.monotonic()
        try:
            with self.opener(request, context=self.context, timeout=60) as response:
                return response.status, json.loads(response.read().decode("utf-8")), time.monotonic() - started
        except urllib.error.HTTPError as exc:
            try:
                payload = json.loads(exc.read().decode("utf-8"))
            except Exception:  # noqa: BLE001
                payload = {}
            return exc.code, payload, time.monotonic() - started


def _error_type(payload: dict[str, Any]) -> str | None:
    """The error type and its root-cause types (never the reason text, which can quote
    a value), and a plain note when the cluster refuses patterns."""
    error = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(error, dict):
        return None
    causes = [str(c.get("type")) for c in error.get("root_cause") or [] if isinstance(c, dict) and c.get("type")]
    text = str(error.get("type") or "error") + (f" ({', '.join(causes)})" if causes else "")
    if "allow_expensive_queries" in json.dumps(error):
        text += ": the cluster does not allow patterns"
    return text


def _total(payload: dict[str, Any]) -> tuple[int | None, str | None]:
    total = (payload.get("hits") or {}).get("total") if isinstance(payload, dict) else None
    if isinstance(total, dict):
        return int(total.get("value") or 0), str(total.get("relation") or "eq")
    if isinstance(total, int):
        return total, "eq"
    return None, None


def _line(name: str, status: int, payload: dict[str, Any], seconds: float) -> dict[str, Any]:
    count, relation = _total(payload)
    return {"request": name, "status": status, "took_ms": payload.get("took") if isinstance(payload, dict) else None,
            "seconds": round(seconds, 3), "total": count, "relation": relation, "error": _error_type(payload),
            "timed_out": bool(payload.get("timed_out")) if isinstance(payload, dict) else False}


def run_probe(http: Http, *, index: str, time_field: str, severity_field: str, alerts_pattern: str | None,
              now_ms: int | None = None) -> list[dict[str, Any]]:
    from app.connectors import filter_grammar as fg
    from app.connectors.entity_fields import (
        entity_clause,
        entity_fields_for,
        parse_field_caps,
    )

    now = int(now_ms if now_ms is not None else time.time() * 1000)
    window = [now - 24 * 3_600_000, now]
    quoted = urllib.parse.quote(index, safe="*,-_.")
    status, caps_payload, seconds = http.call("GET", f"/{quoted}/_field_caps?fields=*&ignore_unavailable=true"
                                                     "&allow_no_indices=true")
    lines = [{"request": "_field_caps", "status": status, "seconds": round(seconds, 3),
              "fields": len((caps_payload or {}).get("fields") or {}),
              "indices": len((caps_payload or {}).get("indices") or []), "error": _error_type(caps_payload)}]
    caps = parse_field_caps(caps_payload) if status == 200 else None
    indices = [str(i) for i in (caps_payload or {}).get("indices") or [] if isinstance(i, str)]
    prefs = SimpleNamespace(
        time_field=time_field, severity_field=severity_field, rule_field="rule.name", rule_name_field="rule.name",
        source_ip_field="source.ip", user_field="user.name", host_field="host.name", rule_catalog=[],
    )
    time_clause = {"range": {time_field: {"gte": window[0], "lte": window[1], "format": "epoch_millis"}}}

    def compiled(q: str) -> tuple[dict[str, Any] | None, str | None]:
        parsed = fg.parse(q)
        issues = fg.check_query(parsed, [fg.SourceInfo("probe", "probe", caps)], now_ms=now)
        errors = [i for i in issues if i.severity == "error"]
        if errors:
            return None, f"not sent: {errors[0].code}"
        entities = {}
        for match in fg.entity_matches(parsed.ast):
            entities[match] = entity_clause(entity_fields_for(match.kind, prefs=prefs, role=match.role), match, caps)
        ctx = fg.CompileContext(source_id="probe", source_name="probe", caps=caps, prefs=prefs, scale_max=100.0,
                                entities=entities, free_text_fields=["message", "event.original", "event.action"],
                                now_ms=now)
        result = fg.compile_dsl(parsed.ast, ctx)
        if result.matches_nothing:
            return None, f"not sent: {result.skipped_reason}"
        return result.clause, None

    def search(name: str, body: dict[str, Any]) -> dict[str, Any]:
        status, payload, seconds = http.call("POST", f"/{quoted}/_search", body)
        line = _line(name, status, payload, seconds)
        lines.append(line)
        return payload if status == 200 else {}

    for name, q in QUERIES:
        clause, skipped = compiled(q)
        if skipped:
            lines.append({"request": f"search: {name}", "status": None, "error": skipped})
            continue
        filters = [time_clause, *([clause] if clause else [])]
        body = {"size": 5, "sort": [{time_field: {"order": "desc"}}], "query": {"bool": {"filter": filters}},
                "track_total_hits": 10_000, "timeout": "7500ms", "_source": {"includes": [time_field]}}
        payload = search(f"search: {name}", body)
        hits = (payload.get("hits") or {}).get("hits") or []
        if name == "everything" and hits:
            last = hits[-1]
            boundary = (last.get("sort") or [None])[0]
            if isinstance(boundary, (int, float)):
                keys = {}
                for hit in hits:
                    if (hit.get("sort") or [None])[0] == boundary:
                        keys.setdefault(str(hit.get("_index")), []).append(str(hit.get("_id")))
                page = {**body, "query": {"bool": {
                    "filter": [*filters, {"range": {time_field: {"lt": int(boundary) + 1, "format": "epoch_millis"}}}],
                    "must_not": [{"bool": {"filter": [{"term": {"_index": i}}, {"ids": {"values": ids}}]}}
                                 for i, ids in keys.items()]}}}
                search("search: next page", page)
    histogram = {"date_histogram": {"field": time_field, "fixed_interval": "15m"}}
    levels = {"info": {"bool": {"should": [{"range": {severity_field: {"lt": 8}}},
                                           {"bool": {"must_not": [{"exists": {"field": severity_field}}]}}],
                                "minimum_should_match": 1}},
              "high": {"range": {severity_field: {"gte": 48}}}}
    base = {"size": 0, "track_total_hits": True, "query": {"bool": {"filter": [time_clause]}}, "timeout": "9500ms"}
    search("histogram: level", {**base, "aggs": {"split": {"filters": {"filters": levels}, "aggs": {"t": histogram}}}})
    if alerts_pattern:
        import fnmatch

        alert_indices = [i for i in indices if fnmatch.fnmatch(i, alerts_pattern)]
        other = [i for i in indices if i not in alert_indices]
        for role, names in (("alerts", alert_indices), ("events", other)):
            if names:
                search(f"histogram: role {role}", {**base, "query": {"bool": {"filter": [
                    time_clause, {"terms": {"_index": names}}]}}, "aggs": {"t": histogram}})
    else:
        search("histogram: role (no alerts feed)", {**base, "aggs": {"t": histogram}})
    search("histogram: source", {**base, "aggs": {"t": histogram, "first": {"min": {"field": time_field}},
                                                  "last": {"max": {"field": time_field}}}})
    presence_fields = [f for f in ("event.outcome", "user.name", "host.name", "source.ip") if caps is None or f in caps]
    payload = search("fields: presence", {**base, "aggs": {"present": {"filters": {"filters": {
        f: {"exists": {"field": f}} for f in presence_fields}}}}})
    total, _rel = _total(payload)
    if presence_fields:
        field = presence_fields[0]
        aggs = {"v0": {"terms": {"field": field, "size": 5}}, "d0": {"cardinality": {"field": field}}}
        if total and total > SAMPLE_OVER:
            probability = max(0.0001, min(0.49, 100_000 / total))
            aggs = {"sample": {"random_sampler": {"probability": probability, "seed": 1919}, "aggs": aggs}}
        search("fields: top values" + (" (sampled)" if "sample" in aggs else ""), {
            "size": 0, "query": {"bool": {"filter": [time_clause]}}, "aggs": aggs, "timeout": "9500ms"})
    return lines


def main(argv: list[str] | None = None, *, opener: Callable[..., Any] | None = None,
         out: Any = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--index", required=True, help="The source's data view, e.g. all-logs-*")
    parser.add_argument("--ca", help="PEM file of a private CA")
    parser.add_argument("--insecure", action="store_true", help="Skip certificate checks (a lab only)")
    parser.add_argument("--time-field", default="@timestamp")
    parser.add_argument("--severity-field", default="event.severity")
    parser.add_argument("--alerts-pattern", help="An alerts feed pattern, e.g. alerts-*")
    parser.add_argument("--json", action="store_true", help="Print JSON")
    args = parser.parse_args(argv)
    stream = out or sys.stdout
    url, key = os.environ.get("ES_URL", ""), os.environ.get("ES_API_KEY", "")
    if not url or not key:
        print("Set ES_URL and ES_API_KEY (a read-only key) first.", file=sys.stderr)
        return 2
    context: ssl.SSLContext | None = None
    if url.startswith("https"):
        context = ssl.create_default_context(cafile=args.ca) if args.ca else ssl.create_default_context()
        if args.insecure:
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
    lines = run_probe(Http(url, key, context, opener), index=args.index, time_field=args.time_field,
                      severity_field=args.severity_field, alerts_pattern=args.alerts_pattern)
    if args.json:
        print(json.dumps(lines, indent=2), file=stream)
        return 0
    for line in lines:
        parts = [f"{line['request']}:", f"status {line.get('status')}"]
        if line.get("took_ms") is not None:
            parts.append(f"took {line['took_ms']} ms")
        if line.get("total") is not None:
            parts.append(f"total {line['total']} ({'at least' if line.get('relation') == 'gte' else 'exact'})")
        if line.get("timed_out"):
            parts.append("timed out (partial)")
        if line.get("fields") is not None:
            parts.append(f"{line['fields']} fields in {line['indices']} indices")
        if line.get("error"):
            parts.append(f"error: {line['error']}")
        print("  ".join(parts), file=stream)
    return 0 if all((line.get("status") in (200, None)) for line in lines) else 1


if __name__ == "__main__":
    sys.exit(main())
