#!/usr/bin/env python3
"""A read-only Elasticsearch stand-in for the documentation screenshots (REL-D4).

It serves the Demo's deterministic ECS corpus (``engine/demo_elastic``, seed 1337) from
the backend's own in-memory client (``app/es/fake.py``) over HTTPS, so a fresh install
can run **Test connection** against something that answers like a cluster. The corpus
is copied into indices named ``<prefix>events-YYYY.MM.DD`` and ``<prefix>alerts-YYYY.MM.DD``
(``all-logs-`` by default), ``@timestamp`` typed as a date. The key it answers for is the
documented least-privilege key: identity ``agentic-soc-read``, index ``read`` and
``view_index_metadata``, no cluster privilege, so C4 reads "Read only" and C5 reads Not
permitted. Every answer carries ``X-Elastic-Product: Elasticsearch``.

It is a capture tool only: never shipped, never imported by the application, never a
test oracle. The handler serialises every call to the in-memory client on one event
loop thread under a threaded server, so a paused ``_search`` never blocks the control
path. Control, loopback only (the pipeline uses it): ``POST /_stub/pause`` makes
``_search`` wait until ``POST /_stub/resume`` or 120 seconds.

Run with the backend's virtual environment::

    backend/.venv/bin/python scripts/screenshots/es_stub.py --port <p> \\
        --cert server.pem --key server.key [--index-prefix all-logs-]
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
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
SEED = 1337
DEFAULT_PREFIX = "all-logs-"
PAUSE_LIMIT_S = 120.0
#: The documented read-only key (``DEPLOY.md``, ``agentic-soc-read``).
IDENTITY = {
    "username": "agentic-soc-read",
    "authentication_type": "api_key",
    "api_key": {"id": "docs-capture", "name": "agentic-soc-read"},
    "roles": [],
}
PRIVILEGES = {"cluster": set(), "index": {"read", "view_index_metadata"}}


def renamed_index(index: str, prefix: str) -> str:
    """The Demo index name under ``prefix``: alerts keep their own family, everything
    else (the storylines and the events corpus) reads as events. Pure."""
    day = index.rsplit("-", 1)[-1]
    family = "alerts" if "-alerts-" in index else "events"
    return f"{prefix}{family}-{day}"


class Corpus:
    """The in-memory client holding the renamed Demo corpus, on its own loop thread."""

    def __init__(self, prefix: str = DEFAULT_PREFIX, seed: int = SEED, now_millis: int | None = None) -> None:
        if str(ROOT / "backend") not in sys.path:
            sys.path.insert(0, str(ROOT / "backend"))
        from app.engine.demo_elastic import DEMO_ELASTIC_DATE_FIELDS, _seed_documents  # noqa: PLC0415
        from app.es.fake import InMemoryESClient  # noqa: PLC0415
        from app.utils import now_utc, to_millis  # noqa: PLC0415

        self.loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self.loop.run_forever, name="es-stub-loop", daemon=True)
        self._thread.start()
        now = int(now_millis if now_millis is not None else to_millis(now_utc()))
        built = _seed_documents(int(seed), now)
        client = InMemoryESClient()
        indices: set[str] = set()
        for index, doc_id, doc in built.docs:
            name = renamed_index(index, prefix)
            client.add_log(name, doc, doc_id=doc_id)
            indices.add(name)
        for name in sorted(indices):
            client.set_log_field_types(name, {"@timestamp": "date"})
        client.log_date_fields = set(DEMO_ELASTIC_DATE_FIELDS)
        client.log_security_identity = dict(IDENTITY)
        client.log_cluster_monitor = False
        client.log_privileges = {key: set(value) for key, value in PRIVILEGES.items()}
        self.client = client
        self.indices = sorted(indices)
        self.total = len(built.docs)
        self.paused = threading.Event()

    def run(self, coro: Any, timeout: float = 60.0) -> Any:
        return asyncio.run_coroutine_threadsafe(coro, self.loop).result(timeout)

    def wait_unpaused(self) -> None:
        """Hold a search while paused, for at most :data:`PAUSE_LIMIT_S`."""
        deadline = time.monotonic() + PAUSE_LIMIT_S
        while self.paused.is_set() and time.monotonic() < deadline:
            time.sleep(0.1)

    def close(self) -> None:
        self.loop.call_soon_threadsafe(self.loop.stop)
        self._thread.join(timeout=5)


def make_handler(corpus: Corpus) -> type[BaseHTTPRequestHandler]:
    client = corpus.client

    class Handler(BaseHTTPRequestHandler):
        server_version = "es-stub/1"
        protocol_version = "HTTP/1.1"

        def log_message(self, *_args: Any) -> None:  # quiet
            pass

        def _send(self, status: int, body: object) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("x-elastic-product", "Elasticsearch")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        def _body(self) -> dict[str, Any]:
            length = int(self.headers.get("content-length") or 0)
            raw = self.rfile.read(length) if length else b""
            return json.loads(raw) if raw else {}

        def _dispatch(self, method: str) -> None:  # noqa: C901 - one route table
            parts = urlsplit(self.path)
            path = unquote(parts.path)
            query = {k: v[-1] for k, v in parse_qs(parts.query).items()}
            try:
                body = self._body()
                if path == "/_stub/pause" and method == "POST":
                    corpus.paused.set()
                    return self._send(200, {"paused": True})
                if path == "/_stub/resume" and method == "POST":
                    corpus.paused.clear()
                    return self._send(200, {"paused": False})
                if path == "/" and method in ("GET", "HEAD"):
                    return self._send(200, corpus.run(client.info_logs()) | {"tagline": "You Know, for Search"})
                if path == "/_security/_authenticate":
                    return self._send(200, corpus.run(client.authenticate_logs()))
                if path == "/_security/user/_has_privileges":
                    return self._send(200, corpus.run(client.has_privileges_logs(
                        body.get("cluster") or [], body.get("index") or [])))
                match = re.fullmatch(r"/_resolve/index/(.+)", path)
                if match:
                    return self._send(200, corpus.run(client.resolve_index_logs(match.group(1))))
                match = re.fullmatch(r"/([^/]+)/_settings(?:/(.+))?", path)
                if match:
                    names = (match.group(2) or "").split(",")
                    return self._send(200, corpus.run(client.index_settings_logs(match.group(1), names)))
                match = re.fullmatch(r"/([^/]+)/_field_caps", path)
                if match:
                    fields = query.get("fields") or body.get("fields") or "*"
                    fields = fields if isinstance(fields, list) else str(fields).split(",")
                    unmapped = str(query.get("include_unmapped", "")).lower() == "true"
                    return self._send(200, corpus.run(client.field_caps_logs(match.group(1), fields, include_unmapped=unmapped)))
                match = re.fullmatch(r"/([^/]+)/_pit", path)
                if match:
                    return self._send(200, {"id": corpus.run(client.open_log_pit(match.group(1)))})
                if path == "/_pit" and method == "DELETE":
                    return self._send(200, {"succeeded": True, "num_freed": 1})
                match = re.fullmatch(r"/(?:([^/]+)/)?_search", path)
                if match:
                    if corpus.paused.is_set():
                        corpus.wait_unpaused()
                    index = match.group(1) or ""
                    pit = (body.get("pit") or {}).get("id")
                    if pit and str(pit).startswith("fake-pit:"):
                        index = str(pit).split(":", 1)[1]
                    return self._send(200, corpus.run(client.search_logs(index, body)))
                match = re.fullmatch(r"/([^/]+)/_count", path)
                if match:
                    found = corpus.run(client.search_logs(match.group(1), {
                        "size": 0, "query": body.get("query") or {"match_all": {}}, "track_total_hits": True,
                    }))
                    return self._send(200, {"count": found["hits"]["total"]["value"]})
                return self._send(404, {"error": {"type": "stub_unsupported", "reason": f"{method} {path}"}, "status": 404})
            except Exception as exc:  # noqa: BLE001 - every failure answers as Elasticsearch does
                status = int(getattr(exc, "status_code", 0) or getattr(exc, "status", 0) or 500)
                return self._send(status, {"error": {"type": type(exc).__name__, "reason": str(exc)[:300]}, "status": status})

        def do_GET(self) -> None:  # noqa: N802
            self._dispatch("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._dispatch("POST")

        def do_HEAD(self) -> None:  # noqa: N802
            self._dispatch("HEAD")

        def do_DELETE(self) -> None:  # noqa: N802
            self._dispatch("DELETE")

    return Handler


def serve(port: int, *, cert: str | None = None, key: str | None = None, prefix: str = DEFAULT_PREFIX,
          corpus: Corpus | None = None) -> tuple[ThreadingHTTPServer, Corpus]:
    """A started-in-place server on loopback ``port`` (0 picks one); call ``serve_forever``."""
    corpus = corpus or Corpus(prefix=prefix)
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(corpus))
    server.daemon_threads = True
    if cert and key:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
    return server, corpus


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    parser.add_argument("--index-prefix", default=DEFAULT_PREFIX)
    args = parser.parse_args(argv)
    server, corpus = serve(args.port, cert=args.cert, key=args.key, prefix=args.index_prefix)
    scheme = "https" if args.cert and args.key else "http"
    print(f"es-stub: {corpus.total} documents in {len(corpus.indices)} indices over {scheme}", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
        corpus.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
