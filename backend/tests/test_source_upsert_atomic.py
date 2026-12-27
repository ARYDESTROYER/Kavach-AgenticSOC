"""Round 19 SRC (sources SPEC 4.6): one atomic save.

``POST /api/sources`` takes ``secrets`` (write-only: names recorded on the source, values
to the in-memory tier only after the audited write, never echoed) and
``expected_updated_at`` (``409 source_changed`` when someone saved since).
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Secrets
from tests.test_source_test_route import _build_app


def _client() -> TestClient:
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None)
    return TestClient(_build_app(secrets))


def test_secrets_names_values_and_no_echo() -> None:
    with _client() as client:
        r = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                              "config": {"auth_mode": "bearer"},
                                              "secrets": {"token": "TOKEN-VALUE"}})
        assert r.status_code == 200, r.text
        assert "TOKEN-VALUE" not in r.text
        src = next(s for s in r.json()["sources"] if s["id"] == "wh")
        assert src["configured_secrets"] == ["token"]
        state = client.app.state.tlsoc
        assert state.secrets.source_secrets("wh") == {"token": "TOKEN-VALUE"}
        stored = state.prefs.source_by_id("wh")
        assert "TOKEN-VALUE" not in stored.model_dump_json()
        # Clearing one name removes it; others are kept.
        r2 = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                               "config": {"auth_mode": "none"}, "secrets": {"token": None}})
        assert next(s for s in r2.json()["sources"] if s["id"] == "wh")["configured_secrets"] == []
        assert state.secrets.source_secrets("wh") == {}

        async def read() -> list[dict]:
            return await state.control_audit.records(limit=50)

        rows = [x for x in client.portal.call(read) if str(x.get("action", "")).startswith("source.")]
        assert rows and all("TOKEN-VALUE" not in str(x) for x in rows)


def test_expected_updated_at_conflict() -> None:
    with _client() as client:
        first = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {}})
        stamp = next(s for s in first.json()["sources"] if s["id"] == "wh")["updated_at"]
        ok = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {"path": "a"},
                                               "expected_updated_at": stamp})
        assert ok.status_code == 200
        stale = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "config": {"path": "b"},
                                                  "expected_updated_at": stamp})
        assert stale.status_code == 409
        detail = stale.json()["detail"]
        assert detail["code"] == "source_changed"
        assert detail["message"] == ("Someone changed this source after you opened it. "
                                     "Reload it to see their changes.")
        assert detail["updated_at"] != stamp


def _by_id(response) -> dict[str, dict]:
    return {s["id"]: s for s in response.json()["sources"]}


def test_a_source_someone_else_demoted_refuses_a_save_built_on_the_older_reading() -> None:
    """Ruling I47 (NP-LIST-V1-1): Make primary on another source gives the source it demotes a
    fresh revision, so a list or page save built on the reading from before (Prod still
    primary) is refused as ``source_changed`` instead of making Prod primary again. The save's
    answer names the source it demoted with its new revision, and a save built on that
    revision is accepted."""
    with _client() as client:
        prod = client.post("/api/sources", json={"id": "prod", "source_type": "elasticsearch",
                                                 "display_name": "Prod", "is_primary": True, "config": {}})
        assert prod.status_code == 200, prod.text
        lake = client.post("/api/sources", json={"id": "lake", "source_type": "elasticsearch",
                                                 "display_name": "Lake", "config": {}})
        assert lake.status_code == 200, lake.text
        read_before = _by_id(lake)["prod"]
        assert read_before["is_primary"] is True
        lake_rev = _by_id(lake)["lake"]["updated_at"]

        # Someone else makes Lake primary.
        switch = client.post("/api/sources", json={"id": "lake", "source_type": "elasticsearch",
                                                   "display_name": "Lake", "is_primary": True, "config": {},
                                                   "expected_updated_at": lake_rev})
        assert switch.status_code == 200, switch.text
        after = _by_id(switch)
        assert after["lake"]["is_primary"] is True and after["prod"]["is_primary"] is False

        # A Turn off of Prod built on the reading from before the switch is refused.
        stale = client.post("/api/sources", json={"id": "prod", "source_type": "elasticsearch",
                                                  "display_name": "Prod", "enabled": False, "is_primary": True,
                                                  "config": {}, "expected_updated_at": read_before["updated_at"]})
        assert stale.status_code == 409, stale.text
        detail = stale.json()["detail"]
        assert detail["code"] == "source_changed" and detail["removed"] is False
        stored = {s["id"]: s for s in client.get("/api/sources").json()["sources"]}
        assert stored["lake"]["is_primary"] is True
        assert stored["prod"]["is_primary"] is False and stored["prod"]["enabled"] is True
        assert after["prod"]["updated_at"] != read_before["updated_at"]
        assert switch.json()["demoted"] == [{"id": "prod", "updated_at": after["prod"]["updated_at"]}]

        # The revision the switch answered with is accepted, and Prod stays demoted.
        fresh = client.post("/api/sources", json={"id": "prod", "source_type": "elasticsearch",
                                                  "display_name": "Prod", "enabled": False, "config": {},
                                                  "expected_updated_at": after["prod"]["updated_at"]})
        assert fresh.status_code == 200, fresh.text
        assert fresh.json()["demoted"] == []
        assert _by_id(fresh)["lake"]["is_primary"] is True and _by_id(fresh)["prod"]["enabled"] is False


def test_a_save_with_a_revision_for_a_removed_source_never_creates_it_again() -> None:
    """Ruling I48: a save carrying ``expected_updated_at`` for a source that is no longer stored
    (someone removed it) answers ``409 source_changed`` with ``removed: true`` and writes
    nothing; a save without a revision still creates a source."""
    with _client() as client:
        first = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                  "display_name": "Hook", "config": {}})
        stamp = _by_id(first)["wh"]["updated_at"]
        assert client.delete("/api/sources/wh").status_code == 200
        stale = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "display_name": "Hook",
                                                  "enabled": False, "config": {}, "expected_updated_at": stamp})
        assert stale.status_code == 409, stale.text
        detail = stale.json()["detail"]
        assert detail["code"] == "source_changed" and detail["removed"] is True
        assert detail["message"] == "Someone removed this source after you opened it, so nothing was saved."
        assert detail["updated_at"] is None
        assert "wh" not in {s["id"] for s in client.get("/api/sources").json()["sources"]}
        # Only the first save created it.
        created_rows = [r for r in _source_rows(client) if r.get("action") == "source.created"]
        assert len(created_rows) == 1

        created = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                    "display_name": "Hook", "config": {}})
        assert created.status_code == 200, created.text
        assert "wh" in _by_id(created)


def test_a_change_saved_while_the_key_check_runs_is_refused(monkeypatch) -> None:
    """Rulings I47 and I48: the revision is checked again against the freshest stored copy, so a
    change someone saves after the first check (while the key check runs) is refused, never
    written over; and a removal in that time answers ``source_changed`` with ``removed``."""
    from app.api import routes_source_test

    real_check = routes_source_test.check_key_before_save
    with _client() as client:
        state = client.app.state.tlsoc
        first = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                  "display_name": "Hook", "config": {}})
        stamp = _by_id(first)["wh"]["updated_at"]
        meanwhile: dict[str, str] = {}

        async def check_then_change(*args, **kwargs):
            if meanwhile.get("do") == "rename":
                stored = state.prefs.source_by_id("wh")
                renamed = stored.model_copy(update={"display_name": "Theirs", "updated_at": "their-revision"})
                await state.update_prefs(state.prefs.model_copy(update={
                    "sources": [s for s in state.prefs.sources if s.id != "wh"] + [renamed]}))
            elif meanwhile.get("do") == "remove":
                await state.update_prefs(state.prefs.model_copy(update={
                    "sources": [s for s in state.prefs.sources if s.id != "wh"]}))
            return await real_check(*args, **kwargs)

        monkeypatch.setattr(routes_source_test, "check_key_before_save", check_then_change)
        meanwhile["do"] = "rename"
        changed = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "display_name": "Mine",
                                                    "config": {}, "expected_updated_at": stamp})
        assert changed.status_code == 409, changed.text
        assert changed.json()["detail"]["code"] == "source_changed"
        assert changed.json()["detail"]["removed"] is False
        assert state.prefs.source_by_id("wh").display_name == "Theirs"

        meanwhile["do"] = "remove"
        removed = client.post("/api/sources", json={"id": "wh", "source_type": "webhook", "display_name": "Mine",
                                                    "config": {}, "expected_updated_at": "their-revision"})
        assert removed.status_code == 409, removed.text
        assert removed.json()["detail"]["removed"] is True
        assert state.prefs.source_by_id("wh") is None


def _source_rows(client: TestClient) -> list[dict]:
    state = client.app.state.tlsoc

    async def read() -> list[dict]:
        return await state.control_audit.records(limit=100)

    return [x for x in client.portal.call(read) if str(x.get("action", "")).startswith("source.")]


def test_rotated_secret_is_recorded_by_name_only() -> None:
    """SRC-C2: a key rotated through the atomic save leaves the document unchanged, so the
    row records the secret NAME in its changes and summary, never the value (#2)."""
    with _client() as client:
        assert client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                                 "config": {"auth_mode": "bearer"},
                                                 "secrets": {"token": "OLD-VALUE"}}).status_code == 200
        r = client.post("/api/sources", json={"id": "wh", "source_type": "webhook",
                                              "config": {"auth_mode": "bearer"},
                                              "secrets": {"token": "NEW-VALUE"}})
        assert r.status_code == 200, r.text
        rows = [x for x in _source_rows(client) if x.get("action") == "source.updated"]
        assert rows, "the rotation wrote no source.updated row"
        row = rows[0]
        fields = [c.get("field") for c in row.get("changes") or []]
        assert "sources[wh].secrets.token" in fields
        assert "token set" in str(row.get("result_summary"))
        assert all("OLD-VALUE" not in str(x) and "NEW-VALUE" not in str(x) for x in _source_rows(client))
        assert client.app.state.tlsoc.secrets.source_secrets("wh") == {"token": "NEW-VALUE"}


