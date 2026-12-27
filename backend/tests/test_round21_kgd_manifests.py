"""Round 21 KGD part 1: the connector manifest contracts and the rewritten connector copy.

Offline. Covers the two additive manifest fields (``AuthField.generate`` and
``ConnectorManifest.read_support``), the honest OpenSearch and Wazuh manifests, the one
read-only key request, the plain numbered setup text, the naming rule for connector copy
(KGD-D24), the Generic Webhook and Splunk HEC copy and the removed webhook path field.
"""

from __future__ import annotations

import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import router
from app.connectors.base import AuthField, ConnectorManifest
from app.connectors.elastic import READ_ONLY_KEY_REQUEST, ElasticConnector
from app.connectors.receivers.webhook import HECReceiver, WebhookReceiver
from app.connectors.registry import get_registry
from app.constants import SourceType
from app.es.fake import InMemoryESClient
from app.state import AppState

#: The connectors this backend cannot read yet (KGD-D6).
NOT_READ_YET = {SourceType.OPENSEARCH, SourceType.WAZUH}

#: The accepted compatibility literals a connector default may still carry (KGD-D24): a new
#: name starts a new consumer group and loses or replays committed offsets (#4).
ACCEPTED_TLSOC_DEFAULTS = {
    (SourceType.KAFKA, "group_id"): "tlsoc-agentic-triage",
    (SourceType.REDIS_STREAMS, "group"): "tlsoc-agentic-triage",
    (SourceType.MQTT, "client_id"): "tlsoc-agentic-triage",
    (SourceType.REDIS_STREAMS, "consumer"): "tlsoc-1",
}

#: Console words a setup text may name in bold besides its manifest's field labels (8.1).
PAGE_WORDS = {
    "Test", "Test connection", "Address", "Generate a token", "Generate a secret",
    # The guide titles the setup text names.
    "Create a read-only Elasticsearch API key",
}

_TLSOC_RE = re.compile(r"tlsoc", re.IGNORECASE)
_ENV_NAME_RE = re.compile(r"TLSOC_[A-Z0-9_]+")


def _manifests() -> list[ConnectorManifest]:
    manifests = get_registry().manifests()
    assert len(manifests) >= 19
    return manifests


def _fields(manifest: ConnectorManifest) -> list[AuthField]:
    return list(manifest.auth_fields) + list(manifest.config_fields)


def _mints_tlsoc(text: str) -> bool:
    return bool(_TLSOC_RE.search(_ENV_NAME_RE.sub("", text or "")))


# --------------------------------------------------------------------------- #
# The two additive contracts.
# --------------------------------------------------------------------------- #
def test_authfield_generate_defaults_empty_back_compat():
    """An older or plugin manifest that never names ``generate`` offers nothing to generate,
    and the field still accepts the one offered value."""
    field = AuthField(key="token", label="Token")
    assert field.generate == ""
    assert field.model_dump()["generate"] == ""
    assert AuthField(key="token", label="Token", generate="token").generate == "token"


def test_manifest_read_support_defaults_to_supported():
    manifest = ConnectorManifest(source_type=SourceType.WEBHOOK, display_name="Plugin")
    assert manifest.read_support == "supported"
    assert manifest.model_dump()["read_support"] == "supported"


def test_manifest_read_support_default_and_unreadable_types(client):
    for manifest in _manifests():
        expected = "not_yet" if manifest.source_type in NOT_READ_YET else "supported"
        assert manifest.read_support == expected, manifest.source_type
    response = client.get("/api/connectors")
    assert response.status_code == 200, response.text
    by_type = {m["source_type"]: m for m in response.json()["connectors"]}
    assert by_type["opensearch"]["read_support"] == "not_yet"
    assert by_type["wazuh"]["read_support"] == "not_yet"
    assert by_type["elasticsearch"]["read_support"] == "supported"
    for manifest in by_type.values():
        for field in manifest["auth_fields"] + manifest["config_fields"]:
            assert field["generate"] in ("", "token")
    assert client.get("/api/connectors/wazuh").json()["read_support"] == "not_yet"


def test_unreadable_connectors_say_so():
    registry = get_registry()
    for source_type in NOT_READ_YET:
        manifest = registry.manifest(source_type)
        assert manifest.setup_help.startswith("1. This backend cannot read"), source_type
        key = next(f for f in manifest.auth_fields if f.key == "es_api_key")
        assert "cannot read" in key.help and "never an administrator" in key.help
        assert "basic auth" not in key.help.lower()
    wazuh_url = next(f for f in registry.manifest(SourceType.WAZUH).auth_fields if f.key == "es_url")
    assert "not the Wazuh dashboard" in wazuh_url.help
    assert registry.manifest(SourceType.OPENSEARCH).docs_url == (
        "https://docs.opensearch.org/latest/security/access-control/users-roles/")


