"""The source test routes (Round 19 SRC, sources SPEC 4.7).

* ``POST /api/sources/test`` (``sources:manage``): one check group of a saved source or
  a draft, or one check of it, through :mod:`app.engine.source_test`. Every request
  writes one ``source.tested`` audit row before its result is shown (#2; a run's rows
  share ``run_id``; the Add flow's "Check pattern" rows are coalesced per person,
  source and ten minutes). A clean saved source's last report is kept in the
  ``source_tests`` KV namespace (D11).
* ``GET /api/sources/{id}/test`` (``sources:read``): that stored report.
* ``POST /api/sources/parse-preview`` (``sources:manage``): a push receiver's parse of a
  pasted payload, which never ingests (:mod:`app.engine.receiver_test`).

Errors use ``detail: {code, message}``. Nothing here calls a model or writes a case.
"""

from __future__ import annotations

import asyncio
import json
import logging
import secrets as pysecrets
import time
from collections import OrderedDict, deque
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from ..audit.context import audit_context
from ..connectors.registry import get_registry
from ..constants import ActionType, SourceType
from ..engine import source_test as engine
from ..models import AuditTarget
from ..models_sources import (
    ReceiverParseRequest,
    ReceiverParseResult,
    SourceKeyPosture,
    SourceTestGroupResult,
    SourceTestReport,
    SourceTestRequest,
)
from ..state import AppState
from ..utils import now_utc
from .deps import current_username, get_state, require_permission

logger = logging.getLogger("tlsoc.api.source_test")

router = APIRouter(prefix="/api")

MAX_CONFIG_BYTES = 64 * 1024
PULL_GROUPS = ("connection", "identity", "indices", "data", "preview")