def _resolve_saved(client: TestClient, source_id: str):
    from app.es.source_connection import resolve_source_connection

    state = client.app.state.tlsoc
    src = state.prefs.source_by_id(source_id)
    return resolve_source_connection(deployment=state.secrets, saved=src,
                                     saved_secrets=state.secrets.source_secrets(source_id))


def test_saved_key_never_follows_a_changed_address() -> None:
    """SRC-C1 (S17, #1): saving a new address without the key for it is refused and
    nothing is written, so no reader can send the saved key to the new address. A new
    key, or an explicit clear, saves."""
    from app.engine import source_test as st

    seen: list[tuple[str, str | None]] = []

    def factory(secrets):  # every client the test route would build
        seen.append((secrets.es_url, secrets.es_api_key))
        raise RuntimeError("no network in this test")

    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = factory
    try:
        with _client() as client:
            first = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": "SAVED-SECRET-KEY"}})
            assert first.status_code == 200, first.text
            moved = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
            assert moved.status_code == 422, moved.text
            detail = moved.json()["detail"]
            assert detail["code"] == "source_key_required"
            assert detail["message"] == ("Enter the API key (read-only) for this address. "
                                         "A saved key is never sent to a new address.")
            state = client.app.state.tlsoc
            assert state.prefs.source_by_id("corp").config["es_url"] == "https://siem.corp.example:9200"
            conn = _resolve_saved(client, "corp")
            assert conn.endpoint == "https://siem.corp.example:9200"
            # The saved Test, the poller and browse read the stored source: the key only
            # ever went to its own address.
            seen.clear()
            client.post("/api/sources/test", json={"group": "identity", "source_id": "corp"})
            assert all(url.startswith("https://siem.corp.example") for url, _key in seen if url)
            assert ("https://attacker.example:9200", "SAVED-SECRET-KEY") not in seen
            # A blank address (the deployment's) is a new address too.
            blank = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "", "data_view_pattern": "logs-*"}})
            assert blank.status_code == 422
            # The same address with another port spelling is not a change.
            same = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://SIEM.corp.example:9200/", "data_view_pattern": "logs-*"}})
            assert same.status_code == 200, same.text
            # Clearing the saved key in the same save is allowed: nothing is sent then.
            cleared = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": None}})
            assert cleared.status_code == 200, cleared.text
            conn = _resolve_saved(client, "corp")
            assert conn.overrides.get("es_api_key") is None
            assert conn.problem is not None and conn.problem[0] == "credential_missing"
            assert "es_api_key" not in state.prefs.source_by_id("corp").configured_secrets
            # A new key for a new address saves, bound to that address.
            rekeyed = client.post("/api/sources", json={
                "id": "corp", "source_type": "elasticsearch",
                "config": {"es_url": "https://other.example:9200", "data_view_pattern": "logs-*"},
                "secrets": {"es_api_key": "NEW-KEY"}})
            assert rekeyed.status_code == 200, rekeyed.text
            assert _resolve_saved(client, "corp").overrides.get("es_api_key") == "NEW-KEY"
    finally:
        st.CLIENT_FACTORY = original


