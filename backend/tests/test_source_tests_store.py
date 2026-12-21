"""Round 19 SRC (D11, sources SPEC 4.9): the ``source_tests`` KV namespace.

One secret-free document per source; the 48 KiB trimming order; strict compare-and-set
with a retry; deleting the source and both resets clear it; nothing secret or valued
is stored.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.constants import SOURCE_TESTS_NS
from app.models_sources import SourceKeyPosture, SourceTestCheckStored, SourceTestReport
from app.stores.source_tests import (
    JSON_FIELD,
    REPORT_MAX_BYTES,
    SourceTestStore,
    fit,
    key_for,
)


class _KV:
    def __init__(self) -> None:
        self.docs: dict[tuple[str, str], dict[str, Any]] = {}
        self.fail_next_put = 0

    async def get(self, ns: str, key: str) -> dict[str, Any] | None:
        return self.docs.get((ns, key))

    async def put(self, ns: str, key: str, value: dict[str, Any]) -> None:
        self.docs[(ns, key)] = value

    async def put_if(self, ns: str, key: str, value: dict[str, Any], expected: int) -> bool:
        if self.fail_next_put:
            self.fail_next_put -= 1
            return False
        current = self.docs.get((ns, key)) or {}
        if int(current.get("_rev", 0)) != int(expected):
            return False
        self.docs[(ns, key)] = value
        return True


def _report(n: int = 5, summary: str = "ok") -> SourceTestReport:
    checks = [SourceTestCheckStored(id=f"C{i % 20 + 1}", group="data", title="t", status="pass" if i % 3 else "info",
                                    summary=summary, remediation=summary, metrics={"n": i}) for i in range(n)]
    return SourceTestReport(source_id="s1", run_id="a" * 32, actor="alice", started_at="x", finished_at="y",
                            source_type="elasticsearch", endpoint="https://es:9200", config_hash="0" * 16,
                            complete=True, overall="ready", counts={"pass": n}, checks=checks)


async def test_round_trip_key_and_tag() -> None:
    kv = _KV()
    store = SourceTestStore(kv)
    await store.put_report("s1", _report())
    await store.put_posture("s1", SourceKeyPosture(status="ok", sentence="Its key is read only."))
    doc = kv.docs[(SOURCE_TESTS_NS, key_for("s1"))]
    assert key_for("s1").startswith("s-") and len(key_for("s1")) == 42 and "s1" not in key_for("s1")
    assert doc["source_test_store"] == "source_tests" and doc["_rev"] == 2
    assert (await store.report("s1", cached=False)).run_id == "a" * 32
    assert (await store.posture("s1", cached=False)).status == "ok"


async def test_trimming_order() -> None:
    big = _report(200, summary="x" * 400)
    payload = {"source_id": "s1", "report": big.model_dump(mode="json"), "key_posture": None}
    trimmed = fit(payload)
    assert len(json.dumps(trimmed, separators=(",", ":")).encode()) <= REPORT_MAX_BYTES
    checks = trimmed["report"]["checks"]
    assert all(c["metrics"] == {} for c in checks if c["status"] in ("info", "pass"))
    assert all(len(c["summary"]) <= 200 for c in checks)


async def test_cas_retry_and_delete() -> None:
    kv = _KV()
    store = SourceTestStore(kv)
    kv.fail_next_put = 2
    await store.put_report("s1", _report())
    assert (await store.report("s1", cached=False)) is not None
    assert await store.delete("s1") is True
    assert await store.report("s1", cached=False) is None
    assert await store.delete("s1") is False


def test_delete_route_and_resets_clear_it(client) -> None:
    state = client.app.state.tlsoc
    from app.stores.source_tests import source_test_store_for

    store = source_test_store_for(state.kv)
    assert client.post("/api/sources", json={"id": "s1", "source_type": "webhook", "config": {}}).status_code == 200
    client.portal.call(store.put_report, "s1", _report())
    assert client.delete("/api/sources/s1").status_code == 200
    assert client.portal.call(lambda: store.report("s1", cached=False)) is None

    async def reset_sources() -> Any:
        from app.constants import ResetScope
        from app.engine.reset import reset_service

        await store.put_report("s2", _report())
        return await reset_service(state, ResetScope.SOURCES)

    from app.engine import source_posture

    posture = SourceKeyPosture(status="too_powerful", reasons=["x"],
                               sentence="Its key has more access than Agentic SOC allows.",
                               checked_at="2026-12-13T00:00:00+00:00", via="test")
    client.portal.call(source_posture.remember, state, "s3", posture)
    assert source_posture.cached(state, "s3") is not None
    out = client.portal.call(reset_sources)
    assert any(str(c).startswith("kv:source_tests") for c in out["cleared"])
    assert client.portal.call(lambda: store.report("s2", cached=False)) is None
    # SRC-C10: the process-local key check cache goes with the reset, so a source
    # re-created with the same id never inherits the old finding.
    assert source_posture.cached(state, "s3") is None
    client.portal.call(source_posture.remember, state, "s4", posture)
    assert client.post("/api/sources", json={"id": "s4", "source_type": "webhook", "config": {}}).status_code == 200
    assert source_posture.cached(state, "s4") is None


def test_the_sources_reset_forgets_the_receiver_states(client) -> None:
    """Round 19 integration review BE-SEAM-10: the sources reset forgets the cleared sources'
    process-local receiver states, as a source's delete does, so a webhook source made again
    with the same id never reports the old refused credentials or restarts."""
    from app.constants import ResetScope
    from app.engine import receiver_status
    from app.engine.reset import reset_service

    state = client.app.state.tlsoc
    assert client.post("/api/sources", json={"id": "rs1", "source_type": "webhook", "config": {}}).status_code == 200
    receiver_status.note_auth_failure("rs1")
    receiver_status.mark_retrying("rs1", "refused")
    assert receiver_status.get("rs1")["auth_failures"] == 1
    out = client.portal.call(reset_service, state, ResetScope.SOURCES)
    assert "sources" in out["cleared"]
    assert receiver_status.get("rs1") is None
    assert client.post("/api/sources", json={"id": "rs1", "source_type": "webhook", "config": {}}).status_code == 200
    entry = receiver_status.get("rs1") or {}
    assert int(entry.get("auth_failures") or 0) == 0 and int(entry.get("restarts") or 0) == 0
    receiver_status.forget("rs1")
