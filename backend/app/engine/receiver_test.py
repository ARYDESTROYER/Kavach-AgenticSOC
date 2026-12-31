"""The push receivers' test group and parse preview (Round 19 SRC, sources SPEC 4.5).

Group ``receiver``: HTTP receivers (``webhook``, ``hec``) R1 endpoint, R2
authentication, R3 a signed request through ``handle_request`` without ingesting, R6
recent deliveries; the syslog listener R4 (its state and a self-check) and R6; the
consumers (queues, object stores, files) R5 (library, state, path) and R6. No result
says "Connection failed" for "nothing received" (S8).

The parse preview runs a pasted payload through the receiver's own parser with the
draft's field mapping: never ``ingest``, never the live-tail ring, a counter or the
audit. Every value shown is plain text (#9).
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import importlib.util
import json
import os
import time
from dataclasses import dataclass
from typing import Any

from ..connectors.registry import get_registry
from ..constants import IngestMode, SourceType
from ..models_sources import ReceiverParseResult, ReceiverStatus, SourceTestCheck
from . import receiver_status
from .source_test import (
    GROUP_CHECKS,
    GroupOutcome,
    _check,
    config_hash,
    fmt_n,
    plural,
    quote,
)

HTTP_TYPES = {SourceType.WEBHOOK.value, SourceType.HEC.value}
LISTENER_TYPES = {SourceType.SYSLOG.value}
TEST_EVENT: dict[str, Any] = {"message": "Agentic SOC test event", "event": {"kind": "alert", "severity": 50}}
SELF_CHECK_TIMEOUT_S = 2.0
FILE_SCAN_MAX = 10_000
MAX_PREVIEW_EVENTS = 20
#: The import name of each optional library a receiver manifest asks for.
PIP_MODULES: dict[str, str] = {
    "boto3": "boto3", "confluent-kafka": "confluent_kafka", "google-cloud-storage": "google.cloud.storage",
    "azure-storage-blob": "azure.storage.blob", "azure-eventhub": "azure.eventhub",
    "google-cloud-pubsub": "google.cloud.pubsub_v1", "aio-pika": "aio_pika", "nats-py": "nats",
    "paho-mqtt": "paho.mqtt", "redis": "redis", "pulsar-client": "pulsar",
}
DEMO_SENDER = "Demo mode simulates this sender; no listener is bound."


@dataclass
class ReceiverTarget:
    source_id: str | None
    source_name: str
    source_type: str
    saved: Any
    config: dict[str, Any]
    secrets: dict[str, str]
    configured: list[str]
    enabled: bool
    draft: bool
    demo: bool
    endpoint: str | None
    config_hash: str


def build_receiver_target(state: Any, *, saved: Any, source_type: str, draft_config: dict[str, Any],
                          source_id: str | None, demo_push: bool) -> ReceiverTarget:
    if demo_push:
        row = next((r for r in state.demo_sources_overlay() if str(r.get("id")) == source_id), {})
        return ReceiverTarget(source_id=source_id, source_name=str(row.get("display_name") or source_id),
                              source_type=source_type, saved=None, config=dict(row.get("config") or {}),
                              secrets={}, configured=[], enabled=True, draft=False, demo=True, endpoint=None,
                              config_hash=config_hash({"source_type": source_type, **(row.get("config") or {})}))
    saved_cfg = dict(getattr(saved, "config", {}) or {}) if saved is not None else {}
    config = {**saved_cfg, **(draft_config or {})}
    secrets = state.secrets.source_secrets(saved.id) if saved is not None else {}
    name = getattr(saved, "display_name", "") or str(config.get("display_name") or "") or (source_id or "New source")
    endpoint = None
    if source_type in HTTP_TYPES and saved is not None:
        endpoint = f"/api/ingest/{saved.id}"
    elif source_type in LISTENER_TYPES:
        endpoint = f"{config.get('protocol', 'udp')}://{config.get('bind_host', '0.0.0.0')}:{config.get('port', 514)}"
    return ReceiverTarget(
        source_id=getattr(saved, "id", None), source_name=name, source_type=source_type, saved=saved,
        config=config, secrets=dict(secrets), configured=list(getattr(saved, "configured_secrets", []) or []),
        enabled=bool(getattr(saved, "enabled", True)) if saved is not None else True,
        draft=saved is None or bool(draft_config), demo=False, endpoint=endpoint,
        config_hash=config_hash({"source_type": source_type, **config}))


def _r1(t: ReceiverTarget) -> SourceTestCheck:
    if t.demo:
        return _check("R1", "receiver", "info", DEMO_SENDER)
    if t.saved is None:
        return _check("R1", "receiver", "info", "The address works once you save the source.")
    if not t.enabled:
        return _check("R1", "receiver", "fail", "The source is turned off, so its address answers 404.",
                      remediation="Turn the source on.", evidence={"path": t.endpoint})
    return _check("R1", "receiver", "pass",
                  f"Senders POST to /api/ingest/{t.source_id} on this Console's address.", evidence={"path": t.endpoint})


def _r2(t: ReceiverTarget) -> SourceTestCheck:
    mode = str(t.config.get("auth_mode", "none") or "none").lower()
    secret_name = "token" if mode == "bearer" else ("shared_secret" if mode == "hmac" else None)
    evidence = {"mode": mode}
    if mode == "none":
        return _check("R2", "receiver", "warn", "Anyone who can reach this address can send events.",
                      remediation="Choose Bearer token or HMAC signature.", evidence=evidence)
    if secret_name and secret_name in t.configured and secret_name not in t.secrets:
        return _check("R2", "receiver", "fail", "Its key was lost when the backend restarted. Enter it again.",
                      remediation="Enter the token again under Authentication.", evidence=evidence)
    if secret_name and not (t.secrets.get(secret_name) or t.config.get(secret_name)):
        word = "Bearer" if mode == "bearer" else "HMAC"
        what = "token" if mode == "bearer" else "shared secret"
        return _check("R2", "receiver", "fail", f"{word} is chosen but no {what} is saved.",
                      remediation=f"Enter the {what} under Authentication.", evidence=evidence)
    if mode == "bearer":
        scheme = "Authorization: Splunk and the saved token" if t.source_type == "hec" else \
            "Authorization: Bearer and the saved token"
        return _check("R2", "receiver", "pass", f"Senders send {scheme}.", evidence=evidence)
    header = str(t.config.get("signature_header", "X-Signature") or "X-Signature")
    return _check("R2", "receiver", "pass",
                  f"Senders sign the body with HMAC SHA-256 in the {quote(header)} header.", evidence=evidence)


def _r3(state: Any, t: ReceiverTarget, r2: SourceTestCheck) -> SourceTestCheck:
    if r2.status == "fail":
        return _check("R3", "receiver", "skipped", "Not run: fix the authentication first.")
    cls = get_registry().get(SourceType(t.source_type))
    receiver = cls(config={**t.config, **t.secrets}, connector_id=t.source_id or "draft")
    payload: Any = {"event": TEST_EVENT} if t.source_type == "hec" else TEST_EVENT
    body = json.dumps(payload).encode("utf-8")
    headers = {"content-type": "application/json"}
    mode = str(t.config.get("auth_mode", "none") or "none").lower()
    if mode == "bearer":
        token = t.secrets.get("token") or str(t.config.get("token") or "")
        headers["Authorization"] = f"{'Splunk' if t.source_type == 'hec' else 'Bearer'} {token}"
    elif mode == "hmac":
        secret = t.secrets.get("shared_secret") or str(t.config.get("shared_secret") or "")
        header = str(t.config.get("signature_header", "X-Signature") or "X-Signature")
        headers[header] = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    # With no authentication there is no credential to sign with (SRC-X13).
    what = "An unsigned test request" if mode not in ("bearer", "hmac") else \
        "A request signed with the saved credential"
    try:
        events = receiver.handle_request(body, headers, state.prefs)
    except PermissionError:
        return _check("R3", "receiver", "fail", f"{what} is refused.",
                      remediation="Save the credential again, then test again.")
    except Exception:  # noqa: BLE001
        return _check("R3", "receiver", "fail", "The test request could not be parsed.")
    return _check("R3", "receiver", "pass",
                  f"{what} is accepted and parses into {len(events)} event"
                  f"{'' if len(events) == 1 else 's'}.", evidence={"events": len(events), "mode": mode})


async def _self_check(t: ReceiverTarget, bound: str) -> bool:
    """TCP and TLS: a plain TCP connect to the bound address; UDP: one nonce datagram
    the receiver drops and marks received."""
    protocol = str(t.config.get("protocol", "udp") or "udp").lower()
    host = str(t.config.get("bind_host", "0.0.0.0") or "0.0.0.0")
    host = "127.0.0.1" if host in ("0.0.0.0", "") else ("::1" if host == "::" else host)
    port = int(t.config.get("port", 514) or 514)
    try:
        if protocol in ("tcp", "tls"):
            _reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), SELF_CHECK_TIMEOUT_S)
            writer.close()
            return True
        loop = asyncio.get_running_loop()
        since = time.monotonic()
        transport, _proto = await loop.create_datagram_endpoint(asyncio.DatagramProtocol, remote_addr=(host, port))
        try:
            transport.sendto(receiver_status.nonce().encode("utf-8"))
        finally:
            transport.close()
        # The receiver reads on this event loop, so each look comes after a wait that lets it
        # run, and the deadline is tested after the look (I66): a pause of the whole process
        # longer than the wait (a full garbage collection, a loaded host) right after the send
        # ends the wait with the datagram read, and one more look still finds it.
        deadline = time.monotonic() + 1.0
        while True:
            await asyncio.sleep(0.05)
            if receiver_status.check_seen_since(t.source_id or "", since):
                return True
            if time.monotonic() >= deadline:
                return False
    except Exception:  # noqa: BLE001
        return False


async def _r4(t: ReceiverTarget) -> SourceTestCheck:
    if t.demo:
        return _check("R4", "receiver", "info", DEMO_SENDER)
    status = receiver_status.get(t.source_id or "") if t.source_id else None
    if status is None or status.get("state") in ("not_started", "stopped"):
        return _check("R4", "receiver", "info", "The listener starts once the source is saved and turned on.")
    if status.get("state") == "retrying":
        error = str(status.get("error") or "")
        lowered = error.lower()
        port = t.config.get("port", 514)
        if "address already in use" in lowered or "errno 98" in lowered:
            rem = f"Another process uses port {port}. Choose another port."
        elif "permission denied" in lowered or "errno 13" in lowered:
            rem = "Ports below 1024 need extra privileges. Use a port such as 5514."
        elif "tls" in lowered or "certificate" in lowered or "key" in lowered:
            rem = "Check the certificate and key paths."
        else:
            rem = "Check the listener settings."
        return _check("R4", "receiver", "fail", "The listener could not start.", remediation=rem,
                      evidence={"error": error, "restarts": int(status.get("restarts") or 0)})
    bound = str(status.get("bound") or "")
    if status.get("state") != "listening":
        return _check("R4", "receiver", "info", "The listener starts once the source is saved and turned on.")
    ok = await _self_check(t, bound)
    if not ok:
        return _check("R4", "receiver", "fail", "The listener did not answer a test from this backend.",
                      remediation="Check that nothing else holds the port and the bind address is reachable.",
                      evidence={"bound": bound})
    return _check("R4", "receiver", "pass", f"Listening on {bound} since {status.get('since')}.",
                  evidence={"bound": bound, "since": status.get("since")})


def _r5(t: ReceiverTarget) -> SourceTestCheck:
    if t.demo:
        return _check("R5", "receiver", "info", DEMO_SENDER)
    cls = get_registry().get(SourceType(t.source_type))
    manifest = cls.manifest() if cls is not None else None
    for pkg in (getattr(manifest, "requires_pip", None) or []):
        module = PIP_MODULES.get(pkg, pkg.replace("-", "_"))
        try:
            found = importlib.util.find_spec(module) is not None
        except (ImportError, ValueError):
            found = False
        if not found:
            return _check("R5", "receiver", "fail", f"The {quote(pkg)} package is not installed in this backend image.",
                          remediation=f"Use the full image, or install {quote(pkg)}.", evidence={"package": pkg})
    if t.source_type == SourceType.FILE.value:
        path = str(t.config.get("path") or "")
        if not path or not os.access(path, os.R_OK):
            return _check("R5", "receiver", "fail",
                          f"The path {quote(path)} does not exist or is not readable by this backend.",
                          remediation="Mount the path into the backend container read-only.")
        files: list[str] = []
        newest = 0.0
        if os.path.isdir(path):
            import fnmatch

            pattern = str(t.config.get("glob") or "*")
            for i, name in enumerate(os.listdir(path)):
                if i >= FILE_SCAN_MAX:
                    break
                if fnmatch.fnmatch(name, pattern):
                    files.append(name)
                    try:
                        newest = max(newest, os.path.getmtime(os.path.join(path, name)))
                    except OSError:
                        pass
        else:
            files = [os.path.basename(path)]
            newest = os.path.getmtime(path)
        from .source_test import _iso

        return _check("R5", "receiver", "pass",
                      f"{len(files)} matching files; the newest changed at {_iso(newest * 1000) or 'an unknown time'}.",
                      evidence={"files": len(files), "newest": _iso(newest * 1000)})
    status = receiver_status.get(t.source_id or "") if t.source_id else None
    if status and status.get("state") == "retrying":
        return _check("R5", "receiver", "fail", "The consumer keeps failing and retrying.",
                      remediation="Check the connection settings and credentials; the error is shown below.",
                      evidence={"error": str(status.get("error") or ""), "restarts": int(status.get("restarts") or 0)})
    if status and status.get("state") == "running":
        return _check("R5", "receiver", "pass",
                      f"The consumer started at {status.get('since')} and has not failed since. Deliveries are below.",
                      evidence={"since": status.get("since")})
    return _check("R5", "receiver", "info", "The consumer starts once the source is saved and turned on.")


async def _r6(state: Any, t: ReceiverTarget) -> SourceTestCheck:
    events_24h = 0
    last_ms = 0
    if t.demo:
        try:
            row = next((r for r in state.demo_source_health_overlay()
                        if str(r.get("source_id") or r.get("id")) == t.source_id), {})
        except Exception:  # noqa: BLE001
            row = {}
        # SRC-X6: the same held events by event time the source's Overview counts (over the
        # rolling 24 hours, review DEMO-14).
        try:
            from ..utils import now_utc, to_millis
            from .source_insights import demo_held_24h, demo_push_series

            now_ms = to_millis(now_utc())
            series = await demo_push_series(state, t.source_id or "", now_ms)
            rolling = await demo_held_24h(state, t.source_id or "", now_ms) if series is not None else None
        except Exception:  # noqa: BLE001
            series = rolling = None
        events_24h = (rolling if rolling is not None else sum(series[-24:])) if series is not None \
            else int(row.get("events_total") or 0)
        last_ms = int(row.get("last_event_millis") or 0)
    elif t.source_id:
        try:
            from .source_insights import events_24h_for

            events_24h = int(await events_24h_for(state, t.source_id) or 0)
        except Exception:  # noqa: BLE001
            events_24h = 0
        try:
            from ..utils import to_millis

            raw = (getattr(state, "_source_last_event", {}) or {}).get(t.source_id)
            last_ms = int(to_millis(raw)) if raw is not None else 0
        except Exception:  # noqa: BLE001
            last_ms = 0
    status = receiver_status.get(t.source_id or "") if t.source_id else None
    failures = int((status or {}).get("auth_failures") or 0)
    evidence = {"events_24h": events_24h, "last_event_millis": last_ms or None, "auth_failures": failures}
    if failures and t.source_type in HTTP_TYPES:
        return _check("R6", "receiver", "warn",
                      f"{plural(failures, 'request was', 'requests were')} refused for bad credentials "
                      "since the backend started.",
                      remediation="Check the sender's token or signature.", evidence=evidence)
    if events_24h <= 0 and not last_ms:
        return _check("R6", "receiver", "info", "Listening, nothing received yet.", evidence=evidence)
    from ..utils import now_utc, to_millis

    minutes = max(0, int((to_millis(now_utc()) - last_ms) / 60_000)) if last_ms else None
    if minutes is None:
        when = ""
    elif minutes < 1:
        when = "; the last under a minute ago"
    elif minutes < 120:
        when = f"; the last {plural(minutes, 'minute')} ago"
    else:
        when = f"; the last {fmt_n(minutes // 60)} hours ago"
    return _check("R6", "receiver", "pass",
                  f"{plural(events_24h, 'event')} received in the last 24 hours{when}.", evidence=evidence)


async def run_receiver(state: Any, t: ReceiverTarget, *, only: str | None = None) -> GroupOutcome:
    want = (lambda cid: only is None or cid == only)
    checks: list[SourceTestCheck] = []
    if t.demo:
        # The Demo push sources simulate their senders (SPEC section 6): R1, or R4 for
        # the syslog simulator, says so, and R6 reads the simulator's ring.
        first = "R4" if "syslog" in (t.source_type, str(t.config.get("protocol") or "").lower()) or \
            str(t.config.get("protocol") or "").upper().startswith("RFC") else "R1"
        if want(first):
            checks.append(_check(first, "receiver", "info", DEMO_SENDER))
        if want("R6"):
            checks.append(await _r6(state, t))
        return GroupOutcome(checks=checks)
    if t.source_type in HTTP_TYPES:
        r2 = _r2(t)
        if want("R1"):
            checks.append(_r1(t))
        if want("R2"):
            checks.append(r2)
        if want("R3"):
            checks.append(_r3(state, t, r2))
    elif t.source_type in LISTENER_TYPES:
        if want("R4"):
            checks.append(await _r4(t))
    else:
        if want("R5"):
            checks.append(_r5(t))
    if want("R6"):
        checks.append(await _r6(state, t))
    if only and not checks:
        checks.append(_check(only, "receiver", "skipped", "This check does not apply to this receiver."))
    return GroupOutcome(checks=checks)


def receiver_status_model(state: Any, source_id: str, source_type: str) -> ReceiverStatus | None:
    """The receiver's state for the health row and the source page."""
    if source_type in HTTP_TYPES:
        entry = receiver_status.get(source_id) or {}
        return ReceiverStatus(state="route", auth_failures=int(entry.get("auth_failures") or 0))
    entry = receiver_status.get(source_id)
    if entry is None:
        return ReceiverStatus(state="not_started")
    return ReceiverStatus(**{k: entry.get(k) for k in ("state", "since", "error", "restarts", "bound",
                                                       "auth_failures")})


