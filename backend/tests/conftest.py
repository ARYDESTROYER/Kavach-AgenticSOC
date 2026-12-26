"""Shared test fixtures: an in-process AppState with a fake ES and mock LLM.

This module also installs an **autouse network guard** (see ``_no_outbound_network``)
so the offline suite can never make a real outbound connection. That matters now that
several keyless enrichment providers (Shodan InternetDB / IPinfo / RDAP)
default ON: a test that constructs a real ``EnrichTool`` against a *public* IP would
otherwise fan out live HTTP/DNS calls that fail-open only after a multi-second timeout
— slow and flaky in CI. The guard blocks any connect/resolve to a non-loopback address
and turns it into an immediate, deterministic error (which the enrichment layer already
fails open on). A test that genuinely needs the network can opt out with
``@pytest.mark.allow_network``.
"""

from __future__ import annotations

import socket
import sys
from typing import Any

import pytest
import pytest_asyncio

from app.config import Preferences, Secrets
from app.es.fake import InMemoryESClient
from app.llm.providers import MockProvider
from app.state import AppState
from app.utils import iso_now, to_millis, now_utc


# --------------------------------------------------------------------------- #
# Offline network guard — deterministic, fast, opt-out-able.
# --------------------------------------------------------------------------- #
class _BlockedNetworkError(OSError):
    """Raised when the offline test suite attempts a real outbound connection.

    Subclasses :class:`OSError` so it is caught by the same fail-open paths that
    already handle connection refusals/timeouts (httpx, ``socket.gethostbyname``,
    enrichment dispatch), keeping behaviour deterministic without special-casing."""


def _host_of(address: object) -> str | None:
    """Best-effort extract the host string from a ``connect`` / ``create_connection``
    address argument. AF_INET/AF_INET6 use ``(host, port[, ...])``; anything else
    (AF_UNIX path, fd, unknown) returns ``None`` so it is allowed through."""
    if isinstance(address, (tuple, list)) and address:
        host = address[0]
        return host if isinstance(host, str) else None
    return None


def _is_loopback(host: str | None) -> bool:
    """True for loopback / unspecified / in-process addresses we must never block.

    ``None`` (AF_UNIX / unknown) and empty host are treated as local. We do a cheap
    string check first (no DNS) and only fall back to ``ipaddress`` for the rest, so
    the guard itself never triggers a lookup."""
    if host is None or host == "":
        return True
    if host in ("localhost", "127.0.0.1", "::1", "0.0.0.0", "::"):
        return True
    if host.startswith("127."):
        return True
    try:
        import ipaddress

        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_unspecified
    except ValueError:
        # A hostname (not a literal IP) other than localhost: treat as outbound.
        return False


@pytest.fixture(autouse=True)
def _no_outbound_network(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch):
    """Autouse: block real outbound network for the offline suite.

    Patches the low-level ``socket`` connect + DNS-resolution entry points so any
    attempt to reach a non-loopback host raises :class:`_BlockedNetworkError`
    (an ``OSError``) *immediately* — no multi-second timeout, no real packets. The
    in-process surfaces the suite actually uses stay untouched:

      * FastAPI ``TestClient`` talks to the app over an in-memory ASGI transport
        (no socket);
      * the fake ES client + in-memory cache (``redis_url=""``) are pure-Python;
      * loopback is explicitly allowed.

    Tests that genuinely need the network opt out with ``@pytest.mark.allow_network``.
    Higher-level enrichment tests that already mock the HTTP/DNS layer never reach
    these patches at all, so they are unaffected."""
    if request.node.get_closest_marker("allow_network") is not None:
        return

    real_connect = socket.socket.connect
    real_connect_ex = socket.socket.connect_ex
    real_create_connection = socket.create_connection
    real_getaddrinfo = socket.getaddrinfo
    real_gethostbyname = socket.gethostbyname

    def _guard_host(host: str | None, what: str) -> None:
        if not _is_loopback(host):
            raise _BlockedNetworkError(
                f"Blocked outbound network in offline test ({what} -> {host!r}). "
                "Mock the HTTP/DNS layer, or mark the test @pytest.mark.allow_network."
            )

    def _connect(self, address, *args, **kwargs):
        _guard_host(_host_of(address), "socket.connect")
        return real_connect(self, address, *args, **kwargs)

    def _connect_ex(self, address, *args, **kwargs):
        _guard_host(_host_of(address), "socket.connect_ex")
        return real_connect_ex(self, address, *args, **kwargs)

    def _create_connection(address, *args, **kwargs):
        _guard_host(_host_of(address), "socket.create_connection")
        return real_create_connection(address, *args, **kwargs)

    def _getaddrinfo(host, *args, **kwargs):
        _guard_host(host if isinstance(host, str) else None, "socket.getaddrinfo")
        return real_getaddrinfo(host, *args, **kwargs)

    def _gethostbyname(host, *args, **kwargs):
        _guard_host(host if isinstance(host, str) else None, "socket.gethostbyname")
        return real_gethostbyname(host, *args, **kwargs)

    monkeypatch.setattr(socket.socket, "connect", _connect)
    monkeypatch.setattr(socket.socket, "connect_ex", _connect_ex)
    monkeypatch.setattr(socket, "create_connection", _create_connection)
    monkeypatch.setattr(socket, "getaddrinfo", _getaddrinfo)
    monkeypatch.setattr(socket, "gethostbyname", _gethostbyname)


