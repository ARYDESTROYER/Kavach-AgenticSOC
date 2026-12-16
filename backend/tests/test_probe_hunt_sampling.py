"""Round 20 HUNT (HUNT SPEC 4.12.7, 9.4): ``scripts/probe_hunt_sampling.py`` offline.

The probe is for a real Elasticsearch cluster, which CI does not have. Here its HTTP opener is
backed by the STRICT in-memory fake loaded with the hunt evaluation corpus, so every body the
probe sends (the feature checks and the primitives' own requests) must be one the strict fake
implements (``client.refusals == []``), and every check must read "matches the fake". A second
opener answers as a cluster that differs (``_id`` refused, ``multiply`` scoring above 0, a sampler
that scales its own count), and the report says what differs, with exit status 1. Argument
handling: no ``ES_URL`` or key is status 2; ``--hours`` out of range is a usage error. The report
never prints a document value.
"""

from __future__ import annotations

import asyncio
import importlib.util
import io
import json
import urllib.error
import urllib.parse
from pathlib import Path
from typing import Any

import pytest

from app.engine.hunt_eval.corpus import SOURCE_SIEM, build_corpus, load_corpus
from app.es.fake import UnsupportedFakeQuery

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "probe_hunt_sampling.py"
NOW = 1_797_333_600_000


