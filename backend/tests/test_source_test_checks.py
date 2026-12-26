"""Round 19 SRC (sources SPEC 4.3, 4.4, 7.1): the source test checks on the fake.

Every check has a pass, a warning and a failure or not-permitted case; the six
critique cases (read-only key, superuser credential, write-capable key, no index,
missing time field, mapping conflict); one test per D9 privilege; an API key owned by
``elastic`` that is read only passes; the dependency table; both un-fed cursor keys; a
10-feed source tests 5; ``not_elasticsearch``; a newline in a key name stays on one
quoted line; the deadline.
"""

from __future__ import annotations

import asyncio
import ssl
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from app.config import Preferences, Secrets, SourceInstance
from app.constants import SourceType
from app.engine import source_test as st
from app.es.fake import FakeHTTPError, InMemoryESClient
from app.models import Cursor
from app.models_sources import SourceTestOptions
from app.utils import now_utc, to_millis

def _now() -> datetime:
    """The clock when a fixture document is built, never a module constant: a full suite
    reaches this file tens of minutes after collection, and the checks read ages against
    the real clock (C8 passes within 5 minutes, C9 measures recent events only). Whole
    seconds, so the newest event is never later than a window that ends in the same
    millisecond (the checks' ranges end at the run's whole millisecond)."""
    return now_utc().replace(microsecond=0)


def _iso(minutes_ago: float, *, at: datetime | None = None) -> str:
    return ((at or _now()) - timedelta(minutes=minutes_ago)).astimezone(timezone.utc).isoformat()


def _doc(minutes_ago: float, *, kind: str = "event", user: str | None = "alice", host: str | None = "web01",
         ip: str | None = "10.0.0.1", severity: int = 30, module: str = "auth", ingested_lag_s: float | None = None,
         dataset: str | None = "auth.log", rule: str | None = "rule-a") -> dict[str, Any]:
    now = _now()
    doc: dict[str, Any] = {"@timestamp": _iso(minutes_ago, at=now), "event": {"kind": kind, "module": module,
                                                                            "severity": severity},
                           "message": "hello"}
    if dataset:
        doc["event"]["dataset"] = dataset
    if ingested_lag_s is not None:
        doc["event"]["ingested"] = (now - timedelta(minutes=minutes_ago) + timedelta(seconds=ingested_lag_s)).isoformat()
    if user:
        doc["user"] = {"name": user}
    if host:
        doc["host"] = {"name": host}
    if ip:
        doc["source"] = {"ip": ip}
    if rule:
        doc["rule"] = {"name": rule}
    return doc


@pytest.fixture
def es() -> InMemoryESClient:
    c = InMemoryESClient()
    c.log_date_fields = {"@timestamp", "event.ingested"}
    for i in range(40):
        c.add_log("logs-app-2026.12.13", _doc(i * 3, kind="alert" if i % 4 == 0 else "event",
                                               host=f"web0{i % 4}"), doc_id=f"a{i}")
    return c


@pytest.fixture(autouse=True)
def _seams(monkeypatch, es):
    async def resolve(host: str, port: int) -> list[str]:
        if host.endswith(".invalid"):
            raise OSError("Name or service not known")
        if host == "metadata.example":
            return ["169.254.169.254"]
        return ["10.1.1.1"]

    class _Writer:
        def get_extra_info(self, key: str) -> Any:
            return None

        def close(self) -> None:
            return None

    async def open_conn(host: str, port: int, *, ssl_context: Any, server_hostname: Any):
        if port == 9999:
            raise ConnectionRefusedError("refused")
        if port == 9998:
            await asyncio.sleep(10)
        return None, _Writer()

    monkeypatch.setattr(st, "RESOLVE", resolve)
    monkeypatch.setattr(st, "OPEN_CONNECTION", open_conn)
    monkeypatch.setattr(st, "CLIENT_FACTORY", lambda _secrets: es)
    st.REGISTRY.clear()


SECRETS = Secrets(es_url="https://elasticsearch:9200", es_api_key="DEPLOY")


def _saved(config: dict[str, Any] | None = None, *, sid: str = "s1", primary: bool = False,
           enabled: bool = True, source_type: SourceType = SourceType.ELASTICSEARCH) -> SourceInstance:
    cfg = {"es_url": "https://es.corp:9200", "data_view_pattern": "logs-app-*"}
    cfg.update(config or {})
    return SourceInstance(id=sid, source_type=source_type, display_name="Corp", config=cfg,
                          configured_secrets=["es_api_key"], is_primary=primary, enabled=enabled)


def _target(es: InMemoryESClient, saved: SourceInstance | None = None, *, secrets: Secrets | None = None,
            draft_config: dict[str, Any] | None = None, draft_secrets: dict[str, Any] | None = None,
            options: SourceTestOptions | None = None, prefs: Preferences | None = None,
            source_type: str = "elasticsearch", cursor_store: Any = None) -> st.SourceTestTarget:
    sec = (secrets or SECRETS).model_copy(deep=True)
    if saved is not None and saved.config.get("es_url"):
        sec.set_source_secret(saved.id, "es_api_key", "SAVED")
    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = lambda _secrets: es  # the client this test reads through
    try:
        return st.build_target(prefs=prefs or Preferences(), secrets=sec, deployment_client=es, saved=saved,
                               source_type=source_type, draft_config=draft_config, draft_secrets=draft_secrets,
                               options=options or SourceTestOptions(), cursor_store=cursor_store)
    finally:
        st.CLIENT_FACTORY = original


async def _run(target: st.SourceTestTarget, group: str, options: SourceTestOptions | None = None,
               check: str | None = None) -> dict[str, Any]:
    outcome, _feeds, _more = await st.run_group(target, group, options or SourceTestOptions(), check=check)
    return {"by": {c.id: c for c in outcome.checks}, "outcome": outcome}


def _c(result: dict[str, Any], cid: str) -> Any:
    return result["by"][cid]


# --------------------------------------------------------------------------- #
# Plain text and the classifier
# --------------------------------------------------------------------------- #
def test_quote_removes_controls_and_cuts() -> None:
    assert st.quote("key\nname x​") == "'keynamex'"
    assert len(st.quote("x" * 500)) == 122


@pytest.mark.parametrize("error, source_type, kind", [
    (type("UnsupportedProductError", (Exception,), {})("not elasticsearch"), "elasticsearch", "not_elasticsearch"),
    (FakeHTTPError(406, "Accept version must be either version 8 or 7, compatible-with=8"), "elasticsearch",
     "not_elasticsearch"),
    (FakeHTTPError(401, "unauthorized"), "opensearch", "not_elasticsearch"),
    (FakeHTTPError(401, "unable to authenticate"), "elasticsearch", "unauthorized"),
    (FakeHTTPError(403, "security_exception"), "elasticsearch", "forbidden"),
    (RuntimeError("Read-only ES API key (ES_API_KEY) is not configured"), "elasticsearch", "credential_missing"),
    (RuntimeError("ConnectionTimeout caused by"), "elasticsearch", "timeout"),
    (RuntimeError("Name or service not known"), "elasticsearch", "dns"),
    (RuntimeError("[Errno 111] Connection refused"), "elasticsearch", "refused"),
    # SRC-C7: the bundled driver's own wording of a refused connection.
    (RuntimeError("ConnectionError(Cannot connect to host 127.0.0.1:9 ssl:default [Connect call failed "
                  "('127.0.0.1', 9)]) caused by: ClientConnectorError(Cannot connect to host 127.0.0.1:9 "
                  "ssl:default [Connect call failed ('127.0.0.1', 9)])"), "elasticsearch", "refused"),
    (ConnectionRefusedError("x"), "elasticsearch", "refused"),
    (RuntimeError("Cannot connect to host es:443 ssl:True [SSLCertVerificationError: (1, '[SSL: "
                  "CERTIFICATE_VERIFY_FAILED] certificate verify failed: self signed certificate')]"),
     "elasticsearch", "tls_untrusted"),
    (RuntimeError("CERTIFICATE_VERIFY_FAILED Hostname mismatch"), "elasticsearch", "tls_hostname"),
    (RuntimeError("CERTIFICATE_VERIFY_FAILED certificate has expired"), "elasticsearch", "tls_expired"),
    (RuntimeError("CERTIFICATE_VERIFY_FAILED self signed"), "elasticsearch", "tls_untrusted"),
    (FakeHTTPError(404, "index_not_found"), "elasticsearch", "not_found"),
    (RuntimeError("weird secret=abc"), "elasticsearch", "other"),
])
def test_classifier(error: Exception, source_type: str, kind: str) -> None:
    got_kind, sentence = st.classify_error(error, source_type=source_type)
    assert got_kind == kind
    assert "abc" not in sentence  # never the raw text


