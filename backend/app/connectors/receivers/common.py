"""Shared base for push receivers that normalise *payloads* (bytes/str/dict).

Almost every push transport — webhook, syslog, Kafka, SQS, S3, … — ultimately
hands us an opaque payload (an HTTP body, a syslog datagram, a broker message, an
object's bytes) in one of the common log formats. :class:`PayloadReceiver`
factors out the one normalisation pipeline they all share:

    payload  →  records_from_payload()  →  prepare_records()  →  generic_to_ocsf()  →  RawEvent.from_ocsf()

Concrete receivers only implement the TRANSPORT (``start``/``stop``) and set
``source_type`` + ``manifest``. ``parse`` and ``_emit_payload`` are inherited, so
the engine and unit tests can drive them with raw bytes and no socket/broker.

Round 21 (SRC part 1) adds three things every payload receiver gains at once:

* the records envelope (``config.records_path``): ``{"Records": [...]}`` reads as one
  record per entry, unwrapped before record ordinals are assigned (SRC-D7);
* the severity value map (``config.severity_value_map``) passed to ``generic_to_ocsf``
  (SRC-D8);
* the time chain for a record whose own time cannot be read: a time read from the
  message, the queue's own time, or the time Agentic SOC received it (SRC-D9). The
  fallback reaches the normaliser through a context variable, :func:`fallback_clock`,
  so no transport or webhook code needs to pass it down.
"""

from __future__ import annotations

import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any, Literal

from ...config import Preferences
from ...constants import SourceType
from ...models import RawEvent
from ...ocsf import OCSFEvent, generic_to_ocsf, record_time_ms
from ..base import EmitFn, PushReceiver
from .formats import (
    clean_severity_value_map,
    message_time_ms,
    records_from_payload,
    records_path_from_config,
    unwrap_records,
)

#: Where an event's time came from (SRC SPEC 4.2): the record itself, a time read from
#: the message, the queue's own time, or the time Agentic SOC received the payload.
TimeSource = Literal["record", "message", "transport", "received"]

_FALLBACK_CLOCK: ContextVar[tuple[int, str] | None] = ContextVar("receiver_fallback_clock", default=None)


def _positive_ms(value: Any) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        return None
    return value


@contextmanager
def fallback_clock(ms: Any, source: Literal["transport", "received"]) -> Iterator[None]:
    """Set the fallback time for the payloads parsed inside this block.

    ``ms`` is epoch milliseconds; a value that is not a positive integer clears the
    fallback for the block, so the time received applies. Nested blocks restore the
    outer value on exit."""
    valid = _positive_ms(ms)
    token = _FALLBACK_CLOCK.set((valid, source) if valid is not None else None)
    try:
        yield
    finally:
        _FALLBACK_CLOCK.reset(token)


def _fallback_time() -> tuple[int, str]:
    """The fallback for one payload: the context's clock when set, else now (received)."""
    value = _FALLBACK_CLOCK.get()
    if value is not None and _positive_ms(value[0]) is not None:
        return value
    return int(time.time() * 1000), "received"


def epoch_ms(value: Any) -> int | None:
    """A transport's time as epoch milliseconds, or ``None`` (never raises).

    Accepts a ``datetime`` (naive reads as UTC), an integer or float of epoch
    milliseconds, or ISO text."""
    try:
        if value is None or isinstance(value, bool):
            return None
        if isinstance(value, datetime):
            moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
            return _positive_ms(int(moment.timestamp() * 1000))
        if isinstance(value, (int, float)):
            return _positive_ms(int(value))
        if isinstance(value, str) and value.strip():
            from ...utils import parse_es_timestamp, to_millis

            parsed = parse_es_timestamp(value.strip())
            return _positive_ms(to_millis(parsed)) if parsed is not None else None
    except (ValueError, OverflowError, OSError, TypeError):
        return None
    return None


