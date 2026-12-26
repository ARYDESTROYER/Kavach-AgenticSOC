"""The stepped, read-only source test (Round 19 SRC, sources SPEC 4.3 to 4.5).

A test runs as check groups, one request per group (D10): ``connection`` (C1 URL, C2
reach and TLS), ``identity`` (C3 identity, C4 privileges, C5 cluster and version),
``indices`` (C11 field capabilities, C7 time field, C6 index resolution, C12 entity
coverage, C13 mapping coverage), ``data`` (C8 freshness, C24 future-dated events, C9
ingestion lag, C10 volume, C14 alerts versus events, C15 scope filters, C18 sample events,
C22 reporting hosts, C23 datasets) and ``preview`` (C16 poll preview, C17 point in time, C21 latency); a push
source has one ``receiver`` group (R1 to R6, :mod:`app.engine.receiver_test`).

Every read goes through the source's resolved read-only client (#1,
:mod:`app.es.source_connection`), under a per-group deadline, at most four at once, and
is recorded (method, path, body, duration, status) without a secret. Privileges are
proven with ``_has_privileges``, never a write. Every string a check returns is a fixed
sentence; a value from the cluster enters it only through :func:`quote` (#9). Nothing
here calls a model, changes a case or touches ``decide()``.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import ipaddress
import json
import logging
import math
import socket
import ssl
import time
import unicodedata
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Iterable, Mapping

from ..config import IndexPattern, Preferences
from ..connectors.future_dated import FUTURE_SLACK_MS
from ..constants import DEFAULT_SEVERITY_SCALE_MAX, IndexRole
from ..es.source_connection import (
    RESERVED_NETWORKS,
    SourceConnection,
    parse_url,
    reserved_address,
    url_problem,
)
from ..models import Cursor
from ..models_sources import (
    SourceTestCall,
    SourceTestCheck,
    SourceTestCheckStored,
    SourceTestFix,
    SourceTestReport,
    SourceTestSuggestions,
)
from ..utils import dotted_get, now_utc, parse_es_timestamp, to_millis

logger = logging.getLogger("tlsoc.source_test")

# --------------------------------------------------------------------------- #
# Constants (SPEC 4.12; module attributes so a test can patch them)
# --------------------------------------------------------------------------- #
GROUP_ORDER: tuple[str, ...] = ("connection", "identity", "indices", "data", "preview")
GROUP_DEADLINE_S: dict[str, float] = {
    "connection": 5, "identity": 4, "indices": 6, "data": 6, "preview": 4, "receiver": 5,
}
CALL_TIMEOUT_S = 4.0
BODY_TIMEOUT = "3s"
SLOW_CALL_S = 2.0
DNS_TIMEOUT_S = 2.0
CONNECT_TIMEOUT_S = 3.0
MAX_CONCURRENT_CALLS = 4
MAX_FEEDS = 5
MAX_INDICES = 100
MAX_SAMPLES = 50
MAX_HOST_TERMS = 500
RAW_SAMPLE_BYTES = 16384
MAX_CALL_BODY_BYTES = 8192
MAX_FIELD_VALUE_CHARS = 512
RUN_REGISTRY_MAX = 64
RUN_TTL_S = 600.0
PER_USER_CONCURRENT = 2
PER_USER_PER_MINUTE = 30
PROCESS_CONCURRENT = 4
POSTURE_TTL_S = 21600
POSTURE_STARTUP_DELAY_S = 60
REPORT_MAX_BYTES = 49152
INSIGHTS_CACHE_S = 30
PATTERN_AUDIT_COALESCE_S = 600
LAG_WINDOW_MS = 15 * 60 * 1000
LAG_SAMPLE = 200
LAG_MIN_SAMPLES = 20
SCALE_LADDERS = (10, 15, 16, 100, 1000, 10000)
D9_INDEX_PRIVILEGES: tuple[str, ...] = (
    "all", "write", "index", "create", "create_doc", "create_index", "delete", "delete_index",
    "manage", "manage_ilm", "manage_follow_index", "manage_leader_index",
    "manage_data_stream_lifecycle", "auto_configure",
)
D9_CLUSTER_PRIVILEGES: tuple[str, ...] = (
    "all", "manage", "manage_security", "manage_api_key", "manage_own_api_key", "grant_api_key",
    "manage_ingest_pipelines", "manage_index_templates", "manage_ilm", "manage_transform",
    "manage_watcher",
)
_WRITE_WORDS = {"write", "index", "create", "create_doc", "create_index", "auto_configure"}
_DELETE_WORDS = {"delete", "delete_index"}
WINDOW_MS: dict[str, int] = {"15m": 15 * 60_000, "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000}
WINDOW_WORDS: dict[str, str] = {"15m": "15 minutes", "1h": "hour", "24h": "24 hours", "7d": "7 days"}
HOUR_MS = 3_600_000
DAY_MS = 86_400_000

TITLES: dict[str, str] = {
    "C1": "URL", "C2": "Reach and TLS", "C3": "Identity", "C4": "Privileges",
    "C5": "Cluster and version", "C6": "Index resolution", "C7": "Time field",
    "C8": "Freshness", "C9": "Ingestion lag", "C10": "Volume", "C11": "Field capabilities",
    "C12": "Entity coverage", "C13": "Mapping coverage", "C14": "Alerts versus events",
    "C15": "Scope filters", "C16": "Poll preview", "C17": "Point in time and window",
    "C18": "Sample events", "C21": "Latency", "C22": "Reporting hosts", "C23": "Datasets",
    "C24": "Future-dated events",
    "R1": "Endpoint", "R2": "Authentication", "R3": "Signed request", "R4": "Listener",
    "R5": "Consumer", "R6": "Recent deliveries",
}
GROUP_CHECKS: dict[str, tuple[str, ...]] = {
    "connection": ("C1", "C2"),
    "identity": ("C3", "C4", "C5"),
    "indices": ("C11", "C7", "C6", "C12", "C13"),
    "data": ("C8", "C24", "C9", "C10", "C14", "C15", "C18", "C22", "C23"),
    "preview": ("C16", "C17", "C21"),
    "receiver": ("R1", "R2", "R3", "R4", "R5", "R6"),
}
GROUP_WORDS: dict[str, str] = {
    "connection": "the connection", "identity": "identity and privileges",
    "indices": "indices and fields", "data": "data and samples", "preview": "the poll preview",
    "receiver": "the receiver", "legacy": "the connection",
}

STOP_CONNECTION = "Fix the connection, then test again."
STOP_KEY = "Fix the key, then test again."
STOP_BACKEND = "This backend cannot read this server yet."
STOP_D9 = "This key has more access than Agentic SOC allows. Replace it, then test again."
STOP_PATTERNS = "No index matches. Fix the patterns, then test again."

NOT_RUN_CONNECTION = "Not run: fix the connection first."
NOT_RUN_KEY = "Not run: fix the key first."
NOT_RUN_DEADLINE = "Not run: the test's time limit was reached."
NOT_RUN_CLIENT = "This client cannot run this check."
NOT_VISIBLE_FIELDS = "Field types are not visible to this key."
DEPLOYMENT_KEY_FIX = ("Set TLSOC_ES_API_KEY in the deployment's .env file to a read-only key "
                      "and restart the backend.")
D9_REMEDIATION = "Replace it with a key that has only read and view_index_metadata on the log indices."
D9_IDENTITY_REMEDIATION = "Create a read-only API key with the snippet under {key}, then test again."


class DeadlineReached(Exception):
    """The group's deadline passed before a call could start."""


class CallTimedOut(Exception):
    """One call did not answer within its limit."""

    def __init__(self, label: str, limit_s: float) -> None:
        super().__init__(f"{label} did not answer within {limit_s:g} s")
        self.label = label
        self.limit_s = limit_s


# --------------------------------------------------------------------------- #
# Plain text helpers (#9)
# --------------------------------------------------------------------------- #
def quote(value: Any, limit: int = 120) -> str:
    """``value`` as a quoted plain token for a fixed sentence: every Unicode control,
    format and other category C character, U+2028 and U+2029 removed, cut to ``limit``
    characters, wrapped in single quotes."""
    text = "".join(
        ch for ch in str(value)
        if not unicodedata.category(ch).startswith("C") and ch not in "  "
    )
    return "'" + text[:limit] + "'"


def plain(value: Any, limit: int = 120) -> str:
    """:func:`quote` without the quotes (a version number, a date)."""
    return quote(value, limit)[1:-1]


def fmt_n(value: Any) -> str:
    """A whole number with thousands separators."""
    try:
        return f"{int(round(float(value))):,}"
    except (TypeError, ValueError):
        return "0"


def plural(n: Any, word: str, many: str | None = None) -> str:
    """``N word`` with the plural form when N is not one (``1 index``, ``8 indices``)."""
    try:
        one = int(round(float(n))) == 1
    except (TypeError, ValueError):
        one = False
    return f"{fmt_n(n)} {word if one else (many or word + 's')}"