# --------------------------------------------------------------------------- #
# connection: C1, C2
# --------------------------------------------------------------------------- #
async def test_c1_c2_pass(es) -> None:
    r = await _run(_target(es, _saved()), "connection")
    assert _c(r, "C1").status == "pass" and _c(r, "C1").summary == "'es.corp' resolves to 10.1.1.1; port 9200."
    assert _c(r, "C2").status == "pass" and _c(r, "C2").summary.startswith("Connected in")
    assert _c(r, "C1").calls and _c(r, "C1").calls[0].method == "DNS"


async def test_c1_draft_without_url_fails_without_a_call(es) -> None:
    r = await _run(_target(es, None, draft_config={"data_view_pattern": "x-*"}), "connection")
    c1 = _c(r, "C1")
    assert c1.status == "fail" and c1.summary == "No Elasticsearch URL is set."
    assert "Or choose Use this deployment's connection." in (c1.remediation or "")
    assert not c1.calls and _c(r, "C2").summary == st.NOT_RUN_CONNECTION
    assert r["outcome"].stop and r["outcome"].stop_reason == st.STOP_CONNECTION


async def test_c1_saved_blank_url_is_info_on_the_deployment(es) -> None:
    saved = SourceInstance(id="d1", source_type=SourceType.ELASTICSEARCH, config={"data_view_pattern": "logs-app-*"})
    r = await _run(_target(es, saved), "connection")
    assert _c(r, "C1").status == "info"
    assert "uses the deployment's Elasticsearch connection" in _c(r, "C1").summary
    assert _c(r, "C2").status == "info"


async def test_c1_warnings_and_failures(es) -> None:
    http = await _run(_target(es, _saved({"es_url": "http://es.corp:9200"})), "connection")
    assert _c(http, "C1").status == "warn" and "unencrypted" in _c(http, "C1").summary
    noport = await _run(_target(es, _saved({"es_url": "https://es.corp"})), "connection")
    assert _c(noport, "C1").status == "warn" and "443" in _c(noport, "C1").summary
    unresolved = await _run(_target(es, _saved({"es_url": "https://nope.invalid:9200"})), "connection")
    assert _c(unresolved, "C1").status == "fail"
    assert _c(unresolved, "C1").summary == "The host name 'nope.invalid' could not be resolved from this backend."
    meta = await _run(_target(es, _saved({"es_url": "https://metadata.example:80"})), "connection")
    assert _c(meta, "C1").status == "fail" and "link-local" in _c(meta, "C1").summary
    literal = await _run(_target(es, None, draft_config={"es_url": "http://169.254.169.254:80"},
                                 draft_secrets={"es_api_key": "K"}), "connection")
    assert _c(literal, "C1").status == "fail" and not _c(literal, "C1").calls
    bad = await _run(_target(es, None, draft_config={"es_url": "elasticsearch:9200"},
                             draft_secrets={"es_api_key": "K"}), "connection")
    assert _c(bad, "C1").summary == "The URL cannot be used: it must start with https:// or http://."


async def test_c1_refuses_an_address_read_two_ways(es, monkeypatch) -> None:
    """SEC-1: a backslash before ``@`` names one host to ``urlsplit`` and another to the
    driver, so C1 fails with no name lookup, no connection and no key sent; SEC-4: a
    link-local address written as IPv4-mapped IPv6 is refused as link-local."""
    lookups: list[str] = []

    async def resolve(host: str, port: int) -> list[str]:
        lookups.append(host)
        return ["10.1.1.1"]

    monkeypatch.setattr(st, "RESOLVE", resolve)
    target = _target(es, None, draft_config={"es_url": "https://attacker.example\\@es.corp:9200"},
                     draft_secrets={"es_api_key": "K"})
    assert not target.connection.sends_key and target.client is None
    out = await _run(target, "connection")
    assert _c(out, "C1").status == "fail" and not lookups
    assert _c(out, "C1").summary == ("The URL cannot be used: its address can be read more than one way. "
                                     "Remove any backslash, space or unusual character from it.")
    mapped = await _run(_target(es, None, draft_config={"es_url": "https://[::ffff:169.254.169.254]:80"},
                                draft_secrets={"es_api_key": "K"}), "connection")
    assert _c(mapped, "C1").status == "fail" and "link-local" in _c(mapped, "C1").summary
    # SEC-4: the same address written as one number is refused before any lookup.
    numeric = _target(es, None, draft_config={"es_url": "http://2852039166:80"}, draft_secrets={"es_api_key": "K"})
    assert not numeric.connection.sends_key and numeric.client is None
    out = await _run(numeric, "connection")
    assert _c(out, "C1").status == "fail" and not lookups
    assert _c(out, "C1").summary == ("The URL cannot be used: its address is a number in an unusual form. "
                                     "Write an IPv4 address as four numbers separated by dots, for example 10.0.0.5.")


async def test_c2_refused_and_timeout(es, monkeypatch) -> None:
    refused = await _run(_target(es, _saved({"es_url": "https://es.corp:9999"})), "connection")
    assert _c(refused, "C2").status == "fail"
    assert _c(refused, "C2").summary == "The server at 'es.corp':9999 refused the connection."
    monkeypatch.setattr(st, "CONNECT_TIMEOUT_S", 0.05)
    slow = await _run(_target(es, _saved({"es_url": "https://es.corp:9998"})), "connection")
    assert _c(slow, "C2").status == "fail" and "within 3 seconds" in _c(slow, "C2").summary


async def test_c2_verification_off_warns(es) -> None:
    r = await _run(_target(es, _saved({"es_verify_certs": False})), "connection")
    assert _c(r, "C2").status == "warn" and "verification is off" in _c(r, "C2").summary


# --------------------------------------------------------------------------- #
# identity: C3, C4, C5 (and D9)
# --------------------------------------------------------------------------- #
async def test_read_only_key_passes_identity(es) -> None:
    r = await _run(_target(es, _saved()), "identity")
    assert _c(r, "C3").summary == "An API key named 'agentic-soc-read', created by 'agentic-soc-reader'."
    assert _c(r, "C4").status == "pass"
    assert _c(r, "C4").summary.startswith("Read only:")
    assert _c(r, "C5").status == "not_permitted"
    assert not r["outcome"].stop


async def test_elastic_owned_read_only_api_key_passes(es) -> None:
    es.log_security_identity = {"username": "elastic", "roles": ["superuser"], "authentication_type": "api_key",
                                "api_key": {"id": "k", "name": "ro"}}
    r = await _run(_target(es, _saved()), "identity")
    assert _c(r, "C3").status == "pass" and _c(r, "C4").status == "pass"


@pytest.mark.parametrize("ident, sentence", [
    ({"username": "elastic", "roles": ["superuser"], "authentication_type": "realm"},
     "This credential is the elastic superuser."),
    ({"username": "kibana_system", "roles": [], "authentication_type": "realm"},
     "This credential is kibana_system, Kibana's own service account."),
    ({"username": "ops", "roles": ["superuser"], "authentication_type": "realm"},
     "This credential's user has the superuser role."),
    ({"username": "elastic/fleet-server", "roles": [], "authentication_type": "token"},
     "This credential is a service account token."),
])
async def test_d9_identity_stops(es, ident, sentence) -> None:
    es.log_security_identity = ident
    r = await _run(_target(es, _saved()), "identity")
    assert _c(r, "C3").status == "fail" and _c(r, "C3").summary == sentence
    assert r["outcome"].stop and r["outcome"].stop_reason == st.STOP_D9
    assert _c(r, "C4").status == "skipped"


async def test_user_credential_warns(es) -> None:
    es.log_security_identity = {"username": "reader", "roles": ["logs_reader"], "authentication_type": "realm"}
    r = await _run(_target(es, _saved()), "identity")
    assert _c(r, "C3").status == "warn" and "not as an API key" in _c(r, "C3").summary


