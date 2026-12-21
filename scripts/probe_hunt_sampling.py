#!/usr/bin/env python3
"""Check that the hunt reads answer on your Elasticsearch cluster as the test fake does (read-only).

Round 20 (HUNT SPEC 4.12.7, 7.1, 9.4). The hunt primitives send composite pages, ``filter`` and
``filters`` aggregations, ``terms`` ordered by ``cardinality``, ``top_hits`` under a composite,
``function_score`` with ``random_score`` on ``_seq_no``, an hourly ``calendar_interval`` histogram in
a zone and ``random_sampler``. The offline tests run them on a strict in-memory fake whose
semantics are documented in ``docs/research/2026-12-round20/hunt/STEP-1A.md``. CI has no
Elasticsearch, so run this once against your own data view to find a place where your cluster
answers differently:

    ES_URL=https://elasticsearch:9200 ES_API_KEY=<read-only key> \\
        python3 scripts/probe_hunt_sampling.py --index 'all-logs-*'

It reads ``_field_caps`` once, then sends two kinds of request, all with ``_search`` only:

* the feature checks, one body per feature, each compared with the fake's documented answer:
  ``random_score`` on ``_seq_no`` under ``boost_mode`` ``replace`` (scores above 0 and a different
  order for two seeds) and ``multiply`` (every score 0 over a filter window), ``top_hits`` under a
  composite sorted by ``_score``, ``_index`` and ``_id`` composite sources, the ``filter``
  aggregation, ``filters`` with ``cardinality``, ``terms`` with ``include`` ordered by a
  ``cardinality`` sub-aggregation, the hourly histogram in ``--zone`` and ``random_sampler`` (its
  own count unscaled, a sub-aggregation's count scaled by 1/probability);
* the primitives' own request bodies (``distinct``, ``sequence``, ``first_seen`` with its history
  ``filters`` read, ``rare``, ``sample`` and ``hour_of_week``), driven by the backend's
  ``engine/hunt_primitives.py`` exactly as a hunt sends them.

For each request it prints the HTTP status, ``took``, whether the answer was complete and the
error type of a refused request; for each check, "matches the fake" or what differs. It never
prints a document value (only counts, whether scores are above 0, and orders compared), and it
writes nothing: ``_field_caps`` and ``_search`` are all the documented read-only key allows.

Options: ``--time-field``, ``--key-field`` (a keyword field the composite and terms checks group
by, default ``source.ip``), ``--user-field``, ``--host-field``, ``--process-field``, ``--zone``
(default ``+05:30``), ``--hours`` (the window, default 24), ``--ca <pem path>``, ``--insecure``
(a throwaway lab only), ``--json``. Exit status 0 when every request answered and every check
matched, 1 when a request was refused or a check differed, 2 without ``ES_URL`` and ``ES_API_KEY``.
Standard library only, plus the backend's own pure ``engine/hunt_primitives.py``.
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
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

HOUR_MS = 3_600_000
#: A request's own server-side bound, as the hunt reader sends one.
REQUEST_TIMEOUT = "20s"
#: ``random_sampler`` accepts a probability up to 0.5 (or exactly 1).
SAMPLER_PROBABILITY = 0.1
#: Below this many sampled events a sampler's counts are too noisy to compare.
SAMPLER_MIN_SAMPLED = 100
MATCHES = "matches the fake"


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


def _error_type(payload: Any) -> str | None:
    """The error type and its root-cause types, never the reason text (which can quote a value)."""
    error = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(error, dict):
        return None
    causes = [str(c.get("type")) for c in error.get("root_cause") or [] if isinstance(c, dict) and c.get("type")]
    text = str(error.get("type") or "error") + (f" ({', '.join(causes)})" if causes else "")
    dumped = json.dumps(error)
    if "id_field_data" in dumped or "Fielddata access on the _id field" in dumped:
        text += ": the cluster does not aggregate on _id"
    return text


def _complete(payload: Any) -> bool:
    if not isinstance(payload, dict):
        return False
    shards = payload.get("_shards") if isinstance(payload.get("_shards"), dict) else {}
    return not payload.get("timed_out") and not int(shards.get("failed") or 0)


def _total(payload: Any) -> int | None:
    total = (payload.get("hits") or {}).get("total") if isinstance(payload, dict) else None
    if isinstance(total, dict):
        return int(total.get("value") or 0)
    return int(total) if isinstance(total, int) else None


def _aggs(payload: Any) -> dict[str, Any]:
    out = payload.get("aggregations") if isinstance(payload, dict) else None
    return out if isinstance(out, dict) else {}


def _buckets(agg: Any) -> list[dict[str, Any]]:
    raw = agg.get("buckets") if isinstance(agg, dict) else None
    if isinstance(raw, dict):
        return [{"key": k, **v} for k, v in raw.items() if isinstance(v, dict)]
    return [b for b in raw or [] if isinstance(b, dict)]


def _noun(n: int, one: str) -> str:
    return f"{n:,} {one if n == 1 else one + 's'}"


def _zone_offset_ms(zone: str, at_ms: int) -> int:
    from datetime import datetime, timezone

    from app.engine.time_windows import zone_for

    tz, _name = zone_for(zone)
    offset = datetime.fromtimestamp(at_ms / 1000, tz=timezone.utc).astimezone(tz).utcoffset()
    return int(offset.total_seconds() * 1000) if offset is not None else 0


class Probe:
    """The run: every request line and every check line, in order."""

    def __init__(self, http: Http, index: str) -> None:
        self.http = http
        self.path = f"/{urllib.parse.quote(index, safe='*,-_.')}"
        self.lines: list[dict[str, Any]] = []

    def search(self, name: str, body: dict[str, Any]) -> dict[str, Any] | None:
        status, payload, seconds = self.http.call("POST", f"{self.path}/_search",
                                                  {**body, "timeout": REQUEST_TIMEOUT})
        self.lines.append({"kind": "request", "request": name, "status": status,
                           "took_ms": payload.get("took") if isinstance(payload, dict) else None,
                           "seconds": round(seconds, 3), "complete": _complete(payload) if status == 200 else None,
                           "total": _total(payload), "error": _error_type(payload)})
        return payload if status == 200 else None

    def check(self, name: str, result: str) -> None:
        self.lines.append({"kind": "check", "check": name, "result": result})

    def skip(self, name: str, reason: str) -> None:
        self.lines.append({"kind": "check", "check": name, "result": f"not checked: {reason}"})


def _scores(payload: dict[str, Any]) -> list[tuple[str, str, float | None]]:
    hits = (payload.get("hits") or {}).get("hits") or []
    return [(str(h.get("_index")), str(h.get("_id")), h.get("_score")) for h in hits if isinstance(h, dict)]


def check_random_score(probe: Probe, scope: Any) -> None:
    def body(seed: int, mode: str) -> dict[str, Any]:
        return {"size": 20, "_source": False, "query": {"function_score": {
            "query": scope.query(), "functions": [{"random_score": {"seed": seed, "field": "_seq_no"}}],
            "boost_mode": mode}}}

    first = probe.search("random_score replace, seed 11", body(11, "replace"))
    second = probe.search("random_score replace, seed 12", body(12, "replace"))
    if first is None or second is None:
        probe.check("random_score with boost_mode replace", "differs from the fake: the request was refused")
    else:
        a, b = _scores(first), _scores(second)
        if len(a) < 2:
            probe.skip("random_score with boost_mode replace", "fewer than 2 events in the window")
        elif any(not isinstance(s, (int, float)) or s <= 0 for _i, _d, s in a + b):
            probe.check("random_score with boost_mode replace", "differs from the fake: a score was 0 or missing")
        elif [(i, d) for i, d, _s in a] == [(i, d) for i, d, _s in b]:
            probe.check("random_score with boost_mode replace", "differs from the fake: two seeds gave one order")
        else:
            probe.check("random_score with boost_mode replace", MATCHES)
    multiply = probe.search("random_score multiply, seed 11", body(11, "multiply"))
    if multiply is None:
        probe.check("random_score with boost_mode multiply", "differs from the fake: the request was refused")
    elif not _scores(multiply):
        probe.skip("random_score with boost_mode multiply", "no events in the window")
    elif all(s == 0 for _i, _d, s in _scores(multiply)):
        probe.check("random_score with boost_mode multiply", MATCHES + " (every score 0 over a filter window)")
    else:
        probe.check("random_score with boost_mode multiply",
                    "differs from the fake: a score above 0 (the fake scores a filter window 0)")


def check_composite_top_hits(probe: Probe, scope: Any, key_field: str) -> None:
    body = {"size": 0, "query": {"function_score": {
        "query": scope.query(), "functions": [{"random_score": {"seed": 7, "field": "_seq_no"}}],
        "boost_mode": "replace"}}, "aggs": {"c": {"composite": {"size": 5, "sources": [
            {"k": {"terms": {"field": key_field}}}]}, "aggs": {"top": {"top_hits": {
                "size": 3, "sort": [{"_score": "desc"}], "_source": False}}}}}}
    payload = probe.search("top_hits under composite, by _score", body)
    name = "top_hits under a composite sorted by _score"
    if payload is None:
        probe.check(name, "differs from the fake: the request was refused")
        return
    buckets = _buckets(_aggs(payload).get("c"))
    if not buckets:
        probe.skip(name, f"no {key_field} values in the window")
        return
    for bucket in buckets:
        scores = [h.get("_score") for h in ((bucket.get("top") or {}).get("hits") or {}).get("hits") or []]
        if any(not isinstance(s, (int, float)) for s in scores):
            probe.check(name, "differs from the fake: top_hits returned no _score")
            return
        if scores != sorted(scores, reverse=True):
            probe.check(name, "differs from the fake: top_hits were not in _score order")
            return
    probe.check(name, MATCHES)


def check_meta_sources(probe: Probe, scope: Any) -> None:
    for field in ("_index", "_id"):
        payload = probe.search(f"composite source {field}", {"size": 0, "query": scope.query(), "aggs": {
            "c": {"composite": {"size": 10, "sources": [{"k": {"terms": {"field": field}}}]}}}})
        name = f"{field} as a composite source"
        if payload is None:
            probe.check(name, "differs from the fake: the fake accepts it, this cluster refused it"
                        + (" (the hunt primitives never group by _id)" if field == "_id" else ""))
        elif not _buckets(_aggs(payload).get("c")):
            probe.skip(name, "no events in the window")
        else:
            probe.check(name, MATCHES)


def check_filter_aggs(probe: Probe, scope: Any, key_field: str, time_field: str) -> None:
    payload = probe.search("filter aggregation", {"size": 0, "query": scope.query(), "aggs": {
        "f": {"filter": {"exists": {"field": key_field}}, "aggs": {"first": {"min": {"field": time_field}}}}}})
    if payload is None:
        probe.check("the filter aggregation", "differs from the fake: the request was refused")
    else:
        f = _aggs(payload).get("f") or {}
        ok = isinstance(f.get("doc_count"), int) and "first" in f
        probe.check("the filter aggregation", MATCHES if ok else "differs from the fake: no doc_count or sub-agg")
    payload = probe.search("filters with cardinality", {"size": 0, "query": scope.query(), "aggs": {
        "p": {"filters": {"filters": {"held": {"exists": {"field": key_field}}, "all": {"match_all": {}}}},
              "aggs": {"d": {"cardinality": {"field": key_field, "precision_threshold": 3000}}}}}})
    if payload is None:
        probe.check("filters with cardinality", "differs from the fake: the request was refused")
        return
    named = {b["key"]: b for b in _buckets(_aggs(payload).get("p"))}
    held, every = named.get("held") or {}, named.get("all") or {}
    ok = (isinstance(held.get("doc_count"), int) and isinstance(every.get("doc_count"), int)
          and held["doc_count"] <= every["doc_count"]
          and isinstance((held.get("d") or {}).get("value"), (int, float)))
    probe.check("filters with cardinality",
                MATCHES if ok else "differs from the fake: a bucket or its count is missing")


def check_terms_order(probe: Probe, scope: Any, key_field: str, second_field: str) -> None:
    top = probe.search("terms: top values", {"size": 0, "query": scope.query(), "aggs": {
        "t": {"terms": {"field": key_field, "size": 3}}}})
    name = "terms with include, ordered by cardinality"
    values = [b.get("key") for b in _buckets(_aggs(top).get("t"))] if top else []
    if not values:
        probe.skip(name, f"no {key_field} values in the window" if top is not None else "the top values were refused")
        return
    payload = probe.search("terms include, ordered by cardinality", {"size": 0, "query": scope.query(), "aggs": {
        "t": {"terms": {"field": key_field, "include": values, "size": len(values), "shard_size": 50,
                        "order": [{"d": "desc"}]},
              "aggs": {"d": {"cardinality": {"field": second_field, "precision_threshold": 3000}}}}}})
    if payload is None:
        probe.check(name, "differs from the fake: the request was refused")
        return
    got = _buckets(_aggs(payload).get("t"))
    keys = [b.get("key") for b in got]
    distinct = [(b.get("d") or {}).get("value") or 0 for b in got]
    if any(k not in values for k in keys):
        probe.check(name, "differs from the fake: a value outside include came back")
    elif distinct != sorted(distinct, reverse=True):
        probe.check(name, "differs from the fake: the buckets were not in cardinality order")
    else:
        probe.check(name, MATCHES)


def check_hour_histogram(probe: Probe, scope: Any, time_field: str, zone: str) -> None:
    payload = probe.search(f"hourly histogram in {zone}", {"size": 0, "query": scope.query(), "aggs": {
        "h": {"date_histogram": {"field": time_field, "calendar_interval": "1h", "time_zone": zone,
                                 "min_doc_count": 1}}}})
    name = f"calendar_interval 1h in {zone}"
    if payload is None:
        probe.check(name, "differs from the fake: the request was refused")
        return
    keys = [b.get("key") for b in _buckets(_aggs(payload).get("h")) if isinstance(b.get("key"), (int, float))]
    if not keys:
        probe.skip(name, "no events in the window")
        return
    off = [k for k in keys if (int(k) + _zone_offset_ms(zone, int(k))) % HOUR_MS]
    probe.check(name, MATCHES if not off else
                f"differs from the fake: {len(off)} of {len(keys)} buckets do not start on a local hour")


def check_random_sampler(probe: Probe, scope: Any, time_field: str) -> None:
    body = {"size": 0, "track_total_hits": True, "query": scope.query(), "aggs": {"s": {
        "random_sampler": {"probability": SAMPLER_PROBABILITY, "seed": 1919},
        "aggs": {"n": {"value_count": {"field": time_field}}}}}}
    payload = probe.search(f"random_sampler, probability {SAMPLER_PROBABILITY}", body)
    name = "random_sampler counts"
    if payload is None:
        probe.check(name, "differs from the fake: the request was refused")
        return
    total = _total(payload) or 0
    sampled = int((_aggs(payload).get("s") or {}).get("doc_count") or 0)
    scaled = ((_aggs(payload).get("s") or {}).get("n") or {}).get("value") or 0
    if total * SAMPLER_PROBABILITY < SAMPLER_MIN_SAMPLED:
        probe.skip(name, f"fewer than {SAMPLER_MIN_SAMPLED} sampled events expected (window total {total:,})")
        return
    expected = total * SAMPLER_PROBABILITY
    own_unscaled = 0.5 * expected <= sampled <= 1.5 * expected
    sub_scaled = 0.5 * total <= scaled <= 1.5 * total
    if own_unscaled and sub_scaled:
        probe.check(name, MATCHES + " (its own count unscaled, the sub-aggregation scaled)")
    else:
        parts = []
        if not own_unscaled:
            parts.append(f"its own doc_count {sampled:,} against about {round(expected):,} sampled")
        if not sub_scaled:
            parts.append(f"the sub-aggregation counted {round(scaled):,} against a total of {total:,}")
        probe.check(name, "differs from the fake: " + "; ".join(parts))


def run_primitives(probe: Probe, scope: Any, fields: dict[str, str], caps: set[str] | None, zone: str) -> None:
    from app.engine import hunt_primitives as hp

    def has(*names: str) -> bool:
        return caps is None or all(n in caps for n in names)

    def answer_for(name: str) -> Callable[[Any], Any]:
        def answer(request: Any) -> Any:
            payload = probe.search(f"{name}: {request.phase}", request.body)
            return hp.Reply.failure() if payload is None else hp.Reply.of(payload)
        return answer

    key, user, host, process = fields["key"], fields["user"], fields["host"], fields["process"]
    failure = {"term": {"event.outcome": "failure"}}
    plans: list[tuple[str, Any, tuple[str, ...]]] = [
        ("distinct", lambda: hp.Distinct([key], user, min_distinct=1), (key, user)),
        ("sequence", lambda: hp.SequencePrimitive([key], failure, {"term": {"event.outcome": "success"}},
                                                  within_ms=HOUR_MS), (key, "event.outcome")),
        ("first_seen", lambda: hp.FirstSeen([user, key], pair_range="network", history_days=14), (user, key)),
        ("rare", lambda: hp.Rare(process, max_hosts=2, history_days=14, host_field=host), (process, host)),
        ("sample", lambda: hp.Sample(30, 20201220), ()),
    ]
    first_key: Any = None
    for name, make, needed in plans:
        if not has(*needed):
            probe.skip(f"primitive {name}", f"the data view has no {', '.join(n for n in needed if not has(n))}")
            continue
        primitive = make()
        result = hp.run_plan(primitive, scope, answer_for(name))
        if name == "distinct" and result.candidates:
            first_key = next(iter(result.candidates[0].key.values()), None)
        refused = [line for line in probe.lines if line["kind"] == "request"
                   and str(line["request"]).startswith(f"{name}:") and line["status"] != 200]
        summary = (f"{_noun(result.requests, 'request')}, {_noun(len(result.candidates), 'candidate')}, "
                   f"{'at least' if result.basis != 'exact' else 'exact'}")
        if name == "sample":
            summary = f"{_noun(result.requests, 'request')}, {_noun(len(result.rows), 'event')} drawn"
        probe.check(f"primitive {name}", ("differs from the fake: a request was refused; " if refused else "")
                    + f"answered ({summary})")
    if first_key is not None:
        primitive = hp.HourOfWeek([(key, first_key)], zone=zone, days=hp.HOUR_DAYS)
        hp.run_plan(primitive, scope, answer_for("hour_of_week"))
        buckets = int(primitive.result.extra.get("buckets") or 0)
        bound = hp.HourOfWeek.bucket_bound(1)
        probe.check("primitive hour_of_week", MATCHES + f" ({buckets:,} hour buckets, at most {bound:,})"
                    if buckets <= bound else f"differs from the fake: {buckets:,} buckets over the bound {bound:,}")
    else:
        probe.skip("primitive hour_of_week", "distinct found no key to read the hours of")


def run_probe(http: Http, *, index: str, time_field: str = "@timestamp", key_field: str = "source.ip",
              user_field: str = "user.name", host_field: str = "host.name", process_field: str = "process.name",
              zone: str = "+05:30", hours: int = 24, now_ms: int | None = None) -> list[dict[str, Any]]:
    from app.engine import hunt_primitives as hp

    probe = Probe(http, index)
    status, caps_payload, seconds = http.call(
        "GET", f"{probe.path}/_field_caps?fields=*&ignore_unavailable=true&allow_no_indices=true")
    fields = (caps_payload or {}).get("fields") if isinstance(caps_payload, dict) else None
    caps = set(fields) if status == 200 and isinstance(fields, dict) else None
    probe.lines.append({"kind": "request", "request": "_field_caps", "status": status, "seconds": round(seconds, 3),
                        "fields": len(fields or {}), "error": _error_type(caps_payload)})
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    scope = hp.Scope(from_ms=now - max(1, int(hours)) * HOUR_MS, to_ms=now, time_field=time_field)
    second = user_field if caps is None or user_field in caps else host_field
    check_random_score(probe, scope)
    check_composite_top_hits(probe, scope, key_field)
    check_meta_sources(probe, scope)
    check_filter_aggs(probe, scope, key_field, time_field)
    check_terms_order(probe, scope, key_field, second)
    check_hour_histogram(probe, scope, time_field, zone)
    check_random_sampler(probe, scope, time_field)
    run_primitives(probe, scope, {"key": key_field, "user": user_field, "host": host_field,
                                  "process": process_field}, caps, zone)
    return probe.lines


def report(lines: list[dict[str, Any]]) -> list[str]:
    """The printed report: one line per request and per check, never a document value."""
    out: list[str] = []
    for line in lines:
        if line["kind"] == "check":
            out.append(f"check {line['check']}: {line['result']}")
            continue
        parts = [f"{line['request']}:", f"status {line.get('status')}"]
        if line.get("took_ms") is not None:
            parts.append(f"took {line['took_ms']} ms")
        if line.get("complete") is False:
            parts.append("partial (timed out or a shard failed)")
        if line.get("fields") is not None:
            parts.append(f"{line['fields']} fields")
        if line.get("error"):
            parts.append(f"error: {line['error']}")
        out.append("  ".join(parts))
    return out


def failed(lines: list[dict[str, Any]]) -> bool:
    return any((line["kind"] == "request" and line.get("status") != 200)
               or (line["kind"] == "check" and str(line.get("result", "")).startswith("differs"))
               for line in lines)


def main(argv: list[str] | None = None, *, opener: Callable[..., Any] | None = None, out: Any = None,
         now_ms: int | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--index", required=True, help="The source's data view, e.g. all-logs-*")
    parser.add_argument("--time-field", default="@timestamp")
    parser.add_argument("--key-field", default="source.ip", help="A keyword or ip field to group by")
    parser.add_argument("--user-field", default="user.name")
    parser.add_argument("--host-field", default="host.name")
    parser.add_argument("--process-field", default="process.name")
    parser.add_argument("--zone", default="+05:30", help="The hourly histogram's zone, e.g. +05:30 or Asia/Kolkata")
    parser.add_argument("--hours", type=int, default=24, help="The window in hours (1 to 720)")
    parser.add_argument("--ca", help="PEM file of a private CA")
    parser.add_argument("--insecure", action="store_true", help="Skip certificate checks (a lab only)")
    parser.add_argument("--json", action="store_true", help="Print JSON")
    args = parser.parse_args(argv)
    stream = out or sys.stdout
    if not 1 <= args.hours <= 720:
        parser.error("--hours must be between 1 and 720")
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
                      key_field=args.key_field, user_field=args.user_field, host_field=args.host_field,
                      process_field=args.process_field, zone=args.zone, hours=args.hours, now_ms=now_ms)
    if args.json:
        print(json.dumps(lines, indent=2), file=stream)
    else:
        for text in report(lines):
            print(text, file=stream)
    return 1 if failed(lines) else 0


if __name__ == "__main__":
    sys.exit(main())