# --------------------------------------------------------------------------- #
# Parse preview
# --------------------------------------------------------------------------- #
def parse_preview(prefs: Any, source_type: SourceType, saved: Any, body: Any) -> ReceiverParseResult:
    """The receiver's parse of ``body.payload`` (the draft's config over the saved one,
    no secrets): never ingested. HTTP receivers parse without ``verify_auth``.

    Round 21 (SRC part 1, SPEC 4.7): the preview reads the records the receiver would
    number (a records envelope is unwrapped first, so 300 entries read as 300 records),
    normalises them through the receiver itself (the severity value map and the time
    chain apply), and says where each event's time came from (``time_source``). When the
    body carries ``severity_scale_max`` (a draft has no stored source), the preview
    projects severity with it through a transient source of the receiver's id; otherwise a
    saved source is read with the draft's config, so whether it reads by severity values
    (ruling I12) follows the draft (verifier finding NEW-SEV-1), and with the draft's type
    and that type's first ingest mode when the draft changes the type (ruling I20).

    Integration ruling I1: each event also carries ``level``, the band Logs and Case Manager
    show for it, read from the score the event is stored at on the one product ladder, so
    Check the mapping never names a different band from the one the queue shows."""
    from ..config import SourceInstance
    from ..models import RawEvent
    from .sample_analysis import suggest_mappings
    from .severity_levels import level_of_raw, scale_max_for_source
    from .source_test import _flatten_fields, plain

    reg = get_registry()
    cls = reg.get(source_type)
    config = {**(dict(getattr(saved, "config", {}) or {}) if saved is not None else {}), **(body.config or {})}
    connector_id = getattr(saved, "id", None) or "preview"
    receiver = cls(config=config, connector_id=connector_id)
    payload = body.payload
    fmt = str(config.get("format_hint") or "auto")
    try:
        if source_type.value in HTTP_TYPES:
            pre = receiver._preprocess(payload.encode("utf-8"))
            hint = receiver._hint()
            if hint is None and body.content_type:
                from ..connectors.receivers.webhook import _ctype_hint

                hint = _ctype_hint({"content-type": body.content_type})
            records = receiver._records_with_hint(pre, hint)
        else:
            records = receiver._records(payload)
        prepared = receiver.prepare_records(records)
    except Exception:  # noqa: BLE001
        return ReceiverParseResult(format=fmt, records=0, events=[], suggestions={}, truncated=False,
                                   error=f"This payload could not be parsed as {fmt}.")
    preview_prefs = prefs
    ceiling = getattr(body, "severity_scale_max", None)
    reading = saved  # the source the events are read as (None for a draft)
    if ceiling is not None:
        manifest = reg.manifest(source_type)
        modes = list(getattr(manifest, "ingest_modes", None) or [])
        transient = SourceInstance(id=connector_id, source_type=source_type,
                                   ingest_mode=modes[0] if modes else IngestMode.PUSH_HTTP,
                                   config=dict(config), severity_scale_max=ceiling)
        kept = [s for s in (getattr(prefs, "sources", None) or []) if getattr(s, "id", None) != connector_id]
        preview_prefs = prefs.model_copy(update={"sources": [*kept, transient]})
        reading = transient
    elif saved is not None:
        # The saved source is read with the draft's config (verifier finding NEW-SEV-1):
        # whether its ladder maximum is ignored (ruling I12) follows the severity values the
        # draft holds, which the receiver built above applies, so the preview reads what a
        # save of the draft would read. A draft that changes the type is read with that type
        # and the ingest mode it takes, as a transient source is (ruling I20): a saved pull
        # source previewed as a receiver is read as a source that receives events.
        update: dict[str, Any] = {"config": dict(config)}
        saved_type = getattr(saved, "source_type", None)
        if str(getattr(saved_type, "value", saved_type)) != source_type.value:
            modes = list(getattr(reg.manifest(source_type), "ingest_modes", None) or [])
            update.update(source_type=source_type,
                          ingest_mode=modes[0] if modes else IngestMode.PUSH_HTTP)
        reading = saved.model_copy(update=update)
        preview_prefs = prefs.model_copy(update={"sources": [
            reading if getattr(s, "id", None) == connector_id else s
            for s in (getattr(prefs, "sources", None) or [])]})
    # The one resolver: a push source's stored score is read with the identity, as every
    # reader of it does (SRC-D23); a draft with no source resolves to the same.
    stored_scale = scale_max_for_source(reading)
    events: list[dict[str, Any]] = []
    for event, time_source in receiver.normalise_ocsf(prepared[:MAX_PREVIEW_EVENTS], preview_prefs):
        dumped = event.model_dump(mode="json", exclude_none=True)
        # One entry per field path: list members (observables) repeat a path.
        filled = list(dict.fromkeys(
            p for p, v in _flatten_fields({k: v for k, v in dumped.items() if k not in ("unmapped", "raw_data")})
            if v not in (None, "", [], {}, 0)))
        events.append({
            "ocsf": {"class_name": event.class_name, "severity_id": event.severity_id, "time": event.time,
                     "message": plain(event.message or "", 512), "src_ip": dumped.get("src_endpoint", {}).get("ip"),
                     "user": dumped.get("actor_user", {}).get("name"), "host": dumped.get("device", {}).get("hostname"),
                     "rule": event.finding_title},
            "filled": filled[:100], "unmapped_keys": [plain(k, 200) for k in list(event.unmapped or {})[:100]],
            "time_source": time_source,
            "level": level_of_raw(RawEvent.from_ocsf(event).severity, stored_scale),
        })
    first = prepared[0] if prepared and isinstance(prepared[0], dict) else {}
    try:
        suggestions = {k: str(v) for k, v in (suggest_mappings(first) or {}).items()}
    except Exception:  # noqa: BLE001
        suggestions = {}
    return ReceiverParseResult(format=fmt, records=len(prepared), events=events, suggestions=suggestions,
                               truncated=len(prepared) > MAX_PREVIEW_EVENTS, error=None)


__all__ = ["GROUP_CHECKS", "build_receiver_target", "parse_preview", "receiver_status_model", "run_receiver"]