@pytest.mark.parametrize("priv", st.D9_INDEX_PRIVILEGES)
async def test_d9_each_index_privilege_stops(es, priv) -> None:
    es.log_privileges = {"cluster": set(), "index": {"read", "view_index_metadata", priv}}
    r = await _run(_target(es, _saved()), "identity")
    c4 = _c(r, "C4")
    assert c4.status == "fail" and f"('{priv}')" in c4.summary and c4.evidence.get("d9")
    assert r["outcome"].stop and r["outcome"].stop_reason == st.STOP_D9


@pytest.mark.parametrize("priv", st.D9_CLUSTER_PRIVILEGES)
async def test_d9_each_cluster_privilege_stops(es, priv) -> None:
    es.log_privileges = {"cluster": {priv}, "index": {"read", "view_index_metadata"}}
    r = await _run(_target(es, _saved()), "identity")
    c4 = _c(r, "C4")
    assert c4.status == "fail"
    if priv != "all":
        assert c4.summary == f"This key can administer the cluster ('{priv}')."
    assert r["outcome"].stop_reason == st.STOP_D9


async def test_c4_limits_and_unknown_names(es) -> None:
    es.log_privileges = {"cluster": {"monitor"}, "index": {"read", "view_index_metadata"}}
    monitor = await _run(_target(es, _saved()), "identity")
    assert _c(monitor, "C4").status == "warn" and "harmless" in _c(monitor, "C4").summary
    es.log_privileges = {"cluster": set(), "index": {"read"}}
    meta = await _run(_target(es, _saved()), "identity")
    assert _c(meta, "C4").status == "warn" and "index metadata" in _c(meta, "C4").summary
    es.log_privileges = {"cluster": set(), "index": set()}
    noread = await _run(_target(es, _saved()), "identity")
    assert _c(noread, "C4").status == "fail" and _c(noread, "C4").summary == "The key cannot read 'logs-app-*'."
    es.log_privileges = {"cluster": set(), "index": {"read", "view_index_metadata"}}
    es.log_unknown_privileges = {"manage_data_stream_lifecycle", "manage_leader_index"}
    unknown = await _run(_target(es, _saved()), "identity")
    c4 = _c(unknown, "C4")
    assert c4.status == "pass" and set(c4.evidence["unknown"]) == {"manage_data_stream_lifecycle",
                                                                    "manage_leader_index"}
    assert any("does not know the privilege" in n for n in c4.evidence["notes"])


async def test_c3_failures(es) -> None:
    es.log_errors = {"authenticate": FakeHTTPError(401, "unable to authenticate")}
    r401 = await _run(_target(es, _saved()), "identity")
    assert _c(r401, "C3").summary == "The key was rejected (HTTP 401)." and r401["outcome"].stop
    es.log_errors = {"authenticate": FakeHTTPError(403, "forbidden")}
    r403 = await _run(_target(es, _saved()), "identity")
    assert _c(r403, "C3").status == "not_permitted"
    es.log_errors = {"authenticate": type("UnsupportedProductError", (Exception,), {})("x")}
    product = await _run(_target(es, _saved()), "identity")
    assert _c(product, "C3").evidence["error_kind"] == "not_elasticsearch"
    assert product["outcome"].stop_reason == st.STOP_BACKEND


async def test_c3_opensearch_401_is_not_elasticsearch(es) -> None:
    es.log_errors = {"authinfo": FakeHTTPError(401, "Unauthorized")}
    saved = _saved(source_type=SourceType.OPENSEARCH)
    r = await _run(_target(es, saved, source_type="opensearch"), "identity")
    assert _c(r, "C3").summary.startswith("The server answered, but this backend reads Elasticsearch only.")


async def test_c3_key_problems(es) -> None:
    lost = SourceInstance(id="s1", source_type=SourceType.ELASTICSEARCH, configured_secrets=["es_api_key"],
                          config={"es_url": "https://es.corp:9200", "data_view_pattern": "x"})
    target = st.build_target(prefs=Preferences(), secrets=SECRETS.model_copy(), deployment_client=es, saved=lost,
                             source_type="elasticsearch")
    r = await _run(target, "identity")
    assert _c(r, "C3").summary == "Its key was lost when the backend restarted. Enter it again."
    moved = await _run(_target(es, _saved(), draft_config={"es_url": "https://other:9200"}), "identity")
    assert _c(moved, "C3").summary == ("Enter the API key (read-only) for this address. "
                                       "A saved key is never sent to a new address.")


async def test_c5_pass_and_old_version(es, monkeypatch) -> None:
    es.log_cluster_monitor = True
    r = await _run(_target(es, _saved()), "identity")
    assert _c(r, "C5").summary == "Elasticsearch 8.19.12, cluster 'fake'."

    async def old_info() -> dict[str, Any]:
        return {"cluster_name": "old", "version": {"number": "7.17.0"}}

    monkeypatch.setattr(es, "info_logs", old_info)
    r2 = await _run(_target(es, _saved()), "identity")
    assert _c(r2, "C5").status == "warn"


async def test_newline_in_key_name_stays_one_line(es) -> None:
    es.log_security_identity = {"username": "a\nb", "authentication_type": "api_key",
                                "api_key": {"name": "evil\nkey name"}}
    r = await _run(_target(es, _saved()), "identity")
    assert "\n" not in _c(r, "C3").summary and "'evilkeyname'" in _c(r, "C3").summary


# --------------------------------------------------------------------------- #
# indices: C11, C7, C6, C12, C13
# --------------------------------------------------------------------------- #
async def test_indices_pass(es) -> None:
    r = await _run(_target(es, _saved()), "indices")
    assert _c(r, "C11").status == "pass" and "No conflicts on mapped fields." in _c(r, "C11").summary
    assert _c(r, "C7").summary == "'@timestamp' is a date in the matched index."
    c6 = _c(r, "C6")
    assert c6.status == "pass" and "events in the last 24 hours" in c6.summary
    assert c6.evidence["feeds"][0]["indices"][0]["events"] == 40
    assert _c(r, "C13").status in ("pass", "warn")
    assert _c(r, "C12").status in ("pass", "warn")


async def test_no_index_fails_with_suggestions(es) -> None:
    es.add_log("logs-net-2026.12.13", _doc(1))
    r = await _run(_target(es, _saved({"data_view_pattern": "missing-*"})), "indices")
    c6 = _c(r, "C6")
    assert c6.status == "fail" and c6.summary == "No index matches 'missing-*'."
    assert "Indices this key can see" in (c6.remediation or "")
    assert any(f.value == "logs-net-*" for f in c6.fixes)
    assert r["outcome"].stop and r["outcome"].stop_reason == st.STOP_PATTERNS


async def test_c6_warnings(es) -> None:
    es.add_log("logs-app-2026.12.01", _doc(60 * 24 * 12))
    es.closed_log_indices = {"logs-app-2026.12.01"}
    closed = await _run(_target(es, _saved()), "indices")
    assert _c(closed, "C6").status == "warn" and "closed" in _c(closed, "C6").summary
    old = InMemoryESClient()
    old.log_date_fields = {"@timestamp"}
    old.add_log("old-1", _doc(60 * 24 * 3))
    stale = await _run(_target(old, _saved({"data_view_pattern": "old-*"})), "indices")
    assert "none has an event in the last 24 hours" in _c(stale, "C6").summary
    overlap = await _run(_target(es, _saved({"index_patterns": [
        {"pattern": "logs-*", "role": "events"}, {"pattern": "logs-app-*", "role": "alerts"}]})), "indices")
    assert any("both match" in c.summary for c in [_c(overlap, "C6")]) or _c(overlap, "C6").status in ("warn", "pass")


async def test_mapping_conflict_and_missing_time_field(es) -> None:
    es.set_log_field_types("logs-app-2026.12.13", {"user.name": ["keyword", "text"]})
    r = await _run(_target(es, _saved()), "indices")
    assert _c(r, "C11").status == "warn" and "conflicting types" in _c(r, "C11").summary
    kw = InMemoryESClient()  # no log_date_fields: '@timestamp' reads keyword
    kw.add_log("kw-1", _doc(1))
    r2 = await _run(_target(kw, _saved({"data_view_pattern": "kw-*"})), "indices")
    assert _c(r2, "C7").status == "fail" and _c(r2, "C7").summary == "'@timestamp' is 'keyword', not a date."
    data = await _run(_target(kw, _saved({"data_view_pattern": "kw-*"})), "data")
    assert all(c.status == "skipped" for c in data["by"].values())
    assert _c(data, "C8").summary == ("Not run: '@timestamp' is not a date in these indices. "
                                      "Fix the time field first.")
    assert not any(c.summary == "The request failed." for c in data["by"].values())
    absent = await _run(_target(es, _saved({"time_field": "event.created"})), "indices")
    assert _c(absent, "C7").summary == "'event.created' is not in any matched index."
    assert any(f.kind == "set_time_field" and f.value == "@timestamp" for f in _c(absent, "C7").fixes)