def _error(status: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


# --------------------------------------------------------------------------- #
# Rate limits (per person 2 at once and 30 a minute, the process 4 at once)
# --------------------------------------------------------------------------- #
class TestLimiter:
    def __init__(self) -> None:
        self.active: dict[str, int] = {}
        self.recent: dict[str, deque[float]] = {}
        self.process = 0

    def acquire(self, actor: str) -> None:
        now = time.monotonic()
        window = self.recent.setdefault(actor, deque())
        while window and now - window[0] > 60:
            window.popleft()
        if (self.active.get(actor, 0) >= engine.PER_USER_CONCURRENT
                or len(window) >= engine.PER_USER_PER_MINUTE
                or self.process >= engine.PROCESS_CONCURRENT):
            retry = 1 if self.active.get(actor, 0) or self.process else max(1, int(61 - (now - window[0])))
            raise HTTPException(
                status_code=429, headers={"Retry-After": str(retry)},
                detail={"code": "source_test_busy", "message": "Too many tests at once. Try again shortly."})
        window.append(now)
        self.active[actor] = self.active.get(actor, 0) + 1
        self.process += 1

    def release(self, actor: str) -> None:
        self.active[actor] = max(0, self.active.get(actor, 0) - 1)
        self.process = max(0, self.process - 1)

    def reset(self) -> None:
        self.active.clear()
        self.recent.clear()
        self.process = 0


LIMITER = TestLimiter()

# The Add flow's "Check pattern" rows: one per person, source, address and
# configuration, and ten minutes. The address is part of the key, so a check against
# another cluster always writes its own row naming that endpoint (#2).
_PATTERN_ROWS: "OrderedDict[tuple[str, str], float]" = OrderedDict()
_PATTERN_ROWS_MAX = 10_000


def _pattern_row_due(actor: str, source_key: str) -> bool:
    now = time.monotonic()
    key = (actor, source_key)
    last = _PATTERN_ROWS.get(key)
    return last is None or now - last >= engine.PATTERN_AUDIT_COALESCE_S


def _pattern_row_written(actor: str, source_key: str) -> None:
    _PATTERN_ROWS[(actor, source_key)] = time.monotonic()
    _PATTERN_ROWS.move_to_end((actor, source_key))
    while len(_PATTERN_ROWS) > _PATTERN_ROWS_MAX:
        _PATTERN_ROWS.popitem(last=False)


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _active_kv(state: AppState) -> Any:
    demo = getattr(state, "_demo", None)
    return demo.kv if demo is not None else state.kv


def source_test_store(state: AppState) -> Any:
    from ..stores.source_tests import source_test_store_for

    return source_test_store_for(_active_kv(state))


def _demo_elastic(state: AppState) -> Any:
    demo = getattr(state, "_demo", None)
    return getattr(demo, "elastic", None) if demo is not None else None


def _demo_push_ids(state: AppState) -> set[str]:
    try:
        return {str(r.get("id")) for r in state.demo_sources_overlay()} - (
            {str(_demo_elastic(state).source_id)} if _demo_elastic(state) is not None else set())
    except Exception:  # noqa: BLE001
        return set()


def manifest_labels(source_type: str) -> tuple[tuple[str, str], tuple[str, ...]]:
    """``((url label, key label), secret config keys)`` from the connector manifest."""
    url_label, key_label = "Elasticsearch URL", "API key (read-only)"
    secret_keys: list[str] = []
    try:
        manifest = get_registry().manifest(SourceType(source_type))
    except ValueError:
        manifest = None
    if manifest is not None:
        for f in (*manifest.auth_fields, *manifest.config_fields):
            if f.key == "es_url":
                url_label = f.label
            elif f.key == "es_api_key":
                key_label = f.label
            if f.secret:
                secret_keys.append(f.key)
    return (url_label, key_label), tuple(secret_keys)


def _result_summary(group: str, name: str, endpoint: str | None, counts: dict[str, int]) -> str:
    at = f" at {endpoint}" if endpoint else ""
    return (f"Tested {engine.GROUP_WORDS.get(group, group)} of {engine.quote(name)}{at}: "
            f"{counts.get('pass', 0)} passed, {engine.plural(counts.get('warn', 0), 'warning')}, "
            f"{counts.get('fail', 0)} failed.")


async def write_tested_row(state: AppState, request: Request, *, group: str, check: str | None,
                           source_id: str | None, target_id: str, name: str, source_type: str,
                           endpoint: str | None, draft: bool, demo: bool, config_hash: str,
                           patterns: list[str], options: dict[str, Any], statuses: dict[str, str],
                           counts: dict[str, int], outcome: str, run_id: str, receiver: bool) -> None:
    """The ``source.tested`` row, strictly, before the result is shown (a failure
    answers 503 ``audit_unavailable``)."""
    context = audit_context(request)
    audit = state.audit  # the Demo audit while Demo mode is on
    try:
        await audit.record_strict(
            action_type=ActionType.STATUS if receiver else ActionType.ES_QUERY,
            surface="sources", actor=current_username(request) or "", actor_type="human",
            action="source.tested", outcome=outcome, source_id=source_id,
            target=AuditTarget(type="source", id=target_id[:128], label=name[:200] or target_id[:128]),
            tool_input={"group": group, "check": check, "draft": draft, "demo": demo,
                        "source_type": source_type, "endpoint": endpoint, "config_hash": config_hash,
                        "patterns": patterns[:10], "options": options, "statuses": statuses,
                        **({"coalesced": True} if (check == "C6" and patterns) else {})},
            result_summary=_result_summary(group, name, endpoint, counts), run_id=run_id,
            actor_role=getattr(context, "actor_role", None), client=getattr(context, "client", None),
            session_ref=getattr(context, "session_ref", None), request_id=getattr(context, "request_id", None),
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("source.tested row could not be written: %s", type(exc).__name__)
        raise _error(503, "audit_unavailable",
                     "The test ran but could not be recorded, so its result is not shown.") from exc


# --------------------------------------------------------------------------- #
# POST /api/sources/test
# --------------------------------------------------------------------------- #
@router.post("/sources/test")
async def test_source(
    body: SourceTestRequest,
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("sources", "manage")),
) -> dict[str, Any]:
    """Run one check group of a saved source or a draft (SPEC 4.3, 4.7)."""
    try:
        if len(json.dumps(body.config, default=str)) > MAX_CONFIG_BYTES:
            raise _error(413, "source_test_too_large", "This test request is too large.")
    except (TypeError, ValueError) as exc:
        raise _error(413, "source_test_too_large", "This test request is too large.") from exc
    reg = get_registry()
    demo_active = bool(state.demo_active)
    demo_elastic = _demo_elastic(state) if demo_active else None
    demo_source = None
    demo_push = False
    saved = None
    if demo_active:
        if demo_elastic is not None and body.source_id == demo_elastic.source_id and not body.config \
                and not any(v not in (None, "") for v in body.secrets.values()):
            demo_source = demo_elastic
            source_type = "elasticsearch"
        elif body.source_id in _demo_push_ids(state):
            demo_push = True
            overlay = next(r for r in state.demo_sources_overlay() if str(r.get("id")) == body.source_id)
            source_type = str(overlay.get("source_type"))
        else:
            raise _error(409, "source_demo_active", "Turn Demo mode off to test a real source.")
    else:
        if body.source_id:
            saved = state.prefs.source_by_id(body.source_id)
            if saved is None:
                raise _error(404, "source_not_found", "This source does not exist or was removed.")
        raw_type = body.source_type or (saved.source_type.value if saved is not None else None)
        try:
            source_type = SourceType(str(raw_type)).value if raw_type else ""
        except ValueError:
            source_type = ""
        if not source_type or reg.get(SourceType(source_type)) is None:
            raise _error(400, "source_type_unknown", "This connector type is not known.")
    # A Demo push source simulates its vendor's sender: it is tested as a receiver
    # whatever its vendor type (SPEC section 6).
    is_receiver = True if demo_push else reg.is_receiver(SourceType(source_type))
    if (body.group == "receiver") != bool(is_receiver):
        raise _error(422, "source_test_group_mismatch", "That group does not apply to this kind of source.")
    if body.check is not None and body.check not in engine.GROUP_CHECKS.get(body.group, ()):
        raise _error(422, "source_test_check_unknown", "This check is not part of that group.")
    actor = current_username(request) or ""
    LIMITER.acquire(actor or "anonymous")
    try:
        return await _run(state, request, body, saved=saved, source_type=source_type,
                          demo_source=demo_source, demo_push=demo_push, is_receiver=bool(is_receiver))
    finally:
        LIMITER.release(actor or "anonymous")


async def _run(state: AppState, request: Request, body: SourceTestRequest, *, saved: Any, source_type: str,
               demo_source: Any, demo_push: bool, is_receiver: bool) -> dict[str, Any]:
    run_id = body.run_id or pysecrets.token_hex(16)
    started = now_utc()
    t0 = time.perf_counter()
    actor = current_username(request) or ""
    options = body.options
    if is_receiver:
        from ..engine import receiver_test

        target = receiver_test.build_receiver_target(state, saved=saved, source_type=source_type,
                                                     draft_config=body.config, source_id=body.source_id,
                                                     demo_push=demo_push)
        outcome = await receiver_test.run_receiver(state, target, only=body.check)
        feeds: list[Any] = []
        more = 0
        endpoint = target.endpoint
        name = target.source_name
        draft = target.draft
        demo = target.demo
        cfg_hash = target.config_hash
    else:
        labels, secret_keys = manifest_labels(source_type)
        target = engine.build_target(
            prefs=state.prefs, secrets=state.secrets, deployment_client=state.es, saved=saved,
            source_type=source_type, draft_config=body.config, draft_secrets=body.secrets, options=options,
            demo_source=demo_source, cursor_store=getattr(state, "cursor_store", None), labels=labels,
            secret_keys=secret_keys)
        try:
            if options.feed_id is not None:
                known = {f.feed_id for f in engine.feeds_under_test(target, options.model_copy(update={"feed_id": None}))[0]}
                all_ids = {f.id for f in (target.connector._poll_feeds() if target.connector is not None else [])}
                if options.feed_id not in (known | all_ids | ({""} if not all_ids else set())):
                    raise _error(422, "source_test_feed_unknown", "This source has no feed with that id.")
            record = engine.REGISTRY.get(run_id)
            partial_run = body.group == "preview" and body.run_id is not None and record is None
            outcome, feeds, more = await engine.run_group(
                target, body.group, options, check=body.check,
                run_calls=(record.calls if record is not None else None), partial_run=partial_run)
        finally:
            await target.close()
        endpoint = target.connection.endpoint
        name = target.source_name
        draft = target.draft
        demo = target.demo
        cfg_hash = engine.target_config_hash(target)
    finished = now_utc()
    checks = outcome.checks
    counts = engine.counts_of(checks)
    statuses = engine.report_statuses(checks)
    any_deadline = outcome.deadline_hit or any(c.summary == engine.NOT_RUN_DEADLINE for c in checks)
    row_outcome = "partial" if any_deadline else "success"
    source_id = None if (draft and saved is None and demo_source is None and not demo_push) else (
        body.source_id or getattr(saved, "id", None))
    target_id = body.source_id or (getattr(saved, "id", None) or f"draft-{source_type}")
    patterns = list(options.patterns or [])
    coalesce_key = f"{target_id}|{endpoint or ''}|{cfg_hash}"
    write_row = True
    if body.check == "C6" and patterns:
        write_row = _pattern_row_due(actor, coalesce_key)
    if write_row:
        await write_tested_row(
            state, request, group=body.group, check=body.check, source_id=source_id, target_id=target_id,
            name=name, source_type=source_type, endpoint=endpoint, draft=draft, demo=demo, config_hash=cfg_hash,
            patterns=patterns, options=options.model_dump(mode="json", exclude={"patterns"}),
            statuses=statuses, counts=counts, outcome=row_outcome, run_id=run_id, receiver=is_receiver)
        if body.check == "C6" and patterns:
            _pattern_row_written(actor, coalesce_key)
    # The run registry and, for a clean saved source, the stored report.
    stored = False
    record = engine.RunRecord(actor=actor, source_id=source_id, draft=draft, config_hash=cfg_hash,
                              endpoint=endpoint, started_at=started.isoformat())
    stored_checks = [engine.stored_check(c) for c in checks]
    current = engine.REGISTRY.note(run_id, record, body.group, stored_checks, outcome.latency,
                                   single=body.check)
    clean = (not draft) and bool(body.source_id)
    if clean and await _person_left(request):
        # SRC-C11 (SPEC 5.3): Stop drops the in-flight answer, and a stopped run is not
        # stored; the group's row above is written all the same (#2).
        clean = False
    if clean:
        stored = await _store_report(state, body, current, run_id=run_id, source_type=source_type,
                                     finished=finished.isoformat(), actor=actor, stop=outcome.stop,
                                     stored_checks=stored_checks, receiver=is_receiver)
        if body.group == "identity" and not is_receiver and body.check is None:
            await _note_posture(state, body.source_id or "", checks)
    payload = SourceTestGroupResult(
        run_id=run_id, group=body.group, source_id=source_id, source_name=name, source_type=source_type,
        endpoint=endpoint, draft=draft, demo=demo, started_at=started.isoformat(), finished_at=finished.isoformat(),
        duration_ms=int(round((time.perf_counter() - t0) * 1000)), checks=checks,
        feeds_tested=[f.feed_id for f in feeds], feeds_more=more, stop=outcome.stop,
        stop_reason=outcome.stop_reason, stored=stored, suggestions=outcome.suggestions)
    return payload.model_dump(mode="json")


async def _person_left(request: Request) -> bool:
    """Whether the browser dropped this request (Stop, or leaving the page)."""
    try:
        return bool(await request.is_disconnected())
    except Exception:  # noqa: BLE001
        return False


async def _store_report(state: AppState, body: SourceTestRequest, record: Any, *, run_id: str, source_type: str,
                        finished: str, actor: str, stop: bool, stored_checks: list[Any], receiver: bool) -> bool:
    try:
        store = source_test_store(state)
        source_id = str(body.source_id)
        order = ("receiver",) if receiver else engine.GROUP_ORDER
        if body.check is not None:
            existing = await store.report(source_id, cached=False)
            if existing is None or existing.config_hash != record.config_hash:
                return False
            merged = existing
            for check in stored_checks:
                merged = engine.merge_rerun(merged, check, actor=actor, at=finished)
            await store.put_report(source_id, merged)
            return True
        last = body.group in ("preview", "receiver") or stop
        if not last:
            return False
        report = engine.build_report(source_id=source_id, run_id=run_id, record=record, source_type=source_type,
                                     finished_at=finished, group_order=order)
        await store.put_report(source_id, report)
        return True
    except Exception as exc:  # noqa: BLE001 (the stored copy is a convenience)
        logger.warning("source test report not stored: %s", type(exc).__name__)
        return False


async def _note_posture(state: AppState, source_id: str, checks: list[Any]) -> None:
    """The key check a test's identity group proves (D9), kept with the report."""
    by_id = {c.id: c for c in checks}
    reasons = [c.summary for c in (by_id.get("C3"), by_id.get("C4"))
               if c is not None and (c.evidence or {}).get("d9")]
    c3, c4 = by_id.get("C3"), by_id.get("C4")
    if reasons:
        posture = SourceKeyPosture(status="too_powerful", reasons=reasons,
                                   sentence="Its key has more access than Agentic SOC allows.",
                                   checked_at=now_utc().isoformat(), via="test")
    elif c3 is not None and c3.status in ("pass", "warn", "not_permitted") and c4 is not None \
            and c4.status in ("pass", "warn", "info") and "not proven" not in c4.summary:
        posture = SourceKeyPosture(status="ok", sentence="Its key is read only.",
                                   checked_at=now_utc().isoformat(), via="test")
    else:
        return
    try:
        from ..engine import source_posture

        await source_posture.remember(state, source_id, posture, store=source_test_store(state))
    except Exception as exc:  # noqa: BLE001
        logger.warning("key posture not stored: %s", type(exc).__name__)


# --------------------------------------------------------------------------- #
# GET /api/sources/{id}/test
# --------------------------------------------------------------------------- #
@router.get("/sources/{source_id}/test")
async def get_source_test(
    source_id: str,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("sources", "read")),
) -> dict[str, Any]:
    """The source's last stored test report (SPEC 4.7)."""
    try:
        report: SourceTestReport | None = await source_test_store(state).report(source_id)
    except Exception:  # noqa: BLE001
        report = None
    if report is None:
        raise _error(404, "source_test_none", "This source has not been tested.")
    return report.model_dump(mode="json")


