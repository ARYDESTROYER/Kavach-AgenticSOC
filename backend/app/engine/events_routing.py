"""Events routing (Round 19 EVR, D13 to D16): how a cluster from a feed DECLARED as Events reaches a paid
investigation, the events share of the AI budget, the case origin role and Event activity.

``route_decision`` is THE predicate for the routing gate (gate 6 of :mod:`app.engine.forwarding`).
:func:`app.engine.ingest.handle_clusters`, :func:`app.engine.forwarding.explain_forwarding`,
:func:`simulate_routing` and the deferred drain use it; no other code decides routing. Rules, in order:

1. ``cluster.is_alert``: forward, gate ``alert``, any mode (Round 10 behaviour).
2. Not :func:`role_declared` (a member's feed declares no role), or mode ``volume``: the Round 10
   predicate byte for byte (wildcard or an allowlisted rule: gate ``allowlist``; the routing score at
   or above the floor: gate ``volume``; else gate ``risk_floor``).
3. Mode ``signal``: evaluate the six signals (:data:`app.constants.ROUTING_SIGNALS`); forward when any
   fired (gate ``allowlist`` when only the allowlist fired, else ``signal``), else gate ``no_signal``.

Design invariants:

* **#3**: routing only, before any verdict. It never imports ``case_manager`` or calls ``decide()``;
  from :mod:`app.engine.risk` it reads only ``compute_routing_risk`` (through its callers),
  ``_has_asset_context`` and ``_asset_criticality``. ``risk.py`` and ``signatures.py`` are untouched.
* **#4**: nothing is dropped; a cluster that is not forwarded stays a candidate case.
* **#6, #8**: no model call and no provider call. The anomaly is an in-memory read of the realtime
  baseline (never folded here) and the reputation reads the suite's own enrichment cache
  (``enrich:<ip>``), bounded per tick.
* **#9**: every sentence is built in code over configuration and numbers; never a rule value, an
  entity value, an address, a field name or any other log-derived text. Addresses are cache keys only.
"""

from __future__ import annotations

import collections
import ipaddress
import logging
import math
import re
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Literal

from ..config import MODSEC_DETECTION_RULES, Preferences
from ..constants import (
    OPEN_CASE_STATUSES,
    ROUTING_SIGNAL_RANK,
    ROUTING_SIGNALS,
    TERMINAL_CASE_STATUSES,
    ActionType,
)
from ..models import Cluster, RawEvent
from ..utils import dotted_get, iso_now, now_utc, to_millis

logger = logging.getLogger("tlsoc.engine.events_routing")

SignalStateName = Literal["fired", "not_fired", "learning", "unavailable", "off", "not_read", "not_applicable"]

#: The stored ``awaiting_reason`` of a declared event cluster no signal sent (machine text, never shown
#: raw: the Console maps it to its own words).
NO_SIGNAL_REASON = "no routing signal: event clusters go to an investigation on a signal, not on volume"
EVENTS_SHARE_REASON_DAILY = "deferred: event investigations reached their share of the daily AI budget"
EVENTS_SHARE_REASON_MONTHLY = "deferred: event investigations reached their share of the 30-day AI budget"
EVENTS_SHARE_REASONS: tuple[str, ...] = (EVENTS_SHARE_REASON_DAILY, EVENTS_SHARE_REASON_MONTHLY)
#: The deferred prefix every budget or cap hold reason starts with (the drain asks for it).
DEFERRED_PREFIX = "deferred:"

#: The candidate summaries an attach may rewrite when the reason changes (C33).
_CANDIDATE_SUMMARY_PREFIXES: tuple[str, ...] = (
    "Candidate awaiting analysis:", "Event activity:", "Waiting for budget room:",
)
_FLOOR_REASON_RE = re.compile(
    r"^available-signal routing score (\d+(?:\.\d+)?) is below the auto-investigate floor (\d+(?:\.\d+)?)$"
)

#: How many distinct public counterpart addresses one cluster's reputation reading looks up.
REPUTATION_COUNTERPARTS_MAX = 20
#: ECS paths the counterpart addresses are read from (cache keys only, never printed or stored).
_COUNTERPART_PATHS: tuple[str, ...] = ("source.ip", "destination.ip", "related.ip")
#: The asset cooldown remembers at most this many signatures (oldest dropped).
ASSET_COOLDOWN_MAX = 10_000
#: The severity bands each ``severity_signal`` setting fires on.
_SEVERITY_FIRES: dict[str, frozenset[str]] = {
    "high": frozenset({"critical", "high"}),
    "critical": frozenset({"critical"}),
}
_BAND_ORDER: dict[str, int] = {"info": 0, "low": 1, "medium": 2, "high": 3, "critical": 4}


def _num(value: float | int | None) -> str:
    """A number as a sentence prints it: two decimals, trailing zeros dropped (the same rule as
    ``forwarding._score_text``: 32.63, 70, 70.5)."""
    try:
        text = f"{float(value or 0.0):.2f}".rstrip("0").rstrip(".")
    except (TypeError, ValueError):
        return "0"
    return text or "0"


def _float(value: Any) -> float | None:
    """A JSON-safe float (None for a missing, non-number, NaN or infinite value)."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number):
        return None
    return number


# --------------------------------------------------------------------------- #
# Data shapes
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class SignalState:
    signal: str
    state: SignalStateName
    sentence: str
    value: float | None = None
    threshold: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return {"signal": self.signal, "state": self.state, "sentence": self.sentence,
                "value": _float(self.value), "threshold": _float(self.threshold)}


@dataclass(frozen=True)
class AnomalyReading:
    """The realtime baseline for a cluster's signature, read before this tick is folded."""

    warm: bool
    modified_z: float
    median: float
    threshold: float
    n: int
    target: int


@dataclass(frozen=True)
class ReputationReading:
    """The enrichment cache for a cluster's public addresses (never a provider call)."""

    state: Literal["read", "enrichment_off", "unavailable", "limit"]
    addresses: int
    cached: int
    over: int
    threshold: float
    entity_score: float | None


