"""The last test report and key check of each source (Round 19 SRC, sources SPEC 4.9,
D11).

Storage (the zero-migration KV pattern of ``stores/chat_starters.py``; no new index or
table, #12): ONE document per source, ``(SOURCE_TESTS_NS, "s-<sha256(source_id)>")`` so
a source id never becomes a key or a field name, holding ``{"schema": 1,
"source_test_store": "source_tests", "source_test_json": "<canonical JSON>", "_rev": n}``.
The JSON is ``{"source_id", "report": SourceTestReport | null, "key_posture":
SourceKeyPosture | null}``, at most :data:`REPORT_MAX_BYTES` (48 KiB): over it the
``metrics`` of ``info`` and ``pass`` checks go first, then summaries and remediations
are cut to 200 characters, then ``skipped`` and ``info`` checks go.

It never holds an event, a sample, a value, a host or dataset name, a secret, a call
body or a URL with credentials: a stored check is ``SourceTestCheckStored``. Writes are
strict compare-and-set (``put_if_strict``, four retries) under a per-key lock; reads go
through a per-process cache that every write of this process invalidates. The store is
built over the ACTIVE KV, so in Demo mode the Demo stack's KV holds it. Cleared when the
source is deleted, by the sources reset (``engine/reset._clear_source_tests``) and by
the factory reset's purge.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import weakref
from typing import Any

from ..constants import SOURCE_TESTS_NS
from ..models_sources import SourceKeyPosture, SourceTestReport
from .base import KVStore

STORE_TAG_FIELD = "source_test_store"
JSON_FIELD = "source_test_json"
SCHEMA = 1
REPORT_MAX_BYTES = 49152
CAS_RETRIES = 4
TRIM_TEXT_CHARS = 200
#: ``{id(kv): (a weak reference to the KV, a weak reference to its store)}`` (I73). The KV
#: holds its store in an attribute, one cycle the collector frees with the KV, so the
#: registry never keeps a KV, or what it holds, alive: a ``weakref.finalize`` on the KV
#: removes its entry, and a lookup checks the entry is this KV's, not a dead one's.
_STORES: dict[int, tuple[Any, Any]] = {}


class SourceTestStoreUnavailable(RuntimeError):
    """The store could not be read or written."""


def key_for(source_id: str) -> str:
    return "s-" + hashlib.sha256(str(source_id).encode("utf-8")).hexdigest()[:40]


def _rev(doc: dict[str, Any] | None) -> int:
    try:
        return max(0, int((doc or {}).get("_rev", 0)))
    except (TypeError, ValueError):
        return 0


def _size(payload: dict[str, Any]) -> int:
    return len(json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))


def fit(payload: dict[str, Any]) -> dict[str, Any]:
    """``payload`` within :data:`REPORT_MAX_BYTES` by the SPEC 4.9 trimming order."""
    if _size(payload) <= REPORT_MAX_BYTES:
        return payload
    report = payload.get("report")
    if isinstance(report, dict):
        for check in report.get("checks") or []:
            if check.get("status") in ("info", "pass"):
                check["metrics"] = {}
        if _size(payload) <= REPORT_MAX_BYTES:
            return payload
        for check in report.get("checks") or []:
            for key in ("summary", "remediation"):
                if isinstance(check.get(key), str):
                    check[key] = check[key][:TRIM_TEXT_CHARS]
        if _size(payload) <= REPORT_MAX_BYTES:
            return payload
        report["checks"] = [c for c in report.get("checks") or [] if c.get("status") not in ("skipped", "info")]
    if _size(payload) > REPORT_MAX_BYTES and isinstance(report, dict):
        report["checks"] = [c for c in report.get("checks") or [] if c.get("status") == "fail"][:20]
    return payload


def _forget(stack: int, kv_ref: Any) -> None:
    """The KV registered under ``stack`` went: drop its entry, never one a KV that took
    its id since holds (I73)."""
    entry = _STORES.get(stack)
    if entry is not None and entry[0] is kv_ref:
        _STORES.pop(stack, None)


def source_test_store_for(kv: KVStore) -> "SourceTestStore":
    """THE store over ``kv`` (one per KV, so its per-key locks serialise this process)."""
    stack = id(kv)
    entry = _STORES.get(stack)
    if entry is not None and entry[0]() is kv:
        store = entry[1]()
        if store is not None:
            return store
    kv_ref = weakref.ref(kv)
    store = SourceTestStore(kv)
    try:
        vars(kv)["_own_source_test_store"] = store
    except TypeError:  # no attributes of its own: the registry holds the store, as before I73
        _STORES[stack] = (kv_ref, lambda: store)
    else:
        _STORES[stack] = (kv_ref, weakref.ref(store))
    weakref.finalize(kv, _forget, stack, kv_ref).atexit = False
    return store


class SourceTestStore:
    def __init__(self, kv: KVStore) -> None:
        self._kv = kv
        self._locks: dict[str, asyncio.Lock] = {}
        self._cache: dict[str, dict[str, Any]] = {}

    def _lock_for(self, key: str) -> asyncio.Lock:
        lock = self._locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[key] = lock
        return lock

    async def _strict_get(self, key: str) -> dict[str, Any] | None:
        getter = getattr(self._kv, "get_strict", None)
        try:
            value = await getter(SOURCE_TESTS_NS, key) if callable(getter) else await self._kv.get(SOURCE_TESTS_NS, key)
        except Exception as exc:  # noqa: BLE001
            raise SourceTestStoreUnavailable("The source test store could not be read.") from exc
        if value is not None and not isinstance(value, dict):
            raise SourceTestStoreUnavailable("The source test store returned an invalid document.")
        return copy.deepcopy(value)

    async def _strict_put_if(self, key: str, value: dict[str, Any], expected: int) -> bool:
        writer = getattr(self._kv, "put_if_strict", None)
        try:
            return bool(await writer(SOURCE_TESTS_NS, key, value, expected) if callable(writer)
                        else await self._kv.put_if(SOURCE_TESTS_NS, key, value, expected))
        except Exception as exc:  # noqa: BLE001
            raise SourceTestStoreUnavailable("The source test store could not be saved.") from exc

    @staticmethod
    def _decode(doc: dict[str, Any] | None) -> dict[str, Any]:
        raw = (doc or {}).get(JSON_FIELD)
        if not isinstance(raw, str) or not raw:
            return {}
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError):
            return {}
        return parsed if isinstance(parsed, dict) else {}

    async def read(self, source_id: str, *, cached: bool = True) -> dict[str, Any]:
        """``{"source_id", "report", "key_posture"}`` as stored (``{}`` when none)."""
        key = key_for(source_id)
        if cached and key in self._cache:
            return copy.deepcopy(self._cache[key])
        payload = self._decode(await self._strict_get(key))
        self._cache[key] = copy.deepcopy(payload)
        return payload

    async def report(self, source_id: str, *, cached: bool = True) -> SourceTestReport | None:
        raw = (await self.read(source_id, cached=cached)).get("report")
        if not isinstance(raw, dict):
            return None
        try:
            return SourceTestReport.model_validate(raw)
        except Exception:  # noqa: BLE001 (an unreadable report reads as none)
            return None

    async def posture(self, source_id: str, *, cached: bool = True) -> SourceKeyPosture | None:
        raw = (await self.read(source_id, cached=cached)).get("key_posture")
        if not isinstance(raw, dict):
            return None
        try:
            return SourceKeyPosture.model_validate(raw)
        except Exception:  # noqa: BLE001
            return None

    async def _write(self, source_id: str, change: Any) -> dict[str, Any]:
        key = key_for(source_id)
        async with self._lock_for(key):
            for _attempt in range(CAS_RETRIES):
                current = await self._strict_get(key)
                expected = _rev(current)
                payload = change(self._decode(current))
                doc: dict[str, Any] = {"schema": SCHEMA, STORE_TAG_FIELD: SOURCE_TESTS_NS, "_rev": expected + 1}
                if payload:
                    payload = fit({"source_id": str(source_id), "report": payload.get("report"),
                                   "key_posture": payload.get("key_posture")})
                    doc[JSON_FIELD] = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                if await self._strict_put_if(key, doc, expected):
                    self._cache[key] = copy.deepcopy(payload or {})
                    return payload or {}
            self._cache.pop(key, None)
        raise SourceTestStoreUnavailable("The source test store changed too quickly; retry.")

    async def put_report(self, source_id: str, report: SourceTestReport) -> dict[str, Any]:
        dumped = report.model_dump(mode="json")
        return await self._write(source_id, lambda cur: {**cur, "report": dumped})

    async def put_posture(self, source_id: str, posture: SourceKeyPosture) -> dict[str, Any]:
        dumped = posture.model_dump(mode="json")
        return await self._write(source_id, lambda cur: {**cur, "key_posture": dumped})

    async def delete(self, source_id: str) -> bool:
        """Blank the source's document (the KV has no delete). True when there was one."""
        current = await self.read(source_id, cached=False)
        if not current:
            return False
        await self._write(source_id, lambda _cur: {})
        return True

    def invalidate(self) -> None:
        self._cache.clear()


__all__ = [
    "JSON_FIELD",
    "REPORT_MAX_BYTES",
    "STORE_TAG_FIELD",
    "SourceTestStore",
    "SourceTestStoreUnavailable",
    "fit",
    "key_for",
    "source_test_store_for",
]