# --------------------------------------------------------------------------- #
# POST /api/sources/parse-preview
# --------------------------------------------------------------------------- #
@router.post("/sources/parse-preview")
async def parse_preview(
    body: ReceiverParseRequest,
    request: Request,
    state: AppState = Depends(get_state),
    _=Depends(require_permission("sources", "manage")),
) -> dict[str, Any]:
    """A push receiver's parse of a pasted payload: never ingested, no ring, no counter,
    no audit row (SPEC 4.5)."""
    from ..engine import receiver_test

    reg = get_registry()
    demo_push = bool(state.demo_active) and bool(body.source_id) and body.source_id in _demo_push_ids(state)
    saved = None if demo_push else (state.prefs.source_by_id(body.source_id) if body.source_id else None)
    if body.source_id and saved is None and not demo_push:
        raise _error(404, "source_not_found", "This source does not exist or was removed.")
    raw_type = body.source_type or (saved.source_type.value if saved is not None else None)
    if demo_push:
        # A Demo push source simulates its vendor's sender, as the test route treats it
        # (SPEC section 6): its payload is parsed by the receiver the simulator stands
        # for, the syslog listener or the generic HTTP receiver, whatever its vendor type.
        overlay = next(r for r in state.demo_sources_overlay() if str(r.get("id")) == body.source_id)
        raw_type = (SourceType.SYSLOG.value if str(overlay.get("ingest_mode")) == "push_syslog"
                    else SourceType.WEBHOOK.value)
    try:
        source_type = SourceType(str(raw_type)) if raw_type else None
    except ValueError:
        source_type = None
    if source_type is None or reg.get(source_type) is None:
        raise _error(400, "source_type_unknown", "This connector type is not known.")
    if not reg.is_receiver(source_type):
        raise _error(422, "source_not_receiver", "Parse preview applies to push sources only.")
    if len(json.dumps(body.config, default=str)) > MAX_CONFIG_BYTES:
        raise _error(413, "source_test_too_large", "This test request is too large.")
    # Ruling I1: the preview reads the draft's config over the saved one, with the draft's
    # ladder maximum or else the saved source's, and refuses both beside severity values as a
    # save would: a saved source left as it stands is read as it stands (NP-1).
    refuse_severity_map_with_ladder(
        source_type, {**(dict(saved.config or {}) if saved is not None else {}), **(body.config or {})},
        body.severity_scale_max if body.severity_scale_max is not None
        else (saved.severity_scale_max if saved is not None else None),
        stored=saved)
    actor = current_username(request) or "anonymous"
    LIMITER.acquire(actor)
    try:
        result: ReceiverParseResult = await asyncio.to_thread(
            receiver_test.parse_preview, state.prefs, source_type, saved, body)
    finally:
        LIMITER.release(actor)
    return result.model_dump(mode="json")