@dataclass(frozen=True)
class SignalReadings:
    anomaly: AnomalyReading | Literal["learning_off", "unavailable"] | None = None   # None: not read
    reputation: ReputationReading | None = None                                       # None: not read


@dataclass(frozen=True)
class RouteDecision:
    forward: bool
    gate: Literal["alert", "allowlist", "signal", "volume", "no_signal", "risk_floor"]
    mode: Literal["signal", "volume"]          # the mode applied to THIS cluster (volume for undeclared roles)
    role_declared: bool
    signals: tuple[SignalState, ...]           # all six in signal mode; () in volume mode
    fired: tuple[str, ...]
    rank: int                                  # max ROUTING_SIGNAL_RANK of the fired signals, 0 when none
    top: str | None = None                     # the fired signal with that rank (the routing counters)

    @property
    def forwarded_by(self) -> str | None:
        return self.gate if self.forward else None


# --------------------------------------------------------------------------- #
# Role declaration and origin
# --------------------------------------------------------------------------- #
def role_declared(cluster: Cluster) -> bool:
    """True when every non-alerts member's feed declares its role explicitly (``RawEvent.role_declared``).
    A cluster without member events reads False (its routing stays Round 10)."""
    members = list(getattr(cluster, "member_events", None) or [])
    if not members:
        return False
    return all(ev.index_role == "alerts" or bool(getattr(ev, "role_declared", False)) for ev in members)


def cluster_origin_role(cluster: Cluster) -> str | None:
    """``alert`` when every member is alerts-role; None when a member's feed declares no role; ``event``
    when no member is alerts-role; else ``mixed``."""
    members = list(getattr(cluster, "member_events", None) or [])
    if not members:
        return "alert" if getattr(cluster, "is_alert", False) else None
    alerts = sum(1 for ev in members if ev.index_role == "alerts")
    if alerts == len(members):
        return "alert"
    if not role_declared(cluster):
        return None
    if alerts == 0:
        return "event"
    return "mixed"


def merge_origin_role(existing: Any, cluster: Cluster) -> str | None:
    """The case's origin after ``cluster`` joins ``existing`` (4.3). No case: the cluster's. Equal or an
    undeclared cluster: unchanged. A legacy case (None) stays None except the inference (C37): an open
    case with no verdict and no decider whose incoming cluster is ``event`` takes ``event``. Different
    known roles: ``mixed``."""
    incoming = cluster_origin_role(cluster)
    if existing is None:
        return incoming
    current = getattr(existing, "origin_role", None)
    if incoming is None or current == incoming:
        return current
    if current is None:
        if incoming == "event" and _legacy_inference_applies(existing):
            return "event"
        return None
    return "mixed"


def origin_inferred(existing: Any, merged: str | None) -> bool:
    """Whether ``merge_origin_role`` just inferred ``event`` for a legacy case (it then carries a history
    entry ``{"ts", "event": "origin_inferred", "origin_role": "event"}``)."""
    return existing is not None and getattr(existing, "origin_role", None) is None and merged == "event"


def _legacy_inference_applies(case: Any) -> bool:
    status = str(getattr(getattr(case, "status", None), "value", getattr(case, "status", "")))
    return (
        status in OPEN_CASE_STATUSES
        and getattr(case, "verdict", None) is None
        and getattr(case, "decision_by", None) is None
    )


def share_subject(existing: Any, cluster: Cluster) -> bool:
    """Whether the events share applies to this cluster: its merged origin is ``event`` (never ``alert``,
    ``mixed`` or None, never a person's Investigate)."""
    return merge_origin_role(existing, cluster) == "event"


# --------------------------------------------------------------------------- #
# Undeclared roles (the Settings Callout, GET /api/events-routing, SRC's badge)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class UndeclaredSource:
    source_id: str
    name: str
    implicit: bool

    def to_dict(self) -> dict[str, Any]:
        return {"source_id": self.source_id, "name": self.name, "implicit": self.implicit}


#: The id the implicit legacy source (an empty ``sources`` list) reads as.
IMPLICIT_SOURCE_ID = "elasticsearch"


def undeclared_role_sources(prefs_or_dict: Any) -> list[UndeclaredSource]:
    """The enabled sources whose records are routed as before 0.2.1 because a feed declares no role.

    An empty ``sources`` list is the implicit legacy source (``implicit=True``). An enabled source is
    undeclared when it is a push source (``ingest_mode`` not ``pull``) whose ``config.role`` is not one of
    ``alerts``, ``events``, ``ignore`` and whose ``index_patterns`` are not all dicts with an explicit
    ``role``; or a pull source whose ``index_patterns`` is absent or holds an enabled entry that is a bare
    string or a dict without ``role``. Works on a raw stored dict and on :class:`Preferences`."""
    if isinstance(prefs_or_dict, dict):
        sources = prefs_or_dict.get("sources")
        raw = [s for s in sources if isinstance(s, dict)] if isinstance(sources, list) else []
        if not isinstance(sources, list) or not sources:
            return [UndeclaredSource(IMPLICIT_SOURCE_ID, "", True)]
    else:
        objs = list(getattr(prefs_or_dict, "sources", None) or [])
        if not objs:
            return [UndeclaredSource(IMPLICIT_SOURCE_ID, "", True)]
        raw = []
        for src in objs:
            try:
                raw.append(src.model_dump(mode="json"))
            except Exception:  # noqa: BLE001 - a foreign object reads as its attributes
                raw.append({
                    "id": getattr(src, "id", ""), "enabled": getattr(src, "enabled", True),
                    "ingest_mode": getattr(getattr(src, "ingest_mode", "pull"), "value",
                                           getattr(src, "ingest_mode", "pull")),
                    "config": dict(getattr(src, "config", {}) or {}),
                    "display_name": getattr(src, "display_name", ""),
                })
    out: list[UndeclaredSource] = []
    for src in raw:
        if src.get("enabled", True) is False:
            continue
        if _source_undeclared(src):
            sid = str(src.get("id") or "")
            name = str(src.get("display_name") or "") or sid
            out.append(UndeclaredSource(sid, name, False))
    return out