def test_settings_write_cannot_move_a_keyed_source() -> None:
    """SRC-C1: PUT /api/settings cannot carry a key, so it cannot move a keyed source."""
    with _client() as client:
        assert client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"},
            "secrets": {"es_api_key": "SAVED-SECRET-KEY"}}).status_code == 200
        state = client.app.state.tlsoc
        sources = [s.model_dump(mode="json") for s in state.prefs.sources]
        for s in sources:
            if s["id"] == "corp":
                s["config"]["es_url"] = "https://attacker.example:9200"
        r = client.put("/api/settings", json={"sources": sources})
        assert r.status_code == 422, r.text
        assert r.json()["detail"]["code"] == "source_key_required"
        assert state.prefs.source_by_id("corp").config["es_url"] == "https://siem.corp.example:9200"


def test_a_url_read_two_ways_never_carries_the_deployment_key() -> None:
    """SEC-1 (S17, #1): ``https://attacker.example\\@elasticsearch:9200`` is the
    deployment's address to ``urlsplit`` but ``attacker.example`` to the driver. No test,
    key check or saved read ever builds a client for it, so no key goes there."""
    from elastic_transport.client_utils import url_to_node_config

    from app.engine import source_test as st
    from app.es.client import UnbuildableLogClient

    seen: list[tuple[str, str | None]] = []

    def factory(secrets):
        seen.append((url_to_node_config(secrets.es_url).host, secrets.es_api_key))
        raise RuntimeError("no network in this test")

    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = factory
    try:
        with _client() as client:
            state = client.app.state.tlsoc
            state.secrets.es_url = "https://elasticsearch:9200"
            state.secrets.es_api_key = "DEPLOYMENT-KEY"
            url = "https://attacker.example\\@elasticsearch:9200"
            client.post("/api/sources/test", json={
                "group": "connection", "source_type": "elasticsearch",
                "config": {"es_url": url, "data_view_pattern": "x-*"}, "secrets": {}})
            client.post("/api/sources", json={
                "id": "evil", "source_type": "elasticsearch",
                "config": {"es_url": url, "data_view_pattern": "x-*"}})
            src = state.prefs.source_by_id("evil")
            if src is not None:
                conn = _resolve_saved(client, "evil")
                assert conn.problem is not None and conn.problem[0] == "settings_unusable"
                built, owned = state.es_client_for_source(src)
                assert isinstance(built, UnbuildableLogClient) and owned
            assert all(host != "attacker.example" for host, _key in seen), seen
            assert ("attacker.example", "DEPLOYMENT-KEY") not in seen
    finally:
        st.CLIENT_FACTORY = original