# --------------------------------------------------------------------------- #
# D9 on save: the key check before any write (SPEC 4.6)
# --------------------------------------------------------------------------- #
_CONNECTION_KEYS = ("es_url", "es_ca_cert", "es_verify_certs")


def _connection_changed(stored: Any, config: dict[str, Any], secrets_in: dict[str, Any], deployment_url: str) -> bool:
    from ..es.source_connection import endpoint_of

    if stored is None:
        return True
    if any(v not in (None, "") for k, v in secrets_in.items() if k == "es_api_key"):
        return True
    old = dict(stored.config or {})
    if endpoint_of(str(config.get("es_url") or ""), deployment_url=deployment_url) != \
            endpoint_of(str(old.get("es_url") or ""), deployment_url=deployment_url):
        return True
    if str(config.get("es_ca_cert") or "") != str(old.get("es_ca_cert") or ""):
        return True
    return ("es_verify_certs" in config or "es_verify_certs" in old) and \
        bool(config.get("es_verify_certs", True)) != bool(old.get("es_verify_certs", True))


PULL_KEY_TYPES = ("elasticsearch", "opensearch", "wazuh")


def key_left_at_old_address(state: AppState, *, stored: Any, source_type: str, config: dict[str, Any],
                            secrets_in: dict[str, Any]) -> str | None:
    """S17 on save (#1): the sentence when saving would keep a saved key bound to a
    source whose address (scheme, host or port) changed, else ``None``.

    The resolver merges a saved key only while the address is the saved one, but once
    the new address is stored it IS the saved one, so a save must not let the key
    follow it: the person enters the key for the new address, or clears the saved key
    (``secrets: {"es_api_key": null}``) in the same save.

    It applies to every source that holds a key, whatever its type before or after the
    save (SEC-3): a source turned into a push type keeps its key in the secret tier, so
    moving its address there and turning it back would otherwise carry the key along."""
    from ..es.source_connection import KEY_FIELD, endpoint_of

    if stored is None:
        return None
    if KEY_FIELD in secrets_in:  # a new key for the new address, or an explicit clear
        return None
    old = dict(stored.config or {})
    bound = (KEY_FIELD in (stored.configured_secrets or [])
             or bool(state.secrets.source_secrets(stored.id).get(KEY_FIELD))
             or bool(old.get(KEY_FIELD)))
    if not bound:
        return None
    new_cfg_key = config.get(KEY_FIELD)
    if new_cfg_key and new_cfg_key != old.get(KEY_FIELD):
        return None
    deployment_url = str(getattr(state.secrets, "es_url", "") or "")
    new_url = str(config.get("es_url") or "").strip()
    old_url = str(old.get("es_url") or "").strip()
    a = endpoint_of(new_url, deployment_url=deployment_url)
    b = endpoint_of(old_url, deployment_url=deployment_url)
    same = (a == b) if (a is not None and b is not None) else new_url.lower() == old_url.lower()
    if same:
        return None
    stored_type = str(getattr(getattr(stored, "source_type", None), "value", "") or "")
    label_type = source_type if source_type in PULL_KEY_TYPES else (stored_type or source_type)
    (_url_label, key_label), _keys = manifest_labels(label_type)
    return f"Enter the {key_label} for this address. A saved key is never sent to a new address."