@pytest.fixture(autouse=True)
def _demo_investigation_pace_off(monkeypatch: pytest.MonkeyPatch):
    """Autouse: no Demo investigation pause in the suite (Round 16 XFDEMO).

    In Demo Mode an investigation a person or a job starts waits a moment before each
    model step, so the Console can show the run. The wait is read at call time, so
    setting it to 0 here keeps every test fast. A test of the pause sets its own small
    value."""
    from app.llm import providers

    monkeypatch.setattr(providers, "DEMO_INVESTIGATION_STEP_DELAY_S", 0)


@pytest.fixture(autouse=True, scope="session")
def _demo_hunt_reports_not_in_background():
    """Autouse, whole session: turning Demo Mode on does not compute the daily event review's
    seven Demo reports in the background in the suite (Round 20, DEMO-6).

    In the product, Demo Mode starts that computation (about ten seconds of work) when it turns
    on, so a fresh Demo's Standup line and chat starter appear without anyone opening Hunts.
    Many tests turn Demo Mode on and none of them needs those reports unless it reads a Hunts
    route, which computes them on first read as before; so the switch is off for the session
    (session scope, because a module's Demo fixture is set up before any function-scoped
    fixture runs). The tests of the background start turn it on themselves
    (``tests/test_hunt_demo.py``)."""
    from app.engine import demo_hunts

    demo_hunts.BACKGROUND_START = False
    yield


#: The chat starter build's bounds while a test reads what the cards say (see
#: ``_steady_starter_budgets``). Far above any build on test data, and still a bound: a
#: family that never answers fails the test in seconds, not minutes.
STEADY_STARTER_BUDGET_S = 30.0


@pytest.fixture(autouse=True)
def _steady_starter_budgets(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch):
    """Autouse: the chat starter build's wall-clock bounds are raised for the suite.

    The starter build bounds each family and the whole build by the event loop's clock
    (``FAMILY_TIMEOUT_S`` 0.8 s, ``BUILD_TIMEOUT_S`` 1.5 s) and leaves out a family still
    running when they pass (SPEC-chat §3.13): its card is then simply absent. A test that
    reads what a card SAYS must not depend on how busy the machine is: a pause of the loop
    (a full garbage collection late in a long run, a loaded machine) once skipped the "my
    cases" family and failed a test that read its wording. So the bounds are raised here
    (``STEADY_STARTER_BUDGET_S``) and a test of the bounds themselves opts out with
    ``@pytest.mark.real_starter_budgets``; a test that sets its own bound still wins, as
    its ``monkeypatch`` runs after this one."""
    if request.node.get_closest_marker("real_starter_budgets") is not None:
        return
    from app.engine import chat_starters

    monkeypatch.setattr(chat_starters, "FAMILY_TIMEOUT_S", STEADY_STARTER_BUDGET_S)
    monkeypatch.setattr(chat_starters, "BUILD_TIMEOUT_S", STEADY_STARTER_BUDGET_S)


#: The source test's bounds while a test reads what its checks say (see
#: ``_steady_source_test_deadlines``). Far above any run on the in-memory fake, and still a
#: bound: a check that never answers fails the test in seconds, not minutes.
STEADY_SOURCE_TEST_DEADLINE_S = 30.0


