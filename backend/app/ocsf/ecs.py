"""Normalisation INTO OCSF.

``ecs_to_ocsf`` maps an Elasticsearch hit whose ``_source`` follows the Elastic
Common Schema (or the operator's configured field mapping) to an
:class:`OCSFEvent`. ``generic_to_ocsf`` is a best-effort mapper for arbitrary
JSON arriving over a webhook/queue: it reuses the ECS path when the record looks
ECS-shaped, otherwise it probes a wide set of common field aliases.

Both preserve the original record under ``raw_data`` so nothing is lost and the
event stays reproducible/auditable.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..config import Preferences
from ..constants import (
    DEFAULT_SEVERITY_SCALE_MAX,
    OCSF_CAT_FINDINGS,
    OCSF_CAT_IAM,
    OCSF_CAT_NETWORK,
    OCSF_CAT_SYSTEM,
    OCSF_CLASS_AUTHENTICATION,
    OCSF_CLASS_DETECTION_FINDING,
    OCSF_CLASS_FILE_ACTIVITY,
    OCSF_CLASS_HTTP_ACTIVITY,
    OCSF_CLASS_NETWORK_ACTIVITY,
    OCSF_CLASS_PROCESS_ACTIVITY,
    OCSF_CLASS_SECURITY_FINDING,
    SourceType,
)
from ..utils import coerce_float, dotted_get, parse_es_timestamp, to_millis
from .identity import native_event_uid, source_scoped_event_uid
from .model import Device, Endpoint, Metadata, OCSFEvent, Observable, Product, User, score_to_severity_id


def _as_str(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, list):
        value = value[0] if value else None
    if value is None:
        return None
    return str(value)


def _category_tokens(src: dict[str, Any]) -> list[str]:
    """Lower-cased ECS event.category + event.action + event.type tokens."""
    toks: list[str] = []
    for path in ("event.category", "event.type", "event.action", "event.kind"):
        v = dotted_get(src, path)
        if isinstance(v, list):
            toks += [str(x).lower() for x in v]
        elif v is not None:
            toks.append(str(v).lower())
    return toks


def _classify(src: dict[str, Any]) -> tuple[int, int]:
    """Heuristically pick (category_uid, class_uid) from ECS category tokens.

    Defensive + conservative: unknown shapes fall back to a detection finding,
    which is the safest classification for an alert-centric triage tool.
    """
    toks = _category_tokens(src)
    has = lambda *needles: any(n in t for t in toks for n in needles)  # noqa: E731

    if has("authentication", "logon", "login", "session"):
        return OCSF_CAT_IAM, OCSF_CLASS_AUTHENTICATION
    if dotted_get(src, "url.original") is not None or dotted_get(src, "http.request.method") is not None or has("web", "http"):
        return OCSF_CAT_NETWORK, OCSF_CLASS_HTTP_ACTIVITY
    if has("network", "connection", "flow", "dns"):
        return OCSF_CAT_NETWORK, OCSF_CLASS_NETWORK_ACTIVITY
    if has("process"):
        return OCSF_CAT_SYSTEM, OCSF_CLASS_PROCESS_ACTIVITY
    if has("file"):
        return OCSF_CAT_SYSTEM, OCSF_CLASS_FILE_ACTIVITY
    if has("intrusion_detection", "malware", "threat", "alert"):
        return OCSF_CAT_FINDINGS, OCSF_CLASS_SECURITY_FINDING
    return OCSF_CAT_FINDINGS, OCSF_CLASS_DETECTION_FINDING


def _severity_scale(prefs: Any, connector_id: str | None) -> float:
    """Resolve the source's DECLARED severity-ladder ceiling so score_to_severity_id does
    not magnitude-inflate a genuine LOW 0..100 severity (audit #36).

    An unresolvable source — no connector id, no matching ``SourceInstance``, or a lookup
    that raised — resolves to ``DEFAULT_SEVERITY_SCALE_MAX``, the identity projection. It
    deliberately does NOT fall back to the retired ``raw <= 10 ? raw*10`` guess: an
    already-canonical OCSF score of 8 would be inflated to 80 (High) by it, and the
    success arm of this very function no longer does that, so the two arms would disagree
    on the same record. Lazy import keeps ocsf/ from depending on engine/ at import time;
    never raises.

    Round 21 (SRC-D23): this is the one place a push value is read on its NATIVE ladder,
    so it uses the DECLARED ceiling; readers of the stored score use the resolver, which
    is the identity for a push source. For every pull source the two are the same number."""
    try:
        from ..engine.priority import declared_severity_scale_max

        return declared_severity_scale_max(prefs.source_by_id(connector_id) if connector_id else None)
    except Exception:  # noqa: BLE001 — normalisation must never break on a scale lookup
        return DEFAULT_SEVERITY_SCALE_MAX


def _observables(ip: str | None, user: str | None, host: str | None) -> list[Observable]:
    obs: list[Observable] = []
    if ip:
        obs.append(Observable(name="src_endpoint.ip", type="IP Address", value=ip))
    if user:
        obs.append(Observable(name="actor_user.name", type="User", value=user))
    if host:
        obs.append(Observable(name="device.hostname", type="Hostname", value=host))
    return obs


def ecs_to_ocsf(
    hit: dict[str, Any],
    prefs: Preferences,
    *,
    source_type: SourceType = SourceType.ELASTICSEARCH,
    connector_id: str | None = None,
) -> OCSFEvent:
    """Map one Elasticsearch hit (``{_id,_index,_source}``) to OCSF.

    Field extraction uses the SAME operator-configured mapping as
    ``RawEvent.from_hit`` (``prefs.source_ip_field`` etc.), so any ECS-divergent
    deployment is a config change, not a code change. The rule identity uses the
    rule catalog when present (parity with ``RawEvent.from_hit``).
    """
    src = hit.get("_source", {}) or {}
    uid = str(hit.get("_id", "") or "")
    ts_raw = dotted_get(src, prefs.time_field)
    ts = parse_es_timestamp(ts_raw)

    ip = _as_str(dotted_get(src, prefs.source_ip_field))
    user = _as_str(dotted_get(src, prefs.user_field))
    host = _as_str(dotted_get(src, prefs.host_field))

    fallback_rule = _as_str(dotted_get(src, prefs.rule_field))
    if prefs.rule_catalog:
        matched = prefs.match_rule(src)
        rule = matched.name if matched is not None else fallback_rule
    else:
        rule = fallback_rule
    rule_name = _as_str(dotted_get(src, prefs.rule_name_field))

    severity_score = coerce_float(dotted_get(src, prefs.severity_field), 0.0)
    category_uid, class_uid = _classify(src)
    message = _as_str(dotted_get(src, "message")) or _as_str(dotted_get(src, "event.original")) or ""

    return OCSFEvent(
        category_uid=category_uid,
        class_uid=class_uid,
        severity_id=score_to_severity_id(severity_score, _severity_scale(prefs, connector_id)),
        time=to_millis(ts) if ts else 0,
        message=message,
        metadata=Metadata(
            source_type=source_type.value,
            connector=connector_id,
            uid=uid,
            original_time=_as_str(ts_raw),
            product=Product(
                name=_as_str(dotted_get(src, "observer.product")) or _as_str(dotted_get(src, "event.module")),
                vendor_name=_as_str(dotted_get(src, "observer.vendor")),
            ),
        ),
        src_endpoint=Endpoint(ip=ip, hostname=_as_str(dotted_get(src, "source.domain"))),
        device=Device(hostname=host, ip=_as_str(dotted_get(src, "host.ip"))),
        actor_user=User(name=user, domain=_as_str(dotted_get(src, "user.domain"))),
        observables=_observables(ip, user, host),
        finding_title=rule_name,
        rule_uid=rule,
        raw_data=src,
    )


# --------------------------------------------------------------------------- #
# Best-effort generic mapping for arbitrary JSON (webhooks / queues)
# --------------------------------------------------------------------------- #
_IP_ALIASES = ("source.ip", "src_endpoint.ip", "src_ip", "source_ip", "srcip", "ip", "client.ip")
_USER_ALIASES = ("user.name", "actor.user.name", "user", "username", "user_name", "account")
_HOST_ALIASES = ("host.name", "device.hostname", "host", "hostname", "computer", "agent.name")
_RULE_ALIASES = ("rule.id", "rule.name", "signature_id", "rule", "signature", "alert.signature", "event.action")
_RULENAME_ALIASES = ("rule.name", "rule.description", "alert.signature", "title", "name")
_SEV_ALIASES = (
    "event.severity", "severity_score", "severity", "risk_score", "score",
    "priority", "alert.severity",
)
_MSG_ALIASES = ("message", "msg", "event.original", "description", "summary", "alert.signature")
_TS_ALIASES = ("@timestamp", "timestamp", "time", "event.created", "eventTime", "_time")


def _first(record: dict[str, Any], aliases: tuple[str, ...]) -> Any:
    for a in aliases:
        v = dotted_get(record, a)
        if v not in (None, ""):
            return v
    return None


def _mapped_or_first(record: dict[str, Any], field: str, aliases: tuple[str, ...]) -> Any:
    """Prefer an operator-configured path, then fall back to generic aliases."""
    value = dotted_get(record, field)
    if value not in (None, ""):
        return value
    return _first(record, aliases)


def _mapped_severity(raw: Any, severity_map: Mapping[str, float] | None) -> float:
    """The severity score before the ceiling: the source's severity value map when it
    names the raw value (``"*"`` for any value not listed), else the raw number."""
    if severity_map:
        from ..connectors.receivers.formats import severity_key

        key = severity_key(raw)
        if key is not None and key in severity_map:
            return coerce_float(severity_map[key], 0.0)
        if raw is not None and "*" in severity_map:
            return coerce_float(severity_map["*"], 0.0)
    return coerce_float(raw, 0.0)


def record_time_ms(record: dict[str, Any], prefs: Preferences) -> int | None:
    """The record's own time exactly as :func:`generic_to_ocsf` reads it, in epoch
    milliseconds, or ``None`` when it has none Agentic SOC can read (Round 21, SRC-D9).
    Never raises."""
    try:
        ts_raw = _mapped_or_first(record, prefs.time_field, _TS_ALIASES)
        ts = parse_es_timestamp(ts_raw) if ts_raw is not None else None
        return to_millis(ts) if ts else None
    except Exception:  # noqa: BLE001 - an unreadable time reads as none
        return None


def generic_to_ocsf(
    record: dict[str, Any],
    prefs: Preferences,
    *,
    source_type: SourceType = SourceType.WEBHOOK,
    connector_id: str | None = None,
    uid: str | None = None,
    record_index: int = 0,
    severity_map: Mapping[str, float] | None = None,
    fallback_time_ms: int | None = None,
) -> OCSFEvent:
    """Map an arbitrary JSON record to OCSF.

    Probes a wide alias set (covering BOTH ECS field names like ``source.ip`` and
    common generic names like ``src_ip``) for the entities/severity/time the
    engine needs, so it handles ECS-shaped and ad-hoc records alike. The whole
    record is preserved under ``raw_data``. A per-record id (``id``/``_id``/
    ``uuid``/``event.id``) becomes the stable event uid so a batch of distinct
    alerts is never collapsed by id-dedup.

    Round 21 (SRC-D8, SRC-D9): ``severity_map`` turns a vendor's words or inverted
    ladder into numbers on the source's ladder before the declared ceiling applies;
    ``fallback_time_ms`` is the time an event takes when the record has none Agentic SOC
    can read. Neither changes the record, so the event id never moves, and
    ``metadata.original_time`` keeps the raw text. Both default to ``None``, which is
    byte-identical to the behaviour before.
    """
    ip = _as_str(_mapped_or_first(record, prefs.source_ip_field, _IP_ALIASES))
    user = _as_str(_mapped_or_first(record, prefs.user_field, _USER_ALIASES))
    host = _as_str(_mapped_or_first(record, prefs.host_field, _HOST_ALIASES))
    rule = _as_str(_mapped_or_first(record, prefs.rule_field, _RULE_ALIASES))
    rule_name = _as_str(_mapped_or_first(record, prefs.rule_name_field, _RULENAME_ALIASES))
    severity_score = _mapped_severity(
        _mapped_or_first(record, prefs.severity_field, _SEV_ALIASES), severity_map
    )
    message = _as_str(_mapped_or_first(record, prefs.message_field, _MSG_ALIASES)) or ""
    ts_raw = _mapped_or_first(record, prefs.time_field, _TS_ALIASES)
    ts = parse_es_timestamp(ts_raw) if ts_raw is not None else None
    if ts:
        event_time = to_millis(ts)
    elif isinstance(fallback_time_ms, int) and not isinstance(fallback_time_ms, bool) and fallback_time_ms > 0:
        event_time = fallback_time_ms
    else:
        event_time = 0
    event_uid = source_scoped_event_uid(
        connector_id or source_type.value,
        native_uid=uid or native_event_uid(record),
        record=record,
        ordinal=record_index,
    )

    return OCSFEvent(
        category_uid=OCSF_CAT_FINDINGS,
        class_uid=OCSF_CLASS_DETECTION_FINDING,
        severity_id=score_to_severity_id(severity_score, _severity_scale(prefs, connector_id)),
        time=event_time,
        message=message,
        metadata=Metadata(
            source_type=source_type.value,
            connector=connector_id,
            uid=event_uid,
            original_time=_as_str(ts_raw),
        ),
        src_endpoint=Endpoint(ip=ip),
        device=Device(hostname=host),
        actor_user=User(name=user),
        observables=_observables(ip, user, host),
        finding_title=rule_name,
        rule_uid=rule,
        raw_data=record,
    )