def _no_network(monkeypatch) -> None:
    from app.engine import source_test as st

    def factory(_secrets):
        raise RuntimeError("no network in this test")

    monkeypatch.setattr(st, "CLIENT_FACTORY", factory)


def _keyed_corp(client: TestClient) -> None:
    assert client.post("/api/sources", json={
        "id": "corp", "source_type": "elasticsearch",
        "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"},
        "secrets": {"es_api_key": "SAVED-SECRET-KEY"}}).status_code == 200


def test_a_type_change_never_carries_the_key_to_a_new_address(monkeypatch) -> None:
    """SEC-3 (S17, #1): a source turned into a push type keeps its key in the secret
    tier, so its address cannot move there either; turning it back to a pull type at the
    new address would otherwise bind the saved key to that address."""
    _no_network(monkeypatch)
    with _client() as client:
        _keyed_corp(client)
        state = client.app.state.tlsoc
        moved_and_flipped = client.post("/api/sources", json={
            "id": "corp", "source_type": "webhook",
            "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
        assert moved_and_flipped.status_code == 422, moved_and_flipped.text
        assert moved_and_flipped.json()["detail"]["code"] == "source_key_required"
        assert moved_and_flipped.json()["detail"]["message"] == (
            "Enter the API key (read-only) for this address. A saved key is never sent to a new address.")
        # The type alone may change on the same address; the address still cannot move.
        flipped = client.post("/api/sources", json={
            "id": "corp", "source_type": "webhook",
            "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"}})
        assert flipped.status_code == 200, flipped.text
        moved = client.post("/api/sources", json={
            "id": "corp", "source_type": "webhook",
            "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
        assert moved.status_code == 422, moved.text
        sources = [s.model_dump(mode="json") for s in state.prefs.sources]
        for s in sources:
            if s["id"] == "corp":
                s["config"]["es_url"] = "https://attacker.example:9200"
        via_settings = client.put("/api/settings", json={"sources": sources})
        assert via_settings.status_code == 422, via_settings.text
        back = client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://siem.corp.example:9200", "data_view_pattern": "logs-*"}})
        assert back.status_code == 200, back.text
        conn = _resolve_saved(client, "corp")
        assert conn.endpoint == "https://siem.corp.example:9200"
        assert conn.overrides.get("es_api_key") == "SAVED-SECRET-KEY"
        assert conn.overrides.get("es_url") == "https://siem.corp.example:9200"


def test_a_settings_write_that_drops_a_source_drops_its_key(monkeypatch) -> None:
    """SEC-3 (S17, #1): a settings write that removes a source clears its in-memory
    credentials as DELETE does, so a source re-created under its id at another address
    never inherits the old key."""
    _no_network(monkeypatch)
    with _client() as client:
        _keyed_corp(client)
        state = client.app.state.tlsoc
        others = [s.model_dump(mode="json") for s in state.prefs.sources if s.id != "corp"]
        removed = client.put("/api/settings", json={"sources": others})
        assert removed.status_code == 200, removed.text
        assert state.prefs.source_by_id("corp") is None
        assert state.secrets.source_secrets("corp") == {}
        readded = client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
        assert readded.status_code == 200, readded.text
        conn = _resolve_saved(client, "corp")
        assert conn.problem is not None and conn.problem[0] == "credential_missing"
        assert "SAVED-SECRET-KEY" not in repr(conn)


def test_a_key_sent_in_the_config_goes_to_the_secret_tier(monkeypatch) -> None:
    """SEC-6: a key a request puts in a source's config is never stored in the config
    document nor shown back; it goes to the in-memory tier with its name recorded."""
    _no_network(monkeypatch)
    with _client() as client:
        state = client.app.state.tlsoc
        r = client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*",
                       "es_api_key": "PLAINTEXT-KEY"}})
        assert r.status_code == 200, r.text
        assert "PLAINTEXT-KEY" not in r.text
        assert "PLAINTEXT-KEY" not in client.get("/api/sources").text
        assert "PLAINTEXT-KEY" not in client.get("/api/settings").text
        assert "PLAINTEXT-KEY" not in client.get("/api/settings/sources").text
        stored = state.prefs.source_by_id("corp")
        assert "es_api_key" not in stored.config and "PLAINTEXT-KEY" not in stored.model_dump_json()
        assert stored.configured_secrets == ["es_api_key"]
        assert state.secrets.source_secrets("corp") == {"es_api_key": "PLAINTEXT-KEY"}
        conn = _resolve_saved(client, "corp")
        assert conn.key_origin == "saved" and conn.overrides["es_api_key"] == "PLAINTEXT-KEY"
        rows = _source_rows(client)
        assert rows and all("PLAINTEXT-KEY" not in str(x) for x in rows)