class PayloadReceiver(PushReceiver):
    """A :class:`PushReceiver` whose payloads are parseable log formats.

    Subclasses set ``source_type`` and implement ``manifest``/``start``/``stop``.
    The ``format_hint`` config field (when present) pins the parser; otherwise the
    format is sniffed per payload. Everything is preserved under OCSF ``raw_data``
    so nothing is lost.
    """

    #: Default parser hint; overridden per-instance from config when present.
    default_hint: str | None = None

    # The Add a source flow persists mapping suggestions under this focused config object.
    # Push receivers must apply the same precedence as the Elastic pull connector:
    # explicit ``field_mappings_extra`` -> legacy top-level source config -> global
    # Preferences.  Keeping this list allow-listed prevents arbitrary source config
    # from becoming a Preferences override.
    _FIELD_MAPPING_KEYS = (
        "source_ip_field",
        "user_field",
        "host_field",
        "message_field",
        "severity_field",
        "rule_field",
        "rule_name_field",
        "time_field",
    )

    def _hint(self) -> str | None:
        """Resolve the format hint for this instance from its config."""
        hint = self.config.get("format_hint") or self.config.get("format")
        if hint in (None, "", "auto"):
            return self.default_hint
        return str(hint)

    def _effective_prefs(self, prefs: Preferences) -> Preferences:
        """Overlay this source instance's saved field mappings onto ``prefs``."""
        overrides = {
            key: self.config[key]
            for key in self._FIELD_MAPPING_KEYS
            if self.config.get(key) not in (None, "")
        }
        extra = self.config.get("field_mappings_extra")
        if isinstance(extra, dict):
            for key in self._FIELD_MAPPING_KEYS:
                value = extra.get(key)
                if value not in (None, ""):
                    overrides[key] = value
        return prefs.model_copy(update=overrides) if overrides else prefs

    def _severity_map(self) -> dict[str, float] | None:
        """The source's usable severity value map, or ``None`` (never raises)."""
        try:
            return clean_severity_value_map(self.config.get("severity_value_map"))
        except Exception:  # noqa: BLE001 - a bad map reads as none
            return None

    def prepare_records(self, records: list[Any]) -> list[Any]:
        """The records the normaliser numbers: one per entry of a records envelope when
        the source names its list field (``config.records_path``), else unchanged. A
        syslog source never unwraps: the server refuses the key there (SRC-D7), so a
        stored value is ignored at read."""
        key = records_path_from_config(self.config)
        if key is None or self.source_type == SourceType.SYSLOG:
            return records
        return unwrap_records(records, key)

    def normalise_ocsf(
        self, prepared: list[Any], prefs: Preferences
    ) -> list[tuple[OCSFEvent, TimeSource]]:
        """Normalise records that went through :meth:`prepare_records`, with where each
        event's time came from. The ordinal of a record is its index in ``prepared``, so
        a retried payload gives the same event ids."""
        return list(self._iter_normalised(prepared, prefs))

    def _iter_normalised(
        self, prepared: list[Any], prefs: Preferences
    ) -> Iterator[tuple[OCSFEvent, TimeSource]]:
        """Yield each record's event as it is built (integration finding PERF-1), so a
        caller that keeps only the :class:`RawEvent` lets each OCSF event go at once
        instead of holding every one of a large payload. The prefs, the fallback clock
        and the severity map are read at the first ``next()``, which a caller makes
        inside any :func:`fallback_clock` block it opened."""
        effective = self._effective_prefs(prefs)
        clock_ms, clock_source = _fallback_time()
        severity_map = self._severity_map()
        for ordinal, record in enumerate(prepared):
            if not isinstance(record, dict):
                record = {"message": str(record)}
            fallback: int | None
            source: str
            if record_time_ms(record, effective) is not None:
                fallback, source = None, "record"
            else:
                hint = message_time_ms(record)
                if hint:
                    fallback, source = hint, "message"
                else:
                    fallback, source = clock_ms, clock_source
            ev = generic_to_ocsf(
                record,
                effective,
                source_type=self.source_type,
                connector_id=self.connector_id,
                record_index=ordinal,
                severity_map=severity_map,
                fallback_time_ms=fallback,
            )
            yield ev, source  # type: ignore[misc]

    def _normalise_records(
        self, records: list[dict[str, Any]], prefs: Preferences
    ) -> list[RawEvent]:
        """Normalise decoded records with source mapping + deterministic ids, one record
        at a time: each OCSF event is dropped once its RawEvent exists."""
        return [RawEvent.from_ocsf(ev) for ev, _ in self._iter_normalised(self.prepare_records(records), prefs)]

    def parse(self, payload: bytes | str | dict[str, Any], prefs: Preferences) -> list[RawEvent]:
        """Normalise one pushed payload into a list of :class:`RawEvent`.

        Accepts bytes/str (any supported log format) OR an already-decoded dict /
        list-of-dicts (e.g. a broker that hands back JSON objects). Never raises:
        malformed input becomes a best-effort low-fidelity event so no alert is
        silently dropped (non-negotiable #4 spirit)."""
        records = self._records(payload)
        return self._normalise_records(records, prefs)

    def _records(self, payload: bytes | str | dict[str, Any]) -> list[dict[str, Any]]:
        """Turn a payload into generic dict records (the parsing seam)."""
        if isinstance(payload, dict):
            return [payload]
        if isinstance(payload, list):
            return [r if isinstance(r, dict) else {"message": str(r)} for r in payload]
        return records_from_payload(payload, hint=self._hint())

    async def _emit_payload(
        self,
        payload: bytes | str | dict[str, Any],
        prefs: Preferences,
        emit: EmitFn,
        *,
        transport_ms: int | None = None,
    ) -> int:
        """Normalise ``payload`` and deliver the batch via ``emit``.

        Returns the number of events emitted (0 when the payload yields none, so a
        consume loop can decide whether to commit/ack). Errors in normalisation
        are contained (never raised) so a single bad message can't kill a loop.

        ``transport_ms`` (Round 21, SRC-D27) is the queue's own time for this payload;
        a record with no readable time takes it instead of the time received. The
        context is set inside this coroutine, so a transport that schedules it from
        another thread still carries it."""
        if _positive_ms(transport_ms) is not None:
            with fallback_clock(transport_ms, "transport"):
                events = self.parse(payload, prefs)
        else:
            events = self.parse(payload, prefs)
        if events:
            await emit(events)
        return len(events)


__all__ = ["PayloadReceiver", "TimeSource", "epoch_ms", "fallback_clock"]