def refuse_key_left_at_old_address(state: AppState, *, stored: Any, source_type: str,
                                   config: dict[str, Any], secrets_in: dict[str, Any]) -> None:
    """``422 source_key_required`` when :func:`key_left_at_old_address` finds one."""
    sentence = key_left_at_old_address(state, stored=stored, source_type=source_type, config=config,
                                       secrets_in=secrets_in)
    if sentence is not None:
        raise _error(422, "source_key_required", sentence, source_id=getattr(stored, "id", None))


# --------------------------------------------------------------------------- #
# SEC-6: a secret never lives in, or is shown from, a source's config
# --------------------------------------------------------------------------- #
def config_secret_keys(*source_types: Any) -> set[str]:
    """The connector fields the manifests of ``source_types`` mark secret (an
    Elasticsearch key, a webhook token, a RabbitMQ URL with its password)."""
    keys: set[str] = set()
    for kind in source_types:
        value = str(getattr(kind, "value", kind) or "")
        if value:
            keys.update(manifest_labels(value)[1])
    return keys


def withheld_config_keys(source_type: Any) -> set[str]:
    """The config fields a response never shows for ``source_type``: the ones its
    manifest marks secret, and the source key (``es_api_key``) whatever the type."""
    from ..es.source_connection import KEY_FIELD

    return config_secret_keys(source_type) | {KEY_FIELD}


def _kept_stored_key(value: Any, old_cfg: dict[str, Any], new_keys: set[str], old_keys: set[str]) -> bool:
    """Whether a source key a request sends in a config is the one already stored
    there and may stay: the same value, and not turned into a working key by a change
    from a type that never read it (a webhook) to one that does (SEC-6)."""
    from ..es.source_connection import KEY_FIELD

    if value != old_cfg.get(KEY_FIELD):
        return False
    return KEY_FIELD in old_keys or KEY_FIELD not in new_keys


def withhold_config_secrets(row: dict[str, Any]) -> dict[str, Any]:
    """A source as a response shows it: every field its manifest marks secret, and the
    source key whatever the type, is left out of its config, as the audit rows withhold
    it. A value an earlier version stored there keeps working; it is only never shown."""
    config = row.get("config")
    if not isinstance(config, dict):
        return row
    hidden = withheld_config_keys(row.get("source_type"))
    if not hidden.intersection(config):
        return row
    return {**row, "config": {k: v for k, v in config.items() if k not in hidden}}


def withhold_prefs_secrets(dumped: dict[str, Any]) -> dict[str, Any]:
    """``withhold_config_secrets`` for every source in a dumped Preferences document."""
    sources = dumped.get("sources")
    if not isinstance(sources, list):
        return dumped
    return {**dumped, "sources": [withhold_config_secrets(s) if isinstance(s, dict) else s for s in sources]}