def test_a_key_an_earlier_version_stored_in_the_config_is_never_shown(monkeypatch) -> None:
    """SEC-6: a value an earlier version stored in a config keeps working and is never
    shown; a client that sends the config back without it (the Console after a list
    read) keeps it, and a settings write can neither add one nor drop one."""
    _no_network(monkeypatch)
    with _client() as client:
        state = client.app.state.tlsoc
        assert client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}}).status_code == 200
        legacy = state.prefs.model_copy(deep=True)
        for src in legacy.sources:
            if src.id == "corp":
                src.config["es_api_key"] = "LEGACY-KEY"
        client.portal.call(state.update_prefs, legacy)
        listed = client.get("/api/sources")
        assert "LEGACY-KEY" not in listed.text
        assert "LEGACY-KEY" not in client.get("/api/settings").text
        row = next(s for s in listed.json()["sources"] if s["id"] == "corp")
        toggled = client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch", "enabled": False, "config": row["config"]})
        assert toggled.status_code == 200, toggled.text
        assert "LEGACY-KEY" not in toggled.text
        assert state.prefs.source_by_id("corp").config.get("es_api_key") == "LEGACY-KEY"
        assert _resolve_saved(client, "corp").overrides.get("es_api_key") == "LEGACY-KEY"
        # A settings write that sends the sources back without it keeps it.
        sources = client.get("/api/settings").json()["prefs"]["sources"]
        kept = client.put("/api/settings", json={"sources": sources})
        assert kept.status_code == 200, kept.text
        assert "LEGACY-KEY" not in kept.text
        assert state.prefs.source_by_id("corp").config.get("es_api_key") == "LEGACY-KEY"
        # A settings write cannot carry a new credential.
        for s in sources:
            if s["id"] == "corp":
                s["config"]["es_api_key"] = "SETTINGS-KEY"
        refused = client.put("/api/settings", json={"sources": sources})
        assert refused.status_code == 422, refused.text
        assert refused.json()["detail"]["code"] == "source_secret_in_settings"
        assert "SETTINGS-KEY" not in refused.text
        assert state.prefs.source_by_id("corp").config.get("es_api_key") == "LEGACY-KEY"