def ahead_text(seconds: Any) -> str:
    """How far ahead of now a time is, for a fixed sentence (Round 21, FIX-D8): rounded down,
    never below one minute; minutes under an hour, hours under two days, then days."""
    try:
        total = max(0, int(float(seconds)))
    except (TypeError, ValueError):
        total = 0
    if total < 3600:
        return plural(max(1, total // 60), "minute")
    if total < 2 * 86_400:
        return plural(total // 3600, "hour")
    return plural(total // 86_400, "day")


#: Round 21 (FIX-D8): C24 and C16 name both clocks and assert no single cause.
FUTURE_REMEDIATION = ("Check the sender's clock and time zone, and this server's clock: local times "
                      "labelled UTC look like this.")
CURSOR_AHEAD_REMEDIATION = ("Check the sender's clock and time zone, and this server's clock. Events indexed "
                            "late with earlier times are not read into cases; Logs still finds them.")


def _pct(part: int | float, whole: int | float) -> int:
    if not whole:
        return 0
    return int(round(100.0 * float(part) / float(whole)))


def _iso(ms: int | float | None) -> str | None:
    if ms is None:
        return None
    try:
        return datetime.fromtimestamp(float(ms) / 1000.0, tz=timezone.utc).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _date_word(ms: int | float | None) -> str:
    iso = _iso(ms)
    return iso[:10] if iso else "an unknown date"


def _duration_words(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    if seconds < 120:
        return f"{int(round(seconds))} seconds"
    if seconds < 7200:
        return f"{int(round(seconds / 60))} minutes"
    if seconds < 172800:
        return f"{int(round(seconds / 3600))} hours"
    return f"{int(round(seconds / 86400))} days"


def _http_status(exc: BaseException) -> int | None:
    status = getattr(exc, "status_code", None)
    if status is None:
        status = getattr(getattr(exc, "meta", None), "status", None)
    try:
        return int(status) if status is not None else None
    except (TypeError, ValueError):
        return None


# --------------------------------------------------------------------------- #
# The error classifier (shared with the health rows)
# --------------------------------------------------------------------------- #
CLASSIFIER_SENTENCES: dict[str, str] = {
    "dns": "The host name could not be resolved.",
    "refused": "The server refused the connection.",
    "timeout": "The server did not answer in time.",
    "tls_untrusted": "The server's certificate is not trusted by this backend.",
    "tls_hostname": "The certificate does not name this host.",
    "tls_expired": "The server's certificate has expired.",
    "tls_other": "The TLS handshake failed.",
    "unauthorized": "The key was rejected (HTTP 401).",
    "forbidden": "The key may not read these indices (HTTP 403).",
    "credential_missing": "No key is saved for this address.",
    "credential_lost": "Its key was lost when the backend restarted. Enter it again.",
    "not_elasticsearch": ("The server answered, but this backend reads Elasticsearch only. "
                          "It cannot read OpenSearch or the Wazuh indexer yet."),
    "address_reserved": ("This address is link-local, the range cloud metadata services use, "
                         "so it is not contacted."),
    "not_found": "The index or endpoint was not found (HTTP 404).",
    "settings_unusable": "The connection settings cannot be used.",
    "other": "The request failed.",
}


def classify_error(exc_or_text: Any, *, source_type: str | None = None) -> tuple[str, str]:
    """``(kind, sentence)`` for a read failure, first rule that matches wins (SPEC 4.3).
    The sentence never interpolates the raw error (#9)."""
    kind = getattr(exc_or_text, "kind", None)
    if isinstance(kind, str) and kind and not isinstance(exc_or_text, str):
        if kind in CLASSIFIER_SENTENCES:
            return kind, str(getattr(exc_or_text, "sentence", "") or CLASSIFIER_SENTENCES[kind])
        if kind in ("url_missing", "address_changed"):
            return "credential_missing" if kind == "address_changed" else "settings_unusable", \
                str(getattr(exc_or_text, "sentence", "") or CLASSIFIER_SENTENCES["other"])
    if isinstance(exc_or_text, BaseException):
        name = type(exc_or_text).__name__
        text = f"{name}: {exc_or_text}"
        status = _http_status(exc_or_text)
        if isinstance(exc_or_text, (asyncio.TimeoutError, CallTimedOut)):
            return "timeout", CLASSIFIER_SENTENCES["timeout"]
    else:
        name = ""
        text = str(exc_or_text or "")
        status = None
    lowered = text.lower()
    if "unsupportedproducterror" in lowered or name == "UnsupportedProductError":
        return "not_elasticsearch", CLASSIFIER_SENTENCES["not_elasticsearch"]
    if (status == 406 or "406" in text) and "compatible-with" in lowered:
        return "not_elasticsearch", CLASSIFIER_SENTENCES["not_elasticsearch"]
    if str(source_type or "") in ("opensearch", "wazuh") and (
            status == 401 or "(401" in text or "authenticationexception" in lowered):
        # The driver sends an Elasticsearch API key header, so a 401 here says nothing
        # about the credential (SRC-CR-04).
        return "not_elasticsearch", CLASSIFIER_SENTENCES["not_elasticsearch"]
    if "is not configured" in lowered:
        return "credential_missing", CLASSIFIER_SENTENCES["credential_missing"]
    if "connectiontimeout" in lowered or "timed out" in lowered or "timeouterror" in lowered:
        return "timeout", CLASSIFIER_SENTENCES["timeout"]
    if "name or service not known" in lowered or "nodename nor servname" in lowered \
            or "temporary failure in name resolution" in lowered:
        return "dns", CLASSIFIER_SENTENCES["dns"]
    # The bundled driver (aiohttp) words a refused connection "Cannot connect to host
    # ... [Connect call failed ...]"; a TLS failure says so in the same sentence, so
    # "cannot connect" alone is a refusal only without a TLS marker.
    tls_marker = any(m in lowered for m in ("certificate", "sslerror", "[ssl", "handshake", "wrong version"))
    if "connection refused" in lowered or "connect call failed" in lowered \
            or name == "ConnectionRefusedError" or "connectionrefusederror" in lowered \
            or ("cannot connect to host" in lowered and not tls_marker):
        return "refused", CLASSIFIER_SENTENCES["refused"]
    if "certificate_verify_failed" in lowered:
        if "hostname mismatch" in lowered:
            return "tls_hostname", CLASSIFIER_SENTENCES["tls_hostname"]
        if "expired" in lowered:
            return "tls_expired", CLASSIFIER_SENTENCES["tls_expired"]
        return "tls_untrusted", CLASSIFIER_SENTENCES["tls_untrusted"]
    if status == 401 or "authenticationexception" in lowered or "(401" in text:
        return "unauthorized", CLASSIFIER_SENTENCES["unauthorized"]
    if status == 403 or "authorizationexception" in lowered or "security_exception" in lowered \
            or "(403" in text:
        return "forbidden", CLASSIFIER_SENTENCES["forbidden"]
    if status == 404 or "(404" in text:
        return "not_found", CLASSIFIER_SENTENCES["not_found"]
    if "cannot be used" in lowered:
        return "settings_unusable", CLASSIFIER_SENTENCES["settings_unusable"]
    return "other", CLASSIFIER_SENTENCES["other"]


# --------------------------------------------------------------------------- #
# The thing under test
# --------------------------------------------------------------------------- #
@dataclass
class FeedUnderTest:
    """One feed a test reads: ``feed_id`` ``""`` is an un-fed source's synthetic feed."""

    feed_id: str
    pattern: str
    label: str
    role: str
    cursor_key: str | None
    prefs: Preferences
    feed: IndexPattern | None = None
    interval_s: int = 30

    @property
    def time_field(self) -> str:
        return str(self.prefs.time_field or "@timestamp")


@dataclass
class SourceTestTarget:
    """Everything one group needs, resolved once per request (no secret is kept here
    beyond the client the resolver built)."""

    source_id: str | None
    source_name: str
    source_type: str
    draft: bool
    demo: bool
    saved: Any
    config: dict[str, Any]
    connection: SourceConnection
    client: Any
    owned: bool
    build_error: str | None
    connector: Any
    prefs: Preferences
    enabled: bool
    url_label: str
    key_label: str
    deployment_has_key: bool
    is_primary: bool = False
    in_memory: bool = False
    cursor_store: Any = None
    severity_scale_max: float = DEFAULT_SEVERITY_SCALE_MAX
    deployment_url: str = ""
    deployment_ca: str | None = None
    deployment_verify: bool = True
    secret_keys: tuple[str, ...] = ()

    async def close(self) -> None:
        if self.owned and self.client is not None:
            try:
                await self.client.close()
            except Exception:  # noqa: BLE001
                pass


def poll_cursor_key(source_id: str | None, feed_id: str, *, is_primary: bool) -> str | None:
    """The durable cursor key the poller uses for this feed (``None`` for a draft)."""
    if not source_id:
        return None
    if feed_id:
        return f"{source_id}:{feed_id}"
    return "primary" if is_primary else f"{source_id}:primary"


def feeds_under_test(target: SourceTestTarget, options: Any) -> tuple[list[FeedUnderTest], int]:
    """The feeds this request tests (at most :data:`MAX_FEEDS`, or ``options.feed_id``)
    and how many more there were. An un-fed source is one synthetic feed ``""``."""
    connector = target.connector
    prefs = target.prefs
    try:
        poll_feeds = list(connector._poll_feeds()) if connector is not None else []
    except Exception:  # noqa: BLE001
        poll_feeds = []
    out: list[FeedUnderTest] = []
    for feed in poll_feeds:
        fp = connector._feed_prefs(prefs, feed)
        out.append(FeedUnderTest(
            feed_id=feed.id, pattern=feed.pattern, label=feed.label or feed.pattern,
            role=feed.role.value if hasattr(feed.role, "value") else str(feed.role),
            cursor_key=poll_cursor_key(target.source_id, feed.id, is_primary=target.is_primary)
            if not target.draft else None,
            prefs=fp, feed=feed,
            interval_s=int(feed.poll_interval_seconds or prefs.poll_interval_seconds or 30),
        ))
    if not out:
        ep = connector._effective_prefs(prefs) if connector is not None else prefs
        out.append(FeedUnderTest(
            feed_id="", pattern=str(ep.data_view_pattern or ""), label="All data", role="legacy",
            cursor_key=poll_cursor_key(target.source_id, "", is_primary=target.is_primary)
            if not target.draft else None,
            prefs=ep, feed=None, interval_s=int(prefs.poll_interval_seconds or 30)))
    wanted = getattr(options, "feed_id", None)
    patterns = list(getattr(options, "patterns", None) or [])
    if wanted is not None:
        out = [f for f in out if f.feed_id == wanted]
    if patterns:
        base = out[0] if out else None
        if base is None:
            return [], 0
        out = [
            FeedUnderTest(feed_id=base.feed_id, pattern=p, label=base.label, role=base.role,
                          cursor_key=None, prefs=base.prefs.model_copy(update={"data_view_pattern": p}),
                          feed=base.feed, interval_s=base.interval_s)
            for p in patterns
        ]
        return out[:MAX_FEEDS], max(0, len(out) - MAX_FEEDS)
    return out[:MAX_FEEDS], max(0, len(out) - MAX_FEEDS)


def config_hash(config: Mapping[str, Any], secret_keys: Iterable[str] = ()) -> str:
    """16 hex of SHA-256 over the canonical non-secret effective config."""
    skip = set(secret_keys) | {"es_api_key"}
    clean = {k: v for k, v in sorted((config or {}).items()) if k not in skip}
    text = json.dumps(clean, sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


# --------------------------------------------------------------------------- #
# Calls: deadline, concurrency, recording
# --------------------------------------------------------------------------- #
def _cap_body(body: Any) -> Any:
    if body is None:
        return None
    try:
        text = json.dumps(body, default=str, sort_keys=True)
    except (TypeError, ValueError):
        return None
    if len(text.encode("utf-8")) <= MAX_CALL_BODY_BYTES:
        return copy.deepcopy(body)
    return text.encode("utf-8")[:MAX_CALL_BODY_BYTES].decode("utf-8", "ignore")


class CallRunner:
    """Runs one group's reads under its deadline, at most four at once, and records each
    call on the check that made it and in the run's latency list (C21)."""

    def __init__(self, deadline_s: float) -> None:
        self._loop = asyncio.get_running_loop()
        self.deadline = self._loop.time() + float(deadline_s)
        self._sem = asyncio.Semaphore(MAX_CONCURRENT_CALLS)
        self.latency: list[dict[str, Any]] = []
        self.deadline_hit = False

    def remaining(self) -> float:
        return self.deadline - self._loop.time()

    async def run(self, rec: list[SourceTestCall], *, label: str, method: str, path: str,
                  body: Any, fn: Callable[[], Awaitable[Any]], limit_s: float | None = None) -> Any:
        remaining = self.remaining()
        if remaining <= 0:
            self.deadline_hit = True
            raise DeadlineReached()
        timeout = min(float(limit_s if limit_s is not None else CALL_TIMEOUT_S), remaining)
        started = time.perf_counter()
        status: int | None = None
        timed_out = False
        async with self._sem:
            try:
                result = await asyncio.wait_for(fn(), timeout)
                status = 200 if result is not None else None
                return result
            except asyncio.TimeoutError as exc:
                timed_out = True
                if self.remaining() <= 0.01:
                    self.deadline_hit = True
                raise CallTimedOut(label, timeout) from exc
            except Exception as exc:  # noqa: BLE001 (recorded, re-raised)
                status = _http_status(exc)
                raise
            finally:
                ms = int(round((time.perf_counter() - started) * 1000))
                if len(rec) < 6:
                    rec.append(SourceTestCall(method=method, path=path, body=_cap_body(body),
                                              duration_ms=ms, status=status, timed_out=timed_out))
                self.latency.append({"label": label, "ms": ms, "timed_out": timed_out})


def _check(cid: str, group: str, status: str, summary: str, *, remediation: str | None = None,
           evidence: dict[str, Any] | None = None, calls: list[SourceTestCall] | None = None,
           fixes: list[SourceTestFix] | None = None, duration_ms: int = 0) -> SourceTestCheck:
    return SourceTestCheck(
        id=cid, group=group, title=TITLES.get(cid, cid), status=status,  # type: ignore[arg-type]
        summary=summary[:400], remediation=remediation, evidence=evidence or {},
        calls=list(calls or [])[:6], fixes=list(fixes or [])[:6], duration_ms=int(duration_ms))


def _skipped(cid: str, group: str, sentence: str) -> SourceTestCheck:
    return _check(cid, group, "skipped", sentence)


class _Timer:
    def __init__(self) -> None:
        self.started = time.perf_counter()

    def ms(self) -> int:
        return int(round((time.perf_counter() - self.started) * 1000))


def _failure_check(cid: str, group: str, exc: BaseException, *, source_type: str,
                   calls: list[SourceTestCall], timer: _Timer) -> SourceTestCheck:
    """A check whose read failed: skipped by the deadline, else the classified sentence."""
    if isinstance(exc, DeadlineReached):
        return _check(cid, group, "skipped", NOT_RUN_DEADLINE, calls=calls, duration_ms=timer.ms())
    if isinstance(exc, CallTimedOut):
        return _check(cid, group, "fail", f"{exc.label[:1].upper()}{exc.label[1:]} did not answer within "
                      f"its {int(exc.limit_s)} second limit.",
                      remediation="The cluster is busy or the pattern is too wide. Narrow the pattern.",
                      calls=calls, duration_ms=timer.ms())
    kind, sentence = classify_error(exc, source_type=source_type)
    if kind == "forbidden":
        return _check(cid, group, "not_permitted", sentence, calls=calls, duration_ms=timer.ms())
    return _check(cid, group, "fail", sentence, calls=calls, duration_ms=timer.ms(),
                  evidence={"error_kind": kind})


# --------------------------------------------------------------------------- #
# Network checks (C1, C2): patchable seams
# --------------------------------------------------------------------------- #
async def _default_resolve(host: str, port: int) -> list[str]:
    loop = asyncio.get_running_loop()
    infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    out: list[str] = []
    for info in infos:
        addr = str(info[4][0])
        if addr not in out:
            out.append(addr)
    return out


async def _default_open_connection(host: str, port: int, *, ssl_context: Any, server_hostname: str | None):
    return await asyncio.open_connection(host, port, ssl=ssl_context, server_hostname=server_hostname)


#: ``await RESOLVE(host, port) -> [addresses]`` (tests patch it).
RESOLVE: Callable[[str, int], Awaitable[list[str]]] = _default_resolve
#: ``await OPEN_CONNECTION(host, port, ssl_context=, server_hostname=) -> (reader, writer)``.
OPEN_CONNECTION: Callable[..., Awaitable[Any]] = _default_open_connection


def _tls_context(config: Mapping[str, Any]) -> ssl.SSLContext:
    """The context the client would use (a pasted PEM, a path, or the system's)."""
    ca = str(config.get("es_ca_cert") or "").strip()
    verify = config.get("es_verify_certs", True)
    verify = verify if isinstance(verify, bool) else str(verify).strip().lower() not in ("false", "0", "no", "off")
    if "-----BEGIN CERTIFICATE-----" in ca:
        ctx = ssl.create_default_context(cadata=ca)
    elif ca:
        ctx = ssl.create_default_context(cafile=ca)
    else:
        ctx = ssl.create_default_context()
    if not verify:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _cn(pairs: Any) -> str | None:
    try:
        for rdn in pairs or ():
            for key, value in rdn:
                if key == "commonName":
                    return str(value)
    except (TypeError, ValueError):
        return None
    return None


def _is_loopback(host: str) -> bool:
    if host in ("localhost",):
        return True
    try:
        return ipaddress.ip_address(host.strip("[]")).is_loopback
    except ValueError:
        return False


# --------------------------------------------------------------------------- #
# Group results
# --------------------------------------------------------------------------- #
@dataclass
class GroupOutcome:
    checks: list[SourceTestCheck]
    stop: bool = False
    stop_reason: str | None = None
    feeds_tested: list[str] = field(default_factory=list)
    feeds_more: int = 0
    suggestions: SourceTestSuggestions | None = None
    deadline_hit: bool = False
    latency: list[dict[str, Any]] = field(default_factory=list)


def _skip_rest(group: str, ids: Iterable[str], sentence: str) -> list[SourceTestCheck]:
    return [_skipped(cid, group, sentence) for cid in ids]


# --------------------------------------------------------------------------- #
# connection: C1 URL, C2 reach and TLS
# --------------------------------------------------------------------------- #
def _url_problem_sentence(url: str) -> str:
    text = url.strip()
    lowered = text.lower()
    if not (lowered.startswith("https://") or lowered.startswith("http://")):
        return "The URL cannot be used: it must start with https:// or http://."
    parsed = parse_url(text)
    if parsed is None:
        return url_problem(text)
    if parsed.scheme == "http" and parsed.port_defaulted:
        return "The URL cannot be used: an http address needs a port, for example http://elasticsearch:9200."
    return "The URL cannot be used: it must start with https:// or http://."


async def run_connection(target: SourceTestTarget, *, only: str | None = None,
                         deployment_url: str = "") -> GroupOutcome:
    group = "connection"
    runner = CallRunner(GROUP_DEADLINE_S[group])
    checks: list[SourceTestCheck] = []
    conn = target.connection
    timer = _Timer()

    # ---- C1 ----
    c1: SourceTestCheck
    host = ""
    port = 0
    scheme = ""
    if target.demo:
        c1 = _check("C1", group, "info", "Demo mode reads an in-memory copy, so there is no address to check.",
                    evidence={"inherited": False, "endpoint": None})
    elif conn.problem is not None and conn.problem[0] == "url_missing":
        remediation = f"Enter the {target.url_label}, for example https://elasticsearch:9200."
        if target.deployment_has_key:
            remediation += " Or choose Use this deployment's connection."
        c1 = _check("C1", group, "fail", conn.problem[1], remediation=remediation,
                    evidence={"endpoint": None, "inherited": False}, duration_ms=timer.ms())
    else:
        url = str(target.config.get("es_url") or "").strip() or deployment_url
        parsed = parse_url(url)
        if conn.problem is not None and conn.problem[0] == "settings_unusable" or parsed is None:
            c1 = _check("C1", group, "fail", _url_problem_sentence(url),
                        remediation=f"Enter the {target.url_label}, for example https://elasticsearch:9200.",
                        evidence={"endpoint": None}, duration_ms=timer.ms())
        elif parsed.scheme == "http" and parsed.port_defaulted and str(target.config.get("es_url") or "").strip():
            c1 = _check("C1", group, "fail", _url_problem_sentence(url),
                        remediation="Add the port, for example http://elasticsearch:9200.",
                        evidence={"endpoint": parsed.endpoint}, duration_ms=timer.ms())
        else:
            host, port, scheme = parsed.host, parsed.port, parsed.scheme
            evidence: dict[str, Any] = {
                "scheme": scheme, "host": host, "port": port, "port_defaulted": parsed.port_defaulted,
                "addresses": [], "inherited": bool(conn.inherited), "tls_ignored": bool(conn.tls_ignored),
                "endpoint": parsed.endpoint,
            }
            if conn.kind == "deployment" and target.in_memory:
                c1 = _check("C1", group, "info",
                            "This source has no URL of its own, so it uses the deployment's "
                            "Elasticsearch connection.", evidence=evidence, duration_ms=timer.ms())
                host = ""
            elif reserved_address(host):
                c1 = _check("C1", group, "fail", CLASSIFIER_SENTENCES["address_reserved"],
                            remediation="Use the cluster's own address.", evidence=evidence,
                            duration_ms=timer.ms())
                host = ""
            else:
                rec: list[SourceTestCall] = []
                try:
                    if _is_literal(host):
                        addresses = [host.strip("[]")]
                    else:
                        addresses = await runner.run(
                            rec, label="name lookup", method="DNS", path=host, body=None,
                            fn=lambda: RESOLVE(host, port), limit_s=DNS_TIMEOUT_S)
                except DeadlineReached:
                    addresses = None
                    c1 = _check("C1", group, "skipped", NOT_RUN_DEADLINE, evidence=evidence)
                except Exception:  # noqa: BLE001
                    addresses = None
                    c1 = _check("C1", group, "fail",
                                f"The host name {quote(host)} could not be resolved from this backend.",
                                remediation="Check the name, or use the container name on the deploy network.",
                                evidence=evidence, duration_ms=timer.ms())
                if addresses is not None:
                    evidence["addresses"] = [plain(a, 64) for a in addresses[:4]]
                    if any(reserved_address(a) for a in addresses):
                        c1 = _check("C1", group, "fail", CLASSIFIER_SENTENCES["address_reserved"],
                                    remediation="Use the cluster's own address.", evidence=evidence,
                                    duration_ms=timer.ms())
                        host = ""
                    elif target.build_error:
                        c1 = _check("C1", group, "fail",
                                    f"The connection settings cannot be used: {target.build_error}",
                                    remediation="Check the URL and the CA certificate.", evidence=evidence,
                                    duration_ms=timer.ms())
                        host = ""
                    else:
                        status = "info" if conn.inherited and conn.kind == "deployment" else "pass"
                        summary = (
                            "This source has no URL of its own, so it uses the deployment's "
                            "Elasticsearch connection." if status == "info" else
                            f"{quote(host)} resolves to {', '.join(evidence['addresses']) or 'no address'}; "
                            f"port {port}.")
                        remediation = None
                        if scheme == "http" and not _is_loopback(host):
                            status, summary = "warn", ("The address uses http, so logs and the key cross "
                                                       "the network unencrypted.")
                            remediation = "Use https if the cluster supports it."
                        elif conn.tls_ignored:
                            status, summary = "warn", ("A CA certificate is set, but the address uses http, "
                                                       "so it is not used.")
                        elif scheme == "https" and parsed.port_defaulted:
                            status, summary = "warn", ("No port given, so 443 is used. Elasticsearch usually "
                                                       "listens on 9200.")
                        c1 = _check("C1", group, status, summary, remediation=remediation,
                                    evidence=evidence, calls=rec, duration_ms=timer.ms())
                else:
                    host = ""
    checks.append(c1)
    if only == "C1":
        return GroupOutcome(checks=checks, stop=c1.status == "fail",
                            stop_reason=STOP_CONNECTION if c1.status == "fail" else None,
                            latency=runner.latency)
    if c1.status in ("fail", "skipped") and c1.status != "info":
        checks.append(_skipped("C2", group, NOT_RUN_CONNECTION))
        return GroupOutcome(checks=[c for c in checks if only is None or c.id == only] or checks,
                            stop=c1.status == "fail", stop_reason=STOP_CONNECTION if c1.status == "fail" else None,
                            deadline_hit=runner.deadline_hit, latency=runner.latency)

    # ---- C2 ----
    timer2 = _Timer()
    if target.demo:
        c2 = _check("C2", group, "info", "Demo mode reads an in-memory copy, so there is no network to reach.")
    elif not host:
        c2 = _check("C2", group, "info",
                    "The deployment's connection is held in memory, so there is no network to reach.")
    else:
        c2 = await _reach(runner, target, host, port, scheme, timer2)
    checks.append(c2)
    stop = any(c.status == "fail" for c in checks)
    if only:
        checks = [c for c in checks if c.id == only]
    return GroupOutcome(checks=checks, stop=stop, stop_reason=STOP_CONNECTION if stop else None,
                        deadline_hit=runner.deadline_hit, latency=runner.latency)


def _is_literal(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        return False


async def _reach(runner: CallRunner, target: SourceTestTarget, host: str, port: int,
                 scheme: str, timer: _Timer) -> SourceTestCheck:
    group = "connection"
    rec: list[SourceTestCall] = []
    ctx: ssl.SSLContext | None = None
    verify = True
    if scheme == "https":
        cfg = dict(target.config)
        if target.connection.kind == "deployment" or not str(target.config.get("es_url") or "").strip():
            cfg = {"es_ca_cert": target.deployment_ca, "es_verify_certs": target.deployment_verify,
                   **{k: v for k, v in target.config.items() if k in ("es_ca_cert", "es_verify_certs")}}
        try:
            ctx = _tls_context(cfg)
        except (ssl.SSLError, ValueError, OSError):
            return _check("C2", group, "fail", "The CA certificate could not be loaded.",
                          remediation=("Paste the whole PEM, from -----BEGIN CERTIFICATE----- to "
                                       "-----END CERTIFICATE-----."), duration_ms=timer.ms())
        verify = ctx.verify_mode != ssl.CERT_NONE
    started = time.perf_counter()
    try:
        _reader, writer = await runner.run(
            rec, label="connection", method="CONNECT", path=f"{host}:{port}", body=None,
            fn=lambda: OPEN_CONNECTION(host, port, ssl_context=ctx,
                                       server_hostname=host if ctx is not None else None),
            limit_s=CONNECT_TIMEOUT_S)
    except DeadlineReached:
        return _check("C2", group, "skipped", NOT_RUN_DEADLINE, calls=rec)
    except CallTimedOut:
        return _check("C2", group, "fail", f"No answer from {quote(host)}:{port} within 3 seconds.",
                      remediation="Check firewalls and the network path from this backend to the cluster.",
                      calls=rec, duration_ms=timer.ms())
    except ssl.SSLCertVerificationError as exc:
        text = str(exc).lower()
        if "hostname mismatch" in text or "doesn't match" in text:
            return _check("C2", group, "fail", f"The certificate does not name {quote(host)}.",
                          remediation="Use the host name the certificate names, or reissue it.",
                          calls=rec, duration_ms=timer.ms())
        if "expired" in text:
            return _check("C2", group, "fail", "The server's certificate has expired.",
                          remediation="Renew the server's certificate.", calls=rec, duration_ms=timer.ms())
        return _check("C2", group, "fail", "The server's certificate is signed by a CA this backend does not trust.",
                      remediation="Paste the cluster's CA certificate in CA certificate.",
                      calls=rec, duration_ms=timer.ms())
    except ssl.SSLError:
        return _check("C2", group, "fail", "The TLS handshake failed.",
                      remediation="Check https or http and the port: an http port answers https this way.",
                      calls=rec, duration_ms=timer.ms())
    except ConnectionRefusedError:
        return _check("C2", group, "fail", f"The server at {quote(host)}:{port} refused the connection.",
                      remediation="Check the port and that the cluster is running and reachable from this backend.",
                      calls=rec, duration_ms=timer.ms())
    except Exception as exc:  # noqa: BLE001
        kind, sentence = classify_error(exc, source_type=target.source_type)
        if kind == "refused":
            return _check("C2", group, "fail", f"The server at {quote(host)}:{port} refused the connection.",
                          remediation="Check the port and that the cluster is running and reachable from this backend.",
                          calls=rec, duration_ms=timer.ms())
        return _check("C2", group, "fail", sentence, calls=rec, duration_ms=timer.ms())
    connect_ms = int(round((time.perf_counter() - started) * 1000))
    tls: dict[str, Any] | None = None
    try:
        ssl_obj = writer.get_extra_info("ssl_object") if writer is not None else None
        if ssl_obj is not None:
            cert = ssl_obj.getpeercert() if verify else {}
            cert = cert or {}
            not_after_ms = None
            if cert.get("notAfter"):
                try:
                    not_after_ms = int(ssl.cert_time_to_seconds(cert["notAfter"]) * 1000)
                except (ValueError, TypeError):
                    not_after_ms = None
            sans = [plain(v, 120) for (k, v) in (cert.get("subjectAltName") or ()) if k == "DNS"][:10]
            cipher = ssl_obj.cipher()
            tls = {
                "version": ssl_obj.version(), "cipher": cipher[0] if cipher else None,
                "subject": plain(_cn(cert.get("subject")) or "", 120) or None,
                "issuer": plain(_cn(cert.get("issuer")) or "", 120) or None,
                "san": sans, "not_after": _iso(not_after_ms),
                "days_left": (int((not_after_ms - to_millis(now_utc())) // DAY_MS)
                              if not_after_ms is not None else None),
                "verified": verify,
                "verified_by": "pasted CA" if "BEGIN CERTIFICATE" in str(target.config.get("es_ca_cert") or "")
                else ("CA file" if target.config.get("es_ca_cert") else "system CAs") if verify else None,
            }
    finally:
        try:
            if writer is not None:
                writer.close()
        except Exception:  # noqa: BLE001
            pass
    evidence = {"connect_ms": connect_ms, "tls": tls}
    if scheme != "https":
        return _check("C2", group, "pass", f"Connected in {connect_ms} ms.", evidence=evidence, calls=rec,
                      duration_ms=timer.ms())
    if not verify:
        return _check("C2", group, "warn",
                      "Connected, but certificate verification is off, so the server's identity is not checked.",
                      remediation="Turn on Verify TLS certificates and paste the cluster's CA certificate.",
                      evidence={"connect_ms": connect_ms, "tls": {"version": (tls or {}).get("version"),
                                                                  "verified": False}},
                      calls=rec, duration_ms=timer.ms())
    if tls is None:
        return _check("C2", group, "pass", f"Connected in {connect_ms} ms.", evidence=evidence, calls=rec,
                      duration_ms=timer.ms())
    days_left = (tls or {}).get("days_left")
    if isinstance(days_left, int) and days_left <= 30:
        return _check("C2", group, "warn",
                      f"The certificate expires in {days_left} days, on {str((tls or {}).get('not_after'))[:10]}.",
                      remediation="Renew the server's certificate before it expires.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    summary = (f"Connected in {connect_ms} ms. TLS {plain((tls or {}).get('version') or 'unknown', 20)}, "
               f"certificate for {quote((tls or {}).get('subject') or 'an unnamed subject')} issued by "
               f"{quote((tls or {}).get('issuer') or 'an unnamed issuer')}, valid until "
               f"{str((tls or {}).get('not_after') or 'an unknown date')[:10]}.")
    return _check("C2", group, "pass", summary, evidence=evidence, calls=rec, duration_ms=timer.ms())


# --------------------------------------------------------------------------- #
# identity: C3 identity, C4 privileges, C5 cluster and version
# --------------------------------------------------------------------------- #
_KEY_PROBLEMS = ("credential_missing", "credential_lost", "address_changed")


def _key_remediation(target: SourceTestTarget, kind: str) -> str:
    if target.connection.key_origin == "deployment" or (
            target.connection.kind == "deployment" and kind in ("unauthorized", "credential_missing")):
        return DEPLOYMENT_KEY_FIX
    if kind == "credential_lost":
        return f"Enter the key in {target.key_label} again."
    if kind == "unauthorized":
        return "The key may be revoked, expired or copied incompletely. Create a new one."
    return f"Enter a key in {target.key_label}."


def _d9_identity(ident: Mapping[str, Any], flavour: str) -> str | None:
    """The D9 sentence for a credential that is not an API key, else None (SPEC 4.4 C3:
    an API key's owner name says nothing about the key's own access)."""
    if flavour == "opensearch":
        roles = [str(r) for r in (ident.get("roles") or [])] + [str(r) for r in (ident.get("backend_roles") or [])]
        user = str(ident.get("user_name") or "")
        for role in ("all_access", "security_manager"):
            if role in roles:
                return f"This credential has the OpenSearch role {quote(role)}."
        if user in ("admin", "kibanaserver"):
            return f"This credential has the OpenSearch role {quote(user)}."
        return None
    if str(ident.get("authentication_type") or "") == "api_key":
        return None
    username = str(ident.get("username") or "")
    roles = [str(r) for r in (ident.get("roles") or [])]
    if username == "elastic":
        return "This credential is the elastic superuser."
    if username == "kibana_system":
        return "This credential is kibana_system, Kibana's own service account."
    if "superuser" in roles:
        return "This credential's user has the superuser role."
    if str(ident.get("authentication_type") or "") == "token" and username.startswith("elastic/"):
        return "This credential is a service account token."
    return None


async def _identity(runner: CallRunner, target: SourceTestTarget) -> tuple[SourceTestCheck, dict[str, Any] | None, str]:
    """C3 and the identity it read (or None) and the flavour."""
    group = "identity"
    timer = _Timer()
    rec: list[SourceTestCall] = []
    conn = target.connection
    if conn.problem is not None:
        kind, sentence = conn.problem
        if kind in _KEY_PROBLEMS:
            if kind == "address_changed":
                return _check("C3", group, "fail", sentence,
                              remediation=f"Enter the key in {target.key_label}.", duration_ms=timer.ms()), None, ""
            if kind == "credential_missing":
                return _check("C3", group, "fail", f"No {target.key_label} is saved for this source.",
                              remediation=f"Enter a key in {target.key_label}.", duration_ms=timer.ms()), None, ""
            return _check("C3", group, "fail", sentence, remediation=_key_remediation(target, kind),
                          duration_ms=timer.ms()), None, ""
        return _check("C3", group, "fail", sentence, duration_ms=timer.ms()), None, ""
    if target.client is None:
        return _check("C3", group, "fail",
                      f"The connection settings cannot be used: {target.build_error or 'unknown reason'}",
                      remediation="Check the URL and the CA certificate.", duration_ms=timer.ms()), None, ""
    opensearch_type = target.source_type in ("opensearch", "wazuh")
    flavour = "opensearch" if opensearch_type else "elasticsearch"
    try:
        if opensearch_type:
            ident = await runner.run(rec, label="identity", method="GET", path="/_plugins/_security/authinfo",
                                     body=None, fn=lambda: target.client.authinfo_logs())
        else:
            ident = await runner.run(rec, label="identity", method="GET", path="/_security/_authenticate",
                                     body=None, fn=lambda: target.client.authenticate_logs())
    except Exception as exc:  # noqa: BLE001
        if isinstance(exc, (DeadlineReached, CallTimedOut)):
            return _failure_check("C3", group, exc, source_type=target.source_type, calls=rec, timer=timer), None, flavour
        kind, sentence = classify_error(exc, source_type=target.source_type)
        if kind == "not_elasticsearch":
            return _check("C3", group, "fail", sentence,
                          remediation=("Save the source turned off for now, or forward these logs to "
                                       "Elasticsearch and add that cluster as a source."),
                          evidence={"flavour": flavour, "error_kind": kind}, calls=rec,
                          duration_ms=timer.ms()), None, flavour
        if kind == "unauthorized":
            return _check("C3", group, "fail", "The key was rejected (HTTP 401).",
                          remediation=_key_remediation(target, kind), calls=rec,
                          evidence={"error_kind": kind}, duration_ms=timer.ms()), None, flavour
        if kind == "forbidden":
            return _check("C3", group, "not_permitted",
                          "This key may not read its own identity, so its owner is not shown.",
                          calls=rec, duration_ms=timer.ms()), {}, flavour
        if kind == "credential_missing":
            return _check("C3", group, "fail", f"No {target.key_label} is saved for this source.",
                          remediation=_key_remediation(target, kind), calls=rec,
                          duration_ms=timer.ms()), None, flavour
        return _check("C3", group, "fail", sentence, calls=rec, evidence={"error_kind": kind},
                      duration_ms=timer.ms()), None, flavour
    if ident is None:
        return _check("C3", group, "skipped", NOT_RUN_CLIENT, duration_ms=timer.ms()), {}, flavour
    ident = dict(ident) if isinstance(ident, Mapping) else {}
    api_key = ident.get("api_key") if isinstance(ident.get("api_key"), Mapping) else {}
    realm = ident.get("authentication_realm") if isinstance(ident.get("authentication_realm"), Mapping) else {}
    roles = [plain(r, 80) for r in (ident.get("roles") or [])][:20]
    evidence = {
        "authentication_type": plain(ident.get("authentication_type") or "", 40) or None,
        "username": plain(ident.get("username") or ident.get("user_name") or "", 120) or None,
        "roles": roles, "api_key_name": plain(api_key.get("name") or "", 120) or None,
        "realm": plain(realm.get("name") or "", 80) or None, "flavour": flavour,
    }
    d9 = _d9_identity(ident, flavour)
    if d9:
        return _check("C3", group, "fail", d9,
                      remediation=D9_IDENTITY_REMEDIATION.format(key=target.key_label),
                      evidence={**evidence, "d9": True}, calls=rec, duration_ms=timer.ms()), ident, flavour
    if flavour == "opensearch":
        role_words = ", ".join(quote(r) for r in roles) or "none"
        return _check("C3", group, "pass", f"Signed in as {quote(evidence['username'] or '')} with roles {role_words}.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms()), ident, flavour
    if str(ident.get("authentication_type") or "") == "api_key":
        return _check("C3", group, "pass",
                      f"An API key named {quote(evidence['api_key_name'] or '')}, created by "
                      f"{quote(evidence['username'] or '')}.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms()), ident, flavour
    return _check("C3", group, "warn",
                  f"The credential signs in as user {quote(evidence['username'] or '')}, not as an API key.",
                  remediation="Create an API key with only read access to the log indices.",
                  evidence=evidence, calls=rec, duration_ms=timer.ms()), ident, flavour


_UNKNOWN_PRIV_RE = None


def _unknown_privilege(exc: BaseException) -> str | None:
    import re

    global _UNKNOWN_PRIV_RE
    if _UNKNOWN_PRIV_RE is None:
        _UNKNOWN_PRIV_RE = re.compile(r"unknown (?:cluster|index) privilege \[([a-z_]+)\]")
    if _http_status(exc) not in (400, None):
        return None
    match = _UNKNOWN_PRIV_RE.search(str(exc))
    return match.group(1) if match else None


async def _privileges(runner: CallRunner, target: SourceTestTarget, patterns: list[str],
                      ident: Mapping[str, Any] | None, flavour: str) -> SourceTestCheck:
    group = "identity"
    timer = _Timer()
    rec: list[SourceTestCall] = []
    if flavour == "opensearch":
        roles = ", ".join(quote(r) for r in ((ident or {}).get("roles") or [])) or "none"
        return _check("C4", group, "info", f"OpenSearch cannot report a key's own privileges. Roles: {roles}.",
                      duration_ms=timer.ms())
    cluster = ["monitor", *D9_CLUSTER_PRIVILEGES]
    index_privs = ["read", "view_index_metadata", *D9_INDEX_PRIVILEGES]
    unknown: list[str] = []
    resp: Any = None
    for _attempt in range(4):
        body = {"cluster": cluster, "index": [{"names": patterns, "privileges": index_privs}]}
        try:
            resp = await runner.run(
                rec, label="privileges", method="GET", path="/_security/user/_has_privileges", body=body,
                fn=lambda c=list(cluster), i=list(index_privs): target.client.has_privileges_logs(
                    c, [{"names": patterns, "privileges": i}]))
            break
        except Exception as exc:  # noqa: BLE001
            name = _unknown_privilege(exc) if not isinstance(exc, (DeadlineReached, CallTimedOut)) else None
            if name and len(unknown) < 3:
                unknown.append(name)
                cluster = [p for p in cluster if p != name]
                index_privs = [p for p in index_privs if p != name]
                continue
            if isinstance(exc, (DeadlineReached, CallTimedOut)):
                return _failure_check("C4", group, exc, source_type=target.source_type, calls=rec, timer=timer)
            kind, sentence = classify_error(exc, source_type=target.source_type)
            if kind == "forbidden":
                return _check("C4", group, "warn",
                              "This key may not check its own privileges, so its access is not proven.",
                              remediation="Agentic SOC refuses a key only on positive evidence; check the key's "
                                          "role descriptors by hand.",
                              calls=rec, duration_ms=timer.ms())
            return _check("C4", group, "fail", sentence, calls=rec, evidence={"error_kind": kind},
                          duration_ms=timer.ms())
    if resp is None:
        return _check("C4", group, "skipped", NOT_RUN_CLIENT, calls=rec, duration_ms=timer.ms())
    cl = {str(k): bool(v) for k, v in ((resp.get("cluster") or {}) if isinstance(resp, Mapping) else {}).items()}
    ix = {str(p): {str(k): bool(v) for k, v in (privs or {}).items()}
          for p, privs in ((resp.get("index") or {}) if isinstance(resp, Mapping) else {}).items()}
    evidence = {"cluster": cl, "index": ix, "unknown": unknown[:10],
                "notes": [f"The cluster does not know the privilege {quote(n)}, so it was not checked."
                          for n in unknown]}
    deployment = target.connection.key_origin == "deployment"
    for pattern, privs in ix.items():
        for priv in D9_INDEX_PRIVILEGES:
            if privs.get(priv):
                verb = "write to" if priv in _WRITE_WORDS else ("delete from" if priv in _DELETE_WORDS else "manage")
                return _check("C4", group, "fail", f"This key can {verb} {quote(pattern)} ({quote(priv)}).",
                              remediation=DEPLOYMENT_KEY_FIX if deployment else D9_REMEDIATION,
                              evidence={**evidence, "d9": True}, calls=rec, duration_ms=timer.ms())
    for priv in D9_CLUSTER_PRIVILEGES:
        if cl.get(priv):
            return _check("C4", group, "fail", f"This key can administer the cluster ({quote(priv)}).",
                          remediation=DEPLOYMENT_KEY_FIX if deployment else D9_REMEDIATION,
                          evidence={**evidence, "d9": True}, calls=rec, duration_ms=timer.ms())
    for pattern, privs in ix.items():
        if not privs.get("read", False):
            return _check("C4", group, "fail", f"The key cannot read {quote(pattern)}.",
                          remediation=f"Grant read on {quote(pattern)} to the key.",
                          evidence=evidence, calls=rec, duration_ms=timer.ms())
    for pattern, privs in ix.items():
        if not privs.get("view_index_metadata", False):
            return _check("C4", group, "warn",
                          f"The key cannot read index metadata on {quote(pattern)}, so the index and field "
                          "checks are limited.",
                          remediation="Add view_index_metadata to the key's index privileges.",
                          evidence=evidence, calls=rec, duration_ms=timer.ms())
    if cl.get("monitor"):
        return _check("C4", group, "warn",
                      "The key also has cluster monitor. Agentic SOC does not need it; it is harmless.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    return _check("C4", group, "pass",
                  "Read only: the key can read every feed pattern and cannot write, delete or manage anything.",
                  evidence=evidence, calls=rec, duration_ms=timer.ms())


async def _cluster_info(runner: CallRunner, target: SourceTestTarget) -> SourceTestCheck:
    group = "identity"
    timer = _Timer()
    rec: list[SourceTestCall] = []
    try:
        info = await runner.run(rec, label="cluster info", method="GET", path="/", body=None,
                                fn=lambda: target.client.info_logs())
    except Exception as exc:  # noqa: BLE001
        if isinstance(exc, (DeadlineReached, CallTimedOut)):
            return _failure_check("C5", group, exc, source_type=target.source_type, calls=rec, timer=timer)
        kind, sentence = classify_error(exc, source_type=target.source_type)
        if kind == "forbidden":
            return _check("C5", group, "not_permitted",
                          "The version is not visible to a read-only key. That is expected.",
                          calls=rec, duration_ms=timer.ms())
        return _check("C5", group, "fail", sentence, calls=rec, evidence={"error_kind": kind},
                      duration_ms=timer.ms())
    if info is None:
        return _check("C5", group, "skipped", NOT_RUN_CLIENT, duration_ms=timer.ms())
    version = (info.get("version") or {}) if isinstance(info, Mapping) else {}
    number = plain(version.get("number") or "", 40)
    distribution = plain(version.get("distribution") or "elasticsearch", 40)
    name = plain(info.get("cluster_name") or "", 120)
    product = "OpenSearch" if distribution == "opensearch" else "Elasticsearch"
    evidence = {"distribution": distribution, "version": number or None, "cluster_name": name or None}
    try:
        major = int(number.split(".")[0])
    except (ValueError, IndexError):
        major = None
    if product == "Elasticsearch" and major is not None and major < 8:
        return _check("C5", group, "warn",
                      f"{product} {number} is older than the versions Agentic SOC is tested against.",
                      remediation="Reads may behave differently; plan an upgrade.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    return _check("C5", group, "pass", f"{product} {number or 'unknown'}, cluster {quote(name)}.",
                  evidence=evidence, calls=rec, duration_ms=timer.ms())


async def run_identity(target: SourceTestTarget, feeds: list[FeedUnderTest], *,
                       only: str | None = None, deadline_s: float | None = None) -> GroupOutcome:
    group = "identity"
    runner = CallRunner(deadline_s if deadline_s is not None else GROUP_DEADLINE_S[group])
    c3, ident, flavour = await _identity(runner, target)
    checks = [c3]
    stop = c3.status == "fail"
    if stop:
        kind = (c3.evidence or {}).get("error_kind")
        if (c3.evidence or {}).get("d9"):
            reason = STOP_D9
        elif kind == "not_elasticsearch":
            reason = STOP_BACKEND
        elif kind in ("timeout", "refused", "dns", "other") or (c3.evidence or {}).get("error_kind") in ("tls_untrusted",):
            reason = STOP_CONNECTION
        else:
            reason = STOP_KEY
        checks += _skip_rest(group, ("C4", "C5"), NOT_RUN_KEY)
        if only:
            checks = [c for c in checks if c.id == only]
        return GroupOutcome(checks=checks, stop=True, stop_reason=reason,
                            deadline_hit=runner.deadline_hit, latency=runner.latency)
    patterns = [f.pattern for f in feeds if f.pattern] or ["*"]
    if only in (None, "C4"):
        c4 = await _privileges(runner, target, patterns, ident, flavour)
    else:
        c4 = None
    if only in (None, "C5"):
        c5 = await _cluster_info(runner, target)
    else:
        c5 = None
    checks += [c for c in (c4, c5) if c is not None]
    d9 = c4 is not None and c4.status == "fail" and bool((c4.evidence or {}).get("d9"))
    if only:
        checks = [c for c in checks if c.id == only]
    return GroupOutcome(checks=checks, stop=d9, stop_reason=STOP_D9 if d9 else None,
                        deadline_hit=runner.deadline_hit, latency=runner.latency)


# --------------------------------------------------------------------------- #
# Shared read helpers
# --------------------------------------------------------------------------- #
MAPPINGS: tuple[tuple[str, str], ...] = (
    ("time_field", "time"), ("source_ip_field", "source IP"), ("user_field", "user"),
    ("host_field", "host"), ("rule_field", "rule"), ("rule_name_field", "rule name"),
    ("severity_field", "severity"), ("message_field", "message"),
)
MAPPING_CONSEQUENCE: dict[str, str] = {
    "user_field": "Events without it correlate by host.",
    "source_ip_field": "Events without it are not searched by address.",
    "host_field": "Events without it correlate by user or rule.",
    "rule_field": "Events without it share one rule bucket.",
    "severity_field": "Events without it read as Informational.",
}
_CANDIDATE_HINTS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    # mapping key: (families, name hints)
    "time_field": (("date",), ("time", "date", "created", "ingested")),
    "source_ip_field": (("ip",), ("ip",)),
    "user_field": (("keyword", "text"), ("user",)),
    "host_field": (("keyword", "text"), ("host",)),
    "rule_field": (("keyword",), ("rule", "signature", "module")),
    "rule_name_field": (("keyword", "text"), ("rule", "name", "signature")),
    "severity_field": (("number",), ("severity", "level", "risk", "priority")),
    "message_field": (("text", "keyword"), ("message", "msg", "description")),
}


def _mapping_path(prefs: Preferences, key: str) -> str:
    return str(getattr(prefs, key, "") or "")


def _window_clause(tf: str, frm: int, to: int) -> dict[str, Any]:
    return {"range": {tf: {"gte": int(frm), "lte": int(to), "format": "epoch_millis"}}}


def _feed_query(feed: FeedUnderTest, *extra: dict[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {"query": {"bool": {"filter": [c for c in extra if c]}}}
    if feed.feed is not None:
        from ..connectors.elastic import ElasticConnector

        ElasticConnector._apply_feed_query(body, feed.feed)
    return body["query"]


def _bucket(resp: Any, *path: str) -> Any:
    node: Any = (resp or {}).get("aggregations") if isinstance(resp, Mapping) else None
    for key in path:
        if not isinstance(node, Mapping):
            return None
        node = node.get(key)
    return node


def _filter_count(resp: Any, agg: str, key: str) -> int:
    node = _bucket(resp, agg, "buckets", key)
    try:
        return int((node or {}).get("doc_count") or 0)
    except (TypeError, ValueError, AttributeError):
        return 0


def _agg_value(node: Any) -> float | None:
    if not isinstance(node, Mapping):
        return None
    value = node.get("value")
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _caps_of(resp: Any) -> dict[str, Any]:
    from ..connectors.entity_fields import parse_field_caps

    return parse_field_caps(resp or {})


def _agg_path(caps: Mapping[str, Any] | None, path: str) -> str | None:
    """A path a ``terms`` aggregation may read (the field, else its keyword twin)."""
    if not caps or not path:
        return None
    cap = caps.get(path)
    if cap is not None and cap.family in ("keyword", "ip", "number", "boolean", "date") and cap.aggregatable:
        return path
    twin = caps.get(f"{path}.keyword")
    if twin is not None and twin.family == "keyword":
        return f"{path}.keyword"
    return None


def _date_indices(resp: Any, path: str) -> tuple[list[str], list[str], int, str]:
    """``(indices where path is a date, its non-date types, indices total, family)``."""
    fields = (resp or {}).get("fields") if isinstance(resp, Mapping) else None
    all_indices = [str(i) for i in ((resp or {}).get("indices") or [])] if isinstance(resp, Mapping) else []
    entry = (fields or {}).get(path) if isinstance(fields, Mapping) else None
    if not isinstance(entry, Mapping):
        return [], [], len(all_indices), "absent"
    real = {t: v for t, v in entry.items() if t not in ("unmapped", "object", "nested")}
    dated: list[str] = []
    others: list[str] = []
    for type_name, info in real.items():
        held = list((info or {}).get("indices") or []) if isinstance(info, Mapping) else []
        if type_name in ("date", "date_nanos"):
            dated.extend(held or ([] if len(real) > 1 or "unmapped" in entry else all_indices))
        else:
            others.append(type_name)
    if not real:
        return [], [], len(all_indices), "absent"
    family = "date" if dated and not others else ("mixed" if dated else (others[0] if len(others) == 1 else "mixed"))
    return sorted(set(dated)), sorted(set(others)), len(all_indices), family


def _strip_date_suffix(name: str) -> str | None:
    import re

    for pattern in (r"-\d{4}\.\d{2}\.\d{2}$", r"-\d{4}\.\d{2}$", r"-\d{6}$"):
        if re.search(pattern, name):
            return re.sub(pattern, "-*", name)
    return None


# --------------------------------------------------------------------------- #
# indices: C11, C7, C6, C12, C13
# --------------------------------------------------------------------------- #
@dataclass
class _IndicesState:
    caps_resp: Any = None
    caps: dict[str, Any] | None = None
    caps_status: str = "unknown"   # ok | not_permitted | failed | none
    tf_dates: dict[str, bool] = field(default_factory=dict)  # tf -> a date somewhere


async def _read_caps(runner: CallRunner, target: SourceTestTarget, patterns: str,
                     fields: list[str] | None, rec: list[SourceTestCall], *,
                     include_unmapped: bool = False) -> Any:
    reader = target.client.field_caps_logs

    async def call() -> Any:
        if include_unmapped:
            try:
                return await reader(patterns, fields, include_unmapped=True)
            except TypeError:
                return await reader(patterns, fields)
        return await reader(patterns, fields)

    path = f"/{patterns}/_field_caps?fields={','.join(fields) if fields else '*'}"
    if include_unmapped:
        path += "&include_unmapped=true"
    return await runner.run(rec, label="field capabilities", method="GET", path=path, body=None, fn=call)


def _c11(resp: Any, feeds: list[FeedUnderTest]) -> SourceTestCheck:
    caps = _caps_of(resp)
    by_family: dict[str, int] = {}
    conflicts: list[dict[str, Any]] = []
    for path, cap in caps.items():
        fam = cap.family if cap.family in ("keyword", "text", "ip", "number", "date") else "other"
        if cap.family == "mixed":
            conflicts.append({"path": plain(path, 200), "types": sorted(cap.types)})
            fam = "other"
        by_family[fam] = by_family.get(fam, 0) + 1
    mapped = {_mapping_path(f.prefs, key) for f in feeds for key, _m in MAPPINGS}
    mapped.discard("")
    mapped_conflicts = [c for c in conflicts if c["path"] in mapped]
    text_only = [p for p in sorted(mapped) if p in caps and caps[p].family == "text"
                 and f"{p}.keyword" not in caps and not p.endswith("message") and p != "message"]
    evidence = {"total": len(caps), "by_family": by_family, "conflicts": conflicts[:50],
                "conflicts_more": max(0, len(conflicts) - 50), "mapped_conflicts": len(mapped_conflicts),
                "text_only_mapped": [plain(p, 200) for p in text_only[:20]]}
    counts = (f"{fmt_n(len(caps))} fields: {fmt_n(by_family.get('keyword', 0))} keyword, "
              f"{fmt_n(by_family.get('text', 0))} text, {fmt_n(by_family.get('ip', 0))} ip, "
              f"{fmt_n(by_family.get('number', 0))} number, {fmt_n(by_family.get('date', 0))} date, "
              f"{fmt_n(by_family.get('other', 0))} other.")
    if mapped_conflicts:
        first = mapped_conflicts[0]
        return _check("C11", "indices", "warn",
                      f"{quote(first['path'])} has conflicting types: {', '.join(quote(t) for t in first['types'])}.",
                      remediation=(f"Searches on {quote(first['path'])} skip the indices where it has another "
                                   "type. Fix the index template, then roll the index over."),
                      evidence=evidence)
    if text_only:
        return _check("C11", "indices", "warn", f"{quote(text_only[0])} is text only, so exact matching is approximate.",
                      remediation="Map it as keyword, or add a .keyword subfield.", evidence=evidence)
    if conflicts:
        return _check("C11", "indices", "info",
                      f"{counts} {fmt_n(len(conflicts))} other fields have conflicting types.", evidence=evidence)
    return _check("C11", "indices", "pass", f"{counts} No conflicts on mapped fields.", evidence=evidence)


def _c7(tf: str, tf_resp: Any, caps_resp: Any, caps: Mapping[str, Any] | None) -> tuple[SourceTestCheck, bool]:
    """C7 and whether the time field is a date in at least one matched index."""
    dated, others, total, family = _date_indices(tf_resp, tf)
    date_fields: list[dict[str, Any]] = []
    for path, cap in (caps or {}).items():
        if cap.family == "date" or "date" in cap.types:
            held, _o, all_total, _f = _date_indices(caps_resp, path)
            date_fields.append({"path": plain(path, 200), "types": sorted(cap.types),
                                "indices_with": len(held) or all_total})
    date_fields.sort(key=lambda d: (-int(d["indices_with"]), d["path"]))
    evidence = {"configured": plain(tf, 200), "family": family, "indices_with": len(dated),
                "indices_total": total, "date_fields": date_fields[:20]}
    fixes = [SourceTestFix(kind="set_time_field", value=d["path"],
                           label=f"Use {quote(d['path'])} as the time field")
             for d in date_fields if d["path"] != tf][:3]
    choices = ", ".join(f"{quote(d['path'])} ({d['indices_with']} of {total})" for d in date_fields[:3])
    remediation = f"Choose a time field. Date fields here: {choices}." if choices else \
        "Choose a time field that every index maps as a date."
    if total and dated and len(dated) >= total:
        where = "the matched index" if total == 1 else f"all {fmt_n(total)} matched indices"
        return _check("C7", "indices", "pass", f"{quote(tf)} is a date in {where}.",
                      evidence=evidence), True
    if dated:
        return _check("C7", "indices", "warn",
                      f"{quote(tf)} is a date in {fmt_n(len(dated))} of {plural(total, 'matched index', 'matched indices')}.",
                      remediation=("The others are not read in time order. Choose a time field every index "
                                   "has, or narrow the pattern."), evidence=evidence, fixes=fixes), True
    if family == "absent" or not others:
        if total == 0:
            return _check("C7", "indices", "info",
                          f"No index matches yet, so {quote(tf)} cannot be checked.", evidence=evidence), True
        return _check("C7", "indices", "fail", f"{quote(tf)} is not in any matched index.",
                      remediation=remediation, evidence=evidence, fixes=fixes), False
    return _check("C7", "indices", "fail", f"{quote(tf)} is {quote(others[0])}, not a date.",
                  remediation=remediation, evidence=evidence, fixes=fixes), False


async def run_indices(target: SourceTestTarget, feeds: list[FeedUnderTest], *, only: str | None = None,
                      window: str = "24h") -> GroupOutcome:
    group = "indices"
    runner = CallRunner(GROUP_DEADLINE_S[group])
    want = (lambda cid: only is None or cid == only)
    patterns = ",".join(dict.fromkeys(f.pattern for f in feeds if f.pattern)) or "*"
    st = _IndicesState()
    out: dict[str, SourceTestCheck] = {}
    suggestions = SourceTestSuggestions()

    # ---- C11 (prerequisite of C7, C12, C13) ----
    if want("C11") or want("C12") or want("C13") or want("C7"):
        timer = _Timer()
        rec: list[SourceTestCall] = []
        try:
            st.caps_resp = await _read_caps(runner, target, patterns, None, rec)
            if st.caps_resp is None:
                st.caps_status = "none"
                out["C11"] = _check("C11", group, "skipped", NOT_RUN_CLIENT, calls=rec, duration_ms=timer.ms())
            else:
                st.caps_status = "ok"
                st.caps = _caps_of(st.caps_resp)
                c11 = _c11(st.caps_resp, feeds)
                c11.calls = rec
                c11.duration_ms = timer.ms()
                out["C11"] = c11
        except Exception as exc:  # noqa: BLE001
            failed = _failure_check("C11", group, exc, source_type=target.source_type, calls=rec, timer=timer)
            if failed.status == "not_permitted":
                st.caps_status = "not_permitted"
                failed.summary = NOT_VISIBLE_FIELDS
                failed.remediation = "Add view_index_metadata."
            else:
                st.caps_status = "failed"
            out["C11"] = failed

    # ---- C7 ----
    tfs = list(dict.fromkeys(f.time_field for f in feeds))
    for tf in tfs:
        st.tf_dates[tf] = True
    if want("C7") or want("C6") or want("C13"):
        timer = _Timer()
        rec = []
        if st.caps_status == "not_permitted":
            out["C7"] = _check("C7", group, "not_permitted", NOT_VISIBLE_FIELDS)
        else:
            try:
                tf_resp = await _read_caps(runner, target, patterns, tfs, rec, include_unmapped=True)
                if tf_resp is None:
                    out["C7"] = _check("C7", group, "skipped", NOT_RUN_CLIENT, calls=rec, duration_ms=timer.ms())
                else:
                    worst: SourceTestCheck | None = None
                    for tf in tfs:
                        c7, is_date = _c7(tf, tf_resp, st.caps_resp, st.caps)
                        st.tf_dates[tf] = is_date
                        if worst is None or _rank(c7.status) > _rank(worst.status):
                            worst = c7
                    assert worst is not None
                    worst.calls = rec
                    worst.duration_ms = timer.ms()
                    out["C7"] = worst
                    if worst.fixes:
                        suggestions.time_field = str(worst.fixes[0].value)
            except Exception as exc:  # noqa: BLE001
                out["C7"] = _failure_check("C7", group, exc, source_type=target.source_type, calls=rec, timer=timer)
                if out["C7"].status == "not_permitted":
                    out["C7"].summary = NOT_VISIBLE_FIELDS

    # ---- C6 and C13 (one combined search per feed) ----
    stop = False
    if want("C6") or want("C13"):
        c6, c13, stop, pattern_suggestions = await _c6_c13(runner, target, feeds, st, window=window,
                                                            want_c13=want("C13"))
        if want("C6"):
            out["C6"] = c6
        if want("C13"):
            out["C13"] = c13
        suggestions.patterns = pattern_suggestions
        for fix in c13.fixes:
            if fix.kind == "set_mapping" and fix.field and fix.field not in suggestions.mappings:
                suggestions.mappings[fix.field] = str(fix.value)
            if fix.kind == "set_severity_scale":
                suggestions.severity_scale_max = float(fix.value)
        # C7's data stream note (the data stream's own time field differs).
        streams = (c6.evidence or {}).get("data_stream_fields") or {}
        c7 = out.get("C7")
        if c7 is not None and c7.status == "pass":
            for ds, ds_tf in streams.items():
                if ds_tf and ds_tf not in tfs:
                    c7.status = "warn"
                    c7.summary = f"Data stream {quote(ds)} keeps its time in {quote(ds_tf)}."
                    c7.remediation = "Use the data stream's time field for this feed."
                    break

    # ---- C12 ----
    if want("C12"):
        out["C12"] = await _c12(runner, target, feeds, st, window=window)

    checks = [out[cid] for cid in GROUP_CHECKS[group] if cid in out and want(cid)]
    return GroupOutcome(checks=checks, stop=stop, stop_reason=STOP_PATTERNS if stop else None,
                        suggestions=suggestions, deadline_hit=runner.deadline_hit, latency=runner.latency)


_RANK = {"pass": 0, "info": 1, "skipped": 2, "not_permitted": 3, "warn": 4, "fail": 5}


def _rank(status: str) -> int:
    return _RANK.get(status, 0)


async def _c6_c13(runner: CallRunner, target: SourceTestTarget, feeds: list[FeedUnderTest],
                  st: _IndicesState, *, window: str, want_c13: bool
                  ) -> tuple[SourceTestCheck, SourceTestCheck, bool, list[str]]:
    group = "indices"
    timer = _Timer()
    rec6: list[SourceTestCall] = []
    now = to_millis(now_utc())
    frm = now - WINDOW_MS.get(window, DAY_MS)
    word = WINDOW_WORDS.get(window, "24 hours")
    feed_rows: list[dict[str, Any]] = []
    c13_rows: list[dict[str, Any]] = []
    statuses6: list[tuple[str, str, str | None]] = []   # (status, summary, remediation)
    statuses13: list[tuple[str, str, str | None, list[SourceTestFix]]] = []
    no_match: list[FeedUnderTest] = []
    deadline = False
    index_owner: dict[str, list[str]] = {}
    stream_fields: dict[str, str] = {}
    resolve_permitted = True
    for feed in feeds:
        tf = feed.time_field
        is_date = st.tf_dates.get(tf, True)
        resolved: Any = None
        try:
            resolved = await runner.run(rec6, label="index resolution", method="GET",
                                        path=f"/_resolve/index/{feed.pattern}?expand_wildcards=all", body=None,
                                        fn=lambda p=feed.pattern: target.client.resolve_index_logs(p))
        except (DeadlineReached, CallTimedOut):
            deadline = True
            break
        except Exception as exc:  # noqa: BLE001
            kind, _sentence = classify_error(exc, source_type=target.source_type)
            if kind == "forbidden":
                resolve_permitted = False
                resolved = None
            else:
                resolved = None
        # The combined search.
        clauses = [_window_clause(tf, frm, now)] if is_date else []
        aggs: dict[str, Any] = {"all": {"filters": {"filters": {"all": {"match_all": {}}}}},
                                "idx": {"terms": {"field": "_index", "size": MAX_INDICES}}}
        if is_date:
            aggs["idx"]["aggs"] = {"oldest": {"min": {"field": tf}}, "newest": {"max": {"field": tf}}}
        mapping_paths: list[tuple[str, str, str]] = []
        if want_c13:
            present: dict[str, Any] = {}
            for key, meaning in MAPPINGS:
                path = _mapping_path(feed.prefs, key)
                if not path:
                    continue
                mapping_paths.append((key, meaning, path))
                present[key] = {"exists": {"field": path}}
                agg = _agg_path(st.caps, path)
                if agg and key not in ("time_field", "message_field"):
                    aggs[f"top_{key}"] = {"terms": {"field": agg, "size": 5}}
            if present:
                aggs["present"] = {"filters": {"filters": present}}
            sev = _mapping_path(feed.prefs, "severity_field")
            if sev and st.caps and sev in st.caps and st.caps[sev].family == "number":
                aggs["sev_max"] = {"max": {"field": sev}}
        body = {"size": 0, "track_total_hits": False, "timeout": BODY_TIMEOUT,
                "query": _feed_query(feed, *clauses), "aggs": aggs}
        resp: Any = None
        try:
            resp = await runner.run(rec6, label=f"search on {quote(feed.pattern)}", method="POST",
                                    path=f"/{feed.pattern}/_search", body=body,
                                    fn=lambda p=feed.pattern, b=body: target.client.search_logs(p, b))
        except (DeadlineReached, CallTimedOut):
            deadline = True
            break
        except Exception as exc:  # noqa: BLE001
            kind, sentence = classify_error(exc, source_type=target.source_type)
            if kind == "not_found":
                resp = {}
            else:
                statuses6.append(("fail", sentence, None))
                feed_rows.append({"feed_id": feed.feed_id, "pattern": plain(feed.pattern, 256), "error_kind": kind})
                continue
        total = _filter_count(resp, "all", "all")
        idx_buckets = (_bucket(resp, "idx", "buckets") or []) if resp else []
        per_index: dict[str, dict[str, Any]] = {}
        for b in idx_buckets:
            name = str(b.get("key"))
            per_index[name] = {"name": plain(name, 256), "state": "open", "data_stream": None,
                               "events": int(b.get("doc_count") or 0),
                               "oldest": _iso(_agg_value(b.get("oldest"))),
                               "newest": _iso(_agg_value(b.get("newest")))}
        open_n = closed_n = hidden_n = 0
        streams: set[str] = set()
        aliases: list[str] = []
        if isinstance(resolved, Mapping):
            for row in resolved.get("indices") or []:
                name = str(row.get("name"))
                attrs = [str(a) for a in row.get("attributes") or []]
                entry = per_index.setdefault(name, {"name": plain(name, 256), "events": 0,
                                                     "oldest": None, "newest": None})
                entry["state"] = "closed" if "closed" in attrs else ("hidden" if "hidden" in attrs else "open")
                entry["data_stream"] = plain(row.get("data_stream"), 200) if row.get("data_stream") else None
                if "closed" in attrs:
                    closed_n += 1
                elif "hidden" in attrs:
                    hidden_n += 1
                else:
                    open_n += 1
                if row.get("data_stream"):
                    streams.add(str(row["data_stream"]))
            for ds in resolved.get("data_streams") or []:
                if ds.get("timestamp_field"):
                    stream_fields[plain(ds.get("name"), 200)] = str(ds["timestamp_field"])
            aliases = [plain(a.get("name"), 200) for a in resolved.get("aliases") or []][:20]
        else:
            open_n = len(per_index)
        for name in per_index:
            index_owner.setdefault(name, []).append(feed.label or feed.pattern)
        indices = sorted(per_index.values(), key=lambda r: r["name"])
        matched_any = bool(indices) or (isinstance(resolved, Mapping) and bool(resolved.get("aliases")))
        feed_rows.append({"feed_id": feed.feed_id, "pattern": plain(feed.pattern, 256),
                          "indices": indices[:MAX_INDICES], "more": max(0, len(indices) - MAX_INDICES),
                          "data_streams": len(streams), "aliases": aliases, "events": total})
        if not matched_any and resolved is not None:
            no_match.append(feed)
            statuses6.append(("fail", f"No index matches {quote(feed.pattern)}.", None))
        elif not matched_any and not resolve_permitted:
            statuses6.append(("warn", f"{quote(feed.pattern)} holds no events in the last {word}. "
                                      "Index details need view_index_metadata.", None))
        elif closed_n and closed_n == len(indices):
            statuses6.append(("warn", f"{plural(closed_n, 'matched index', 'matched indices')} closed and not "
                                      "read.", None))
        elif hidden_n and not open_n:
            statuses6.append(("warn", f"{quote(feed.pattern)} matches only hidden indices, which the poller "
                                      "does not read.", None))
        elif is_date and total == 0 and indices:
            statuses6.append(("warn", f"{quote(feed.pattern)} matches {plural(len(indices), 'index', 'indices')}, "
                                      f"but none has an event in the last {word}.", None))
        elif closed_n:
            statuses6.append(("warn", f"{plural(closed_n, 'matched index', 'matched indices')} closed and not "
                                      "read.", None))
        else:
            ds_words = f" ({plural(len(streams), 'data stream')})" if streams else ""
            tail = f"; {plural(total, 'event')} in the last {word}." if is_date else \
                f"; {plural(total, 'event')} (the time field is not a date, so no window applies)."
            statuses6.append(("pass", f"{quote(feed.pattern)} matches "
                                      f"{plural(open_n or len(indices), 'open index', 'open indices')}{ds_words}{tail}",
                              None))
        if want_c13:
            c13_rows.append(_c13_feed(feed, resp, total, mapping_paths, st, target))
    # Overlap between feeds.
    overlaps = [(names, idx) for idx, names in index_owner.items() if len(names) > 1]
    if overlaps and statuses6 and all(s[0] == "pass" for s in statuses6):
        names, idx = overlaps[0]
        statuses6.append(("warn", f"Feeds {quote(names[0])} and {quote(names[1])} both match {quote(idx)}. "
                                  "The more specific feed reads it.", None))
    # Suggestions for a pattern that matches nothing.
    pattern_suggestions: list[str] = []
    visible: list[str] = []
    if no_match and not deadline:
        try:
            seen = await runner.run(rec6, label="index resolution", method="GET",
                                    path="/_resolve/index/*?expand_wildcards=all", body=None,
                                    fn=lambda: target.client.resolve_index_logs("*"))
            for row in (seen or {}).get("indices") or []:
                attrs = [str(a) for a in row.get("attributes") or []]
                if "closed" in attrs or "hidden" in attrs:
                    continue
                visible.append(str(row.get("name")))
        except Exception:  # noqa: BLE001
            visible = []
        for name in visible:
            cand = _strip_date_suffix(name) or name
            if cand not in pattern_suggestions:
                pattern_suggestions.append(cand)
            if len(pattern_suggestions) >= 3:
                break
    if deadline and not statuses6:
        c6 = _check("C6", group, "skipped", NOT_RUN_DEADLINE, calls=rec6, duration_ms=timer.ms())
    else:
        worst = max(statuses6, key=lambda s: _rank(s[0])) if statuses6 else ("info", "No feed to test.", None)
        remediation = worst[2]
        fixes: list[SourceTestFix] = []
        if worst[0] == "fail" and no_match:
            remediation = "Check the pattern. A data stream may be created by its first event."
            if visible:
                remediation += " Indices this key can see: " + ", ".join(quote(v) for v in visible[:5]) + "."
            fixes = [SourceTestFix(kind="set_pattern", feed_id=no_match[0].feed_id, value=p,
                                   label=f"Use the pattern {quote(p)}") for p in pattern_suggestions[:3]]
        elif worst[0] == "warn" and "closed" in worst[1]:
            remediation = "Open the indices, or narrow the pattern to the open ones."
        elif worst[0] == "warn" and "hidden" in worst[1]:
            remediation = "Name the hidden indices in the pattern, or read the data stream that writes them."
        elif worst[0] == "warn" and "none has an event" in worst[1]:
            remediation = "Check that the shipper still writes to these indices, or widen the window."
        if not resolve_permitted and worst[0] == "pass":
            remediation = "Index details need view_index_metadata."
        status = worst[0]
        if deadline and status == "pass":
            status = "warn"
        c6 = _check("C6", group, status, worst[1], remediation=remediation,
                    evidence={"feeds": feed_rows, "data_stream_fields": stream_fields}, calls=rec6,
                    fixes=fixes, duration_ms=timer.ms())
    if want_c13:
        if st.caps_status == "not_permitted":
            c13 = _check("C13", group, "not_permitted", NOT_VISIBLE_FIELDS)
        elif not c13_rows:
            c13 = _check("C13", group, "skipped", NOT_RUN_DEADLINE if deadline else f"Not run: no index matches "
                         f"{quote(feeds[0].pattern) if feeds else quote('')}.")
        else:
            worst13 = max(c13_rows, key=lambda r: _rank(r["status"]))
            all_fixes = [fx for r in c13_rows for fx in r["fixes"]][:6]
            c13 = _check("C13", group, worst13["status"], worst13["summary"], remediation=worst13["remediation"],
                         evidence={"feeds": [{"feed_id": r["feed_id"], "fields": r["fields"]} for r in c13_rows]},
                         fixes=all_fixes, duration_ms=timer.ms())
    else:
        c13 = _check("C13", group, "skipped", "Not run.")
    return c6, c13, bool(no_match) and len(no_match) == len(feeds), pattern_suggestions


def _c13_feed(feed: FeedUnderTest, resp: Any, total: int, mapping_paths: list[tuple[str, str, str]],
              st: _IndicesState, target: SourceTestTarget) -> dict[str, Any]:
    label = feed.pattern if not feed.feed_id else (feed.label or feed.pattern)
    rows: list[dict[str, Any]] = []
    findings: list[tuple[str, str, str | None, list[SourceTestFix]]] = []
    caps = st.caps or {}
    for key, meaning, path in mapping_paths:
        count = _filter_count(resp, "present", key)
        cap = caps.get(path)
        pct = _pct(count, total) if total else None
        top_node = _bucket(resp, f"top_{key}", "buckets") or []
        top = [{"value": plain(b.get("key"), MAX_FIELD_VALUE_CHARS), "count": int(b.get("doc_count") or 0)}
               for b in top_node[:5]]
        row: dict[str, Any] = {"mapping": key, "path": plain(path, 200), "exists": bool(cap is not None or count),
                               "family": cap.family if cap is not None else None, "populated_pct": pct,
                               "top": top, "max": None}
        if key == "severity_field":
            row["max"] = _agg_value(_bucket(resp, "sev_max"))
        rows.append(row)
        if total == 0:
            continue
        if count == 0 and cap is None:
            families, hints = _CANDIDATE_HINTS.get(key, ((), ()))
            cands = [p for p, c in caps.items() if c.family in families and any(h in p.lower() for h in hints)
                     and p != path][:3]
            fixes = [SourceTestFix(kind="set_mapping", feed_id=feed.feed_id or None, field=key, value=p,
                                   label=f"Use {quote(p)} as the {meaning} field") for p in cands]
            cand_text = (" Candidates: " + ", ".join(quote(c) for c in cands) + ".") if cands else ""
            findings.append(("warn" if key == "message_field" else "fail", f"{quote(path)} is not in this data.",
                             f"Choose the field that holds the {meaning}.{cand_text}", fixes))
            continue
        if pct is not None and pct < 5:
            findings.append(("warn", f"{quote(path)} is almost never set ({pct}%) in {quote(label)}.",
                             MAPPING_CONSEQUENCE.get(key), []))
        elif pct is not None and pct < 80:
            findings.append(("warn", f"{quote(path)} is set on {pct}% of events in {quote(label)}.",
                             MAPPING_CONSEQUENCE.get(key), []))
        if key == "severity_field" and row["max"] is not None:
            declared = float(target.severity_scale_max or DEFAULT_SEVERITY_SCALE_MAX)
            top_value = float(row["max"])
            if top_value > declared:
                ladder = next((m for m in SCALE_LADDERS if m >= top_value), SCALE_LADDERS[-1])
                findings.append(("warn", f"{quote(path)} holds values up to {fmt_n(top_value)}. Declare a "
                                         f"severity ladder maximum of {fmt_n(ladder)}.",
                                 "Severity bands are read on the declared ladder.",
                                 [SourceTestFix(kind="set_severity_scale", value=float(ladder),
                                                label=f"Declare a severity ladder maximum of {fmt_n(ladder)}")]))
    if total == 0:
        return {"feed_id": feed.feed_id, "fields": rows, "status": "info", "fixes": [],
                "summary": f"No events in {quote(label)} to measure mapping coverage.", "remediation": None}
    if findings:
        worst = max(findings, key=lambda f: _rank(f[0]))
        return {"feed_id": feed.feed_id, "fields": rows, "status": worst[0], "summary": worst[1],
                "remediation": worst[2], "fixes": [fx for f in findings for fx in f[3]]}
    return {"feed_id": feed.feed_id, "fields": rows, "status": "pass", "fixes": [], "remediation": None,
            "summary": f"Every mapped field is set on 80% or more of events in {quote(label)}."}


ENTITY_KIND_WORDS = {"ip": "IP", "user": "user", "host": "host", "domain": "domain", "hash": "hash", "url": "URL"}
_PROBES = {"ip": "192.0.2.1", "user": "probe-user", "host": "probe-host", "domain": "example.org",
           "hash": "0" * 64, "url": "https://example.org/"}


async def _c12(runner: CallRunner, target: SourceTestTarget, feeds: list[FeedUnderTest],
               st: _IndicesState, *, window: str) -> SourceTestCheck:
    from ..connectors.entity_fields import ENTITY_KINDS, EntityMatch, entity_clause, entity_fields_for

    group = "indices"
    timer = _Timer()
    if st.caps_status == "not_permitted":
        return _check("C12", group, "not_permitted", NOT_VISIBLE_FIELDS)
    if not feeds:
        return _check("C12", group, "skipped", "Not run: no feed to test.")
    caps = st.caps if st.caps_status == "ok" else None
    prefs = feeds[0].prefs
    kinds: dict[str, list[dict[str, Any]]] = {}
    paths: list[str] = []
    for kind in ENTITY_KINDS:
        if target.connector is not None and hasattr(target.connector, "entity_fields"):
            fields = target.connector.entity_fields(prefs, kind)
        else:
            fields = entity_fields_for(kind, prefs=prefs, source_config=target.config)
        clause = entity_clause(fields, EntityMatch(kind=kind, value=_PROBES[kind]), caps)
        rows: list[dict[str, Any]] = []
        for item in clause.searched:
            cap = (caps or {}).get(item.path)
            rows.append({"label": item.label, "path": plain(item.path, 200),
                         "family": cap.family if cap is not None else None, "searchable": True,
                         "skip_reason": None, "populated_pct": None})
            if item.path not in paths:
                paths.append(item.path)
        for path, reason in clause.skipped:
            cap = (caps or {}).get(path)
            rows.append({"label": next((f.label for f in fields if f.path == path), ""),
                         "path": plain(path, 200), "family": cap.family if cap is not None else None,
                         "searchable": False, "skip_reason": reason, "populated_pct": None})
        kinds[kind] = rows
    # Populated share over the window: at most two searches of 20 paths.
    patterns = ",".join(dict.fromkeys(f.pattern for f in feeds if f.pattern)) or "*"
    tf = feeds[0].time_field
    now = to_millis(now_utc())
    frm = now - WINDOW_MS.get(window, DAY_MS)
    rec: list[SourceTestCall] = []
    counts: dict[str, int] = {}
    total = 0
    clauses = [_window_clause(tf, frm, now)] if st.tf_dates.get(tf, True) else []
    try:
        for chunk_start in range(0, min(len(paths), 40), 20):
            chunk = paths[chunk_start: chunk_start + 20]
            body = {"size": 0, "track_total_hits": False, "timeout": BODY_TIMEOUT,
                    "query": {"bool": {"filter": clauses}},
                    "aggs": {"all": {"filters": {"filters": {"all": {"match_all": {}}}}},
                             "present": {"filters": {"filters": {str(i): {"exists": {"field": p}}
                                                                 for i, p in enumerate(chunk)}}}}}
            resp = await runner.run(rec, label=f"search on {quote(patterns)}", method="POST",
                                    path=f"/{patterns}/_search", body=body,
                                    fn=lambda b=body: target.client.search_logs(patterns, b))
            total = _filter_count(resp, "all", "all")
            for i, p in enumerate(chunk):
                counts[p] = _filter_count(resp, "present", str(i))
    except Exception as exc:  # noqa: BLE001
        if isinstance(exc, (DeadlineReached, CallTimedOut)):
            return _failure_check("C12", group, exc, source_type=target.source_type, calls=rec, timer=timer)
        counts = {}
    for rows in kinds.values():
        for row in rows:
            if row["searchable"] and total:
                raw_path = next((p for p in paths if plain(p, 200) == row["path"]), row["path"])
                row["populated_pct"] = _pct(counts.get(raw_path, 0), total)
    evidence = {"kinds": kinds, "window_total": total}
    missing = [k for k in ("ip", "user", "host") if not any(r["searchable"] for r in kinds.get(k, []))]
    if missing:
        word = ENTITY_KIND_WORDS[missing[0]]
        return _check("C12", group, "warn", f"Chat cannot search {word} values in this source.",
                      remediation=f"Map a {word} field under Field mapping, or add it to the index template.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    if caps is not None and not any(r["family"] == "ip" for r in kinds.get("ip", [])):
        return _check("C12", group, "warn", "No ip-typed field, so a network such as 10.0.0.0/8 cannot be searched.",
                      remediation="Map the address fields as ip in the index template.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    if caps is not None and "related.ip" not in caps:
        return _check("C12", group, "warn",
                      "related.ip is absent, so an address held only in a related field is not found.",
                      remediation="Populate related.ip in the shipper or ingest pipeline.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    return _check("C12", group, "pass", "Chat can search IP, user and host values in this source.",
                  evidence=evidence, calls=rec, duration_ms=timer.ms())


# --------------------------------------------------------------------------- #
# data: C8, C24, C9, C10, C14, C15, C18, C22, C23
# --------------------------------------------------------------------------- #
def _scope_parts(prefs: Preferences) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """``(filter clauses, must_not clauses, described filters)`` of the scope filters."""
    from ..es.querybuilder import scope_filters, scope_must_not

    described: list[dict[str, Any]] = []
    if prefs.severity_threshold and prefs.severity_threshold > 0:
        described.append({"kind": "severity_threshold", "detail": f"{prefs.severity_field} >= {prefs.severity_threshold:g}"})
    if prefs.in_scope_rules:
        described.append({"kind": "in_scope_rules", "detail": f"{len(prefs.in_scope_rules)} rules in scope"})
    if prefs.excluded_rules:
        described.append({"kind": "excluded_rules", "detail": f"{len(prefs.excluded_rules)} rules excluded"})
    live = [r for r in prefs.suppression_rules if r.is_live()]
    if live:
        described.append({"kind": "suppression", "detail": f"{len(live)} live suppressions"})
    return scope_filters(prefs), scope_must_not(prefs), described


def _excluded_by(src: Mapping[str, Any], prefs: Preferences) -> str:
    """The first scope filter (C15's order) an excluded sample fails, else ``unknown``."""
    from ..utils import coerce_float

    if prefs.severity_threshold and prefs.severity_threshold > 0:
        sev = coerce_float(dotted_get(src, prefs.severity_field), None)  # type: ignore[arg-type]
        if sev is None or sev < float(prefs.severity_threshold):
            return "severity_threshold"
    rule = dotted_get(src, prefs.rule_field)
    rules = [str(r) for r in (rule if isinstance(rule, list) else [rule]) if r is not None]
    if prefs.in_scope_rules and not any(r in prefs.in_scope_rules for r in rules):
        return "in_scope_rules"
    if prefs.excluded_rules and any(r in prefs.excluded_rules for r in rules):
        return "excluded_rules"
    for sup in prefs.suppression_rules:
        if sup.is_live():
            value = dotted_get(src, sup.field)
            values = [str(v) for v in (value if isinstance(value, list) else [value]) if v is not None]
            if str(sup.value) in values:
                return "suppression"
    return "unknown"


def _hourly(buckets: Any, now: int) -> list[int]:
    """168 hourly counts, oldest first, zero-filled, ending with the current hour."""
    end = (now // HOUR_MS) * HOUR_MS
    start = end - 167 * HOUR_MS
    out = [0] * 168
    for b in buckets or []:
        try:
            key = int(float(b.get("key")))
        except (TypeError, ValueError):
            continue
        pos = (key - start) // HOUR_MS
        if 0 <= pos < 168:
            out[int(pos)] += int(b.get("doc_count") or 0)
    return out


def _median(values: list[int]) -> float:
    ordered = sorted(values)
    n = len(ordered)
    if not n:
        return 0.0
    mid = n // 2
    return float(ordered[mid]) if n % 2 else (ordered[mid - 1] + ordered[mid]) / 2.0


def _nearest_rank(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    rank = max(1, int(math.ceil(pct / 100.0 * len(ordered))))
    return float(ordered[min(rank, len(ordered)) - 1])


def _profile_body(feed: FeedUnderTest, *, now: int, window: str, host_path: str | None,
                  rule_paths: list[str], rule_card: str | None, scope: dict[str, Any] | None,
                  dated: bool) -> dict[str, Any]:
    tf = feed.time_field
    win_from = now - WINDOW_MS.get(window, DAY_MS)
    win_aggs: dict[str, Any] = {
        "kinds": {"terms": {"field": "event.kind", "size": 10}},
        "rules": {"filters": {"filters": {str(i): {"exists": {"field": p}} for i, p in enumerate(rule_paths)}}},
        "dataset": {"terms": {"field": "event.dataset", "size": 10}},
        "module": {"terms": {"field": "event.module", "size": 10}},
        "category": {"terms": {"field": "event.category", "size": 10}},
        "product": {"terms": {"field": "observer.product", "size": 10}},
    }
    if not rule_paths:
        win_aggs.pop("rules")
    if rule_card:
        win_aggs["rule_card"] = {"cardinality": {"field": rule_card}}
    if scope is not None:
        win_aggs["scope"] = {"filters": {"filters": {"pass": scope}}}
    aggs: dict[str, Any] = {}
    if dated:
        from ..es.querybuilder import future_dated_query

        # Integration ruling I3 (SEAM-2): C24 reads what polling holds back, so its filter
        # and its per-index buckets are the poll's own held-back count (FIX-D6): in-scope
        # events dated more than a minute after the test's time, per index.
        held = future_dated_query(feed.prefs, now + FUTURE_SLACK_MS)
        d7_aggs: dict[str, Any] = {"hourly": {"date_histogram": {"field": tf, "fixed_interval": "1h",
                                                                 "min_doc_count": 0}}}
        if host_path:
            d7_aggs["hosts"] = {"terms": {"field": host_path, "size": MAX_HOST_TERMS},
                                "aggs": {"first": {"min": {"field": tf}}, "last": {"max": {"field": tf}}}}
        aggs = {
            "newest": {"max": {"field": tf}}, "oldest": {"min": {"field": tf}},
            # Round 21 (FIX-D8): freshness from the newest event at or before the test's time,
            # and the events polling holds back (each index bucket's count is exact).
            "present": {"filter": {"range": {tf: {"lte": now, "format": "epoch_millis"}}},
                        "aggs": {"newest": {"max": {"field": tf}}}},
            "future": {"filter": held["query"], "aggs": held["aggs"]},
            "d7": {"filters": {"filters": {"d7": _window_clause(tf, now - 7 * DAY_MS, now)}}, "aggs": d7_aggs},
            "win": {"filters": {"filters": {"win": _window_clause(tf, win_from, now)}}, "aggs": win_aggs},
        }
    else:
        aggs = {"win": {"filters": {"filters": {"win": {"match_all": {}}}}, "aggs": win_aggs}}
    return {"size": 0, "track_total_hits": False, "timeout": BODY_TIMEOUT,
            "query": _feed_query(feed), "aggs": aggs}


@dataclass
class _DataFeed:
    feed: FeedUnderTest
    profile: Any = None
    error: tuple[str, str] | None = None
    lag: list[float] | None = None
    lag_error: tuple[str, str] | None = None
    samples: list[dict[str, Any]] | None = None
    sample_error: tuple[str, str] | None = None


async def run_data(target: SourceTestTarget, feeds: list[FeedUnderTest], options: Any, *,
                   only: str | None = None) -> GroupOutcome:
    group = "data"
    runner = CallRunner(GROUP_DEADLINE_S[group])
    want = (lambda cid: only is None or cid == only)
    window = str(getattr(options, "window", "24h") or "24h")
    now = to_millis(now_utc())
    timer = _Timer()
    patterns = ",".join(dict.fromkeys(f.pattern for f in feeds if f.pattern)) or "*"
    # Prerequisite: the field types the data checks need.
    pre_rec: list[SourceTestCall] = []
    wanted_fields: list[str] = []
    for f in feeds:
        for key in ("time_field", "host_field", "rule_field", "rule_name_field", "severity_field"):
            path = _mapping_path(f.prefs, key)
            for p in (path, f"{path}.keyword" if path and key != "time_field" else ""):
                if p and p not in wanted_fields:
                    wanted_fields.append(p)
    for extra in ("event.ingested", "event.kind"):
        if extra not in wanted_fields:
            wanted_fields.append(extra)
    caps: dict[str, Any] | None = None
    caps_resp: Any = None
    pre_error: tuple[str, str] | None = None
    try:
        caps_resp = await _read_caps(runner, target, patterns, wanted_fields, pre_rec, include_unmapped=True)
        caps = _caps_of(caps_resp) if caps_resp is not None else None
    except Exception as exc:  # noqa: BLE001
        if isinstance(exc, (DeadlineReached, CallTimedOut)):
            pre_error = ("deadline", NOT_RUN_DEADLINE)
        else:
            kind, sentence = classify_error(exc, source_type=target.source_type)
            if kind != "forbidden":
                pre_error = (kind, f"Not run: {sentence[:1].lower()}{sentence[1:]}")
    if pre_error is not None:
        checks = _skip_rest(group, [c for c in GROUP_CHECKS[group] if want(c)], pre_error[1])
        if checks:
            checks[0].calls = pre_rec
        return GroupOutcome(checks=checks, deadline_hit=runner.deadline_hit, latency=runner.latency)
    tf_status: dict[str, bool] = {}
    for f in feeds:
        tf = f.time_field
        if tf not in tf_status:
            if caps_resp is None:
                tf_status[tf] = True
            else:
                dated, _others, total, _fam = _date_indices(caps_resp, tf)
                tf_status[tf] = bool(dated) or total == 0
    has_ingested = bool(caps and "event.ingested" in caps and caps["event.ingested"].family == "date")
    sample_n = max(1, min(int(getattr(options, "sample_size", 5) or 5), MAX_SAMPLES // max(1, len(feeds))))
    rows: list[_DataFeed] = []
    for f in feeds:
        row = _DataFeed(feed=f)
        rows.append(row)
        tf = f.time_field
        dated = tf_status.get(tf, True)
        host_path = _agg_path(caps, _mapping_path(f.prefs, "host_field")) if caps is not None else None
        rule_paths = [p for p in (_mapping_path(f.prefs, "rule_field"), _mapping_path(f.prefs, "rule_name_field")) if p]
        rule_card = _agg_path(caps, _mapping_path(f.prefs, "rule_field")) if caps is not None else None
        sf, mn, described = _scope_parts(f.prefs)
        scope = {"bool": {"filter": sf, "must_not": mn}} if (sf or mn) else None
        needs_profile = any(want(c) for c in ("C8", "C24", "C10", "C14", "C15", "C22", "C23"))
        if needs_profile and dated:
            body = _profile_body(f, now=now, window=window, host_path=host_path, rule_paths=rule_paths,
                                 rule_card=rule_card, scope=scope, dated=True)
            try:
                row.profile = await runner.run(
                    _rec_for(row), label=f"search on {quote(f.pattern)}", method="POST",
                    path=f"/{f.pattern}/_search", body=body,
                    fn=lambda p=f.pattern, b=body: target.client.search_logs(p, b))
            except Exception as exc:  # noqa: BLE001
                row.error = _error_pair(exc, target.source_type)
        if want("C9") and dated and has_ingested:
            body9 = {"size": LAG_SAMPLE, "track_total_hits": False, "timeout": BODY_TIMEOUT,
                     "_source": [tf, "event.ingested"], "sort": [{tf: {"order": "desc"}}],
                     "query": _feed_query(f, _window_clause(tf, now - LAG_WINDOW_MS, now))}
            try:
                resp9 = await runner.run(_rec_for(row, "lag"), label=f"search on {quote(f.pattern)}", method="POST",
                                         path=f"/{f.pattern}/_search", body=body9,
                                         fn=lambda p=f.pattern, b=body9: target.client.search_logs(p, b))
                lags: list[float] = []
                for hit in ((resp9 or {}).get("hits") or {}).get("hits") or []:
                    src = hit.get("_source") or {}
                    t0 = parse_es_timestamp(dotted_get(src, tf))
                    t1 = parse_es_timestamp(dotted_get(src, "event.ingested"))
                    if t0 is not None and t1 is not None:
                        lags.append(max(0.0, (to_millis(t1) - to_millis(t0)) / 1000.0))
                row.lag = lags
            except Exception as exc:  # noqa: BLE001
                row.lag_error = _error_pair(exc, target.source_type)
        if want("C18") and dated:
            view = str(getattr(options, "sample_view", "read") or "read")
            scope_clause = {"bool": {"filter": sf, "must_not": mn}} if (sf or mn) else None
            extra: list[dict[str, Any]] = [_window_clause(tf, now - WINDOW_MS.get(window, DAY_MS), now)]
            if view == "excluded":
                extra.append({"bool": {"must_not": [scope_clause or {"match_all": {}}]}})
            elif scope_clause is not None:
                extra.append(scope_clause)
            body18 = {"size": sample_n, "track_total_hits": False, "timeout": BODY_TIMEOUT,
                      "sort": [{tf: {"order": "desc"}}], "query": _feed_query(f, *extra)}
            try:
                resp18 = await runner.run(_rec_for(row, "samples"), label=f"search on {quote(f.pattern)}",
                                          method="POST", path=f"/{f.pattern}/_search", body=body18,
                                          fn=lambda p=f.pattern, b=body18: target.client.search_logs(p, b))
                row.samples = list(((resp18 or {}).get("hits") or {}).get("hits") or [])
            except Exception as exc:  # noqa: BLE001
                row.sample_error = _error_pair(exc, target.source_type)

    out: dict[str, SourceTestCheck] = {}
    undated = [f for f in feeds if not tf_status.get(f.time_field, True)]
    not_date_sentence = (f"Not run: {quote(undated[0].time_field)} is not a date in these indices. "
                         "Fix the time field first.") if undated and len(undated) == len(feeds) else None
    ctx = _DataContext(target=target, rows=rows, now=now, window=window, caps=caps, options=options,
                       has_ingested=has_ingested, deadline=runner.deadline_hit)
    builders: dict[str, Callable[[_DataContext], SourceTestCheck]] = {
        "C8": _c8, "C24": _c24, "C9": _c9, "C10": _c10, "C14": _c14, "C15": _c15, "C18": _c18,
        "C22": _c22, "C23": _c23,
    }
    suggestions = SourceTestSuggestions()
    for cid in GROUP_CHECKS[group]:
        if not want(cid):
            continue
        if not_date_sentence:
            out[cid] = _skipped(cid, group, not_date_sentence)
            continue
        try:
            out[cid] = builders[cid](ctx)
        except Exception as exc:  # noqa: BLE001 (a check never breaks its group)
            logger.warning("source test check %s failed: %s", cid, type(exc).__name__)
            out[cid] = _check(cid, group, "fail", CLASSIFIER_SENTENCES["other"])
        if cid == "C14":
            for fx in out[cid].fixes:
                if fx.kind == "set_feed_role" and fx.feed_id is not None and str(fx.value) in ("alerts", "events"):
                    suggestions.roles[fx.feed_id] = str(fx.value)  # type: ignore[assignment]
    checks = [out[c] for c in GROUP_CHECKS[group] if c in out]
    if checks and pre_rec:
        checks[0].calls = (pre_rec + checks[0].calls)[:6]
    for c in checks:
        if not c.duration_ms:
            c.duration_ms = timer.ms()
    return GroupOutcome(checks=checks, suggestions=suggestions, deadline_hit=runner.deadline_hit,
                        latency=runner.latency)


def _rec_for(row: _DataFeed, kind: str = "profile") -> list[SourceTestCall]:
    attr = f"_rec_{kind}"
    rec = getattr(row, attr, None)
    if rec is None:
        rec = []
        setattr(row, attr, rec)
    return rec


def _error_pair(exc: BaseException, source_type: str) -> tuple[str, str]:
    if isinstance(exc, DeadlineReached):
        return "deadline", NOT_RUN_DEADLINE
    if isinstance(exc, CallTimedOut):
        return "timeout", f"{exc.label[:1].upper()}{exc.label[1:]} did not answer within its {int(exc.limit_s)} second limit."
    return classify_error(exc, source_type=source_type)


@dataclass
class _DataContext:
    target: SourceTestTarget
    rows: list[_DataFeed]
    now: int
    window: str
    caps: dict[str, Any] | None
    options: Any
    has_ingested: bool
    deadline: bool


def _calls(ctx: _DataContext, kind: str = "profile") -> list[SourceTestCall]:
    out: list[SourceTestCall] = []
    for row in ctx.rows:
        out.extend(getattr(row, f"_rec_{kind}", None) or [])
    return out[:6]


def _profile_failure(cid: str, ctx: _DataContext) -> SourceTestCheck | None:
    """The check's answer when no feed's profile could be read."""
    if any(r.profile is not None for r in ctx.rows):
        return None
    err = next((r.error for r in ctx.rows if r.error), None)
    if err is None:
        return _check(cid, "data", "skipped", "Not run: no feed to test.")
    kind, sentence = err
    if kind == "deadline":
        return _check(cid, "data", "skipped", NOT_RUN_DEADLINE, calls=_calls(ctx))
    if kind == "forbidden":
        return _check(cid, "data", "not_permitted", sentence, calls=_calls(ctx))
    return _check(cid, "data", "fail", sentence, calls=_calls(ctx), evidence={"error_kind": kind})


def _c8(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C8", ctx)
    if early is not None:
        return early
    feeds_ev: list[dict[str, Any]] = []
    findings: list[tuple[str, str, str | None]] = []
    for row in ctx.rows:
        if row.profile is None:
            continue
        f = row.feed
        # Round 21 (FIX-D8): freshness reads the newest event dated at or before the test's
        # time, so one event dated in the future can no longer hide stale data (C24 counts those).
        overall = _agg_value(_bucket(row.profile, "newest"))
        newest = _agg_value(_bucket(row.profile, "present", "newest"))
        oldest = _agg_value(_bucket(row.profile, "oldest"))
        age = (ctx.now - newest) / 1000.0 if newest is not None else None
        feeds_ev.append({"feed_id": f.feed_id, "newest": _iso(newest), "oldest": _iso(oldest),
                         "age_seconds": int(age) if age is not None else None})
        p = quote(f.pattern)
        if overall is None:
            findings.append(("warn", f"{p} holds no events yet.", f"Check that the shipper writes to {p}."))
        elif newest is None:
            # Integration verifier V-INGEST-2: C8 reads the whole pattern and C24 only what
            # polling reads, so the pointer says what C24 counts rather than that it lists these.
            # V-INGEST-5 (ruling I54): the check is named as a check, not as a bare subject.
            findings.append(("info", f"Every event in {p} is dated in the future. The Future-dated events "
                                     "check counts the ones polling holds back.", None))
        elif age is not None and age <= max(2 * f.interval_s, 300):
            findings.append(("pass", f"Newest event {plural(max(0, age), 'second')} ago in {p}.", None))
        elif age is not None and age <= 3600:
            findings.append(("info", f"Newest event {plural(age / 60, 'minute')} ago. Quiet sources are normal; "
                                     f"check the shipper if {p} is usually busy.", None))
        else:
            findings.append(("warn", f"The newest event in {p} is {plural((age or 0) / 3600, 'hour')} old.",
                             f"Check that the shipper is running and writing to {p}."))
    worst = max(findings, key=lambda x: _rank(x[0]))
    return _check("C8", "data", worst[0], worst[1], remediation=worst[2], evidence={"feeds": feeds_ev},
                  calls=_calls(ctx))


def _c24(ctx: _DataContext) -> SourceTestCheck:
    """Round 21 (FIX-D8; integration ruling I3, SEAM-2): the events polling holds back for each
    feed. The profile request's ``future`` aggregation is the poll's own held-back count
    (:func:`~app.es.querybuilder.future_dated_query`: in-scope events dated more than a minute
    after the test's time, per index), and a feed keeps only the indices it owns under the
    poll's rule (``ElasticConnector._counts_index``), so an IGNORE carve-out and an index a
    narrower feed owns are left out. The total counts each index once. A poll reads such an
    event once its time arrives (FIX-D3); more than 100 indices make the count a lower bound."""
    early = _profile_failure("C24", ctx)
    if early is not None:
        return early
    counts_index = getattr(ctx.target.connector, "_counts_index", None)
    feeds_ev: list[dict[str, Any]] = []
    findings: list[tuple[str, str, str | None]] = []
    by_index: dict[str, int] = {}
    any_at_least = False
    for row in ctx.rows:
        if row.profile is None:
            continue
        f = row.feed
        node = _bucket(row.profile, "future", "by_index")
        future = 0
        latest: int | None = None
        at_least = False
        try:
            for b in (node or {}).get("buckets") or []:
                index = str(b.get("key") or "")
                if not index or (counts_index is not None and not counts_index(f.feed, index)):
                    continue
                count = int(b.get("doc_count") or 0)
                future += count
                by_index[index] = max(by_index.get(index, 0), count)
                value = (b.get("latest") or {}).get("value")
                if count and value is not None:
                    latest = max(latest or 0, int(float(value)))
            at_least = int((node or {}).get("sum_other_doc_count") or 0) > 0
        except (TypeError, ValueError, AttributeError):
            future, latest, at_least = 0, None, False
        any_at_least = any_at_least or at_least
        feeds_ev.append({"feed_id": f.feed_id, "future": future, "latest": _iso(latest) if future else None,
                         "at_least": at_least})
        p = quote(f.pattern)
        if future <= 0 and not at_least:
            findings.append(("pass", f"No event polling reads from {p} is dated more than a minute in the future.",
                             None))
            continue
        if future <= 0:
            # Every one of the 100 indices counted belongs to another feed or a carve-out, and
            # more indices hold such events (integration verifier V-INGEST-1).
            findings.append(("info", f"More than 100 indices of {p} hold events dated in the future. The 100 "
                                     "counted all belong to another feed or to an ignored one, so polling may "
                                     f"hold back events from {p} that are not counted here.",
                             FUTURE_REMEDIATION))
            continue
        ahead = ahead_text(((latest or ctx.now) - ctx.now) / 1000.0)
        if at_least:
            sentence = (f"At least {fmt_n(future)} events polling reads from {p} are dated in the future; the "
                        f"latest counted is {ahead} ahead. Each is held until its time and read then.")
        elif future == 1:
            sentence = (f"1 event polling reads from {p} is dated {ahead} in the future. "
                        "It is held until that time and read then.")
        else:
            sentence = (f"{fmt_n(future)} events polling reads from {p} are dated in the future; the latest is "
                        f"{ahead} ahead. Each is held until its time and read then.")
        findings.append(("warn", sentence, FUTURE_REMEDIATION))
    evidence = {"future_total": sum(by_index.values()), "at_least": any_at_least,
                "slack_seconds": FUTURE_SLACK_MS // 1000, "feeds": feeds_ev}
    worst = max(findings, key=lambda x: _rank(x[0]))
    if worst[0] == "pass" and len(findings) > 1:
        worst = ("pass", "No event polling reads is dated more than a minute in the future.", None)
    return _check("C24", "data", worst[0], worst[1], remediation=worst[2], evidence=evidence,
                  calls=_calls(ctx))


def _c9(ctx: _DataContext) -> SourceTestCheck:
    if not ctx.has_ingested:
        return _check("C9", "data", "info", "Lag cannot be measured: this data has no event.ingested field.")
    lags: list[float] = []
    err = None
    for row in ctx.rows:
        if row.lag:
            lags.extend(row.lag)
        if row.lag_error and err is None:
            err = row.lag_error
    if not lags and err is not None:
        kind, sentence = err
        return _check("C9", "data", "skipped" if kind == "deadline" else "fail", sentence, calls=_calls(ctx, "lag"))
    if len(lags) < LAG_MIN_SAMPLES:
        return _check("C9", "data", "info", f"Too few recent events to measure lag ({len(lags)}).",
                      evidence={"samples": len(lags)}, calls=_calls(ctx, "lag"))
    p50, p95, mx = _nearest_rank(lags, 50), _nearest_rank(lags, 95), max(lags)
    interval = min(r.feed.interval_s for r in ctx.rows) if ctx.rows else 30
    evidence = {"samples": len(lags), "p50_s": round(p50, 1), "p95_s": round(p95, 1), "max_s": round(mx, 1),
                "overlap_s": 300}
    if p95 <= interval:
        return _check("C9", "data", "pass", f"Events reach the index {fmt_n(p95)} s after they happen (p95).",
                      evidence=evidence, calls=_calls(ctx, "lag"))
    if p95 <= 300:
        return _check("C9", "data", "info", f"Events reach the index {fmt_n(p95)} s after they happen (p95).",
                      evidence=evidence, calls=_calls(ctx, "lag"))
    return _check("C9", "data", "warn",
                  f"Events reach the index {fmt_n(p95 / 60)} minutes after they happen (p95). An event more than "
                  "5 minutes late falls behind the poll cursor and is not read.",
                  remediation="Speed up the shipper or its pipeline.", evidence=evidence, calls=_calls(ctx, "lag"))


def _c10(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C10", ctx)
    if early is not None:
        return early
    hourly = [0] * 168
    findings: list[tuple[str, str, str | None]] = []
    per_feed: list[dict[str, Any]] = []
    prefs = ctx.target.prefs
    drain_pit_min = drain_off_min = None
    interval_min = None
    # A per-feed finding names its feed when the source has more than one (review
    # DEMO-13): a quiet Detections feed must not read as the whole source dropping.
    several = len(ctx.rows) > 1
    for row in ctx.rows:
        if row.profile is None:
            continue
        f = row.feed
        named = quote(f.label or f.pattern) if several and f.feed_id else None
        series = _hourly(_bucket(row.profile, "d7", "buckets", "d7", "hourly", "buckets"), ctx.now)
        hourly = [a + b for a, b in zip(hourly, series)]
        last24 = sum(series[-24:])
        peak = max(series[-24:]) if series else 0
        interval = max(1, f.interval_s)
        drain_pit = int(prefs.poll_batch_size * 64 * 3600 / interval)
        drain_off = int(10_000 * 3600 / interval)
        drain_pit_min = drain_pit if drain_pit_min is None else min(drain_pit_min, drain_pit)
        drain_off_min = drain_off if drain_off_min is None else min(drain_off_min, drain_off)
        interval_min = interval if interval_min is None else min(interval_min, interval)
        periods = [sum(series[-24 * (k + 1): -24 * k or None]) for k in range(1, 7)]
        with_data = [p for p in periods if p > 0]
        usual = _median(with_data) if len(with_data) >= 4 else None
        per_feed.append({"feed_id": f.feed_id, "total_24h": last24, "peak": peak})
        if peak > drain_pit:
            where = f"The {named} feed's busiest hour" if named else "The busiest hour"
            findings.append(("warn", f"{where} ({fmt_n(peak)} events) is more than one feed drains at a "
                                     f"{interval} second interval ({fmt_n(drain_pit)} an hour).",
                             "Lower the poll interval, or split the feed."))
        if usual and last24 < 0.3 * usual:
            sentence = (f"The {named} feed's last 24 hours hold {_pct(last24, usual)}% of its usual 24 hours "
                        f"({fmt_n(usual)})." if named else
                        f"The last 24 hours hold {_pct(last24, usual)}% of a usual 24 hours ({fmt_n(usual)}).")
            findings.append(("warn", sentence, "Check the shipper and the source's own ingestion."))
    total_24h = sum(hourly[-24:])
    total_7d = sum(hourly)
    peak_pos = max(range(168), key=lambda i: hourly[i]) if any(hourly) else None
    end = (ctx.now // HOUR_MS) * HOUR_MS
    periods = [sum(hourly[-24 * (k + 1): -24 * k or None]) for k in range(1, 7)]
    with_data = [p for p in periods if p > 0]
    usual_all = _median(with_data) if len(with_data) >= 4 else None
    evidence = {
        "total_24h": total_24h, "total_7d": total_7d, "per_minute": round(total_24h / 1440.0, 2),
        "peak": {"start": _iso(end - (167 - peak_pos) * HOUR_MS), "count": hourly[peak_pos]} if peak_pos is not None else None,
        "quiet_hours": sum(1 for c in hourly[-24:] if c == 0), "hourly": hourly,
        "usual_24h": usual_all, "periods_with_data": len(with_data),
        "drain_per_hour_pit": drain_pit_min, "drain_per_hour_offset": drain_off_min, "interval_s": interval_min,
        "feeds": per_feed,
    }
    if findings:
        worst = findings[0]
        return _check("C10", "data", worst[0], worst[1], remediation=worst[2], evidence=evidence, calls=_calls(ctx))
    if total_24h == 0:
        return _check("C10", "data", "info", "No events in the last 24 hours.", evidence=evidence, calls=_calls(ctx))
    busiest = max(hourly[-24:])
    return _check("C10", "data", "pass",
                  f"About {plural(total_24h / 24, 'event')} per hour in the last 24 hours ({fmt_n(total_24h)} in all; "
                  f"the busiest hour held {fmt_n(busiest)}).", evidence=evidence, calls=_calls(ctx))


def _kinds(row: _DataFeed) -> dict[str, int]:
    return {str(b.get("key")): int(b.get("doc_count") or 0)
            for b in (_bucket(row.profile, "win", "buckets", "win", "kinds", "buckets") or [])}


def _win_total(row: _DataFeed) -> int:
    node = _bucket(row.profile, "win", "buckets", "win")
    try:
        return int((node or {}).get("doc_count") or 0)
    except (TypeError, ValueError, AttributeError):
        return 0


def _c14(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C14", ctx)
    if early is not None:
        return early
    rows_ev: list[dict[str, Any]] = []
    findings: list[tuple[str, str, str | None, list[SourceTestFix]]] = []
    for row in ctx.rows:
        if row.profile is None:
            continue
        f = row.feed
        total = _win_total(row)
        kinds = _kinds(row)
        alert_n = kinds.get("alert", 0) + kinds.get("signal", 0)
        share = _pct(alert_n, total)
        rule_path = _mapping_path(f.prefs, "rule_field")
        rule_fields = {}
        for i, p in enumerate(p for p in (rule_path, _mapping_path(f.prefs, "rule_name_field")) if p):
            rule_fields[plain(p, 200)] = _filter_count({"aggregations": (_bucket(row.profile, "win", "buckets", "win") or {})},
                                                        "rules", str(i))
        rule_card = _agg_value(_bucket(row.profile, "win", "buckets", "win", "rule_card"))
        suggested = None
        p = quote(f.pattern)
        has_kind = bool(kinds)
        role = f.role
        if not has_kind:
            findings.append(("info", f"{p} has no event.kind, so its role cannot be checked.", None, []))
        elif role == "legacy":
            suggested = "alerts" if share >= 50 else "events"
            findings.append(("info", f"{p} is {share}% event.kind: alert. Without feeds every cluster is triaged; "
                                     "split the source into an Alerts feed and an Events feed to treat events "
                                     "differently.", None,
                             [SourceTestFix(kind="set_feed_role", feed_id="", value=suggested, label="Split into feeds")]))
        elif role == "events" and share >= 50:
            suggested = "alerts"
            # D40: EVR's wording (events-routing SPEC section 11, Requests).
            findings.append(("warn", f"This feed's role is Events, but {share}% of its documents are alerts. "
                                     "Set the role to Alerts to investigate every alert.", None,
                             [SourceTestFix(kind="set_feed_role", feed_id=f.feed_id, value="alerts",
                                            label="Set the role to Alerts")]))
        elif role == "alerts" and share <= 20:
            suggested = "events"
            findings.append(("warn", f"{p} is mostly event.kind: event. An Alerts feed investigates every record.",
                             None, [SourceTestFix(kind="set_feed_role", feed_id=f.feed_id, value="events",
                                                  label="Set the role to Events")]))
        elif role == "events" and rule_path == "event.module" and rule_card is not None:
            findings.append(("info", f"The rule field is event.module ({fmt_n(rule_card)} values): a module name, "
                                     "not a detection rule.", None, []))
        elif (role == "alerts" and share >= 80) or (role == "events" and share <= 20):
            word = "Alerts" if role == "alerts" else "Events"
            top_kind = max(kinds, key=lambda k: kinds[k]) if kinds else "event"
            kind_share = share if role == "alerts" else _pct(kinds.get(top_kind, 0), total)
            findings.append(("pass", f"{p} is {kind_share}% event.kind: {plain(top_kind if role == 'events' else 'alert', 40)}, "
                                     f"which suits an {word} feed.", None, []))
        else:
            findings.append(("info", f"{p} is {share}% event.kind: alert.", None, []))
        rows_ev.append({"feed_id": f.feed_id, "role": role, "total": total,
                        "kinds": {plain(k, 40): v for k, v in list(kinds.items())[:10]},
                        "alert_share_pct": share, "rule_fields": rule_fields,
                        "rule_cardinality": int(rule_card) if rule_card is not None else None,
                        "suggested_role": suggested})
    worst = max(findings, key=lambda x: _rank(x[0]))
    return _check("C14", "data", worst[0], worst[1], remediation=worst[2], evidence={"feeds": rows_ev},
                  fixes=[fx for fnd in findings for fx in fnd[3]], calls=_calls(ctx))


def _c15(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C15", ctx)
    if early is not None:
        return early
    word = WINDOW_WORDS.get(ctx.window, "24 hours")
    feeds_ev: list[dict[str, Any]] = []
    any_filters = False
    total_all = passing_all = 0
    removes_all: FeedUnderTest | None = None
    for row in ctx.rows:
        if row.profile is None:
            continue
        _sf, _mn, described = _scope_parts(row.feed.prefs)
        total = _win_total(row)
        if described:
            any_filters = True
            win = _bucket(row.profile, "win", "buckets", "win") or {}
            passing = _filter_count({"aggregations": win}, "scope", "pass")
        else:
            passing = total
        total_all += total
        passing_all += passing
        if described and total and passing == 0 and removes_all is None:
            removes_all = row.feed
        feeds_ev.append({"feed_id": row.feed.feed_id, "total": total, "passing": passing, "filters": described})
    if not any_filters:
        return _check("C15", "data", "info", "No scope filters are set; every event is read.",
                      evidence={"feeds": feeds_ev}, calls=_calls(ctx))
    if removes_all is not None:
        thr = removes_all.prefs.severity_threshold
        return _check("C15", "data", "warn", f"Your scope filters remove every event in {quote(removes_all.pattern)}.",
                      remediation=f"Check the severity threshold ({thr:g}) and the excluded rules in Settings.",
                      evidence={"feeds": feeds_ev}, calls=_calls(ctx))
    return _check("C15", "data", "pass",
                  f"{fmt_n(passing_all)} of {fmt_n(total_all)} events in the last {word} pass your scope filters "
                  f"({_pct(passing_all, total_all)}%).", evidence={"feeds": feeds_ev}, calls=_calls(ctx))


def _flatten_fields(src: Any, prefix: str = "") -> list[tuple[str, Any]]:
    out: list[tuple[str, Any]] = []
    if isinstance(src, Mapping):
        for key, value in src.items():
            path = f"{prefix}{key}"
            if isinstance(value, Mapping):
                out.extend(_flatten_fields(value, path + "."))
            elif isinstance(value, list) and value and all(isinstance(v, Mapping) for v in value):
                for item in value:
                    out.extend(_flatten_fields(item, path + "."))
            else:
                out.append((path, value))
    return out



#: OCSF class names for the classes the connectors emit, and the OCSF severity words
#: (the sample viewer's Normalised view, SRC-X15).
OCSF_CLASS_WORDS: dict[int, str] = {
    0: "Base Event", 1001: "File Activity", 1007: "Process Activity", 2001: "Security Finding",
    2004: "Detection Finding", 3002: "Authentication", 4001: "Network Activity", 4002: "HTTP Activity",
}
OCSF_SEVERITY_WORDS: dict[int, str] = {
    0: "Unknown", 1: "Informational", 2: "Low", 3: "Medium", 4: "High", 5: "Critical", 6: "Fatal",
}


def _sample_record(target: SourceTestTarget, feed: FeedUnderTest, hit: Mapping[str, Any],
                   caps: Mapping[str, Any] | None, view: str) -> dict[str, Any]:
    src = hit.get("_source") or {}
    raw = json.dumps(src, sort_keys=True, default=str, ensure_ascii=False)
    raw_bytes = raw.encode("utf-8")
    truncated = len(raw_bytes) > RAW_SAMPLE_BYTES
    fields = []
    for path, value in _flatten_fields(src)[:200]:
        text = json.dumps(value, default=str, ensure_ascii=False) if not isinstance(value, str) else value
        cap = (caps or {}).get(path)
        fields.append({"path": plain(path, 200), "family": cap.family if cap is not None else None,
                       "value": text[:MAX_FIELD_VALUE_CHARS]})
    ocsf: dict[str, Any] = {}
    try:
        event = target.connector.to_ocsf(dict(hit), feed.prefs)
        dumped = event.model_dump(mode="json", exclude_none=True)
        filled = [p for p, v in _flatten_fields({k: v for k, v in dumped.items()
                                                  if k not in ("unmapped", "raw_data")})
                  if v not in (None, "", [], {}, 0)]
        # SRC-X15: the class and severity the event carries, as numbers with their words.
        class_uid = int(event.class_uid or 0)
        severity_id = int(event.severity_id or 0)
        ocsf = {"class_uid": class_uid,
                "class_name": event.class_name or OCSF_CLASS_WORDS.get(class_uid),
                "severity_id": severity_id, "severity": OCSF_SEVERITY_WORDS.get(severity_id),
                "filled": filled[:100], "unmapped_keys": [plain(k, 200) for k in list(event.unmapped or {})[:100]]}
    except Exception:  # noqa: BLE001 (normalisation is shown, never required)
        ocsf = {"class_uid": None, "class_name": None, "severity_id": None, "severity": None,
                "filled": [], "unmapped_keys": []}
    record = {"feed_id": feed.feed_id, "index": plain(hit.get("_index") or "", 256), "id": plain(hit.get("_id") or "", 256),
              "raw_json": raw_bytes[:RAW_SAMPLE_BYTES].decode("utf-8", "ignore"), "raw_truncated": truncated,
              "fields": fields, "ocsf": ocsf}
    if view == "excluded":
        record["excluded_by"] = _excluded_by(src, feed.prefs)
    return record


def _c18(ctx: _DataContext) -> SourceTestCheck:
    word = WINDOW_WORDS.get(ctx.window, "24 hours")
    view = str(getattr(ctx.options, "sample_view", "read") or "read")
    samples: list[dict[str, Any]] = []
    err = None
    missing = {"user": 0, "source IP": 0, "host": 0}
    for row in ctx.rows:
        if row.sample_error and err is None:
            err = row.sample_error
        for hit in row.samples or []:
            samples.append(_sample_record(ctx.target, row.feed, hit, ctx.caps, view))
            src = hit.get("_source") or {}
            for word_key, attr in (("user", "user_field"), ("source IP", "source_ip_field"), ("host", "host_field")):
                if dotted_get(src, _mapping_path(row.feed.prefs, attr)) in (None, "", []):
                    missing[word_key] += 1
    calls = _calls(ctx, "samples")
    if not samples and err is not None:
        kind, sentence = err
        return _check("C18", "data", "skipped" if kind == "deadline" else "fail", sentence, calls=calls)
    if not samples:
        sentence = (f"No events in the last {word} are excluded by your scope filters." if view == "excluded"
                    else f"No events in the last {word} to sample. Widen the window.")
        return _check("C18", "data", "info", sentence, evidence={"samples": [], "view": view}, calls=calls)
    feeds_with = len({s["feed_id"] for s in samples})
    avg = sum(len(s["ocsf"].get("filled") or []) for s in samples) / len(samples)
    evidence = {"samples": samples, "view": view, "feeds": feeds_with}
    worst_word = max(missing, key=lambda k: missing[k])
    if missing[worst_word] > 0.2 * len(samples):
        fallback = {"user": "host", "source IP": "user", "host": "rule"}[worst_word]
        return _check("C18", "data", "warn",
                      f"{missing[worst_word]} of {len(samples)} samples have no {worst_word}. They correlate by {fallback}.",
                      evidence=evidence, calls=calls)
    return _check("C18", "data", "pass",
                  f"{plural(len(samples), 'sample')} from {plural(feeds_with, 'feed')}. Normalisation filled "
                  f"{fmt_n(avg)} OCSF fields "
                  "on average.", evidence=evidence, calls=calls)


def _c22(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C22", ctx)
    if early is not None:
        return early
    host_field = None
    hosts: dict[str, tuple[float | None, float | None]] = {}
    at_least = False
    for row in ctx.rows:
        if row.profile is None:
            continue
        path = _agg_path(ctx.caps, _mapping_path(row.feed.prefs, "host_field")) if ctx.caps is not None else None
        if not path:
            continue
        host_field = host_field or path
        buckets = _bucket(row.profile, "d7", "buckets", "d7", "hosts", "buckets") or []
        at_least = at_least or len(buckets) >= MAX_HOST_TERMS
        for b in buckets:
            name = str(b.get("key"))
            first = _agg_value(b.get("first"))
            last = _agg_value(b.get("last"))
            old = hosts.get(name)
            if old is not None:
                first = min(x for x in (first, old[0]) if x is not None) if (first or old[0]) else None
                last = max(x for x in (last, old[1]) if x is not None) if (last or old[1]) else None
            hosts[name] = (first, last)
    if host_field is None:
        return _check("C22", "data", "info", "No host field is mapped, so reporting hosts cannot be counted.",
                      fixes=[], calls=_calls(ctx))
    day_ago = ctx.now - DAY_MS
    h24 = [h for h, (_f, last) in hosts.items() if last is not None and last >= day_ago]
    new = [h for h, (first, _l) in hosts.items() if first is not None and first >= day_ago]
    quiet = [h for h, (_f, last) in hosts.items() if last is None or last < day_ago]
    evidence = {"field": plain(host_field, 200), "hosts_24h": len(h24), "hosts_7d": len(hosts),
                "new_count": len(new), "quiet_count": len(quiet),
                "new_24h": [plain(h, 200) for h in sorted(new)[:20]],
                "quiet": [plain(h, 200) for h in sorted(quiet)[:20]], "at_least": at_least}
    lead = "At least " if at_least else ""
    if len(hosts) >= 3 and len(quiet) >= 0.2 * len(hosts):
        names = ", ".join(quote(h) for h in sorted(quiet)[:5])
        more = " ..." if len(quiet) > 5 else ""
        return _check("C22", "data", "warn",
                      f"{plural(len(quiet), 'host')} that reported in the last 7 days "
                      f"{'has' if len(quiet) == 1 else 'have'} sent nothing for 24 hours: "
                      f"{names}{more}", remediation="Check the shipper or agent on those hosts.",
                      evidence=evidence, calls=_calls(ctx))
    return _check("C22", "data", "pass",
                  f"{lead}{plural(len(h24), 'host')} reported in the last 24 hours ({fmt_n(len(hosts))} in 7 days; "
                  f"{fmt_n(len(new))} new).", evidence=evidence, calls=_calls(ctx))


def _c23(ctx: _DataContext) -> SourceTestCheck:
    early = _profile_failure("C23", ctx)
    if early is not None:
        return early
    word = WINDOW_WORDS.get(ctx.window, "24 hours")
    rows_ev: list[dict[str, Any]] = []
    empty: FeedUnderTest | None = None
    # The first of these a feed holds is the one it is broken down by, named in the
    # sentence with its field (SRC-X10): "5 modules (event.module)".
    fields = (("dataset", "event.dataset", ("dataset", "datasets")), ("module", "event.module", ("module", "modules")),
              ("category", "event.category", ("category", "categories")),
              ("product", "observer.product", ("product", "products")))
    best: tuple[str, str, int, int, int, tuple[str, str], str] | None = None  # pattern, value, count, total, n, noun, field
    for row in ctx.rows:
        if row.profile is None:
            continue
        total = _win_total(row)
        entry: dict[str, Any] = {"feed_id": row.feed.feed_id, "total": total}
        has_any = False
        for name, _field, _word in fields:
            buckets = _bucket(row.profile, "win", "buckets", "win", name, "buckets") or []
            entry[name] = [{"value": plain(b.get("key"), 200), "count": int(b.get("doc_count") or 0)}
                           for b in buckets[:10]]
            has_any = has_any or bool(buckets)
        rows_ev.append(entry)
        if not has_any and empty is None:
            empty = row.feed
        by = next(((name, field, w) for name, field, w in fields if entry[name]), None)
        if by is not None:
            ds = entry[by[0]]
            if best is None or ds[0]["count"] > best[2]:
                best = (row.feed.pattern, ds[0]["value"], ds[0]["count"], total, len(ds), by[2], by[1])
    if best is None:
        p = quote(empty.pattern if empty else (ctx.rows[0].feed.pattern if ctx.rows else ""))
        return _check("C23", "data", "info",
                      f"{p} has no event.dataset, event.module, event.category or observer.product, so its contents "
                      "cannot be broken down.", evidence={"feeds": rows_ev}, calls=_calls(ctx))
    pattern, value, count, total, n, noun, field = best
    return _check("C23", "data", "pass",
                  f"{quote(pattern)} holds {plural(n, noun[0], noun[1])} ({field}) in the last {word}; the largest is "
                  f"{quote(value)} ({_pct(count, total)}%).", evidence={"feeds": rows_ev}, calls=_calls(ctx))


# --------------------------------------------------------------------------- #
# preview: C16 poll preview, C17 point in time, C21 latency
# --------------------------------------------------------------------------- #
async def _load_cursor(target: SourceTestTarget, key: str | None) -> Cursor | None:
    if not key or target.cursor_store is None:
        return None
    try:
        if key == "primary" and hasattr(target.cursor_store, "load"):
            return await target.cursor_store.load()
        return await target.cursor_store.load_keyed(key)
    except Exception:  # noqa: BLE001 (a cursor that cannot be read reads as never polled)
        return None


async def _c16(runner: CallRunner, target: SourceTestTarget, feeds: list[FeedUnderTest],
               options: Any) -> SourceTestCheck:
    from ..connectors.elastic import ElasticConnector
    from ..es.querybuilder import poll_query

    group = "preview"
    timer = _Timer()
    rec: list[SourceTestCall] = []
    now = to_millis(now_utc())
    include_scope = bool(getattr(options, "scope_filters", True))
    rows: list[dict[str, Any]] = []
    findings: list[tuple[str, str, str | None]] = []
    for f in feeds:
        cursor = await _load_cursor(target, f.cursor_key)
        cold_from = now - int(f.prefs.cold_start_lookback_minutes) * 60_000
        fp = f.prefs if include_scope else f.prefs.model_copy(update={
            "severity_threshold": 0, "in_scope_rules": [], "excluded_rules": [], "suppression_rules": []})
        # Round 21 (FIX-D8): counted with the bound the poll uses (its own start time).
        body = poll_query(fp, cursor or Cursor(), cold_from, until_millis=now)
        if f.feed is not None:
            ElasticConnector._apply_feed_query(body, f.feed)
        count_body = {"size": 0, "track_total_hits": 10_001, "timeout": BODY_TIMEOUT, "query": body["query"]}
        try:
            resp = await runner.run(rec, label=f"search on {quote(f.pattern)}", method="POST",
                                    path=f"/{f.pattern}/_search", body=count_body,
                                    fn=lambda p=f.pattern, b=count_body: target.client.search_logs(p, b))
        except Exception as exc:  # noqa: BLE001
            if isinstance(exc, (DeadlineReached, CallTimedOut)):
                return _failure_check("C16", group, exc, source_type=target.source_type, calls=rec, timer=timer)
            kind, sentence = classify_error(exc, source_type=target.source_type)
            findings.append(("fail", sentence, None))
            continue
        hits_total = ((resp or {}).get("hits") or {}).get("total")
        if isinstance(hits_total, Mapping):
            count = int(hits_total.get("value") or 0)
            at_least = hits_total.get("relation") == "gte" or count > 10_000
        else:
            count = int(hits_total or 0)
            at_least = count > 10_000
        count = min(count, 10_000) if at_least else count
        polled = cursor is not None and cursor.is_set()
        lookback = int(f.prefs.cold_start_lookback_minutes)
        ahead_ms = (cursor.timestamp_millis - now) if polled else 0
        row_ev: dict[str, Any] = {
            "feed_id": f.feed_id, "cursor_key": f.cursor_key,
            "cursor_millis": cursor.timestamp_millis if polled else None, "cold_start": not polled,
            "from_millis": cursor.timestamp_millis if polled else cold_from, "count": count,
            "at_least": at_least, "until_millis": now, "body": _cap_body(body)}
        if ahead_ms > FUTURE_SLACK_MS:
            row_ev["cursor_ahead_seconds"] = int(ahead_ms // 1000)
        rows.append(row_ev)
        n_words = f"at least {fmt_n(10_000)} events" if at_least else plural(count, "event")
        p = quote(f.pattern)
        if target.demo:
            findings.append(("info", "Demo mode never polls this source into cases.", None))
        elif not target.enabled:
            findings.append(("info", f"This source is turned off, so it is not polled. Once on, the next poll "
                                     f"reads {n_words}.", None))
        elif polled and ahead_ms > FUTURE_SLACK_MS:
            findings.append(("warn", f"The read position of {p} is {ahead_text(ahead_ms / 1000.0)} in the future, "
                                     "so polling waits until then. A sender whose clock ran ahead, or this "
                                     "server's clock moving back, put it there.", CURSOR_AHEAD_REMEDIATION))
        elif polled:
            catch = ""
            if count > 32_000 or at_least:
                per_poll = max(1, f.prefs.poll_batch_size * 64)
                catch = f" It takes {fmt_n(math.ceil(max(count, 10_000) / per_poll))} polls to catch up."
            findings.append(("pass", f"The next poll of {p} reads {n_words} newer than "
                                     f"{_iso(cursor.timestamp_millis)}.{catch}", None))
        else:
            older = False
            if True:  # a never-polled feed: does the pattern hold older events?
                older_body = {"size": 0, "track_total_hits": 1, "timeout": BODY_TIMEOUT,
                              "query": _feed_query(f, {"range": {f.time_field: {"lt": cold_from,
                                                                                "format": "epoch_millis"}}})}
                try:
                    older_resp = await runner.run(rec, label=f"search on {quote(f.pattern)}", method="POST",
                                                  path=f"/{f.pattern}/_search", body=older_body,
                                                  fn=lambda p2=f.pattern, b=older_body: target.client.search_logs(p2, b))
                    t = ((older_resp or {}).get("hits") or {}).get("total")
                    older = int((t or {}).get("value") if isinstance(t, Mapping) else (t or 0)) > 0
                except Exception:  # noqa: BLE001 (the note is optional)
                    older = False
            if older:
                findings.append(("warn", f"The first poll starts {lookback} minutes back; older events in {p} are "
                                         "not read into cases.",
                                 "This is by design. Older events stay searchable in chat and Logs."))
            else:
                findings.append(("pass", f"{p} has not been polled. The first poll reads events from the last "
                                         f"{lookback} minutes: {n_words}.", None))
    if not findings:
        return _check("C16", group, "skipped", "Not run: no feed to test.", calls=rec, duration_ms=timer.ms())
    worst = max(findings, key=lambda x: _rank(x[0]))
    if target.demo:
        worst = ("info", "Demo mode never polls this source into cases.", None)
    return _check("C16", group, worst[0], worst[1], remediation=worst[2], evidence={"feeds": rows},
                  calls=rec, duration_ms=timer.ms())


async def _c17(runner: CallRunner, target: SourceTestTarget, feeds: list[FeedUnderTest]) -> SourceTestCheck:
    group = "preview"
    timer = _Timer()
    rec: list[SourceTestCall] = []
    patterns = ",".join(dict.fromkeys(f.pattern for f in feeds if f.pattern)) or "*"
    pit_ok = False
    error_kind = None
    try:
        pit = await runner.run(rec, label="point in time", method="POST",
                               path=f"/{patterns}/_pit?keep_alive=30s", body=None,
                               fn=lambda: target.client.open_log_pit(patterns, "30s"))
        pit_ok = bool(pit)
        if pit:
            try:
                await runner.run(rec, label="point in time", method="DELETE", path="/_pit", body=None,
                                 fn=lambda: _close_pit(target, pit))
            except Exception:  # noqa: BLE001 (a point in time expires by itself)
                pass
    except (DeadlineReached, CallTimedOut) as exc:
        return _failure_check("C17", group, exc, source_type=target.source_type, calls=rec, timer=timer)
    except Exception as exc:  # noqa: BLE001
        error_kind = classify_error(exc, source_type=target.source_type)[0]
    window: int | None = None
    try:
        settings = await runner.run(
            rec, label="settings", method="GET",
            path=f"/{patterns}/_settings/index.max_result_window?include_defaults=true", body=None,
            fn=lambda: target.client.index_settings_logs(patterns, ["index.max_result_window"]))
        values: list[int] = []
        for entry in (settings or {}).values() if isinstance(settings, Mapping) else []:
            for part in ("settings", "defaults"):
                node = (entry or {}).get(part) or {}
                raw = node.get("index.max_result_window")
                if raw is None:
                    raw = ((node.get("index") or {}) if isinstance(node.get("index"), Mapping) else {}).get("max_result_window")
                if raw is not None:
                    try:
                        values.append(int(raw))
                    except (TypeError, ValueError):
                        pass
        window = min(values) if values else None
    except (DeadlineReached, CallTimedOut):
        window = None
    except Exception:  # noqa: BLE001 (the setting is optional detail)
        window = None
    evidence = {"pit": pit_ok, "error_kind": error_kind, "max_result_window": window}
    if pit_ok:
        return _check("C17", group, "pass", "Point in time works, so busy feeds drain consistently.",
                      evidence=evidence, calls=rec, duration_ms=timer.ms())
    return _check("C17", group, "warn",
                  f"The cluster refused a point in time. Busy feeds are read in slices of at most "
                  f"{fmt_n(window or 10_000)} events a poll.",
                  remediation="Point in time needs read on the pattern; older engines lack it.",
                  evidence=evidence, calls=rec, duration_ms=timer.ms())


async def _close_pit(target: SourceTestTarget, pit: str) -> bool:
    await target.client.close_log_pit(pit)
    return True


def c21_latency(calls: list[dict[str, Any]], *, partial_run: bool) -> SourceTestCheck:
    """C21 from a run's recorded calls (the run registry, or this group's own)."""
    group = "preview"
    rows = [c for c in calls if c.get("label") not in ("name lookup", "connection")][:40]
    evidence: dict[str, Any] = {"calls": [{"label": c["label"], "ms": int(c["ms"]), "timed_out": bool(c["timed_out"])}
                                          for c in rows], "partial_run": partial_run}
    if not rows:
        return _check("C21", group, "info", "No calls were made to measure.", evidence=evidence)
    timed = next((c for c in rows if c.get("timed_out")), None)
    slowest = max(rows, key=lambda c: c["ms"])
    evidence["slowest"] = {"label": slowest["label"], "ms": int(slowest["ms"])}
    if timed is not None:
        return _check("C21", group, "fail", f"{timed['label'][:1].upper()}{timed['label'][1:]} did not answer within "
                      f"its {int(CALL_TIMEOUT_S)} second limit.",
                      remediation="The cluster is busy or the pattern is too wide. Narrow the pattern.",
                      evidence=evidence)
    if slowest["ms"] > SLOW_CALL_S * 1000:
        return _check("C21", group, "warn", f"{slowest['label'][:1].upper()}{slowest['label'][1:]} took "
                      f"{slowest['ms'] / 1000:.1f} s.",
                      remediation="Narrow the pattern, or test outside busy hours.", evidence=evidence)
    return _check("C21", group, "pass", f"Every call answered within 2 seconds (slowest: {slowest['label']}, "
                  f"{fmt_n(slowest['ms'])} ms).", evidence=evidence)


async def run_preview(target: SourceTestTarget, feeds: list[FeedUnderTest], options: Any, *,
                      only: str | None = None, run_calls: list[dict[str, Any]] | None = None,
                      partial_run: bool = False) -> GroupOutcome:
    group = "preview"
    runner = CallRunner(GROUP_DEADLINE_S[group])
    want = (lambda cid: only is None or cid == only)
    checks: list[SourceTestCheck] = []
    if want("C16"):
        checks.append(await _c16(runner, target, feeds, options))
    if want("C17"):
        checks.append(await _c17(runner, target, feeds))
    if want("C21"):
        calls = list(run_calls or []) + list(runner.latency)
        checks.append(c21_latency(calls, partial_run=partial_run))
    return GroupOutcome(checks=checks, deadline_hit=runner.deadline_hit, latency=runner.latency)


# --------------------------------------------------------------------------- #
# The run registry, stored checks and the report
# --------------------------------------------------------------------------- #
@dataclass
class RunRecord:
    actor: str
    source_id: str | None
    draft: bool
    config_hash: str
    endpoint: str | None
    started_at: str
    groups: dict[str, list[SourceTestCheckStored]] = field(default_factory=dict)
    calls: list[dict[str, Any]] = field(default_factory=list)
    touched: float = 0.0


class RunRegistry:
    """Process-local runs: at most :data:`RUN_REGISTRY_MAX`, dropped
    :data:`RUN_TTL_S` after their last group."""

    def __init__(self) -> None:
        self._runs: OrderedDict[str, RunRecord] = OrderedDict()

    def _prune(self) -> None:
        cutoff = time.monotonic() - RUN_TTL_S
        for rid in [r for r, rec in self._runs.items() if rec.touched < cutoff]:
            self._runs.pop(rid, None)
        while len(self._runs) > RUN_REGISTRY_MAX:
            self._runs.popitem(last=False)

    def get(self, run_id: str) -> RunRecord | None:
        self._prune()
        return self._runs.get(run_id)

    def note(self, run_id: str, record: RunRecord, group: str, checks: list[SourceTestCheckStored],
             calls: list[dict[str, Any]], *, single: str | None = None) -> RunRecord:
        self._prune()
        current = self._runs.get(run_id)
        if current is None:
            current = record
            self._runs[run_id] = current
        if single and group in current.groups:
            merged = [c for c in current.groups[group] if c.id != single] + checks
            order = {cid: i for i, cid in enumerate(GROUP_CHECKS.get(group, ()))}
            current.groups[group] = sorted(merged, key=lambda c: order.get(c.id, 99))
        else:
            current.groups[group] = checks
        current.calls = (current.calls + calls)[-200:]
        current.touched = time.monotonic()
        self._runs.move_to_end(run_id)
        return current

    def clear(self) -> None:
        self._runs.clear()


REGISTRY = RunRegistry()


def stored_check(check: SourceTestCheck) -> SourceTestCheckStored:
    """A check as stored: numbers and flags of its evidence only (no names, values,
    samples or calls)."""
    metrics: dict[str, int | float | bool | None] = {}
    for key, value in (check.evidence or {}).items():
        if isinstance(value, bool) or value is None or isinstance(value, (int, float)):
            if isinstance(value, float) and not math.isfinite(value):
                continue
            metrics[str(key)[:40]] = value
        if len(metrics) >= 20:
            break
    summary = check.summary
    remediation = check.remediation
    # The stored copy never names a reporting host or a dataset (SPEC 4.9).
    # A check that did not run keeps its fixed not-run sentence, which names no host (SRC-X17).
    if check.id == "C22" and check.status != "skipped" and ": '" in summary:
        summary = summary.split(": '", 1)[0] + "."
    if check.id == "C23" and "; the largest is" in summary:
        summary = summary.split("; the largest is", 1)[0] + "."
    return SourceTestCheckStored(id=check.id, group=check.group, title=check.title, status=check.status,
                                 summary=summary, remediation=remediation,
                                 duration_ms=check.duration_ms, metrics=metrics)


def counts_of(checks: Iterable[Any]) -> dict[str, int]:
    out = {s: 0 for s in ("pass", "warn", "fail", "not_permitted", "skipped", "info")}
    for c in checks:
        out[str(c.status)] = out.get(str(c.status), 0) + 1
    return out


def overall_of(checks: list[Any], *, complete: bool) -> str:
    statuses = {str(c.status) for c in checks}
    if "fail" in statuses:
        return "problems"
    if not complete:
        return "incomplete"
    if "warn" in statuses:
        return "warnings"
    return "ready"


def build_report(*, source_id: str, run_id: str, record: RunRecord, source_type: str,
                 finished_at: str, group_order: tuple[str, ...] = GROUP_ORDER) -> SourceTestReport:
    checks: list[SourceTestCheckStored] = []
    for group in group_order:
        checks.extend(record.groups.get(group, []))
    complete = all(g in record.groups for g in group_order)
    return SourceTestReport(
        source_id=source_id, run_id=run_id, actor=record.actor, started_at=record.started_at,
        finished_at=finished_at, source_type=source_type, endpoint=record.endpoint,
        config_hash=record.config_hash, complete=complete,
        overall=overall_of(checks, complete=complete), counts=counts_of(checks), checks=checks)  # type: ignore[arg-type]


def merge_rerun(report: SourceTestReport, check: SourceTestCheckStored, *, actor: str,
                at: str) -> SourceTestReport:
    """One re-run check replaces its row in a stored report; counts and overall recomputed."""
    rows = [c for c in report.checks if c.id != check.id]
    order = {cid: i for i, cid in enumerate(c for g in GROUP_ORDER for c in GROUP_CHECKS[g])}
    order.update({cid: 100 + i for i, cid in enumerate(GROUP_CHECKS["receiver"])})
    rows = sorted(rows + [check], key=lambda c: order.get(c.id, 999))
    return report.model_copy(update={
        "checks": rows, "counts": counts_of(rows), "overall": overall_of(rows, complete=report.complete),
        "last_rerun": {"check": check.id, "at": at, "actor": actor}})


def report_statuses(checks: Iterable[Any]) -> dict[str, str]:
    return {str(c.id): str(c.status) for c in checks}


# --------------------------------------------------------------------------- #
# Building the target and running a group
# --------------------------------------------------------------------------- #
def _redacted(text: str, limit: int = 200) -> str:
    from ..audit.changes import redact_text

    cleaned, _removed = redact_text(str(text))
    return plain(cleaned, limit)


def _connector_for(source_type: str, client: Any, config: dict[str, Any], connector_id: str) -> Any:
    from ..connectors.elastic import ElasticConnector
    from ..connectors.opensearch import OpenSearchConnector
    from ..connectors.wazuh import WazuhConnector

    cls = {"opensearch": OpenSearchConnector, "wazuh": WazuhConnector}.get(source_type, ElasticConnector)
    return cls(client, config=config, connector_id=connector_id)


def _default_client_factory(secrets: Any) -> Any:
    from ..es.client import RealESClient

    return RealESClient(secrets)


#: ``CLIENT_FACTORY(secrets) -> client`` for an ``own`` connection (tests patch it).
CLIENT_FACTORY: Callable[[Any], Any] = _default_client_factory

#: Config keys that are connection secrets and never part of a connector's config.
_CONNECTION_SECRETS = ("es_api_key",)


def build_target(
    *,
    prefs: Preferences,
    secrets: Any,
    deployment_client: Any,
    saved: Any,
    source_type: str,
    draft_config: Mapping[str, Any] | None = None,
    draft_secrets: Mapping[str, Any] | None = None,
    options: Any = None,
    demo_source: Any = None,
    cursor_store: Any = None,
    labels: tuple[str, str] | None = None,
    secret_keys: Iterable[str] = (),
) -> SourceTestTarget:
    """Resolve the connection (SPEC 4.1) and build the client and connector a test reads
    through. ``demo_source`` is the Demo Elasticsearch source while Demo mode is on."""
    from ..es.source_connection import resolve_source_connection

    url_label, key_label = labels or ("Elasticsearch URL", "API key (read-only)")
    use_deployment = bool(getattr(options, "use_deployment", False))
    patterns = getattr(options, "patterns", None)
    if demo_source is not None:
        config = dict(getattr(demo_source.connector, "config", {}) or {})
        return SourceTestTarget(
            source_id=demo_source.source_id, source_name=demo_source.display_name, source_type="elasticsearch",
            draft=False, demo=True, saved=None, config=config,
            connection=SourceConnection(kind="demo"), client=demo_source.client, owned=False, build_error=None,
            connector=demo_source.connector, prefs=prefs, enabled=True, url_label=url_label,
            key_label=key_label, deployment_has_key=bool(getattr(secrets, "es_api_key", None)),
            in_memory=True, cursor_store=None)
    draft_cfg = dict(draft_config or {})
    given = {k: v for k, v in (draft_secrets or {}).items() if v not in (None, "")}
    draft = saved is None or bool(draft_cfg) or bool(given) or use_deployment or bool(patterns)
    saved_config = dict(getattr(saved, "config", {}) or {}) if saved is not None else {}
    effective = {**saved_config, **draft_cfg}
    conn = resolve_source_connection(
        deployment=secrets, config=draft_cfg, draft_secrets=given, saved=saved,
        saved_secrets=(secrets.source_secrets(saved.id) if saved is not None and hasattr(secrets, "source_secrets") else {}),
        use_deployment=use_deployment, source_type=source_type)
    client: Any = None
    owned = False
    build_error: str | None = None
    in_memory = False
    if conn.problem is None:
        if conn.kind == "deployment":
            client = deployment_client
            from ..es.client import RealESClient

            in_memory = not isinstance(deployment_client, RealESClient)
        else:
            try:
                client = CLIENT_FACTORY(secrets.model_copy(update=conn.overrides))
                owned = True
            except Exception as exc:  # noqa: BLE001
                build_error = _redacted(str(exc)) + ("" if str(exc).endswith(".") else ".")
                client = None
    connector_config = {k: v for k, v in effective.items() if k not in _CONNECTION_SECRETS}
    name = (getattr(saved, "display_name", "") or str(draft_cfg.get("display_name") or "")
            or (getattr(saved, "id", "") if saved is not None else "") or "New source")
    connector_config.setdefault("display_name", name)
    connector = _connector_for(source_type, client, connector_config,
                               getattr(saved, "id", None) or "draft")
    scale = DEFAULT_SEVERITY_SCALE_MAX
    if saved is not None:
        try:
            from .priority import severity_scale_max_for_source

            scale = float(severity_scale_max_for_source(saved))
        except Exception:  # noqa: BLE001
            scale = DEFAULT_SEVERITY_SCALE_MAX
    return SourceTestTarget(
        source_id=getattr(saved, "id", None), source_name=name, source_type=source_type, draft=draft, demo=False,
        saved=saved, config=effective, connection=conn, client=client, owned=owned, build_error=build_error,
        connector=connector, prefs=prefs, enabled=bool(getattr(saved, "enabled", True)) if saved is not None else True,
        url_label=url_label, key_label=key_label, deployment_has_key=bool(getattr(secrets, "es_api_key", None)),
        is_primary=bool(getattr(saved, "is_primary", False)), in_memory=in_memory, cursor_store=cursor_store,
        severity_scale_max=scale, deployment_url=str(getattr(secrets, "es_url", "") or ""),
        deployment_ca=getattr(secrets, "es_ca_cert", None),
        deployment_verify=bool(getattr(secrets, "es_verify_certs", True)), secret_keys=tuple(secret_keys))


def target_config_hash(target: SourceTestTarget) -> str:
    return config_hash({**target.config, "source_type": target.source_type}, target.secret_keys)


async def run_group(target: SourceTestTarget, group: str, options: Any, *, check: str | None = None,
                    run_calls: list[dict[str, Any]] | None = None, partial_run: bool = False
                    ) -> tuple[GroupOutcome, list[FeedUnderTest], int]:
    """Run one group (or one ``check`` of it) and answer the outcome and the feeds tested."""
    feeds, more = feeds_under_test(target, options)
    if group == "connection":
        outcome = await run_connection(target, only=check, deployment_url=target.deployment_url)
    elif group == "identity":
        outcome = await run_identity(target, feeds, only=check)
    elif target.client is None and not target.demo:
        # A connection that cannot be used never reads anything: say why, once.
        sentence = NOT_RUN_KEY if (target.connection.problem or ("", ""))[0] in _KEY_PROBLEMS else NOT_RUN_CONNECTION
        ids = [c for c in GROUP_CHECKS[group] if check is None or c == check]
        outcome = GroupOutcome(checks=_skip_rest(group, ids, sentence), stop=True,
                               stop_reason=STOP_KEY if sentence == NOT_RUN_KEY else STOP_CONNECTION)
    elif group == "indices":
        outcome = await run_indices(target, feeds, only=check, window=str(getattr(options, "window", "24h")))
    elif group == "data":
        outcome = await run_data(target, feeds, options, only=check)
    elif group == "preview":
        outcome = await run_preview(target, feeds, options, only=check, run_calls=run_calls,
                                    partial_run=partial_run)
    else:
        raise ValueError(f"unknown group {group!r}")
    if not feeds and group in ("indices", "data", "preview"):
        outcome.stop = True
        outcome.stop_reason = outcome.stop_reason or STOP_PATTERNS
    return outcome, feeds, more


# --------------------------------------------------------------------------- #
# Key posture (D9): identity and privileges on the resolved connection
# --------------------------------------------------------------------------- #
POSTURE_DEADLINE_S = 6.0


async def key_posture(target: SourceTestTarget, *, via: str = "check") -> Any:
    """``too_powerful`` only on positive evidence from C3 or C4; ``unknown`` when either
    could not run or no key goes out; ``ok`` otherwise (SPEC 4.6)."""
    from ..models_sources import SourceKeyPosture

    at = now_utc().isoformat()
    if target.demo or target.connection.problem is not None or target.client is None \
            or target.connection.key_origin == "none":
        return SourceKeyPosture(status="unknown", sentence="No key goes out, so its access was not checked.",
                                checked_at=at, via=via)  # type: ignore[arg-type]
    feeds, _more = feeds_under_test(target, None)
    outcome = await run_identity(target, feeds, deadline_s=POSTURE_DEADLINE_S)
    by_id = {c.id: c for c in outcome.checks}
    reasons = [c.summary for c in (by_id.get("C3"), by_id.get("C4"))
               if c is not None and (c.evidence or {}).get("d9")]
    if reasons:
        return SourceKeyPosture(status="too_powerful", reasons=reasons[:4],
                                sentence="Its key has more access than Agentic SOC allows.", checked_at=at,
                                via=via)  # type: ignore[arg-type]
    c4 = by_id.get("C4")
    c3 = by_id.get("C3")
    if c3 is None or c3.status in ("fail", "skipped") or c4 is None or c4.status in ("skipped", "fail") \
            or (c4.status == "warn" and "not proven" in c4.summary):
        return SourceKeyPosture(status="unknown", sentence="Its key's access could not be checked.",
                                checked_at=at, via=via)  # type: ignore[arg-type]
    return SourceKeyPosture(status="ok", sentence="Its key is read only.", checked_at=at, via=via)  # type: ignore[arg-type]
