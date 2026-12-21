"""Round 19 EVT: ``scripts/probe_log_explore.py`` against a stub HTTP server (EVT SPEC 7.1).

The probe reads ``_field_caps`` once, sends the eight searches, the next page, the three
histogram splits and the field statistics, prints the status, total and relation of each,
and never prints a document value."""

from __future__ import annotations

import importlib.util
import io
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "probe_log_explore.py"
SECRET_VALUE = "do-not-print-this-value"


def _load():
    spec = importlib.util.spec_from_file_location("probe_log_explore", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class _Stub(BaseHTTPRequestHandler):
    seen: list[tuple[str, str, dict[str, Any] | None]] = []

    def log_message(self, *_args: Any) -> None:  # quiet
        return

    def _send(self, status: int, payload: dict[str, Any]) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        type(self).seen.append(("GET", self.path, None))
        assert self.headers["Authorization"] == "ApiKey read-only"
        self._send(200, {"indices": ["logs-a", "alerts-a"], "fields": {
            "@timestamp": {"date": {"type": "date", "searchable": True, "aggregatable": True}},
            "event.outcome": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
            "event.severity": {"long": {"type": "long", "searchable": True, "aggregatable": True}},
            "process.name": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
            "destination.port": {"long": {"type": "long", "searchable": True, "aggregatable": True}},
            "source.ip": {"ip": {"type": "ip", "searchable": True, "aggregatable": True}},
            "message": {"text": {"type": "text", "searchable": True, "aggregatable": False}},
            "user.name": {"keyword": {"type": "keyword", "searchable": True, "aggregatable": True}},
        }})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        type(self).seen.append(("POST", self.path, body))
        if "wildcard" in json.dumps(body):
            self._send(400, {"error": {"type": "search_phase_execution_exception", "root_cause": [
                {"type": "query_shard_exception"}], "reason": f"[wildcard] {SECRET_VALUE} "
                "'search.allow_expensive_queries' is set to false"}})
            return
        hits = [{"_index": "logs-a", "_id": f"d{i}", "_source": {"@timestamp": 1_000 - i, "user": SECRET_VALUE},
                 "sort": [1_000 - (i // 2)]} for i in range(5)]
        self._send(200, {"took": 3, "timed_out": False,
                         "hits": {"total": {"value": 2_000_000, "relation": "gte"}, "hits": hits},
                         "aggregations": {}})


def test_the_probe_against_a_stub_server(monkeypatch) -> None:
    probe = _load()
    server = HTTPServer(("127.0.0.1", 0), _Stub)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    _Stub.seen = []
    try:
        monkeypatch.setenv("ES_URL", f"http://127.0.0.1:{server.server_port}")
        monkeypatch.setenv("ES_API_KEY", "read-only")
        out = io.StringIO()
        code = probe.main(["--index", "logs-*", "--alerts-pattern", "alerts-*"], out=out)
    finally:
        server.shutdown()
    text = out.getvalue()
    assert SECRET_VALUE not in text
    assert code == 1  # the pattern search was refused
    assert "search: pattern:  status 400  error: search_phase_execution_exception (query_shard_exception): the " \
           "cluster does not allow patterns" in text
    assert "search: everything:  status 200  took 3 ms  total 2000000 (at least)" in text
    assert "search: next page:" in text and "histogram: role alerts" in text and "histogram: role events" in text
    assert "fields: top values (sampled)" in text
    posts = [body for method, _path, body in _Stub.seen if method == "POST"]
    assert len(posts) == 15
    assert not any(key in json.dumps(body) for body in posts for key in ("query_string", "regexp", "script"))
    page = next(body for body in posts if "must_not" in json.dumps(body))
    assert {"range": {"@timestamp": {"lt": 999, "format": "epoch_millis"}}} in page["query"]["bool"]["filter"]
    methods = {method for method, _p, _b in _Stub.seen}
    assert methods == {"GET", "POST"} and all(p.split("?")[0].endswith(("_search", "_field_caps"))
                                              for _m, p, _b in _Stub.seen)