@pytest.fixture(autouse=True)
def _steady_source_test_deadlines(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch):
    """Autouse: the source test's wall-clock bounds are raised for the suite (Round 21).

    Test connection runs each group under a deadline on the event loop's clock
    (``GROUP_DEADLINE_S``, 4 to 6 s), each read under ``CALL_TIMEOUT_S`` (4 s), the key check
    a save runs under ``POSTURE_DEADLINE_S`` (6 s), and C21 warns on a read over
    ``SLOW_CALL_S`` (2 s). A check the deadline stops reads ``skipped``, and the key check
    then reads ``unknown``. Against the in-memory fake a group takes milliseconds, but a full
    garbage collection over the heap a long run keeps holds the whole process for seconds
    (on four shared CPUs about 1 s early in a full run, 6 to 9 s in its second half), so a test
    that reads how a check classifies a key, an index or a reply failed when one landed inside
    its group: C4 read ``skipped`` instead of ``fail`` (pull request 166, 26 December). So the
    bounds are raised here (``STEADY_SOURCE_TEST_DEADLINE_S``). The deadline itself is product
    behaviour and keeps its tests: a test that sets its own bound still wins, as its
    ``monkeypatch`` runs after this one (``test_stalled_cluster_hits_the_deadline``), and a test
    of the real bounds opts out with ``@pytest.mark.real_source_test_deadlines``."""
    if request.node.get_closest_marker("real_source_test_deadlines") is not None:
        return
    from app.engine import source_test

    for group in list(source_test.GROUP_DEADLINE_S):
        monkeypatch.setitem(source_test.GROUP_DEADLINE_S, group, STEADY_SOURCE_TEST_DEADLINE_S)
    monkeypatch.setattr(source_test, "CALL_TIMEOUT_S", STEADY_SOURCE_TEST_DEADLINE_S)
    monkeypatch.setattr(source_test, "POSTURE_DEADLINE_S", STEADY_SOURCE_TEST_DEADLINE_S)
    monkeypatch.setattr(source_test, "SLOW_CALL_S", STEADY_SOURCE_TEST_DEADLINE_S)


#: Whether ``pytest_collection_finish`` froze the heap collection leaves, how many objects it
#: froze, and whether a test of the file now running froze its earlier heap on top of it, so
#: the end of the file collects that heap again (Round 21, I69; ``pytest_runtest_protocol``).
_SESSION_HEAP: dict[str, Any] = {"frozen": False, "count": 0, "refreeze": False}


def pytest_collection_finish(session: pytest.Session) -> None:
    """Freeze the heap collection leaves, once, before the first test (Round 21, I69).

    Collection imports the app and every test module and builds every test item: about 1.2
    million tracked objects that stay alive for the whole run, and every full garbage
    collection walked them again while it held the process. Collected once and frozen
    (``gc.freeze``), the collector skips them from then on; it still collects everything the
    tests allocate. ``earlier_heap_frozen`` keeps this freeze (see there)."""
    import gc

    gc.collect()
    gc.freeze()
    _SESSION_HEAP.update(frozen=True, count=gc.get_freeze_count())


def _refreeze_session_heap() -> None:
    """Collect what the frozen heap holds that has died since, and freeze what lives (I69).

    ``gc.unfreeze()`` releases every frozen object and the collector cannot release a part, so
    while the session freeze is on ``earlier_heap_frozen`` leaves its own freeze in place. What
    it froze and the test file then drops (its app objects, cycles once its fixtures are torn
    down) is collected here, when the file ends (``pytest_runtest_protocol``): one full
    collection over the whole heap, and what is still alive is frozen again."""
    import gc

    gc.unfreeze()
    gc.collect()
    gc.freeze()
    _SESSION_HEAP["refreeze"] = False


#: The product's per KV store registries (``app.stores.<name>._STORES``). Each maps a store
#: weakly to a value that holds that store, so an entry never goes: in the suite every app the
#: tests build left its KV store, and all the store holds, alive for the rest of the run (I69).
_KV_STORE_REGISTRIES = (
    "app.stores.chat_feedback", "app.stores.chat_starters", "app.stores.hunts", "app.stores.source_tests",
)