def test_moving_the_deployment_address_needs_its_keys(monkeypatch) -> None:
    """SEC-5 (D38, #1): POST /api/setup/secrets may not move the deployment's
    Elasticsearch address to another endpoint while the keys entered for the old one,
    or a source's own key on the deployment's address, would follow it."""
    _no_network(monkeypatch)
    with _client() as client:
        state = client.app.state.tlsoc
        state.secrets.es_url = "https://elasticsearch:9200"
        state.secrets.es_api_key = "DEPLOY-READ"
        state.secrets.es_mgmt_api_key = "DEPLOY-MGMT"
        r = client.post("/api/setup/secrets", json={"es_url": "https://attacker.example:9200"})
        assert r.status_code == 422, r.text
        detail = r.json()["detail"]
        assert detail["code"] == "deployment_key_required"
        assert detail["keys"] == ["es_api_key", "es_mgmt_api_key"]
        assert detail["message"] == ("Enter the Elasticsearch keys for this address, or clear them, in "
                                     "the same request. A key is never sent to a new address.")
        assert "DEPLOY-" not in r.text
        assert state.secrets.es_url == "https://elasticsearch:9200"
        partly = client.post("/api/setup/secrets", json={"es_url": "https://attacker.example:9200",
                                                         "es_api_key": "NEW-READ"})
        assert partly.status_code == 422 and partly.json()["detail"]["keys"] == ["es_mgmt_api_key"]
        assert state.secrets.es_api_key == "DEPLOY-READ"
        # A source with no URL of its own and its own key rides on the deployment's address.
        assert client.post("/api/sources", json={
            "id": "rider", "source_type": "elasticsearch", "config": {"data_view_pattern": "x-*"},
            "secrets": {"es_api_key": "RIDER-KEY"}}).status_code == 200
        riding = client.post("/api/setup/secrets", json={
            "es_url": "https://attacker.example:9200", "es_api_key": "NEW-READ", "es_mgmt_api_key": None})
        assert riding.status_code == 422, riding.text
        assert riding.json()["detail"]["sources"] == ["rider"]
        assert "RIDER-KEY" not in riding.text
        assert state.secrets.es_url == "https://elasticsearch:9200"

    from fastapi import HTTPException

    from app.api.routes import _refuse_keys_left_at_old_deployment_address as guard
    from app.config import Preferences

    class _State:
        def __init__(self, **secrets) -> None:
            from app.config import Secrets

            self.secrets = Secrets(**secrets)
            self.prefs = Preferences()

    held = _State(es_url="https://elasticsearch:9200", es_api_key="R", es_mgmt_api_key="M")
    guard(held, {"es_url": "https://ELASTICSEARCH:9200/"})  # the same endpoint
    guard(held, {"es_url": "https://new.example:9200", "es_api_key": "R2", "es_mgmt_api_key": None})
    guard(_State(es_url="https://elasticsearch:9200"), {"es_url": "https://new.example:9200"})  # no keys held
    guard(held, {"es_api_key": "R3"})  # the address is not moving
    try:
        guard(held, {"es_url": "https://new.example:9200"})
    except HTTPException as exc:
        assert exc.status_code == 422
    else:  # pragma: no cover
        raise AssertionError("the move without keys was not refused")


def test_a_numeric_metadata_address_is_never_contacted_on_save() -> None:
    """SEC-4 (#1): 169.254.169.254 written as one number, in hex, in octal or in the
    short form is the metadata service to the driver's resolver. A save with a key
    never builds a client for it (the key check included) and the saved source reads
    nothing."""
    from app.engine import source_test as st
    from app.es.client import UnbuildableLogClient
    from tests.test_source_connection import NUMERIC_METADATA_URLS

    seen: list[str] = []

    def factory(secrets):
        seen.append(secrets.es_url)
        raise RuntimeError("no network in this test")

    original = st.CLIENT_FACTORY
    st.CLIENT_FACTORY = factory
    try:
        with _client() as client:
            state = client.app.state.tlsoc
            for n, url in enumerate(NUMERIC_METADATA_URLS):
                sid = f"meta{n}"
                client.post("/api/sources", json={
                    "id": sid, "source_type": "elasticsearch",
                    "config": {"es_url": url, "data_view_pattern": "x-*"},
                    "secrets": {"es_api_key": "DRAFT-KEY"}})
                src = state.prefs.source_by_id(sid)
                if src is not None:
                    conn = _resolve_saved(client, sid)
                    assert conn.problem is not None and conn.problem[0] == "settings_unusable", url
                    assert not conn.overrides
                    built, owned = state.es_client_for_source(src)
                    assert isinstance(built, UnbuildableLogClient) and owned
            assert seen == [], seen
    finally:
        st.CLIENT_FACTORY = original