async def test_field_caps_not_permitted_cascade(es) -> None:
    es.log_errors = {"field_caps": FakeHTTPError(403, "no")}
    r = await _run(_target(es, _saved()), "indices")
    for cid in ("C11", "C7", "C12", "C13"):
        assert _c(r, cid).status == "not_permitted", cid
        assert _c(r, cid).summary == st.NOT_VISIBLE_FIELDS
    assert _c(r, "C6").status in ("pass", "warn")


async def test_c13_low_population_missing_field_and_ladder(es) -> None:
    sparse = InMemoryESClient()
    sparse.log_date_fields = {"@timestamp"}
    for i in range(10):
        sparse.add_log("sp-1", _doc(i, user="bob" if i == 0 else None, severity=500 if i == 1 else 20))
    r = await _run(_target(sparse, _saved({"data_view_pattern": "sp-*", "host_field": "hostname"})), "indices")
    c13 = _c(r, "C13")
    assert c13.status == "fail" and c13.summary == "'hostname' is not in this data."
    assert any(f.kind == "set_mapping" and f.field == "host_field" and f.value == "host.name" for f in c13.fixes)
    r2 = await _run(_target(sparse, _saved({"data_view_pattern": "sp-*"})), "indices")
    c13b = _c(r2, "C13")
    assert c13b.status == "warn"
    fields = {f["mapping"]: f for f in c13b.evidence["feeds"][0]["fields"]}
    assert fields["user_field"]["populated_pct"] == 10
    assert any(f.kind == "set_severity_scale" and f.value == 1000.0 for f in c13b.fixes)


async def test_c12_warnings(es) -> None:
    r = await _run(_target(es, _saved()), "indices")
    assert _c(r, "C12").summary == "related.ip is absent, so an address held only in a related field is not found."
    es.add_log("logs-app-2026.12.13", {**_doc(1), "related": {"ip": ["10.0.0.1"]}})
    r2 = await _run(_target(es, _saved()), "indices")
    assert _c(r2, "C12").status == "pass"


# --------------------------------------------------------------------------- #
# data: C8, C9, C10, C14, C15, C18, C22, C23
# --------------------------------------------------------------------------- #
def test_fixture_documents_are_dated_when_built(monkeypatch) -> None:
    """INT (Round 19 merged suite): dated at import, the fixture events were 40 minutes
    old by the time a full run reached this file, so C8 read 'info' instead of 'pass' and
    C9 found no recent events. They are dated when built."""
    later = now_utc() + timedelta(minutes=45)
    monkeypatch.setitem(globals(), "now_utc", lambda: later)
    doc = _doc(0, ingested_lag_s=10)
    built = later.replace(microsecond=0)
    assert doc["@timestamp"] == built.astimezone(timezone.utc).isoformat()
    assert datetime.fromisoformat(doc["event"]["ingested"]) == built + timedelta(seconds=10)


async def test_data_group_pass(es) -> None:
    r = await _run(_target(es, _saved()), "data")
    assert _c(r, "C8").status == "pass" and _c(r, "C8").summary.startswith("Newest event")
    assert _c(r, "C9").summary == "Lag cannot be measured: this data has no event.ingested field."
    assert _c(r, "C10").status == "pass" and len(_c(r, "C10").evidence["hourly"]) == 168
    assert _c(r, "C15").summary == "No scope filters are set; every event is read."
    assert _c(r, "C18").status in ("pass", "warn") and _c(r, "C18").evidence["samples"]
    sample = _c(r, "C18").evidence["samples"][0]
    assert sample["raw_json"].startswith("{") and sample["ocsf"]["filled"]
    # SRC-X15: the class and the severity are read from the event (numbers and words).
    assert isinstance(sample["ocsf"]["class_uid"], int) and sample["ocsf"]["class_name"]
    assert sample["ocsf"]["severity"] == st.OCSF_SEVERITY_WORDS[sample["ocsf"]["severity_id"]]
    assert _c(r, "C22").status in ("pass", "warn") and _c(r, "C22").evidence["hosts_7d"] == 4
    assert _c(r, "C23").summary == ("'logs-app-*' holds 1 dataset (event.dataset) in the last 24 hours; "
                                     "the largest is 'auth.log' (100%).")


async def test_c8_ages(es) -> None:
    old = InMemoryESClient()
    old.log_date_fields = {"@timestamp"}
    old.add_log("old-1", _doc(60 * 5))
    r = await _run(_target(old, _saved({"data_view_pattern": "old-*"})), "data")
    assert _c(r, "C8").status == "warn" and "hours old" in _c(r, "C8").summary
    quiet = InMemoryESClient()
    quiet.log_date_fields = {"@timestamp"}
    quiet.add_log("q-1", _doc(20))
    r2 = await _run(_target(quiet, _saved({"data_view_pattern": "q-*"})), "data")
    assert _c(r2, "C8").status == "info"
    future = InMemoryESClient()
    future.log_date_fields = {"@timestamp"}
    future.add_log("f-1", _doc(-60))
    r3 = await _run(_target(future, _saved({"data_view_pattern": "f-*"})), "data")
    assert "in the future" in _c(r3, "C8").summary
    empty = InMemoryESClient()
    await empty.create_index("e-1")  # an index whose template maps the time field, no events
    empty.set_log_field_types("e-1", {"@timestamp": "date"})
    r4 = await _run(_target(empty, _saved({"data_view_pattern": "e-*"})), "data")
    assert _c(r4, "C8").summary == "'e-*' holds no events yet."


async def test_c9_lag(es) -> None:
    lag = InMemoryESClient()
    lag.log_date_fields = {"@timestamp", "event.ingested"}
    for i in range(30):
        lag.add_log("l-1", _doc(i * 0.2, ingested_lag_s=10))
    r = await _run(_target(lag, _saved({"data_view_pattern": "l-*"})), "data")
    assert _c(r, "C9").status == "pass" and "10 s after they happen (p95)" in _c(r, "C9").summary
    slow = InMemoryESClient()
    slow.log_date_fields = {"@timestamp", "event.ingested"}
    for i in range(30):
        slow.add_log("l-1", _doc(i * 0.2, ingested_lag_s=600))
    r2 = await _run(_target(slow, _saved({"data_view_pattern": "l-*"})), "data")
    assert _c(r2, "C9").status == "warn" and "falls behind the poll cursor" in _c(r2, "C9").summary
    few = InMemoryESClient()
    few.log_date_fields = {"@timestamp", "event.ingested"}
    few.add_log("l-1", _doc(1, ingested_lag_s=5))
    r3 = await _run(_target(few, _saved({"data_view_pattern": "l-*"})), "data")
    assert _c(r3, "C9").summary == "Too few recent events to measure lag (1)."


async def test_c10_busiest_hour_and_usual(es) -> None:
    busy = InMemoryESClient()
    busy.log_date_fields = {"@timestamp"}
    for i in range(100):
        busy.add_log("b-1", _doc(1 + i * 0.001))
    # One event a page, one poll an hour: 64 events an hour drain; the hour held 100.
    prefs = Preferences().model_copy(update={"poll_batch_size": 1, "poll_interval_seconds": 3600})
    r = await _run(_target(busy, _saved({"data_view_pattern": "b-*"}), prefs=prefs), "data")
    assert _c(r, "C10").status == "warn" and _c(r, "C10").summary.startswith("The busiest hour (100 events)")
    drop = InMemoryESClient()
    drop.log_date_fields = {"@timestamp"}
    for day in range(1, 7):
        for i in range(20):
            drop.add_log("d-1", _doc(60 * 24 * day + i))
    drop.add_log("d-1", _doc(5))
    r2 = await _run(_target(drop, _saved({"data_view_pattern": "d-*"})), "data")
    assert _c(r2, "C10").status == "warn" and "of a usual 24 hours" in _c(r2, "C10").summary


