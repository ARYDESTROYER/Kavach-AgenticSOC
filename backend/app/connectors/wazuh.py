"""Wazuh pull connector.

Wazuh stores its alerts in the **Wazuh indexer**, which is an OpenSearch cluster
(``wazuh-alerts-4.x-*``). So the connector reuses the Elastic/OpenSearch read
path wholesale and only differs in its DEFAULT field mapping — Wazuh's alert
schema is not ECS (e.g. ``data.srcip``, ``agent.name``, ``rule.description``,
``rule.level``). Those defaults ship in the manifest's ``config_fields``; the
operator's saved source ``config`` is overlaid onto the global prefs at read time
by :meth:`ElasticConnector._effective_prefs`, so poll/search/normalisation
extract the right fields without changing any global setting.

This is the first third-party (non-Elastic) connector and proves the
abstraction: ~no new read logic, just a schema + manifest.
"""

from __future__ import annotations

from ..constants import IngestMode, SourceType
from .base import AuthField, ConnectorManifest
from .elastic import ElasticConnector


class WazuhConnector(ElasticConnector):
    """Pull connector for the Wazuh indexer (OpenSearch ``wazuh-alerts-*``)."""

    source_type = SourceType.WAZUH

    # Round 18 (LOGQ SPEC §2, §4): Wazuh's own role fields beside ECS. An entity is also
    # searched on these, and the fixed group fields read them, so "all logs from this
    # IP" finds a Wazuh alert where the address is the destination (``data.dstip``).
    ENTITY_FIELD_DEFAULTS = {
        "ip": [{"field": "data.srcip", "role": "source"}, {"field": "data.dstip", "role": "destination"},
               {"field": "agent.ip", "role": "host"}],
        "user": [{"field": "data.srcuser", "role": "user"}, {"field": "data.dstuser", "role": "destination"}],
        "host": [{"field": "agent.name", "role": "host"}],
    }
    AGGREGATE_FIELD_DEFAULTS = {
        "dest_ip": "data.dstip", "dest_port": "data.dstport", "src_ip_any": "data.srcip",
    }

    @classmethod
    def manifest(cls) -> ConnectorManifest:
        """Wazuh self-description. Connection fields target the Wazuh indexer; the
        field-mapping ``config_fields`` default to Wazuh's alert schema (overlaid
        onto global prefs per-source at read time)."""
        return ConnectorManifest(
            source_type=cls.source_type,
            display_name="Wazuh",
            category="siem",
            # Ruling I77: the description says what ``read_support`` says.
            description=(
                "The Wazuh connector is registered and a source can be saved, but this "
                "backend cannot read the Wazuh indexer (an OpenSearch cluster holding "
                "wazuh-alerts-4.x-*) yet. Until it can, the source reads no data; this "
                "backend reads Elasticsearch only, and the upstream Wazuh pipeline is "
                "never modified."
            ),
            ingest_modes=[IngestMode.PULL],
            query_language="lucene",
            capabilities=["poll", "search", "fetch_by_ids", "test", "browse"],
            docs_url="https://documentation.wazuh.com/current/user-manual/wazuh-indexer/index.html",
            # Round 21 (KGD-D6): the Wazuh indexer is OpenSearch, which this backend cannot
            # read yet, so the source reads nothing.
            read_support="not_yet",
            # Round 21 (KGD-D7): plain numbered steps (connector W of the KGD SPEC).
            setup_help=(
                "1. This backend cannot read the Wazuh indexer yet. You can save the "
                "source, and Test connection says that it reads Elasticsearch only.\n"
                "2. **Wazuh indexer URL**: the indexer's address, port 9200 by default, not "
                "the Wazuh dashboard.\n"
                "3. **API key / token (read-only)**: a user that can only read "
                "`wazuh-alerts-*`, never an administrator.\n"
                "4. The field mapping is filled in for Wazuh's alert fields, such as "
                "`data.srcip`, `agent.name`, `rule.id` and `rule.level`."
            ),
            auth_fields=[
                AuthField(
                    key="es_url", label="Wazuh indexer URL", type="string", required=True,
                    placeholder="https://wazuh.indexer:9200",
                    help=("The Wazuh indexer's address, port 9200 by default, not the "
                          "Wazuh dashboard."),
                    help_link="https://documentation.wazuh.com/current/user-manual/wazuh-indexer/index.html",
                    group="Connection",
                ),
                AuthField(
                    key="es_api_key", label="API key / token (read-only)", type="password",
                    secret=True,
                    help=("A credential that can only read the wazuh-alerts-* indices, "
                          "never an administrator. This backend cannot read the Wazuh "
                          "indexer yet, so the source reads no data today."),
                    help_link="https://documentation.wazuh.com/current/user-manual/user-administration/index.html",
                    group="Connection",
                ),
                AuthField(
                    key="es_ca_cert", label="CA certificate (PEM)", type="textarea",
                    help="CA cert for the indexer's TLS (Wazuh ships a self-signed CA).",
                    group="Connection",
                ),
                AuthField(
                    key="es_verify_certs", label="Verify TLS certificates", type="bool",
                    default=True, group="Connection",
                ),
            ],
            config_fields=[
                AuthField(key="data_view_pattern", label="Alert index pattern", type="string",
                          default="wazuh-alerts-*", required=True,
                          help="Wazuh alert indices.", group="Field mapping"),
                AuthField(key="time_field", label="Time field", type="string",
                          default="timestamp", help="Wazuh alert timestamp field.",
                          group="Field mapping"),
                AuthField(key="source_ip_field", label="Source IP field", type="string",
                          default="data.srcip", group="Field mapping"),
                AuthField(key="user_field", label="User field", type="string",
                          default="data.srcuser", group="Field mapping"),
                AuthField(key="host_field", label="Host/agent field", type="string",
                          default="agent.name", help="Wazuh agent name.",
                          group="Field mapping"),
                AuthField(key="rule_field", label="Rule id field", type="string",
                          default="rule.id", group="Field mapping"),
                AuthField(key="rule_name_field", label="Rule description field", type="string",
                          default="rule.description", group="Field mapping"),
                AuthField(key="severity_field", label="Severity field", type="string",
                          default="rule.level", help="Wazuh rule level (0–15).",
                          group="Field mapping"),
            ],
        )