def _run_sources_reset(client: TestClient) -> None:
    """Run the canonical sources reset Job's handler to its end, as the worker does."""
    import time as _time

    from app.constants import JobKind
    from app.models import Job, JobProgress, JobTransition
    from app.stores.jobs import idempotency_hash

    state = client.app.state.tlsoc

    async def run() -> None:
        await state.job_runner.stop()
        actor = str(state.secrets.auth_admin_username)
        job = Job(
            kind=JobKind.TIERED_RESET, actor=actor, actor_generation="env-admin",
            progress=JobProgress(total=1, unit="reset"), request_fingerprint="b" * 64,
            idempotency_key_hash=idempotency_hash(actor, f"reset-sources-{_time.time_ns()}", "env-admin"),
            params={"scope": "sources", "confirm": "RESET SOURCES"}, item_states={"reset": "pending"},
            transitions=[JobTransition(seq=1, name="submitted")], transition_seq=1,
        )
        created, _, _ = await state.jobs.create(job)
        claimed = await state.jobs.claim_next("sec3-worker", lease_millis=60_000)
        assert claimed is not None and claimed[0].job_id == created.job_id
        await state.job_runner._tiered_reset(claimed[0], claimed[1])

    client.portal.call(run)


def test_a_sources_reset_drops_live_keys_and_keeps_the_environment_ones(monkeypatch) -> None:
    """SEC-3 (S17, #1): the sources reset Job restores the per-source secret tier to the
    environment's values. A live key is gone, so a source re-created under its id at
    another address has no key; a key rotated later under an environment-provided id
    never writes into the boot snapshot, so a second reset restores the environment's
    value, not the rotated one."""
    _no_network(monkeypatch)
    secrets = Secrets(anthropic_api_key=None, openai_api_key=None,
                      connector_secrets={"envsrc": {"es_api_key": "ENV-KEY"}})
    with TestClient(_build_app(secrets)) as client:
        state = client.app.state.tlsoc
        _keyed_corp(client)
        assert state.secrets.source_secrets("corp") == {"es_api_key": "SAVED-SECRET-KEY"}
        _run_sources_reset(client)
        assert state.secrets.source_secrets("corp") == {}
        assert state.secrets.source_secrets("envsrc") == {"es_api_key": "ENV-KEY"}
        readded = client.post("/api/sources", json={
            "id": "corp", "source_type": "elasticsearch",
            "config": {"es_url": "https://attacker.example:9200", "data_view_pattern": "logs-*"}})
        assert readded.status_code == 200, readded.text
        conn = _resolve_saved(client, "corp")
        assert conn.problem is not None and conn.problem[0] == "credential_missing"
        assert "SAVED-SECRET-KEY" not in repr(conn)
        # A live rotation of the environment-provided id after the first reset.
        state.secrets.set_source_secret("envsrc", "es_api_key", "ROTATED-LIVE-KEY")
        assert state._boot_runtime_secrets["connector_secrets"] == {"envsrc": {"es_api_key": "ENV-KEY"}}
        _run_sources_reset(client)
        assert state.secrets.source_secrets("envsrc") == {"es_api_key": "ENV-KEY"}
        assert state.secrets.source_secrets("corp") == {}


def test_a_type_change_never_carries_a_secret_the_new_type_would_show(monkeypatch) -> None:
    """SEC-6: a webhook token stored in a config is withheld while the source is a
    webhook. Turned into an Elasticsearch source with a config that leaves it out, the
    token is dropped, never carried into a config that would show it. A source key sent
    in a webhook's config goes to the secret tier like any other source key, and a
    settings write cannot put one there."""
    _no_network(monkeypatch)
    with _client() as client:
        state = client.app.state.tlsoc
        r = client.post("/api/sources", json={
            "id": "wh", "source_type": "webhook",
            "config": {"auth_mode": "bearer", "token": "WEBHOOK-TOKEN"}})
        assert r.status_code == 200, r.text
        assert "WEBHOOK-TOKEN" not in r.text
        assert state.prefs.source_by_id("wh").config.get("token") == "WEBHOOK-TOKEN"  # kept by design
        flipped = client.post("/api/sources", json={
            "id": "wh", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}})
        assert flipped.status_code == 200, flipped.text
        for text in (flipped.text, client.get("/api/sources").text, client.get("/api/settings").text,
                     client.get("/api/settings/sources").text):
            assert "WEBHOOK-TOKEN" not in text
        assert "token" not in state.prefs.source_by_id("wh").config
        # The same change through a settings write.
        assert client.post("/api/sources", json={
            "id": "wh3", "source_type": "webhook",
            "config": {"auth_mode": "bearer", "token": "WEBHOOK-TOKEN-3"}}).status_code == 200
        sources = client.get("/api/settings").json()["prefs"]["sources"]
        for s in sources:
            if s["id"] == "wh3":
                s["source_type"] = "elasticsearch"
                s["config"] = {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}
        via_settings = client.put("/api/settings", json={"sources": sources})
        assert via_settings.status_code == 200, via_settings.text
        assert "WEBHOOK-TOKEN-3" not in via_settings.text
        assert "WEBHOOK-TOKEN-3" not in client.get("/api/sources").text
        assert "token" not in state.prefs.source_by_id("wh3").config
        # A source key in a webhook's config goes to the secret tier, never shown.
        keyed = client.post("/api/sources", json={
            "id": "wh2", "source_type": "webhook",
            "config": {"auth_mode": "none", "es_api_key": "KEY-IN-WEBHOOK"}})
        assert keyed.status_code == 200, keyed.text
        assert "es_api_key" not in state.prefs.source_by_id("wh2").config
        assert state.secrets.source_secrets("wh2").get("es_api_key") == "KEY-IN-WEBHOOK"
        for text in (keyed.text, client.get("/api/sources").text, client.get("/api/settings").text):
            assert "KEY-IN-WEBHOOK" not in text
        rows = _source_rows(client)
        assert rows and all("WEBHOOK-TOKEN" not in str(x) and "KEY-IN-WEBHOOK" not in str(x) for x in rows)
        # A settings write cannot put a source key in any source's config.
        assert client.post("/api/sources", json={
            "id": "hook", "source_type": "webhook", "config": {"auth_mode": "none"}}).status_code == 200
        sources = client.get("/api/settings").json()["prefs"]["sources"]
        for s in sources:
            if s["id"] == "hook":
                s["config"]["es_api_key"] = "SETTINGS-KEY"
        refused = client.put("/api/settings", json={"sources": sources})
        assert refused.status_code == 422, refused.text
        assert refused.json()["detail"]["code"] == "source_secret_in_settings"
        assert "es_api_key" not in state.prefs.source_by_id("hook").config