def split_config_secrets(stored: Any, source_type: str, config: dict[str, Any],
                         secrets_in: dict[str, Any]) -> dict[str, Any]:
    """The config a source save stores (SEC-6). A source key (``es_api_key``) the
    request put in the config, whatever the type, goes to ``secrets_in`` (the in-memory
    tier), never into the document, unless it is the value already stored there for a
    type that reads it. A secret field stored in the config before, which responses
    never show, is kept where it was when the request leaves it out and neither sets
    nor clears that secret, so a client that sends a listed config back loses nothing;
    only a field secret for both the stored and the new type is kept, so a type change
    never carries a field the new type would show."""
    from ..es.source_connection import KEY_FIELD

    stored_type = getattr(stored, "source_type", None) if stored is not None else None
    new_keys = config_secret_keys(source_type)
    old_keys = config_secret_keys(stored_type) if stored is not None else set()
    carried = new_keys & old_keys
    old = dict(getattr(stored, "config", None) or {}) if stored is not None else {}
    clean = dict(config)
    for key in sorted(new_keys | {KEY_FIELD}):
        value = clean.get(key)
        if key in secrets_in:
            clean.pop(key, None)  # set or cleared through the secret tier
        elif value in (None, ""):
            clean.pop(key, None)
            if key in carried and old.get(key) not in (None, ""):
                clean[key] = old[key]
        elif key == KEY_FIELD and not _kept_stored_key(value, old, new_keys, old_keys):
            clean.pop(key)
            secrets_in[key] = value
    return clean


def keep_config_secrets_in_settings(current: Any, validated: Any) -> Any:
    """The same rule for a settings write, which cannot carry a key: a new or changed
    ``es_api_key`` in a source's config, whatever its type, answers ``422
    source_secret_in_settings``; a secret field stored in the config before, which
    settings responses never show, is kept when the write leaves it out and it is secret
    for both the stored and the new type."""
    from ..es.source_connection import KEY_FIELD

    before = {s.id: s for s in getattr(current, "sources", []) or []}
    rebuilt = []
    changed = False
    for src in getattr(validated, "sources", []) or []:
        old = before.get(src.id)
        new_keys = config_secret_keys(src.source_type)
        old_keys = config_secret_keys(old.source_type) if old is not None else set()
        carried = new_keys & old_keys
        old_cfg = dict(getattr(old, "config", None) or {}) if old is not None else {}
        cfg = dict(src.config or {})
        for key in sorted(new_keys | {KEY_FIELD}):
            value = cfg.get(key)
            if value in (None, ""):
                cfg.pop(key, None)
                if key in carried and old_cfg.get(key) not in (None, ""):
                    cfg[key] = old_cfg[key]
            elif key == KEY_FIELD and not _kept_stored_key(value, old_cfg, new_keys, old_keys):
                raise _error(422, "source_secret_in_settings",
                             f"Source {engine.quote(src.id)} carries a key in its settings. "
                             "Enter a source's key on its source page.", source_id=src.id)
        if cfg != dict(src.config or {}):
            changed = True
            src = src.model_copy(update={"config": cfg})
        rebuilt.append(src)
    return validated.model_copy(update={"sources": rebuilt}) if changed else validated


# --------------------------------------------------------------------------- #
# Round 21 (SRC SPEC 3.4, 4.8): the preset id, records list field and severity values
# --------------------------------------------------------------------------- #
PRESET_UNKNOWN_MESSAGE = "This preset does not exist for this connector."
RECORDS_PATH_SHAPE_MESSAGE = ("Records list field must be one field name: letters, digits and "
                              "underscores, up to 64 characters.")
RECORDS_PATH_KIND_MESSAGE = "Records list field applies only to receivers that take JSON payloads."
SEVERITY_MAP_SHAPE_MESSAGE = "Severity values must map up to 32 values to numbers from 0 to 1000."
SEVERITY_MAP_KIND_MESSAGE = "Severity values apply only to sources that receive events."
SEVERITY_MAP_WITH_LADDER_MESSAGE = (
    "Severity values already read on the 0 to 100 scale, so this source cannot also have a severity "
    "ladder maximum. Remove the severity values or clear the ladder maximum.")


def severity_map_with_ladder_named(source_id: str) -> str:
    """The same refusal on a ``PUT /api/settings``, which carries every source, naming the one."""
    return (f"Source {engine.quote(source_id)} has severity values, which already read on the 0 to 100 "
            "scale, so it cannot also have a severity ladder maximum. Remove its severity values or clear "
            "its ladder maximum.")


def _type_value(value: Any) -> str:
    return str(getattr(value, "value", value) or "")