async def test_c10_names_the_feed_that_dropped(es) -> None:
    """Review DEMO-13: on a source with several feeds, a per-feed volume drop names its
    feed, so a quiet detections feed never reads as the whole source dropping."""
    two = InMemoryESClient()
    two.log_date_fields = {"@timestamp"}
    for day in range(0, 7):
        for i in range(20):
            two.add_log("ev-1", _doc(60 * 24 * day + i + 1))
    for day in range(1, 7):
        for i in range(20):
            two.add_log("al-1", _doc(60 * 24 * day + i))
    two.add_log("al-1", _doc(5))
    feeds = [{"id": "dets", "pattern": "al-*", "role": "alerts", "label": "Detections"},
             {"id": "logs", "pattern": "ev-*", "role": "events", "label": "Event logs"}]
    r = await _run(_target(two, _saved({"data_view_pattern": "al-*,ev-*", "index_patterns": feeds})), "data")
    c10 = _c(r, "C10")
    assert c10.status == "warn"
    assert c10.summary == "The 'Detections' feed's last 24 hours hold 5% of its usual 24 hours (20).", c10.summary


async def test_c14_roles(es) -> None:
    alerts = InMemoryESClient()
    alerts.log_date_fields = {"@timestamp"}
    for i in range(10):
        alerts.add_log("al-1", _doc(i, kind="alert"))
    events_feed = _saved({"data_view_pattern": "al-*", "index_patterns": [{"pattern": "al-*", "role": "events"}]})
    r = await _run(_target(alerts, events_feed), "data")
    c14 = _c(r, "C14")
    assert c14.status == "warn"
    assert c14.summary == ("This feed's role is Events, but 100% of its documents are alerts. "
                           "Set the role to Alerts to investigate every alert.")
    assert any(f.kind == "set_feed_role" and f.value == "alerts" for f in c14.fixes)
    assert r["outcome"].suggestions.roles
    alerts_feed = _saved({"data_view_pattern": "al-*", "index_patterns": [{"pattern": "al-*", "role": "alerts"}]})
    r2 = await _run(_target(alerts, alerts_feed), "data")
    assert _c(r2, "C14").status == "pass" and "suits an Alerts feed" in _c(r2, "C14").summary
    events_only = InMemoryESClient()
    events_only.log_date_fields = {"@timestamp"}
    for i in range(10):
        events_only.add_log("ev-1", _doc(i, kind="event"))
    wrong = _saved({"data_view_pattern": "ev-*", "index_patterns": [{"pattern": "ev-*", "role": "alerts"}]})
    r3 = await _run(_target(events_only, wrong), "data")
    assert _c(r3, "C14").status == "warn" and "mostly event.kind: event" in _c(r3, "C14").summary
    r4 = await _run(_target(es, _saved()), "data")  # un-fed
    assert _c(r4, "C14").status == "info" and "split the source" in _c(r4, "C14").summary
    assert any(f.feed_id == "" and f.label == "Split into feeds" for f in _c(r4, "C14").fixes)


async def test_c15_scope(es) -> None:
    prefs = Preferences().model_copy(update={"severity_threshold": 99.0})
    r = await _run(_target(es, _saved(), prefs=prefs), "data")
    assert _c(r, "C15").status == "warn" and _c(r, "C15").summary == "Your scope filters remove every event in 'logs-app-*'."
    prefs2 = Preferences().model_copy(update={"severity_threshold": 10.0})
    r2 = await _run(_target(es, _saved(), prefs=prefs2), "data")
    assert _c(r2, "C15").status == "pass" and "pass your scope filters (100%)" in _c(r2, "C15").summary


async def test_c18_excluded_view_and_missing_users(es) -> None:
    prefs = Preferences().model_copy(update={"severity_threshold": 99.0})
    opts = SourceTestOptions(sample_view="excluded", sample_size=5)
    r = await _run(_target(es, _saved(), prefs=prefs, options=opts), "data", opts, check="C18")
    samples = _c(r, "C18").evidence["samples"]
    assert samples and all(s["excluded_by"] == "severity_threshold" for s in samples)
    nouser = InMemoryESClient()
    nouser.log_date_fields = {"@timestamp"}
    for i in range(5):
        nouser.add_log("n-1", _doc(i, user=None))
    r2 = await _run(_target(nouser, _saved({"data_view_pattern": "n-*"})), "data", check="C18")
    assert _c(r2, "C18").summary == "5 of 5 samples have no user. They correlate by host."
    none = InMemoryESClient()
    none.log_date_fields = {"@timestamp"}
    none.add_log("z-1", _doc(60 * 30))
    r3 = await _run(_target(none, _saved({"data_view_pattern": "z-*"})), "data", check="C18")
    assert _c(r3, "C18").summary == "No events in the last 24 hours to sample. Widen the window."


async def test_c22_quiet_hosts_and_no_host_field(es) -> None:
    hosts = InMemoryESClient()
    hosts.log_date_fields = {"@timestamp"}
    for h in ("a", "b", "c"):
        hosts.add_log("h-1", _doc(60 * 30, host=h))
    hosts.add_log("h-1", _doc(1, host="a"))
    r = await _run(_target(hosts, _saved({"data_view_pattern": "h-*"})), "data", check="C22")
    c22 = _c(r, "C22")
    assert c22.status == "warn" and c22.summary.startswith("2 hosts that reported in the last 7 days")
    assert c22.evidence["quiet_count"] == 2
    r2 = await _run(_target(hosts, _saved({"data_view_pattern": "h-*", "host_field": "nothere"})), "data",
                    check="C22")
    assert _c(r2, "C22").summary == "No host field is mapped, so reporting hosts cannot be counted."


async def test_c23_no_breakdown() -> None:
    bare = InMemoryESClient()
    bare.log_date_fields = {"@timestamp"}
    bare.add_log("x-1", {"@timestamp": _iso(1), "message": "m"})
    r = await _run(_target(bare, _saved({"data_view_pattern": "x-*"})), "data", check="C23")
    assert _c(r, "C23").status == "info" and "cannot be broken down" in _c(r, "C23").summary


def test_stored_skipped_c22_keeps_its_reason() -> None:
    """SRC-X17: a stored skipped C22 keeps its not-run sentence; a pass drops host names."""
    from app.models_sources import SourceTestCheck

    skipped = SourceTestCheck(id="C22", group="data", title="Reporting hosts", status="skipped",
                              summary="Not run: '@timestamp' is not a date in every index.")
    assert st.stored_check(skipped).summary == "Not run: '@timestamp' is not a date in every index."
    passed = SourceTestCheck(id="C22", group="data", title="Reporting hosts", status="pass",
                             summary="4 hosts reported in the last 24 hours; new: 'web01'.")
    assert "web01" not in st.stored_check(passed).summary


async def test_c23_names_the_field_it_counted() -> None:
    """SRC-X10: a pattern with modules but no datasets says modules, with the field."""
    mods = InMemoryESClient()
    mods.log_date_fields = {"@timestamp"}
    for i, module in enumerate(["dns", "dns", "vpn", "nginx"]):
        mods.add_log("m-1", {"@timestamp": _iso(1), "event": {"module": module}, "message": "m"}, doc_id=f"m{i}")
    r = await _run(_target(mods, _saved({"data_view_pattern": "m-*"})), "data", check="C23")
    c23 = _c(r, "C23")
    assert c23.summary == "'m-*' holds 3 modules (event.module) in the last 24 hours; the largest is 'dns' (50%)."
    assert c23.evidence["feeds"][0]["dataset"] == [] and len(c23.evidence["feeds"][0]["module"]) == 3


# --------------------------------------------------------------------------- #
# preview: C16, C17, C21
# --------------------------------------------------------------------------- #
class _Cursors:
    def __init__(self, cursors: dict[str, Cursor]) -> None:
        self.cursors = cursors
        self.read: list[str] = []

    async def load(self) -> Cursor:
        self.read.append("primary")
        return self.cursors.get("primary", Cursor())

    async def load_keyed(self, key: str) -> Cursor:
        self.read.append(key)
        return self.cursors.get(key, Cursor())


async def test_c16_not_polled_and_polled(es) -> None:
    r = await _run(_target(es, _saved()), "preview")
    c16 = _c(r, "C16")
    assert c16.summary.startswith("The first poll starts 60 minutes back") or "has not been polled" in c16.summary
    cursors = _Cursors({"s1:primary": Cursor(timestamp_millis=to_millis(_now() - timedelta(minutes=10)))})
    r2 = await _run(_target(es, _saved(), cursor_store=cursors), "preview")
    assert _c(r2, "C16").status == "pass" and "reads 4 events newer than" in _c(r2, "C16").summary
    assert cursors.read == ["s1:primary"]
    body = _c(r2, "C16").evidence["feeds"][0]["body"]
    assert body["sort"] and body["query"]["bool"]["filter"]