def _entries_all_declared(patterns: Any) -> bool:
    if not isinstance(patterns, list) or not patterns:
        return False
    for entry in patterns:
        if isinstance(entry, dict):
            if entry.get("enabled", True) is False:
                continue
            if "role" not in entry:
                return False
        elif isinstance(entry, str):
            if entry:
                return False
        # Any other shape is skipped by the parser; it declares nothing and reads nothing.
    return True


def _source_undeclared(src: dict[str, Any]) -> bool:
    cfg = src.get("config") if isinstance(src.get("config"), dict) else {}
    mode = str(src.get("ingest_mode") or "pull").strip().lower()
    patterns = cfg.get("index_patterns")
    if mode != "pull":
        if str(cfg.get("role") or "").strip().lower() in ("alerts", "events", "ignore"):
            return False
        return not _entries_all_declared(patterns)
    return not _entries_all_declared(patterns)


def push_role_declared(src: Any) -> bool:
    """Whether a PUSH source declares its events' role (``config.role`` one of alerts, events, ignore, or
    every ``index_patterns`` entry a dict with an explicit ``role``): the rule of 4.2, for ``ingest``."""
    if src is None:
        return False
    cfg = getattr(src, "config", None) or {}
    if str(cfg.get("role") or "").strip().lower() in ("alerts", "events", "ignore"):
        return True
    return _entries_all_declared(cfg.get("index_patterns"))


# --------------------------------------------------------------------------- #
# The six signals
# --------------------------------------------------------------------------- #
def _member_band(ev: RawEvent, cluster: Cluster, prefs: Preferences) -> str:
    from .noise_counters import band_for_severity, severity_scale_for_source

    try:
        src = prefs.source_by_id(ev.source_id or cluster.source_id)
        return band_for_severity(ev.severity, severity_scale_for_source(src))
    except Exception:  # noqa: BLE001 - a scale lookup never breaks routing
        return "info"


def _highest_band(cluster: Cluster, prefs: Preferences) -> str:
    best = "info"
    for ev in cluster.member_events or []:
        band = _member_band(ev, cluster, prefs)
        if _BAND_ORDER.get(band, 0) > _BAND_ORDER.get(best, 0):
            best = band
    return best


def _allowlist_signal(cluster: Cluster, prefs: Preferences) -> SignalState:
    allow = set(prefs.auto_forward_allowlist)
    if "*" in allow or any(r in allow for r in cluster.rule_values):
        return SignalState("allowlist", "fired", "a rule is on the auto-forward allowlist")
    return SignalState("allowlist", "not_fired", "no rule is on the auto-forward allowlist")


def _rule_signal(cluster: Cluster, prefs: Preferences) -> SignalState:
    if not prefs.events_routing.mitre_rule_signal:
        return SignalState("rule", "off", "the detection rule signal is off")
    mapped = {
        r.name for r in (prefs.rule_catalog or [])
        if getattr(r, "enabled", True) and [m for m in (r.mitre or []) if str(m).strip()]
    }
    mitre_hits = 0
    modsec_hits = 0
    for ev in cluster.member_events or []:
        rule = ev.rule or ""
        if not rule:
            continue
        if rule in mapped:
            mitre_hits += 1
        elif rule in MODSEC_DETECTION_RULES:
            modsec_hits += 1
    total = mitre_hits + modsec_hits
    if total:
        noun = "event" if total == 1 else "events"
        tail = ("a detection rule mapped to ATT&CK techniques" if mitre_hits
                else "a bundled ModSecurity detection rule")
        return SignalState("rule", "fired", f"{total} {noun} matched {tail}", value=float(total), threshold=1.0)
    return SignalState("rule", "not_fired", "no event matched a detection rule mapped to ATT&CK techniques",
                       value=0.0, threshold=1.0)


def _severity_signal(cluster: Cluster, prefs: Preferences) -> SignalState:
    setting = prefs.events_routing.severity_signal
    if setting == "off":
        return SignalState("severity", "off", "the severity signal is off")
    band = _highest_band(cluster, prefs)
    if band in _SEVERITY_FIRES.get(setting, frozenset()):
        return SignalState("severity", "fired", f"an event is {band} on its source's severity scale",
                           value=float(_BAND_ORDER.get(band, 0)))
    return SignalState("severity", "not_fired", f"the highest event severity is {band}",
                       value=float(_BAND_ORDER.get(band, 0)))


def _reputation_signal(cluster: Cluster, reading: ReputationReading | None) -> SignalState:
    if reading is None:
        return SignalState("reputation", "not_read", "the reputation cache was not read here")
    t = _num(reading.threshold)
    if reading.state == "enrichment_off":
        return SignalState("reputation", "off", "enrichment is off")
    if reading.state == "unavailable":
        return SignalState("reputation", "unavailable", "the reputation cache could not be read")
    if reading.state == "limit" and reading.over < 1:
        return SignalState("reputation", "not_read",
                           "the reputation cache was not read for this cluster in this poll (read limit)")
    if reading.addresses <= 0:
        return SignalState("reputation", "not_applicable", "these events hold no public address")
    if reading.over >= 1:
        return SignalState(
            "reputation", "fired",
            f"{reading.over} of {reading.addresses} public addresses in these events have a cached "
            f"reputation of {t} or more",
            value=float(reading.over), threshold=float(reading.threshold),
        )
    return SignalState(
        "reputation", "not_fired",
        f"none of the {reading.addresses} public addresses in these events has a cached reputation of "
        f"{t} or more ({reading.cached} cached)",
        value=0.0, threshold=float(reading.threshold),
    )


def _anomaly_fires(reading: AnomalyReading, value: float) -> bool:
    if not reading.warm:
        return False
    z = reading.modified_z
    if not (z > reading.threshold):
        return False
    return value >= reading.median + max(3.0, 0.25 * reading.median)