@pytest.fixture(scope="module", autouse=True)
def _release_what_the_file_kept():
    """Autouse, per test file: the module caches a file filled are let go when it ends (I69).

    As the three corpus files release their own caches (``1f7d3990``), this lets go of the
    product's caches that outlive the file that filled them: the per KV store registries above
    and the Demo's computed hunt reports (``demo_hunts``, which hold the whole Demo they were
    computed on until another Demo computes its own). Each is filled again on its next use. Set
    up before a file's own module fixtures, so it runs after their teardown. The refreeze of a
    file whose test froze its earlier heap runs later still (``pytest_runtest_protocol``)."""
    yield
    for name in _KV_STORE_REGISTRIES:
        module = sys.modules.get(name)
        if module is not None:
            module._STORES.clear()  # noqa: SLF001 - a cache of the product, released between files
    demo_hunts = sys.modules.get("app.engine.demo_hunts")
    if demo_hunts is not None:
        demo_hunts.reset()


@pytest.hookimpl(wrapper=True)
def pytest_runtest_protocol(item: pytest.Item, nextitem: pytest.Item | None):
    """At the end of a file whose test froze its earlier heap, collect that heap again (I69).

    The file's module fixtures are torn down in the teardown of its last test, but pytest
    clears that test's fixture values (``item.funcargs``) only after the whole teardown, so
    what the test took (its module fixtures among them) is still held there. Here, after the
    test's protocol, it has let go of them, and the next file has not started: what the file
    froze and dropped is collected (``_refreeze_session_heap``), not frozen again with the
    rest (NP-BTIMING-V1-1). It runs when the next test is in another file, or there is none."""
    result = yield
    if _SESSION_HEAP["refreeze"] and _module_of(nextitem) is not _module_of(item):
        _refreeze_session_heap()
    return result


def _module_of(item: pytest.Item | None) -> pytest.Module | None:
    return None if item is None else item.getparent(pytest.Module)


@pytest.fixture
def earlier_heap_frozen():
    """A wall-clock bound pays for the collector over the test's own objects only (Round 21).

    The suite runs in one process, and the heap the earlier tests leave grows through a full
    run (in one here, about 1.2 million tracked objects after 500 tests and 6 million from 9,500
    on), so each full garbage collection holds the process longer as the run goes on: on four
    shared CPUs about 1 s early on, 6.5 s inside the poller volume case half way through, and up
    to 9 s later. A test that bounds how long its own work takes failed when one landed inside
    the bound: the poller's tick 2 read 8.38 s against 8 s on CI, 5.4 s of it outside the
    poller's stages (pull request 166, 26 December). The product never carries that heap. So
    this collects it once and freezes it (``gc.freeze``): the collector still runs during the
    test, over what the test allocates, as it does in the product, and never over the tests
    before. Request it before the fixtures whose objects the test measures (``app_state``), so
    they are not frozen with the earlier heap.

    Without the session freeze (``pytest_collection_finish``) it is unfrozen afterwards, so
    that heap is collected again. With it, the earlier heap stays frozen until the test file
    ends (I69): ``gc.unfreeze()`` would release the session's freeze too, and the collector
    cannot release a part. What is frozen was alive after a full collection; what of it the
    file drops later is collected when the file ends, once its last test has let go of its
    fixture values (``pytest_runtest_protocol``)."""
    import gc

    gc.collect()
    gc.freeze()
    if _SESSION_HEAP["frozen"]:
        _SESSION_HEAP["refreeze"] = True
    try:
        yield
    finally:
        if not _SESSION_HEAP["frozen"]:
            gc.unfreeze()


@pytest.fixture(autouse=True)
def _fresh_source_read_limiter():
    """Autouse: every test starts with full per-source read buckets (Round 20, LOGS SPEC 4.4).

    The process read limiter (``engine.source_read_limiter.LIMITER``) is process-local, and the
    suite runs in one process: without this, a test inherited the tokens earlier tests had spent
    at the same source id (``s1``, the Demo sources) and each of its reads then waited for a
    refill in real time (half a second a read at the default 120 a minute), which made the suite
    slow and a test's timing depend on the tests before it. A restart clears the limiter the same
    way (``SourceReadLimiter.reset``); tests of the limiter itself build their own or reset it."""
    from app.engine import source_read_limiter

    source_read_limiter.LIMITER.reset()
    yield


@pytest.fixture(autouse=True)
def _fresh_enrichment_rate_buckets():
    """Autouse: every test starts with full enrichment courtesy buckets.

    Each keyless or keyed provider is throttled to its free-tier rate by one process-wide token
    bucket (``enrichment/providers/_common._BUCKETS``, created on first use). Without this, a
    test whose investigation enriches an address inherited the buckets earlier tests had spent
    and waited up to two seconds a lookup in real time before the network guard refused the
    call. A restart starts with no buckets the same way; the tests of the bucket build their own."""
    from app.enrichment.providers import _common

    _common._BUCKETS.clear()
    yield