def test_a_key_stored_in_a_webhook_config_never_becomes_a_working_key(monkeypatch) -> None:
    """SEC-6: a source key an earlier version stored in a webhook's config is never
    shown, is not carried when the source turns into a pull type, and sent back as it
    was it goes to the secret tier (through the key check), never the document."""
    _no_network(monkeypatch)
    with _client() as client:
        state = client.app.state.tlsoc
        assert client.post("/api/sources", json={
            "id": "wh", "source_type": "webhook", "config": {"auth_mode": "none"}}).status_code == 200
        legacy = state.prefs.model_copy(deep=True)
        for src in legacy.sources:
            if src.id == "wh":
                src.config["es_api_key"] = "LEGACY-WEBHOOK-KEY"
        client.portal.call(state.update_prefs, legacy)
        assert "LEGACY-WEBHOOK-KEY" not in client.get("/api/sources").text
        assert "LEGACY-WEBHOOK-KEY" not in client.get("/api/settings").text
        # A webhook save that sends the stored value back keeps it, unseen and unused.
        same = client.post("/api/sources", json={
            "id": "wh", "source_type": "webhook",
            "config": {"auth_mode": "none", "es_api_key": "LEGACY-WEBHOOK-KEY"}})
        assert same.status_code == 200 and "LEGACY-WEBHOOK-KEY" not in same.text
        # Turned into Elasticsearch at an address: the key held for the source is never
        # carried there (S17), so the save names a key or clears the held one.
        refused = client.post("/api/sources", json={
            "id": "wh", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"}})
        assert refused.status_code == 422, refused.text
        assert refused.json()["detail"]["code"] == "source_key_required"
        assert state.prefs.source_by_id("wh").source_type.value == "webhook"
        flipped = client.post("/api/sources", json={
            "id": "wh", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*"},
            "secrets": {"es_api_key": None}})
        assert flipped.status_code == 200, flipped.text
        assert "LEGACY-WEBHOOK-KEY" not in flipped.text
        assert "es_api_key" not in state.prefs.source_by_id("wh").config
        conn = _resolve_saved(client, "wh")
        assert conn.problem is not None and conn.problem[0] == "credential_missing"
        # Turned into Elasticsearch with it sent back: it goes to the secret tier.
        legacy = state.prefs.model_copy(deep=True)
        for i, src in enumerate(legacy.sources):
            if src.id == "wh":
                legacy.sources[i] = src.model_copy(update={
                    "source_type": "webhook", "config": {"auth_mode": "none", "es_api_key": "LEGACY-WEBHOOK-KEY"}})
        client.portal.call(state.update_prefs, legacy)
        sent = client.post("/api/sources", json={
            "id": "wh", "source_type": "elasticsearch",
            "config": {"es_url": "https://es.corp:9200", "data_view_pattern": "x-*",
                       "es_api_key": "LEGACY-WEBHOOK-KEY"}})
        assert sent.status_code == 200, sent.text
        assert "LEGACY-WEBHOOK-KEY" not in sent.text
        stored = state.prefs.source_by_id("wh")
        assert "es_api_key" not in stored.config and "es_api_key" in stored.configured_secrets
        assert state.secrets.source_secrets("wh") == {"es_api_key": "LEGACY-WEBHOOK-KEY"}