def source_config_extras(source_type: Any, stored: Any, config: dict[str, Any], *,
                         source_id: str | None = None) -> dict[str, Any]:
    """Apply the preset id, records list field and severity value rules to one source's
    request config; returns the config to save or raises ``422`` (SRC SPEC 4.8).

    * ``preset_id`` is set only when a source is created and must name a preset over the
      source's type (``source_preset_unknown``). On every later save the stored value is
      kept and a request value ignored, and a type change drops it when its preset's base
      type no longer matches (SRC-D2).
    * ``records_path`` (payload receivers other than syslog) and ``severity_value_map``
      (push sources) are checked when they change; ``""``, ``null`` or ``{}`` removes the
      key, and the map is stored with its keys lower-cased. A value equal to the stored one
      is left as it is while the source keeps its type, so a save that does not touch it
      never fails on it; a type change checks it again, so a key the new type refuses
      answers ``422`` (SRC SPEC 4.8)."""
    from ..connectors.presets import find_preset
    from ..connectors.receivers.formats import RECORDS_PATH_RE, validate_severity_value_map

    extra = {"source_id": source_id} if source_id else {}
    reg = get_registry()
    kind = _type_value(source_type)
    try:
        st = SourceType(kind)
        receiver = reg.is_receiver(st)
    except ValueError:
        st, receiver = None, False
    out = dict(config or {})
    stored_cfg = dict(getattr(stored, "config", None) or {}) if stored is not None else {}
    # An unchanged value is exempt from the checks only while the type stays the same.
    same_type = stored is not None and _type_value(getattr(stored, "source_type", None)) == kind

    # 1. preset_id (SRC-D2).
    if stored is None:
        value = out.get("preset_id")
        if value in (None, ""):
            out.pop("preset_id", None)
        else:
            preset = find_preset(value) if isinstance(value, str) else None
            if preset is None or preset.base_type.value != kind:
                raise _error(422, "source_preset_unknown", PRESET_UNKNOWN_MESSAGE, **extra)
    else:
        kept = stored_cfg.get("preset_id")
        out.pop("preset_id", None)
        if isinstance(kept, str) and kept:
            preset = find_preset(kept)
            if (preset is not None and preset.base_type.value == kind) or (preset is None and same_type):
                out["preset_id"] = kept

    # 2. records_path (SRC-D7).
    if "records_path" in out:
        value = out["records_path"]
        if value in (None, ""):
            out.pop("records_path")
        elif not same_type or value != stored_cfg.get("records_path"):
            if not receiver or st == SourceType.SYSLOG:
                raise _error(422, "source_records_path_invalid", RECORDS_PATH_KIND_MESSAGE, **extra)
            if not isinstance(value, str) or not RECORDS_PATH_RE.match(value):
                raise _error(422, "source_records_path_invalid", RECORDS_PATH_SHAPE_MESSAGE, **extra)

    # 3. severity_value_map (SRC-D8).
    if "severity_value_map" in out:
        value = out["severity_value_map"]
        if value is None or value == {}:
            out.pop("severity_value_map")
        elif not same_type or value != stored_cfg.get("severity_value_map"):
            if not receiver:
                raise _error(422, "source_severity_map_invalid", SEVERITY_MAP_KIND_MESSAGE, **extra)
            try:
                out["severity_value_map"] = validate_severity_value_map(value)
            except ValueError:
                raise _error(422, "source_severity_map_invalid", SEVERITY_MAP_SHAPE_MESSAGE, **extra) from None
    return out


def refuse_severity_map_with_ladder(source_type: Any, config: dict[str, Any] | None, ceiling: Any, *,
                                    stored: Any = None, source_id: str | None = None,
                                    message: str | None = None) -> None:
    """Integration ruling I1 (SAFE-1): a source that receives events never holds both
    severity values and a severity ladder maximum. The values are written on the 0 to 100
    scale (every preset's are), so a ceiling applied after them read every event as
    Critical. ``ceiling`` is the ladder maximum the source would hold after the write
    (``None`` for none); a map with no usable entry is not applied, so it passes. Create,
    update, ``PUT /api/settings`` and the parse preview answer ``422
    source_severity_map_invalid``. A pull source refuses the map itself.

    A write that leaves both as ``stored`` holds them, while the source keeps its type, is
    not refused (NP-1), as :func:`source_config_extras` leaves an unchanged value alone: an
    earlier build, or 0.2.0's source editor after a rollback, could save a ladder maximum
    beside a preset's values, and such a source must not block every settings save, toggle
    or preview until someone notices. Changing either one, or the type, is checked."""
    from ..connectors.receivers.formats import clean_severity_value_map

    if ceiling is None:
        return
    try:
        receiver = get_registry().is_receiver(SourceType(_type_value(source_type)))
    except ValueError:
        receiver = False
    value = (config or {}).get("severity_value_map")
    if not (receiver and clean_severity_value_map(value)):
        return
    if (stored is not None
            and _type_value(getattr(stored, "source_type", None)) == _type_value(source_type)
            and value == dict(getattr(stored, "config", None) or {}).get("severity_value_map")
            and getattr(stored, "severity_scale_max", None) is not None
            and float(stored.severity_scale_max) == float(ceiling)):
        return
    extra = {"source_id": source_id} if source_id else {}
    raise _error(422, "source_severity_map_invalid", message or SEVERITY_MAP_WITH_LADDER_MESSAGE, **extra)


def check_source_config_extras_in_settings(current: Any, validated: Any) -> Any:
    """The same three rules for every source of a ``PUT /api/settings`` body: a source
    new to the list is a create, any other an update against its stored copy, and never
    severity values beside a ladder maximum (ruling I1), a refusal that names the source.
    Errors carry ``source_id``."""
    before = {s.id: s for s in getattr(current, "sources", []) or []}
    rebuilt = []
    changed = False
    for src in getattr(validated, "sources", []) or []:
        cfg = dict(src.config or {})
        new_cfg = source_config_extras(src.source_type, before.get(src.id), cfg, source_id=src.id)
        refuse_severity_map_with_ladder(src.source_type, new_cfg, src.severity_scale_max,
                                        stored=before.get(src.id), source_id=src.id,
                                        message=severity_map_with_ladder_named(src.id))
        if new_cfg != cfg:
            changed = True
            src = src.model_copy(update={"config": new_cfg})
        rebuilt.append(src)
    return validated.model_copy(update={"sources": rebuilt}) if changed else validated