@pytest.fixture(autouse=True)
def _fresh_fail_open_and_future_counts(monkeypatch: pytest.MonkeyPatch):
    """Autouse: every test starts with no fail-open counts and no held-back readings, and polls
    start no held-back count (Round 21, FIX-D6, FIX-D13).

    Both are process memory (``engine.fail_open.COUNTERS``, ``connectors.future_dated``) and the
    suite runs in one process: without this, a Health reading in one test would name a step an
    earlier test made fail, and a poll would leave a background count running into the next
    test. The tests of the count turn ``COUNT_ON_POLL`` back on. A restart clears them the
    same way."""
    from app.connectors import future_dated
    from app.engine import fail_open

    fail_open.reset()
    future_dated.reset()
    monkeypatch.setattr(future_dated, "COUNT_ON_POLL", False)
    yield
    future_dated.reset()
    fail_open.reset()


@pytest.fixture
def freeze_poll_until(monkeypatch: pytest.MonkeyPatch):
    """Freeze the bound of every poll read (Round 21, FIX-D3) at a chosen epoch millisecond.

    ``freeze_poll_until(ms)`` sets it and returns ``ms``; call it again to move the bound. A test
    that polls events dated after the real clock freezes the bound past them; the bound is never
    widened to make a test pass."""
    from app.connectors import elastic

    def freeze(ms: int) -> int:
        monkeypatch.setattr(elastic, "_poll_until_ms", lambda: int(ms))
        return int(ms)

    return freeze


@pytest.fixture
def index_wildcards(monkeypatch: pytest.MonkeyPatch):
    """Teach the in-memory fake the ``_index`` wildcard a real cluster evaluates (its own
    ``wildcard`` reads document fields only). Moved here from ``test_logs_rule_filter.py``
    (Round 21) so the carve-out and feed rule scope tests share it."""
    from typing import Any

    from app.es import fake

    original = fake._matches

    def matches(query: dict[str, Any], doc_id: str, src: dict[str, Any], index: str = "") -> bool:
        spec = query.get("wildcard") if isinstance(query, dict) else None
        if isinstance(spec, dict) and set(spec) == {"_index"}:
            value = spec["_index"]
            pattern = value.get("value") if isinstance(value, dict) else value
            return fake._wildcard_regex(str(pattern), False).fullmatch(index) is not None
        return original(query, doc_id, src, index)

    monkeypatch.setattr(fake, "_matches", matches)


@pytest.fixture(autouse=True)
def _reset_case_page_cache():
    """Autouse: clear the shared short-TTL case-page cache between tests.

    The cache is already self-invalidating (entries are guarded by store-object
    identity + a fetch-limit key), but clearing it keeps every test hermetic no
    matter how fixtures compose or how fast the suite runs."""
    from app.api import metrics_shared

    metrics_shared.invalidate_case_page_cache()
    yield
    metrics_shared.invalidate_case_page_cache()


def pytest_configure(config: pytest.Config) -> None:
    """Register the ``allow_network`` opt-out marker (``--strict-markers`` is on)."""
    config.addinivalue_line(
        "markers",
        "allow_network: opt this test out of the autouse offline network guard "
        "(it may make real outbound connections).",
    )
    config.addinivalue_line(
        "markers",
        "real_starter_budgets: keep the chat starter build's real wall-clock bounds "
        "(FAMILY_TIMEOUT_S, BUILD_TIMEOUT_S) for a test of the bounds themselves.",
    )
    config.addinivalue_line(
        "markers",
        "real_source_test_deadlines: keep the source test's real wall-clock bounds "
        "(GROUP_DEADLINE_S, CALL_TIMEOUT_S, POSTURE_DEADLINE_S, SLOW_CALL_S) for a test of "
        "the bounds themselves.",
    )


@pytest.fixture
def mock_provider() -> MockProvider:
    return MockProvider()


@pytest.fixture
def secrets() -> Secrets:
    # _env_file=None so tests never pick up a developer .env.
    return Secrets(
        _env_file=None,
        es_store_enabled=False,
        redis_url="",  # Cache falls back to in-memory
        anthropic_api_key=None,
        openai_api_key=None,
    )


