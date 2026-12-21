#!/usr/bin/env python3
"""Prototype (REL spec phase): a read-only Elasticsearch stand-in for documentation captures.

It serves the Demo's deterministic ECS corpus (``engine/demo_elastic``) from the backend's
own in-memory client (``app/es/fake.py``) over HTTP or HTTPS, so a fresh install can run
**Test connection** against something that answers like a cluster. It is a development
tool for screenshots only: never shipped, never imported by the application, never a test
oracle.

Run from the repository root with the backend's virtual environment:

    backend/.venv/bin/python docs/research/2026-12-round20/rel/prototype/es_stub.py \
        --port 2xxxx [--cert server.pem --key server.key]

Revision after the critique (SPEC REL-D4, section 3.5): HTTPS with a throwaway CA, a
threaded server whose requests all run on one event-loop thread
(``asyncio.run_coroutine_threadsafe``), the documented least-privilege key (index ``read``
and ``view_index_metadata``, no cluster privilege), and the pause control the
``install-07`` capture needs. REL part 1 moves the finished version to
``scripts/screenshots/es_stub.py``.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import ssl
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "backend"))

from app.engine.demo_elastic import DemoElasticSource  # noqa: E402

LOOP = asyncio.new_event_loop()
threading.Thread(target=LOOP.run_forever, name="stub-loop", daemon=True).start()
SOURCE = asyncio.run_coroutine_threadsafe(asyncio.sleep(0, DemoElasticSource(seed=1337)), LOOP).result()
CLIENT = SOURCE.client
# The documented read-only key (DEPLOY.md, agentic-soc-read): index read and
# view_index_metadata on the pattern, no cluster privilege, so C4 reads "Read only" and C5
# reads Not permitted, as it does for a real least-privilege key.
CLIENT.log_security_identity = {
    "username": "agentic-soc-read",
    "authentication_type": "api_key",
    "api_key": {"id": "docs-capture", "name": "agentic-soc-read"},
    "roles": [],
}
CLIENT.log_cluster_monitor = False
CLIENT.log_privileges = {"cluster": set(), "index": {"read", "view_index_metadata"}}

PAUSED = threading.Event()


def _run(coro, timeout: float = 60.0):
    return asyncio.run_coroutine_threadsafe(coro, LOOP).result(timeout)


class Handler(BaseHTTPRequestHandler):
    server_version = "es-stub/0"
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args) -> None:  # quiet
        pass

    def _send(self, status: int, body: object) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("x-elastic-product", "Elasticsearch")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> dict:
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length) if length else b""
        return json.loads(raw) if raw else {}

    def _dispatch(self, method: str) -> None:
        parts = urlsplit(self.path)
        path = unquote(parts.path)
        query = {k: v[-1] for k, v in parse_qs(parts.query).items()}
        try:
            body = self._body()
            if path == "/_stub/pause" and method == "POST":
                PAUSED.set()
                return self._send(200, {"paused": True})
            if path == "/_stub/resume" and method == "POST":
                PAUSED.clear()
                return self._send(200, {"paused": False})
            if path == "/" and method in ("GET", "HEAD"):
                return self._send(200, _run(CLIENT.info_logs()) | {"tagline": "You Know, for Search"})
            if path == "/_security/_authenticate":
                return self._send(200, _run(CLIENT.authenticate_logs()))
            if path == "/_security/user/_has_privileges":
                return self._send(200, _run(CLIENT.has_privileges_logs(body.get("cluster") or [], body.get("index") or [])))
            m = re.fullmatch(r"/_resolve/index/(.+)", path)
            if m:
                return self._send(200, _run(CLIENT.resolve_index_logs(m.group(1))))
            m = re.fullmatch(r"/([^/]+)/_settings(?:/(.+))?", path)
            if m:
                return self._send(200, _run(CLIENT.index_settings_logs(m.group(1), (m.group(2) or "").split(","))))
            m = re.fullmatch(r"/([^/]+)/_field_caps", path)
            if m:
                fields = (query.get("fields") or body.get("fields") or "*")
                fields = fields if isinstance(fields, list) else fields.split(",")
                unmapped = str(query.get("include_unmapped", "")).lower() == "true"
                return self._send(200, _run(CLIENT.field_caps_logs(m.group(1), fields, include_unmapped=unmapped)))
            m = re.fullmatch(r"/([^/]+)/_pit", path)
            if m:
                return self._send(200, {"id": _run(CLIENT.open_log_pit(m.group(1)))})
            if path == "/_pit" and method == "DELETE":
                return self._send(200, {"succeeded": True, "num_freed": 1})
            m = re.fullmatch(r"/(?:([^/]+)/)?_search", path)
            if m:
                if PAUSED.is_set():
                    _wait_unpaused()
                index = m.group(1) or ""
                pit = (body.get("pit") or {}).get("id")
                if pit and str(pit).startswith("fake-pit:"):
                    index = str(pit).split(":", 1)[1]
                return self._send(200, _run(CLIENT.search_logs(index, body)))
            m = re.fullmatch(r"/([^/]+)/_count", path)
            if m:
                res = _run(CLIENT.search_logs(m.group(1), {"size": 0, "query": body.get("query") or {"match_all": {}}, "track_total_hits": True}))
                return self._send(200, {"count": res["hits"]["total"]["value"]})
            return self._send(404, {"error": {"type": "stub_unsupported", "reason": f"{method} {path}"}, "status": 404})
        except Exception as exc:  # noqa: BLE001
            status = int(getattr(exc, "status", 0) or getattr(exc, "status_code", 0) or 500)
            return self._send(status, {"error": {"type": type(exc).__name__, "reason": str(exc)[:300]}, "status": status})

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_HEAD(self) -> None:
        self._dispatch("HEAD")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")


def _wait_unpaused() -> None:
    """Hold a search while paused, for at most 120 s (the install-07 empty state)."""
    deadline = time.monotonic() + 120.0
    while PAUSED.is_set() and time.monotonic() < deadline:
        time.sleep(0.25)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    scheme = "http"
    if args.cert and args.key:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(args.cert, args.key)
        server.socket = ctx.wrap_socket(server.socket, server_side=True)
        scheme = "https"
    print(f"es-stub: {SOURCE.events_total} documents on {scheme}://127.0.0.1:{args.port}", flush=True)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