def _load():
    spec = importlib.util.spec_from_file_location("probe_hunt_sampling", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


probe = _load()


class _Response:
    def __init__(self, status: int, payload: dict[str, Any]) -> None:
        self.status = status
        self._data = json.dumps(payload).encode()

    def read(self) -> bytes:
        return self._data

    def __enter__(self) -> "_Response":
        return self

    def __exit__(self, *_exc: Any) -> None:
        return None


class FakeCluster:
    """An opener answering ``_field_caps`` and ``_search`` from the strict fake."""

    def __init__(self, client: Any) -> None:
        self.client = client
        self.sent: list[tuple[str, str, dict[str, Any] | None]] = []

    def answer(self, method: str, path: str, body: dict[str, Any] | None) -> tuple[int, dict[str, Any]]:
        index = urllib.parse.unquote(path.split("?", 1)[0].strip("/").split("/", 1)[0])
        if path.split("?", 1)[0].endswith("/_field_caps"):
            caps = asyncio.run(self.client.field_caps_logs(index)) or {}
            return 200, caps
        assert method == "POST" and path.endswith("/_search"), path
        try:
            return 200, asyncio.run(self.client.search_logs(index, dict(body or {})))
        except UnsupportedFakeQuery as exc:
            return 400, {"error": {"type": "unsupported_fake_query", "root_cause": [{"type": exc.path}]}}

    def __call__(self, request: Any, context: Any = None, timeout: float = 0) -> _Response:
        assert request.headers.get("Authorization") == "ApiKey read-only"
        url = urllib.parse.urlsplit(request.full_url)
        path = url.path + (f"?{url.query}" if url.query else "")
        body = json.loads(request.data.decode()) if request.data else None
        self.sent.append((request.get_method(), path, body))
        status, payload = self.answer(request.get_method(), path, body)
        if status != 200:
            data = io.BytesIO(json.dumps(payload).encode())
            raise urllib.error.HTTPError(request.full_url, status, "error", {}, data)
        return _Response(status, payload)


@pytest.fixture(scope="module")
def corpus_stack():
    return load_corpus(build_corpus(0, NOW, profile="review"))


def _run(monkeypatch: pytest.MonkeyPatch, opener: Any, *args: str) -> tuple[int, str]:
    monkeypatch.setenv("ES_URL", "http://cluster.invalid:9200")
    monkeypatch.setenv("ES_API_KEY", "read-only")
    out = io.StringIO()
    code = probe.main(["--index", "*", *args], opener=opener, out=out, now_ms=NOW)
    return code, out.getvalue()


def test_every_body_is_one_the_strict_fake_implements_and_every_check_matches(monkeypatch, corpus_stack) -> None:
    client = corpus_stack.clients[SOURCE_SIEM]
    client.refusals.clear()
    cluster = FakeCluster(client)
    code, text = _run(monkeypatch, cluster, "--hours", "168", "--zone", "+05:30")
    assert client.refusals == [], client.refusals
    lines = text.splitlines()
    checks = [line for line in lines if line.startswith("check ")]
    assert checks and not [c for c in checks if "differs" in c], "\n".join(checks)
    assert code == 0, text
    for name in ("random_score with boost_mode replace", "random_score with boost_mode multiply",
                 "top_hits under a composite sorted by _score", "_index as a composite source",
                 "_id as a composite source", "the filter aggregation", "filters with cardinality",
                 "terms with include, ordered by cardinality", "calendar_interval 1h in +05:30",
                 "random_sampler counts", "primitive distinct", "primitive sequence", "primitive first_seen",
                 "primitive rare", "primitive sample", "primitive hour_of_week"):
        assert any(c.startswith(f"check {name}:") for c in checks), (name, checks)
    multiply = next(c for c in checks if c.startswith("check random_score with boost_mode multiply"))
    assert "every score 0 over a filter window" in multiply
    # The primitives' own bodies went out: function_score with boost_mode replace in the draw,
    # the first_seen history filters, the hourly histogram in the zone.
    bodies = [b for _m, _p, b in cluster.sent if b]
    draw = next(b for b in bodies if "function_score" in json.dumps(b) and "strata" in json.dumps(b))
    assert draw["query"]["function_score"]["boost_mode"] == "replace"
    assert draw["query"]["function_score"]["functions"][0]["random_score"]["field"] == "_seq_no"
    assert any('"calendar_interval": "1h"' in json.dumps(b) and '"+05:30"' in json.dumps(b) for b in bodies)
    assert all(b.get("timeout") == probe.REQUEST_TIMEOUT for b in bodies)
    # Read only: _field_caps once, then _search only.
    assert [(m, p.split("?")[0].rsplit("/", 1)[-1]) for m, p, _b in cluster.sent][0] == ("GET", "_field_caps")
    assert {p.rsplit("/", 1)[-1] for m, p, _b in cluster.sent[1:]} == {"_search"}


class DifferentCluster(FakeCluster):
    """A cluster that answers three features differently from the fake."""

    def answer(self, method: str, path: str, body: dict[str, Any] | None) -> tuple[int, dict[str, Any]]:
        text = json.dumps(body or {})
        if '"field": "_id"' in text and "composite" in text:
            return 400, {"error": {"type": "search_phase_execution_exception", "root_cause": [
                {"type": "illegal_argument_exception",
                 "reason": "Fielddata access on the _id field is disallowed, see indices.id_field_data.enabled"}]}}
        status, payload = super().answer(method, path, body)
        if '"boost_mode": "multiply"' in text:
            for hit in (payload.get("hits") or {}).get("hits") or []:
                hit["_score"] = 1.0
        sampler = (payload.get("aggregations") or {}).get("s") if isinstance(payload, dict) else None
        if isinstance(sampler, dict) and "random_sampler" in text:
            sampler["doc_count"] = int((sampler.get("n") or {}).get("value") or 0)
        return status, payload


def test_a_cluster_that_answers_differently_is_reported(monkeypatch, corpus_stack) -> None:
    client = corpus_stack.clients[SOURCE_SIEM]
    code, text = _run(monkeypatch, DifferentCluster(client), "--hours", "168")
    assert code == 1
    assert ("check _id as a composite source: differs from the fake: the fake accepts it, this cluster refused it "
            "(the hunt primitives never group by _id)") in text
    assert "error: search_phase_execution_exception (illegal_argument_exception): the cluster does not aggregate " \
           "on _id" in text
    assert "check random_score with boost_mode multiply: differs from the fake: a score above 0" in text
    assert "check random_sampler counts: differs from the fake: its own doc_count" in text
    # The reason text of an error (which can quote a value) is never printed.
    assert "Fielddata access" not in text


def test_the_report_never_prints_a_document_value(monkeypatch, corpus_stack) -> None:
    client = corpus_stack.clients[SOURCE_SIEM]
    _code, text = _run(monkeypatch, FakeCluster(client), "--hours", "168")
    corpus = build_corpus(0, NOW, profile="review")
    values = {str(v) for d in corpus.docs if d.source_id == SOURCE_SIEM
              for k, v in _flat(d.doc) if k in ("source.ip", "user.name", "host.name", "process.name") and v}
    assert values and not [v for v in values if v in text]


def test_json_output_lists_requests_and_checks(monkeypatch, corpus_stack) -> None:
    code, text = _run(monkeypatch, FakeCluster(corpus_stack.clients[SOURCE_SIEM]), "--json", "--hours", "168")
    lines = json.loads(text)
    assert code == 0
    assert lines[0]["request"] == "_field_caps" and lines[0]["status"] == 200 and lines[0]["fields"] > 0
    assert {line["kind"] for line in lines} == {"request", "check"}


def test_an_empty_window_skips_the_checks_instead_of_guessing(monkeypatch, corpus_stack) -> None:
    monkeypatch.setenv("ES_URL", "http://cluster.invalid:9200")
    monkeypatch.setenv("ES_API_KEY", "read-only")
    out = io.StringIO()
    code = probe.main(["--index", "*", "--hours", "1"], opener=FakeCluster(corpus_stack.clients[SOURCE_SIEM]),
                      out=out, now_ms=NOW + 400 * 86_400_000)
    text = out.getvalue()
    assert code == 0, text
    assert "check random_score with boost_mode replace: not checked: fewer than 2 events in the window" in text
    assert "check random_sampler counts: not checked:" in text


def test_without_the_url_or_key_it_stops_with_status_2(monkeypatch, capsys) -> None:
    monkeypatch.delenv("ES_URL", raising=False)
    monkeypatch.delenv("ES_API_KEY", raising=False)
    assert probe.main(["--index", "logs-*"]) == 2
    assert "Set ES_URL and ES_API_KEY" in capsys.readouterr().err


def test_arguments_are_checked(monkeypatch) -> None:
    monkeypatch.setenv("ES_URL", "http://cluster.invalid:9200")
    monkeypatch.setenv("ES_API_KEY", "read-only")
    with pytest.raises(SystemExit) as exc:
        probe.main([])  # --index is required
    assert exc.value.code == 2
    with pytest.raises(SystemExit) as exc:
        probe.main(["--index", "logs-*", "--hours", "0"])
    assert exc.value.code == 2


def _flat(doc: Any, prefix: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    if isinstance(doc, dict):
        for k, v in doc.items():
            out += _flat(v, f"{prefix}{k}.")
    else:
        out.append((prefix[:-1], doc))
    return out