@pytest_asyncio.fixture
async def app_state(secrets: Secrets, mock_provider: MockProvider):
    es = InMemoryESClient()
    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}
    state = AppState.create(secrets=secrets, es=es, provider_overrides=overrides)
    await state.startup(start_poller=False)
    # Make the suite "set up" so poll/settings behave as in production.
    prefs = state.prefs.model_copy(update={"setup_complete": True})
    await state.update_prefs(prefs)
    yield state
    await state.shutdown()


def make_log_event(
    *,
    ip: str = "203.0.113.10",
    user: str = "root",
    host: str = "web01",
    rule: str = "linux_auth",
    severity: float = 7.0,
    ts_millis: int | None = None,
    action: str = "login",
    outcome: str = "failure",
) -> dict:
    """Build an ECS-ish log _source document matching default field mappings."""
    ts = ts_millis if ts_millis is not None else to_millis(now_utc())
    from datetime import datetime, timezone

    iso = datetime.fromtimestamp(ts / 1000.0, tz=timezone.utc).isoformat()
    return {
        "@timestamp": iso,
        "source": {"ip": ip},
        "user": {"name": user},
        "host": {"name": host},
        "event": {"module": rule, "action": action, "outcome": outcome, "severity": severity},
        "rule": {"name": rule},
        "message": f"{rule} {action} {outcome} from {ip} user {user}",
    }


def mount_moved_routers(api, *, dependencies=None) -> None:
    """Mount the feature routers that hold routes carved OUT of the ``routes.py``
    monolith in Round 5 (Coupling-E) so a locally-built test app matches production.

    Paths/methods/auth are byte-identical to the monolith they came from; a test that
    builds its own ``FastAPI`` app and exercises a MOVED route (branding / prefs /
    saved views / terminology / rag / memory / search / audit / notifications) must
    include these so the route resolves exactly as it does under ``app.main.app``.
    Pass ``dependencies`` to mirror the production ``require_auth`` mount when the test
    turns auth on.
    """
    from app.api.routes_audit import router as audit_router
    from app.api.routes_notifications import router as notifications_router
    from app.api.routes_prefs import router as prefs_router
    from app.api.routes_rag import router as rag_router
    from app.api.routes_search import router as search_router
    from app.api.routes_runbooks import router as runbooks_router

    kwargs = {"dependencies": dependencies} if dependencies else {}
    for _r in (
        prefs_router,
        rag_router,
        search_router,
        audit_router,  # Round 14: GET /api/audit moved out of routes_search
        notifications_router,
        runbooks_router,
    ):
        api.include_router(_r, **kwargs)


@pytest.fixture
def client(secrets, mock_provider):
    """A TestClient over the full app with a fake ES + mock LLM (own event loop)."""
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.api.routes import router

    overrides = {"anthropic": mock_provider, "openai": mock_provider, "mock": mock_provider}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state = AppState.create(secrets=secrets, es=InMemoryESClient(), provider_overrides=overrides)
        await state.startup(start_poller=False)
        await state.update_prefs(state.prefs.model_copy(update={"setup_complete": True}))
        app.state.tlsoc = state
        yield
        await state.shutdown()

    api = FastAPI(lifespan=lifespan)
    api.include_router(router)
    mount_moved_routers(api)
    with TestClient(api) as c:
        yield c


def make_raw_event(
    *,
    id: str = "e1",
    ip: str = "203.0.113.10",
    user: str = "root",
    host: str = "web01",
    rule: str = "linux_auth",
    severity: float = 7.0,
    ts_millis: int | None = None,
):
    from app.models import RawEvent

    ts = ts_millis if ts_millis is not None else to_millis(now_utc())
    src = make_log_event(ip=ip, user=user, host=host, rule=rule, severity=severity, ts_millis=ts)
    return RawEvent(
        id=id, index="all-logs-2026.06.16", source=src, timestamp_millis=ts,
        ip=ip, user=user, host=host, rule=rule, rule_name=rule, severity=severity,
    )


_SEED_COUNTER = {"n": 0}


def seed_logs(es: InMemoryESClient, events: list[dict], index: str = "all-logs-2026.06.16") -> list[str]:
    ids = []
    for ev in events:
        _SEED_COUNTER["n"] += 1
        ids.append(es.add_log(index, ev, doc_id=f"ev{_SEED_COUNTER['n']}"))
    return ids