async def test_c16_cursor_keys_of_unfed_sources(es) -> None:
    primary = _Cursors({})
    await _run(_target(es, _saved(primary=True), cursor_store=primary), "preview", check="C16")
    assert primary.read and primary.read[0] == "primary"
    other = _Cursors({})
    await _run(_target(es, _saved(primary=False), cursor_store=other), "preview", check="C16")
    assert other.read and other.read[0] == "s1:primary"


async def test_c16_disabled_source(es) -> None:
    r = await _run(_target(es, _saved(enabled=False)), "preview", check="C16")
    assert _c(r, "C16").status == "info" and _c(r, "C16").summary.startswith("This source is turned off")


async def test_c17_pit_refused(es) -> None:
    ok = await _run(_target(es, _saved()), "preview")
    assert _c(ok, "C17").summary == "Point in time works, so busy feeds drain consistently."
    es.log_errors = {"pit": FakeHTTPError(400, "no pit")}
    r = await _run(_target(es, _saved()), "preview")
    assert _c(r, "C17").status == "warn" and "at most 10,000 events a poll" in _c(r, "C17").summary
    assert _c(ok, "C21").status == "pass"


@pytest.mark.real_source_test_deadlines  # the bands at their real 2 s and 4 s
def test_c21_bands() -> None:
    assert st.c21_latency([{"label": "identity", "ms": 10, "timed_out": False}], partial_run=False).status == "pass"
    slow = st.c21_latency([{"label": "search on 'x'", "ms": 2500, "timed_out": False}], partial_run=False)
    assert slow.status == "warn" and slow.summary == "Search on 'x' took 2.5 s."
    timed = st.c21_latency([{"label": "privileges", "ms": 4000, "timed_out": True}], partial_run=True)
    assert timed.status == "fail" and timed.evidence["partial_run"] is True


# --------------------------------------------------------------------------- #
# Feeds, deadlines
# --------------------------------------------------------------------------- #
async def test_ten_feeds_test_five(es) -> None:
    feeds = [{"pattern": f"logs-{i}-*", "role": "events"} for i in range(10)]
    target = _target(es, _saved({"index_patterns": feeds}))
    tested, more = st.feeds_under_test(target, SourceTestOptions())
    assert len(tested) == 5 and more == 5
    one, _ = st.feeds_under_test(target, SourceTestOptions(feed_id=tested[2].feed_id))
    assert [f.feed_id for f in one] == [tested[2].feed_id]


async def test_stalled_cluster_hits_the_deadline(earlier_heap_frozen, es, monkeypatch) -> None:
    monkeypatch.setitem(st.GROUP_DEADLINE_S, "indices", 0.2)
    monkeypatch.setattr(st, "CALL_TIMEOUT_S", 0.1)
    original = es.search_logs

    async def stall(index: str, body: dict[str, Any]) -> dict[str, Any]:
        await asyncio.sleep(5)
        return await original(index, body)

    monkeypatch.setattr(es, "search_logs", stall)
    r = await _run(_target(es, _saved()), "indices")
    statuses = {c.status for c in r["by"].values()}
    assert "skipped" in statuses or "fail" in statuses
    latency = r["outcome"].latency
    assert any(c["timed_out"] for c in latency)
    c21 = st.c21_latency(latency, partial_run=False)
    assert c21.status == "fail"


async def test_five_feed_run_is_fast(earlier_heap_frozen, es) -> None:
    """Every group of a five feed run on the fake within 3 s (sources SPEC, acceptance 6); the
    collector's time over the earlier tests' heap is not the run's (``earlier_heap_frozen``)."""
    import time

    feeds = [{"pattern": "logs-app-*", "role": "events", "id": f"f{i}"} for i in range(5)]
    target = _target(es, _saved({"index_patterns": feeds}))
    started = time.perf_counter()
    for group in st.GROUP_ORDER:
        await st.run_group(target, group, SourceTestOptions())
    assert time.perf_counter() - started < 3.0


# --------------------------------------------------------------------------- #
# Round 21 (FIX-D8): C24 future-dated events, C8 freshness at or before now, C16's bound
# --------------------------------------------------------------------------- #
def _client(*docs: dict[str, Any], index: str = "f-1") -> InMemoryESClient:
    c = InMemoryESClient()
    c.log_date_fields = {"@timestamp"}
    for i, doc in enumerate(docs):
        c.add_log(index, doc, doc_id=f"d{i}")
    return c


def test_the_data_group_lists_c24_right_after_c8() -> None:
    assert st.GROUP_CHECKS["data"][:2] == ("C8", "C24")
    assert st.TITLES["C24"] == "Future-dated events"


async def test_c24_passes_with_nothing_in_the_future(es) -> None:
    r = await _run(_target(es, _saved()), "data")
    c24 = _c(r, "C24")
    assert c24.status == "pass"
    assert c24.summary == "No event polling reads from 'logs-app-*' is dated more than a minute in the future."
    assert c24.evidence["future_total"] == 0 and c24.evidence["slack_seconds"] == 60
    # Less than a minute ahead is ordinary clock drift: not counted.
    drift = _client(_doc(-0.5), _doc(1))
    r2 = await _run(_target(drift, _saved({"data_view_pattern": "f-*"})), "data", check="C24")
    assert _c(r2, "C24").status == "pass"


async def test_c24_warns_with_the_count_and_how_far_ahead(es) -> None:
    one = _client(_doc(-90), _doc(1))
    r = await _run(_target(one, _saved({"data_view_pattern": "f-*"})), "data", check="C24")
    c24 = _c(r, "C24")
    assert c24.status == "warn"
    assert c24.summary == ("1 event polling reads from 'f-*' is dated 1 hour in the future. "
                           "It is held until that time and read then.")
    assert c24.remediation == st.FUTURE_REMEDIATION
    assert c24.evidence["future_total"] == 1
    assert c24.evidence["feeds"][0]["future"] == 1 and c24.evidence["feeds"][0]["latest"]
    many = _client(_doc(-30), _doc(-3 * 60), _doc(-10), _doc(2))
    r2 = await _run(_target(many, _saved({"data_view_pattern": "f-*"})), "data", check="C24")
    assert _c(r2, "C24").summary == ("3 events polling reads from 'f-*' are dated in the future; the latest "
                                     "is 2 hours ahead. Each is held until its time and read then.")
    assert "at least" not in _c(r2, "C24").summary


_THREE_FEEDS = [
    {"pattern": "logs-*", "role": "events"},
    {"pattern": "logs-alerts*", "role": "alerts"},
    {"pattern": "logs-noisy*", "role": "ignore"},
]


def _three_feed_client() -> InMemoryESClient:
    """Future-dated events: 2 in the broad feed's own index, 3 in the alerts feed's and 4 in
    the IGNORE carve-out's, beside a present event in each."""
    c = InMemoryESClient()
    c.log_date_fields = {"@timestamp"}
    for index, ahead in (("logs-events-1", 2), ("logs-alerts-1", 3), ("logs-noisy-1", 4)):
        c.add_log(index, _doc(5), doc_id=f"{index}-now")
        for i in range(ahead):
            c.add_log(index, _doc(-60 - i), doc_id=f"{index}-ahead-{i}")
    return c


async def _poll_held_back(client: InMemoryESClient, prefs: Preferences) -> dict[str, int]:
    """What the poll's own background count records for each feed (FIX-D6), read through
    the connector's count on the same client."""
    from app.connectors import future_dated
    from app.connectors.elastic import ElasticConnector
    from app.es.querybuilder import future_dated_query

    conn = ElasticConnector(client, config={"index_patterns": _THREE_FEEDS}, connector_id="held")
    until = to_millis(now_utc())
    out: dict[str, int] = {}
    for feed in conn.feeds():
        fp = conn._feed_prefs(prefs, feed)
        body = future_dated_query(fp, until + future_dated.FUTURE_SLACK_MS)
        conn._apply_feed_query(body, feed)
        await conn._count_future(fp, body, feed, until)
        out[feed.id] = future_dated.reading("held", feed.id).count
    return out