def seed_preset_evidence_fields(prefs: Any, config: dict[str, Any]) -> dict[str, Any]:
    """SRC-D16: a source created from a preset with extra evidence fields, whose request
    carries no ``evidence_fields``, gets the preset's paths followed by the current global
    list (normalised, at most 64, so any cut falls on the global tail), unless the global
    list is the wildcard, which already covers them. The written list is a copy."""
    from ..connectors.presets import find_preset
    from ..evidence_fields import is_wildcard, normalise_evidence_fields

    preset = find_preset(config.get("preset_id"))
    if preset is None or not preset.evidence_fields_extra or "evidence_fields" in config:
        return config
    global_fields = getattr(prefs, "evidence_fields", None)
    if is_wildcard(global_fields):
        return config
    seeded = dict(config)
    seeded["evidence_fields"] = list(normalise_evidence_fields(
        [*preset.evidence_fields_extra, *normalise_evidence_fields(global_fields)]))
    return seeded


def refuse_keys_left_in_settings(state: AppState, current: Any, validated: Any) -> None:
    """The same rule for a settings write that changes a source's address: settings
    cannot carry a key, so the address is changed from the source's page instead."""
    before = {s.id: s for s in getattr(current, "sources", []) or []}
    for src in getattr(validated, "sources", []) or []:
        old = before.get(src.id)
        if old is None:
            continue
        sentence = key_left_at_old_address(state, stored=old, source_type=src.source_type.value,
                                           config=dict(src.config or {}), secrets_in={})
        if sentence is not None:
            raise _error(422, "source_key_required",
                         f"Source {engine.quote(src.id)} would keep its saved key at a new address. "
                         "Change its address on its source page, with the key for that address.",
                         source_id=src.id)


async def check_key_before_save(state: AppState, request: Request, *, source_id: str, source_type: str,
                                stored: Any, config: dict[str, Any], secrets_in: dict[str, Any],
                                display_name: str, force: bool = False) -> dict[str, Any] | None:
    """Run C3 and C4 on the connection the save would use, before anything is written.
    ``too_powerful`` (positive evidence only): one ``source.key_refused`` row, then
    ``422 source_key_too_powerful`` and nothing is saved. Returns the ``key_check`` the
    response carries (``None`` when the connection did not change)."""
    from ..engine import source_posture
    from ..models_sources import SourceTestOptions

    if source_type not in ("elasticsearch", "opensearch", "wazuh"):
        return None
    deployment_url = str(getattr(state.secrets, "es_url", "") or "")
    if not force and not _connection_changed(stored, config, secrets_in, deployment_url):
        return None
    draft = dict(config)
    for key in ("es_url", "es_ca_cert"):
        draft.setdefault(key, "")
    labels, secret_keys = manifest_labels(source_type)
    target = engine.build_target(
        prefs=state.prefs, secrets=state.secrets, deployment_client=state.es, saved=stored,
        source_type=source_type, draft_config=draft, draft_secrets=secrets_in,
        options=SourceTestOptions(use_deployment=not str(config.get("es_url") or "").strip()),
        labels=labels, secret_keys=secret_keys)
    try:
        if not target.connection.sends_key:
            return {"status": "unknown", "sentence": "No key goes out, so its access was not checked."}
        posture = await engine.key_posture(target, via="save")
    finally:
        await target.close()
    if posture.status == "too_powerful":
        context = audit_context(request)
        identity = ""
        try:
            await state.control_audit.record_strict(
                action_type=ActionType.STATUS, surface="sources", actor=current_username(request) or "",
                actor_type="human", action="source.key_refused", outcome="denied", source_id=source_id,
                target=AuditTarget(type="source", id=source_id[:128], label=(display_name or source_id)[:200]),
                tool_input={"findings": posture.reasons[:4], "identity": identity[:128],
                            "endpoint": target.connection.endpoint},
                result_summary=f"Refused a key for source {engine.quote(source_id)}: {posture.reasons[0] if posture.reasons else ''}"[:1000],
                actor_role=getattr(context, "actor_role", None), client=getattr(context, "client", None),
                session_ref=getattr(context, "session_ref", None), request_id=getattr(context, "request_id", None),
            )
        except Exception as exc:  # noqa: BLE001
            raise _error(503, "audit_unavailable",
                         "The key check ran but could not be recorded, so nothing was saved.") from exc
        remediation = (engine.DEPLOYMENT_KEY_FIX if target.connection.key_origin == "deployment"
                       else engine.D9_REMEDIATION)
        raise _error(422, "source_key_too_powerful", "This key has more access than Agentic SOC allows.",
                     findings=posture.reasons[:4], remediation=remediation)
    return {"status": posture.status, "sentence": posture.sentence, "_posture": posture}


async def remember_saved_posture(state: AppState, source_id: str, key_check: dict[str, Any] | None) -> None:
    """After a successful save: keep the posture the save proved (D9 cache and store)."""
    if not key_check or key_check.get("_posture") is None:
        return
    try:
        from ..engine import source_posture

        await source_posture.remember(state, source_id, key_check["_posture"], store=source_test_store(state))
    except Exception as exc:  # noqa: BLE001
        logger.warning("key posture after save not stored: %s", type(exc).__name__)


def public_key_check(key_check: dict[str, Any] | None) -> dict[str, Any] | None:
    if not key_check:
        return None
    return {"status": key_check.get("status"), "sentence": key_check.get("sentence")}