def _anomaly_signal(cluster: Cluster, reading: Any) -> SignalState:
    if reading is None:
        return SignalState("anomaly", "not_read", "the baseline was not read here")
    if reading == "learning_off":
        return SignalState("anomaly", "unavailable", "baseline learning is off")
    if not isinstance(reading, AnomalyReading):
        return SignalState("anomaly", "unavailable", "the baseline could not be read")
    if not reading.warm:
        return SignalState(
            "anomaly", "learning",
            f"the baseline for this hour of the week is still learning ({reading.n} of {reading.target} "
            "observations)",
            value=float(reading.n), threshold=float(reading.target),
        )
    value = float(cluster.count)
    z = reading.modified_z
    if _anomaly_fires(reading, value):
        if math.isinf(z):
            sentence = "the event count is unusual for this hour of the week (far above the usual count)"
        else:
            sentence = (f"the event count is unusual for this hour of the week (modified z {_num(z)}, "
                        f"over {_num(reading.threshold)})")
        return SignalState("anomaly", "fired", sentence, value=_float(z), threshold=float(reading.threshold))
    return SignalState("anomaly", "not_fired", "the event count is within the baseline for this hour of the week",
                       value=_float(z), threshold=float(reading.threshold))


def _asset_signal(
    cluster: Cluster, prefs: Preferences, routing_score: float,
    asset_cooldown: Callable[[str], bool] | None,
) -> SignalState:
    from .risk import _asset_criticality, _has_asset_context

    entity = cluster.entity.value
    if not _has_asset_context(entity, prefs):
        return SignalState("asset", "not_applicable", "the entity has no asset criticality")
    cfg = prefs.events_routing
    crit = float(_asset_criticality(entity, prefs))
    floor = float(prefs.auto_investigate_risk_floor)
    minimum = float(cfg.asset_criticality_min)
    if crit < minimum:
        return SignalState("asset", "not_fired",
                           f"the entity's asset criticality {_num(crit)} is below {_num(minimum)}",
                           value=crit, threshold=minimum)
    if routing_score < floor:
        return SignalState(
            "asset", "not_fired",
            f"the entity is a critical asset ({_num(crit)}) but its routing score {_num(routing_score)} is "
            f"below the floor {_num(floor)}",
            value=float(routing_score), threshold=floor,
        )
    sign = _sign_beyond_volume(cluster, prefs)
    if sign is None:
        return SignalState(
            "asset", "not_fired",
            f"the entity is a critical asset ({_num(crit)}), busy (routing score {_num(routing_score)}, floor "
            f"{_num(floor)}), but shows no sign beyond volume",
            value=float(routing_score), threshold=floor,
        )
    if asset_cooldown is not None and cluster.signature:
        try:
            cooling = bool(asset_cooldown(cluster.signature))
        except Exception:  # noqa: BLE001 - a cooldown lookup never breaks routing
            cooling = False
        if cooling:
            return SignalState(
                "asset", "not_fired",
                f"the entity is a critical asset ({_num(crit)}) but it went to an investigation on this signal "
                f"in the last {int(cfg.asset_cooldown_hours)} hours",
                value=float(routing_score), threshold=floor,
            )
    return SignalState(
        "asset", "fired",
        f"the entity is a critical asset ({_num(crit)}), busy (routing score {_num(routing_score)}, floor "
        f"{_num(floor)}) and shows {sign}",
        value=float(routing_score), threshold=floor,
    )


def _sign_beyond_volume(cluster: Cluster, prefs: Preferences) -> str | None:
    if any(_BAND_ORDER.get(_member_band(ev, cluster, prefs), 0) >= _BAND_ORDER["medium"]
           for ev in cluster.member_events or []):
        return "an event at medium or above"
    rules = len(set(cluster.rule_values or []))
    if rules >= 3:
        return f"{rules} distinct rules"
    return None


def _signal_rank(state: SignalState, cluster: Cluster, prefs: Preferences) -> int:
    if state.signal == "severity":
        key = "severity_critical" if _highest_band(cluster, prefs) == "critical" else "severity_high"
        return ROUTING_SIGNAL_RANK.get(key, 0)
    return ROUTING_SIGNAL_RANK.get(state.signal, 0)


# --------------------------------------------------------------------------- #
# The predicate
# --------------------------------------------------------------------------- #
def route_decision(
    cluster: Cluster,
    prefs: Preferences,
    *,
    routing_score: float,
    readings: SignalReadings | None,
    asset_cooldown: Callable[[str], bool] | None = None,
) -> RouteDecision:
    """THE routing predicate for gate 6 (module docstring). Pure."""
    declared = role_declared(cluster)
    configured = prefs.events_routing.mode
    if cluster.is_alert:
        return RouteDecision(
            forward=True, gate="alert", mode=(configured if declared else "volume"),
            role_declared=declared, signals=(), fired=(), rank=0,
        )
    if not declared or configured == "volume":
        allow = set(prefs.auto_forward_allowlist)
        if "*" in allow or any(r in allow for r in cluster.rule_values):
            return RouteDecision(True, "allowlist", "volume", declared, (), ("allowlist",),
                                 ROUTING_SIGNAL_RANK["allowlist"], "allowlist")
        if routing_score >= prefs.auto_investigate_risk_floor:
            return RouteDecision(True, "volume", "volume", declared, (), (), 0)
        return RouteDecision(False, "risk_floor", "volume", declared, (), (), 0)
    readings = readings or SignalReadings()
    states: dict[str, SignalState] = {
        "allowlist": _allowlist_signal(cluster, prefs),
        "rule": _rule_signal(cluster, prefs),
        "severity": _severity_signal(cluster, prefs),
        "reputation": _reputation_signal(cluster, readings.reputation),
        "anomaly": _anomaly_signal(cluster, readings.anomaly),
        "asset": _asset_signal(cluster, prefs, routing_score, asset_cooldown),
    }
    ordered = tuple(states[name] for name in ROUTING_SIGNALS)
    fired = tuple(s.signal for s in ordered if s.state == "fired")
    ranked = [(_signal_rank(s, cluster, prefs), s.signal) for s in ordered if s.state == "fired"]
    if not fired:
        return RouteDecision(False, "no_signal", "signal", True, ordered, (), 0)
    rank, top = max(ranked, key=lambda pair: pair[0])
    gate = "allowlist" if fired == ("allowlist",) else "signal"
    return RouteDecision(True, gate, "signal", True, ordered, fired, rank, top)