async def test_c24_counts_what_polling_holds_back_on_overlapping_feeds() -> None:
    """Integration finding SEAM-2 (ruling I3): C24 counts the in-scope events of the indices
    each feed owns under the poll's rule, leaves the IGNORE carve-out out, counts each index
    once, and so reads the same numbers as the poll's held-back count."""
    client = _three_feed_client()
    r = await _run(_target(client, _saved({"index_patterns": _THREE_FEEDS})), "data", check="C24")
    c24 = _c(r, "C24")
    per_feed = {row["feed_id"]: row["future"] for row in c24.evidence["feeds"]}
    assert per_feed == {"logs": 2, "logs-alerts": 3}
    assert c24.evidence["future_total"] == 5 and c24.evidence["at_least"] is False
    assert per_feed == await _poll_held_back(client, Preferences())
    assert c24.status == "warn"
    assert c24.summary == ("2 events polling reads from 'logs-*' are dated in the future; the latest "
                           "is 1 hour ahead. Each is held until its time and read then.")


async def test_c24_leaves_out_events_the_scope_filters_exclude() -> None:
    """A future-dated event below the severity threshold is never read, so C24 does not count
    it, as the poll's count does not."""
    client = _client(_doc(-90, severity=80), _doc(-90, severity=10), _doc(-120, severity=10))
    prefs = Preferences().model_copy(update={"severity_threshold": 50.0})
    r = await _run(_target(client, _saved({"data_view_pattern": "f-*"}), prefs=prefs), "data", check="C24")
    c24 = _c(r, "C24")
    assert c24.evidence["future_total"] == 1 and c24.evidence["feeds"][0]["future"] == 1
    assert c24.summary == ("1 event polling reads from 'f-*' is dated 1 hour in the future. "
                           "It is held until that time and read then.")
    # Nothing in scope ahead: the pass sentence claims only what polling reads.
    quiet = _client(_doc(-60, severity=10))
    r2 = await _run(_target(quiet, _saved({"data_view_pattern": "f-*"}), prefs=prefs), "data", check="C24")
    assert _c(r2, "C24").status == "pass"
    assert _c(r2, "C24").summary == "No event polling reads from 'f-*' is dated more than a minute in the future."


async def test_c24_counts_an_index_once_and_says_at_least_when_buckets_overflow(es) -> None:
    """Two patterns of one feed (a draft's pattern list) that both match an index count it once
    in the total; more than 100 indices leave a remainder, so the count reads "at least"."""
    client = _client(_doc(-60), _doc(-61), index="f-1")
    r = await _run(_target(client, _saved({"data_view_pattern": "f-*"})), "data",
                   SourceTestOptions(patterns=["f-*", "f-1"]), check="C24")
    c24 = _c(r, "C24")
    assert [row["future"] for row in c24.evidence["feeds"]] == [2, 2]
    assert c24.evidence["future_total"] == 2
    wide = InMemoryESClient()
    wide.log_date_fields = {"@timestamp"}
    for i in range(101):
        wide.add_log(f"f-{i:03d}", _doc(-90), doc_id=f"w{i}")
    original = wide.search_logs

    async def strict(pattern: str, body: dict[str, Any]) -> dict[str, Any]:
        resp = await original(pattern, body)
        node = ((resp or {}).get("aggregations") or {}).get("future", {}).get("by_index")
        if isinstance(node, dict):
            node["sum_other_doc_count"] = max(0, 101 - len(node.get("buckets") or []))
        return resp

    wide.search_logs = strict  # type: ignore[method-assign]
    r2 = await _run(_target(wide, _saved({"data_view_pattern": "f-*"})), "data", check="C24")
    c = _c(r2, "C24")
    assert c.evidence["at_least"] is True and c.evidence["feeds"][0]["at_least"] is True
    assert c.evidence["future_total"] == 100
    assert c.summary.startswith("At least 100 events polling reads from 'f-*' are dated in the future; "
                                "the latest counted is 1 hour ahead.")


async def test_c24_says_what_it_could_not_count_when_every_counted_index_belongs_elsewhere() -> None:
    """Integration verifier V-INGEST-1: the 100 index buckets C24 reads all belong to the
    IGNORE carve-out, and one more index, which the broad feed owns, holds a future-dated
    event the buckets leave out. C24 counts none and says polling may hold back events it
    could not count; its evidence is a lower bound ("at least"), never a flat 0."""
    client = InMemoryESClient()
    client.log_date_fields = {"@timestamp"}
    for i in range(100):
        for j in range(2):
            client.add_log(f"logs-noisy-{i:03d}", _doc(-60 - j), doc_id=f"n{i}-{j}")
    client.add_log("logs-events-1", _doc(-90), doc_id="e1")
    original = client.search_logs

    async def overflowing(pattern: str, body: dict[str, Any]) -> dict[str, Any]:
        resp = await original(pattern, body)
        node = ((resp or {}).get("aggregations") or {}).get("future", {}).get("by_index")
        if isinstance(node, dict):
            node["sum_other_doc_count"] = 201 - sum(int(b["doc_count"]) for b in node.get("buckets") or [])
        return resp

    client.search_logs = overflowing  # type: ignore[method-assign]
    feeds = [{"pattern": "logs-*", "role": "events"}, {"pattern": "logs-noisy*", "role": "ignore"}]
    r = await _run(_target(client, _saved({"index_patterns": feeds})), "data", check="C24")
    c24 = _c(r, "C24")
    assert c24.status == "info"
    assert c24.summary == ("More than 100 indices of 'logs-*' hold events dated in the future. The 100 "
                           "counted all belong to another feed or to an ignored one, so polling may hold "
                           "back events from 'logs-*' that are not counted here.")
    assert c24.remediation == st.FUTURE_REMEDIATION
    assert c24.evidence["future_total"] == 0 and c24.evidence["at_least"] is True
    assert c24.evidence["feeds"] == [{"feed_id": "logs", "future": 0, "latest": None, "at_least": True}]


async def test_c8_points_to_c24_for_the_events_polling_holds_back() -> None:
    """Integration verifier V-INGEST-2: C8 reads the whole pattern, C24 only what polling
    reads. Every event here is dated in the future and below the severity threshold, so C24
    passes; C8's pointer says C24 counts the ones polling holds back, which stays true."""
    client = _client(_doc(-90, severity=10), _doc(-120, severity=10))
    prefs = Preferences().model_copy(update={"severity_threshold": 50.0})
    r = await _run(_target(client, _saved({"data_view_pattern": "f-*"}), prefs=prefs), "data")
    c8, c24 = _c(r, "C8"), _c(r, "C24")
    assert c8.status == "info"
    assert c8.summary == ("Every event in 'f-*' is dated in the future. The Future-dated events check "
                          "counts the ones polling holds back.")
    assert c24.status == "pass" and c24.evidence["future_total"] == 0
    assert c24.summary == "No event polling reads from 'f-*' is dated more than a minute in the future."
    # The same pair on an IGNORE carve-out: every event the pattern holds sits in the
    # carve-out and is dated ahead, and polling holds back none of them.
    carve = InMemoryESClient()
    carve.log_date_fields = {"@timestamp"}
    carve.add_log("logs-noisy-1", _doc(-60), doc_id="n1")
    carve.add_log("logs-noisy-1", _doc(-61), doc_id="n2")
    feeds = [{"pattern": "logs-noisy*", "role": "events"}, {"pattern": "logs-noisy-1", "role": "ignore"}]
    r2 = await _run(_target(carve, _saved({"index_patterns": feeds})), "data")
    assert _c(r2, "C8").summary == ("Every event in 'logs-noisy*' is dated in the future. The "
                                     "Future-dated events check counts the ones polling holds back.")
    assert _c(r2, "C24").status == "pass" and _c(r2, "C24").evidence["future_total"] == 0


def test_the_help_center_qualifies_the_carve_out_on_data_streams() -> None:
    """Integration verifier V-INGEST-3: where a Help Center page says an event in an ignored
    feed's carve-out is not counted, the same paragraph says that on a data stream polling
    reads such a carve-out too, so the check counts it (the ``_count_future`` docstring and
    the poll's concrete-name rule, Round 20 LOGS-D26)."""
    from pathlib import Path

    root = Path(st.__file__).resolve().parents[3]
    for rel in ("docs/sources/pull.md", "docs/operations/troubleshooting.md"):
        paragraphs = [" ".join(block.split()) for block in (root / rel).read_text(encoding="utf-8").split("\n\n")]
        held = [para for para in paragraphs if "an ignored feed carves out" in para]
        assert held, rel
        for para in held:
            assert "On a data stream" in para and "carve-out" in para, (rel, para)