#: What the OpenSearch and Wazuh manifests said before ruling I77: a description that polls or
#: reads on a durable cursor, and an index pattern help that the agent reads.
OLD_READ_CLAIMS = (
    "Poll a read-only", "Read Wazuh alerts", "on a durable cursor", "ad-hoc structured searches",
    "the agent reads", "Drives the durable cursor",
)


def test_unreadable_connector_descriptions_say_what_read_support_says():
    """Ruling I77: the OpenSearch and Wazuh manifest descriptions (the text the connector
    catalogue and Browse connectors show) say what ``read_support`` ``not_yet`` says, registered
    and not read by this backend yet, with the card's first sentence saying so on its own; no
    description, setup text or field help of theirs claims a read. The descriptions said "Poll a
    read-only OpenSearch index pattern on a durable cursor" and "Read Wazuh alerts from the Wazuh
    indexer ... on a durable cursor" beside the catalogue's "Not read by this backend yet"."""
    registry = get_registry()
    for source_type in NOT_READ_YET:
        manifest = registry.manifest(source_type)
        assert manifest.read_support == "not_yet"
        first = manifest.description.split(". ", 1)[0]
        assert "connector is registered and a source can be saved" in first, source_type
        assert "this backend cannot read" in first and first.endswith("yet"), source_type
        assert "the source reads no data; this backend reads Elasticsearch only" in manifest.description
        texts = [manifest.description, manifest.setup_help]
        texts += [field.help for field in _fields(manifest)]
        for claim in OLD_READ_CLAIMS:
            for text in texts:
                assert claim not in text, (source_type.value, claim, text)


# --------------------------------------------------------------------------- #
# Naming rule (KGD-D24) and the plain setup text (KGD-D7).
# --------------------------------------------------------------------------- #
def test_no_connector_help_mints_compatibility_names():
    """No description, setup text, help or example names ``tlsoc`` outside a ``TLSOC_``
    environment variable. ``default`` and ``placeholder`` values are out of scope."""
    offending = []
    for manifest in _manifests():
        texts = {"description": manifest.description, "setup_help": manifest.setup_help}
        for field in _fields(manifest):
            texts[f"{field.key}.help"] = field.help
            texts[f"{field.key}.help_code"] = field.help_code
        for where, text in texts.items():
            if _mints_tlsoc(text):
                offending.append(f"{manifest.source_type.value} {where}")
    assert offending == []


def test_only_the_accepted_defaults_carry_compatibility_names():
    """A new default minting ``tlsoc`` fails: the only ones are the queue consumer defaults
    that must keep their committed offsets (KGD-D24, #4)."""
    found = {}
    for manifest in _manifests():
        for field in _fields(manifest):
            for value in (field.default, field.placeholder):
                if isinstance(value, str) and _mints_tlsoc(value):
                    found[(manifest.source_type, field.key)] = value
    assert found == ACCEPTED_TLSOC_DEFAULTS


def test_setup_help_is_plain_numbered_text():
    for manifest in _manifests():
        lines = manifest.setup_help.split("\n")
        assert lines and lines[0].strip(), manifest.source_type
        for number, line in enumerate(lines, 1):
            assert line.startswith(f"{number}. "), (manifest.source_type, line)
            assert not line.lstrip().startswith("#"), (manifest.source_type, line)
            assert "\u2014" not in line and "\u2013" not in line, (manifest.source_type, line)
            assert "non-negotiable" not in line.lower(), (manifest.source_type, line)
            assert not re.search(r"#\d", line), (manifest.source_type, line)
            assert line.count("**") % 2 == 0 and line.count("`") % 2 == 0, line
            prose = re.sub(r"`[^`]*`", "", line)
            assert not re.search(r"(?<!\*)\*(?!\*)|\b_\w", prose), line  # no italics


def test_setup_text_names_real_labels():
    for manifest in _manifests():
        labels = {field.label for field in _fields(manifest)} | PAGE_WORDS
        for name in re.findall(r"\*\*(.+?)\*\*", manifest.setup_help):
            assert name in labels, (manifest.source_type, name)


def test_default_setup_help_asks_for_least_access():
    """A connector without curated text (Event Hubs) gets the generic steps."""
    text = get_registry().manifest(SourceType.AZURE_EVENT_HUB).setup_help
    assert text.split("\n") == [
        "1. Fill in the required fields: Connection string, Event Hub name.",
        "2. Connection string is stored write-only and never shown again.",
        "3. Use a credential with the least access this source needs to read or receive, "
        "never an administrator.",
        "4. Save the source, then open its Test tab.",
    ]
    several = get_registry().manifest(SourceType.AWS_SQS).setup_help
    assert " are stored write-only and never shown again." in several