def pure_signals_decide(decision: RouteDecision) -> bool:
    """Whether a decision made without readings is final: forwarded, or not a signal-mode decision."""
    return decision.forward or decision.mode != "signal"


def routing_record(decision: RouteDecision, *, now_ms: int, held: str | None = None) -> dict[str, Any]:
    """The routing decision as recorded on the case and the audit (C08): ``signals`` reduced to
    ``{signal, state, value, threshold}`` with every number a float. A dict in the :class:`CaseRouting`
    shape (numbers and fixed words only, #9). ``held`` (``share`` or ``cap``) names what held a cluster
    the gate sent; the key is written only when set, so a record of a forward or a hold by a gate keeps
    its earlier shape."""
    record = {
        "mode": decision.mode,
        "gate": decision.gate,
        "forwarded_by": decision.forwarded_by,
        "fired": list(decision.fired),
        "rank": int(decision.rank),
        "role_declared": bool(decision.role_declared),
        "decided_at_ms": int(now_ms),
        "signals": [
            {"signal": s.signal, "state": s.state, "value": _float(s.value), "threshold": _float(s.threshold)}
            for s in decision.signals
        ],
    }
    if held in ("share", "cap"):
        record["held"] = held
    return record


def record_changed(stored: Any, record: dict[str, Any], *, now_ms: int, max_age_ms: int = 86_400_000) -> bool:
    """Whether a candidate's stored routing record should be replaced by ``record``: none stored, the
    gate, the fired set or the hold changed, or the stored one is older than 24 hours (4.4 step 7)."""
    if stored is None:
        return True
    gate = getattr(stored, "gate", None) if not isinstance(stored, dict) else stored.get("gate")
    fired = getattr(stored, "fired", None) if not isinstance(stored, dict) else stored.get("fired")
    held = getattr(stored, "held", None) if not isinstance(stored, dict) else stored.get("held")
    at = getattr(stored, "decided_at_ms", 0) if not isinstance(stored, dict) else stored.get("decided_at_ms", 0)
    if gate != record.get("gate") or list(fired or []) != list(record.get("fired") or []):
        return True
    if (held or None) != (record.get("held") or None):
        return True
    try:
        return now_ms - int(at or 0) > max_age_ms
    except (TypeError, ValueError):
        return True


# --------------------------------------------------------------------------- #
# Reasons and summaries
# --------------------------------------------------------------------------- #
def share_reason(window: str | None) -> str:
    return EVENTS_SHARE_REASON_MONTHLY if window == "monthly" else EVENTS_SHARE_REASON_DAILY