class _StreamClient(InMemoryESClient):
    """The fake with Elasticsearch's data stream resolution (a pattern such as ``logs-*``
    matches the stream ``logs-alerts-default`` and so its backing indices), as in
    ``test_record_kind.py``; the shared fake resolves only concrete index names."""

    def _matching_indices(self, pattern: str) -> list[str]:
        import fnmatch
        import re

        names = super()._matching_indices(pattern)
        for name in self.docs:
            m = re.match(r"^\.ds-(?P<stream>.+)-\d{4}\.\d{2}\.\d{2}-\d{6}$", name)
            if m and name not in names and any(fnmatch.fnmatch(m.group("stream"), part.strip())
                                               for part in pattern.split(",")):
                names.append(name)
        return names


def _three_stream_client() -> InMemoryESClient:
    """The three-feed fixture on data streams: 2, 3 and 4 events dated in the future in the
    backing indices of ``logs-events-default``, ``logs-alerts-default`` and ``logs-noisy-default``."""
    c = _StreamClient()
    c.log_date_fields = {"@timestamp"}
    for stream, ahead in (("logs-events-default", 2), ("logs-alerts-default", 3), ("logs-noisy-default", 4)):
        index = f".ds-{stream}-2026.12.16-000001"
        c.add_log(index, _doc(5), doc_id=f"{stream}-now")
        for i in range(ahead):
            c.add_log(index, _doc(-60 - i), doc_id=f"{stream}-ahead-{i}")
    return c


async def test_c24_on_a_data_stream_two_feeds_read_matches_each_feed_and_counts_an_index_once() -> None:
    """Integration verifier V-INGEST-4 (ruling I54): on a data stream two feeds read, each
    backing index is counted under both feeds, as the poll's own held-back count does, so per
    feed C24 and the poll agree while C24's total counts each index once. The source page's
    **Held until their time** adds the feeds' counts (``heldBackTotal`` in
    ``webui/src/soc/sources/status.ts``), so there it reads more than C24's total."""
    client = _three_stream_client()
    r = await _run(_target(client, _saved({"index_patterns": _THREE_FEEDS})), "data", check="C24")
    c24 = _c(r, "C24")
    per_feed = {row["feed_id"]: row["future"] for row in c24.evidence["feeds"]}
    assert per_feed == await _poll_held_back(client, Preferences())
    assert per_feed == {"logs": 9, "logs-alerts": 3}
    assert c24.evidence["future_total"] == 9
    assert sum(per_feed.values()) == 12 > c24.evidence["future_total"]


def test_the_help_center_says_the_check_total_counts_each_index_once() -> None:
    """Integration verifier V-INGEST-4 (ruling I54): ``docs/sources/pull.md`` says the check
    counts the same events as the held-back count for each feed, that its total counts each
    index once, and that on a data stream two feeds read the feeds' counts and the source
    page's total can be higher; it never says the check's total equals the page's count. The
    page's total is the sum ``heldBackTotal`` makes of the feeds' counts."""
    import re
    from pathlib import Path

    root = Path(st.__file__).resolve().parents[3]
    text = " ".join((root / "docs/sources/pull.md").read_text(encoding="utf-8").split())
    assert "the same events as the source page's held-back count" not in text
    assert "For each feed it counts the same events as that feed's held-back count" in text
    assert "its total counts each index once" in text
    assert ("a backing index two feeds read is counted under both of them, so there the feeds' counts, "
            "and the source page's **Held until their time**, which adds them up, can be higher than the "
            "check's total") in text
    status = (root / "webui/src/soc/sources/status.ts").read_text(encoding="utf-8")
    body = status[status.index("export function heldBackTotal"):]
    body = body[:body.index("\n}\n")]
    assert re.search(r"for \(const f of feeds \?\? \[\]\)", body) and "count += held.count" in body


async def test_c24_reruns_alone(es) -> None:
    r = await _run(_target(es, _saved()), "data", check="C24")
    assert list(r["by"]) == ["C24"]


async def test_c24_follows_a_failed_profile(es) -> None:
    es.log_errors = {"search": FakeHTTPError(403, "security_exception: action [indices:data/read/search] "
                                                  "is unauthorized")}
    r = await _run(_target(es, _saved()), "data", check="C24")
    c24 = _c(r, "C24")
    c8 = _c(await _run(_target(es, _saved()), "data", check="C8"), "C8")
    assert c24.status == c8.status and c24.status in ("not_permitted", "fail")


def test_ahead_text_rounds_down_and_never_below_a_minute() -> None:
    assert st.ahead_text(59 * 60 + 59) == "59 minutes"
    assert st.ahead_text(3600) == "1 hour"
    assert st.ahead_text(47 * 3600 + 59 * 60) == "47 hours"
    assert st.ahead_text(48 * 3600) == "2 days"
    assert st.ahead_text(10) == "1 minute"
    assert st.ahead_text(0) == "1 minute"
    assert st.ahead_text(90) == "1 minute"


def test_c24_and_c16_name_both_clocks_in_their_advice() -> None:
    for advice in (st.FUTURE_REMEDIATION, st.CURSOR_AHEAD_REMEDIATION):
        assert "the sender's clock" in advice and "this server's clock" in advice
        assert "\u2014" not in advice and "\u2013" not in advice


async def test_c8_reads_freshness_from_events_at_or_before_now() -> None:
    mixed = _client(_doc(2), _doc(-120))
    r = await _run(_target(mixed, _saved({"data_view_pattern": "f-*"})), "data", check="C8")
    c8 = _c(r, "C8")
    assert c8.status == "pass" and c8.summary.startswith("Newest event")
    newest = datetime.fromisoformat(c8.evidence["feeds"][0]["newest"])
    assert newest <= now_utc()
    assert 0 <= c8.evidence["feeds"][0]["age_seconds"] <= 300


async def test_a_future_event_does_not_hide_stale_data() -> None:
    stale = _client(_doc(-3 * 60), _doc(8 * 60))
    r = await _run(_target(stale, _saved({"data_view_pattern": "f-*"})), "data")
    assert _c(r, "C8").status == "warn" and "hours old" in _c(r, "C8").summary
    assert _c(r, "C24").status == "warn"


async def test_c8_every_event_in_the_future_is_info() -> None:
    ahead = _client(_doc(-60), _doc(-90))
    r = await _run(_target(ahead, _saved({"data_view_pattern": "f-*"})), "data")
    c8 = _c(r, "C8")
    assert c8.status == "info" and c8.remediation is None
    assert c8.summary == ("Every event in 'f-*' is dated in the future. The Future-dated events check "
                          "counts the ones polling holds back.")
    assert _c(r, "C24").status == "warn"


async def test_c16_counts_with_the_poll_bound(es) -> None:
    es.add_log("logs-app-2026.12.13", _doc(-30), doc_id="ahead")
    cursors = _Cursors({"s1:primary": Cursor(timestamp_millis=to_millis(_now() - timedelta(minutes=10)))})
    r = await _run(_target(es, _saved(), cursor_store=cursors), "preview", check="C16")
    c16 = _c(r, "C16")
    # The event 30 minutes ahead is not counted: the poll would not read it yet.
    assert c16.status == "pass" and "reads 4 events newer than" in c16.summary
    row = c16.evidence["feeds"][0]
    assert isinstance(row["until_millis"], int) and "cursor_ahead_seconds" not in row
    bounds = [f for f in row["body"]["query"]["bool"]["filter"]
              if "range" in f and "lte" in f["range"].get("@timestamp", {})]
    assert bounds and bounds[0]["range"]["@timestamp"]["lte"] == row["until_millis"]


async def test_c16_warns_when_the_read_position_is_ahead(es) -> None:
    ahead = Cursor(timestamp_millis=to_millis(_now() + timedelta(minutes=95)))
    r = await _run(_target(es, _saved(), cursor_store=_Cursors({"s1:primary": ahead})), "preview", check="C16")
    c16 = _c(r, "C16")
    assert c16.status == "warn"
    assert c16.summary == ("The read position of 'logs-app-*' is 1 hour in the future, so polling waits "
                           "until then. A sender whose clock ran ahead, or this server's clock moving back, "
                           "put it there.")
    assert c16.remediation == st.CURSOR_AHEAD_REMEDIATION
    assert 94 * 60 <= c16.evidence["feeds"][0]["cursor_ahead_seconds"] <= 95 * 60