def test_event_hubs_fields_explain_the_listen_policy():
    manifest = get_registry().manifest(SourceType.AZURE_EVENT_HUB)
    by_key = {f.key: f for f in _fields(manifest)}
    assert "Listen-only" in by_key["connection_string"].help
    assert "EntityPath=" in by_key["connection_string"].help
    assert "EntityPath" in by_key["eventhub_name"].help


# --------------------------------------------------------------------------- #
# Elasticsearch (KGD-D5).
# --------------------------------------------------------------------------- #
def test_elastic_pattern_help_names_no_compatibility_index():
    field = next(f for f in ElasticConnector.manifest().config_fields if f.key == "data_view_pattern")
    assert "for example logs-*,all-logs-*." in field.help
    assert "fosstlsoc" not in field.help
    assert field.default == "all-logs-*" and field.placeholder == "all-logs-*"


def test_elastic_key_field_shows_the_one_request():
    manifest = ElasticConnector.manifest()
    key = next(f for f in manifest.auth_fields if f.key == "es_api_key")
    assert key.help_code == READ_ONLY_KEY_REQUEST
    assert key.help_code_language == "json"
    assert "kibana_system" in key.help and "elastic superuser" in key.help
    url = next(f for f in manifest.auth_fields if f.key == "es_url")
    assert "Cloud ID" in url.help
    assert manifest.docs_url == key.help_link


# --------------------------------------------------------------------------- #
# Generic Webhook and Splunk HEC (KGD-D10, KGD-D11).
# --------------------------------------------------------------------------- #
def test_webhook_has_no_path_field():
    for manifest in (WebhookReceiver.manifest(), HECReceiver.manifest()):
        assert "path" not in {f.key for f in _fields(manifest)}
        assert "URL path" not in {f.label for f in _fields(manifest)}


def test_receiver_secrets_offer_generation():
    webhook = {f.key: f for f in WebhookReceiver.manifest().auth_fields}
    hec = {f.key: f for f in HECReceiver.manifest().auth_fields}
    assert webhook["token"].generate == "token"
    assert webhook["shared_secret"].generate == "token"
    assert hec["token"].generate == "token"
    # Nothing else offers generation.
    for manifest in _manifests():
        offered = {f.key for f in _fields(manifest) if f.generate}
        if manifest.source_type == SourceType.WEBHOOK:
            assert offered == {"token", "shared_secret"}
        elif manifest.source_type == SourceType.HEC:
            assert offered == {"token", "shared_secret"}
        else:
            assert offered == set(), manifest.source_type


def test_hec_copy_names_the_real_address():
    hec = HECReceiver.manifest()
    webhook = WebhookReceiver.manifest()
    for text in (hec.description, hec.setup_help):
        assert "/api/ingest/" in text and "/services/collector" in text
    token = next(f for f in hec.auth_fields if f.key == "token")
    assert token.label == "HEC token"
    assert "Splunk" in token.help_code and "Splunk" in token.help
    web_token = next(f for f in webhook.auth_fields if f.key == "token")
    assert web_token.label == "Bearer token"
    assert "Bearer" in web_token.help_code and "Bearer" in web_token.help
    assert "with no change" not in (HECReceiver.__doc__ or "")
    assert "works unchanged" not in (__import__("app.connectors.receivers.webhook",
                                                fromlist=["x"]).__doc__ or "")
    # The HEC manifest is built from a copy: the webhook's own list is never changed.
    assert WebhookReceiver.manifest().auth_fields[1].label == "Bearer token"
    assert hec.setup_help != webhook.setup_help


# --------------------------------------------------------------------------- #
# A stored webhook path is never read (#4: no ingest change).
# --------------------------------------------------------------------------- #
@pytest.fixture
def push_client(secrets, mock_provider):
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
    with TestClient(api) as c:
        yield c


def test_webhook_ingest_ignores_a_stored_path(push_client):
    body = {"id": "wh-path", "source_type": "webhook", "config": {"path": "/webhook"}}
    response = push_client.post("/api/sources", json=body)
    assert response.status_code == 200, response.text
    now = datetime.now(timezone.utc).isoformat()
    alerts = [{"src_ip": "198.51.100.9", "severity": "high", "signature": "probe",
               "@timestamp": now, "id": f"evt-{i}"} for i in range(2)]
    delivered = push_client.post("/api/ingest/wh-path", json=alerts)
    assert delivered.status_code == 200, delivered.text
    assert delivered.json()["received"] == 2
    # The old path is not an address.
    assert push_client.post("/webhook", json=alerts).status_code == 404
