"""Process-local state of the push receivers (Round 19 SRC, sources SPEC 4.5).

``{source_id: {state, since, error, restarts, bound, auth_failures}}``: the receiver
supervisor (``state._run_receiver``) marks ``running`` before ``start``, ``retrying``
with the redacted error on an exception and ``stopped`` on a return; the syslog
listener marks ``listening`` with the bound address; HTTP receivers read ``route``; the
``/api/ingest/{id}`` handler counts refused credentials. The listener self-check (R4)
sends one datagram carrying :func:`nonce` that the receiver drops (never emitted) and
marks received here. Advisory only: nothing here feeds a case or ``decide()`` (#3).
"""

from __future__ import annotations

import secrets
import time
from typing import Any

from ..utils import now_utc

_STATUS: dict[str, dict[str, Any]] = {}
_NONCE = secrets.token_hex(8)
_NONCE_SEEN: dict[str, float] = {}
NONCE_PREFIX = "agentic-soc-listener-check"


def nonce() -> str:
    """The per-process listener-check token."""
    return f"{NONCE_PREFIX} {_NONCE}"


def is_check_datagram(payload: Any) -> bool:
    """Whether ``payload`` is this process's listener check (dropped, never emitted)."""
    if isinstance(payload, (bytes, bytearray)):
        text = bytes(payload[:120]).decode("utf-8", "ignore")
    elif isinstance(payload, str):
        text = payload[:120]
    else:
        return False
    return text.strip() == nonce()


def note_check_seen(source_id: str) -> None:
    _NONCE_SEEN[str(source_id)] = time.monotonic()


def check_seen_since(source_id: str, since: float) -> bool:
    return _NONCE_SEEN.get(str(source_id), 0.0) >= since


def _entry(source_id: str) -> dict[str, Any]:
    entry = _STATUS.get(str(source_id))
    if entry is None:
        entry = {"state": "not_started", "since": None, "error": None, "restarts": 0, "bound": None,
                 "auth_failures": 0}
        _STATUS[str(source_id)] = entry
    return entry


def _redacted(text: str) -> str:
    from ..audit.changes import redact_text

    cleaned, _removed = redact_text(str(text))
    return cleaned[:300]


def mark_running(source_id: str) -> None:
    entry = _entry(source_id)
    entry.update(state="running", since=now_utc().isoformat(), error=None, bound=None)


def mark_listening(source_id: str, bound: str) -> None:
    entry = _entry(source_id)
    entry.update(state="listening", since=now_utc().isoformat(), error=None, bound=str(bound)[:200])


def mark_retrying(source_id: str, error: BaseException | str) -> None:
    entry = _entry(source_id)
    entry["restarts"] = int(entry.get("restarts") or 0) + 1
    entry.update(state="retrying", since=now_utc().isoformat(), bound=None,
                 error=_redacted(f"{type(error).__name__}: {error}" if isinstance(error, BaseException) else error))


def mark_stopped(source_id: str) -> None:
    entry = _entry(source_id)
    entry.update(state="stopped", since=now_utc().isoformat(), bound=None)


def note_auth_failure(source_id: str) -> None:
    entry = _entry(source_id)
    entry["auth_failures"] = int(entry.get("auth_failures") or 0) + 1


def forget(source_id: str) -> None:
    _STATUS.pop(str(source_id), None)


def get(source_id: str) -> dict[str, Any] | None:
    entry = _STATUS.get(str(source_id))
    return dict(entry) if entry is not None else None


def reset() -> None:
    """Tests only."""
    _STATUS.clear()
    _NONCE_SEEN.clear()