def same_reason_band(old: str | None, new: str | None) -> bool:
    """Whether two stored reasons are the same band: two floor reasons with the same floor whose scores
    share their tens (C16, so a score that moves 61.2 to 64.8 does not re-save), else equality."""
    old = old or ""
    new = new or ""
    a = _FLOOR_REASON_RE.match(old)
    b = _FLOOR_REASON_RE.match(new)
    if a and b:
        try:
            return a.group(2) == b.group(2) and int(float(a.group(1)) // 10) == int(float(b.group(1)) // 10)
        except ValueError:
            return old == new
    return old == new


def candidate_summary(reason: str) -> str:
    """The candidate's stored summary for its reason (C33). Every other reason keeps the Round 16 text."""
    if reason == NO_SIGNAL_REASON:
        return "Event activity: no signal sent these events to an investigation."
    if reason in EVENTS_SHARE_REASONS:
        return ("Waiting for budget room: investigations of event clusters stopped at their share of the "
                "AI budget.")
    if reason:
        return f"Candidate awaiting analysis: {reason}."
    return "Candidate cluster awaiting investigation."


def is_candidate_summary(summary: str | None) -> bool:
    text = summary or ""
    return any(text.startswith(prefix) for prefix in _CANDIDATE_SUMMARY_PREFIXES)


# --------------------------------------------------------------------------- #
# Event activity
# --------------------------------------------------------------------------- #
def _status(case: Any) -> str:
    st = getattr(case, "status", None)
    return str(getattr(st, "value", st) or "")


def is_event_activity(case: Any) -> bool:
    """An open case built from event records that no signal sent and nobody picked up (4.3, C02): open,
    ``origin_role == "event"``, no verdict, no decider, no assignee, and a non-empty hold reason that is
    not a budget or cap deferral (a deferred cluster a signal sent stays in Active)."""
    if case is None or _status(case) not in OPEN_CASE_STATUSES:
        return False
    if getattr(case, "origin_role", None) != "event":
        return False
    if getattr(case, "verdict", None) is not None or getattr(case, "decision_by", None) is not None:
        return False
    if str(getattr(case, "assignee", "") or "").strip():
        return False
    reason = str(getattr(case, "awaiting_reason", "") or "")
    return bool(reason) and not reason.startswith(DEFERRED_PREFIX)


def event_activity_entry(now_iso: str, state: str, reason: str | None = None) -> dict[str, Any]:
    entry: dict[str, Any] = {"ts": now_iso, "event": "event_activity", "state": state}
    if reason:
        entry["reason"] = reason
    return entry


def in_event_activity_history(history: list[dict[str, Any]] | None) -> bool:
    """Whether the newest ``event_activity`` mark in ``history`` is ``entered`` (no ``left`` after it)."""
    for entry in reversed(history or []):
        if isinstance(entry, dict) and entry.get("event") == "event_activity":
            return entry.get("state") == "entered"
    return False


def _ts_of(value: Any) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        try:
            return value.isoformat()
        except Exception:  # noqa: BLE001
            return None
    text = str(value)
    return text or None


def _norm_ts(value: str | None) -> float | None:
    from ..utils import parse_es_timestamp

    if not value:
        return None
    try:
        parsed = parse_es_timestamp(value)
    except Exception:  # noqa: BLE001
        parsed = None
    if parsed is None:
        return None
    return parsed.timestamp()


def event_activity_span(case: Any) -> tuple[str | None, str | None, str | None]:
    """``(entered_at, left_at, left_by)`` for a case that was event activity (4.3). ``entered_at`` is the
    newest ``{"event": "event_activity", "state": "entered"}`` history entry; ``left_at`` the earliest
    later mark among an ``event_activity`` ``left`` entry (``routing``), an ``assigned`` or
    ``analyst_action`` entry (``person``, or ``close`` when the action closes it), a ``decision`` entry
    (``run``), a status transition (``close`` for a terminal one, else ``person``) and
    ``acknowledged_at`` (``person``). ``(None, None, None)`` when the case never entered. Pure."""
    history = list(getattr(case, "history", None) or [])
    entered_at: str | None = None
    for entry in reversed(history):
        if isinstance(entry, dict) and entry.get("event") == "event_activity" and entry.get("state") == "entered":
            entered_at = _ts_of(entry.get("ts"))
            break
    if entered_at is None:
        return None, None, None
    start = _norm_ts(entered_at)
    marks: list[tuple[float, str, str]] = []

    def _add(ts: Any, by: str) -> None:
        text = _ts_of(ts)
        stamp = _norm_ts(text)
        if text is None or stamp is None or start is None or stamp < start:
            return
        marks.append((stamp, text, by))

    for entry in history:
        if not isinstance(entry, dict):
            continue
        kind = entry.get("event")
        if kind == "event_activity" and entry.get("state") == "left":
            _add(entry.get("ts"), "routing")
        elif kind == "assigned":
            _add(entry.get("ts"), "person")
        elif kind == "analyst_action":
            action = str(entry.get("action") or "")
            _add(entry.get("ts"), "close" if _closing_action(action) else "person")
        elif kind == "decision":
            _add(entry.get("ts"), "run")
    for transition in getattr(case, "status_history", None) or []:
        to_status = str(getattr(transition, "to_status", None) or (
            transition.get("to_status") if isinstance(transition, dict) else "") or "")
        at = getattr(transition, "at", None) if not isinstance(transition, dict) else transition.get("at")
        _add(at, "close" if to_status in TERMINAL_CASE_STATUSES else "person")
    acknowledged = getattr(case, "acknowledged_at", None)
    if acknowledged is not None:
        _add(acknowledged, "person")
    if not marks:
        return entered_at, None, None
    marks.sort(key=lambda m: m[0])
    _stamp, left_at, left_by = marks[0]
    # A close at the same instant as another mark reads as a close (a bulk close writes both).
    for stamp, text, by in marks:
        if stamp == _stamp and by == "close":
            left_by = "close"
            left_at = text
    return entered_at, left_at, left_by


def _closing_action(action: str) -> bool:
    text = action.lower()
    return text.startswith("close") or text in {"resolve", "resolved", "closed", "close_false_positive",
                                                "close_true_positive", "bulk_close"}


def closed_as_event_activity(case: Any) -> bool:
    """Whether the case was closed while it was event activity (no outcome is learned from such a close)."""
    _entered, _left, left_by = event_activity_span(case)
    return left_by == "close"


# --------------------------------------------------------------------------- #
# The events share
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class EventsShareState:
    share: float
    applies: bool
    reached: bool
    window: Literal["daily", "monthly"] | None
    limit_usd: float | None
    spent_usd: float | None
    monthly_limit_usd: float | None
    reason: Literal["off", "share_off", "no_ceiling", "warn_mode", "applies"]

    def to_dict(self, *, amounts: bool = True) -> dict[str, Any]:
        return {
            "share": self.share, "applies": self.applies, "reached": self.reached, "reason": self.reason,
            "window": self.window,
            "limit_usd": self.limit_usd if amounts else None,
            "spent_usd": self.spent_usd if amounts else None,
            "monthly_limit_usd": self.monthly_limit_usd if amounts else None,
        }


def _positive(value: Any) -> float | None:
    number = _float(value)
    return number if number is not None and number > 0 else None


def events_share_state(*, budget: Any, day_spent: float | None, month_spent: float | None) -> EventsShareState:
    """Where the events share stands (pure, 4.3). ``applies``: the budget is on, the share is below 1.0
    and a positive daily or 30-day ceiling is set. ``reached``: applies and the day's spend (or the 30-day
    spend) reached ``share`` of its ceiling; daily wins when both. A ``None`` spend never reaches (fail
    open, as ``BudgetGate``)."""
    share = _float(getattr(budget, "events_share", 0.6))
    share = 0.6 if share is None else max(0.0, min(1.0, share))
    enabled = bool(getattr(budget, "enabled", False))
    daily = _positive(getattr(budget, "daily_usd", None))
    monthly = _positive(getattr(budget, "monthly_usd", None))
    monthly_limit = round(share * monthly, 6) if monthly is not None else None
    if not enabled:
        return EventsShareState(share, False, False, None, None, None, monthly_limit, "off")
    if share >= 1.0:
        return EventsShareState(share, False, False, None, None, None, monthly_limit, "share_off")
    if daily is None and monthly is None:
        return EventsShareState(share, False, False, None, None, None, None, "no_ceiling")
    reason: Literal["warn_mode", "applies"] = (
        "warn_mode" if str(getattr(budget, "on_exceed", "block")) == "warn" else "applies"
    )
    if daily is not None and day_spent is not None and day_spent >= share * daily:
        return EventsShareState(share, True, True, "daily", round(share * daily, 6), round(day_spent, 6),
                                monthly_limit, reason)
    if monthly is not None and month_spent is not None and month_spent >= share * monthly:
        return EventsShareState(share, True, True, "monthly", monthly_limit, round(month_spent, 6),
                                monthly_limit, reason)
    if daily is not None:
        return EventsShareState(share, True, False, "daily", round(share * daily, 6),
                                None if day_spent is None else round(day_spent, 6), monthly_limit, reason)
    return EventsShareState(share, True, False, "monthly", monthly_limit,
                            None if month_spent is None else round(month_spent, 6), monthly_limit, reason)


def _spent(status: Any, window: str) -> float | None:
    if not isinstance(status, dict):
        return None
    block = status.get(window)
    if not isinstance(block, dict):
        return None
    return _float(block.get("spent"))


class EventsShareTracker:
    """The events share for one ingest call or drain: ``state()`` reads ``budget_gate.status()`` once and
    caches it until ``invalidate()``. ``status()`` already reads a failed ledger as $0; an exception from
    ``status()`` itself reads as no spend (``None``), which never reaches (fail open, C31). No estimate
    is added: a run that starts below the line finishes."""

    def __init__(self, *, budget_gate: Any, prefs: Preferences, context: "EventRoutingContext | None" = None) -> None:
        self._gate = budget_gate
        self._prefs = prefs
        self._ctx = context
        self._state: EventsShareState | None = None

    def invalidate(self) -> None:
        self._state = None

    async def state(self) -> EventsShareState:
        if self._state is not None:
            return self._state
        budget = self._prefs.budget
        day: float | None = None
        month: float | None = None
        gate = self._gate
        if gate is not None and getattr(budget, "enabled", False):
            try:
                status = await gate.status()
                day = _spent(status, "daily")
                month = _spent(status, "monthly")
            except Exception as exc:  # noqa: BLE001 - fail open
                logger.warning("events share: budget status read failed (%s); not limiting", exc)
                day = month = None
        self._state = events_share_state(budget=budget, day_spent=day, month_spent=month)
        if self._ctx is not None:
            self._ctx.observe_share(self._state)
        return self._state

    async def note_reached(self, state: EventsShareState) -> None:
        """Write the ``routing.events_share_reached`` audit row once per UTC day per process."""
        if self._ctx is not None:
            await self._ctx.note_share_reached(state)


# --------------------------------------------------------------------------- #
# The runtime context (built in state.py)
# --------------------------------------------------------------------------- #
def _public_ip(value: Any) -> str | None:
    from ..tools.enrich import _is_public_ip

    if not isinstance(value, str) or not value:
        return None
    text = value.strip()
    try:
        ipaddress.ip_address(text)
    except ValueError:
        return None
    return text if _is_public_ip(text) else None


def counterpart_addresses(cluster: Cluster, limit: int = REPUTATION_COUNTERPARTS_MAX) -> list[str]:
    """Up to ``limit`` distinct public addresses from the members' ``source.ip``, ``destination.ip`` and
    ``related.ip`` (ECS paths), the entity excluded. Cache keys only: never printed or stored (#9)."""
    entity = cluster.entity.value if cluster.entity is not None else ""
    out: list[str] = []
    seen: set[str] = {entity} if entity else set()
    for ev in cluster.member_events or []:
        for path in _COUNTERPART_PATHS:
            raw = dotted_get(ev.source or {}, path)
            values = raw if isinstance(raw, list) else [raw]
            for value in values:
                ip = _public_ip(value)
                if ip is None or ip in seen:
                    continue
                seen.add(ip)
                out.append(ip)
                if len(out) >= limit:
                    return out
    return out


@dataclass
class EventRoutingContext:
    """What routing reads at gate time: the realtime baseline, the enrichment cache, the budget gate (for
    the share) and the audit (for the share's once-a-day row). Attached as
    ``InvestigationPipeline.routing_signals`` (None: no readings, no share, no cooldown). Every read is
    wrapped: an exception gives ``unavailable``, never raises."""

    baseline: Callable[[], Awaitable[Any | None]] | None = None
    cache: Any | None = None
    budget_gate: Callable[[], Any | None] | None = None
    audit: Any | None = None
    reads_per_tick: int = 2000
    _reads_left: int = field(default=2000, init=False, repr=False)
    _cooldown: "collections.OrderedDict[str, float]" = field(
        default_factory=collections.OrderedDict, init=False, repr=False)
    _share_noted_day: str | None = field(default=None, init=False, repr=False)
    #: When the share was last reached after a reading with room (ISO, this process), so the Budget
    #: card names the newest stop of the day even when the once-a-day audit row names an earlier one.
    share_reached_at: str | None = field(default=None, init=False, repr=False)
    _share_room_seen: bool = field(default=True, init=False, repr=False)

    def __post_init__(self) -> None:
        self._reads_left = int(self.reads_per_tick)

    def new_tick(self) -> None:
        """Reset the per-tick cache read allowance."""
        self._reads_left = int(self.reads_per_tick)

    async def readings(self, cluster: Cluster, prefs: Preferences) -> SignalReadings:
        return SignalReadings(
            anomaly=await self._anomaly(cluster, prefs),
            reputation=await self._reputation(cluster, prefs),
        )

    async def _anomaly(self, cluster: Cluster, prefs: Preferences) -> Any:
        if not cluster.signature:
            return None
        if self.baseline is None:
            return "learning_off"
        try:
            engine = await self.baseline()
            if engine is None:
                return "learning_off"
            sig = cluster.signature
            bucket = engine.bucket_for_time(now_utc())
            value = float(cluster.count)
            n, target = engine.warmup(sig, bucket)
            return AnomalyReading(
                warm=bool(engine.is_warm(sig, bucket)),
                modified_z=float(engine.modified_z(sig, bucket, value)),
                median=float(engine.percentiles(sig, bucket)[0]),
                threshold=float(getattr(prefs.baseline, "modified_z_threshold", 3.5)),
                n=int(n), target=int(target),
            )
        except Exception as exc:  # noqa: BLE001 - a baseline read never breaks routing
            logger.debug("routing anomaly read failed: %s", exc)
            return "unavailable"

    async def _reputation(self, cluster: Cluster, prefs: Preferences) -> ReputationReading | None:
        threshold = float(getattr(prefs.threat_context, "ioc_malicious_threshold", 50))
        if not prefs.enrichment.enabled:
            return ReputationReading("enrichment_off", 0, 0, 0, threshold, None)
        if self.cache is None:
            return ReputationReading("unavailable", 0, 0, 0, threshold, None)
        try:
            addresses: list[str] = []
            entity_ip = _public_ip(cluster.entity.value) if cluster.entity is not None else None
            if entity_ip:
                addresses.append(entity_ip)
            addresses.extend(counterpart_addresses(cluster))
            cached = over = 0
            entity_score: float | None = None
            limited = False
            for ip in addresses:
                if self._reads_left <= 0:
                    limited = True
                    break
                self._reads_left -= 1
                hit = await self.cache.get_json("enrich:" + ip)
                if not isinstance(hit, dict):
                    continue
                cached += 1
                score = _float(hit.get("reputation_score"))
                if ip == entity_ip:
                    entity_score = score
                if score is not None and score >= threshold:
                    over += 1
            state: Literal["read", "limit"] = "limit" if limited and over < 1 else "read"
            return ReputationReading(state, len(addresses), cached, over, threshold, entity_score)
        except Exception as exc:  # noqa: BLE001 - a cache read never breaks routing
            logger.debug("routing reputation read failed: %s", exc)
            return ReputationReading("unavailable", 0, 0, 0, threshold, None)

    def share_tracker(self, prefs: Preferences) -> EventsShareTracker:
        gate = None
        if self.budget_gate is not None:
            try:
                gate = self.budget_gate()
            except Exception:  # noqa: BLE001
                gate = None
        return EventsShareTracker(budget_gate=gate, prefs=prefs, context=self)

    def asset_cooldown(self, signature: str, *, hours: int = 24) -> bool:
        stamp = self._cooldown.get(signature)
        if stamp is None:
            return False
        return (time.monotonic() - stamp) < max(0, int(hours)) * 3600

    def cooldown_for(self, prefs: Preferences) -> Callable[[str], bool]:
        hours = int(prefs.events_routing.asset_cooldown_hours)
        return lambda signature: self.asset_cooldown(signature, hours=hours)

    def note_asset_forward(self, signature: str) -> None:
        if not signature:
            return
        self._cooldown.pop(signature, None)
        self._cooldown[signature] = time.monotonic()
        while len(self._cooldown) > ASSET_COOLDOWN_MAX:
            self._cooldown.popitem(last=False)

    def observe_share(self, state: EventsShareState) -> None:
        """A share reading with room arms the next reach to record its own time."""
        if not state.reached:
            self._share_room_seen = True

    def reached_at_today(self) -> str | None:
        """The newest reach of the share in this process today (ISO), or None."""
        at = self.share_reached_at
        if at and at[:10] == now_utc().strftime("%Y-%m-%d"):
            return at
        return None

    async def note_share_reached(self, state: EventsShareState) -> None:
        """The ``routing.events_share_reached`` row, once per UTC day per process (no amounts, C24). Each
        reach after a reading with room records its time in memory (``share_reached_at``)."""
        day = now_utc().strftime("%Y-%m-%d")
        if self._share_room_seen or not (self.share_reached_at or "").startswith(day):
            self.share_reached_at = iso_now()
            self._share_room_seen = False
        if self._share_noted_day == day:
            return
        self._share_noted_day = day
        if self.audit is None:
            return
        pct = int(round(state.share * 100))
        window = state.window or "daily"
        budget_words = "the daily budget" if window == "daily" else "the 30-day budget"
        spend_words = "the day's AI spend" if window == "daily" else "the 30-day AI spend"
        try:
            await self.audit.record(
                action_type=ActionType.DECISION, surface="automated_scan", actor="pipeline",
                actor_type="system", outcome="success", action="routing.events_share_reached",
                tool_input={"share": state.share, "window": window, "utc_day": day},
                result_summary=(f"{spend_words} reached {pct}% of {budget_words}; event clusters wait as "
                                "deferred candidates"),
            )
        except Exception as exc:  # noqa: BLE001 - the row is best effort; routing goes on
            logger.warning("could not audit the events share: %s", exc)


# --------------------------------------------------------------------------- #
# Preview (SRC's C19 and C20, when built)
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class RoutingPreview:
    mode: str
    clusters: int
    alert_clusters: int
    event_clusters: int
    undeclared_clusters: int
    forwarded: int
    forwarded_by_signal: dict[str, int]
    held: int
    not_read: tuple[str, ...]


def simulate_routing(events: list[RawEvent], prefs: Preferences) -> RoutingPreview:
    """Correlate ``events`` and route each cluster with no readings (pure): what routing would do."""
    from .correlation import correlate
    from .risk import compute_routing_risk

    clusters = correlate(events, prefs)
    alert = event = undeclared = forwarded = held = 0
    by_signal: dict[str, int] = {}
    for cluster in clusters:
        origin = cluster_origin_role(cluster)
        if cluster.is_alert:
            alert += 1
        elif origin is None:
            undeclared += 1
        else:
            event += 1
        score = compute_routing_risk(cluster, prefs, reputation=None).total
        decision = route_decision(cluster, prefs, routing_score=score, readings=None)
        if decision.forward:
            forwarded += 1
            key = decision.fired[0] if decision.fired else decision.gate
            by_signal[key] = by_signal.get(key, 0) + 1
        else:
            held += 1
    return RoutingPreview(
        mode=prefs.events_routing.mode, clusters=len(clusters), alert_clusters=alert, event_clusters=event,
        undeclared_clusters=undeclared, forwarded=forwarded, forwarded_by_signal=by_signal, held=held,
        not_read=("reputation", "anomaly"),
    )


def now_ms() -> int:
    return to_millis(now_utc())
