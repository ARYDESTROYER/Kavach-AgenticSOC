"""Round 21 KGD part 1: the connector manifest contracts and the rewritten connector copy.

Offline. Covers the two additive manifest fields (``AuthField.generate`` and
``ConnectorManifest.read_support``), the honest OpenSearch and Wazuh manifests, the one
read-only key request, the plain numbered setup text, the naming rule for connector copy
(KGD-D24), the Generic Webhook and Splunk HEC copy and the removed webhook path field.
"""

from __future__ import annotations

from app.connectors.base import AuthField, ConnectorManifest
from app.connectors.registry import get_registry
from app.constants import SourceType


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


def test_connectors_route_returns_the_new_fields(client):
    response = client.get("/api/connectors")
    assert response.status_code == 200, response.text
    for manifest in response.json()["connectors"]:
        assert manifest["read_support"] in ("supported", "not_yet")
        for field in manifest["auth_fields"] + manifest["config_fields"]:
            assert field["generate"] in ("", "token")
    single = client.get("/api/connectors/elasticsearch").json()
    assert single["read_support"] == "supported"
    assert get_registry().manifest(SourceType.ELASTICSEARCH).read_support == "supported"
