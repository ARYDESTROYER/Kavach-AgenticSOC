"""Configuration: secrets (env only) and preferences (UI-editable, sane defaults).

Two strictly separated tiers, per Section 8.5 of the spec:

* ``Secrets`` are read from the environment ONLY. They are never persisted to an
  Elasticsearch index, never returned to the plugin, never logged. The wizard may
  push secret *values* to the backend at runtime (kept in process memory); the UI
  only ever sees a boolean "configured" status.
* ``Preferences`` carry working defaults so the suite runs out of the box. They are
  persisted in the ``tlsoc-agent-config`` index and are fully editable through the
  settings UI. Non-secret preferences override env-supplied defaults.

This module defines the schema and the loader for the secret tier. The preference
*store* (load/save against Elasticsearch) lives in ``app.stores.config_store``.
"""

from __future__ import annotations

import logging
import math
import re
from datetime import datetime, timezone
from typing import Any, Callable, ClassVar, Literal, Mapping, Sequence

from pydantic import BaseModel, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from .constants import CorrelationMode, EntityStrategy, EntityType, IndexRole, IngestMode, SourceType
from .evidence_fields import (
    DEFAULT_EVIDENCE_FIELDS,
    DEFAULT_EVIDENCE_MAX_CHARS_PER_EVENT,
    EVIDENCE_WILDCARD,
    MAX_EVIDENCE_MAX_CHARS_PER_EVENT,
    clamp_evidence_budget,
    is_wildcard,
    normalise_evidence_fields,
)
# Aliased so the module-level resolver is unambiguous next to the identically
# named ``Preferences.free_text_search_fields`` method that wraps it.
from .evidence_fields import free_text_search_fields as _resolve_free_text_search_fields
from .rbac.policy import (
    RBAC_GRANTS_VERSION,
    grants_version_is_legacy,
    normalise_custom_role,
    normalise_role_grant_map,
    normalise_role_overrides,
    rbac_layers_name_round14_actions,
)
from .utils import dotted_get, iso_now, new_id, slug

logger = logging.getLogger("tlsoc.config")

# The provider names the per-role ModelConfig may carry. Widened in Round 3 Wave 2b to
# make the cloud-hosted providers (azure/bedrock/vertex) + any OpenAI-compatible
# self-hosted/aggregator endpoint first-class, so a ModelConfig can be constructed
# directly (no ``model_construct`` bypass) and the gateway's PROVIDER_REGISTRY can
# authenticate it. The legacy three (anthropic/openai/mock) keep working unchanged.
Provider = Literal[
    "anthropic", "openai", "mock", "azure", "bedrock", "vertex", "openai_compatible"
]

# Fresh-install completion defaults. Keep these in one place so the base
# ModelConfig and every role assignment cannot drift apart. Existing persisted
# preferences remain authoritative and alternate providers/models stay available.
DEFAULT_COMPLETION_PROVIDER: Provider = "openai"
DEFAULT_COMPLETION_MODEL = "gpt-5.6-luna"

# Bump this when the seeded rule catalog ships new built-in rules. Seeding only
# fires when the stored catalog is EMPTY or its ``rule_catalog_seed_version`` is
# missing/older than this value — operator-edited (non-empty) catalogs are NEVER
# overwritten (see ``maybe_seed_rule_catalog`` in ``app.stores.config_store``).
RULE_CATALOG_SEED_VERSION = 2  # v2: fix ModSec match field rule.id.keyword -> rule.id (#16)


# --------------------------------------------------------------------------- #
# Secrets — environment only.
# --------------------------------------------------------------------------- #
class Secrets(BaseSettings):
    """All secrets + connection wiring. Loaded from environment / ``.env``.

    The two ES credentials are a deliberate security split (see COMPATIBILITY.md):

    * ``es_api_key`` — a READ-ONLY API key scoped to the log indices (e.g.
      ``all-logs-*``). The agent's ``es_query`` tool uses ONLY this. It can never
      write, and it can never touch anything outside the scoped log pattern. This
      is non-negotiable #1.
    * ``es_mgmt_api_key`` — a key scoped to ``tlsoc-agent-*`` with read/write/
      create_index, used solely by the backend to own its OWN bookkeeping indices
      (cases/audit/usage/config/cursor). It can never read the log surface.

    Neither is ``kibana_system`` nor the ``elastic`` superuser.
    """

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", case_sensitive=False
    )

    # --- Elasticsearch connection (TLS, container-name DNS) ---
    es_url: str = "https://elasticsearch:9200"
    es_ca_cert: str | None = None          # path to ./certs/ca/ca.crt mounted into the container
    es_verify_certs: bool = True
    es_request_timeout: int = 30

    # --- Two scoped ES credentials (NEVER the superuser) ---
    es_api_key: str | None = None          # read-only, scoped to log indices
    es_mgmt_api_key: str | None = None     # read/write/create, scoped to tlsoc-agent-*

    # --- LLM provider keys ---
    openai_api_key: str | None = None
    anthropic_api_key: str | None = None
    # Optional dedicated key for a self-hosted / LiteLLM (OpenAI-compatible) endpoint
    # (a LiteLLM master key / vLLM api-key). SECRET tier — env / in-memory only, NEVER
    # persisted, NEVER returned; the UI sees only a configured-boolean. The gateway
    # prefers it for the ``openai_compatible`` provider and falls back to
    # ``openai_api_key``; a no-auth local server needs none (base_url drives it).
    litellm_api_key: str | None = None

    # --- Round 3 Wave 2b cloud-LLM provider credentials (ALL optional + defaulted
    # None, SECRET tier — env / in-memory only, NEVER persisted, NEVER returned; the UI
    # sees only a configured-boolean via ``configured_status()``). These let the
    # gateway authenticate the cloud-hosted providers so a ``ModelConfig(provider=...)``
    # actually works end-to-end:
    #
    #   * Azure OpenAI   — an ``api-key`` + resource ``endpoint`` + api-version. The
    #                      model id is the Azure DEPLOYMENT name.
    #   * AWS Bedrock    — an IAM access-key pair + region (SigV4-signed, stdlib HMAC;
    #                      no boto3). ``aws_session_token`` carries an optional STS token.
    #   * Google Vertex  — a short-lived OAuth access token (``vertex_api_key``, carried
    #                      as the Bearer) + project + location. We do NOT mint the token
    #                      (no google-auth dep); the operator supplies it. ---
    azure_openai_api_key: str | None = None
    azure_openai_endpoint: str | None = None       # https://<resource>.openai.azure.com
    azure_openai_api_version: str | None = None     # e.g. "2024-10-21"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_session_token: str | None = None            # optional STS session token
    aws_region: str | None = None                   # e.g. "us-east-1"
    vertex_project: str | None = None
    vertex_location: str | None = None              # e.g. "us-central1"
    vertex_api_key: str | None = None               # short-lived OAuth access token (Bearer)

    # --- Enrichment keys ---
    abuseipdb_api_key: str | None = None
    virustotal_api_key: str | None = None
    # --- Round 3 multi-provider threat-intel keys (ALL optional + defaulted None,
    # SECRET tier — env / in-memory only, NEVER persisted, NEVER returned; the UI sees
    # only a configured-boolean via ``configured_status()``). A provider is only
    # queried when BOTH its ``EnrichmentConfig.use_*`` toggle is on AND (for key-gated
    # providers) its key is set. The keyless providers (shodan internetdb / ipinfo
    # lite / rdap) need no key here; the abuse.ch trio (urlhaus / threatfox /
    # malwarebazaar) needs ``abusech_auth_key`` below (Round 21). ---
    greynoise_api_key: str | None = None
    shodan_api_key: str | None = None
    censys_api_id: str | None = None
    censys_api_secret: str | None = None
    binaryedge_api_key: str | None = None
    ipinfo_token: str | None = None
    otx_api_key: str | None = None
    pulsedive_api_key: str | None = None
    spur_api_key: str | None = None
    xforce_api_key: str | None = None
    xforce_api_password: str | None = None
    urlscan_api_key: str | None = None
    hibp_api_key: str | None = None
    # Project Honeypot http:BL access key (key-gated, enables the ``honeypot`` provider
    # together with ``EnrichmentConfig.use_honeypot``). abuse.ch Auth-Key: the abuse.ch
    # trio (URLhaus/ThreatFox/MalwareBazaar) sends it as the ``Auth-Key`` header, and
    # since Round 21 the trio is queried only once it is set (abuse.ch has required a
    # free Auth-Key since 30 June 2025); unset, the trio reads Needs key.
    honeypot_access_key: str | None = None
    abusech_auth_key: str | None = None
    # --- Round 11 enrichment expansion keys (ALL optional + defaulted None, SECRET
    # tier — same contract as above: env / in-memory only, never persisted, never
    # returned; the UI sees a configured-boolean only). Each pairs with an
    # ``EnrichmentConfig.use_*`` toggle; the keyless Round-11 providers
    # (circl hashlookup / dshield / onionoo / spamhaus / cymru mhr / robtex / crt.sh)
    # need no key here. ---
    crowdsec_api_key: str | None = None
    google_safebrowsing_api_key: str | None = None
    ipqualityscore_api_key: str | None = None
    ipdata_api_key: str | None = None
    apivoid_api_key: str | None = None
    maltiverse_api_key: str | None = None
    securitytrails_api_key: str | None = None
    criminalip_api_key: str | None = None
    netlas_api_key: str | None = None
    hybrid_analysis_api_key: str | None = None
    metadefender_api_key: str | None = None
    emailrep_api_key: str | None = None

    # --- Embeddings (defaults to the OpenAI key when blank) ---
    embedding_api_key: str | None = None

    # --- Caching ---
    redis_url: str = "redis://redis:6379/0"

    # --- Server ---
    backend_host: str = "0.0.0.0"
    backend_port: int = 8088
    log_level: str = "INFO"

    # --- Supervised application updates (standalone Compose profile only) ---
    # The ordinary API process never receives Docker or host credentials.  It may
    # only ask the separately installed updater supervisor to perform one of the
    # supervisor's fixed, signed-plan operations over this private Unix socket.
    # Absence of the socket is a truthful capability blocker (older/manual installs
    # need the documented one-time bootstrap); it never falls back to TCP or shell.
    update_supervisor_socket: str = "/run/agentic-soc-updater/control.sock"
    update_supervisor_timeout_seconds: float = Field(default=8.0, ge=1.0, le=30.0)
    # Preflight performs bounded signature and registry checks and may legitimately
    # take longer than the local status/job-control calls above.
    update_supervisor_preflight_timeout_seconds: float = Field(
        default=180.0, ge=30.0, le=300.0
    )

    # Private, server-only output directory for durable Jobs artifacts. The API
    # persists opaque artifact ids, never host paths, and derives every download
    # path beneath this root with containment/symlink checks.
    jobs_artifact_dir: str = "./data/job-artifacts"

    # --- Auth (Wave 2; OPTIONAL — default OFF so the no-auth "old version" is the
    # out-of-the-box behaviour and fully available). Flip ``auth_enabled`` to require
    # a JWT login on every /api route except the small public allowlist. Credentials
    # come from env: a single admin (``auth_admin_username`` + ``auth_admin_password``,
    # plaintext, hashed in memory at startup, NEVER stored/returned) and/or an
    # ``auth_users`` map of username -> PBKDF2 hash for multi-user. ---
    auth_enabled: bool = False
    auth_jwt_secret: str | None = None        # HS256 signing key; ephemeral+warn if unset when enabled
    auth_token_hours: int = 12
    auth_admin_username: str = "admin"
    auth_admin_password: str | None = None    # env-only plaintext; hashed at startup
    auth_users: dict[str, str] = Field(default_factory=dict)  # username -> pbkdf2 hash
    auth_cookie_secure: bool = False          # set True behind TLS (prod) so the cookie is HTTPS-only
    # When auth is ENABLED and the user store is EMPTY, seed a demo super_admin
    # (``Admin`` / ``Admin@123``) so the deployment is immediately usable. The demo
    # wants these creds to work directly, so must_change_password is False. Set this
    # False to require the OOBE first-admin flow instead. The env single-admin
    # (auth_admin_username/password) remains a separate fallback credential.
    auth_seed_admin: bool = True
    auth_seed_admin_username: str = "Admin"
    auth_seed_admin_password: str = "Admin@123"

    # --- Security middleware toggles (all independent of auth) ---
    # security headers ON by default (harmless, only affect backend-served
    # responses). Rate-limit + CSRF default OFF so the no-auth "old version" is
    # behaviourally UNCHANGED out of the box; enable them for a hardened profile.
    # NOTE: csrf_enabled currently requires the webui to echo the CSRF token (the
    # double-submit cookie is not yet issued on login) — enable only for API clients
    # that set X-CSRF-Token, or after wiring the webui. See SECURITY.md.
    security_headers_enabled: bool = True
    csrf_enabled: bool = False
    rate_limit_enabled: bool = False
    rate_limit_capacity: int = 120
    rate_limit_refill_per_second: float = 2.0
    # --- Audit client address (Round 14 SPEC §4.5.3, E15). The proxies whose
    # ``X-Forwarded-For`` header the audit log believes: a comma list of host names,
    # IP addresses or CIDR ranges (env ``TRUSTED_PROXIES``). Only when the socket peer
    # is one of them is the rightmost forwarded entry that is not itself a trusted
    # proxy recorded as the client address (at most the last 32 entries are read);
    # otherwise the peer itself is recorded, whatever the caller sent. Host names are
    # resolved at startup and every 5 minutes: a name that has never resolved is
    # ignored, and a name that stops resolving keeps its last addresses for 3 rounds.
    # The default is the bundled Web UI service, so the Compose stack needs no setting; a
    # deployment behind another proxy adds that proxy here. Metadata for the audit
    # trail only, never an authorization input.
    trusted_proxies: str = "tlsoc-webui"

    # When true and an Elasticsearch key is set, the backend builds the real Elasticsearch
    # client, where the elasticsearch state backend persists the suite's own state. On the
    # elasticsearch state backend, with it off, with no key, or when the client cannot be
    # built (a CA certificate path that does not exist, for example), the backend runs on an
    # in-memory store so the spine still runs, and that data is not durable. On that backend
    # a cluster that cannot be reached does not fall back: the real client stays, and the
    # health probe reads degraded. On the sqlite and postgres state backends the suite's own
    # state stays in SQL either way, and the health probe reads the SQL store.
    es_store_enabled: bool = True

    # --- State backend selector (Epoch A: vendor-agnostic OWN-state) ---
    # Where the suite's OWN bookkeeping (cases/audit/usage/config/cursor/RAG
    # vectors) is persisted. The agent's READ-ONLY log surface ALWAYS stays on the
    # connector layer (es_api_key) regardless of this setting — this only moves the
    # suite's management state off Elasticsearch so self-hosting needs no ES.
    #
    #   "elasticsearch" (DEFAULT) — today's path: own-state in tlsoc-agent-* indices.
    #   "sqlite"                  — own-state in a local SQLite file (zero services).
    #   "postgres"                — own-state in PostgreSQL (+pgvector for RAG).
    #
    # SQL backends use ``state_db_url`` (a SQLAlchemy async URL). asyncpg/pgvector
    # are imported LAZILY, only when state_backend == "postgres", so a deployment
    # (or the test env) without those packages still imports + runs on SQLite/ES.
    state_backend: Literal["elasticsearch", "postgres", "sqlite"] = "elasticsearch"
    # e.g. "postgresql+asyncpg://user:pass@host:5432/tlsoc" or
    # "sqlite+aiosqlite:///./tlsoc.db". When None and state_backend is a SQL
    # backend, a sane default is derived (sqlite → ./tlsoc.db).
    state_db_url: str | None = None

    # Per-source connector secrets (e.g. a webhook bearer token, a Splunk API
    # token), keyed by SourceInstance id → {field: value}. Lives in the SECRET
    # tier (in memory / env), NEVER in Preferences/the config index (#10). The UI
    # only ever sees the field NAMES via SourceInstance.configured_secrets.
    connector_secrets: dict[str, dict[str, str]] = Field(default_factory=dict)

    # --- SSO / MFA secrets (Wave 2; SECRET tier — env / in-memory ONLY, NEVER
    # persisted to Preferences/the config doc, NEVER returned to the UI). ---
    # OIDC client secrets keyed by provider id (e.g. {"google": "..."}). Set at
    # runtime via POST /api/auth/sso/providers/{id}/secret (the connector-secret
    # pattern) or from the env (TLSOC_SSO_CLIENT_SECRETS as a JSON object).
    sso_client_secrets: dict[str, str] = Field(default_factory=dict)
    # Key used to obfuscate TOTP secrets at rest (auth/mfa.obfuscate_secret). When
    # blank, the effective key is derived from auth_jwt_secret (see mfa_server_key()).
    mfa_obfuscation_key: str | None = None

    # --- Notification channel secrets (Wave 4 / F5; SECRET tier — env / in-memory
    # ONLY, NEVER persisted to Preferences/the config doc, NEVER returned to the UI).
    # Per-channel: {channel_id: {field: value}} — e.g. {"email-1": {"password": "..."}},
    # {"slack-1": {"url": "https://hooks.slack.com/..."}}. Set at runtime via
    # POST /api/notifications/channels/{id}/secret (the connector-secret pattern) or
    # from the env (TLSOC_NOTIFICATION_SECRETS as a JSON object). ---
    notification_secrets: dict[str, dict[str, str]] = Field(default_factory=dict)

    def source_secrets(self, source_id: str) -> dict[str, str]:
        """The configured secret values for one source (empty if none)."""
        return dict(self.connector_secrets.get(source_id, {}))

    def sso_client_secret(self, provider_id: str) -> str:
        """The configured OIDC client secret for one provider (``""`` if none)."""
        return self.sso_client_secrets.get(provider_id, "") or ""

    def set_sso_client_secret(self, provider_id: str, value: str | None) -> None:
        """Set/clear one provider's OIDC client secret (value=None/"" clears it)."""
        if value is None or value == "":
            self.sso_client_secrets.pop(provider_id, None)
        else:
            self.sso_client_secrets[provider_id] = value

    def mfa_server_key(self) -> str:
        """The effective server key for at-rest MFA-secret obfuscation: the explicit
        ``mfa_obfuscation_key`` when set, else derived from ``auth_jwt_secret`` (so a
        deployment that already has a stable JWT secret needs no extra config). The
        derivation is namespaced so the JWT secret and the MFA key never collide."""
        if self.mfa_obfuscation_key:
            return self.mfa_obfuscation_key
        base = self.auth_jwt_secret or "tlsoc-mfa-fallback-key"
        return f"mfa-obf:{base}"

    def set_source_secret(self, source_id: str, field: str, value: str | None) -> None:
        """Set/clear one per-source secret field (value=None clears/revokes it)."""
        bucket = self.connector_secrets.setdefault(source_id, {})
        if value is None or value == "":
            bucket.pop(field, None)
        else:
            bucket[field] = value
        if not bucket:
            self.connector_secrets.pop(source_id, None)

    def notification_channel_secrets(self, channel_id: str) -> dict[str, str]:
        """The configured secret values for one notification channel (empty if none).
        SECRET tier — env/in-memory only, never persisted to Preferences (#10)."""
        return dict(self.notification_secrets.get(channel_id, {}))

    def notification_secret(self, channel_id: str, field: str = "secret") -> str:
        """One notification-channel secret field (``""`` when unset). The default
        field name ``secret`` holds the primary credential (SMTP password / API key /
        webhook URL / routing key / bot token) — channels resolve it generically."""
        return self.notification_secrets.get(channel_id, {}).get(field, "") or ""

    def set_notification_secret(self, channel_id: str, field: str, value: str | None) -> None:
        """Set/clear one notification-channel secret field (value=None clears it)."""
        bucket = self.notification_secrets.setdefault(channel_id, {})
        if value is None or value == "":
            bucket.pop(field, None)
        else:
            bucket[field] = value
        if not bucket:
            self.notification_secrets.pop(channel_id, None)

    def notification_configured_status(self) -> dict[str, bool]:
        """Per-channel configured-boolean view (channel_id -> any-secret-set). NEVER
        returns values — only whether each channel has a secret configured."""
        return {cid: bool(fields) for cid, fields in self.notification_secrets.items()}

    def provider_key(self, provider: Provider) -> str | None:
        if provider == "openai_compatible":
            # A self-hosted / LiteLLM endpoint prefers its dedicated key, falling back
            # to the OpenAI key (a no-auth local server needs neither — base_url drives it).
            return self.litellm_api_key or self.openai_api_key
        if provider == "openai":
            return self.openai_api_key
        if provider == "anthropic":
            return self.anthropic_api_key
        if provider == "azure":
            return self.azure_openai_api_key or self.openai_api_key
        if provider == "bedrock":
            return self.aws_access_key_id
        if provider == "vertex":
            return self.vertex_api_key
        return "mock"  # the mock provider needs no key

    def embedding_key(self) -> str | None:
        return self.embedding_api_key or self.openai_api_key

    def auth_user_map(self) -> dict[str, str]:
        """username -> PBKDF2 hash for the AuthService. Combines the ``auth_users``
        map with the single admin (plaintext ``auth_admin_password`` hashed in
        memory at startup). The plaintext is never stored or returned."""
        from .auth.passwords import hash_password

        users = dict(self.auth_users)
        if self.auth_admin_password and self.auth_admin_username not in users:
            users[self.auth_admin_username] = hash_password(self.auth_admin_password)
        return users

    def configured_status(self) -> dict[str, Any]:
        """Boolean-only view for the settings UI. NEVER returns values.

        Every value is a bool EXCEPT ``sso_client_secrets_by_id`` (an ADDITIVE
        ``provider_id -> bool`` map, Round-6 #21) — still boolean-only, never a value."""
        return {
            "es_api_key": bool(self.es_api_key),
            "es_mgmt_api_key": bool(self.es_mgmt_api_key),
            "openai_api_key": bool(self.openai_api_key),
            "anthropic_api_key": bool(self.anthropic_api_key),
            "litellm_api_key": bool(self.litellm_api_key),
            # Round 3 Wave 2b cloud-LLM provider credentials (configured-booleans only).
            "azure_openai_api_key": bool(self.azure_openai_api_key),
            "azure_openai_endpoint": bool(self.azure_openai_endpoint),
            "azure_openai_api_version": bool(self.azure_openai_api_version),
            "aws_access_key_id": bool(self.aws_access_key_id),
            "aws_secret_access_key": bool(self.aws_secret_access_key),
            "aws_session_token": bool(self.aws_session_token),
            "aws_region": bool(self.aws_region),
            "vertex_project": bool(self.vertex_project),
            "vertex_location": bool(self.vertex_location),
            "vertex_api_key": bool(self.vertex_api_key),
            "abuseipdb_api_key": bool(self.abuseipdb_api_key),
            "virustotal_api_key": bool(self.virustotal_api_key),
            # Round 3 Wave 2b enrichment keys (configured-booleans only).
            "honeypot_access_key": bool(self.honeypot_access_key),
            "abusech_auth_key": bool(self.abusech_auth_key),
            # Round 3 multi-provider threat-intel keys (configured-booleans only).
            "greynoise_api_key": bool(self.greynoise_api_key),
            "shodan_api_key": bool(self.shodan_api_key),
            "censys_api_id": bool(self.censys_api_id),
            "censys_api_secret": bool(self.censys_api_secret),
            "binaryedge_api_key": bool(self.binaryedge_api_key),
            "ipinfo_token": bool(self.ipinfo_token),
            "otx_api_key": bool(self.otx_api_key),
            "pulsedive_api_key": bool(self.pulsedive_api_key),
            "spur_api_key": bool(self.spur_api_key),
            "xforce_api_key": bool(self.xforce_api_key),
            "xforce_api_password": bool(self.xforce_api_password),
            "urlscan_api_key": bool(self.urlscan_api_key),
            "hibp_api_key": bool(self.hibp_api_key),
            # Round 11 enrichment expansion keys (configured-booleans only).
            "crowdsec_api_key": bool(self.crowdsec_api_key),
            "google_safebrowsing_api_key": bool(self.google_safebrowsing_api_key),
            "ipqualityscore_api_key": bool(self.ipqualityscore_api_key),
            "ipdata_api_key": bool(self.ipdata_api_key),
            "apivoid_api_key": bool(self.apivoid_api_key),
            "maltiverse_api_key": bool(self.maltiverse_api_key),
            "securitytrails_api_key": bool(self.securitytrails_api_key),
            "criminalip_api_key": bool(self.criminalip_api_key),
            "netlas_api_key": bool(self.netlas_api_key),
            "hybrid_analysis_api_key": bool(self.hybrid_analysis_api_key),
            "metadefender_api_key": bool(self.metadefender_api_key),
            "emailrep_api_key": bool(self.emailrep_api_key),
            "embedding_api_key": bool(self.embedding_key()),
            # Wave 2: configured-booleans only (never the values).
            "mfa_obfuscation_key": bool(self.mfa_obfuscation_key),
            # Legacy scalar (kept for compat): True iff ANY SSO provider has a secret.
            "sso_client_secrets": bool(self.sso_client_secrets),
            # ADDITIVE per-provider configured-boolean map (Round-6 #21): provider_id ->
            # bool. Lets the Security editor show an accurate "configured" badge PER
            # provider even with 2+ providers (the scalar above conflates them). NEVER
            # returns the secret value (#10) — only whether one is set.
            "sso_client_secrets_by_id": {
                pid: bool(val) for pid, val in (self.sso_client_secrets or {}).items()
            },
            # Wave 4: per-channel configured-booleans only (never the values).
            "notification_secrets": bool(self.notification_secrets),
        }


# --------------------------------------------------------------------------- #
# Preferences — UI-editable, persisted in tlsoc-agent-config.
# --------------------------------------------------------------------------- #
class ModelConfig(BaseModel):
    """Per-role model selection. Routed through the single gateway.

    ``base_url``/``api_version``/``region`` are Round 3 Wave 2b ADDITIVE, optional
    endpoint overrides (all default None → today's behaviour is byte-identical). They
    let a per-role assignment pin its own endpoint without depending on the bundled
    ``model_registry.json``:

    * ``base_url`` — an OpenAI-compatible / Azure-resource / Bedrock-runtime endpoint
      (vLLM/Ollama/OpenRouter/Together/Groq, or ``https://<resource>.openai.azure.com``).
      When unset the gateway falls back to ``base_url_for(model)`` from the registry,
      then the provider's default endpoint — so existing configs are unaffected.
    * ``api_version`` — the Azure OpenAI ``api-version`` query param for this model.
    * ``region`` — the cloud region (e.g. Bedrock ``us-east-1``).
    """

    provider: Provider = DEFAULT_COMPLETION_PROVIDER
    model: str = DEFAULT_COMPLETION_MODEL
    temperature: float = 0.1
    max_tokens: int = 1500
    base_url: str | None = None
    api_version: str | None = None
    region: str | None = None


class CorrelationRule(BaseModel):
    """Per-rule correlation entry (Section 6.2)."""

    mode: CorrelationMode = CorrelationMode.THRESHOLD
    n: int = Field(default=5, ge=1)
    window_seconds: int = Field(default=120, ge=1)
    group_by: EntityType = EntityType.IP


class RuleMatch(BaseModel):
    """A single field predicate used to classify a raw log into a detection rule.

    ``field`` is a dotted path read with the same tolerant ``dotted_get`` the rest
    of the suite uses (handles nested objects AND flattened keys). Operators:

    * ``equals``  — ``str(value-at-field) == value``
    * ``prefix``  — ``str(value-at-field).startswith(value)``  (e.g. ModSec rule.id "941…")
    * ``tag``     — ``value`` is a member of the field's list/array (e.g. rule.tags)
    * ``exists``  — the field is present and non-empty
    """

    field: str
    op: Literal["equals", "prefix", "tag", "exists"]
    value: str | None = None

    def matches(self, src: dict[str, Any]) -> bool:
        found = dotted_get(src, self.field)
        if self.op == "exists":
            if found is None:
                return False
            if isinstance(found, (list, tuple, set, dict, str)):
                return len(found) > 0
            return True
        if self.op == "tag":
            if self.value is None:
                return False
            if isinstance(found, (list, tuple, set)):
                return self.value in {str(x) for x in found}
            return str(found) == self.value if found is not None else False
        if found is None or self.value is None:
            return False
        if self.op == "equals":
            return str(found) == self.value
        if self.op == "prefix":
            return str(found).startswith(self.value)
        return False


class RuleSchedule(BaseModel):
    """Optional per-detection-rule schedule metadata (G6 R5 "Schedule" tab).

    ADVISORY ONLY — the poller's durable per-feed cursor (``{source.id}:{feed.id}``)
    owns the actual evaluation cadence today; these values persist the operator's
    intent so the editor round-trips losslessly and a future per-rule scheduler can
    honour them. It NEVER feeds ``case_manager.decide()`` (#3). Both fields default
    None (== inherit the feed/global schedule), so an existing stored rule loads
    byte-identically."""

    # Wire keys are snake_case (the FE ``ScheduleForm`` uses camelCase; the rules
    # adapter maps ``intervalSeconds`` ⇄ ``interval_seconds`` etc.).
    interval_seconds: int | None = Field(default=None, ge=1)
    lookback_seconds: int | None = Field(default=None, ge=0)


class RuleSuppression(BaseModel):
    """Optional per-detection-rule alert-storm suppression metadata (G6 R5).

    A DISTINCT concept from the ``correlation`` threshold (Elastic keeps them apart;
    conflating them is a known analyst pitfall). ADVISORY/STORAGE ONLY today — this
    persists the operator's intent so the Suppression editor round-trips; the engine
    does NOT silently DROP events from this per-rule block. Any actual suppression that
    would DROP a candidate stays a HITL Proposal via the existing
    ``Preferences.suppression_rules`` path (#3/#4-safe: never silently drops). All
    fields are defaulted so a stored rule without it loads unchanged."""

    by: list[str] = Field(default_factory=list)              # up-to-3 group-by fields
    scope: Literal["per_run", "per_window"] = "per_run"
    window_seconds: int | None = Field(default=None, ge=1)   # for per_window scope
    missing_field: Literal["suppress", "keep"] = "suppress"  # behaviour on absent field


class RuleDefinition(BaseModel):
    """A config-driven, pre-baked-but-editable detection rule (C3-1).

    Each definition classifies a raw event (via ``match``) into a named rule, can
    carry its own ``correlation`` override and per-role ``model_override`` (C3-6b),
    and is evaluated in ascending ``priority`` (then list order) so ModSec
    sub-rules (lower priority) win over the generic ``modsec_audit_log`` rule.

    ``mitre``/``schedule``/``suppression`` are ADDITIVE, defaulted G6-editor metadata
    (advisory only — none feeds ``decide()``, #3): ``mitre`` is a list of ATT&CK
    technique ids the rule maps to (drives the coverage heatmap), ``schedule`` persists
    an optional per-rule cadence intent, and ``suppression`` persists alert-storm
    collapse intent (never a silent DROP — see :class:`RuleSuppression`)."""

    # ``model_override`` collides with Pydantic's protected ``model_`` namespace;
    # disable the guard (this is plain data, not a Pydantic config attribute).
    model_config = {"protected_namespaces": ()}

    name: str
    enabled: bool = True
    description: str = ""
    match: RuleMatch
    correlation: CorrelationRule | None = None
    model_override: dict[str, ModelConfig] = Field(default_factory=dict)
    priority: int = 100
    # G6 R5 additive editor metadata (advisory; never feeds decide(), #3). All
    # defaulted so a stored rule predating them deserialises byte-identically.
    mitre: list[str] = Field(default_factory=list)           # ATT&CK technique ids
    schedule: RuleSchedule | None = None
    suppression: RuleSuppression | None = None


class RiskWeights(BaseModel):
    """Weights for the deterministic risk score (Section 6.2). Sum need not be 1;
    the scorer normalises to 0-100."""

    volume: float = 0.25
    velocity: float = 0.20
    reputation: float = 0.30
    diversity: float = 0.15
    asset_criticality: float = 0.10


class CapsConfig(BaseModel):
    """Per-case caps / kill switches (Section 6.3 #4)."""

    # BOUNDS (``ge=1``): a zero/negative cap cannot express a working configuration —
    # it is a silent, $0, INVISIBLE failure, not a stricter policy. ``max_tokens=0``
    # makes ``CaseBudget.exceeded()`` true at the FIRST loop check, before any model
    # call, so the run fails to human with zero gateway calls and no error audit row;
    # ``max_tool_calls=0`` burns the ReAct loop with no evidence gathered. There is
    # deliberately NO UPPER bound: an upper bound would encode one vendor's hosted-API
    # latency/context envelope as product policy (§6 agnosticism) and would silently
    # revert the stored configuration of any deployer already above it. The exceptions are
    # the two Round 20 log read caps at the end, which guard the SIEM, not a vendor envelope.
    #
    # An out-of-range value that is ALREADY STORED is REPAIRED (clamped up to the
    # floor) by ``Preferences._clamp_caps`` before this constraint is ever evaluated,
    # because both preference loaders answer a validation error by returning a FULL
    # DEFAULT ``Preferences()`` — and ``Preferences`` is one document that also carries
    # ``auto_close`` (the policy ``decide()`` consumes), ``rule_catalog`` and
    # ``sources``. Rejecting instead of repairing would silently revert all of that.
    max_tool_calls: int = Field(default=8, ge=1)
    max_tokens: int = Field(default=20000, ge=1)
    timeout_seconds: int = Field(default=120, ge=1)
    # The per-MODEL-REQUEST wall-clock bound, in seconds. ``timeout_seconds`` bounds the
    # WHOLE case; this bounds ONE completion attempt inside it, so a single degraded
    # request can no longer consume the entire case budget and starve every later step.
    # It is config rather than a magic number buried in a provider constructor: the
    # default 60 matches the historical per-client httpx timeout in ``llm/providers.py``
    # so an unset value is byte-for-byte the behaviour that shipped before. (The OpenAI
    # Flex service tier keeps its own, longer, published client timeout — this knob is a
    # ceiling applied by the caller, never a floor raised under a provider.)
    request_timeout_seconds: int = Field(default=60, ge=1)
    kill_switch: bool = False  # global emergency stop for all investigations
    # Round 4 (additive): the fan-out concurrency ceiling — how many investigations may
    # run in parallel behind the pipeline semaphore. Default 3 preserves a modest
    # bound; a later wave applies it. Advisory to throughput only — never feeds #3.
    max_concurrent: int = Field(default=3, ge=1)
    # Autopilot overhaul (additive): the PER-SOURCE, per-poll-tick ceiling on how many
    # clusters may be auto-forwarded to the strong LLM investigator in one tick. It is
    # enforced inside ``engine.ingest.handle_clusters``, which runs ONCE PER SOURCE (each
    # per-source poller child + each push-ingest batch calls it independently), so this is
    # a PER-SOURCE ceiling — an N-source fan-out permits up to N × this cap auto-
    # investigations in a single tick. It is NOT a global-per-tick knob; the GLOBAL spend
    # bound is ``budget.daily_usd`` (the day-scoped $ backstop the BudgetGate enforces
    # across all sources), which is the real ceiling on total autopilot spend. Once this
    # per-source cap is hit, the source's remaining eligible clusters stay $0 CANDIDATES
    # (never dropped, #4) and drain over later ticks — bounding per-source per-tick spend +
    # the cold-start herd. Default 25 (STANDARDS.md: top of the SANS 20-50 alerts/shift
    # human-throughput band). The ``autopilot_profile`` dial scales it (conservative 10 /
    # balanced 25 / aggressive 100). Never feeds #3.
    max_auto_investigations_per_tick: int = Field(default=25, ge=1)
    # Round 20 (LOGS SPEC 4.1, LOGS-D18): two caps that guard the SIEM rather than a vendor
    # envelope, so unlike the caps above they carry a maximum (``le``). A stored value above
    # it is clamped down by ``Preferences._clamp_caps``; a settings write above it answers 422.
    # Source reads one investigation may make with ``investigator_logs.mode = "v2"``: one tool
    # call reading one source counts once, paging inside it included.
    max_log_reads_per_investigation: int = Field(default=12, ge=1, le=100)
    # The read limiter's refill per source per minute (``engine/source_read_limiter.py``).
    max_log_reads_per_minute_per_source: int = Field(default=120, ge=10, le=6_000)


def _caps_minimums() -> dict[str, int]:
    """The ``ge=`` floor declared on each :class:`CapsConfig` field, read back OFF the
    model rather than restated as a second list.

    Derived (not hardcoded) so the repair path in ``Preferences._clamp_caps`` can never
    drift from the constraints it repairs against: adding, changing or removing a floor
    on ``CapsConfig`` automatically changes what gets clamped."""
    out: dict[str, int] = {}
    for name, field in CapsConfig.model_fields.items():
        for meta in field.metadata:
            ge = getattr(meta, "ge", None)
            if ge is not None:
                out[name] = int(ge)
    return out


CAPS_MINIMUMS: dict[str, int] = _caps_minimums()


def _caps_maximums() -> dict[str, int]:
    """Round 20 (LOGS-D18): the ``le=`` ceiling declared on the :class:`CapsConfig` fields that
    carry one, read back off the model the way :func:`_caps_minimums` reads the floors."""
    out: dict[str, int] = {}
    for name, field in CapsConfig.model_fields.items():
        for meta in field.metadata:
            le = getattr(meta, "le", None)
            if le is not None:
                out[name] = int(le)
    return out


CAPS_MAXIMUMS: dict[str, int] = _caps_maximums()


def whole_cap_value(raw: Any) -> int | None:
    """Round 20 (OPS-4): a stored or sent value of a cap that carries a maximum
    (:data:`CAPS_MAXIMUMS`) read as a whole number, or ``None`` when it cannot be one: a
    bool, ``None``, a non-numeric string, a non-finite float or a float with a fractional
    part. An integer, a whole float and a string holding a whole number read as that number.
    ``Preferences._clamp_caps`` repairs ``None`` to the field default and
    ``api.routes._reject_out_of_range_caps`` answers 422 on it, so both read one rule."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw
    if isinstance(raw, float):
        return int(raw) if math.isfinite(raw) and raw.is_integer() else None
    if isinstance(raw, str):
        text = raw.strip()
        try:
            return int(text)
        except ValueError:
            try:
                number = float(text)
            except ValueError:
                return None
            return int(number) if math.isfinite(number) and number.is_integer() else None
    return None


class FpAutoCloseConfig(BaseModel):
    """DEPRECATED (kept for back-compat with stored configs). Superseded by
    ``AutoClosePolicy.false_positive`` (see below). A ``before`` validator on
    ``Preferences`` migrates a stored ``fp_auto_close`` into ``auto_close`` when the
    latter isn't present, so old persisted preferences keep working.
    """

    enabled: bool = False
    min_confidence: float = 0.95
    max_risk_score: float = 30.0
    objection_window_minutes: int = 60


class VerdictAutoClose(BaseModel):
    """Per-verdict-class auto-close thresholds (operator-tunable).

    Auto-close is a normal calibration surface — like alert thresholds or
    correlation windows. The decision itself is enforced deterministically in
    ``engine/case_manager.decide(...)`` against this data; the LLM verdict feeds the
    policy, it never bypasses it, and a playbook can never change these thresholds.
    """

    enabled: bool = False
    min_confidence: float = Field(default=0.9, ge=0.0, le=1.0)   # verdict confidence must be >=
    max_risk_score: float = Field(default=20.0, ge=0.0, le=100.0)  # cluster risk must be <=
    objection_window_minutes: int = Field(default=1440, ge=0)     # reopen window before true close


class AutoClosePolicy(BaseModel):
    """Operator-configured auto-close policy, one entry per verdict class.

    Conservative defaults: FALSE_POSITIVE may auto-close above a bar; TRUE_POSITIVE
    auto-close is OFF by default (an explicit, supported opt-in); NEEDS_HUMAN never
    auto-closes (enforced in code regardless of this value)."""

    false_positive: VerdictAutoClose = Field(
        default_factory=lambda: VerdictAutoClose(
            enabled=True, min_confidence=0.85, max_risk_score=30.0,
            objection_window_minutes=1440,
        )
    )
    true_positive: VerdictAutoClose = Field(
        default_factory=lambda: VerdictAutoClose(
            enabled=False, min_confidence=0.95, max_risk_score=10.0,
            objection_window_minutes=4320,
        )
    )
    needs_human: VerdictAutoClose = Field(
        default_factory=lambda: VerdictAutoClose(enabled=False)  # never auto-closes (code-enforced)
    )


class LegacyProcedureConfig(BaseModel):
    """The retired procedure section (``Preferences.playbooks``), accepted on load
    for one release (Round 14 SPEC §4.10.19). It is no longer a setting and is never
    shown in Settings (``api.settings_schema`` hides it).

    * ``enabled`` is a read-only MIRROR of ``runbooks.investigator_guidance``:
      :meth:`Preferences._mirror_retired_runbook_keys` rewrites it on every
      validation, so code that still reads the old key sees the new truth. A stored
      ``false`` written before Round 14 is mapped ONCE onto
      ``investigator_guidance=false`` (:func:`_map_retired_runbook_keys`).
    * ``dir`` names the retired directory of operator procedure files. It is kept
      read-only for the one-shot runbook migration (``engine.runbook_migration``),
      which imports its ``*.md`` files once; afterwards it is ignored, and startup
      logs a warning while it is still set.
    * The retired ``llm_select`` key is dropped on load (it never had an effect)."""

    enabled: bool = True
    dir: str | None = None


class CaseIdFormatConfig(BaseModel):
    """Customisable, human-facing case-ID nomenclature (F7).

    ``Case.case_id`` stays the immutable internal id; this drives the OPTIONAL
    ``Case.case_number`` DISPLAY id. Default ``enabled=False`` preserves today's
    behaviour (the UI shows ``case_id``); enabling it renders ``CASE-000001`` etc.
    from ``template`` against an allowlisted placeholder set (validated below).
    ``reset_period`` rolls a fresh sequence at each boundary; ``seq_start`` is the
    first number issued in a bucket."""

    enabled: bool = False
    template: str = "CASE-{seq:06d}"
    prefix: str = "CASE"
    reset_period: Literal["none", "calendar_year", "fiscal_year", "fiscal_quarter"] = "none"
    seq_start: int = 1

    @field_validator("template")
    @classmethod
    def _check_template(cls, v: str) -> str:
        from .engine.case_id import validate_template

        ok, err = validate_template(v)
        if not ok:
            raise ValueError(err)
        return v

    @field_validator("prefix")
    @classmethod
    def _check_prefix(cls, v: str) -> str:
        if len(v) > 40:
            raise ValueError("prefix too long (max 40 characters)")
        return v

    @field_validator("seq_start")
    @classmethod
    def _check_seq_start(cls, v: int) -> int:
        if v < 0:
            raise ValueError("seq_start must be >= 0")
        return v


class CustomizationConfig(BaseModel):
    """ORG-level pervasive-customization defaults (Wave 7, admin-edited).

    This is the ORG side of the two-store customization model: the defaults every
    user inherits unless they override them in their PERSONAL UserPrefs bucket. The
    cascade resolver merges ORG ← USER (a user override always wins). Admin-only via
    the dedicated ``/api/prefs/org`` + ``/api/terminology`` routes (and the settings
    PUT). All free-text is PLAIN DATA rendered by the UI — a terminology label or a
    saved-view name is NEVER interpolated unfenced into an LLM prompt (#9).

    * ``terminology`` — label overrides, e.g. ``{"case": "incident", "cases":
      "incidents"}``. The UI ``t(key)`` helper falls back to the built-in default
      string for any key not present here. Bounded per-key + total size (below).
    * ``default_saved_views`` — org-shared saved views (the operator's curated list
      configurations); a user may clone one into their personal set.
    * ``default_theme`` — the org default colour mode for a user who has not chosen
      their own (a user's ``UserPrefs.theme_mode`` overrides this).
    * ``default_pinned_view_ids`` — org-default pinned (quick-access) saved-view ids.
    * ``default_dashboards`` — org/role default custom-dashboard layouts (Round 5 / G7),
      keyed by role (or ``"default"``). Each value is a ``DashboardLayout`` serialised as
      a plain dict (kept loose here to avoid a config→models import cycle — the same
      pattern ``default_saved_views`` uses). The FE clone-to-customize flow copies the
      caller's role default into their PERSONAL set on first edit. A dashboard layout is
      ADVISORY presentation state only — it never feeds ``case_manager.decide()`` (#3),
      and every dashboard/widget ``name``/``title`` is PLAIN data the UI render-escapes
      (#9), never interpolated unfenced into a prompt.
    """

    model_config = {"protected_namespaces": ()}

    terminology: dict[str, str] = Field(default_factory=dict)
    default_saved_views: list[dict[str, Any]] = Field(default_factory=list)
    default_theme: Literal["light", "dark", "system"] = "system"
    default_pinned_view_ids: list[str] = Field(default_factory=list)
    # Role → default DashboardLayout (serialised as a plain dict; validated into a real
    # DashboardLayout at the API boundary, never here — avoids the config→models cycle).
    default_dashboards: dict[str, dict[str, Any]] = Field(default_factory=dict)

    # Caps so the config doc stays small + a terminology label can't smuggle a huge
    # blob (it is plain data, but still bounded — #9/#10 discipline).
    _MAX_TERM_KEYS: ClassVar[int] = 200
    _MAX_TERM_LEN: ClassVar[int] = 120
    _MAX_DEFAULT_DASHBOARDS: ClassVar[int] = 32

    @field_validator("default_dashboards")
    @classmethod
    def _bound_default_dashboards(
        cls, v: dict[str, dict[str, Any]]
    ) -> dict[str, dict[str, Any]]:
        """Backstop the org-default dashboard map so a config doc stays small (the API
        layer allowlist-validates the widget shape; this only bounds cardinality)."""
        if not v:
            return {}
        if len(v) > cls._MAX_DEFAULT_DASHBOARDS:
            raise ValueError(
                f"too many default dashboards (max {cls._MAX_DEFAULT_DASHBOARDS})"
            )
        return v

    @field_validator("terminology")
    @classmethod
    def _check_terminology(cls, v: dict[str, str]) -> dict[str, str]:
        if not v:
            return {}
        if len(v) > 200:
            raise ValueError("too many terminology overrides (max 200)")
        out: dict[str, str] = {}
        for key, val in v.items():
            k = str(key).strip()
            sval = str(val)
            if not k:
                continue
            if len(k) > 120 or len(sval) > 120:
                raise ValueError("terminology key/value too long (max 120 characters)")
            out[k] = sval
        return out


class BrandingConfig(BaseModel):
    """Operator-customisable branding/appearance (UI-editable, persisted).

    Powers the org logo + name + accent colour + theme shown across the console
    shell (and the login screen). The logo is stored as a small base64 data URL
    (bounded) so it round-trips through the config store with no asset hosting.
    Non-secret; readable pre-auth so the login screen can show the org's brand."""

    model_config = {"protected_namespaces": ()}

    # Temporary shipped product identity. Technical compatibility names (TLSOC_*
    # environment variables, index prefixes and API namespaces) intentionally stay
    # unchanged; this is the operator-facing brand only.
    org_name: str = "Agentic SOC"
    product_name: str = ""
    logo_data_url: str = ""           # "data:image/png;base64,...." (bounded), or ""
    favicon_data_url: str = ""        # browser-tab icon as a data:image/* URL (bounded), or ""
    accent_color: str = ""            # "#RRGGBB" override for the UI accent, or "" = default
    accent_color2: str = ""           # "#RRGGBB" secondary gradient stop, or "" = default
    theme: Literal["dark", "light", "system"] = "dark"
    # New (all additive, optional, defaulted → back-compatible with older docs):
    login_subtitle: str = ""          # welcome line under the login wordmark, or ""
    footer_text: str = ""             # footer / classification banner line, or ""
    support_url: str = ""             # "Docs & help" / support link target (http/https), or ""
    dark_mode_default: bool = False   # default colour mode for new sessions (no stored pref)
    # --- Round 3 theming (all ADDITIVE + defaulted → older docs load unchanged). ---
    # ``material`` selects the shell density/contrast surface (quiet | command). It is
    # a :class:`app.constants.Material` value carried as a plain str.
    material: Literal["quiet", "command"] = "quiet"
    # ``default_theme`` SUPERSEDES/aliases the legacy ``theme`` + ``dark_mode_default``
    # for new code: it is the org default colour mode a user inherits (a user's
    # ``UserPrefs.theme_mode`` overrides it). The legacy fields are KEPT working — see
    # ``effective_theme()`` / ``effective_dark_default()`` below for the reconciliation.
    default_theme: Literal["dark", "light", "system"] = "dark"
    # ``theme_tokens`` is a small, BOUNDED design-token override map (css-var name →
    # value, e.g. {"--accent": "#3b82f6"}) a later wave applies as runtime CSS vars.
    # Plain data; bounded by the validator below (#9/#10 discipline).
    theme_tokens: dict[str, str] = Field(default_factory=dict)
    # ``presets`` is an operator-curated list of named theme presets the UI offers
    # (each ``{name, material?, default_theme?, theme_tokens?, ...}``), plain data.
    presets: list[dict[str, Any]] = Field(default_factory=list)
    # --- Round 4 login white-label (ALL additive + defaulted → older docs load
    # unchanged). These are BOUNDED PLAIN-TEXT ONLY (NO raw HTML/SVG): the UI renders
    # them as text, and the validator below REJECTS any '<' so no markup can smuggle in
    # (#9). ``login_headline``/``login_body`` are the hero copy; ``login_chips`` are a
    # few short feature bullets; ``login_layout`` picks a login arrangement; and
    # ``login_illustration`` is a KEY from a small curated set (validated), never a URL
    # or inline asset. ---
    login_headline: str = ""          # login hero headline (plain text, bounded)
    login_body: str = ""              # login hero body copy (plain text, bounded)
    login_chips: list[str] = Field(default_factory=list)  # short feature bullets (plain text)
    login_layout: Literal["split", "centered", "full"] = "split"
    login_illustration: str = ""      # a key from _LOGIN_ILLUSTRATIONS ("" = none/default)
    # Max accepted logo/favicon data-URL length (~1MB image). Keeps the config doc small.
    _MAX_LOGO_LEN: int = 1_400_000
    # Caps for the free-text branding strings (rendered as plain text; bound prefs size).
    _MAX_TEXT_LEN: int = 400
    _MAX_URL_LEN: int = 2_000
    # Caps for the theme-token override map (plain data, but bounded — #9/#10).
    _MAX_THEME_TOKENS: ClassVar[int] = 200
    _MAX_THEME_TOKEN_LEN: ClassVar[int] = 200
    # Round-5 W0-A A7 — the server-side MIRROR of the webui allow-list
    # (theme-tokens.ts ALLOWED_TOKENS). Only these `--*` custom properties are
    # persistable; any other key is DROPPED (silently, not raised) so a legacy doc
    # never fails validation but a disallowed/derived token can never be smuggled in.
    # The derived AA companions (`*-foreground`/`*-text`) are deliberately ABSENT so
    # an operator can never break the measured contrast pairing. Keep this in lockstep
    # with theme-tokens.ts ALLOWED_TOKENS.
    _ALLOWED_THEME_TOKENS: ClassVar[frozenset[str]] = frozenset({
        # Core brand + ring
        "--primary", "--ring", "--accent2",
        # Semantic SOC fills are intentionally absent. Each fill is coupled to a
        # measured foreground/text/CVD axis; accepting only the fill lets an org-wide
        # branding payload invalidate every badge, chart and status treatment.
        # Canvas / surface tints (backdrop nudges)
        "--canvas-tint", "--surface-tint",
        # Radius + density scale
        "--radius", "--radius-sm", "--radius-md", "--radius-lg", "--radius-xl", "--density-unit",
        # Display font hook (value further restricted below)
        "--font-display",
        # Material-pack chrome
        "--glass-tint", "--glass-opacity", "--glow-strength", "--grid-opacity",
    })
    # The vetted display-font values (mirror theme-tokens.ts FONT_ALLOWLIST outputs).
    _FONT_ALLOWLIST: ClassVar[dict[str, str]] = {
        "inter": "'Inter Variable', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        "system": "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        "mono": "'JetBrains Mono', SFMono-Regular, Consolas, Menlo, monospace",
        "grotesk": "'Space Grotesk', 'Inter Variable', 'Inter', ui-sans-serif, system-ui, sans-serif",
    }
    _FONT_LEGACY_ALIASES: ClassVar[dict[str, str]] = {
        "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif": "inter",
        "'Space Grotesk', Inter, ui-sans-serif, system-ui, sans-serif": "grotesk",
    }
    # Caps for the Round-4 login white-label copy (plain text, bounded — #9/#10).
    _MAX_LOGIN_HEADLINE_LEN: ClassVar[int] = 120
    _MAX_LOGIN_BODY_LEN: ClassVar[int] = 600
    _MAX_LOGIN_CHIPS: ClassVar[int] = 6
    _MAX_LOGIN_CHIP_LEN: ClassVar[int] = 60
    # The curated set of built-in login-illustration keys (validated). "" == none.
    _LOGIN_ILLUSTRATIONS: ClassVar[tuple[str, ...]] = (
        "", "shield", "radar", "grid", "waves", "aurora", "constellation", "mesh",
    )

    def effective_theme(self) -> str:
        """The org default colour mode, reconciling new + legacy fields. Prefers the
        explicit ``default_theme`` when set to a non-default value, else honours the
        legacy ``dark_mode_default`` / ``theme``. Pure read-only helper (no mutation),
        so adding it can never change a stored value."""
        # ``default_theme`` defaults to "dark"; only treat it as authoritative when the
        # legacy signals don't disagree. Legacy ``dark_mode_default=True`` forces dark.
        if self.dark_mode_default:
            return "dark"
        return self.default_theme or self.theme

    @classmethod
    def _sanitize_token_value(cls, name: str, value: str) -> str | None:
        """Mirror of theme-tokens.ts ``sanitizeTokenValue`` (#9/#10). Rejects any
        value that could escape a single CSS declaration (braces/semicolons/`url(`/
        `expression(`/comment markers/angle-brackets/backslashes/`@`, or > cap length),
        returning None when unsafe. ``--font-display`` is restricted to the vetted
        font enum (key OR a known full stack). Bare HSL/hex/rem values all pass.
        Defence-in-depth: the client never applies a value this rejects, so persisting
        it would be dead + risky."""
        v = value.strip()
        if not v or len(v) > cls._MAX_THEME_TOKEN_LEN:
            return None
        if re.search(r"[{}<>\\;@]", v):
            return None
        if re.search(r"url\s*\(", v, re.IGNORECASE):
            return None
        if re.search(r"expression\s*\(", v, re.IGNORECASE):
            return None
        if "/*" in v or "*/" in v:
            return None
        if name == "--font-display":
            key = v.lower()
            if key in cls._FONT_ALLOWLIST:
                # Keep the stable enum on the wire. The browser expands it to the
                # matching self-hosted stack at the DOM boundary; returning a full
                # stack here made the Settings Select lose its value after reload.
                return key
            for known_key, stack in cls._FONT_ALLOWLIST.items():
                if v == stack:
                    # Canonicalise already-saved full stacks compatibly.
                    return known_key
            if v in cls._FONT_LEGACY_ALIASES:
                return cls._FONT_LEGACY_ALIASES[v]
            return None
        return v

    @field_validator("theme_tokens")
    @classmethod
    def _check_theme_tokens(cls, v: dict[str, str]) -> dict[str, str]:
        # Round-5 W0-A A7: allow-list + sanitize server-side, mirroring the webui
        # (theme-tokens.ts). Unknown keys + unsafe values are DROPPED (not raised) so
        # a legacy doc always loads; gross abuse (too many / over-long) still raises,
        # preserving the prior behaviour. The webui already ignores anything this drops.
        if not v:
            return {}
        if len(v) > cls._MAX_THEME_TOKENS:
            raise ValueError("too many theme tokens (max 200)")
        out: dict[str, str] = {}
        for key, val in v.items():
            k = str(key).strip()
            if not k:
                continue
            k = k if k.startswith("--") else f"--{k}"
            sval = str(val)
            if len(k) > cls._MAX_THEME_TOKEN_LEN or len(sval) > cls._MAX_THEME_TOKEN_LEN:
                raise ValueError("theme token key/value too long (max 200 characters)")
            if k not in cls._ALLOWED_THEME_TOKENS:
                continue  # drop non-allow-listed / derived (*-foreground/*-text) tokens
            safe = cls._sanitize_token_value(k, sval)
            if safe is None:
                continue  # drop unsafe value
            out[k] = safe
        return out

    @field_validator("logo_data_url", "favicon_data_url")
    @classmethod
    def _check_logo(cls, v: str) -> str:
        if not v:
            return v
        if not v.startswith("data:image/"):
            raise ValueError("image must be an empty string or a data:image/* URL")
        if len(v) > 1_400_000:
            raise ValueError("image too large (max ~1MB)")
        # Reject SVG (it can carry script) — mirror the avatar validator's SVG-reject
        # for defense-in-depth, even though the logo/favicon render via <img src>/
        # <link href> (not dangerouslySetInnerHTML). `data:image/svg+xml` AND a bare
        # `data:image/svg` are both refused (#9/#10).
        head = v[:64].lower()
        if head.startswith("data:image/svg"):
            raise ValueError("SVG images are not allowed (they can embed script)")
        # Defense-in-depth magic-sniff for the common base64 raster types: a declared
        # png/jpeg/webp/gif data-URL whose decoded body does not start with the
        # matching magic is rejected (e.g. SVG/markup smuggled under a raster mime).
        # Non-base64 data-URLs and unrecognised image subtypes are left to the prefix
        # + SVG checks above (back-compat — never tightens an already-stored raster).
        import binascii
        import base64

        m = re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$", v, re.DOTALL)
        if m:
            kind, body = m.group(1), m.group(2)
            try:
                raw = base64.b64decode(body, validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ValueError("image base64 body is malformed") from exc
            magic = {
                "png": (b"\x89PNG\r\n\x1a\n",),
                "jpeg": (b"\xff\xd8\xff",),
                "jpg": (b"\xff\xd8\xff",),
                "gif": (b"GIF87a", b"GIF89a"),
            }
            if kind == "webp":
                if not (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
                    raise ValueError("image is not a valid webp")
            elif not any(raw.startswith(p) for p in magic[kind]):
                raise ValueError(f"image is not a valid {kind}")
        return v

    @field_validator("accent_color", "accent_color2")
    @classmethod
    def _check_accent(cls, v: str) -> str:
        if not v:
            return v
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", v):
            raise ValueError("accent colour must be a #RRGGBB hex string or empty")
        return v

    @field_validator("login_subtitle", "footer_text")
    @classmethod
    def _check_text(cls, v: str) -> str:
        if v and len(v) > 400:
            raise ValueError("branding text too long (max 400 characters)")
        return v

    @field_validator("support_url")
    @classmethod
    def _check_support_url(cls, v: str) -> str:
        if not v:
            return v
        if len(v) > 2_000:
            raise ValueError("support_url too long")
        if not re.match(r"^https?://", v):
            raise ValueError("support_url must be an empty string or an http(s) URL")
        return v

    @field_validator("login_headline")
    @classmethod
    def _check_login_headline(cls, v: str) -> str:
        # Plain text only — reject any markup (#9). Bounded length.
        if "<" in v:
            raise ValueError("login_headline must be plain text (no markup / '<')")
        if len(v) > 120:
            raise ValueError("login_headline too long (max 120 characters)")
        return v

    @field_validator("login_body")
    @classmethod
    def _check_login_body(cls, v: str) -> str:
        if "<" in v:
            raise ValueError("login_body must be plain text (no markup / '<')")
        if len(v) > 600:
            raise ValueError("login_body too long (max 600 characters)")
        return v

    @field_validator("login_chips")
    @classmethod
    def _check_login_chips(cls, v: list[str]) -> list[str]:
        if not v:
            return []
        if len(v) > 6:
            raise ValueError("too many login chips (max 6)")
        out: list[str] = []
        for chip in v:
            s = str(chip)
            if "<" in s:
                raise ValueError("login chip must be plain text (no markup / '<')")
            if len(s) > 60:
                raise ValueError("login chip too long (max 60 characters)")
            out.append(s)
        return out

    @field_validator("login_illustration")
    @classmethod
    def _check_login_illustration(cls, v: str) -> str:
        # A KEY from the small curated set only — never a URL / inline asset (#9).
        allowed = ("", "shield", "radar", "grid", "waves", "aurora", "constellation", "mesh")
        if v not in allowed:
            raise ValueError(f"login_illustration must be one of {allowed}")
        return v


class EnrichmentConfig(BaseModel):
    enabled: bool = True
    use_abuseipdb: bool = True
    use_virustotal: bool = True
    use_geoip: bool = True
    cache_ttl_seconds: int = 21600  # 6h — protects tight free-tier limits
    # --- Round 3 multi-provider threat-intel (ALL additive + defaulted). Each toggle
    # enables one enrichment provider; the per-provider API keys live in the SECRET
    # tier (``Secrets``). Defaults are chosen so the suite is USABLE WITH NO NEW KEYS:
    # the KEYLESS providers (shodan_internetdb / ipinfo lite / rdap) default ON; the
    # abuse.ch trio (urlhaus / threatfox / malwarebazaar) defaults ON and runs once
    # its free Auth-Key (``Secrets.abusech_auth_key``) is set (Round 21); every other
    # key-gated provider defaults OFF (the operator opts in after configuring its
    # key). A later wave wires the actual provider clients + the fusion scorer; here
    # these only CARRY the policy. ---
    use_greynoise: bool = False
    use_shodan_internetdb: bool = True     # keyless (InternetDB)
    use_shodan: bool = False
    use_censys: bool = False
    use_binaryedge: bool = False
    use_ipinfo: bool = True                # keyless lite
    use_otx: bool = False
    use_pulsedive: bool = False
    use_spur: bool = False
    use_xforce: bool = False
    use_urlhaus: bool = True               # needs the abuse.ch Auth-Key
    use_threatfox: bool = True             # needs the abuse.ch Auth-Key
    use_malwarebazaar: bool = True         # needs the abuse.ch Auth-Key
    use_urlscan: bool = False
    use_hibp: bool = False
    use_rdap: bool = True                  # keyless
    # Project Honeypot http:BL (key-gated; needs ``Secrets.honeypot_access_key``).
    # Default OFF — the operator opts in after configuring the access key.
    use_honeypot: bool = False
    # --- Round 11 enrichment expansion (ALL additive + defaulted; each toggle
    # enables one provider; keys live in ``Secrets``). Keyless + quota-safe ones
    # default ON; keyless-but-caveated ones (Spamhaus/Cymru need the host's OWN
    # resolver — public resolvers are refused; Robtex/crt.sh can be slow) default
    # OFF; every key-gated provider defaults OFF. ---
    use_circl_hashlookup: bool = True      # keyless (known-good hash lookup)
    use_dshield: bool = True               # keyless (SANS ISC sensor sightings)
    use_onionoo: bool = True               # keyless (Tor relay/exit context)
    use_spamhaus: bool = False             # keyless DNSBL; needs own resolver
    use_cymru_mhr: bool = False            # keyless DNS hash lookup; needs own resolver
    use_robtex: bool = False               # keyless passive-DNS context (slow free tier)
    use_crt_sh: bool = False               # keyless cert-transparency context (slow)
    use_crowdsec: bool = False
    use_google_safebrowsing: bool = False
    use_ipqualityscore: bool = False
    use_ipdata: bool = False
    use_apivoid: bool = False
    use_maltiverse: bool = False
    use_securitytrails: bool = False
    use_criminalip: bool = False
    use_netlas: bool = False
    use_hybrid_analysis: bool = False
    use_metadefender: bool = False
    use_emailrep: bool = False
    # When True, a later wave FUSES the per-provider results into one normalised
    # reputation score (instead of using each provider in isolation). Default OFF.
    fusion_enabled: bool = False


class UnconfirmedPrecedentConfig(BaseModel):
    """Compounding guards for the LOWER-TRUST ``model_unconfirmed`` precedent tier.

    A fully autonomous deployment can never satisfy the analyst-confirmed gate
    (``engine/analyst_outcomes.analyst_confirmed_outcome``): auto-close depends on
    precedent, precedent depends on analyst labels, and analyst labels only exist if
    somebody works a queue the product exists to keep empty.  The escape hatch is a
    SEPARATE, explicitly weaker tier — the agent's own unreviewed closes, labelled as
    such — NOT a loosening of that gate.

    The failure mode this block exists to prevent is the agent's own drift being fed
    back to it as evidence.  No single guard is sufficient, so four independent ones
    compose (every one is individually disable-able, and all of them are inert while
    ``RagConfig.use_unconfirmed_resolved_cases`` is False):

    * ``min_confidence`` — a low-confidence auto-close is exactly the judgement most
      likely to be wrong, and it is the cheapest thing to exclude.  High confidence is
      not accuracy, so this is a floor, never a warrant.
    * ``min_recurrence`` — one auto-close is an anecdote; the same (entity-type, rule
      set, outcome) pattern closed the same way N times is at least a stable, auditable
      regularity.  This is what stops ONE hallucinated close from becoming quotable
      precedent.  Recurrence is counted inside the bounded scan window only.
    * ``max_age_days`` — unconfirmed precedent is a PROVISIONAL belief that decays.  If
      it mattered, an analyst should have confirmed it by now (at which point it is
      promoted to the confirmed tier, which never ages out); if nobody did, the
      environment has probably moved on.  Enforced both at projection and at retrieval,
      so a chunk already in the vector store also goes quiet on schedule.
    * ``max_context_share`` — a hard cap on the FRACTION of a retrieval that may be the
      model's own prior output, so a run can never be dominated by an echo of itself.

    ``rank_penalty`` additionally demotes unconfirmed chunks in the blended ranking, and
    ``max_items`` bounds how much unconfirmed precedent the projection may hold at all.

    None of this touches the deterministic close/escalate decision (#3): precedent is
    retrieved context for the investigator, and it stays UNTRUSTED-fenced (#9).
    """

    # Minimum MODEL confidence on the auto-closed case before it may be precedent.
    min_confidence: float = Field(default=0.8, ge=0.0, le=1.0)
    # How many times the same (entity_type, rule set, outcome) pattern must have been
    # auto-closed the same way before ANY of them is indexed. 1 disables the guard.
    min_recurrence: int = Field(default=3, ge=1, le=1000)
    # Age-out horizon, in days, applied to the case's terminal timestamp.
    max_age_days: int = Field(default=30, ge=1, le=3650)
    # Upper bound on the FRACTION of one retrieval that may be unconfirmed precedent.
    # The effective cap is floor(top_k * max_context_share); 0.0 blocks it entirely.
    max_context_share: float = Field(default=0.34, ge=0.0, le=1.0)
    # Multiplier applied to an unconfirmed chunk's final ranking score. Confirmed
    # precedent additionally OUTRANKS unconfirmed unconditionally (tier invariant).
    rank_penalty: float = Field(default=0.5, ge=0.0, le=1.0)
    # Bound on how many unconfirmed precedents the projection may hold.
    max_items: int = Field(default=50, ge=0, le=1000)


class RagConfig(BaseModel):
    enabled: bool = True
    top_k: int = 4
    # Minimum cosine similarity a retrieved chunk must clear to be returned.
    # Drops weakly-related noise before it reaches a prompt.
    min_score: float = 0.2
    # Round 14 (SPEC §4.10.18, §4.10.19): retired, replaced by ``runbooks.rag_corpus``.
    # Accepted on load (a stored ``false`` maps once onto ``rag_corpus=false``) and
    # kept as a read-only MIRROR of ``runbooks.rag_corpus`` for one release, so code
    # that still reads it sees the new setting. Hidden from Settings.
    use_runbooks: bool = Field(default=True, json_schema_extra={"deprecated_alias": True})
    use_mitre: bool = True
    use_resolved_cases: bool = True
    use_suppression_rules: bool = True
    # Hybrid retrieval (MemPalace-inspired "drawer-floor-first"): the vector search
    # is the floor; survivors that clear ``min_score`` are re-ranked by a convex
    # blend of vector similarity and a dependency-free BM25 lexical score, which
    # sharply improves recall on IOC/log/rule text that embeds as noise. ``min_score``
    # still gates on the raw vector score, so disabling hybrid is exact prior behaviour.
    hybrid: bool = True
    vector_weight: float = 0.6
    bm25_weight: float = 0.4
    hybrid_overfetch: int = 4  # candidate pool = top_k * this, before re-rank
    # Reusable-knowledge loop (Wave 6 / F11): include imported threat-intel documents
    # (source="threat_context") in retrieval so they are injected as a TRUSTED fenced
    # block. ``use_resolved_cases`` (above) controls past-case institutional memory.
    use_threat_context: bool = True
    # --- The LOWER-TRUST precedent tier (default OFF, #10). -------------------------
    # ``use_resolved_cases`` indexes ONLY analyst-confirmed ground truth. A fully
    # autonomous deployment produces none of that, so its precedent corpus is
    # permanently empty. Turning this ON additionally indexes the agent's own
    # auto-closed cases as a DISTINCT ``trust_class="model_unconfirmed"`` tier: never
    # promoted to analyst-confirmed, always outranked by it, bounded by the
    # ``unconfirmed_precedent`` guards below, rendered under a SEPARATE prompt heading
    # that does not claim analyst provenance, and still UNTRUSTED-fenced (#9).
    #
    # Default FALSE so an existing deployment's retrieval is byte-identical (#10). It
    # requires ``use_resolved_cases`` as well — it is a sub-tier of the precedent
    # corpus, not an independent source. It NEVER loosens
    # ``analyst_confirmed_outcome``: the threshold tuner and every other
    # independent-ground-truth consumer see exactly what they saw before.
    use_unconfirmed_resolved_cases: bool = False
    unconfirmed_precedent: UnconfirmedPrecedentConfig = Field(
        default_factory=UnconfirmedPrecedentConfig
    )
    # --- Projection collapse guard -------------------------------------------------
    # The smallest fraction of the PREVIOUS corpus a freshly built projection may hold
    # before the rebuild is treated as FAILED and refused. A projection that shrinks
    # dramatically is not a smaller corpus, it is a broken build: the source of truth
    # is unchanged, so the only thing that can have shrunk is our ability to read or
    # embed it. Refusing keeps the last known-good corpus instead of replacing it with
    # a fraction of itself (or with nothing — a projection reaching ZERO is refused
    # unconditionally, independent of this ratio).
    #
    # 0.5 means "a rebuild may never silently lose half the corpus". Set to 0.0 to
    # disable the ratio guard entirely; the zero-projection guard is NOT tunable, on
    # purpose — an empty corpus is never a legitimate rebuild of a non-empty one.
    #
    # Advisory to projection VALIDATION only. It is never read by
    # ``case_manager.decide()`` (#3) and never changes WHAT is projected — so it is
    # deliberately absent from ``RagService._source_signature()``, where it would
    # force a full (billable) re-embed on every threshold tweak.
    min_projection_retention: float = Field(default=0.5, ge=0.0, le=1.0)


class PersonaConfig(BaseModel):
    """Multi-agent investigator roster (Vigil-inspired). When ``enabled`` the
    cluster is routed to a specialized persona (identity/web/recon/malware/threat-
    intel) deterministically; the generalist is used otherwise. ``overrides`` pins
    a specific persona id for a given rule name (operator control). Disabling this
    reverts to the single generalist investigator — byte-for-byte the old behaviour
    aside from the (empty) persona addendum."""

    enabled: bool = True
    overrides: dict[str, str] = Field(default_factory=dict)  # rule name -> persona id


#: Bumped when the meaning of a stored ``runbooks`` block changes. Version 1 is the
#: Round 14 runbook feature (SPEC §4.10.19); a block without the stamp predates it.
CURRENT_RUNBOOKS_CONFIG_VERSION = 1
#: Inclusive bounds of ``RunbookConfig.review_every_days_default`` (E6), the same as a
#: runbook's own ``review_every_days``.
RUNBOOK_REVIEW_DAYS_MIN = 30
RUNBOOK_REVIEW_DAYS_MAX = 730
RUNBOOK_REVIEW_DAYS_DEFAULT = 180
#: Inclusive bounds and default of ``RunbookConfig.investigator_guidance_max_chars``
#: (Round 17): how many characters of a Published runbook's investigator rendering the
#: investigator may read. The floor is the Round 14 budget
#: (``engine.runbook_model.MAX_RUNBOOK_PROMPT_CHARS``), which the one-shot migration and
#: the built-in library keep; a version over the setting is published for people and
#: never given to the investigator, neither whole nor cut.
RUNBOOK_GUIDANCE_CHARS_MIN = 3_000
RUNBOOK_GUIDANCE_CHARS_MAX = 30_000
RUNBOOK_GUIDANCE_CHARS_DEFAULT = 6_000
#: The boolean switches of :class:`RunbookConfig` and their defaults (D32, D33, D35).
_RUNBOOK_SWITCH_DEFAULTS: dict[str, bool] = {
    "enabled": True,
    "auto_attach": True,
    "fallback": True,
    "investigator_guidance": True,
    "rag_corpus": True,
    "ai_suggest": True,
    "ai_step_drafts": True,
    "require_distinct_approver": False,
    "step_approvals": False,
}


#: Round 17 runbook trials: the inclusive range of every numeric
#: ``runbooks.trial`` field and whether it is a whole number, ``{name: (low, high,
#: is_integer)}``. ``sample_rate`` may also be ``null`` (automatic).
RUNBOOK_TRIAL_RATE_MIN = 0.0005


class RunbookTrialConfig(BaseModel):
    """Runbook trials (Round 17), under ``Preferences.runbooks.trial``.

    A trial runs a version that is in review in a separate investigation beside the
    normal one, on a sample of the new cases it would guide, and compares what Agentic
    SOC would do; people then choose to publish it. Trials are opt-in per version:
    nothing is spent until a publisher starts one. Every separate investigation goes
    through the one gateway on the ``runbook_trial`` usage surface, inside the daily AI
    budget (#6), and never writes the live case or feeds ``decide()`` (#3).

    * ``enabled``: trials may run. Off pauses every trial (no new samples); the
      evidence is kept.
    * ``sample_rate``: ``None`` aims the sample at ``max_cases_per_trial_per_day``
      from yesterday's matched cases (at least 0.0005); a number is a fixed share,
      0.0005 to 1.
    * ``max_cases_per_trial_per_day`` and ``max_shadow_runs_per_day``: the per-trial and
      the global daily caps on separate investigations.
    * ``daily_spend_usd``: the most all trials may spend in a UTC day (the budget's
      day), measured on the ``runbook_trial`` surface.
    * ``budget_headroom``: no separate investigation starts once the day's AI spend
      reaches this share of ``budget.daily_usd`` (or the 30-day spend this share of
      ``budget.monthly_usd``), so live investigations keep the rest. Without a
      ceiling the trial cap still binds.
    * ``max_active_trials``: trials running at once in the deployment.
    * ``target_pairs_default`` and ``min_days_default``: what a new trial aims for
      (a publisher may change them at start); ``max_days`` ends sampling.
    * ``lookup_dry_run``: run the trial version's read-only lookups on sampled cases
      the normal path sent to a person, keeping counts only.
    * ``disagreement_review`` and ``max_disagreement_reviews_per_day``: ask a person,
      blind, to classify a case the normal path closed automatically and the trial
      would not have, within this daily cap (apart from the random review's caps).
    * ``require_trial_before_publish``: an operator version can then be published only
      from a trial (built-ins are unaffected). Off by default so an urgent fix can
      still be published directly.

    Stored values are REPAIRED on load (clamped, a malformed value takes its default),
    never rejected; a live settings WRITE is checked strictly
    (``routes._reject_out_of_range_runbooks``), with :data:`RUNBOOK_TRIAL_BOUNDS`."""

    enabled: bool = Field(default=True, description="Runbook trials may run. Off pauses every trial.")
    sample_rate: float | None = Field(
        default=None, ge=RUNBOOK_TRIAL_RATE_MIN, le=1.0,
        description="The share of matching new cases a trial samples; empty for automatic.",
    )
    max_cases_per_trial_per_day: int = Field(
        default=20, ge=1, le=500,
        description="The most cases one trial investigates separately in a day.",
    )
    max_shadow_runs_per_day: int = Field(
        default=100, ge=1, le=2_000,
        description="The most separate investigations all trials run in a day.",
    )
    daily_spend_usd: float = Field(
        default=1.0, ge=0.01, le=1_000.0,
        description="The most all trials may spend in a day, in US dollars.",
    )
    budget_headroom: float = Field(
        default=0.8, ge=0.1, le=0.9,
        description="Stop trials once the day's AI spend reaches this share of the daily budget.",
    )
    max_active_trials: int = Field(
        default=5, ge=1, le=20, description="The most trials running at once.",
    )
    target_pairs_default: int = Field(
        default=100, ge=30, le=2_000, description="The paired cases a new trial aims for.",
    )
    min_days_default: int = Field(
        default=14, ge=1, le=90, description="The fewest days a new trial runs before a reading.",
    )
    max_days: int = Field(
        default=90, ge=7, le=365, description="Days after which a trial stops sampling.",
    )
    lookup_dry_run: bool = Field(
        default=True, description="Run the trial version's read-only lookups and keep counts only.",
    )
    disagreement_review: bool = Field(
        default=True,
        description="Ask a person to review, blind, a case closed automatically that the trial would not have closed.",
    )
    max_disagreement_reviews_per_day: int = Field(
        default=5, ge=0, le=50, description="The most review requests trials make in a day.",
    )
    require_trial_before_publish: bool = Field(
        default=False, description="Publish an operator runbook version only from a trial.",
    )

    #: ``(low, high, is_integer)`` per numeric field (``sample_rate`` also takes
    #: ``None``); the one table the load repair and the write rejection both read.
    _BOUNDS: ClassVar[dict[str, tuple[float, float, bool]]] = {
        "sample_rate": (RUNBOOK_TRIAL_RATE_MIN, 1.0, False),
        "max_cases_per_trial_per_day": (1, 500, True),
        "max_shadow_runs_per_day": (1, 2_000, True),
        "daily_spend_usd": (0.01, 1_000.0, False),
        "budget_headroom": (0.1, 0.9, False),
        "max_active_trials": (1, 20, True),
        "target_pairs_default": (30, 2_000, True),
        "min_days_default": (1, 90, True),
        "max_days": (7, 365, True),
        "max_disagreement_reviews_per_day": (0, 50, True),
    }
    _SWITCHES: ClassVar[dict[str, bool]] = {
        "enabled": True,
        "lookup_dry_run": True,
        "disagreement_review": True,
        "require_trial_before_publish": False,
    }

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, RunbookTrialConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.runbooks.trial was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        for name, default in cls._SWITCHES.items():
            if name in out:
                out[name] = _remember_repair_bool(out[name], default)
        for name, (lo, hi, integer) in cls._BOUNDS.items():
            if name not in out:
                continue
            raw = out[name]
            if name == "sample_rate" and raw is None:
                continue
            value = _repair_float(raw)
            if value is None:
                repaired: float | int | None = cls.model_fields[name].default
            else:
                clamped = min(max(value, float(lo)), float(hi))
                repaired = int(clamped) if integer else clamped
            if repaired != raw or isinstance(raw, (bool, str)):
                logger.warning(
                    "Preferences.runbooks.trial.%s=%r is invalid or outside %s..%s; repaired to %r",
                    name, raw, lo, hi, repaired,
                )
            out[name] = repaired
        return out


#: The inclusive range of every numeric ``runbooks.trial`` field (Round 17).
RUNBOOK_TRIAL_BOUNDS: dict[str, tuple[float, float, bool]] = dict(RunbookTrialConfig._BOUNDS)

#: Round 21 (R21-RBS): the ways a runbook can be chosen for a case, in the order the Console
#: lists them. ``rules`` is today's matcher and the default (round decision D1).
RUNBOOK_SELECTION_MODES: tuple[str, ...] = ("rules", "scored", "similar", "ai_shortlist")
#: The methods a person may choose (Round 21, SIGNOFF S5, W6 and I104), in
#: ``RUNBOOK_SELECTION_MODES`` order with Rules first and still the default. A method other than
#: Rules is here if and only if it passes every corpus gate (``engine/runbook_selection_eval``)
#: on the second holdout, written by an agent that never saw the code, and on the tune split; a
#: method outside it is built but held back: a stored mode outside this set reads ``rules``
#: (repaired with a warning) and a settings write that asks for it answers 422. Weighted score
#: and AI picks from a shortlist pass every gate there since SIGNOFF I104 (answering W19): G1
#: leaves out a guided must-not pick Rules makes too, the one on RS-057, a rule set after the
#: second holdout was read, against RBS-D25's rule that thresholds are fixed before results are
#: seen. Similar description is held back: it misses its improvement bar there (G10, 93.3%
#: acceptable top 1 against Rules' 56.7% plus 40 points; ``gate.GATES_MISSED_HOLDOUT2``).
RUNBOOK_SELECTION_AVAILABLE_MODES: tuple[str, ...] = ("rules", "scored", "ai_shortlist")
RunbookSelectionMode = Literal["rules", "scored", "similar", "ai_shortlist"]


class RunbookSelectionConfig(BaseModel):
    """How a runbook is chosen for a case (Round 21, R21-RBS SPEC 5.1), under
    ``Preferences.runbooks.selection``.

    * ``mode``: ``rules`` (the Applies when matcher, unchanged, the default), ``scored``
      (Weighted score), ``similar`` (Similar description) or ``ai_shortlist`` (AI picks from a
      shortlist, the one method that may ask a model, on close calls only, through the one
      gateway).
    * ``min_score``: Weighted score's bar for a confident graded pick; half of it is the floor
      of a pick attached for people only.
    * ``similar_min_score`` and ``similar_margin``: Similar description's floor, and how far
      ahead of the runner-up the top runbook must be (the runner-up scores at most
      ``(1 - margin)`` of the top).
    * ``ai_close_calls_only`` and ``ai_shortlist_size``: AI picks asks only when code is not
      confident, among this many runbooks.
    * ``use_source_techniques``: the methods other than Rules read ATT&CK techniques the
      detection's own fields report (counted for less than techniques an operator declares).

    Whatever the method, only Published runbooks are candidates, and a choice that is not
    confident is attached for people only and never guides the investigator. A runbook never
    closes or escalates a case: ``decide()`` reads none of this (#3).

    Stored values are REPAIRED on load (an unknown mode reads ``rules``, numbers are clamped,
    a malformed value takes its default), never rejected; a live settings WRITE is checked
    strictly (``api.runbook_selection_settings``), with :data:`RUNBOOK_SELECTION_BOUNDS`."""

    mode: RunbookSelectionMode = Field(default="rules", description="How a runbook is chosen.")
    min_score: float = Field(
        default=0.40, ge=0.20, le=0.90,
        description="The least weighted score that guides the agent; half of it attaches for people only.",
    )
    similar_min_score: float = Field(
        default=2.5, ge=1.0, le=10.0,
        description="How closely the detection's words must match a runbook's own text.",
    )
    similar_margin: float = Field(
        default=0.40, ge=0.05, le=0.70,
        description="How far ahead of the next runbook the best one must be to guide the agent.",
    )
    ai_close_calls_only: bool = Field(
        default=True, description="Ask the AI only when code is not confident.",
    )
    ai_shortlist_size: int = Field(
        default=3, ge=2, le=5, description="How many runbooks the AI chooses among.",
    )
    use_source_techniques: bool = Field(
        default=True, description="Read ATT&CK technique ids from the detection's own fields.",
    )

    #: ``(low, high, is_integer)`` per numeric field: the one table the load repair and the
    #: write rejection both read.
    _BOUNDS: ClassVar[dict[str, tuple[float, float, bool]]] = {
        "min_score": (0.20, 0.90, False),
        "similar_min_score": (1.0, 10.0, False),
        "similar_margin": (0.05, 0.70, False),
        "ai_shortlist_size": (2, 5, True),
    }
    _SWITCHES: ClassVar[dict[str, bool]] = {
        "ai_close_calls_only": True,
        "use_source_techniques": True,
    }

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, RunbookSelectionConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.runbooks.selection was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        if "mode" in out and out["mode"] not in RUNBOOK_SELECTION_MODES:
            logger.warning(
                "Preferences.runbooks.selection.mode=%r is not a selection method; repaired to 'rules'",
                out["mode"],
            )
            out["mode"] = "rules"
        elif "mode" in out and out["mode"] not in RUNBOOK_SELECTION_AVAILABLE_MODES:
            logger.warning(
                "Preferences.runbooks.selection.mode=%r is not available in this release; repaired to 'rules'",
                out["mode"],
            )
            out["mode"] = "rules"
        for name, default in cls._SWITCHES.items():
            if name in out:
                out[name] = _remember_repair_bool(out[name], default)
        for name, (lo, hi, integer) in cls._BOUNDS.items():
            if name not in out:
                continue
            raw = out[name]
            value = _repair_float(raw)
            if value is None:
                repaired: float | int = cls.model_fields[name].default
            else:
                clamped = min(max(value, float(lo)), float(hi))
                repaired = int(clamped) if integer else clamped
            if repaired != raw or isinstance(raw, (bool, str)):
                logger.warning(
                    "Preferences.runbooks.selection.%s=%r is invalid or outside %s..%s; repaired to %r",
                    name, raw, lo, hi, repaired,
                )
            out[name] = repaired
        return out


#: The inclusive range of every numeric ``runbooks.selection`` field (Round 21).
RUNBOOK_SELECTION_BOUNDS: dict[str, tuple[float, float, bool]] = dict(RunbookSelectionConfig._BOUNDS)


class RunbookConfig(BaseModel):
    """The one Runbooks feature (Round 14 SPEC §4.10.19), under ``Preferences.runbooks``.
    It replaces the retired procedure section and the old reference-runbook switch.

    * ``enabled``: the feature (library, runs, guidance). Never derived from an old key.
    * ``auto_attach``: attach the matching runbook to cases that need a person (D32).
    * ``fallback``: attach Generic incident when nothing else matches (D33).
    * ``investigator_guidance``: feed the Published runbook that specifically matches
      (tier 1 or higher) to the investigator as trusted, advisory guidance (#9). The
      Generic incident fallback is never fed: it is a checklist for people. Guidance
      can change the verdict the model returns, never ``decide()``.
    * ``rag_corpus``: index Published runbooks for retrieval.
    * ``ai_suggest`` / ``ai_step_drafts``: offer "Suggest a runbook" and "Draft note"
      as clicks; each is one gateway call, ledgered and budget-gated (#6).
    * ``require_distinct_approver``: the publisher must differ from the author (D35).
    * ``step_approvals``: honour a step's ``approval_role`` (D35).
    * ``review_every_days_default``: the review cadence of a new operator runbook
      (E6), 30 to 730 days.
    * ``investigator_guidance_max_chars``: how many characters of a Published runbook's
      investigator rendering the investigator may read (Round 17), 3,000 to 30,000,
      default 6,000. A version over it is published for people and never given to the
      investigator (``over_budget``); the editor's meter and the library say so. The
      one-shot migration and the built-ins keep the 3,000 floor.
    * ``runbooks_config_version``: the migration marker of the retired keys.
    * ``trial``: runbook trials (Round 17, :class:`RunbookTrialConfig`).
    * ``selection``: how a runbook is chosen (Round 21, :class:`RunbookSelectionConfig`).

    Retired keys are accepted on load and mapped ONCE by meaning, never by name
    (:func:`_map_retired_runbook_keys`). A runbook, a run and these switches never
    feed ``case_manager.decide()`` or ``AutoClosePolicy`` (#3).

    :meth:`_repair` repairs, never rejects, a stored value (a malformed switch takes
    its default, an out-of-range cadence is clamped): both preference loaders answer
    any validation error with a full default ``Preferences()``, which would also reset
    the close policy, the rule catalog and the sources (the ``_clamp_caps`` rule)."""

    enabled: bool = True
    auto_attach: bool = True
    fallback: bool = True
    investigator_guidance: bool = True
    rag_corpus: bool = True
    ai_suggest: bool = True
    ai_step_drafts: bool = True
    require_distinct_approver: bool = False
    step_approvals: bool = False
    review_every_days_default: int = Field(
        default=RUNBOOK_REVIEW_DAYS_DEFAULT,
        ge=RUNBOOK_REVIEW_DAYS_MIN,
        le=RUNBOOK_REVIEW_DAYS_MAX,
    )
    investigator_guidance_max_chars: int = Field(
        default=RUNBOOK_GUIDANCE_CHARS_DEFAULT,
        ge=RUNBOOK_GUIDANCE_CHARS_MIN,
        le=RUNBOOK_GUIDANCE_CHARS_MAX,
    )
    runbooks_config_version: int = Field(default=CURRENT_RUNBOOKS_CONFIG_VERSION, ge=0)
    #: Round 17 runbook trials (:class:`RunbookTrialConfig`), repaired on load.
    trial: RunbookTrialConfig = Field(default_factory=lambda: RunbookTrialConfig())
    #: Round 21 (R21-RBS): how a runbook is chosen (:class:`RunbookSelectionConfig`),
    #: repaired on load; Rules unless an operator chooses another method.
    selection: RunbookSelectionConfig = Field(default_factory=lambda: RunbookSelectionConfig())

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        """Repair a stored block: a switch that is not a boolean (or a common
        spelling of one) takes its default; the cadence is clamped into 30 to 730
        days and the investigator guidance limit into 3,000 to 30,000 characters (each
        its default when it is not a number); a malformed version reads as 0. Never
        raises. A settings WRITE is checked before this repair runs: an out-of-range
        guidance limit in a request body answers 422
        (``api.routes._reject_out_of_range_runbooks``)."""
        if not isinstance(data, dict):
            return data
        out = dict(data)
        for name, default in _RUNBOOK_SWITCH_DEFAULTS.items():
            if name in out:
                out[name] = _remember_repair_bool(out[name], default)
        if "review_every_days_default" in out:
            days = _remember_repair_int(out["review_every_days_default"])
            out["review_every_days_default"] = (
                RUNBOOK_REVIEW_DAYS_DEFAULT if days is None
                else max(RUNBOOK_REVIEW_DAYS_MIN, min(RUNBOOK_REVIEW_DAYS_MAX, days))
            )
        if "investigator_guidance_max_chars" in out:
            chars = _remember_repair_int(out["investigator_guidance_max_chars"])
            repaired = (
                RUNBOOK_GUIDANCE_CHARS_DEFAULT if chars is None
                else max(RUNBOOK_GUIDANCE_CHARS_MIN, min(RUNBOOK_GUIDANCE_CHARS_MAX, chars))
            )
            if repaired != out["investigator_guidance_max_chars"]:
                logger.warning(
                    "Preferences.runbooks.investigator_guidance_max_chars=%r is invalid or outside "
                    "%s..%s; repaired to %r", out["investigator_guidance_max_chars"],
                    RUNBOOK_GUIDANCE_CHARS_MIN, RUNBOOK_GUIDANCE_CHARS_MAX, repaired,
                )
            out["investigator_guidance_max_chars"] = repaired
        if "runbooks_config_version" in out:
            version = _remember_repair_int(out["runbooks_config_version"])
            out["runbooks_config_version"] = max(0, version) if version is not None else 0
        return out


def runbook_guidance_budget(prefs: Any) -> int:
    """The investigator guidance limit in force (``runbooks.investigator_guidance_max_chars``,
    Round 17), read at run time from ``prefs`` (a ``Preferences``, its ``runbooks``
    block, or ``None``) and kept within 3,000 to 30,000; the default when nothing says."""
    block = getattr(prefs, "runbooks", prefs)
    raw = getattr(block, "investigator_guidance_max_chars", None)
    value = _remember_repair_int(raw) if raw is not None else None
    if value is None:
        return RUNBOOK_GUIDANCE_CHARS_DEFAULT
    return max(RUNBOOK_GUIDANCE_CHARS_MIN, min(RUNBOOK_GUIDANCE_CHARS_MAX, value))


def _stored_bool(value: Any) -> bool | None:
    """A stored retired switch as a bool, or ``None`` when it is absent/unreadable."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        text = value.strip().lower()
        if text in ("true", "1", "yes", "on"):
            return True
        if text in ("false", "0", "no", "off"):
            return False
    if isinstance(value, int):
        return bool(value)
    return None


def _section_value(section: Any, key: str) -> Any:
    """``section[key]`` for a stored dict or ``section.key`` for a model (else None)."""
    if isinstance(section, Mapping):
        return section.get(key)
    if isinstance(section, BaseModel):
        return getattr(section, key, None)
    return None


#: The keys only the Round 14 :class:`RunbookConfig` has. A ``runbooks`` block that
#: names any of them is written in the current vocabulary, stamped or not (the old
#: block had only ``enabled``).
_RUNBOOK_CURRENT_ONLY_KEYS: frozenset[str] = frozenset(
    set(_RUNBOOK_SWITCH_DEFAULTS) - {"enabled"}
    | {"review_every_days_default", "investigator_guidance_max_chars", "trial", "selection"}
)

#: The retired settings keys and the successor each one now mirrors (SPEC §4.10.19):
#: ``(section, key)`` of the retired key -> ``runbooks.<successor>``.
RETIRED_RUNBOOK_WRITE_KEYS: dict[tuple[str, str], str] = {
    ("rag", "use_runbooks"): "rag_corpus",
    ("playbooks", "enabled"): "investigator_guidance",
}


def map_retired_runbook_writes(body: Any, current: "Preferences | None" = None) -> Any:
    """A settings write body with each CHANGED retired runbook key carried onto its
    successor (SPEC §4.10.19). Pure: returns a new body, never mutates ``body``.

    ``rag.use_runbooks`` and ``playbooks.enabled`` are read-only mirrors of
    ``runbooks.rag_corpus`` and ``runbooks.investigator_guidance`` (validation
    rewrites them), so a write that changed only the retired key would answer 200 and
    change nothing. A settings route calls this before its deep merge: a retired key
    the body sets to a value other than ``current``'s (the stored mirror) is copied to
    its successor, unless the body also names the successor (the successor wins). A
    body that only echoes the stored value (a client resending a whole section) maps
    nothing. Without ``current`` every retired key the body names is carried."""
    if not isinstance(body, Mapping):
        return body
    out: dict[str, Any] = dict(body)
    successors: dict[str, bool] = {}
    for (section, key), successor in RETIRED_RUNBOOK_WRITE_KEYS.items():
        block = body.get(section)
        if not isinstance(block, Mapping) or key not in block:
            continue
        value = _stored_bool(block.get(key))
        if value is None:
            continue
        if current is not None:
            stored = _stored_bool(_section_value(getattr(current, section, None), key))
            if stored is not None and stored == value:
                continue
        successors[successor] = value
    if not successors:
        return out
    runbooks = body.get("runbooks")
    block_out: dict[str, Any] = dict(runbooks) if isinstance(runbooks, Mapping) else {}
    for successor, value in successors.items():
        block_out.setdefault(successor, value)
    out["runbooks"] = block_out
    return out


def _map_retired_runbook_keys(data: dict[str, Any]) -> dict[str, Any]:
    """The one-time mapping of the retired runbook keys (SPEC §4.10.19), on a copy.

    A ``runbooks`` block stamped with ``runbooks_config_version`` >= 1 is current and
    left alone, so an operator's later choice is never re-decided. So is an unstamped
    block that names a key only the current :class:`RunbookConfig` has (a block code,
    an import or Demo built in the new vocabulary): it is stamped, never remapped, so
    its ``enabled`` keeps its new meaning. Otherwise (no block, or a block from before
    Round 14, which held only ``enabled``) the retired keys map BY MEANING:

    * ``playbooks.enabled=false`` → ``investigator_guidance=false`` (it switched off
      the procedure in the investigator prompt);
    * ``runbooks.enabled=false`` (the OLD meaning: stop reference-runbook retrieval)
      → ``rag_corpus=false``; the new ``enabled`` is never derived from an old key and
      stays true;
    * ``rag.use_runbooks=false`` → ``rag_corpus=false``.

    An explicit stored ``false`` is preserved (the Round 10 opt-out rule); an old
    ``true`` maps to nothing (the new defaults are on). Every other key of an old
    block is kept, and the block is stamped so this never runs twice."""
    raw_block = data.get("runbooks")
    if isinstance(raw_block, RunbookConfig):
        return data  # a constructed current block
    if isinstance(raw_block, Mapping):
        version = _remember_repair_int(raw_block.get("runbooks_config_version"))
        if version is not None and version >= CURRENT_RUNBOOKS_CONFIG_VERSION:
            return data
        if _RUNBOOK_CURRENT_ONLY_KEYS.intersection(raw_block):
            out = dict(data)
            out["runbooks"] = {**raw_block, "runbooks_config_version": CURRENT_RUNBOOKS_CONFIG_VERSION}
            return out
        block: dict[str, Any] = dict(raw_block)
        old_enabled = _stored_bool(block.pop("enabled", None))
    elif raw_block is None:
        block = {}
        old_enabled = None
    else:
        return data  # malformed: normal validation reports it
    guidance = _stored_bool(_section_value(data.get("playbooks"), "enabled"))
    use_runbooks = _stored_bool(_section_value(data.get("rag"), "use_runbooks"))
    if guidance is False:
        block["investigator_guidance"] = False
    if old_enabled is False or use_runbooks is False:
        block["rag_corpus"] = False
    block["enabled"] = True
    block["runbooks_config_version"] = CURRENT_RUNBOOKS_CONFIG_VERSION
    out = dict(data)
    out["runbooks"] = block
    return out


class ThreatContextConfig(BaseModel):
    """Threat-context case panel (Wave 6 / F11).

    Assembles a read-only, fail-open context object for a case (IOC reputation,
    MITRE techniques, related cases, asset context, evidence). All ADVISORY — it
    never touches the deterministic decision. ``mitre_enabled`` toggles the bundled
    MITRE technique lookup; ``reuse_resolved_cases`` toggles surfacing prior
    resolved cases as related context; ``ioc_malicious_threshold`` is the 0..100
    reputation score at/above which an IOC is shown as malicious in the panel."""

    enabled: bool = True
    mitre_enabled: bool = True
    reuse_resolved_cases: bool = True
    ioc_malicious_threshold: int = Field(default=50, ge=0, le=100)


class CaseAutomationRule(BaseModel):
    """One post-decision threshold-automation rule (Wave 6 / F10).

    RENAMED in Round 4 from ``AutomationRule`` → ``CaseAutomationRule`` to free the
    ``AutomationRule`` name for a future unified rule shape; a module-level
    ``AutomationRule = CaseAutomationRule`` alias (below ``ThresholdAutomationConfig``)
    keeps every existing import + the stored ``threshold_automation`` config
    round-tripping BYTE-IDENTICALLY (the wire key and ALL field names are unchanged).

    Evaluated AFTER the deterministic ``case_manager.decide()`` + save. A rule
    MATCHES a case when ALL of its present (non-empty) ``conditions`` hold, and
    fires its single ``action``. The action is ADVISORY/SAFE
    (``tag``/``recommend``/``notify``/``run_playbook``) — applied directly + audited
    — OR ``request_approval``, which creates a HITL ``Proposal`` (the existing
    proposer/approve path is the only live-write route). It can NEVER set
    ``case.status``/``disposition`` (#3). ``priority`` orders evaluation (lower =
    earlier); ``conditions`` keys are matched leniently (an absent key never
    constrains). ``payload`` carries action-specific data (e.g. the tag text, the
    recommendation, the channel id, the ``playbook_id`` to run)."""

    id: str
    # Optional operator-facing DISPLAY name, independent of the (immutable) ``id`` so a
    # rule can be renamed after creation (G6 R5, #F25). ADDITIVE + defaulted "" → a
    # stored rule predating it deserialises byte-identically and the UI falls back to
    # ``id`` when blank. Plain, attacker-uninfluenced operator text → rendered escaped
    # (#9); it never feeds the matcher or ``decide()`` (#3).
    name: str = ""
    enabled: bool = True
    priority: int = 100
    # Conditions (all-of; an absent/empty key does not constrain):
    #   verdict (FALSE_POSITIVE|TRUE_POSITIVE|NEEDS_HUMAN), min_risk (0..100),
    #   min_severity (0..100, the case risk_score), status (a CaseStatus value),
    #   source_id, rule_name (matched against the case's rule_ids), entity_type.
    conditions: dict[str, Any] = Field(default_factory=dict)
    action: Literal["tag", "recommend", "notify", "run_playbook", "request_approval"] = "tag"
    payload: dict[str, Any] = Field(default_factory=dict)


class ThresholdAutomationConfig(BaseModel):
    """Threshold-automation policy (Wave 6 / F10). The ENGINE defaults ON (Autopilot
    overhaul) but ``rules`` defaults EMPTY, so out of the box it is a byte-identical
    NO-OP (``evaluate`` returns ``[]`` with no rule to match) — enabling the engine is
    free and costs nothing until an operator ships a rule. When ``enabled`` and a rule
    matches, it is evaluated (priority order) AFTER the deterministic decision + save
    and may TAG / RECOMMEND / NOTIFY / QUEUE a playbook re-investigation / request HITL
    approval — NEVER set the case status or close a case (#3). We ship NO default
    cost-bearing rules: ``run_playbook``/``notify`` rules stay an explicit opt-in."""

    enabled: bool = True
    rules: list[CaseAutomationRule] = Field(default_factory=list)


# Back-compat alias: the class was renamed ``AutomationRule`` → ``CaseAutomationRule``
# in Round 4 (freeing the ``AutomationRule`` name for a future unified rule). Every
# existing import (``from app.config import AutomationRule``) + the approve/reject
# branch in ``api/routes.py`` + the stored ``threshold_automation`` config keep working
# UNCHANGED through this alias — the wire key and all field names are byte-identical.
AutomationRule = CaseAutomationRule


class TraceConfig(BaseModel):
    """Agent-pipeline trace surfacing (C3-3). ``include_prompts`` lets an operator
    hide raw prompt excerpts (which carry fenced untrusted log data) from the
    case-detail trace timeline."""

    include_prompts: bool = True


# --------------------------------------------------------------------------- #
# Round 3 — SLA / priority / budget / realtime config blocks. ALL additive +
# defaulted so an existing stored config loads unchanged. ⚠ NON-NEGOTIABLE #3:
# NONE of these feeds ``engine/case_manager.decide()`` — they drive PRESENTATION,
# REPORTING, COST-GOVERNANCE and live-update plumbing only; the deterministic close/
# escalate decision stays a pure fn of verdict/confidence/risk_score/policy.
# --------------------------------------------------------------------------- #
class SlaTarget(BaseModel):
    """One SLA tier's response + resolution time targets (minutes). Advisory only —
    used to surface "at risk / breached" badges + MTTR reporting, never to gate the
    deterministic decision (#3)."""

    response_minutes: int = Field(default=60, ge=0)
    resolve_minutes: int = Field(default=1440, ge=0)


class SlaPolicy(BaseModel):
    """Per-priority SLA response/resolution targets (Round 3). Defaults ON (Autopilot
    overhaul) — pure advisory badges/reporting from sane, descending P1..P4 targets, so
    every tenant gets SLA aging + attainment out of the box. ADVISORY: SLA timers/badges
    are presentation; they never touch ``decide()`` (#3). The at-risk/breached state is
    derived from a case's lifecycle timestamps
    (``detected_at``/``acknowledged_at``/``first_response_at``) against these targets."""

    enabled: bool = True
    targets: dict[str, SlaTarget] = Field(
        default_factory=lambda: {
            "P1": SlaTarget(response_minutes=15, resolve_minutes=240),
            "P2": SlaTarget(response_minutes=30, resolve_minutes=480),
            "P3": SlaTarget(response_minutes=120, resolve_minutes=1440),
            "P4": SlaTarget(response_minutes=480, resolve_minutes=4320),
        }
    )
    # Optional business-hours window for SLA clocks (a later wave may honour it). When
    # ``business_hours_only`` is False the clock runs 24x7 (the default).
    business_hours_only: bool = False
    timezone: str = "UTC"


class PriorityMatrix(BaseModel):
    """Impact × Urgency → Priority (P1..P4) mapping (Round 3, ITIL-style). Default is
    the standard ITIL 3×3 grid. ADVISORY: a later wave derives ``Case.priority_level``
    from ``impact_band`` × ``urgency_band`` via this matrix; it NEVER changes the
    verdict or the deterministic decision (#3). ``levels`` lists the band labels (high
    → low) so the UI can render the grid; ``matrix`` maps ``"{impact}/{urgency}"`` →
    a P-level, with ``default_priority`` as the fallback for any unmapped pair.

    Defaults ON (Autopilot overhaul): the standard ITIL grid is a good OOTB default and
    pairs with :class:`SlaPolicy` (SLA tiers key off the P-level). Advisory only (#3)."""

    enabled: bool = True
    levels: list[str] = Field(default_factory=lambda: ["high", "medium", "low"])
    default_priority: str = "P3"
    matrix: dict[str, str] = Field(
        default_factory=lambda: {
            "high/high": "P1", "high/medium": "P2", "high/low": "P3",
            "medium/high": "P2", "medium/medium": "P3", "medium/low": "P4",
            "low/high": "P3", "low/medium": "P4", "low/low": "P4",
        }
    )


class BudgetConfig(BaseModel):
    """LLM cost-budget ceiling (Round 3 cost governance). When ``enabled`` the gate
    compares rolling
    spend (from the existing usage/cost ledger) against ``daily_usd``/``monthly_usd``;
    at ``soft_warn_pct`` of a ceiling it WARNS, and ``on_exceed`` decides whether
    crossing a ceiling merely warns or BLOCKS further LLM spend. NOTE: a budget block
    affects whether an investigation RUNS — it never alters the close/escalate decision
    of a case that DID run (#3).

    Defaults ON as the Autopilot spend BACKSTOP: ``enabled=True`` + a bounded
    ``daily_usd=10`` (industry-grounded balanced default; ~20-40 Opus investigations —
    see ``STANDARDS.md``) + ``soft_warn_pct=0.8`` + **``on_exceed='block'``**. A block
    happens before the provider call and routes the case to NEEDS_HUMAN; it never closes
    or discards the case (#3/#4). This is the backstop that keeps "read everything by
    default" from becoming "spend everything." An operator can raise ``daily_usd``,
    disable it, or explicitly choose warning-only mode. The ``autopilot_profile`` dial scales
    ``daily_usd`` (conservative $5 / balanced $10 / aggressive $50)."""

    enabled: bool = True
    daily_usd: float | None = 10.0
    monthly_usd: float | None = None
    soft_warn_pct: float = Field(default=0.8, ge=0.0, le=1.0)
    # Round 19 (EVR, D15): investigations of event clusters stop once the AI spend (chat excluded,
    # alert spend included) reaches this share of ``daily_usd`` (and of ``monthly_usd`` when set),
    # so alerts keep the rest. Applies in ``warn`` mode too. 1.0 turns the share off; 0.0 stops
    # them. Routing only (#3). Repaired on load (``Preferences._events_routing_on_load``).
    events_share: float = Field(default=0.6, ge=0.0, le=1.0)
    on_exceed: Literal["warn", "block"] = "block"


class EventsRoutingConfig(BaseModel):
    """How a cluster from a feed declared as Events reaches a paid investigation (Round 19 EVR, D13).

    Routing only: never read by ``decide()``, never changes ``compute_risk`` (#3). ``signal``: forward
    on a signal (``engine/events_routing.py``). ``volume``: the Round 10 gate. Alerts-role clusters
    and records whose feed declares no role are never affected. Every field is repaired on load
    (``Preferences._events_routing_on_load``) and a settings write out of range answers 422
    (``api/events_routing_settings.py``)."""

    mode: Literal["signal", "volume"] = "signal"
    severity_signal: Literal["high", "critical", "off"] = "high"
    mitre_rule_signal: bool = True
    asset_criticality_min: int = Field(default=70, ge=1, le=100)
    asset_cooldown_hours: int = Field(default=24, ge=0, le=168)
    attach_save_seconds: int = Field(default=120, ge=30, le=3600)
    # Set by the load migration; cleared when an admin saves ``mode`` explicitly (C34).
    changed_on_upgrade: bool = False


#: Round 19 (EVR): the repair bounds of the numeric ``events_routing`` fields, read by the load
#: repair and the 422 check so the two never drift: ``key -> (minimum, maximum, default)``.
EVENTS_ROUTING_INT_BOUNDS: dict[str, tuple[int, int, int]] = {
    "asset_criticality_min": (1, 100, 70),
    "asset_cooldown_hours": (0, 168, 24),
    "attach_save_seconds": (30, 3600, 120),
}


def _stored_feed_declares_events(source: Any) -> bool:
    """Round 19 (EVR, 4.2): whether one stored source dict declares an Events role explicitly: an
    enabled feed entry that is a dict with ``"role": "events"``, or a push source whose
    ``config.role`` is ``events``. Pure over the raw stored document (the load migration)."""
    if not isinstance(source, dict) or source.get("enabled", True) is False:
        return False
    cfg = source.get("config")
    if not isinstance(cfg, dict):
        return False
    mode = str(source.get("ingest_mode") or "pull").strip().lower()
    if mode != "pull" and str(cfg.get("role") or "").strip().lower() == "events":
        return True
    patterns = cfg.get("index_patterns")
    if not isinstance(patterns, list):
        return False
    for entry in patterns:
        if not isinstance(entry, dict) or entry.get("enabled", True) is False:
            continue
        if str(entry.get("role") or "").strip().lower() == "events":
            return True
    return False


_DOMAIN_SUFFIX_RE = re.compile(r"^(?=.{1,253}$)[a-z0-9_](?:[a-z0-9_-]{0,62})(?:\.[a-z0-9_](?:[a-z0-9_-]{0,62}))*$")

# --- Chat limits migration (Round 12 SPEC D1/D6; Round 14 SPEC §4.2.2). ------------- #
# Bumped when stored chat configurations must adopt a new limits posture exactly once
# (the ``autopilot_config_version`` pattern, held inside the chat block). Each version
# is one step; a stored block runs every step above its own version, in order, so a
# block from any earlier release lands on the current defaults (see
# :func:`_migrate_chat_limits`).
#   1. Round 12: ``limits_mode`` decided; stall timeout and concurrency raised.
#   2. Round 14: the "Timeouts and capacity" defaults tripled.
CURRENT_CHAT_LIMITS_VERSION = 2
# Round 20 (LOGS-D2): the investigator log access migration marker. 0 in 0.2.1, so nothing
# moves: v2 is opt-in. A later release that makes v2 the default sets it to 1 (and the model
# default to ``"v2"``), and a stored ``mode: "v1"`` then moves to ``"v2"`` once
# (:meth:`InvestigatorLogsConfig._repair`).
CURRENT_INVESTIGATOR_LOGS_VERSION = 0
# The per-question limit knobs and the values they shipped with before Round 12. A
# stored configuration that still holds every one of them (or omits them) never chose
# a limit, so it adopts ``unlimited``; one that changed any of them keeps ``bounded``
# with its values.
_CHAT_LIMIT_KNOB_DEFAULTS: dict[str, int] = {
    "max_model_calls": 5,
    "max_tool_calls": 10,
    "turn_timeout_s": 90,
    "turn_token_ceiling": 60_000,
    "final_reserve_tokens": 12_000,
    "observation_chars": 6_000,
    "final_max_tokens": 4_000,
}
# Defaults that changed in Round 12: a stored value equal to the old default is the old
# default, not a choice, so it moves to the new one. The stall timeout moves only for
# configurations that become ``unlimited`` (``bounded`` keeps today's behaviour).
_CHAT_CHANGED_DEFAULTS: dict[str, tuple[int, int]] = {
    "model_step_timeout_s": (30, 300),
    "max_concurrent_turns_per_user": (2, 4),
    "max_concurrent_turns_global": (8, 16),
}
# Version 2 (Round 14, ask 5): every "Timeouts and capacity" default tripled. A stored
# value equal to the Round 12 default moves to the tripled one, in both limits modes
# (Round 14 D18); any other value is an administrator's choice and stays. Pinned against
# the field defaults by ``test_chat_limits_migration.py``.
_CHAT_TRIPLED_DEFAULTS: dict[str, tuple[int, int]] = {
    "max_parallel": (4, 12),
    "tool_timeout_s": (15, 45),
    "model_step_timeout_s": (300, 900),
    "max_concurrent_turns_per_user": (4, 12),
    "max_concurrent_turns_global": (16, 48),
}
# Keys every full ``ChatAgentConfig`` dump carries (a persisted block) but a small
# programmatic construction does not: the changed-defaults moves apply to persisted
# blocks only, so ``ChatAgentConfig(model_step_timeout_s=30)`` keeps its 30.
_CHAT_PERSISTED_MARKERS = ("max_indicator_lookups_per_conversation", "internal_domains", "allow_email_lookup")


def _repair_chat_cap(raw: Any) -> float | None:
    """``chat_daily_cap_usd`` repaired: a positive finite number, else ``None`` (off)."""
    if raw is None or isinstance(raw, bool):
        return None
    try:
        value = float(raw.strip()) if isinstance(raw, str) else float(raw)
    except (TypeError, ValueError, OverflowError):
        return None
    return value if math.isfinite(value) and value > 0 else None


def _is_persisted_chat_block(out: Mapping[str, Any]) -> bool:
    """True for a full stored dump (see :data:`_CHAT_PERSISTED_MARKERS`)."""
    return all(key in out for key in _CHAT_PERSISTED_MARKERS)


def _move_old_defaults(out: dict[str, Any], moves: Mapping[str, tuple[int, int]],
                       *, skip: frozenset[str] = frozenset()) -> frozenset[str]:
    """Move each knob still holding exactly its old shipped default to the new one, and
    return the knobs that hold an operator's choice instead.

    A stored value that is not exactly the old default (another number, a type the
    repair already normalised) is a choice: it is never touched, and the caller keeps it
    out of every later step, so a value chosen under one release's defaults is not
    mistaken for a later release's default. A knob in ``skip`` is never moved; it is
    reported as a choice only when it differs from the old default."""
    chosen: set[str] = set()
    for name, (old, new) in moves.items():
        if name not in out:
            continue
        value = out[name]
        if not (isinstance(value, int) and not isinstance(value, bool) and value == old):
            chosen.add(name)
        elif name not in skip:
            out[name] = new
    return frozenset(chosen)


def _migrate_chat_limits_v1(out: dict[str, Any], chosen: frozenset[str]) -> frozenset[str]:
    """Version 1 (Round 12 SPEC D1/D6): decide ``limits_mode`` and raise the stall
    timeout and concurrency defaults.

    An explicit ``limits_mode`` is kept; without one the block becomes ``bounded`` when
    any limit knob differs from its shipped default and ``unlimited`` otherwise. Old
    defaults of the changed knobs move to the new ones (persisted blocks only); a
    ``bounded`` block keeps its stall timeout, as Round 12 shipped. Returns the knobs
    that hold an operator's choice (see :func:`_move_old_defaults`)."""
    mode = out.get("limits_mode")
    if mode not in ("unlimited", "bounded"):
        changed = [name for name, default in _CHAT_LIMIT_KNOB_DEFAULTS.items()
                   if name in out and out[name] != default]
        mode = "bounded" if changed else "unlimited"
        out["limits_mode"] = mode
    if not _is_persisted_chat_block(out):
        return frozenset()
    skip = chosen | {"model_step_timeout_s"} if mode == "bounded" else chosen
    return _move_old_defaults(out, _CHAT_CHANGED_DEFAULTS, skip=skip)


def _migrate_chat_limits_v2(out: dict[str, Any], chosen: frozenset[str]) -> frozenset[str]:
    """Version 2 (Round 14 SPEC §4.2.2): the tripled "Timeouts and capacity" defaults.
    Persisted blocks only, in both limits modes (D18: a ``bounded`` call is still cut
    at the question's remaining time, so a longer stall timeout never lengthens it).
    A knob an earlier step found chosen stays, even when its value happens to equal a
    Round 12 default (a pre-Round-12 block that chose 4 questions per user keeps 4)."""
    if not _is_persisted_chat_block(out):
        return frozenset()
    return _move_old_defaults(out, _CHAT_TRIPLED_DEFAULTS, skip=chosen)


# One migration step: it moves old defaults in place, never moves a knob in ``chosen``,
# and returns the knobs it found chosen.
_ChatLimitsStep = Callable[[dict[str, Any], frozenset[str]], frozenset[str]]
# The migration steps, in order: ``(version, step)``. A stored block runs every step
# whose version is above its own marker, then is stamped with the last one.
_CHAT_LIMITS_STEPS: tuple[tuple[int, _ChatLimitsStep], ...] = (
    (1, _migrate_chat_limits_v1),
    (2, _migrate_chat_limits_v2),
)


def _migrate_chat_limits(out: dict[str, Any]) -> dict[str, Any]:
    """The staged chat limits migration on an already-repaired block.

    A block at :data:`CURRENT_CHAT_LIMITS_VERSION` is left alone (an operator's later
    choice is never re-decided). Otherwise every step above the stored marker runs in
    order (an absent marker is a block from before Round 12, version 0), so a
    pre-Round-12 block chains through both: 30 s / 2 / 8 becomes 300 / 4 / 16 in step 1
    and 900 / 12 / 48 in step 2. A value the first step to judge a knob finds chosen
    (it differs from that release's default) is kept by every later step, so a
    pre-Round-12 choice of 4 questions per user is not mistaken for the Round 12
    default. The marker is then stamped. Never raises.

    Known limitation (documented): an administrator who deliberately chose exactly the
    default of the release the block was stored by cannot be told apart from it and is
    moved once."""
    version = out.get("chat_limits_version")
    stored = version if isinstance(version, int) and not isinstance(version, bool) else 0
    if stored >= CURRENT_CHAT_LIMITS_VERSION:
        return out
    chosen: frozenset[str] = frozenset()
    for step_version, step in _CHAT_LIMITS_STEPS:
        if stored < step_version:
            chosen |= step(out, chosen)
    out["chat_limits_version"] = CURRENT_CHAT_LIMITS_VERSION
    return out


class ChatAgentConfig(BaseModel):
    """Bounds for the agentic chat loop (chat revamp SPEC §4.2). Enforced in code by
    the chat engine and the chat routes; read-only scope is structural (the chat tools
    cannot write), so none of these knobs can widen what chat may DO — they only bound
    how much it may spend and how long a turn may run. Never feeds ``decide()`` (#3).

    Every numeric knob carries an inclusive ``ge``/``le`` range, and
    :meth:`_repair` CLAMPS a stored out-of-range or malformed value into that range
    before field validation runs. This is mandatory for the same reason as
    ``Preferences._clamp_caps``: both preference loaders answer ANY validation error by
    returning a full default ``Preferences()``, and ``Preferences`` is one document that
    also carries ``auto_close``, ``rule_catalog`` and ``sources``. A chat knob must
    therefore never be able to fail validation, whatever was stored.

    Round 12 (SPEC D1, D2, D5, D6): ``limits_mode`` decides whether the per-question
    knobs apply at all. ``unlimited`` (the default) ignores ``max_model_calls``,
    ``max_tool_calls``, ``turn_token_ceiling``, ``final_reserve_tokens``,
    ``turn_timeout_s``, ``final_max_tokens`` and ``observation_chars`` as caps: a turn
    ends when the model answers or the analyst presses Stop, guarded only by the
    engine's correctness guards (no re-run of an identical lookup, the
    no-progress guard, the per-call stall timeout and a hidden runaway fuse).
    ``bounded`` keeps the pre-Round-12 behaviour and knobs exactly. The fields stay
    either way so a stored configuration keeps validating and switching back is
    lossless. A one-time ``chat_limits_version`` migration (:meth:`_repair`) moves a
    stored configuration to ``unlimited`` unless an operator changed a limit knob away
    from its shipped default.

    Round 14 (SPEC §4.2, ask 5): the "Timeouts and capacity" defaults are tripled
    (lookups at once 12, lookup timeout 45 s, model call timeout 900 s, questions at
    once 12 per user and 48 in total) and two ceilings rise to fit them. Version 2 of
    the same migration moves a stored value that still equals the Round 12 default, in
    both limits modes; any other value stays."""

    # ``model_step_timeout_s`` / ``max_model_calls`` are about the LLM, not pydantic.
    model_config = {"protected_namespaces": ()}

    limits_mode: Literal["unlimited", "bounded"] = Field(
        default="unlimited",
        description=("Unlimited: chat keeps working until it has answered or you press Stop. "
                     "Bounded: the per-question limits below apply."),
    )
    max_model_calls: int = Field(
        default=5, ge=1, le=12,
        description="Model calls per chat question, including the final answer.",
    )
    max_tool_calls: int = Field(
        default=10, ge=1, le=40, description="Lookups (tool calls) per chat question.",
    )
    max_parallel: int = Field(
        default=12, ge=1, le=24, description="Lookups the assistant may run at once in one step.",
    )
    tool_timeout_s: int = Field(
        default=45, ge=1, le=120,
        description="Seconds one lookup may take (log fan-out keeps per-source timeouts inside it).",
    )
    model_step_timeout_s: int = Field(
        default=900, ge=5, le=1_800,
        description=("Seconds one model call may stay silent before it counts as stalled "
                     "(a stalled call is retried once). With per-question limits, a call also "
                     "ends when the question's time runs out."),
    )
    turn_timeout_s: int = Field(
        default=90, ge=10, le=600,
        description="Wall-clock seconds per question; stops new steps, never an in-flight model call.",
    )
    turn_token_ceiling: int = Field(
        default=60_000, ge=4_000, le=1_000_000,
        description="Input plus output tokens one question may use across all its model calls.",
    )
    final_reserve_tokens: int = Field(
        default=12_000, ge=1_000, le=200_000,
        description="Tokens always kept for writing the final answer, inside the ceiling.",
    )
    observation_chars: int = Field(
        default=6_000, ge=1_500, le=60_000,
        description="Characters of lookup results sent to the model per step (aggregated, never raw logs).",
    )
    final_max_tokens: int = Field(
        default=4_000, ge=256, le=32_000,
        description="Output tokens for the final answer (at least the chat model's own limit).",
    )
    max_concurrent_turns_per_user: int = Field(
        default=12, ge=1, le=24, description="Chat questions one user may have running at the same time.",
    )
    max_concurrent_turns_global: int = Field(
        default=48, ge=1, le=100, description="Chat questions this backend runs at the same time.",
    )
    max_indicator_lookups: int = Field(
        default=3, ge=0, le=10,
        description="Third-party indicator lookups per question (0 turns the lookup tool off).",
    )
    max_indicator_lookups_per_conversation: int = Field(
        default=10, ge=0, le=50, description="Third-party indicator lookups per conversation.",
    )
    # --- Round 18 (LOGQ SPEC §5). ---------------------------------------------------- #
    max_log_reads_per_turn: int = Field(
        default=40, ge=1, le=400,
        description=("Log source reads one chat question may make (one lookup reading one source "
                     "counts once), so a question in unlimited mode cannot overload your SIEM. "
                     "Reaching it is stated in the answer."),
    )
    default_stream_mode: Literal["steps", "text"] = Field(
        default="steps",
        description="Default live mode for viewers without a personal choice: steps only, or also type out answers.",
    )
    allow_text_streaming: bool = Field(
        default=True, description="Allow answers to stream word by word (\"Type out answers\").",
    )
    internal_domains: list[str] = Field(
        default_factory=list, max_length=100,
        description="Domain suffixes that are never sent to third-party enrichment.",
    )
    allow_email_lookup: bool = Field(
        default=False, description="Allow e-mail addresses to be sent to third-party enrichment.",
    )
    # --- Round 12 (SPEC D5, D13). ------------------------------------------------- #
    chat_daily_cap_usd: float | None = Field(
        default=None, ge=0,
        description=("Optional daily spending limit for chat, in US dollars. Off by default: chat "
                     "is not paused by the daily AI budget, which covers investigations."),
    )
    animated_brand: bool = Field(
        default=True,
        description="Animate the console logo while chat is working (custom logos never animate).",
    )
    # --- Round 13 (SPEC-chat D9, §3.2.1). ------------------------------------------- #
    dynamic_starters: bool = Field(
        default=True,
        description=("New chats open with questions about your queue, SLA and sources, computed "
                     "from data each viewer can read. No AI cost."),
    )
    chat_limits_version: int = Field(
        default=CURRENT_CHAT_LIMITS_VERSION, ge=0, le=CURRENT_CHAT_LIMITS_VERSION,
        description="Internal marker: the chat limits migration this configuration has adopted.",
    )

    _MAX_INTERNAL_DOMAINS: ClassVar[int] = 100

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        """REPAIR (never reject) a stored value: clamp numbers into their declared
        range, replace malformed numbers/enums/booleans with the field default, and
        normalise ``internal_domains``. A non-dict (corrupt) block becomes defaults.

        The ranges are read back off the field metadata (:func:`_field_bounds`), so the
        repair can never drift from the constraints it repairs against. Like the caps
        clamp this means a settings PUT carrying an out-of-range value is accepted as
        the clamped value; the curated editor constrains its inputs to the same range."""
        if isinstance(data, ChatAgentConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.chat_agent was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        for name, (lo, hi) in _CHAT_AGENT_BOUNDS.items():
            if name not in out:
                continue
            raw = out[name]
            default = cls.model_fields[name].default
            value: int | None
            if isinstance(raw, bool):  # bools are ints in Python; never accept one
                value = None
            elif isinstance(raw, int):
                value = raw
            elif isinstance(raw, float) and math.isfinite(raw):
                value = int(raw)
            elif isinstance(raw, str):
                try:
                    value = int(float(raw.strip()))
                except (TypeError, ValueError, OverflowError):
                    value = None
            else:
                value = None
            if value is None:
                repaired = default
            else:
                repaired = min(max(value, lo), hi)
            if repaired != raw:
                logger.warning(
                    "Preferences.chat_agent.%s=%r is invalid or outside %d..%d; repaired "
                    "to %r (the rest of the stored configuration is preserved)",
                    name, raw, lo, hi, repaired,
                )
            out[name] = repaired
        mode = out.get("default_stream_mode")
        if "default_stream_mode" in out and mode not in ("steps", "text"):
            normalised = str(mode).strip().lower() if isinstance(mode, str) else ""
            out["default_stream_mode"] = normalised if normalised in ("steps", "text") else "steps"
        for flag in ("allow_text_streaming", "allow_email_lookup"):
            if flag in out and not isinstance(out[flag], bool):
                raw_flag = out[flag]
                if isinstance(raw_flag, str) and raw_flag.strip().lower() in ("true", "1", "yes", "on"):
                    out[flag] = True
                elif isinstance(raw_flag, str) and raw_flag.strip().lower() in ("false", "0", "no", "off"):
                    out[flag] = False
                elif isinstance(raw_flag, int):
                    out[flag] = bool(raw_flag)
                else:
                    out[flag] = cls.model_fields[flag].default
        if "internal_domains" in out:
            out["internal_domains"] = cls.normalise_domains(out["internal_domains"])
        # Default-on switches (SPEC D13; Round 13 SPEC-chat D9): only an explicit "off"
        # value turns one off; anything else malformed keeps the shipped default (on).
        for flag in ("animated_brand", "dynamic_starters"):
            if flag in out and not isinstance(out[flag], bool):
                raw_flag = out[flag]
                if isinstance(raw_flag, str) and raw_flag.strip().lower() in ("false", "0", "no", "off"):
                    out[flag] = False
                elif isinstance(raw_flag, int) and not raw_flag:
                    out[flag] = False
                else:
                    out[flag] = True
        if "chat_daily_cap_usd" in out:
            out["chat_daily_cap_usd"] = _repair_chat_cap(out["chat_daily_cap_usd"])
        if "limits_mode" in out:
            raw_mode = out["limits_mode"]
            normalised_mode = raw_mode.strip().lower() if isinstance(raw_mode, str) else ""
            if normalised_mode in ("unlimited", "bounded"):
                out["limits_mode"] = normalised_mode
            else:
                out.pop("limits_mode")  # malformed: decided like an absent mode below
        return _migrate_chat_limits(out)

    @property
    def unlimited(self) -> bool:
        """True when the per-question knobs do not apply (SPEC D1)."""
        return self.limits_mode != "bounded"

    @property
    def effective_parallel(self) -> int:
        """Lookups that may run side by side in one step: ``max_parallel``, and in
        ``bounded`` mode never more than the per-question lookup budget. Computed, never
        stored: rewriting ``max_parallel`` would make a Bounded → Unlimited round trip
        lose the operator's value, and the engine stops lookups at ``max_tool_calls``
        anyway (SPEC D1: switching modes is lossless)."""
        if self.unlimited:
            return self.max_parallel
        return max(1, min(self.max_parallel, self.max_tool_calls))

    @model_validator(mode="after")
    def _coherent(self) -> "ChatAgentConfig":
        """Repair cross-field incoherence instead of rejecting it: the final reserve
        must leave room for tool rounds inside the ceiling. ``max_parallel`` is never
        rewritten against ``max_tool_calls`` (that would not survive a mode round trip);
        :attr:`effective_parallel` applies the bounded-mode limit at use."""
        if self.final_reserve_tokens >= self.turn_token_ceiling:
            self.final_reserve_tokens = max(1_000, self.turn_token_ceiling // 5)
        return self

    @classmethod
    def normalise_domains(cls, raw: Any) -> list[str]:
        """Lower-case, strip a leading ``*.``/``.`` and whitespace, drop anything that
        is not a plausible DNS suffix, de-duplicate and bound the list. Never raises."""
        if isinstance(raw, str):
            items: list[Any] = [part for part in re.split(r"[\s,]+", raw) if part]
        elif isinstance(raw, (list, tuple)):
            items = list(raw)
        else:
            return []
        out: list[str] = []
        seen: set[str] = set()
        for item in items:
            if not isinstance(item, str):
                continue
            value = item.strip().lower()
            while value.startswith("*."):
                value = value[2:]
            value = value.strip(".")
            if not value or value in seen or not _DOMAIN_SUFFIX_RE.match(value):
                continue
            seen.add(value)
            out.append(value)
            if len(out) >= cls._MAX_INTERNAL_DOMAINS:
                break
        return out

    def is_internal_domain(self, host: str) -> bool:
        """True when ``host`` equals or ends with a configured internal suffix."""
        value = (host or "").strip().lower().rstrip(".")
        if not value:
            return False
        return any(value == d or value.endswith("." + d) for d in self.internal_domains)


def _field_bounds(model: type[BaseModel]) -> dict[str, tuple[int, int]]:
    """The inclusive ``(ge, le)`` range declared on every integer field of ``model``,
    read back off the field metadata (single source of truth for the repair clamp)."""
    out: dict[str, tuple[int, int]] = {}
    for name, field in model.model_fields.items():
        lo = hi = None
        for meta in field.metadata:
            if getattr(meta, "ge", None) is not None:
                lo = int(meta.ge)
            if getattr(meta, "le", None) is not None:
                hi = int(meta.le)
        if lo is not None and hi is not None and field.annotation is int:
            out[name] = (lo, hi)
    return out


_CHAT_AGENT_BOUNDS: dict[str, tuple[int, int]] = _field_bounds(ChatAgentConfig)
# Public alias: the settings UI and /api/chat/context render the same ranges.
CHAT_AGENT_BOUNDS: dict[str, tuple[int, int]] = dict(_CHAT_AGENT_BOUNDS)


def _current_investigator_logs_version() -> int:
    """Read at construction (not import), so a test that patches the constant sees it."""
    return CURRENT_INVESTIGATOR_LOGS_VERSION


class InvestigatorLogsConfig(BaseModel):
    """Round 20 (LOGS SPEC 4.1): how the automatic investigator reads your logs.

    ``v1`` (the default in 0.2.1) is the log access investigations have had: ``es_query`` on
    the case's own source, now with each row's record kind and an audit row written before
    each read is sent (LOGS-D4). ``v2`` reads every eligible source with the chat log tools,
    opens with a code read of the case's entity, host and user, anchors every window on the
    case, caps the source reads and grounds every citation (LOGS-D2: opt-in because its own
    caps below are well above v1's). Never feeds ``decide()`` (#3).

    Repaired on load, never rejected (the ``ChatAgentConfig._repair`` rule): a non-dict block
    becomes defaults, an int outside its range is clamped, a malformed int, enum or bool reads
    the field default with one warning. A settings write with an out-of-range value answers
    422 (``api/investigator_logs_settings.py``)."""

    mode: Literal["v1", "v2"] = Field(
        default="v1",
        description=("v1: the case's own source, as before. v2: every log source, with an "
                     "opening read of the case's entity, host and user."),
    )
    sources: Literal["all", "origin"] = Field(
        default="all",
        description="v2 reads every eligible source (the case's own first), or only the case's own.",
    )
    max_window: Literal["24h", "7d", "30d"] = Field(
        default="30d",
        description="No v2 read starts earlier than this before the case's last event.",
    )
    opening_read: bool = Field(
        default=True, description="Read the case's entity, host and user in code before the first step.",
    )
    max_tool_calls: int = Field(
        default=8, ge=2, le=20,
        description="v2 tool calls per investigation; the opening read counts one.",
    )
    max_tokens: int = Field(
        default=120_000, ge=1_000,
        description="v2 cumulative tokens per investigation (prompt plus completion).",
    )
    timeout_seconds: int = Field(
        default=300, ge=30, description="v2 time per investigation, in seconds.",
    )
    enrich_counterparts: bool = Field(
        default=False,
        description="Allow up to 3 lookups per run of addresses found in reads.",
    )
    mode_version: int = Field(
        default_factory=_current_investigator_logs_version, ge=0,
        description="Internal marker: the investigator log access migration this configuration has adopted.",
    )

    #: The enum fields, their accepted values (the repair reads them).
    _ENUMS: ClassVar[dict[str, tuple[str, ...]]] = {
        "mode": ("v1", "v2"),
        "sources": ("all", "origin"),
        "max_window": ("24h", "7d", "30d"),
    }
    _BOOLS: ClassVar[tuple[str, ...]] = ("opening_read", "enrich_counterparts")

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        """REPAIR (never reject) a stored block, then run the mode migration (LOGS-D2)."""
        if isinstance(data, InvestigatorLogsConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.investigator_logs was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        for name, (lo, hi) in INVESTIGATOR_LOGS_INT_BOUNDS.items():
            if name not in out:
                continue
            raw = out[name]
            default = cls.model_fields[name].default
            value: int | None = None
            if isinstance(raw, bool):
                value = None
            elif isinstance(raw, int):
                value = raw
            elif isinstance(raw, float) and math.isfinite(raw):
                value = int(raw)
            if value is None:
                repaired: int = default
            else:
                repaired = max(value, lo) if hi is None else min(max(value, lo), hi)
            if repaired != raw:
                logger.warning(
                    "Preferences.investigator_logs.%s=%r is invalid or out of range; repaired to %r "
                    "(the rest of the stored configuration is preserved)", name, raw, repaired,
                )
            out[name] = repaired
        for name, allowed in cls._ENUMS.items():
            if name in out and out[name] not in allowed:
                default = cls.model_fields[name].default
                logger.warning(
                    "Preferences.investigator_logs.%s=%r is not one of %s; repaired to %r",
                    name, out[name], ", ".join(allowed), default,
                )
                out[name] = default
        for name in cls._BOOLS:
            if name in out and not isinstance(out[name], bool):
                default = cls.model_fields[name].default
                logger.warning(
                    "Preferences.investigator_logs.%s=%r is not true or false; repaired to %r",
                    name, out[name], default,
                )
                out[name] = default
        return _migrate_investigator_logs(out)


def _int_bounds_open(model: type[BaseModel]) -> dict[str, tuple[int, int | None]]:
    """The inclusive ranges of ``model``'s integer fields; ``None`` means no upper bound (read
    off the field metadata, so the repair can never drift from the constraints)."""
    out: dict[str, tuple[int, int | None]] = {}
    for name, field in model.model_fields.items():
        if field.annotation is not int or name == "mode_version":
            continue
        lo: int | None = None
        hi: int | None = None
        for meta in field.metadata:
            if getattr(meta, "ge", None) is not None:
                lo = int(meta.ge)
            if getattr(meta, "le", None) is not None:
                hi = int(meta.le)
        if lo is not None:
            out[name] = (lo, hi)
    return out


INVESTIGATOR_LOGS_INT_BOUNDS: dict[str, tuple[int, int | None]] = _int_bounds_open(InvestigatorLogsConfig)


def _migrate_investigator_logs(out: dict[str, Any]) -> dict[str, Any]:
    """The once-only investigator log access migration (LOGS-D2), on a repaired block.

    ``mode_version`` reads 0 when absent or malformed and is clamped to the current version.
    When it is below :data:`CURRENT_INVESTIGATOR_LOGS_VERSION` and that constant is at least 1,
    a stored ``mode: "v1"`` (or an absent mode, which read v1) becomes ``"v2"`` once; a stored
    ``"v2"`` stays. The marker is then stamped. With the constant at 0 (0.2.1) nothing moves.
    No audit row and no notice in 0.2.1 (LOGS-D32). Never raises."""
    current = CURRENT_INVESTIGATOR_LOGS_VERSION
    raw = out.get("mode_version")
    stored = raw if isinstance(raw, int) and not isinstance(raw, bool) else 0
    stored = max(0, min(stored, current))
    if stored < current and current >= 1:
        if out.get("mode", "v1") == "v1":
            out["mode"] = "v2"
            logger.info("Preferences.investigator_logs.mode moved from v1 to v2 (migration %d)", current)
        stored = current
    out["mode_version"] = stored
    return out


class RealtimeConfig(BaseModel):
    """Live-update (SSE/websocket) plumbing config (Round 3). Defaults ON (Autopilot
    overhaul) — pure transport, the webui already falls back to polling, so ON simply
    upgrades responsiveness (and pairs with the motion layer). ``heartbeat_seconds`` is
    the keep-alive cadence for a live stream. No decision impact (#3)."""

    enabled: bool = True
    heartbeat_seconds: int = Field(default=15, ge=1)


class ResilienceConfig(BaseModel):
    """Provider circuit-breaker policy — SHIPPED IN ADVISORY MODE.

    The aggregate provider-health tracker (``llm/provider_health.py``) has always been
    able to SEE a total provider outage; it could never ACT on one. This block is the
    action, and it is deliberately inert until an operator opts in:

    * ``enabled`` (default ON) only turns on OBSERVATION — the count-based windows and
      the append-only state transitions an operator reads to decide whether refusal is
      warranted here.
    * ``enforce`` (default **OFF**) is the only switch that lets an open breaker REFUSE
      work. Ship advisory, read a week of real transitions, then enforce. An absent or
      default-constructed block therefore refuses nothing, adds no ledger row (#6) and
      never reaches ``case_manager.decide()`` (#3).

    COUNT-BASED, never time-based
    -----------------------------
    A time window is unreachable on a low-volume deployment: a busy role at ~34 calls an
    hour puts about one call inside a 120-second window, so a minimum-calls floor can
    never be met and the breaker would be dead code exactly where an outage hurts most.
    A ring of the last ``window_size`` terminal outcomes is volume-independent and
    therefore portable across a 40-alert-a-day site and a 40-a-minute one.
    ``outcome_max_age_seconds`` bounds how long a RUN of outcomes stays evidence, so a
    decommissioned provider/model/role key drains and self-clears instead of pinning the
    deployment to "open" forever. It is applied as an IDLE GAP, not as a per-sample
    expiry: while calls keep arriving the ring is purely a count window, and the whole
    accumulated run is discarded once the key has been SILENT for longer than the bound.
    Expiring each sample individually would reintroduce the very volume dependency this
    section rules out — it drains the ring faster than a modest deployment fills it, and
    at the shipped sizes the quorum would be unreachable below roughly 240 calls a day
    on one key.

    Defaults are the published Resilience4j ``CircuitBreakerConfig`` defaults
    (https://resilience4j.readme.io/docs/circuitbreaker — failure-rate threshold 50%,
    COUNT_BASED sliding window, 60s wait in open state), with two deliberate,
    documented adaptations and their reasons:

    * ``window_size``/``minimum_calls`` are 20/10 rather than upstream's 100/100.
      Upstream sizes its window for a high-QPS RPC service; an SOC role key sees orders
      of magnitude fewer calls, and a 100-call quorum would reintroduce the exact
      reachability defect a count window exists to remove. 10 is the smallest quorum at
      which a 50% rate is a statement rather than noise.
    * ``half_open_successes`` is 2 (upstream permits 10 half-open calls). Two
      CONSECUTIVE probe successes is the cheapest evidence that a credential fix
      actually took, and each probe is a real billable call.

    ``failure_rate_threshold`` is floored at 0.50 ON PURPOSE and the floor is enforced
    by the field constraint: at a 25% failure rate a breaker would refuse 100% of work
    that would have succeeded 75% of the time. This breaker targets the near-total
    regime (an expired key, an exhausted quota); partial degradation is the retry
    budget's job, not the breaker's.
    """

    #: Maintain the outcome windows and record state transitions. Observation only.
    enabled: bool = True
    #: Let an OPEN breaker actually refuse work. OFF = advisory mode (the shipped
    #: default). Turning this on can only ever route a case to NEEDS_HUMAN; it can
    #: never close, escalate or discard one (#3/#4).
    enforce: bool = False
    #: Ring size: the last N terminal outcomes per key.
    window_size: int = Field(default=20, ge=2, le=1000)
    #: Evaluation quorum — no verdict until this many outcomes are in the ring.
    minimum_calls: int = Field(default=10, ge=1, le=1000)
    #: Upstream default (50%). The lower bound is a hard product constraint, not a
    #: preference: below it the breaker refuses more work than it protects.
    failure_rate_threshold: float = Field(default=0.5, ge=0.5, le=1.0)
    #: Base OPEN duration before a HALF_OPEN probe is permitted (upstream default 60s).
    #: The actual deadline uses FULL JITTER over [0, wait) — AWS Architecture Blog,
    #: "Exponential Backoff And Jitter" (2015) — so many keys never resynchronise.
    wait_seconds: float = Field(default=60.0, ge=1.0, le=86400.0)
    #: Ceiling for the doubling that follows each failed probe.
    max_wait_seconds: float = Field(default=600.0, ge=1.0, le=86400.0)
    #: Consecutive HALF_OPEN probe successes required to close.
    half_open_successes: int = Field(default=2, ge=1, le=100)
    #: How long a recorded RUN of outcomes remains evidence of the CURRENT condition.
    #: An IDLE-GAP bound, not a per-sample expiry (see the class docstring): silence
    #: longer than this discards the run and lets a decommissioned key clear itself,
    #: while a key that is still being called keeps a pure count window.
    outcome_max_age_seconds: float = Field(default=3600.0, ge=60.0, le=604800.0)

    @model_validator(mode="after")
    def _coherent(self) -> "ResilienceConfig":
        # A quorum larger than the ring can never be met — silently clamp rather than
        # reject, so a hand-edited stored config degrades to a working breaker instead
        # of failing the whole Preferences load.
        if self.minimum_calls > self.window_size:
            object.__setattr__(self, "minimum_calls", self.window_size)
        if self.max_wait_seconds < self.wait_seconds:
            object.__setattr__(self, "max_wait_seconds", self.wait_seconds)
        return self


_GITHUB_OWNER_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
_GITHUB_REPOSITORY_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$")
_GITHUB_BRANCH_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,126}[A-Za-z0-9])?$")


def _canonical_public_github_repository(value: str) -> str:
    """Validate and canonicalise one public GitHub repository URL.

    Release discovery deliberately accepts no arbitrary host, port, credentials,
    query string or fragment.  The resulting owner/repository coordinates are used
    only with the fixed ``api.github.com`` API origin by the discovery service, so a
    saved preference can never become an SSRF target.
    """
    from urllib.parse import urlsplit

    raw = str(value or "").strip()
    try:
        parsed = urlsplit(raw)
    except ValueError as exc:
        raise ValueError(
            "repository_url must be a public https://github.com/owner/repo URL"
        ) from exc
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("repository_url must not contain an invalid port") from exc
    if (
        parsed.scheme.lower() != "https"
        or (parsed.hostname or "").lower() != "github.com"
        or port is not None
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("repository_url must be a public https://github.com/owner/repo URL")
    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) != 2:
        raise ValueError("repository_url must contain exactly one GitHub owner and repository")
    owner, repository = parts
    if repository.lower().endswith(".git"):
        repository = repository[:-4]
    if not _GITHUB_OWNER_RE.fullmatch(owner) or not _GITHUB_REPOSITORY_RE.fullmatch(repository):
        raise ValueError("repository_url contains an unsupported GitHub owner or repository name")
    return f"https://github.com/{owner}/{repository}"


def _validated_github_branch(value: str) -> str:
    """Accept a conservative, bounded subset of Git branch names.

    Branch names are URL-encoded again at the API boundary.  Rejecting ambiguous Git
    ref syntax here keeps the configuration understandable and prevents values such
    as ``..``, ``@{`` and ``.lock`` from ever reaching repository discovery.
    """
    branch = str(value or "").strip()
    if (
        not _GITHUB_BRANCH_RE.fullmatch(branch)
        or ".." in branch
        or "//" in branch
        or "@{" in branch
        or branch.endswith(".lock")
        or any(part.startswith(".") or part.endswith(".") for part in branch.split("/"))
    ):
        raise ValueError(
            "branch must be 1-128 ASCII letters, numbers, '.', '_', '-', or '/', "
            "without ambiguous Git ref syntax"
        )
    return branch


#: The canonical public repository. It is also the update trust root.
CANONICAL_RELEASE_REPOSITORY_URL = "https://github.com/ARYDESTROYER/Kavach-AgenticSOC"
#: The former name of the same repository, compared ignoring case. GitHub answers the
#: former API path with a redirect, which discovery refuses by design, so a stored
#: preference that still names it would never see a release.
_FORMER_RELEASE_REPOSITORY = ("arydestroyer", "agentic-kibana")


class ReleaseUpdateConfig(BaseModel):
    """Read-only public upstream metadata discovery.

    This block identifies release *source* branches only.  It never grants the
    backend or browser authority to clone, pull, execute, deploy, migrate, restart,
    promote, or roll back code.  Activation remains governed by the separately
    deployed same-origin release manifest and backend readiness contract.
    """

    enabled: bool = True
    repository_url: str = Field(
        default=CANONICAL_RELEASE_REPOSITORY_URL,
        description="Public GitHub upstream used only for release metadata discovery.",
    )
    stable_branch: str = Field(
        default="main",
        description="Protected Stable release branch (normally main).",
    )
    testing_branch: str = Field(
        default="Testing",
        description="Integration/acceptance branch used for Testing candidates.",
    )
    check_interval_minutes: int = Field(
        default=360,
        ge=15,
        le=10_080,
        description="Minimum automatic GitHub check interval (15 minutes to 7 days).",
    )

    @field_validator("repository_url")
    @classmethod
    def _repository_is_public_github(cls, value: str) -> str:
        canonical = _canonical_public_github_repository(value)
        # After canonicalisation, the former name of this repository (in any case)
        # moves to the current one. Any other repository, a fork included, is kept.
        owner, repository = canonical.rsplit("/", 2)[-2:]
        if (owner.lower(), repository.lower()) == _FORMER_RELEASE_REPOSITORY:
            return CANONICAL_RELEASE_REPOSITORY_URL
        return canonical

    @field_validator("stable_branch", "testing_branch")
    @classmethod
    def _branch_is_bounded(cls, value: str) -> str:
        return _validated_github_branch(value)


class StorageLifecycleConfig(BaseModel):
    """Desired lifecycle for Agentic SOC's OWN application state.

    Connected log-source retention is intentionally excluded: those indices are
    read-only and stay operator/vendor managed.  The backend only enforces phases
    that are safe for the selected state store.  Today that means Elasticsearch ILM
    for the append-only audit and usage ledgers; mutable cases plus live KV/config
    state stay hot until an index-aware archive/restore path exists.

    The archive boundary is derived as ``hot_days + warm_days`` so independently
    entered dates cannot drift.  Glacier is a desired archive target, not a claim
    that the active state backend can restore directly from it.  This policy never
    deletes active data.
    """

    enabled: bool = True
    hot_days: int = Field(
        default=180,
        ge=1,
        le=3650,
        description="Days kept in the active hot tier before eligible state moves warm.",
    )
    warm_days: int = Field(
        default=90,
        ge=1,
        le=3650,
        description="Days kept warm before the desired archive hand-off begins.",
    )
    archive_target: Literal["aws_glacier"] = Field(
        default="aws_glacier",
        description="Desired immutable archive target; advisory until an export/restore pipeline is configured.",
    )
    glacier_storage_class: Literal["GLACIER", "DEEP_ARCHIVE"] = Field(
        default="GLACIER",
        description="S3 Glacier class for independent archive objects, never an Elasticsearch snapshot repository.",
    )
    delete_after_archive: Literal[False] = Field(
        default=False,
        description="Reserved safety policy. Deletion stays disabled until verified archive and restore exist.",
    )

    @property
    def archive_from_days(self) -> int:
        return int(self.hot_days) + int(self.warm_days)


class ReplayCaptureConfig(BaseModel):
    """Forward capture of frozen investigation fixtures for the replay harness.

    Purely OBSERVATIONAL: capture reads nothing the decision depends on, writes nothing
    onto a case, and is fully error-isolated, so it can never touch ``decide()`` (#3).
    A fixture is captured immediately after deterministic risk and BEFORE any model
    call, so it can never encode the outcome a later replay is meant to measure.

    Bounded BY CONSTRUCTION rather than by expectation: a fixed slot ring of
    ``ring_size`` bodies, each at most ``max_fixture_bytes``, so worst-case storage is
    the product of the two and cannot grow with uptime. A body over the byte cap, or a
    cluster over ``max_events_per_fixture``, is skipped WHOLE — never truncated and
    never sampled, because either would silently change the evidence a replay is scored
    on.

    A fixture holds raw log records, which is strictly more than a Case retains. No API
    ever returns a fixture body; ``DELETE /api/replay/fixtures`` is the purge control.
    """

    enabled: bool = True
    ring_size: int = Field(
        default=100, ge=0, le=500,
        description="How many frozen fixtures are retained; the oldest is evicted.",
    )
    max_fixture_bytes: int = Field(
        default=131_072, ge=4_096, le=1_048_576,
        description="Per-fixture canonical-body ceiling; a larger fixture is skipped whole.",
    )
    max_events_per_fixture: int = Field(
        default=50, ge=1, le=500,
        description="Member-event ceiling; a larger cluster is skipped whole, never sampled.",
    )


class StandupConfig(BaseModel):
    enabled: bool = True
    window_hours: int = 24
    interval_seconds: int = 86400  # run cadence for the in-process scheduler
    # --- Round 3 attention-queue / shift-handoff toggles (ALL additive + defaulted).
    # ``attention_queue`` surfaces a prioritised "needs-you-now" list in the standup;
    # ``shift_handoff`` enables the handoff acknowledgement log (ShiftAck/ActionItem,
    # SHIFT_HANDOFF KV ns); ``include_action_items`` rolls open ActionItems into the
    # standup. A later wave wires these; here they only carry the policy. ---
    attention_queue: bool = False
    shift_handoff: bool = False
    include_action_items: bool = True


# --------------------------------------------------------------------------- #
# Round 4 — threshold tuning / batch inference / anomaly baseline / campaign
# clustering config blocks. Current autopilot defaults tuning/baseline/campaign ON;
# discounted batch inference remains opt-in. ⚠ NON-NEGOTIABLE #3: NONE feeds
# ``engine/case_manager.decide()`` — a threshold-tuning suggestion, a batch job, an
# anomaly baseline or a campaign are all ADVISORY / plumbing (they surface candidates,
# govern cost, or drive presentation); the deterministic close/escalate decision stays
# a pure fn of verdict/confidence/risk_score/policy. #6 (one UsageDoc per call) holds.
# --------------------------------------------------------------------------- #
class ThresholdTuningConfig(BaseModel):
    """Nightly threshold auto-TUNING policy (Round 4). When enabled it observes per-rule FP rates and
    PROPOSES bounded threshold adjustments (never applies them silently — the decision
    stays deterministic, #3). ``min_samples`` is the minimum observations before a
    suggestion is considered; ``max_n_step`` caps how far a correlation ``n`` may move
    per cadence; ``fp_rate_target`` is the target false-positive rate; ``wilson_z`` is
    the z-score for the Wilson confidence interval on the observed FP rate; ``ewma_alpha``
    smooths the running FP-rate estimate; ``cadence`` is when the tuner runs; and
    ``shadow_eval`` (default ON) means a suggestion is EVALUATED against recent data
    before it can be applied.

    Observation defaults ON (Autopilot overhaul), while automatic writes default OFF.
    The engine accepts only independent analyst outcomes, uses a Wilson lower bound plus
    ``min_samples``, proposes a bounded +1 (``max_n_step``) nudge, and runs mandatory
    ``shadow_eval`` before review or an explicitly enabled automatic application. A
    suppression drop always routes to HITL. Rules with enough observed volume but too few
    analyst labels produce an evidence-collection work item rather than silently training
    on model output. Defaults follow ``STANDARDS.md``: ``min_samples=30`` (Wilson-stable;
    hard floor 10), ``fp_rate_target=0.10`` (world-class SOC < 10% FP),
    ``wilson_z=1.96`` (0.95 confidence, lower bound), ``max_n_step=1`` (bounded nudge)."""

    enabled: bool = True
    min_samples: int = Field(default=30, ge=1)
    max_n_step: int = Field(default=1, ge=0)
    fp_rate_target: float = Field(default=0.10, ge=0.0, le=1.0)
    wilson_z: float = Field(default=1.96, ge=0.0)
    ewma_alpha: float = Field(default=0.2, gt=0.0, le=1.0)
    cadence: Literal["hourly", "nightly", "weekly", "manual"] = "nightly"
    shadow_eval: bool = True
    # Human approval is the safe default. A tenant may explicitly allow an automatic
    # bounded change only after ``min_samples`` independently analyst-confirmed
    # outcomes and a clean shadow evaluation. Model verdicts never satisfy that gate.
    auto_apply_confirmed: bool = False

    @model_validator(mode="after")
    def _auto_apply_requires_shadow_evaluation(self) -> "ThresholdTuningConfig":
        """Fail closed when automatic writes could bypass the retrospective replay.

        ``shadow_eval`` remains configurable for review-only observation, but an
        operator cannot combine a disabled replay with automatic threshold writes.
        The engine repeats this guard at the mutation boundary because
        ``model_copy(update=...)`` does not re-run Pydantic validation.
        """
        if self.auto_apply_confirmed and not self.shadow_eval:
            raise ValueError(
                "auto_apply_confirmed requires shadow_eval so confirmed true "
                "positives are replayed before an automatic change"
            )
        return self


class BatchConfig(BaseModel):
    """Discounted-inference policy (Round 4 cost governance).

    ``enabled`` continues to gate the true ASYNC provider-Batch event funnel. Alert
    investigations outside that funnel need an in-band answer before deterministic
    case routing can continue, so ``prefer_discounted_alerts`` independently opts
    compatible LIVE OpenAI alert calls into Flex. The gateway verifies provider/model
    support, records the tier ACTUALLY returned, and can fall back to standard service
    when Flex capacity is unavailable. Unsupported providers/models are never labelled
    or billed as discounted. #6 remains one UsageDoc per resolved call; #3 is untouched.
    """

    enabled: bool = False
    # OCSF severity_id (1-6): a candidate AT/BELOW this floor is eligible for batch
    # (slow, discounted) processing; above it stays synchronous. 3 == medium.
    severity_floor: int = Field(default=3, ge=1, le=6)
    # Backwards-compatible allow-list for the true async provider Batch API.  The
    # runtime does NOT choose the first available entry: it binds the batch provider
    # to ``router_model.provider`` and rejects a provider/model mismatch.  Keeping the
    # list preserves stored configs while making its meaning unambiguous.
    providers: list[str] = Field(default_factory=lambda: ["anthropic", "openai"])
    flex: bool = Field(
        default=False,
        deprecated=True,
        description=(
            "Legacy compatibility field; ignored by async Batch routing. Live OpenAI "
            "Flex preference is controlled only by prefer_discounted_alerts."
        ),
    )
    # Default-ON cost preference for case/alert inference. This is separate from the
    # deprecated ``flex`` field above, which is intentionally ignored.
    prefer_discounted_alerts: bool = True
    # Flex is best-effort capacity. A standard retry preserves alert processing when
    # Flex is unavailable; the fallback is metered at the standard rate, truthfully.
    fallback_to_standard: bool = True


class BaselineConfig(BaseModel):
    """Anomaly-detection BASELINE policy (Round 4). When enabled it warms per-series streaming sketches
    (:class:`app.models.BaselineState`) and flags modified-z-score deviations as
    ANOMALY candidates for triage (advisory — never feeds #3). ``half_life_days`` sets
    the EWMA decay; ``warmup_multiplier`` × ``min_samples`` guards a cold series;
    ``modified_z_threshold`` is the deviation bar; ``tdigest_compression`` bounds the
    quantile sketch size; ``seasonality`` buckets observations (e.g. hour-of-week).

    Defaults ON (Autopilot overhaul) as a PURE PRODUCER: the realtime consumer wired in
    ``state.py`` folds per-cluster and per-source volume into the sketches every tick, so
    the baseline *learns from day one* (advisory anomaly chips + silent-source/flood
    detection) WITHOUT ever driving a new LLM investigation by itself (learning-as-trigger
    stays opt-in, #3). ``max_series`` LRU-bounds the in-memory/KV cardinality on
    high-cardinality feeds (evict least-recently-updated once exceeded; 0 == unbounded).
    ``warmup_days`` is the advisory wall-clock warm-up target (Sentinel UEBA ">=14 days")
    surfaced in the UI warm-up gauge; the sketch's own warm-up gate is observation-based
    (``warmup_multiplier x seasonal_period``) and unchanged. ``modified_z_threshold=3.5``
    is the Iglewicz-Hoaglin canonical robust-outlier cutoff (``STANDARDS.md``)."""

    enabled: bool = True
    half_life_days: float = Field(default=14.0, gt=0.0)
    warmup_multiplier: int = Field(default=3, ge=1)
    warmup_days: int = Field(default=14, ge=0)
    modified_z_threshold: float = Field(default=3.5, ge=0.0)
    tdigest_compression: int = Field(default=100, ge=1)
    # LRU cardinality bound on the number of distinct series (cluster signatures +
    # per-source volume keys) held in memory / persisted. Least-recently-updated series
    # are evicted once the count exceeds this. 0 == unbounded (legacy behaviour).
    max_series: int = Field(default=50000, ge=0)
    seasonality: Literal["none", "hour_of_day", "hour_of_week", "day_of_week"] = "hour_of_week"


class CampaignConfig(BaseModel):
    """Cross-case CAMPAIGN-clustering policy (Round 4). When enabled it groups related cases (shared
    entities / overlapping MITRE) into a running :class:`app.models.Campaign` for the UI
    (advisory — it NEVER force-merges cases or feeds #3). ``cadence`` is how often the
    clustering pass runs.

    Defaults ON (Autopilot overhaul): a $0, read-time shared-entity graph that references
    ``case_ids`` only and never merges/closes — pure advisory grouping that makes
    multi-case incidents legible out of the box."""

    enabled: bool = True
    cadence: Literal["hourly", "daily", "weekly", "manual"] = "daily"


class SuppressionRule(BaseModel):
    """A field==value suppression. Matching events are dropped, not investigated.

    All fields beyond ``field``/``value``/``reason`` are ADDITIVE and defaulted, so
    rules persisted before this change deserialize unchanged and behave exactly as
    before (``enabled`` True, ``expires_at`` None == never expires). The extra
    fields carry provenance for agent-PROPOSED rules: ``confidence`` (the proposer's
    justified 0..1), ``rationale`` (why), ``source_case_ids`` (the closed case(s)
    that motivated it), ``created_by`` (``agent`` when proposer-drafted, else the
    operator), ``expires_at`` (auto-expiry so an agent rule self-retires) and
    ``enabled`` (an operator off-switch without deleting the rule)."""

    field: str
    value: str
    reason: str = ""
    confidence: float = 1.0
    rationale: str = ""
    source_case_ids: list[str] = Field(default_factory=list)
    created_by: str = ""
    # The proposal that materialised this rule. It is an additive idempotency key:
    # approval retries find the same logical side effect instead of appending twice.
    approval_proposal_id: str = ""
    expires_at: datetime | None = None
    enabled: bool = True

    def is_live(self, now: datetime | None = None) -> bool:
        """True when this rule should actively suppress: enabled AND not expired.

        Centralises the enabled/expiry check so the cost gate and the query builder
        honour it identically. A naive ``expires_at`` is treated as UTC."""
        if not self.enabled:
            return False
        if self.expires_at is not None:
            ref = now or datetime.now(timezone.utc)
            exp = self.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if ref.tzinfo is None:
                ref = ref.replace(tzinfo=timezone.utc)
            if exp <= ref:
                return False
        return True


class AnalystRulePolicy(BaseModel):
    """An operator's explicit, audited, revocable statement about their OWN estate.

    This is the answer to a structural dead end: for a detection whose alerts carry no
    per-case evidence (no payload, no URI, no response code), an investigation can never
    verify that THIS instance is benign, so it correctly returns ``NEEDS_HUMAN`` however
    many analyst-confirmed benign outcomes stand behind the rule. Precedent volume
    cannot fix an evidence-sufficiency judgement. An operator therefore needs a way to
    assert a RULE-LEVEL fact and have the system act on it deterministically, instead of
    repeatedly trying to persuade a model with per-case evidence the source never emits.

    Semantics, and what it deliberately is NOT:

    * A matching cluster is CLOSED with ``disposition=false_positive`` and
      ``decision_by=analyst_policy`` (:class:`~app.constants.DecisionBy`), with **no LLM
      call at all** — cheaper, faster and more honest than a per-case argument.
    * It is NOT :class:`SuppressionRule` (field==value), which DROPS matching events
      before a case exists. This closes a VISIBLE, audited case, so the declaration
      stays reviewable and reversible and the volume stays countable.
    * It is NOT :class:`RuleSuppression` (the per-rule editor's alert-storm metadata),
      which is storage-only and never drops anything.
    * It is excluded from every agent-performance statistic (FP rate, automation rate,
      auto-close health, noise funnel, agent-improvement evidence) so it can never
      flatter the agent, and it is invisible to
      ``engine.analyst_outcomes.analyst_confirmed_outcome`` so it can never become
      training evidence for the automation that it replaces.
    * ``decide()`` is untouched (#3): this is a separate operator-authored path that
      runs BEFORE any verdict exists, never a new close authority layered onto the
      verdict policy.

    Revoking is ``enabled=False`` (or an ``expires_at`` lapse, or deleting the row);
    already-closed cases stay closed and remain reopenable by an analyst as usual.
    """

    id: str = Field(default_factory=lambda: new_id("arp-"))
    # The detection rule this declaration is about. Matched against the cluster's rule
    # values after the same normalisation the tuner uses, and ALL of a cluster's rules
    # must be declared before it closes (a cluster that also fired an undeclared
    # detection is not the thing the operator declared benign).
    rule_id: str
    # Why. Required in spirit (the audit trail is the point); empty is permitted so an
    # API client is never blocked, but the Console asks for it.
    reason: str = ""
    # Optional scope: when set, the declaration applies only to that source instance.
    # Empty/None means every source.
    source_id: str | None = None
    enabled: bool = True
    # Optional risk ceiling. ``decide()`` bounds FALSE_POSITIVE auto-close with
    # ``max_risk_score``; without an equivalent here a declared rule closes at ANY
    # computed risk. ``None`` keeps the unbounded behaviour; a number lets an operator
    # say "benign here, but investigate an unusually high-scoring instance".
    max_risk_score: float | None = Field(default=None, ge=0.0, le=100.0)
    created_by: str = ""
    created_at: str = Field(default_factory=iso_now)
    expires_at: datetime | None = None

    def is_live(self, now: datetime | None = None) -> bool:
        """True when this declaration should be honoured: enabled AND not expired.

        Mirrors :meth:`SuppressionRule.is_live` exactly so the two operator off-switches
        behave identically. A naive ``expires_at`` is treated as UTC.
        """
        if not self.enabled:
            return False
        if self.expires_at is not None:
            ref = now or datetime.now(timezone.utc)
            exp = self.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if ref.tzinfo is None:
                ref = ref.replace(tzinfo=timezone.utc)
            if exp <= ref:
                return False
        return True


class PrecedentPromotionConfig(BaseModel):
    """Give analyst-confirmed precedent real weight for the SAME detection rule.

    EVIDENCE PROMOTION, not a close authority. When the rule identity under
    investigation carries a unanimous, sufficiently large body of analyst-confirmed
    benign outcomes, the investigator is told so explicitly and in STRUCTURED form —
    a code-computed count — instead of being left to infer it from a handful of
    retrieved prose snippets. The verdict still comes from the model and
    ``engine.case_manager.decide()`` still applies the auto-close policy (#3).

    Default OFF: promoting precedent changes what the model is told, and that is an
    operator decision, not something a deployment should silently acquire on upgrade.
    """

    enabled: bool = False
    # Minimum analyst-confirmed FALSE POSITIVE outcomes for the EXACT rule identity.
    min_confirmed: int = Field(default=25, ge=1, le=100000)
    # Secondary relevance floor on the retrieval RANK score of the matching precedent.
    # NOTE: with hybrid retrieval on, that score is a min-max-normalised blend of vector
    # similarity and BM25 — comparable within one retrieval, not across backends or
    # queries. RULE IDENTITY is the authoritative gate; this is only a relevance floor.
    min_similarity: float = Field(default=0.5, ge=0.0, le=1.0)
    # How many analyst-confirmed TRUE POSITIVE outcomes the rule may carry and still be
    # promotable. Default 0: a rule the analysts disagree about is not "benign here".
    max_conflicting: int = Field(default=0, ge=0, le=1000)


class PrecedentWindowConfig(BaseModel):
    """How the bounded precedent projection window is filled.

    A flat newest-N window lets ANY bulk analyst action on one rule evict every other
    rule's precedent — precedent starvation again, this time triggered by an operator
    doing exactly what the product asked of them. Stratifying round-robin across rule
    identities gives every active rule an equal floor within the same bounded window.

    Rule identity alone is not enough: INSIDE one rule's bucket the newest-first
    tiebreak has the same shape one level down, so the slots fill with whatever outcome
    the deployment currently produces most of. ``stratify_by`` is therefore an ORDERED
    list of METADATA KEYS rather than a second boolean — a boolean would bake the axis
    names into the type, while a key list keeps this block ignorant of what a rule or an
    outcome is.
    """

    size: int = Field(default=200, ge=1, le=5000)
    #: DEPRECATED alias, kept so a stored pre-``stratify_by`` preference keeps working.
    #: It is now the master switch: ``False`` turns window fairness off entirely — the
    #: axes AND the admission cap — and restores the projection scan's early exit.
    #: It does NOT restore the pre-stratification ORDERING: the globally newest-first
    #: merge across the terminal statuses, and the fair per-status scan budget, are
    #: UNCONDITIONAL. Both fix an input-ordering contract the selector always
    #: documented and the concatenated per-status pages never actually met.
    stratify_by_rule: bool = True
    #: The ordered projection METADATA KEYS to round-robin over.
    #:
    #: BOTH ground-truth axes are carried, ground truth OUTERMOST:
    #:
    #: ``outcome`` — the ANALYST-CONFIRMED label — outranks ``verdict`` because they are
    #: different facts: an analyst who overturns the agent changes the outcome and
    #: leaves the verdict alone, so ranking the model's own judgement above the human's
    #: would starve the window of exactly the corrections that are worth the most.
    #: ``outcome`` is also the only one of the two the precedent authority counts
    #: (``engine/precedent.py`` tallies outcomes, never verdicts).
    #:
    #: ``verdict`` — the model's own judgement — is nevertheless REQUIRED as the inner
    #: axis, and dropping it makes this whole block a no-op. Measured on a window of
    #: 200 drawn from a pool where a recent bulk analyst action put a run of
    #: ``outcome=false_positive / verdict=NEEDS_HUMAN`` at the head of every rule
    #: bucket: rule-only selects 0 FALSE_POSITIVE / 200 NEEDS_HUMAN, ``rule+outcome``
    #: selects 2 / 198 — indistinguishable from the defect — while ``rule+verdict``
    #: selects 92 / 108 and ``rule+outcome+verdict`` selects 94 / 106. The reason is
    #: structural: a deployment's analyst outcomes are near-uniform by construction
    #: (an analyst confirms what the detection was FOR), so ``outcome`` has almost no
    #: distinct values to round-robin over, while the compounding failure this window
    #: exists to break lives ENTIRELY in the verdict dimension.
    #:
    #: An axis with a single distinct value is skipped, so neither costs anything on a
    #: deployment where it happens to be uniform.
    #:
    #: Empty disables the AXES only. The admission cap is governed separately by
    #: ``max_transaction_fraction`` (and by the master switch above), so an empty list
    #: is NOT the same thing as plain newest-N. An axis whose values are all identical
    #: is skipped, so a single-rule or single-outcome deployment falls back to the
    #: remaining axes, and then to newest-first, by itself.
    stratify_by: list[str] = Field(
        default_factory=lambda: ["rule_identity", "outcome", "verdict"], max_length=4
    )
    #: The largest SHARE of the window one operator transaction (a bulk analyst action,
    #: or the coarse time bucket that stands in for one on cases labelled before the
    #: batch marker existed) may occupy. A FRACTION, never an absolute count, so it does
    #: not encode one deployment's volume. It is SOFT and DEFERRED: over-cap items move
    #: to the back of the ranking instead of being dropped, so the window still fills to
    #: ``size`` whenever ``size`` qualifying items exist. ``0`` or ``1.0`` = no cap.
    max_transaction_fraction: float = Field(default=0.5, ge=0.0, le=1.0)


class PrecedentFutilityConfig(BaseModel):
    """Surface rules whose precedent is abundant but is not changing the outcome.

    Read-only observability. Without it the product asks for more analyst confirmations
    indefinitely with no signal that they cannot help.
    """

    enabled: bool = True
    min_confirmed: int = Field(default=25, ge=1, le=100000)
    min_recent_cases: int = Field(default=10, ge=1, le=100000)
    max_auto_close_rate: float = Field(default=0.05, ge=0.0, le=1.0)


class PrecedentRepairConfig(BaseModel):
    """Bounds on the EXPLICIT, operator-invoked precedent TEXT-repair pass.

    Deliberately NOT on ``PrecedentWindowConfig`` and NOT on
    ``UnconfirmedPrecedentConfig``: both of those are dumped into the corpus SOURCE
    SIGNATURE, so a field added there changes the signature bytes for every
    deployment on upgrade and re-embeds the whole corpus at the operator's expense.
    These are bounds on a maintenance pass, not a projection policy, so they must
    never be able to trigger a reprojection.

    Both thresholds are ADAPTIVE by default: ``0`` means "derive it from the
    configured precedent window", so a deployment running a larger window gets a
    proportionally larger allowance without anybody encoding one estate's volume here.

    Nothing in this block is read by ``engine.case_manager.decide()`` (#3).
    """

    #: How many chunks ONE run may evict before the collapse guard even considers the
    #: run large. ``0`` derives it from the precedent window size.
    eviction_floor: int = Field(default=0, ge=0, le=100000)
    #: The share of a tier's STORED chunks one run may evict. Combined with the floor
    #: by AND, so lowering this cannot open the guard: at ``0.0`` EVERY eviction is
    #: above the share and the floor alone decides. There is no value that disables it.
    eviction_fraction: float = Field(default=0.25, ge=0.0, le=1.0)


class PrecedentConfig(BaseModel):
    """Rule-identity precedent: promotion, window fairness and futility reporting.

    Nothing in this block is read by ``engine.case_manager.decide()`` (#3).
    """

    promotion: PrecedentPromotionConfig = Field(default_factory=PrecedentPromotionConfig)
    window: PrecedentWindowConfig = Field(default_factory=PrecedentWindowConfig)
    futility: PrecedentFutilityConfig = Field(default_factory=PrecedentFutilityConfig)
    #: Bounds on the explicit text-repair pass. Not part of the corpus source
    #: signature (see :class:`PrecedentRepairConfig`).
    repair: PrecedentRepairConfig = Field(default_factory=PrecedentRepairConfig)
    # How long the per-rule corpus distribution may be reused before it is recomputed.
    # 0 disables the cache (recompute on every investigation).
    distribution_ttl_seconds: int = Field(default=300, ge=0, le=3600)


class AssetNetwork(BaseModel):
    """An internal-asset network: every IP inside ``cidr`` carries ``criticality``
    in the deterministic risk score's asset_criticality component (Section 6.2)."""

    cidr: str
    criticality: float = Field(default=0.0, ge=0.0, le=100.0)


class CrossSourceCorrelationConfig(BaseModel):
    """Optional, GLOBAL cross-source correlation (Wave 5 / F6).

    Default ``enabled=True`` (see below); a single-source path stays byte-identical
    because the pass is a no-op there. When enabled, a SECOND pass groups OPEN
    cases/clusters that share an entity (ip/host/user/file_hash/domain) within
    ``time_window_seconds`` ACROSS ``min_sources`` or more DISTINCT sources. It NEVER
    force-merges: the per-cluster 1:1 signature stays intact (#4); it only ADDS ``related_case_ids`` +
    ``cross_source_cluster_id`` to the cases, surfacing them as RELATED.

    ``entity_keys`` lists the cross-source entity types considered (a superset of the
    per-rule ladder; ``file_hash``/``domain`` are extra keys read from the raw event).

    Defaults ON (Autopilot overhaul): $0, additive ``related_case_ids`` links only, and a
    single-source tenant is a no-op — a multi-source tenant automatically sees
    related-across-sources links with no downside (#3/#4 untouched).
    """

    enabled: bool = True
    time_window_seconds: int = Field(default=300, ge=1)
    min_sources: int = Field(default=2, ge=2)
    entity_keys: list[str] = Field(
        default_factory=lambda: ["ip", "host", "user", "file_hash", "domain"]
    )


class DemoConfig(BaseModel):
    """Demo Mode (Wave 5) — a first-class, reversible, fully ISOLATED tenant state.

    Default ``mode='off'`` so the suite behaves byte-for-byte as production out of
    the box. When ``mode != 'off'`` the suite SHOWCASES the whole product with
    believable synthetic data that is generated DETERMINISTICALLY from ``seed`` and
    flows through the REAL pipeline — but every write lands in a SEPARATE in-memory
    store and a deterministic MOCK LLM, so demo is $0, isolated, and one-flip
    reversible:

    * ``off``     — disabled (the default). Real cases/metrics/cost are served.
    * ``seeded``  — a static synthetic spread (a backdated history of finished cases
                    + a benign baseline) is pre-generated at enable; no live ticking.
    * ``live``    — ``seeded`` PLUS a background ``DemoSimulator`` that emits a bounded,
                    diurnal-scaled batch each jittered tick. At each source-alert
                    interval, ``incident_rate`` is the chance of a coherent ATT&CK
                    storyline; otherwise one low-confidence native alert is emitted.

    ``run_id`` is stamped at enable and every case is tagged ``demo`` plus a run tag
    inside the physically separate store, so disable can drop the whole stack and the
    real state returns intact. Public API inputs and runtime work are bounded. The
    persisted timing/rate fields intentionally retain their legacy open upper range
    so an older saved Preferences document remains loadable after upgrade.
    """

    mode: Literal["off", "seeded", "live"] = "off"
    seed: int = 1337
    run_id: str = ""                       # stamped at enable; "" when off
    history_days: int = Field(default=14, ge=0, le=365)
    tick_seconds: float = Field(default=10.0, gt=0.0)
    tick_jitter: float = Field(default=0.3, ge=0.0, le=1.0)
    incident_rate: float = Field(default=0.05, ge=0.0, le=1.0)

    # --- Demo overhaul: four-source rates + pre-seed + forced capabilities (additive,
    # defaulted, NO migration — an absent block deserialises byte-identically). ---
    # The SIEM segment is a low-volume ALERT feed: one benign alert (or, with
    # probability ``incident_rate``, one storyline ignition) every ~2 min. The two
    # knobs COMPOSE: ``alert_interval_seconds`` is the source-alert cadence and
    # ``incident_rate`` is the chance at each alert interval of a storyline instead.
    alert_interval_seconds: float = Field(default=120.0, gt=0.0)
    # A logical benign-event throughput target (events/sec) across all four sources.
    # DemoSimulator materialises a bounded batch transiently, feeds it straight into the
    # cheap-first ``event_detection.funnel()`` (which pre-aggregates into bounded
    # per-(signature, bucket) sketches) and drops the raw list, so memory is bounded
    # by the sketch size, never by retained events.
    event_rate_per_second: float = Field(default=40.0, ge=0.0)
    # Pre-seed on enable(): a tight "just happened" window, separate from the backdated
    # ``history_days`` spread — ``preseed_case_count`` cases that "just arrived" plus
    # ``preseed_event_count`` events already batch-processed (counted in noise/metrics).
    preseed_recent_minutes: int = Field(default=10, ge=0, le=120)
    preseed_case_count: int = Field(default=3, ge=0, le=20)
    preseed_event_count: int = Field(default=100, ge=0, le=2000)
    # Force threshold_tuning / baseline / campaign / threshold_automation ON for the
    # DEMO SANDBOX ONLY while demo is engaged (never touches the real prefs these are
    # read from — see DemoStack._demo_prefs). Default True so "ALL capabilities ON in
    # demo" is the out-of-the-box behaviour; set False to inherit the live tenant's
    # (default-OFF) capability config for a "my real automation, demo data" walkthrough.
    force_capabilities: bool = True

    @property
    def active(self) -> bool:
        """True when demo mode is engaged (seeded OR live)."""
        return self.mode != "off"


class IndexPattern(BaseModel):
    """One FEED a source reads — an index pattern plus the per-feed config that
    governs how its events are read, correlated and auto-forwarded (Wave 6).

    A single source (e.g. one ELK cluster) typically has SEVERAL feeds: an alerts
    feed (``role=alerts`` — every detection triaged), an all-events feed
    (``role=events`` — correlate → auto-forward only on the allowlist) and an
    ignore feed (``role=ignore`` — muted, dropped entirely at ingest). The wire key
    stays ``config['index_patterns']`` and the class name stays ``IndexPattern`` to
    avoid a breaking rename; ``feeds()`` is the canonical accessor that returns these.

    BACK-COMPAT IS PARAMOUNT. Every field is Optional+defaulted so a stored legacy
    entry — ``{pattern, role, auto_correlate}`` OR a bare ``"all-logs-*"`` string —
    still validates and yields IDENTICAL effective behaviour:

      * ``id`` — lazy ``slug(pattern)`` when blank (deterministic; no migration).
      * ``role`` — ``events`` default; ``alerts`` auto-forwards; ``ignore`` drops.
      * ``query`` — a connector-native filter the operator authors (TRUSTED, #9 — it
        is operator config, NOT log-derived; still never interpolated into a prompt).
      * ``field_mapping`` — per-feed override; falls back to source-level then global.
      * ``message_field`` — per-feed message column override (falls back the same way).
      * ``severity_floor`` — OCSF severity_id 1-6: below it, an event is NOT
        auto-forwarded BUT is STILL correlated + live-tailed (NEVER dropped, #4).
      * ``correlate`` — the per-feed "Auto-Correlate" toggle (legacy ``auto_correlate``
        is mapped onto this); FALSE → candidate-only (manual triage), still correlated.
      * ``auto_investigate`` — None → DERIVED from role/legacy ``auto_correlate``
        (``role=='alerts' or legacy auto_correlate``); set True/False to pin it.
      * ``poll_interval_seconds`` — per-feed schedule override (None → source/global).
      * ``label`` — a human display label for the feed.

    The legacy ``auto_correlate`` attribute is preserved (read-only property aliasing
    ``correlate``) so every existing call site keeps working unchanged."""

    # ``role`` etc. are plain data, not Pydantic config — and we accept legacy keys
    # (``auto_correlate``) that are not declared fields, so we ignore extras silently.
    model_config = {"protected_namespaces": (), "extra": "ignore"}

    pattern: str
    id: str = ""
    role: IndexRole = IndexRole.EVENTS
    enabled: bool = True
    query: str | None = None
    field_mapping: dict[str, Any] = Field(default_factory=dict)
    message_field: str | None = None
    severity_floor: int | None = None
    correlate: bool = True
    auto_investigate: bool | None = None
    poll_interval_seconds: int | None = None
    label: str = ""

    @model_validator(mode="before")
    @classmethod
    def _accept_legacy(cls, data: Any) -> Any:
        """Accept a bare-string entry and the legacy ``auto_correlate`` key.

        A bare ``"all-logs-*"`` string becomes ``{pattern: ...}``. A legacy
        ``{pattern, role, auto_correlate}`` dict maps ``auto_correlate`` onto
        ``correlate`` (only when ``correlate`` is not explicitly present), so an old
        config validates and the per-feed "Auto-Correlate" toggle reads identically."""
        if isinstance(data, str):
            return {"pattern": data}
        if isinstance(data, dict):
            d = dict(data)
            if "auto_correlate" in d and "correlate" not in d:
                d["correlate"] = d["auto_correlate"]
            return d
        return data

    @model_validator(mode="after")
    def _derive_id(self) -> "IndexPattern":
        """Lazily slug the id from the pattern when blank (deterministic, no migration)."""
        if not self.id:
            object.__setattr__(self, "id", slug(self.pattern))
        return self

    @property
    def auto_correlate(self) -> bool:
        """Legacy alias for ``correlate`` — keeps every existing call site working."""
        return self.correlate

    def effective_auto_investigate(self) -> bool:
        """Whether a cluster touching ONLY this feed auto-forwards to investigation.

        ``auto_investigate`` pins it when set; otherwise it is DERIVED to preserve
        legacy behaviour EXACTLY: an alerts-role feed auto-forwards (bypassing the
        allowlist) and an events-role feed auto-forwards only when ``correlate`` is on
        (the legacy ``auto_correlate`` semantics). An ignore feed never auto-forwards
        (it is dropped before this is consulted)."""
        if self.auto_investigate is not None:
            return self.auto_investigate
        if self.role == IndexRole.IGNORE:
            return False
        return self.role == IndexRole.ALERTS or self.correlate


# Feed is the canonical NAME for the per-feed model; the class is still called
# ``IndexPattern`` to keep the config wire key + every existing import unchanged
# (no breaking rename). New code may use either name interchangeably.
Feed = IndexPattern


def upgrade_feed(raw: Any) -> dict[str, Any]:
    """Pure migration of a LEGACY feed entry to the richer Feed dict (Wave 6).

    Accepts a bare ``"all-logs-*"`` string OR a legacy ``{pattern, role,
    auto_correlate}`` dict (or an already-rich Feed dict) and returns a plain dict
    with the derived ``id`` + the split ``correlate``/``auto_investigate`` filled in,
    yielding IDENTICAL effective behaviour:

      * ``id = slug(pattern)`` (deterministic),
      * ``correlate = legacy auto_correlate`` (default True),
      * ``auto_investigate = (role == 'alerts') or legacy auto_correlate``.

    Pure + side-effect-free: it never mutates the input and is safe to call on an
    already-upgraded entry (idempotent). NO config migration is performed anywhere —
    this exists so the UI / tests can resolve the effective shape on demand."""
    if isinstance(raw, str):
        raw = {"pattern": raw}
    if not isinstance(raw, dict):
        return {}
    d = dict(raw)
    pattern = str(d.get("pattern") or "")
    role = str(d.get("role") or "events").lower()
    if role not in ("events", "alerts", "ignore"):
        role = "events"
    # Legacy split: auto_correlate → correlate; auto_investigate derived if unset.
    if "correlate" in d:
        correlate = bool(d["correlate"])
    elif "auto_correlate" in d:
        correlate = bool(d["auto_correlate"])
    else:
        correlate = True
    ai = d.get("auto_investigate")
    if ai is None:
        ai = (role == "alerts") or correlate
    out: dict[str, Any] = {
        "id": str(d.get("id") or slug(pattern)),
        "pattern": pattern,
        "role": role,
        "enabled": bool(d.get("enabled", True)),
        "correlate": correlate,
        "auto_investigate": bool(ai),
    }
    # Carry through the optional richer fields when present (no defaults injected so
    # the dict stays minimal for a legacy entry).
    for k in ("query", "field_mapping", "message_field", "severity_floor",
              "poll_interval_seconds", "label"):
        if k in d and d[k] is not None:
            out[k] = d[k]
    return out


# --------------------------------------------------------------------------- #
# SEEDED severity-ladder ceiling — the suite's ONE piece of built-in vendor severity
# knowledge, and the ONLY place it appears.
#
# It is a SEED, not behaviour: it is written once into a source's editable
# ``severity_scale_max`` when that source is created (or adopted on its next load, if
# it has no declaration yet), and from that moment every severity surface reads the
# declared NUMBER. No read path anywhere branches on ``source_type``, and this is not a
# lookup table — there is exactly one seeded connector, and an operator who disagrees
# simply declares a different ceiling, which the seed then leaves alone.
#
# Wazuh asserts severity as ``rule.level`` on a 0..16 ladder (level 12 is CRITICAL there,
# which a 0..100 reading would mislabel LOW). Sourced from the Wazuh rules
# classification documentation; operators running a customised rule set should declare
# their own ceiling.
SEEDED_SCALE_SOURCE_TYPE = SourceType.WAZUH
SEEDED_SEVERITY_SCALE_MAX = 16.0


class SourceInstance(BaseModel):
    """One configured log source (a connector instance).

    This is what makes the suite multi-source: an operator adds N sources (an
    Elasticsearch, a Splunk, a Wazuh, a webhook, …) via the first-run wizard, each
    backed by a connector (``backend/app/connectors/``). ``config`` holds the
    connector's NON-secret settings (host, index/topic, entity field mappings,
    bind port, …); secret VALUES never live here — only the names of the secret
    fields that have been configured (``configured_secrets``). Secret values live
    in the secret tier keyed ``<id>.<field>`` and the UI only ever sees
    ``configured ✓`` (non-negotiable #10).

    An empty ``Preferences.sources`` preserves today's behaviour byte-for-byte:
    the single implicit Elasticsearch source wired from ``Secrets``.
    """

    # ``source_type`` etc. are plain data, not Pydantic config — disable the guard.
    model_config = {"protected_namespaces": ()}

    id: str
    source_type: SourceType
    display_name: str = ""
    enabled: bool = True
    ingest_mode: IngestMode = IngestMode.PULL
    # The primary log surface the agent's es_query tool + poller read from. Exactly
    # one enabled source should be primary; ``primary_source`` falls back gracefully.
    is_primary: bool = False
    config: dict[str, Any] = Field(default_factory=dict)        # non-secret connector config
    configured_secrets: list[str] = Field(default_factory=list)  # secret field names set (not values)
    # The operator-DECLARED ceiling of this source's NATIVE severity ladder — the single
    # number that describes any ladder (0..10, 0..16, 0..1000). Every severity surface
    # projects a raw source severity through ONE formula,
    # ``min(100, max(0, raw / severity_scale_max * 100))``
    # (:func:`app.ocsf.model.project_severity_magnitude`).
    #
    # ``None`` means UNDECLARED: the projection then uses
    # ``constants.DEFAULT_SEVERITY_SCALE_MAX`` (100), i.e. the IDENTITY on the canonical
    # OCSF ``severity_score`` every normaliser already emits. That is the honest default —
    # with no declaration there is no evidence the number means anything other than what
    # it says, and guessing a ladder from a value's magnitude is the bug this field
    # retires. Optional + defaulted, so EVERY already-stored source config still
    # validates unchanged (no migration, no backfill).
    #
    # Strictly positive AND FINITE: a zero/negative ceiling can never divide, and an
    # infinite one would silently read every severity as 0 while still claiming the
    # source asserted it (see the coercing validator below, and the fail-open guard
    # inside the projection itself).
    severity_scale_max: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    created_at: str = Field(default_factory=iso_now)
    updated_at: str = Field(default_factory=iso_now)

    @field_validator("severity_scale_max", mode="before")
    @classmethod
    def _coerce_severity_scale_max(cls, value: Any) -> Any:
        """Fail-open coercion of a stored ceiling: anything unusable reads UNDECLARED.

        A hand-edited / legacy config carrying ``0``, a negative, ``""``, a non-numeric
        or a NON-FINITE (``inf``/``nan``) ceiling must not make the whole Preferences
        document unloadable — it degrades to ``None`` (undeclared → the default 100
        identity projection), exactly as if the operator had never declared one. The
        strict ``gt=0``/``allow_inf_nan=False`` bounds above still reject an explicit bad
        value on the typed API boundary (``SourceUpsert``).

        ``inf`` matters as much as ``0`` here: it passes every ``> 0`` test, divides
        without raising, and would read EVERY severity from that source as ``0.0``
        (Informational) while the API echoed the ceiling back as JSON ``Infinity``."""
        if value is None or isinstance(value, bool):
            return None
        try:
            num = float(value)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(num) or num <= 0:
            return None
        return num

    @model_validator(mode="after")
    def _seed_severity_scale_max(self) -> "SourceInstance":
        """SEED (never override) the declared ceiling for a connector we ship knowledge of.

        This is where the suite's only piece of vendor severity knowledge lives, and it
        lives here DELIBERATELY: at source construction/validation time, as a seeded
        DEFAULT the operator may edit, NOT as a runtime lookup table consulted on every
        read. Nothing downstream branches on ``source_type`` any more — the projection
        reads one number.

        Idempotent + no-op-safe: it fires only when the ceiling is still UNDECLARED, so
        it seeds a newly created source AND adopts an already-stored one on its next
        load, and it can never overwrite an operator's own declaration. It is not a
        migration: no stored document is rewritten until the operator next saves that
        source. To choose a different ceiling, declare one; the seed then stands aside."""
        if self.severity_scale_max is None and self.source_type == SEEDED_SCALE_SOURCE_TYPE:
            object.__setattr__(self, "severity_scale_max", SEEDED_SEVERITY_SCALE_MAX)
        return self

    def index_patterns(self) -> list[IndexPattern]:
        """The configured FEEDS for this source (canonical parser).

        Reads ``config["index_patterns"]`` — a list of richer ``Feed`` dicts AND/OR
        the legacy ``{pattern, role, auto_correlate}`` dicts AND/OR bare strings, all
        of which validate to :class:`IndexPattern` (Wave 6). A malformed entry is
        skipped (as today). Falls back to the single ``config["data_view_pattern"]``
        (role=events) when none is configured. Empty when neither is set (caller uses
        global prefs). ``feeds()`` is the canonical alias for this method."""
        raw = self.config.get("index_patterns")
        out: list[IndexPattern] = []
        if isinstance(raw, list):
            for item in raw:
                if isinstance(item, dict) and item.get("pattern"):
                    try:
                        out.append(IndexPattern.model_validate(item))
                    except Exception:  # noqa: BLE001 — skip a malformed entry
                        continue
                elif isinstance(item, str) and item:
                    out.append(IndexPattern(pattern=item))
        if out:
            return out
        dv = self.config.get("data_view_pattern")
        if dv:
            return [IndexPattern(pattern=str(dv))]
        return []

    def feeds(self) -> list[IndexPattern]:
        """Canonical accessor for this source's resolved feeds (Wave 6).

        Identical to :meth:`index_patterns` — the wire key + class name are kept to
        avoid a breaking rename; this is the name new code should call."""
        return self.index_patterns()

    def live_data_view(self) -> str:
        """The comma-joined union of all ENABLED, NON-IGNORE feed patterns (Wave 6).

        This is what should be synced into ``config['data_view_pattern']`` so the
        legacy single-pattern fallback (and any reader of ``data_view_pattern``) sees
        the live log surface MINUS the muted ignore feeds. Empty when no feeds are
        configured — the caller keeps the existing ``data_view_pattern`` unchanged."""
        live = [f.pattern for f in self.index_patterns()
                if f.enabled and f.role != IndexRole.IGNORE and f.pattern]
        # Preserve order + de-dupe.
        return ",".join(dict.fromkeys(live))

    def entity_strategy(self) -> EntityStrategy | None:
        """This source's entity-resolution strategy override, or None (use global)."""
        val = self.config.get("entity_strategy")
        if not val:
            return None
        try:
            return EntityStrategy(str(val))
        except ValueError:
            return None

    def auto_correlate(self) -> bool:
        """The per-SOURCE "Auto-Correlate" toggle (Wave 5 / F6). Defaults TRUE so a
        source's clusters auto-forward to investigation exactly as today. When the
        operator sets ``config["auto_correlate"] = False``, this source's clusters
        are correlated into clusters but NOT auto-forwarded (manual triage only) —
        they still register as candidate cases (nothing is dropped, #4). A missing /
        non-bool value reads as TRUE (back-compat)."""
        val = self.config.get("auto_correlate")
        if val is None:
            return True
        if isinstance(val, bool):
            return val
        return str(val).strip().lower() not in ("false", "0", "no", "off")

    def pattern_auto_correlate(self, pattern: str | None) -> bool:
        """The per-SUB-SOURCE (index pattern) "Auto-Correlate" toggle. Returns the
        ``auto_correlate`` flag of the configured :class:`IndexPattern` whose
        ``pattern`` equals ``pattern``; TRUE when there is no matching configured
        pattern (back-compat — an unconfigured/legacy sub-source auto-forwards)."""
        if not pattern:
            return True
        for ip in self.index_patterns():
            if ip.pattern == pattern:
                return ip.auto_correlate
        return True


#: The keys of a stored ``RBACConfig`` dump written before Round 14 (every one is
#: present in a persisted block; a constructed block usually names a subset).
_RBAC_PERSISTED_MARKERS: tuple[str, ...] = (
    "enabled", "default_role", "roles", "custom_roles", "resources", "denies",
)


class RBACConfig(BaseModel):
    """Role-based access control configuration (Wave 1 / F2).

    ``enabled`` defaults to ``False`` for full back-compat: when auth is ON but RBAC
    is OFF, every authenticated user is treated as ``super_admin`` (so an existing
    single-admin deployment is unchanged). When RBAC is ON, the permission matrix in
    ``app/rbac/policy.py`` (deep-merged with any ``roles`` overrides here) is
    enforced on every gated action. ``roles`` is an ADDITIVE override: a
    role/resource not mentioned keeps its built-in default.
    """

    enabled: bool = False
    default_role: str = "analyst_tier1"
    # role -> resource -> [actions]; an empty dict means "use the built-in matrix".
    roles: dict[str, dict[str, list[str]]] = Field(default_factory=dict)
    # --- Round 3 CUSTOM ROLES (ALL additive + defaulted empty → ``effective_matrix()``
    # is byte-identical until an operator adds one). ``custom_roles`` carries
    # :class:`app.models.CustomRole`-shaped dicts (name/inherits/grants/denies); kept
    # as loose dicts here to avoid a config↔models import cycle (Wave 1 of Round 3
    # validates + resolves them into the effective matrix). ``resources`` is an
    # OVERRIDE map (role -> resource -> [actions]) layered like ``roles`` but for the
    # custom-role resolution path, and ``denies`` (role -> resource -> [actions])
    # REMOVES permissions (deny wins). All empty out of the box. ---
    custom_roles: list[dict[str, Any]] = Field(default_factory=list)
    resources: dict[str, dict[str, list[str]]] = Field(default_factory=dict)
    denies: dict[str, dict[str, list[str]]] = Field(default_factory=dict)
    # Round 14 (SPEC §3.7, E8): the grant vocabulary these maps were written in. A
    # stored block without it (or below 2) predates the runbook vocabulary: on load
    # its ``runbooks:manage`` grants also gain ``runbooks:publish`` (and a deny of it
    # also denies publish) ONCE, then the block is stamped, so a later removal of
    # ``publish`` sticks. The ``playbooks`` -> ``runbooks`` alias applies always: on
    # that first load it is unioned into ``runbooks``; after it a ``runbooks`` entry
    # that is present is authoritative (the alias maps only where it is absent), so a
    # narrowing of ``runbooks`` sticks beside the ``playbooks`` key the load kept.
    rbac_grants_version: int = Field(default=RBAC_GRANTS_VERSION, ge=0)

    @model_validator(mode="before")
    @classmethod
    def _normalise_grant_layers(cls, data: Any) -> Any:
        """Apply the Round 14 grant aliases to every stored layer (SPEC §3.7):
        ``roles`` (REPLACE semantics per role, :func:`normalise_role_overrides`),
        ``resources`` (additive), ``denies`` and each custom role's ``grants`` and
        ``denies``. Runs on load and on every
        write (the settings PUT validates the merged document), BEFORE the matrix
        resolver could skip the retired resource. The once-only ``publish`` rule
        applies to a block stored before Round 14 (it carries the full set of stored
        keys but no current ``rbac_grants_version``); a constructed block (a subset of
        keys, as code and tests build one) is read in the current vocabulary. So is a
        block that names an action only Round 14 has (``runbooks:run``,
        ``runbooks:publish``, ``audit:export``) in any layer: a build from before
        Round 14 drops the unknown stamp on its next save but keeps the maps, so a
        downgrade, a save and a re-upgrade never re-run the once-only rules over a
        Round 14 choice (:func:`app.rbac.policy.rbac_layers_name_round14_actions`).
        Pure on a copy; never raises (a malformed layer is passed through for normal
        validation to report)."""
        if not isinstance(data, dict):
            return data
        legacy = (
            grants_version_is_legacy(data.get("rbac_grants_version"))
            and all(key in data for key in _RBAC_PERSISTED_MARKERS)
            and not rbac_layers_name_round14_actions(data)
        )
        out = dict(data)
        if isinstance(out.get("roles"), dict):
            # REPLACE semantics: an override naming one of the two procedure
            # resources keeps the other's pre-Round 14 default (no silent loss).
            out["roles"] = normalise_role_overrides(out["roles"], legacy=legacy)
        if isinstance(out.get("resources"), dict):
            out["resources"] = normalise_role_grant_map(out["resources"], legacy=legacy)
        if isinstance(out.get("denies"), dict):
            out["denies"] = normalise_role_grant_map(out["denies"], legacy=legacy, deny=True)
        if isinstance(out.get("custom_roles"), list):
            out["custom_roles"] = [
                normalise_custom_role(spec, legacy=legacy) for spec in out["custom_roles"]
            ]
        # A stamp a newer build wrote is kept (this build only reads it as current),
        # so a rollback and a save never lower it and re-run a newer once-only rule.
        stored_stamp = data.get("rbac_grants_version")
        newer = (
            isinstance(stored_stamp, int)
            and not isinstance(stored_stamp, bool)
            and stored_stamp > RBAC_GRANTS_VERSION
        )
        out["rbac_grants_version"] = stored_stamp if newer else RBAC_GRANTS_VERSION
        return out


def _remember_repair_bool(raw: Any, default: bool) -> bool:
    """A stored boolean, repaired: real bools pass, common string/int spellings map,
    anything else becomes ``default`` (never raises)."""
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, str):
        text = raw.strip().lower()
        if text in ("true", "1", "yes", "on"):
            return True
        if text in ("false", "0", "no", "off"):
            return False
        return default
    if isinstance(raw, int):
        return bool(raw)
    return default


def _remember_repair_int(raw: Any) -> int | None:
    """A stored integer, repaired: ints/finite floats/numeric strings parse, bools and
    anything else return ``None`` (the caller substitutes its default)."""
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw
    if isinstance(raw, float) and math.isfinite(raw):
        return int(raw)
    if isinstance(raw, str):
        try:
            return int(float(raw.strip()))
        except (TypeError, ValueError, OverflowError):
            return None
    return None


class RememberMePolicy(BaseModel):
    """The "Remember me" sign-in policy (Round 12, SPEC D14 / §3.1).

    A remembered sign-in gets a PERSISTENT session cookie whose ``Max-Age`` (and the
    JWT ``exp``) equal ``duration_seconds``; the session-registry row carries
    ``remember: true`` and is judged against this policy's limits instead of the
    standard ``idle_timeout`` / ``absolute_lifetime``. The server registry stays the
    authority (NIST SP 800-63B-4 §5.1: cookie expiry is never relied upon).

    * ``enabled`` — offer "Remember me" on the sign-in page (default ON). Turning it
      off makes existing remembered sessions fall back to the standard limits.
    * ``duration_seconds`` — how long a remembered device stays signed in before a
      full sign-in (password + MFA) is required. 1 h .. 24 h, default 24 h (the
      NIST AAL2 overall-timeout ceiling). The UI offers 6 / 12 / 24 h presets. The
      24 h maximum also keeps the session prune-grace invariant
      (``stores.sessions._PRUNE_GRACE_SECONDS`` must exceed every token lifetime).
    * ``idle_seconds`` — optional inactivity limit for remembered sessions. ``None``
      means no separate limit: remembered sessions then use the STANDARD
      ``idle_timeout`` (so an upgrade never loosens a stricter stored policy). The
      remembered absolute limit is likewise capped by ``absolute_lifetime``
      (``app.auth.session_limits``).
    * ``excluded_roles`` — roles that are never remembered (e.g. ``super_admin``).
    * ``allow_insecure_http`` — allow a persistent cookie on a plain-HTTP,
      non-loopback console (not recommended; off by default).

    Stored values are REPAIRED, never rejected (the ``chat_agent`` convention): the
    preference loaders answer any validation error with full defaults, so one bad
    number must never reset the whole configuration. A live settings WRITE is
    validated strictly instead (``routes._reject_out_of_range_remember_me`` answers
    an out-of-range or malformed value with 422), so an administrator never gets a
    looser policy than the one they asked for."""

    enabled: bool = True
    duration_seconds: int = Field(default=86_400, ge=3_600, le=86_400)
    idle_seconds: int | None = Field(default=None, ge=300, le=86_400)
    excluded_roles: list[str] = Field(default_factory=list, max_length=50)
    allow_insecure_http: bool = False

    _DURATION_BOUNDS: ClassVar[tuple[int, int]] = (3_600, 86_400)
    _IDLE_BOUNDS: ClassVar[tuple[int, int]] = (300, 86_400)
    _MAX_ROLES: ClassVar[int] = 50

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, RememberMePolicy):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning(
                    "Preferences.session_policy.remember_me was %s; using defaults",
                    type(data).__name__,
                )
            return {}
        out: dict[str, Any] = dict(data)
        if "enabled" in out:
            out["enabled"] = _remember_repair_bool(out["enabled"], True)
        if "allow_insecure_http" in out:
            out["allow_insecure_http"] = _remember_repair_bool(out["allow_insecure_http"], False)
        if "duration_seconds" in out:
            lo, hi = cls._DURATION_BOUNDS
            value = _remember_repair_int(out["duration_seconds"])
            repaired = 86_400 if value is None else min(max(value, lo), hi)
            if repaired != out["duration_seconds"]:
                logger.warning(
                    "Preferences.session_policy.remember_me.duration_seconds=%r is invalid "
                    "or outside %d..%d; repaired to %d",
                    out["duration_seconds"], lo, hi, repaired,
                )
            out["duration_seconds"] = repaired
        if "idle_seconds" in out:
            raw_idle = out["idle_seconds"]
            value = None if raw_idle is None else _remember_repair_int(raw_idle)
            if value is None or value <= 0:
                out["idle_seconds"] = None  # 0 / blank / malformed = no separate limit
            else:
                lo, hi = cls._IDLE_BOUNDS
                out["idle_seconds"] = min(max(value, lo), hi)
        if "excluded_roles" in out:
            raw_roles = out["excluded_roles"]
            if isinstance(raw_roles, str):
                raw_roles = [r for r in raw_roles.split(",")]
            roles: list[str] = []
            if isinstance(raw_roles, (list, tuple, set)):
                for item in raw_roles:
                    if not isinstance(item, str):
                        continue
                    name = item.strip()[:64]
                    if name and name not in roles:
                        roles.append(name)
            out["excluded_roles"] = roles[: cls._MAX_ROLES]
        return out


class SessionPolicyConfig(BaseModel):
    """Token / session lifetime + step-up policy (Wave 3: sessions & access policy).

    UI-editable; mirrors ``MfaConfig`` (a small tuning block on Preferences — NO
    secrets). The values gate the async session check in ``require_auth`` (idle +
    absolute expiry) and the ``require_fresh_auth`` step-up window. The JWT signature
    remains the root of trust; these only ADD revocation + expiry semantics.

    Defaults are DELIBERATELY GENEROUS so an existing auth-on deployment (and the
    existing auth-on tests that mint tokens directly) never expire mid-run:

    * ``access_ttl`` — short-lived ACCESS-token lifetime (seconds). Informational for
      the registry (the JWT carries its own ``exp`` via ``auth_token_hours``); a
      refresh rotates within this window. Default 1h.
    * ``idle_timeout`` — a session with no activity for this long is rejected
      (``now > last_active + idle_timeout``). Default 12h (generous).
    * ``absolute_lifetime`` — a session older than this is rejected regardless of
      activity (``now > created_at + absolute_lifetime``). Default 30 days.
    * ``refresh_ttl`` — refresh-token lifetime (seconds). Default 30 days.
    * ``sudo_reauth_window`` — how recently the user must have re-authenticated for a
      step-up-gated (``require_fresh_auth``) action. Default 10 min.
    * ``notify_on_new_device`` / ``notify_on_terminate`` — best-effort operator
      notifications on a first-seen device / a session termination (default OFF).
    * ``remember_me`` — the Round-12 "Remember me" policy (:class:`RememberMePolicy`).
      The standard ``idle_timeout`` / ``absolute_lifetime`` keep governing every
      sign-in that was not remembered (a browser-session cookie).
    """

    access_ttl: int = Field(default=3600, ge=60)             # 1h
    idle_timeout: int = Field(default=43_200, ge=300)        # 12h (generous)
    absolute_lifetime: int = Field(default=2_592_000, ge=3600)  # 30 days
    refresh_ttl: int = Field(default=2_592_000, ge=300)      # 30 days
    sudo_reauth_window: int = Field(default=600, ge=30)      # 10 min step-up window
    notify_on_new_device: bool = False
    notify_on_terminate: bool = False
    remember_me: RememberMePolicy = Field(default_factory=RememberMePolicy)


class MfaConfig(BaseModel):
    """Multi-factor (TOTP) configuration (Wave 2 / F3).

    MFA is per-user opt-in; this block only tunes issuer/format + optional
    role-level enforcement. NO secrets live here (the per-user TOTP secret lives
    obfuscated on the User record; the obfuscation key is in the SECRET tier).
    ``issuer`` (blank → branding.org_name → "Agentic SOC") labels the authenticator
    entry. ``enforce_for_roles`` lists roles for which a password login is treated as
    requiring MFA even before the user enrolled (they'll be prompted to set it up)."""

    issuer: str = ""
    digits: int = Field(default=6, ge=6, le=8)
    period: int = Field(default=30, ge=10, le=120)
    enforce_for_roles: list[str] = Field(default_factory=list)


class SSOProvider(BaseModel):
    """One configured OIDC provider (Wave 2 / F4).

    The client SECRET is NOT here — it lives in the SECRET tier
    (``Secrets.sso_client_secrets[id]``); this model carries only non-secret
    configuration. ``type`` selects a discovery preset (google/microsoft) or a
    generic operator-supplied ``discovery_url``."""

    id: str
    type: Literal["google", "microsoft", "generic"] = "generic"
    display_name: str = ""
    enabled: bool = True
    client_id: str = ""
    tenant: str | None = None            # microsoft: common/organizations/{guid}
    discovery_url: str | None = None     # generic: operator-supplied
    scopes: str = "openid email profile"
    allowed_domains: list[str] = Field(default_factory=list)
    allowed_tenants: list[str] = Field(default_factory=list)
    group_claim: str | None = None
    group_role_map: dict[str, str] = Field(default_factory=dict)
    auto_create_users: bool = False
    default_role: str = "analyst_tier1"


class SSOConfig(BaseModel):
    """SSO (OIDC) configuration (Wave 2 / F4). Default OFF — full back-compat."""

    enabled: bool = False
    providers: list[SSOProvider] = Field(default_factory=list)

    def enabled_providers(self) -> list[SSOProvider]:
        """The configured providers that are enabled (when SSO is on)."""
        if not self.enabled:
            return []
        return [p for p in self.providers if p.enabled]

    def get(self, provider_id: str) -> "SSOProvider | None":
        return next((p for p in self.providers if p.id == provider_id), None)


class NotificationChannelConfig(BaseModel):
    """One configured notification channel (F5).

    NON-SECRET configuration only: the SMTP password / API key / sensitive webhook
    URL lives in the SECRET tier (``Secrets.notification_secrets[id]``, env/in-memory)
    and is resolved into the channel at send time — never persisted here, never
    returned to the UI (#10). ``config`` carries the type-specific NON-secret fields:

    * ``email``  — provider, host, port, security, username, from_addr, recipients[],
                   region (SES)
    * ``slack`` / ``teams`` / ``webhook`` — the webhook URL may be EITHER a non-secret
                   ``config["url"]`` OR the per-channel secret (preferred for sensitive
                   URLs); the secret takes precedence. Round 21 (KGD-D9): ``teams`` also
                   takes ``payload_format`` (``adaptive_card`` for a Workflows webhook,
                   ``message_card`` for the older format; absent means ``message_card``).
    * ``pagerduty`` — routing_key is the SECRET; source_name is non-secret config.
    * ``telegram``  — bot_token is the SECRET; chat_id is non-secret config.
    """

    model_config = {"protected_namespaces": ()}

    id: str
    type: Literal[
        "email", "resend", "slack", "teams", "webhook", "pagerduty", "telegram"
    ] = "email"
    enabled: bool = True
    name: str = ""
    config: dict[str, Any] = Field(default_factory=dict)
    # The secret FIELD NAMES configured for this channel (NOT values) — UI shows ✓.
    configured_secrets: list[str] = Field(default_factory=list)


class NotificationTriggers(BaseModel):
    """When a notification fires (F5). Each boolean gates a lifecycle/verdict event;
    ``min_severity`` (0..100 risk) + ``min_risk`` floor every trigger so low-signal
    cases stay quiet. All default conservative so enabling notifications doesn't
    flood out of the box."""

    on_case_created: bool = False
    on_escalated: bool = True
    on_true_positive: bool = True
    on_needs_human: bool = False
    on_closed: bool = False
    # Round 20 (HUNT-D16): send the daily event review's one-line notice (counts, the
    # reviewed date and a link, never a log value) to every enabled channel. Off by default.
    on_daily_review: bool = False
    min_severity: float = Field(default=0.0, ge=0.0, le=100.0)
    min_risk: float = Field(default=0.0, ge=0.0, le=100.0)


class NotificationDigest(BaseModel):
    """RESERVED — channel-level (email/webhook) digest batching is NOT yet implemented
    (audit #44). Setting ``enabled`` here does NOT batch network-channel sends; each
    matching event is still delivered immediately. The digest cadence that IS
    implemented is PER-USER + IN-APP: set a user's ``NotifPref.digest`` so their inbox
    items are held in a pending-digest buffer instead of arriving per-event (see
    ``NotificationService._fan_in_app`` / ``_defer_inapp``). This model is kept for
    backward/forward config compatibility; do not rely on it to throttle email/webhook
    volume until a background flush is wired."""

    enabled: bool = False
    interval_minutes: int = Field(default=60, ge=1)


class NotificationTemplateOverride(BaseModel):
    """One operator-authored template override for a single trigger (Wave 7).

    Each part is OPTIONAL — an empty string falls back to the built-in default for
    that part, so an operator can override just the subject (or just the HTML) and
    keep the shipped defaults for the rest. The strings are MUSTACHE-SUBSET templates
    rendered by :mod:`app.notifications.templates`: ``{{var}}`` is auto HTML-escaped,
    ``{{{var}}}`` is raw (TRUSTED header HTML only), ``{{#section}}`` / ``{{^section}}``
    are truthiness blocks. The variable set is WHITELISTED from ``build_meta`` so an
    operator template can never reference a non-derived (potentially unsafe) field.
    """

    model_config = {"protected_namespaces": ()}

    subject: str = ""
    html: str = ""
    text: str = ""


class NotificationTemplates(BaseModel):
    """Per-trigger template overrides (Wave 7). Each key is a trigger id
    (``case_created`` / ``escalated`` / ``true_positive`` / ``needs_human`` /
    ``closed`` / ``manual`` / ``digest_daily`` / ``test``); a missing/empty entry uses
    the shipped default template for that trigger. Defaults to no overrides (the 5
    preloaded built-in templates render verbatim)."""

    model_config = {"protected_namespaces": ()}

    overrides: dict[str, NotificationTemplateOverride] = Field(default_factory=dict)

    def override_for(self, trigger: str) -> "NotificationTemplateOverride | None":
        return self.overrides.get(trigger)


class NotificationConfig(BaseModel):
    """Pluggable notification configuration (F5). Default OFF (full back-compat —
    nothing is ever sent until an operator enables it AND configures a channel)."""

    enabled: bool = False
    channels: list[NotificationChannelConfig] = Field(default_factory=list)
    triggers: NotificationTriggers = Field(default_factory=NotificationTriggers)
    dedup_window_seconds: int = Field(default=300, ge=0)
    rate_limit_per_hour: int = Field(default=60, ge=0)
    digest: NotificationDigest = Field(default_factory=NotificationDigest)
    default_recipients: list[str] = Field(default_factory=list)
    # Operator-overridable per-trigger email templates (Wave 7). Empty → the 5
    # preloaded built-in defaults render verbatim.
    templates: NotificationTemplates = Field(default_factory=NotificationTemplates)
    # Base URL used to build the case deep-link in a notification body (e.g.
    # "https://soc.example.com"). Empty → no link is rendered.
    base_url: str = ""

    def channel(self, channel_id: str) -> "NotificationChannelConfig | None":
        return next((c for c in self.channels if c.id == channel_id), None)


# --------------------------------------------------------------------------- #
# Round 15 (SPEC D3.4, D6.2): Team activity and the auto-close review sample.
# --------------------------------------------------------------------------- #
def _repair_float(raw: Any) -> float | None:
    """A stored number, repaired: finite ints, floats and numeric strings parse; bools,
    non-finite values and anything else return ``None`` (the caller substitutes its
    default). Never raises."""
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        value = float(raw)
    elif isinstance(raw, str):
        try:
            value = float(raw.strip())
        except (TypeError, ValueError, OverflowError):
            return None
    else:
        return None
    return value if math.isfinite(value) else None


class TeamActivityConfig(BaseModel):
    """The Team activity page (Round 15 SPEC D3.4): one switch, on by default (#10).

    Off, the team routes answer ``409 team_activity_off`` and the page says which
    switch turned it off. Reading the page also needs ``team:view`` (and, while
    role-based access is off, a stored role of Super admin, SOC manager or Auditor).
    A stored value is REPAIRED, never rejected (the ``chat_agent`` convention), so one
    malformed flag can never reset the rest of the configuration. Presentation and
    access only: it never feeds ``decide()`` (#3)."""

    enabled: bool = Field(default=True, description="Show the Team activity page.")

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, TeamActivityConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.team_activity was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        if "enabled" in out:
            repaired = _remember_repair_bool(out["enabled"], True)
            if repaired is not out["enabled"]:
                logger.warning(
                    "Preferences.team_activity.enabled=%r is not true or false; repaired to %r",
                    out["enabled"], repaired,
                )
            out["enabled"] = repaired
        return out


class AutoCloseReviewConfig(BaseModel):
    """The random auto-close review sample (Round 15 SPEC D6.1, D6.2).

    A deterministic, seeded, capped sample of the cases the AI agent closed
    automatically is queued for a person to classify; their answer becomes independent
    ground truth. On by default at 5% and 10 a day (#10). The sampler runs strictly
    AFTER ``CaseManager.apply()`` and the save: none of these values is ever read by
    ``decide()`` or changes a case's status, decider or disposition (#3).

    Stored values are REPAIRED on load (clamped into the declared range; a malformed
    value becomes the field default), so one bad number can never reset the whole
    configuration. A live settings WRITE is validated strictly instead:
    ``routes._reject_out_of_range_auto_close_review`` answers an out-of-range or
    malformed value in the request body with 422, so an operator never gets a value
    they did not type. The bounds are :data:`AUTO_CLOSE_REVIEW_BOUNDS`."""

    enabled: bool = Field(
        default=True,
        description="Send a small random sample of automatically closed cases to a person for review.",
    )
    sample_rate: float = Field(
        default=0.05, ge=0.0, le=0.5,
        description="The share of automatic closes picked for review, from 0 to 0.5.",
    )
    daily_cap: int = Field(
        default=10, ge=0, le=200,
        description="The most cases picked for review in one day (in the operator time zone).",
    )
    per_rule_daily_cap: int = Field(
        default=3, ge=1, le=50,
        description="The most cases of one detection rule picked for review in one day.",
    )
    expiry_days: int = Field(
        default=7, ge=1, le=30,
        description="Days a picked case waits for its review before it is shown as expired.",
    )

    #: ``(low, high, is_integer)`` per numeric field, the one table the load repair and
    #: the write rejection both read (kept equal to the field constraints by a test).
    _BOUNDS: ClassVar[dict[str, tuple[float, float, bool]]] = {
        "sample_rate": (0.0, 0.5, False),
        "daily_cap": (0, 200, True),
        "per_rule_daily_cap": (1, 50, True),
        "expiry_days": (1, 30, True),
    }

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, AutoCloseReviewConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.auto_close_review was %s; using defaults", type(data).__name__)
            return {}
        out: dict[str, Any] = dict(data)
        if "enabled" in out:
            out["enabled"] = _remember_repair_bool(out["enabled"], True)
        for name, (lo, hi, integer) in cls._BOUNDS.items():
            if name not in out:
                continue
            raw = out[name]
            default = cls.model_fields[name].default
            value = _repair_float(raw)
            if value is None:
                repaired: float | int = default
            else:
                clamped = min(max(value, float(lo)), float(hi))
                repaired = int(clamped) if integer else clamped
            if repaired != raw or isinstance(raw, (bool, str)):
                logger.warning(
                    "Preferences.auto_close_review.%s=%r is invalid or outside %s..%s; repaired "
                    "to %r (the rest of the stored configuration is preserved)",
                    name, raw, lo, hi, repaired,
                )
            out[name] = repaired
        return out


#: The inclusive range of every numeric ``auto_close_review`` field, and whether it is a
#: whole number: ``{name: (low, high, is_integer)}`` (SPEC D6.2).
AUTO_CLOSE_REVIEW_BOUNDS: dict[str, tuple[float, float, bool]] = dict(AutoCloseReviewConfig._BOUNDS)


# --------------------------------------------------------------------------- #
# Round 20 (HUNT SPEC 4.1, HUNT-D4, HUNT-D39): the daily event review's plan.
# --------------------------------------------------------------------------- #
#: The local weekdays a review may fire on, in calendar order (``schedule.days``).
HUNT_WEEKDAYS: tuple[str, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
#: The kinds a watchlist entry may hold (``connectors/entity_fields.py`` kinds).
HUNT_WATCH_KINDS: tuple[str, ...] = ("ip", "user", "host", "domain", "hash", "url")
HUNT_MAX_SOURCES = 8
HUNT_MAX_WATCHLIST = 200
HUNT_WATCH_NOTE_CHARS = 200
#: The most leads one run may keep, the library cap counted once per library slot.
HUNT_LEAD_CAP_SUM_MAX = 40
_HUNT_LOCAL_TIME_RE = re.compile(r"^([01][0-9]|2[0-3]):([0-5][0-9])$")


def _hunt_minutes(local_time: str) -> int | None:
    """Minutes after midnight of an ``HH:MM`` text, or ``None`` when it is not one."""
    match = _HUNT_LOCAL_TIME_RE.match(local_time) if isinstance(local_time, str) else None
    return int(match.group(1)) * 60 + int(match.group(2)) if match else None


def _hunt_zone_known(name: str) -> bool:
    """Whether ``name`` is an IANA zone the standard library knows (an empty name is the
    SLA policy's zone and always valid)."""
    if name == "":
        return True
    if not isinstance(name, str) or len(name) > 64:
        return False
    try:
        from zoneinfo import ZoneInfo

        ZoneInfo(name)
    except Exception:  # noqa: BLE001 - an unknown or malformed name
        return False
    return True


def hunt_watch_problem(entry: Any) -> str | None:
    """Why a watchlist entry is not valid (``None`` when it is): ``kind`` one of
    :data:`HUNT_WATCH_KINDS`, ``value`` valid for its kind (a CIDR allowed for ``ip``),
    ``note`` at most 200 characters without ``<``."""
    if not isinstance(entry, Mapping):
        return "an entry is {kind, value, note}"
    extra = sorted(set(entry) - {"kind", "value", "note"})
    if extra:
        return f"{extra[0]} is not a watchlist key"
    kind = entry.get("kind")
    if kind not in HUNT_WATCH_KINDS:
        return f"{kind!r} is not one of {', '.join(HUNT_WATCH_KINDS)}"
    note = entry.get("note", "")
    if not isinstance(note, str) or len(note) > HUNT_WATCH_NOTE_CHARS or "<" in note:
        return f"a note is at most {HUNT_WATCH_NOTE_CHARS} characters of plain text"
    from .connectors.entity_fields import validate_entity

    checked = validate_entity(kind, entry.get("value"))
    if isinstance(checked, str):
        return checked.removeprefix("Invalid input: ")
    return None


def _hunt_watch_value(entry: Mapping[str, Any]) -> str:
    """The value of a valid watchlist entry as the entity rule normalises it."""
    from .connectors.entity_fields import validate_entity

    checked = validate_entity(entry.get("kind"), entry.get("value"))
    return str(getattr(checked, "value", entry.get("value")))


class HuntingSchedule(BaseModel):
    """When the scheduled review fires, in its zone (HUNT SPEC 4.1)."""

    local_time: str = Field(default="06:00", description="When the review fires, HH:MM in its zone.")
    timezone: str = Field(default="", description="An IANA zone; empty uses the SLA policy's zone.")
    days: list[str] = Field(default_factory=lambda: list(HUNT_WEEKDAYS),
                            description="The local weekdays of the fire date on which it fires.")
    catch_up_hours: int = Field(default=12, ge=0, le=23,
                                description="How late a fire may still run after a pause in service.")
    ingestion_delay_minutes: int = Field(default=15, ge=0, le=120,
                                         description="The window ends no later than now minus this.")


class HuntingLeadCaps(BaseModel):
    """The most leads each method may keep in one run."""

    indicators: int = Field(default=4, ge=0, le=10)
    first_seen: int = Field(default=4, ge=0, le=10)
    rare: int = Field(default=3, ge=0, le=10)
    random: int = Field(default=5, ge=0, le=10)
    library: int = Field(default=2, ge=0, le=5, description="Per library hunt.")


class HuntingSlots(BaseModel):
    """Which of the review's methods run (slots 1 to 7)."""

    indicators: bool = True
    first_seen: bool = True
    rare: bool = True
    random_review: bool = True
    library: int = Field(default=2, ge=0, le=2, description="How many library hunts run (slots 5 and 6).")
    lead_triage: bool = Field(default=False, description="Lead triage by the investigator (REV-08), off by default.")


class HuntingWatchEntry(BaseModel):
    """A value a person typed for the indicator sweep (slot 1)."""

    kind: Literal["ip", "user", "host", "domain", "hash", "url"]
    value: str = Field(max_length=2048)
    note: str = Field(default="", max_length=HUNT_WATCH_NOTE_CHARS)


class HuntingSpend(BaseModel):
    """The lead triage spend (slot 7), inside the AI budget."""

    per_run_usd: float = Field(default=0.50, ge=0.0, le=5.0)
    daily_usd: float = Field(default=1.00, ge=0.0, le=20.0)
    budget_headroom: float = Field(default=0.8, ge=0.1, le=0.9)


class HuntingConfig(BaseModel):
    """The daily event review's plan (Round 20, HUNT SPEC 4.1).

    The plan only: whether the review is on, its owner, the seed salt and the day records
    live in the ``hunts`` schedule document (HUNT-D4), so nothing here names a person. The
    review ships off (Round 19 D22, R20-D3): a person turns it on from the Hunts page.

    Every stored value is REPAIRED on load (HUNT-D39), cross-field rules included: a
    malformed value reads its default, a number out of range is clamped, a bad zone reads
    ``""``, a bad ``local_time`` reads ``"06:00"`` and one earlier than the ingestion delay
    after midnight moves to it, an empty ``days`` reads all seven, an invalid watchlist entry
    is dropped, more than 8 sources or 200 entries keep the first, and lead caps whose sum
    passes 40 are scaled down. Nothing here can fail a stored ``Preferences`` (which would
    reset ``auto_close`` and every other setting). Only ``PUT /api/hunts/schedule`` writes
    it, strictly (:func:`hunting_write_problems`). It never feeds ``decide()`` (#3)."""

    plan_revision: int = Field(default=0, ge=0, description="Bumped by every save of the plan.")
    schedule: HuntingSchedule = Field(default_factory=HuntingSchedule)
    sources: list[str] = Field(default_factory=list, description="The sources the review reads (at most 8).")
    max_reads_per_run: int = Field(default=60, ge=10, le=400)
    max_minutes_per_run: int = Field(default=30, ge=5, le=120)
    read_deadline_seconds: int = Field(default=20, ge=2, le=60)
    max_manual_runs_per_day: int = Field(default=2, ge=0, le=10)
    sample_size: int = Field(default=200, ge=50, le=500)
    history_days: int = Field(default=14, ge=3, le=30)
    lead_caps: HuntingLeadCaps = Field(default_factory=HuntingLeadCaps)
    lead_floor_points: int = Field(default=25, ge=10, le=100)
    slots: HuntingSlots = Field(default_factory=HuntingSlots)
    lead_triage_top_k: int = Field(default=3, ge=1, le=5)
    watchlist: list[HuntingWatchEntry] = Field(default_factory=list)
    spend: HuntingSpend = Field(default_factory=HuntingSpend)
    suppression_default_days: int = Field(default=30, ge=1, le=180)

    #: ``(low, high, is_integer)`` per numeric path, the one table the load repair and the
    #: write check both read (kept equal to the field constraints by a test).
    _BOUNDS: ClassVar[dict[str, tuple[float, float, bool]]] = {
        "max_reads_per_run": (10, 400, True),
        "max_minutes_per_run": (5, 120, True),
        "read_deadline_seconds": (2, 60, True),
        "max_manual_runs_per_day": (0, 10, True),
        "sample_size": (50, 500, True),
        "history_days": (3, 30, True),
        "lead_floor_points": (10, 100, True),
        "lead_triage_top_k": (1, 5, True),
        "suppression_default_days": (1, 180, True),
        "schedule.catch_up_hours": (0, 23, True),
        "schedule.ingestion_delay_minutes": (0, 120, True),
        "lead_caps.indicators": (0, 10, True),
        "lead_caps.first_seen": (0, 10, True),
        "lead_caps.rare": (0, 10, True),
        "lead_caps.random": (0, 10, True),
        "lead_caps.library": (0, 5, True),
        "slots.library": (0, 2, True),
        "spend.per_run_usd": (0.0, 5.0, False),
        "spend.daily_usd": (0.0, 20.0, False),
        "spend.budget_headroom": (0.1, 0.9, False),
    }
    #: The boolean paths (a malformed one reads its default).
    _BOOLS: ClassVar[tuple[str, ...]] = ("slots.indicators", "slots.first_seen", "slots.rare",
                                          "slots.random_review", "slots.lead_triage")

    def lead_cap_sum(self) -> int:
        """The sum of the lead caps, the library cap counted once per library slot."""
        caps, slots = self.lead_caps, self.slots
        return caps.indicators + caps.first_seen + caps.rare + caps.random + caps.library * slots.library

    @model_validator(mode="before")
    @classmethod
    def _repair(cls, data: Any) -> Any:
        if isinstance(data, HuntingConfig):
            return data
        if not isinstance(data, Mapping):
            if data is not None:
                logger.warning("Preferences.hunting was %s; using defaults", type(data).__name__)
            return {}
        return repair_hunting(data)


#: The inclusive range of every numeric ``hunting`` path, and whether it is a whole number.
HUNTING_BOUNDS: dict[str, tuple[float, float, bool]] = dict(HuntingConfig._BOUNDS)
_HUNTING_SECTIONS: dict[str, tuple[str, ...]] = {
    "schedule": ("local_time", "timezone", "days", "catch_up_hours", "ingestion_delay_minutes"),
    "lead_caps": ("indicators", "first_seen", "rare", "random", "library"),
    "slots": ("indicators", "first_seen", "rare", "random_review", "library", "lead_triage"),
    "spend": ("per_run_usd", "daily_usd", "budget_headroom"),
}
_HUNTING_TOP: tuple[str, ...] = (
    "plan_revision", "schedule", "sources", "max_reads_per_run", "max_minutes_per_run", "read_deadline_seconds",
    "max_manual_runs_per_day", "sample_size", "history_days", "lead_caps", "lead_floor_points", "slots",
    "lead_triage_top_k", "watchlist", "spend", "suppression_default_days",
)


def _hunt_default(path: str) -> Any:
    head, _, tail = path.partition(".")
    if not tail:
        return HuntingConfig.model_fields[head].default
    section = {"schedule": HuntingSchedule, "lead_caps": HuntingLeadCaps, "slots": HuntingSlots,
               "spend": HuntingSpend}[head]
    return section.model_fields[tail].default


def repair_hunting(data: Mapping[str, Any]) -> dict[str, Any]:
    """A stored ``hunting`` block repaired so it always validates (HUNT-D39). Never raises."""
    out: dict[str, Any] = {k: v for k, v in data.items() if k in _HUNTING_TOP}
    for key in sorted(set(data) - set(_HUNTING_TOP)):
        logger.warning("Preferences.hunting.%s is not a known key; dropped", key)
    for section, keys in _HUNTING_SECTIONS.items():
        raw = out.get(section)
        if section in out and not isinstance(raw, Mapping):
            logger.warning("Preferences.hunting.%s was %s; using defaults", section, type(raw).__name__)
            out.pop(section)
        elif isinstance(raw, Mapping):
            out[section] = {k: v for k, v in raw.items() if k in keys}
    revision = out.get("plan_revision")
    if "plan_revision" in out:
        fixed = _repair_int(revision, 0, 2**31 - 1, 0)
        out["plan_revision"] = fixed
    for path, (lo, hi, integer) in HUNTING_BOUNDS.items():
        head, _, tail = path.partition(".")
        holder = out.get(head) if tail else out
        name = tail or head
        if not isinstance(holder, dict) or name not in holder:
            continue
        raw = holder[name]
        value = _repair_float(raw)
        if value is None:
            repaired: float | int = _hunt_default(path)
        else:
            clamped = min(max(value, float(lo)), float(hi))
            repaired = int(clamped) if integer else clamped
        if repaired != raw or isinstance(raw, (bool, str)):
            logger.warning("Preferences.hunting.%s=%r is invalid or outside %s..%s; repaired to %r",
                           path, raw, lo, hi, repaired)
        holder[name] = repaired
    for path in HuntingConfig._BOOLS:
        head, _, tail = path.partition(".")
        holder = out.get(head)
        if isinstance(holder, dict) and tail in holder:
            holder[tail] = _remember_repair_bool(holder[tail], bool(_hunt_default(path)))
    schedule = out.get("schedule")
    if isinstance(schedule, dict):
        _repair_hunt_schedule(schedule)
    if "sources" in out:
        raw_sources = out["sources"]
        ids = [s for s in raw_sources if isinstance(s, str) and s.strip()] if isinstance(raw_sources, list) else []
        ids = list(dict.fromkeys(s.strip() for s in ids))
        if len(ids) > HUNT_MAX_SOURCES or not isinstance(raw_sources, list):
            logger.warning("Preferences.hunting.sources repaired to its first %d ids", HUNT_MAX_SOURCES)
        out["sources"] = ids[:HUNT_MAX_SOURCES]
    if "watchlist" in out:
        raw_list = out["watchlist"] if isinstance(out["watchlist"], list) else []
        kept: list[dict[str, Any]] = []
        for entry in raw_list:
            problem = hunt_watch_problem(entry)
            if problem is not None:
                logger.warning("Preferences.hunting.watchlist entry dropped: %s", problem)
                continue
            kept.append({"kind": entry["kind"], "value": _hunt_watch_value(entry), "note": entry.get("note", "")})
        if len(kept) > HUNT_MAX_WATCHLIST:
            logger.warning("Preferences.hunting.watchlist repaired to its first %d entries", HUNT_MAX_WATCHLIST)
        out["watchlist"] = kept[:HUNT_MAX_WATCHLIST]
    _repair_hunt_cap_sum(out)
    return out


def _repair_hunt_schedule(schedule: dict[str, Any]) -> None:
    if "local_time" in schedule and _hunt_minutes(schedule["local_time"]) is None:
        logger.warning("Preferences.hunting.schedule.local_time=%r is not HH:MM; repaired to 06:00",
                       schedule["local_time"])
        schedule["local_time"] = "06:00"
    if "timezone" in schedule and not (isinstance(schedule["timezone"], str)
                                       and _hunt_zone_known(schedule["timezone"].strip())):
        logger.warning("Preferences.hunting.schedule.timezone=%r is not a known zone; repaired to ''",
                       schedule["timezone"])
        schedule["timezone"] = ""
    elif isinstance(schedule.get("timezone"), str):
        schedule["timezone"] = schedule["timezone"].strip()
    if "days" in schedule:
        raw = schedule["days"] if isinstance(schedule["days"], list) else []
        wanted = {d.strip().lower() for d in raw if isinstance(d, str)}
        days = [d for d in HUNT_WEEKDAYS if d in wanted]
        if not days:
            logger.warning("Preferences.hunting.schedule.days=%r is empty or invalid; repaired to every day",
                           schedule["days"])
        schedule["days"] = days or list(HUNT_WEEKDAYS)
    delay = schedule.get("ingestion_delay_minutes", _hunt_default("schedule.ingestion_delay_minutes"))
    minutes = _hunt_minutes(schedule.get("local_time", "06:00"))
    if minutes is not None and isinstance(delay, int) and minutes < delay:
        moved = f"{delay // 60:02d}:{delay % 60:02d}"
        logger.warning("Preferences.hunting.schedule.local_time=%s is earlier than the %d minute ingestion delay "
                       "after midnight; moved to %s", schedule.get("local_time"), delay, moved)
        schedule["local_time"] = moved


def _repair_hunt_cap_sum(out: dict[str, Any]) -> None:
    """Lead caps whose sum passes 40 are each multiplied by ``40 / sum`` and rounded down."""
    caps = dict(out.get("lead_caps") or {})
    slots = out.get("slots") or {}
    names = ("indicators", "first_seen", "rare", "random", "library")
    values = {n: int(caps.get(n, _hunt_default(f"lead_caps.{n}"))) for n in names}
    library_slots = int(slots.get("library", _hunt_default("slots.library")))
    total = sum(values[n] for n in names[:4]) + values["library"] * library_slots
    if total <= HUNT_LEAD_CAP_SUM_MAX:
        return
    factor = HUNT_LEAD_CAP_SUM_MAX / total
    scaled = {n: int(math.floor(values[n] * factor)) for n in names}
    logger.warning("Preferences.hunting.lead_caps add up to %d, over %d; scaled to %r", total,
                   HUNT_LEAD_CAP_SUM_MAX, scaled)
    out["lead_caps"] = {**caps, **scaled}


def _hunt_number_problem(path: str, raw: Any) -> str | None:
    lo, hi, integer = HUNTING_BOUNDS[path]
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or (integer and not float(raw).is_integer()):
        return f"{raw!r} is not a {'whole ' if integer else ''}number"
    if not math.isfinite(float(raw)) or not (lo <= raw <= hi):
        low = int(lo) if integer else lo
        high = int(hi) if integer else hi
        return f"{raw!r} is outside {low} to {high}"
    return None


def hunting_write_problems(plan: Mapping[str, Any], *, source_ids: Sequence[str],
                           merged: "HuntingConfig | None" = None) -> list[tuple[str, str]]:
    """``[(field, reason)]`` of a ``PUT /api/hunts/schedule`` plan (HUNT SPEC 4.1, 4.6), empty
    when it may be saved. ``plan`` is the request's (partial) plan, checked strictly key by
    key; ``merged`` is the stored plan with it applied, checked for the cross-field rules (the
    cap sum, ``local_time`` against the ingestion delay, every source a source)."""
    problems: list[tuple[str, str]] = []
    if not isinstance(plan, Mapping):
        return [("plan", "the plan is an object")]
    for key in plan:
        if key not in _HUNTING_TOP:
            problems.append((str(key), f"{key} is not a setting of the daily event review"))
    if "plan_revision" in plan:
        problems.append(("plan_revision", "plan_revision is set by the server"))
    for section, keys in _HUNTING_SECTIONS.items():
        raw = plan.get(section)
        if section not in plan:
            continue
        if not isinstance(raw, Mapping):
            problems.append((section, f"{section} is an object"))
            continue
        for key in raw:
            if key not in keys:
                problems.append((f"{section}.{key}", f"{key} is not a setting of {section}"))
    for path in HUNTING_BOUNDS:
        head, _, tail = path.partition(".")
        holder = plan.get(head) if tail else plan
        name = tail or head
        if isinstance(holder, Mapping) and name in holder:
            problem = _hunt_number_problem(path, holder[name])
            if problem:
                problems.append((path, problem))
    for path in HuntingConfig._BOOLS:
        head, _, tail = path.partition(".")
        holder = plan.get(head)
        if isinstance(holder, Mapping) and tail in holder and not isinstance(holder[tail], bool):
            problems.append((path, f"{holder[tail]!r} is not true or false"))
    schedule = plan.get("schedule")
    if isinstance(schedule, Mapping):
        if "local_time" in schedule and _hunt_minutes(schedule["local_time"]) is None:
            problems.append(("schedule.local_time", f"{schedule['local_time']} is not a time of day"))
        if "timezone" in schedule and not (isinstance(schedule["timezone"], str)
                                           and _hunt_zone_known(schedule["timezone"].strip())):
            problems.append(("schedule.timezone", f"{schedule['timezone']} is not a time zone"))
        if "days" in schedule:
            days = schedule["days"]
            if not isinstance(days, list) or not days or any(d not in HUNT_WEEKDAYS for d in days):
                problems.append(("schedule.days", "days is a non-empty list of " + ", ".join(HUNT_WEEKDAYS)))
    if "sources" in plan:
        raw = plan["sources"]
        if not isinstance(raw, list) or any(not isinstance(s, str) or not s.strip() for s in raw):
            problems.append(("sources", "sources is a list of source ids"))
        elif len(raw) > HUNT_MAX_SOURCES:
            problems.append(("sources", f"choose at most {HUNT_MAX_SOURCES} sources"))
        else:
            known = set(source_ids)
            for sid in raw:
                if sid not in known:
                    problems.append(("sources", f"{sid} is not a source"))
                    break
    if "watchlist" in plan:
        raw = plan["watchlist"]
        if not isinstance(raw, list):
            problems.append(("watchlist", "watchlist is a list"))
        elif len(raw) > HUNT_MAX_WATCHLIST:
            problems.append(("watchlist", f"the watchlist holds at most {HUNT_MAX_WATCHLIST} entries"))
        else:
            for i, entry in enumerate(raw):
                problem = hunt_watch_problem(entry)
                if problem:
                    problems.append((f"watchlist[{i}]", problem))
                    break
    if problems or merged is None:
        return problems
    total = merged.lead_cap_sum()
    if total > HUNT_LEAD_CAP_SUM_MAX:
        problems.append(("lead_caps", f"The lead limits add up to {total}; the most is {HUNT_LEAD_CAP_SUM_MAX}."))
    delay = merged.schedule.ingestion_delay_minutes
    minutes = _hunt_minutes(merged.schedule.local_time)
    if minutes is not None and minutes < delay:
        problems.append(("schedule.local_time", f"{merged.schedule.local_time} is earlier than the {delay} minute "
                         "ingestion delay after midnight"))
    return problems


# --------------------------------------------------------------------------- #
# Autopilot posture (overhaul) — one sensitivity dial that scales the three cost/
# aggression knobs. ``balanced`` is the concrete out-of-the-box default and its bounds
# match the field-level defaults above (risk floor 70 / daily $10 / per-tick cap 25),
# so a fresh install with ``autopilot_profile='balanced'`` is internally consistent.
# The resolver is a pure map; a caller (settings PUT / migration / the webui) applies a
# profile by writing these three values. It NEVER feeds ``decide()`` (#3).
# --------------------------------------------------------------------------- #
AUTOPILOT_PROFILES: dict[str, dict[str, float]] = {
    "conservative": {
        "auto_investigate_risk_floor": 90,   # cross-vendor Critical floor (max precision)
        "daily_usd": 5.0,                    # ~10-15 deep investigations
        "max_auto_investigations_per_tick": 10,
    },
    "balanced": {
        "auto_investigate_risk_floor": 70,   # cross-vendor High floor (STANDARD)
        "daily_usd": 10.0,                   # ~20-40 Opus investigations
        "max_auto_investigations_per_tick": 25,
    },
    "aggressive": {
        "auto_investigate_risk_floor": 40,   # cross-vendor Medium floor (max recall)
        "daily_usd": 50.0,                   # mid/large SOC volume
        "max_auto_investigations_per_tick": 100,
    },
}

# Bumped whenever the default posture changes in a way a STORED (pre-overhaul) config
# should adopt exactly once. A stored config lacking this / carrying a lower value is
# migrated to the new ON defaults + flagged with ``show_autopilot_banner`` (see the
# ``_migrate_autopilot`` before-validator on :class:`Preferences`). Fresh installs get the
# field default (== CURRENT) and are NEVER flagged.
CURRENT_AUTOPILOT_CONFIG_VERSION = 1

# Keys that are ALWAYS present in a full persisted ``Preferences`` dump but essentially
# never in a small programmatic construction (a test that does
# ``Preferences(campaign=CampaignConfig(enabled=False))`` passes only the one key). The
# migration therefore fires ONLY for a genuine persisted document and never clobbers an
# explicit programmatic opt-out.
_PERSISTED_CONFIG_MARKERS = ("data_view_pattern", "poll_interval_seconds", "setup_complete")


def _repair_int(raw: Any, lo: int, hi: int, default: int) -> int:
    """Round 19 (EVR): a stored whole number repaired: a bool or non-number reads ``default``,
    else ``int(round(x))`` clamped to ``lo..hi`` (NaN and infinity read ``default``)."""
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        return default
    try:
        number = float(raw)
    except (TypeError, ValueError):
        return default
    if math.isnan(number) or math.isinf(number):
        return default
    return max(lo, min(hi, int(round(number))))


def _repair_share(raw: Any) -> float:
    """Round 19 (EVR): a stored ``budget.events_share`` repaired: a bool, non-number or NaN reads
    0.6, else the number clamped to 0..1."""
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        return 0.6
    try:
        number = float(raw)
    except (TypeError, ValueError):
        return 0.6
    if math.isnan(number):
        return 0.6
    return max(0.0, min(1.0, number))


def configured_hunting_sources(prefs: Any) -> list[str]:
    """Round 20 (OPS-1): the daily event review's sources that are still configured sources,
    in their order (the load repair's rule, HUNT-D39)."""
    known = {s.id for s in getattr(prefs, "sources", None) or []}
    return [sid for sid in getattr(getattr(prefs, "hunting", None), "sources", None) or [] if sid in known]


def repair_hunting_sources(prefs: "Preferences") -> "Preferences":
    """Round 20 (OPS-1): ``prefs`` with every id that is not a configured source dropped from
    ``hunting.sources``, as the load repair drops it; ``prefs`` itself when nothing changes.
    For write paths that build the document with ``model_copy`` (which skips the validators):
    a deleted source, a sources reset, a source change. Never changes ``prefs`` in place."""
    kept = configured_hunting_sources(prefs)
    if kept == list(prefs.hunting.sources):
        return prefs
    logger.warning("Preferences.hunting.sources dropped %d id(s) that are not configured sources",
                   len(prefs.hunting.sources) - len(kept))
    return prefs.model_copy(update={"hunting": prefs.hunting.model_copy(update={"sources": kept})})


class Preferences(BaseModel):
    """The complete UI-editable configuration. Every field has a working default."""

    @model_validator(mode="before")
    @classmethod
    def _clamp_caps(cls, data: Any) -> Any:
        """REPAIR (never reject) a stored ``caps`` value that is below its declared floor.

        ⚠ WHY THIS IS MANDATORY, not a nicety. ``CapsConfig`` now declares ``ge=1`` on its
        numeric caps (a zero/negative cap cannot express a working configuration). But BOTH
        preference loaders — :class:`app.stores.config_store.ConfigStore.load` and the SQL
        ``ConfigRepository.load`` — answer ANY validation error by catching a bare
        ``Exception`` and returning a FULL DEFAULT ``Preferences()``. And ``Preferences`` is
        ONE document: it also carries ``auto_close`` (the very policy ``decide()`` consumes),
        ``rule_catalog``, ``sources``, the model config and every other operator setting. So
        introducing the bound WITHOUT this repair path would mean a single out-of-range
        stored integer silently reverts the close policy, the rule catalog and the source
        list for every deployer already holding one — behind a single ``logger.warning``
        that no UI surfaces. Repairing is the only safe way to add the bound.

        Deliberately NOT gated on ``_PERSISTED_CONFIG_MARKERS`` (unlike ``_migrate_autopilot``,
        which must not clobber a targeted programmatic opt-out): a clamp has no intent to
        respect — an out-of-range value is unusable however it was produced — and gating it
        would skip the repair for programmatic constructions, which is exactly where a test
        or an internal caller would hit the new hard failure.

        The floors are read back off ``CapsConfig`` (:data:`CAPS_MINIMUMS`) so this can never
        drift from the constraints it repairs. Round 20 (LOGS-D18): the caps that declare a
        maximum (:data:`CAPS_MAXIMUMS`, the two log read caps) are clamped down to it the same
        way, and (OPS-4) a malformed stored value of one of them (a bool, ``None``, a
        non-numeric string, a non-finite or fractional float; :func:`whole_cap_value`) reads
        its field default with one warning, so it never resets the whole document. For the
        older caps a non-numeric value is still left alone for normal field validation.

        NOTE for the API path: because this ``before`` validator repairs first, the field
        constraint can never fire for a value that arrives in a REQUEST BODY either — a
        settings PUT carrying ``caps.timeout_seconds = 0`` would otherwise be silently
        accepted-as-1 rather than rejected. ``api.routes._reject_out_of_range_caps``
        therefore checks the REQUEST BODY (never the merged document) against
        :data:`CAPS_MINIMUMS` and answers 422 before the merge, so a live edit is rejected
        while a stored document stays loadable. This validator's job is only the latter."""
        if not isinstance(data, dict):
            return data
        caps = data.get("caps")
        if not isinstance(caps, dict):
            return data
        repaired: dict[str, Any] | None = None
        for key in sorted(CAPS_MINIMUMS.keys() | CAPS_MAXIMUMS.keys()):
            if key not in caps:
                continue
            raw = caps[key]
            if key in CAPS_MAXIMUMS:
                whole = whole_cap_value(raw)
                if whole is None:
                    default = CapsConfig.model_fields[key].default
                    if repaired is None:
                        repaired = dict(caps)
                    repaired[key] = default
                    logger.warning(
                        "Preferences.caps.%s=%r is not a whole number; repaired to its default %d "
                        "(the rest of the stored configuration is preserved)", key, raw, default,
                    )
                    continue
                value = whole
                if type(raw) is not int:  # a whole float or numeric string: store the number
                    if repaired is None:
                        repaired = dict(caps)
                    repaired[key] = whole
            elif isinstance(raw, bool):  # bools are ints in Python; never coerce one
                continue
            else:
                try:
                    value = int(raw)
                except (TypeError, ValueError):
                    continue  # not a number: let normal field validation report it
            floor = CAPS_MINIMUMS.get(key)
            ceiling = CAPS_MAXIMUMS.get(key)
            if floor is not None and value < floor:
                clamped, which = floor, "below the supported minimum"
            elif ceiling is not None and value > ceiling:
                clamped, which = ceiling, "above the supported maximum"
            else:
                continue
            if repaired is None:
                repaired = dict(caps)
            repaired[key] = clamped
            logger.warning(
                "Preferences.caps.%s=%r is %s; clamped %r -> %d "
                "(the rest of the stored configuration is preserved)",
                key, raw, which, raw, clamped,
            )
        if repaired is None:
            return data
        out = dict(data)  # copy — never mutate the caller's dict in place
        out["caps"] = repaired
        return out

    @model_validator(mode="before")
    @classmethod
    def _migrate_autopilot(cls, data: Any) -> Any:
        """AUTO-ADOPT + banner: a STORED ``Preferences`` predating the Autopilot overhaul
        (its ``autopilot_config_version`` is absent / < current) adopts the new default-ON
        smart-defaults ONCE and is flagged with ``show_autopilot_banner=True`` so the
        change is announced, not silent (DECISIONS #v / #v-a).

        Precisely:
        * A FRESH install (``data`` is empty / not a persisted doc) is left untouched → the
          field defaults apply (ON, ``autopilot_config_version=CURRENT``, banner False).
        * A programmatic construction (e.g. ``Preferences(campaign=CampaignConfig(
          enabled=False))`` in a test) lacks the full-dump markers → left untouched, so an
          explicit opt-out is respected byte-for-byte.
        * A persisted doc already at CURRENT is left untouched → an explicit opt-out saved
          AFTER the marker is NEVER re-overwritten (respect stored intent).
        * A persisted doc BELOW current adopts the ON defaults for the master switch,
          budget backstop + the $0 smart engines (merged so unrelated sub-fields survive),
          sets the banner, and stamps the marker so it never re-migrates.

        Additive + #3-safe: it only flips advisory/plumbing/config-writer engines +
        routing/cost knobs; it never touches ``decide()`` or a verdict."""
        if not isinstance(data, dict) or not data:
            return data
        # Only a genuine persisted document (a full dump) carries these markers; a targeted
        # programmatic construction does not → never clobber an explicit opt-out.
        if not all(k in data for k in _PERSISTED_CONFIG_MARKERS):
            return data
        try:
            stored_version = int(data.get("autopilot_config_version", 0) or 0)
        except (TypeError, ValueError):
            stored_version = 0
        if stored_version >= CURRENT_AUTOPILOT_CONFIG_VERSION:
            return data

        data = dict(data)  # copy — never mutate the caller's dict in place

        def _merge_enabled(
            key: str,
            extra: dict[str, Any] | None = None,
            forced: dict[str, Any] | None = None,
        ) -> None:
            """Set ``<key>.enabled=True`` while preserving every other stored sub-field of
            that nested config block. ``extra`` keys are filled only when ABSENT
            (``setdefault`` — a stored value wins); ``forced`` keys are OVERWRITTEN
            unconditionally — reserved for mandatory safety rails that a migrated tenant
            must not be able to have left in an unsafe stored state."""
            cur = data.get(key)
            merged = dict(cur) if isinstance(cur, dict) else {}
            merged["enabled"] = True
            for k, v in (extra or {}).items():
                merged.setdefault(k, v)
            for k, v in (forced or {}).items():
                merged[k] = v
            data[key] = merged

        # Master switch + the deterministic risk gate (adopt the new default floor).
        data["background_scan_enabled"] = True
        data.setdefault("auto_investigate_risk_floor", 70)
        # $0 / #3-safe smart engines flip ON. For the tuner, ``shadow_eval`` is a
        # MANDATORY safety rail (a suggestion is evaluated against recent data before it
        # can apply — "never hides a confirmed TP"), so it is FORCED True unconditionally:
        # auto-ENABLING the tuner while preserving a stored ``shadow_eval=False`` would
        # silently defeat that rail for migrated tenants. All other stored tuner sub-fields
        # (min_samples / cadence / …) are preserved by the merge.
        _merge_enabled("threshold_tuning", forced={"shadow_eval": True})
        _merge_enabled("campaign")
        _merge_enabled("cross_source_correlation")
        _merge_enabled("sla")
        _merge_enabled("priority_matrix")
        _merge_enabled("realtime")
        _merge_enabled("threshold_automation")   # engine on; rules stay whatever was stored ([] OOTB)
        _merge_enabled("baseline")               # producer on (realtime consumer in state.py)
        # Default budget backstop: provider spend stops at the configured ceiling;
        # the pipeline still persists a NEEDS_HUMAN case (never a silent drop/close).
        budget = data.get("budget")
        budget = dict(budget) if isinstance(budget, dict) else {}
        budget["enabled"] = True
        if not budget.get("daily_usd"):
            budget["daily_usd"] = 10.0
        budget.setdefault("on_exceed", "block")
        data["budget"] = budget
        # Per-tick auto-investigation cap (adopt the balanced default when unset).
        caps = data.get("caps")
        caps = dict(caps) if isinstance(caps, dict) else {}
        caps.setdefault("max_auto_investigations_per_tick", 25)
        data["caps"] = caps

        data["show_autopilot_banner"] = True
        data["autopilot_config_version"] = CURRENT_AUTOPILOT_CONFIG_VERSION
        return data

    @model_validator(mode="before")
    @classmethod
    def _events_routing_on_load(cls, data: Any) -> Any:
        """Round 19 (EVR, 4.2): migrate and repair ``events_routing`` and ``budget.events_share``.

        Never raises, never rejects. A persisted document (every ``_PERSISTED_CONFIG_MARKERS`` key)
        without an ``events_routing`` key adopts ``{"mode": "signal", "changed_on_upgrade":
        <declared>}``, where ``<declared>`` is true only when some enabled source declares an Events
        feed explicitly: only then does the upgrade change any routing (records whose feed declares
        no role keep the Round 10 gate whatever the mode). Then every field is repaired (a copy, one
        warning per repaired key): an unknown ``mode`` or ``severity_signal`` reads ``signal`` and
        ``high``; a non-bool switch its default; a numeric field a bool or non-number its default,
        else rounded and clamped; a non-dict block the defaults; ``budget.events_share`` a bool,
        non-number or NaN 0.6, else clamped to 0..1."""
        if not isinstance(data, dict) or not data:
            return data
        out: dict[str, Any] | None = None

        def _copy() -> dict[str, Any]:
            nonlocal out
            if out is None:
                out = dict(data)
            return out

        if "events_routing" not in data and all(k in data for k in _PERSISTED_CONFIG_MARKERS):
            sources = data.get("sources")
            declared = isinstance(sources, list) and any(
                _stored_feed_declares_events(src) for src in sources
            )
            _copy()["events_routing"] = {"mode": "signal", "changed_on_upgrade": bool(declared)}
        current = (out or data).get("events_routing", None)
        if "events_routing" in (out or data):
            if not isinstance(current, dict):
                logger.warning(
                    "Preferences.events_routing=%r is not an object; repaired to the defaults", current,
                )
                _copy()["events_routing"] = {}
            else:
                block = dict(current)
                changed = False
                for key, allowed, default in (
                    ("mode", ("signal", "volume"), "signal"),
                    ("severity_signal", ("high", "critical", "off"), "high"),
                ):
                    if key not in block:
                        continue
                    raw = block[key]
                    norm = str(raw).strip().lower() if isinstance(raw, str) else None
                    value = norm if norm in allowed else default
                    if value != raw:
                        if norm != value:
                            logger.warning(
                                "Preferences.events_routing.%s=%r is not valid; repaired %r -> %r",
                                key, raw, raw, value,
                            )
                        block[key] = value
                        changed = True
                for key, default in (("mitre_rule_signal", True), ("changed_on_upgrade", False)):
                    if key in block and not isinstance(block[key], bool):
                        logger.warning(
                            "Preferences.events_routing.%s=%r is not true or false; repaired %r -> %r",
                            key, block[key], block[key], default,
                        )
                        block[key] = default
                        changed = True
                for key, (lo, hi, default) in EVENTS_ROUTING_INT_BOUNDS.items():
                    if key not in block:
                        continue
                    raw = block[key]
                    value = _repair_int(raw, lo, hi, default)
                    if value != raw or type(raw) is not int:
                        logger.warning(
                            "Preferences.events_routing.%s=%r is out of range; repaired %r -> %d",
                            key, raw, raw, value,
                        )
                        block[key] = value
                        changed = True
                if changed:
                    _copy()["events_routing"] = block
        budget = (out or data).get("budget")
        if isinstance(budget, dict) and "events_share" in budget:
            raw = budget["events_share"]
            value = _repair_share(raw)
            if value != raw or isinstance(raw, bool):
                logger.warning(
                    "Preferences.budget.events_share=%r is out of range; repaired %r -> %r",
                    raw, raw, value,
                )
                fixed = dict(budget)
                fixed["events_share"] = value
                _copy()["budget"] = fixed
        return out if out is not None else data

    @staticmethod
    def autopilot_bounds(profile: str) -> dict[str, float]:
        """The (risk-floor, daily-$, per-tick-cap) bounds for an autopilot ``profile``.

        Pure resolver over :data:`AUTOPILOT_PROFILES`; an unknown profile falls back to
        ``balanced`` (the standard). A caller applies a profile by writing these three
        values onto ``auto_investigate_risk_floor`` / ``budget.daily_usd`` /
        ``caps.max_auto_investigations_per_tick``. NEVER feeds ``decide()`` (#3)."""
        return dict(AUTOPILOT_PROFILES.get(profile, AUTOPILOT_PROFILES["balanced"]))

    def apply_autopilot_profile(self, profile: str) -> "Preferences":
        """Return this Preferences with the three autopilot knobs set from ``profile``
        (a new model; the original is untouched). The webui/settings path uses the
        deep-merge PUT instead; this helper is for programmatic callers/tests."""
        bounds = self.autopilot_bounds(profile)
        updated = self.model_copy(deep=True)
        updated.autopilot_profile = profile if profile in AUTOPILOT_PROFILES else "balanced"
        updated.auto_investigate_risk_floor = int(bounds["auto_investigate_risk_floor"])
        updated.caps.max_auto_investigations_per_tick = int(bounds["max_auto_investigations_per_tick"])
        updated.budget.daily_usd = float(bounds["daily_usd"])
        return updated

    @model_validator(mode="before")
    @classmethod
    def _migrate_retired_runbook_keys(cls, data: Any) -> Any:
        """Map the retired runbook keys once (SPEC §4.10.19,
        :func:`_map_retired_runbook_keys`). A fresh install and any document whose
        ``runbooks`` block is already stamped are left untouched."""
        if not isinstance(data, dict) or not data:
            return data
        return _map_retired_runbook_keys(data)

    @model_validator(mode="after")
    def _repair_hunting_sources(self) -> "Preferences":
        """Drop from ``hunting.sources`` every id that is not a configured source (HUNT-D39):
        only this level sees both lists. A warning, never a rejection, so a deleted source can
        never fail the stored document; a schedule left with no source pauses at the next
        tick. A copy is assigned, so a model the caller passed in is never changed in place.
        The same rule is applied on every write path (OPS-1, :func:`repair_hunting_sources`)."""
        kept = configured_hunting_sources(self)
        if kept != list(self.hunting.sources):
            logger.warning("Preferences.hunting.sources dropped %d id(s) that are not configured sources",
                           len(self.hunting.sources) - len(kept))
            self.hunting = self.hunting.model_copy(update={"sources": kept})
        return self

    @model_validator(mode="after")
    def _mirror_retired_runbook_keys(self) -> "Preferences":
        """Keep the two retired keys equal to their successors (SPEC §4.10.19):
        ``playbooks.enabled`` mirrors ``runbooks.investigator_guidance`` and
        ``rag.use_runbooks`` mirrors ``runbooks.rag_corpus``. The new keys are the
        one truth; code that still reads an old key sees it, and a stored old key can
        never disagree with the setting the Console shows. Copies are assigned, so a
        section model the caller passed in is never changed in place."""
        guidance = bool(self.runbooks.investigator_guidance)
        if self.playbooks.enabled != guidance:
            self.playbooks = self.playbooks.model_copy(update={"enabled": guidance})
        corpus = bool(self.runbooks.rag_corpus)
        if self.rag.use_runbooks != corpus:
            self.rag = self.rag.model_copy(update={"use_runbooks": corpus})
        return self

    @model_validator(mode="after")
    def _one_org_theme_default(self) -> "Preferences":
        """Branding ``default_theme`` is the one organization theme default (Round 16,
        B45). An administrator's earlier choice in the legacy Appearance control
        (``customization.default_theme``, which used to override Branding for every
        "System" user) is kept: while Branding is still at its factory default, the
        legacy value is copied into Branding the way the Branding editor writes it, and
        the legacy value becomes ``system`` in the same load. So the copy happens once,
        a second load changes nothing, and a later Branding reset is not undone by the
        legacy value. Copies are assigned, so a section model the caller passed in is
        never changed in place."""
        legacy = self.customization.default_theme
        if legacy == "system":
            return self
        factory = BrandingConfig.model_fields["default_theme"].default
        if self.branding.default_theme == factory:
            self.branding = self.branding.model_copy(
                update={"default_theme": legacy, "theme": legacy, "dark_mode_default": False}
            )
        self.customization = self.customization.model_copy(update={"default_theme": "system"})
        return self

    @model_validator(mode="before")
    @classmethod
    def _migrate_fp_auto_close(cls, data: Any) -> Any:
        """Back-compat: a stored config predating ``auto_close`` carried only
        ``fp_auto_close``. Map it into ``auto_close.false_positive`` so old persisted
        preferences keep their FP auto-close behaviour. Only applied when the new
        ``auto_close`` key is absent; new configs set ``auto_close`` directly."""
        if isinstance(data, dict) and data.get("fp_auto_close") and "auto_close" not in data:
            fp = data["fp_auto_close"]
            if isinstance(fp, dict):
                data = dict(data)
                data["auto_close"] = {
                    "false_positive": {
                        "enabled": fp.get("enabled", False),
                        "min_confidence": fp.get("min_confidence", 0.95),
                        "max_risk_score": fp.get("max_risk_score", 30.0),
                        "objection_window_minutes": fp.get("objection_window_minutes", 60),
                    }
                }
        return data

    @model_validator(mode="before")
    @classmethod
    def _repair_known_invalid_embedding_role(cls, data: Any) -> Any:
        """Repair a persisted completion model accidentally assigned to embeddings.

        Older settings surfaces offered every catalog model for every role, so a
        stored GPT/Claude completion assignment could reach RAG and silently fall
        back to local vectors. Known catalog rows without ``embedding`` capability
        migrate to the dedicated OpenAI embedding default. Unknown/custom models are
        preserved because their capability cannot be inferred here; new settings
        writes validate the explicit catalog capability at the API boundary.
        """
        if not isinstance(data, dict):
            return data
        raw = data.get("embedding_model")
        if not isinstance(raw, dict):
            return data
        model = str(raw.get("model") or "").strip()
        if not model:
            return data
        from .llm.pricing import registry_entry, model_supports_capability

        if registry_entry(model) is None or model_supports_capability(model, "embedding"):
            return data
        repaired = dict(data)
        repaired["embedding_model"] = ModelConfig(
            provider="openai", model="text-embedding-3-small"
        ).model_dump(mode="json")
        return repaired

    # --- Configured log sources (vendor-agnostic ingest). Empty == the legacy
    # single implicit Elasticsearch source from Secrets (full back-compat). ---
    sources: list[SourceInstance] = Field(default_factory=list)

    # --- Data scope (Section 5.2) ---
    data_view_pattern: str = "all-logs-*"
    time_field: str = "@timestamp"

    # --- Manual investigate (Surface 2) ---
    # Starting lookback window for a manual entity investigation. If the configured
    # window yields zero events the investigate path auto-widens through a ladder
    # (this window -> now-7d -> now-30d -> now-1y) before giving up, so an entity
    # whose only activity is older than the default window still resolves.
    investigate_lookback: str = "now-24h"
    # When a case's originating events have aged out of the retained log window, an
    # operator-triggered re-investigation (reinvestigate / run-playbook) rebuilds a
    # minimal cluster from the case's STORED evidence rather than failing. This flag
    # is the (default-OFF) opt-in for the FUTURE auto-trigger — re-run key-blocked
    # cases automatically when a model/provider API key is (re)provided. The one-shot
    # manual reinvestigate-from-stored-evidence path is always available; only the
    # automatic on-key-change trigger is gated here. (UI/wiring is a follow-up.)
    reinvestigate_on_key_change: bool = False

    # --- Entity field mapping (Section 5.3) ---
    source_ip_field: str = "source.ip"
    user_field: str = "user.name"
    host_field: str = "host.name"
    # The field carrying the human-readable event message (browse/chat "message"
    # column). Configurable per source via SourceInstance.config; defaults to ECS.
    message_field: str = "message"

    # --- Entity-agnostic correlation strategy (NO-SOURCE-IP fix) ---
    # How correlation resolves the grouping entity for an event. ``auto`` (default)
    # tries the per-rule ``group_by`` first (byte-identical to before for events
    # that have it) and, ONLY when that entity is missing, falls back IP → HOST →
    # USER → RULE so an in-scope event is never silently dropped. ``ip``/``host``/
    # ``user`` pin one entity (still RULE-fallback when missing); ``rule`` always
    # groups by rule. Overridable per source via SourceInstance.config.
    entity_strategy: EntityStrategy = EntityStrategy.AUTO

    # --- Rule / severity identification (upstream emits heterogeneous fields) ---
    rule_field: str = "event.module"        # per-event rule identity (always present upstream)
    rule_name_field: str = "rule.name"
    severity_field: str = "event.severity"
    severity_threshold: float = 0.0         # min numeric severity in scope
    # NOTE — there is deliberately NO Preferences-level severity ceiling. A source's
    # native severity ladder is declared per SOURCE (``SourceInstance
    # .severity_scale_max``), because that is the only tier EVERY severity surface can
    # read: the ingest paths (OCSF normalisation, the Noise-Reduction counters, the
    # per-feed severity floor) resolve the ceiling from the event's own source, and a
    # global fallback they could not see would make the case chip disagree with the
    # funnel for the same raw number. Undeclared means the identity projection (100).
    in_scope_rules: list[str] = Field(default_factory=list)   # empty == all rules
    excluded_rules: list[str] = Field(default_factory=list)

    # --- Case evidence projected into prompts + searched by free text ---
    # The extra raw-record paths the investigator/router see per sample event, the
    # ``es_query`` tool returns per row, and free-text ``contains`` is matched
    # against. ONE list drives all three (``app/evidence_fields.py``) so a field can
    # never again be invisible in the prompt AND unmatchable in the query at the
    # same time. Defaults to the ECS set that most often carries the verdict; set
    # ``["*"]`` to ship the whole record bounded only by the size budget below, or
    # ``[]`` for the pre-0.1.13 identity-only projection. Overridable per source via
    # ``SourceInstance.config["evidence_fields"]``.
    evidence_fields: list[str] = Field(
        default_factory=lambda: list(DEFAULT_EVIDENCE_FIELDS)
    )
    # Serialised-character budget for ONE projected event. When it binds, the
    # projection drops rule-DEFINITION metadata first and names what it withheld
    # back to the model, rather than cutting blindly mid-record.
    evidence_max_chars_per_event: int = Field(
        default=DEFAULT_EVIDENCE_MAX_CHARS_PER_EVENT,
        ge=0,
        le=MAX_EVIDENCE_MAX_CHARS_PER_EVENT,
    )

    # --- Polling (Section 6.1) ---
    poll_interval_seconds: int = 30
    poll_batch_size: int = 500
    cold_start_lookback_minutes: int = 60
    polling_enabled: bool = True

    # --- Models per role (Section 6.4) ---
    router_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=600)
    )
    investigator_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=2000)
    )
    formatter_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=1200)
    )
    standup_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=1200)
    )
    chat_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=1500)
    )
    # Single-event AI overview (Feature 2): follows the shared completion default.
    overview_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(max_tokens=900)
    )
    embedding_model: ModelConfig = Field(
        default_factory=lambda: ModelConfig(provider="openai", model="text-embedding-3-small")
    )

    # --- Decision thresholds (Section 8.5) ---
    # Auto-close policy (operator-tunable, per-verdict-class) — enforced
    # deterministically in case_manager.decide(). ``fp_auto_close`` is the
    # DEPRECATED predecessor, migrated into ``auto_close.false_positive`` by the
    # ``before`` validator below when a stored config predates ``auto_close``.
    fp_auto_close: FpAutoCloseConfig = Field(default_factory=FpAutoCloseConfig)
    auto_close: AutoClosePolicy = Field(default_factory=AutoClosePolicy)
    escalation_confidence: float = 0.6      # >= this on TRUE_POSITIVE = high-priority human
    critical_severity: float = 7.0

    # --- Rule catalog (C3-1): config-driven, pre-baked-but-editable detection
    # rules incl. ModSec sub-rules. Seeded on first run only (see
    # ``rule_catalog_seed_version``); an empty catalog preserves today's single
    # ``rule_field`` behaviour byte-for-byte. ---
    rule_catalog: list[RuleDefinition] = Field(default_factory=list)
    # Tracks which seed version produced the built-in rules; lets seeding be a
    # no-op once current and NEVER clobber an operator-edited (non-empty) catalog.
    rule_catalog_seed_version: int = 0
    # --- Per-rule model selection (C3-6b): keyed by rule name. Lower precedence
    # than a matching RuleDefinition.model_override, higher than model_for(). ---
    rule_model_override: dict[str, ModelConfig] = Field(default_factory=dict)

    # --- Correlation (Section 6.2) ---
    default_correlation: CorrelationRule = Field(default_factory=CorrelationRule)
    correlation_rules: dict[str, CorrelationRule] = Field(default_factory=dict)
    # Optional, GLOBAL cross-source correlation (Wave 5 / F6). Default ON since the
    # Autopilot overhaul; a single-source tenant is a no-op. When enabled, an additive
    # pass links open cases sharing an entity across >= min_sources sources (RELATED,
    # never merged).
    cross_source_correlation: CrossSourceCorrelationConfig = Field(
        default_factory=CrossSourceCorrelationConfig
    )
    risk_weights: RiskWeights = Field(default_factory=RiskWeights)
    asset_criticality: dict[str, float] = Field(default_factory=dict)  # entity value -> 0..100
    # CIDR-based internal-asset criticality (an IP inside a CIDR inherits its
    # criticality; max wins; falls back to the exact-value map above).
    asset_networks: list[AssetNetwork] = Field(default_factory=list)

    # --- Cost gate / caps (Section 6.3) ---
    caps: CapsConfig = Field(default_factory=CapsConfig)
    # Round 20 (LOGS SPEC 4.1): how the automatic investigator reads your logs (``v1`` by
    # default in 0.2.1; ``v2`` reads every source). Repaired on load, never rejected.
    investigator_logs: InvestigatorLogsConfig = Field(default_factory=InvestigatorLogsConfig)
    suppression_rules: list[SuppressionRule] = Field(default_factory=list)
    # Operator declarations that a detection is benign in THIS estate. Honoured
    # deterministically with no LLM call, under the distinct ``analyst_policy`` decision
    # owner, and excluded from every agent-performance statistic. Empty by default —
    # nothing changes until an operator explicitly declares something.
    analyst_rule_policies: list[AnalystRulePolicy] = Field(default_factory=list)

    # --- Automated scans (Surface 3) ---
    # Autopilot overhaul: the master switch defaults ON so a zero-config install actually
    # reasons over every alert + risk-scores every event (the single biggest OOTB lever).
    # Auto-investigation stays BOUNDED by the deterministic risk gate below + the per-tick
    # cap + the default budget backstop, so "read everything" can never become "spend
    # everything". Flip False to fully halt auto-investigation. Never feeds #3.
    background_scan_enabled: bool = True
    auto_forward_allowlist: list[str] = Field(default_factory=list)  # rule values that auto-scan
    # Autopilot overhaul: the deterministic RISK GATE for events-role clusters — a cluster
    # auto-forwards to the strong LLM investigator when it is alerts-role (bypasses the
    # gate) OR its deterministic ``risk_score >= auto_investigate_risk_floor``. Below-floor
    # events-role clusters stay $0 CANDIDATES (risk-scored + visible, never dropped, #4).
    # Default 70 == the cross-vendor "High" escalate floor (Elastic entity-risk banding,
    # STANDARDS.md). The ``autopilot_profile`` dial scales it (conservative 90 / balanced
    # 70 / aggressive 40). Advisory to routing only — NEVER feeds ``decide()`` (#3).
    auto_investigate_risk_floor: int = Field(default=70, ge=0, le=100)
    # Round 19 (EVR, D13): how clusters from feeds declared as Events reach an investigation
    # (signal by default; ``volume`` keeps the gate above). Routing only, never feeds ``decide()``.
    events_routing: EventsRoutingConfig = Field(default_factory=EventsRoutingConfig)

    # --- Enrichment / RAG / standup (Surfaces 3-4, Section 6.5/6.6) ---
    enrichment: EnrichmentConfig = Field(default_factory=EnrichmentConfig)
    rag: RagConfig = Field(default_factory=RagConfig)
    standup: StandupConfig = Field(default_factory=StandupConfig)
    trace: TraceConfig = Field(default_factory=TraceConfig)
    # Agentic chat loop bounds (chat revamp SPEC §4.2). Clamped on load, never
    # rejected (see ChatAgentConfig._repair), so a bad stored value cannot reset the
    # rest of this document.
    chat_agent: ChatAgentConfig = Field(default_factory=ChatAgentConfig)
    # Multi-agent roster + plain-text runbooks/playbooks (Vigil-inspired). All
    # default ON and degrade to prior behaviour when disabled.
    personas: PersonaConfig = Field(default_factory=PersonaConfig)
    # Round 14 (SPEC §4.10.19): the one Runbooks feature. ``playbooks`` is the retired
    # section, accepted on load for one release (its ``enabled`` mirrors
    # ``runbooks.investigator_guidance``; its ``dir`` is read once by the migration).
    runbooks: RunbookConfig = Field(default_factory=RunbookConfig)
    playbooks: LegacyProcedureConfig = Field(default_factory=LegacyProcedureConfig)
    # Threat-context case panel (Wave 6 / F11) — advisory, read-only, fail-open.
    threat_context: ThreatContextConfig = Field(default_factory=ThreatContextConfig)
    # Threshold automation (Wave 6 / F10) — default OFF; post-decision, #3-safe. It
    # runs AFTER the deterministic decision + save and may only tag/recommend/notify/
    # queue a re-investigation/request HITL approval — never set status or close.
    threshold_automation: ThresholdAutomationConfig = Field(
        default_factory=ThresholdAutomationConfig
    )
    # Operator-customisable branding/appearance (org logo + name + accent + theme).
    branding: BrandingConfig = Field(default_factory=BrandingConfig)
    # ORG-level pervasive-customization defaults (Wave 7): terminology label
    # overrides, org-shared saved views, org default theme. The ORG side of the
    # two-store customization model — merged ORG ← USER by the cascade resolver.
    # Admin-edited (settings PUT + the dedicated /api/prefs/org + /api/terminology
    # routes). All free-text is plain data, never an LLM prompt input (#9).
    customization: CustomizationConfig = Field(default_factory=CustomizationConfig)
    # Customisable human-facing case-ID nomenclature (F7). Default OFF → the UI
    # shows ``case_id`` exactly as before; enabling renders ``Case.case_number``.
    case_id_format: CaseIdFormatConfig = Field(default_factory=CaseIdFormatConfig)
    # Role-based access control (Wave 1). Default OFF → every authenticated user is
    # treated as super_admin (back-compat with the single-admin deployment).
    rbac: RBACConfig = Field(default_factory=RBACConfig)
    # Multi-factor auth (Wave 2 / F3) — per-user opt-in; this block only tunes
    # issuer/format + optional role enforcement (no secrets here).
    mfa: MfaConfig = Field(default_factory=MfaConfig)
    # Session / token policy (Wave 3) — idle/absolute TTL + step-up window + notify
    # toggles. Generous defaults so an existing auth-on deployment never expires
    # mid-run; enforced by the async session check in require_auth (no secrets here).
    session_policy: SessionPolicyConfig = Field(default_factory=SessionPolicyConfig)
    # SSO / OIDC (Wave 2 / F4) — default OFF; client secrets stay in the SECRET tier.
    sso: SSOConfig = Field(default_factory=SSOConfig)
    # Notifications (Wave 4 / F5) — default OFF; per-channel secrets stay in the
    # SECRET tier. Fires fire-and-forget AFTER the deterministic decision + save;
    # a send (or failure) can never block or alter the case decision/flow (#3).
    notifications: NotificationConfig = Field(default_factory=NotificationConfig)

    # Demo Mode (Wave 5) — reversible, isolated synthetic showcase. Default OFF so
    # production behaviour is byte-identical. When active, READ endpoints serve a
    # SEPARATE in-memory demo store (real cases hidden) and writes are $0 / mocked.
    demo: DemoConfig = Field(default_factory=DemoConfig)

    # --- Round 3 (additive/safe; budget and realtime are ON in the current autopilot;
    # NONE feeds case_manager.decide(), #3). SLA timers + ITIL priority matrix
    # (presentation/reporting), the LLM cost-budget ceiling (cost governance — gates
    # whether work RUNS, never alters a decision), and live-update transport. ---
    sla: SlaPolicy = Field(default_factory=SlaPolicy)
    priority_matrix: PriorityMatrix = Field(default_factory=PriorityMatrix)
    budget: BudgetConfig = Field(default_factory=BudgetConfig)
    realtime: RealtimeConfig = Field(default_factory=RealtimeConfig)
    # Provider circuit-breaker policy. SHIPPED IN ADVISORY MODE: ``enforce`` is False,
    # so an absent or default-constructed block observes and reports but REFUSES
    # NOTHING. It gates whether a call is ATTEMPTED, never what a case decides (#3),
    # and it writes no ledger row of its own (#6).
    resilience: ResilienceConfig = Field(default_factory=ResilienceConfig)
    # Public upstream metadata only. The corresponding service is hard-pinned to
    # api.github.com, cached, bounded, and read-only; this configuration can never
    # deploy or activate code.
    release_updates: ReleaseUpdateConfig = Field(default_factory=ReleaseUpdateConfig)
    # OWN-state retention intent.  Safe native enforcement is capability-aware:
    # Elasticsearch manages append-only audit/usage with ILM; mutable cases, live
    # configuration, connected source logs, and unsupported SQL tiers remain hot.
    storage_lifecycle: StorageLifecycleConfig = Field(default_factory=StorageLifecycleConfig)

    # --- Round 4 (tuning/baseline/campaign ON; batch inference remains opt-in;
    # NONE feeds case_manager.decide(), #3; #6 preserved). Nightly threshold auto-tuning
    # (proposes, never applies silently), batch-inference routing (cost governance —
    # gates HOW work runs, never alters a decision), streaming anomaly baselines
    # (surface candidates), and cross-case campaign clustering (presentation). ---
    threshold_tuning: ThresholdTuningConfig = Field(default_factory=ThresholdTuningConfig)
    batch: BatchConfig = Field(default_factory=BatchConfig)
    baseline: BaselineConfig = Field(default_factory=BaselineConfig)
    campaign: CampaignConfig = Field(default_factory=CampaignConfig)

    # --- Replay harness fixture capture (observational; never feeds decide(), #3).
    # ON by default because the bound is structural (ring_size x max_fixture_bytes),
    # and because a retrospective comparison is impossible in this system: only what
    # is captured from now on can be measured against a future change. ---
    replay_capture: ReplayCaptureConfig = Field(default_factory=ReplayCaptureConfig)

    # --- Rule-identity precedent (promotion / window fairness / futility) ---
    # Promotion is OFF by default (it changes what the investigator is told). The window
    # stratification and the futility report are ON: both are $0 read-side fairness and
    # observability fixes, and a flat precedent window is an outage waiting to happen.
    # None of it feeds ``case_manager.decide()`` (#3).
    precedent: PrecedentConfig = Field(default_factory=PrecedentConfig)

    # --- Round 15 (SPEC D3.4, D6.2). Both ON by default (#10); both repaired on load,
    # never rejected (see their ``_repair`` validators), and a live write out of range
    # answers 422 in ``put_settings``. Neither feeds ``case_manager.decide()`` (#3). ---
    # The Team activity page (per-person work counts from the audit log).
    team_activity: TeamActivityConfig = Field(default_factory=TeamActivityConfig)
    # The random, capped sample of automatic closes sent to a person for review.
    auto_close_review: AutoCloseReviewConfig = Field(default_factory=AutoCloseReviewConfig)
    # --- Round 20 (HUNT SPEC 4.1): the daily event review's plan. The review itself ships
    # OFF (HUNT-D4): whether it is on and who owns it live in the ``hunts`` schedule
    # document. Repaired on load, written only by ``PUT /api/hunts/schedule`` (``PUT
    # /api/settings`` answers ``409 hunting_moved``); never feeds ``decide()`` (#3). ---
    hunting: HuntingConfig = Field(default_factory=HuntingConfig)

    # --- Autopilot posture (overhaul) ---
    # One sensitivity dial that scales the three cost/aggression knobs
    # (auto_investigate_risk_floor / budget.daily_usd / caps.max_auto_investigations_per_tick)
    # via :func:`autopilot_bounds`. ``balanced`` is the OOTB default and its bounds equal the
    # field defaults, so a fresh install is internally consistent. Advisory routing/cost only
    # — NEVER feeds ``decide()`` (#3).
    autopilot_profile: Literal["conservative", "balanced", "aggressive"] = "balanced"
    # Migration marker: the posture version this stored config has adopted. A stored config
    # below :data:`CURRENT_AUTOPILOT_CONFIG_VERSION` auto-adopts the ON defaults ONCE via the
    # ``_migrate_autopilot`` before-validator; fresh installs get CURRENT directly.
    autopilot_config_version: int = Field(default=CURRENT_AUTOPILOT_CONFIG_VERSION, ge=0)
    # One-time UI reassurance banner: set True only when an UPGRADE auto-adopted the new
    # default-ON posture (so a suddenly-triaging install is announced, not surprising). The
    # webui clears it after showing it once. False on every fresh install.
    show_autopilot_banner: bool = False

    # --- Misc ---
    setup_complete: bool = False
    read_only_settings_mode: bool = False

    def investigation_caps(self) -> CapsConfig:
        """Round 20 (LOGS-D14): the caps one investigation runs under. ``caps`` in ``v1``; in
        ``v2`` a copy with ``max_tool_calls``, ``max_tokens`` and ``timeout_seconds`` taken from
        ``investigator_logs``. Every reader of those three for an investigation calls this, so
        v1's caps never change and a v2 run is never abandoned at v1's time."""
        logs = self.investigator_logs
        if logs.mode != "v2":
            return self.caps
        return self.caps.model_copy(update={
            "max_tool_calls": logs.max_tool_calls,
            "max_tokens": logs.max_tokens,
            "timeout_seconds": logs.timeout_seconds,
        })

    def correlation_for(self, rule_value: str) -> CorrelationRule:
        """Return the correlation rule for a given rule value, or the default."""
        return self.correlation_rules.get(rule_value, self.default_correlation)

    def evidence_fields_from_config(
        self, config: "Mapping[str, Any] | None"
    ) -> tuple[str, ...]:
        """One source's effective evidence projection, from its raw connector config.

        The single expression of the source-over-global precedence, so the two
        callers that resolve it — the prompt path (by source id, through
        :meth:`evidence_fields_for`) and the ``es_query`` tool (directly, from the
        connector it is bound to) — cannot disagree. An absent key inherits the
        global list; an explicit ``[]`` is an operator pinning the narrow
        identity-only projection.
        """
        raw = (config or {}).get("evidence_fields")
        if raw is None:
            return normalise_evidence_fields(self.evidence_fields)
        return normalise_evidence_fields(raw)

    def evidence_budget_from_config(self, config: "Mapping[str, Any] | None") -> int:
        """One source's effective per-event budget, clamped. See above for precedence."""
        raw = (config or {}).get("evidence_max_chars_per_event")
        if raw is None:
            return self.evidence_budget()
        return clamp_evidence_budget(raw)

    def evidence_fields_for(
        self, source_ids: Sequence[str] | None = None
    ) -> tuple[str, ...]:
        """The effective evidence projection for a cluster, by contributing source.

        A cluster can span sources (cross-source correlation), so per-source lists
        are UNIONED in source order rather than one winning. Union, not replace,
        because dropping a source's decision field just because a co-correlated
        source pinned a narrower list is precisely the invisible-field failure this
        projection exists to prevent. A wildcard on any contributing source wins, it
        being the superset of every other answer.

        With no ``source_ids`` (or none of them configured) this is the global
        ``evidence_fields``, which is what a single-source deployment always gets.
        """
        global_fields = normalise_evidence_fields(self.evidence_fields)
        if not source_ids:
            return global_fields
        by_id = {s.id: s for s in self.sources}
        out: list[str] = []
        seen: set[str] = set()
        matched = False
        for source_id in source_ids:
            source = by_id.get(source_id)
            if source is None:
                continue
            matched = True
            resolved = self.evidence_fields_from_config(source.config)
            if is_wildcard(resolved):
                return (EVIDENCE_WILDCARD,)
            for path in resolved:
                if path not in seen:
                    seen.add(path)
                    out.append(path)
        if not matched:
            return global_fields
        return normalise_evidence_fields(out)

    def evidence_budget(self) -> int:
        """The global per-event serialised-character budget, clamped to range.

        Clamped at READ time because the same key is overlaid per source through
        ``model_copy(update=...)``, which does not validate.
        """
        return clamp_evidence_budget(self.evidence_max_chars_per_event)

    def evidence_budget_for(self, source_ids: Sequence[str] | None = None) -> int:
        """The per-event budget for a cluster, by contributing source.

        Resolved alongside :meth:`evidence_fields_for` so the prompt path applies the
        SAME per-source configuration to both halves of the projection — a per-source
        field list honoured against a global budget would silently withhold the very
        fields that source was configured to surface. A cluster spanning sources takes
        the most generous budget, matching the union semantics of the field list.
        """
        if not source_ids:
            return self.evidence_budget()
        by_id = {s.id: s for s in self.sources}
        budgets = [
            self.evidence_budget_from_config(source.config)
            for source_id in source_ids
            if (source := by_id.get(source_id)) is not None
        ]
        return max(budgets) if budgets else self.evidence_budget()

    def free_text_search_fields(self) -> list[str]:
        """The fields a connector matches a free-text ``contains`` against.

        Derived from the SAME ``evidence_fields`` the prompt projection uses, so a
        field the model can see is a field the model can then search for.
        """
        return _resolve_free_text_search_fields(
            rule_name_field=self.rule_name_field,
            message_field=self.message_field,
            evidence_fields=self.evidence_fields,
        )

    def entity_strategy_for(self, source: "SourceInstance | None") -> EntityStrategy:
        """The effective entity-resolution strategy for a source: the source's own
        ``config["entity_strategy"]`` override, else the global default. Keeps the
        entity-agnostic fallback per-source configurable (NO-SOURCE-IP fix)."""
        if source is not None:
            override = source.entity_strategy()
            if override is not None:
                return override
        return self.entity_strategy

    def primary_source(self) -> "SourceInstance | None":
        """The source the poller + es_query read from.

        Only PULL sources can be primary. Push/queue/object receivers have no query
        surface and must never be reinterpreted as an Elasticsearch connector.
        Prefers the enabled pull source explicitly flagged ``is_primary``; else the
        first enabled pull source; else None. An entirely empty source list retains
        the legacy implicit Elasticsearch behavior; a non-empty push-only list is
        handled by a no-query connector in :class:`AppState`.
        """
        if not self.sources:
            return None
        try:
            # Registry authority also protects old persisted receiver rows that
            # predate ``ingest_mode`` and therefore deserialize with its PULL default.
            from .connectors.registry import get_registry

            registry = get_registry()
            eligible = [
                source
                for source in self.sources
                if source.enabled
                and not registry.is_receiver(source.source_type)
                and (
                    registry.is_pull(source.source_type)
                    or source.ingest_mode == IngestMode.PULL
                )
            ]
        except Exception:  # noqa: BLE001 — config loading must remain fail-safe
            eligible = [
                source
                for source in self.sources
                if source.enabled and source.ingest_mode == IngestMode.PULL
            ]
        primary = next((s for s in eligible if s.is_primary), None)
        if primary is not None:
            return primary
        return eligible[0] if eligible else None

    def source_by_id(self, source_id: str | None) -> "SourceInstance | None":
        """The configured source whose ``id`` matches ``source_id`` (or None).

        Used by the poller fan-out (Round 4) so each per-source :class:`Poller`
        resolves ITS OWN :class:`SourceInstance` — e.g. for the per-source entity
        strategy — instead of always the primary. A falsy id, or an id that matches
        no configured source (e.g. the legacy implicit source_type default id like
        ``"elasticsearch"``), returns None so the caller falls back to the primary
        source's / global strategy, preserving single-source behaviour."""
        if not source_id:
            return None
        return next((s for s in self.sources if s.id == source_id), None)

    def match_rule(self, src: dict[str, Any]) -> RuleDefinition | None:
        """Classify a raw log ``_source`` against the rule catalog (C3-1).

        Evaluates ENABLED rules in ascending ``priority`` (ties broken by their
        order in the catalog) and returns the FIRST whose ``match`` matches, so a
        lower-priority ModSec sub-rule wins over the generic ``modsec_audit_log``
        rule. Returns ``None`` when nothing matches (caller falls back to today's
        single-``rule_field`` derivation)."""
        ordered = sorted(
            (rd for rd in self.rule_catalog if rd.enabled),
            key=lambda rd: rd.priority,
        )
        for rd in ordered:
            if rd.match.matches(src):
                return rd
        return None

    def correlation_for_def(self, rd: "RuleDefinition | None") -> CorrelationRule:
        """Resolve the correlation rule for a matched RuleDefinition (C3-1).

        Precedence mirrors how ``correlate`` resolves a bucket today:
        ``rd.correlation`` (inline override) → ``correlation_rules[rd.name]`` →
        ``default_correlation``. With no matched def, falls back to the default."""
        if rd is not None and rd.correlation is not None:
            return rd.correlation
        if rd is not None:
            return self.correlation_rules.get(rd.name, self.default_correlation)
        return self.default_correlation

    def widest_correlation_window_seconds(self) -> int:
        """The widest correlation window any configured rule can ask for (Round 16 B07):
        the default window, every ``correlation_rules`` entry, and every ENABLED
        rule-catalog definition's effective window (:meth:`correlation_for_def`, which
        prefers the inline correlation the Detection and Rules editor saves); a
        definition whose mode is ``never`` is skipped, it never correlates. The poller
        and the push look-back both read it, so a catalog rule's 1-hour threshold sees
        an hour of events, not the default window."""
        windows = [self.default_correlation.window_seconds]
        windows.extend(rule.window_seconds for rule in self.correlation_rules.values())
        for rd in self.rule_catalog:
            if not rd.enabled:
                continue
            resolved = self.correlation_for_def(rd)
            if resolved.mode == CorrelationMode.NEVER:
                continue
            windows.append(resolved.window_seconds)
        return max(int(w) for w in windows)

    def model_for(self, role: str) -> ModelConfig:
        mapping = {
            "router": self.router_model,
            "investigator": self.investigator_model,
            "formatter": self.formatter_model,
            "standup": self.standup_model,
            "chat": self.chat_model,
            "overview": self.overview_model,
            "embedding": self.embedding_model,
        }
        return mapping.get(role, self.router_model)

    def maybe_seed_rule_catalog(self) -> bool:
        """Idempotently seed the built-in rule catalog IN PLACE (C3-1).

        Seeds ONLY when the stored catalog is empty OR its
        ``rule_catalog_seed_version`` is older than ``RULE_CATALOG_SEED_VERSION``.
        A non-empty, operator-edited catalog at the current seed version is NEVER
        overwritten, and a non-empty catalog at an older seed version is only
        HEALED in place. Full seeding therefore happens on a FRESH INSTALL only,
        and what it writes is the illustrative sample catalog documented on
        ``default_rule_catalog`` — starter content every deployer is expected to
        replace with their own detections. Returns True if the catalog was
        (re)seeded."""
        if self.rule_catalog and self.rule_catalog_seed_version >= RULE_CATALOG_SEED_VERSION:
            return False
        if self.rule_catalog:
            # Catalog already has operator content — bump the version marker so we
            # don't re-evaluate every boot, but DO NOT clobber their edits. We DO heal
            # the known-broken ModSec match field: ``rule.id.keyword`` is an ES index
            # sub-field that never exists in ``_source``, so it never matched (audit #16).
            # That is unambiguously a bug, not an operator choice, so rewriting it to the
            # real ``rule.id`` path is safe and preserves every other edit.
            healed = False
            for _r in self.rule_catalog:
                if getattr(getattr(_r, "match", None), "field", "") == "rule.id.keyword":
                    _r.match.field = "rule.id"
                    healed = True
            self.rule_catalog_seed_version = RULE_CATALOG_SEED_VERSION
            return healed
        self.rule_catalog = default_rule_catalog()
        self.rule_catalog_seed_version = RULE_CATALOG_SEED_VERSION
        return True

    def model_for_rule(self, role: str, rule_value: str | None) -> ModelConfig:
        """Per-rule model selection (C3-6b).

        Precedence: (1) a matching ``RuleDefinition.model_override[role]`` for
        ``rule_value``, (2) ``rule_model_override[rule_value]``, (3) the role
        default ``model_for(role)``. Identical to ``model_for(role)`` whenever no
        per-rule override exists, so behaviour is unchanged out of the box.

        ``role`` may be a ``Role`` enum or its string value (mirrors
        ``model_for``); we key everything on its string form."""
        role_str = str(getattr(role, "value", role))
        if rule_value:
            for rd in self.rule_catalog:
                if rd.name == rule_value and role_str in rd.model_override:
                    return rd.model_override[role_str]
            override = self.rule_model_override.get(rule_value)
            if override is not None:
                return override
        return self.model_for(role_str)


# --------------------------------------------------------------------------- #
# Built-in rule catalog (C3-1) — SAMPLE starter content, seeded on first run only.
# --------------------------------------------------------------------------- #
# ILLUSTRATIVE, NOT A CONTRACT.  These 13 ``event.module`` values are the log
# vocabulary of ONE reference environment.  They ship so that a cold install has a
# working, inspectable catalog instead of an empty screen — they are NOT a claim
# about what any other deployment emits, and every deployer is expected to edit,
# disable, or replace them with their own detections (Settings → Detection &
# Rules).  ``maybe_seed_rule_catalog`` only writes them into an EMPTY catalog, so
# this list affects FRESH INSTALLS ONLY and can never overwrite operator content.
#
# Nothing downstream may depend on a value from this list. The built-in runbooks
# (``backend/app/runbooks/library/``) name some of these rules among their
# ``applies_when.rule_ids``, as any-of match candidates held to the portable
# identifier shape (``backend/tests/test_portability_contract.py``); a deployment
# whose rules differ publishes its own copy of a built-in, which replaces it.
_SAMPLE_EVENT_MODULES: tuple[str, ...] = (
    "mail_apache_access",
    "mail_auth",
    "mail_fim",
    "ml_stats",
    "modsec_audit_log",
    "openvas_report",
    "postfix",
    "roundcube_login",
    "suricata_mail",
    "waf-nginx-access",
    "waf_auth",
    "web_apache_access",
    "web_auth",
)

# ModSecurity sub-detections, keyed by the OWASP CRS ``rule.id`` prefix. These
# get a LOWER ``priority`` than the generic ``modsec_audit_log`` rule so a ModSec
# event classifies as its specific sub-rule first, falling back to the generic.
# Same status as the list above: sample starter content for a fresh install.
_MODSEC_SUBRULES: tuple[tuple[str, str, str], ...] = (
    ("modsec_xss", "941", "ModSecurity OWASP CRS XSS (rule.id 941xxx)"),
    ("modsec_sqli", "942", "ModSecurity OWASP CRS SQL injection (rule.id 942xxx)"),
    ("modsec_lfi", "930", "ModSecurity OWASP CRS LFI / file inclusion (rule.id 930xxx)"),
    ("modsec_rce", "932", "ModSecurity OWASP CRS RCE (rule.id 932xxx)"),
    ("modsec_scanner", "913", "ModSecurity OWASP CRS scanner detection (rule.id 913xxx)"),
)


#: Round 19 (EVR, 4.3): the bundled ModSecurity detection sub-rules, a routing ``rule`` signal for a
#: cluster from a feed declared as Events (a statement that the rule is a detection).
MODSEC_DETECTION_RULES: frozenset[str] = frozenset(name for name, _prefix, _desc in _MODSEC_SUBRULES)


def default_rule_catalog() -> list[RuleDefinition]:
    """Build the SAMPLE starter catalog: 13 ``event.module`` rules plus the 5
    ModSec sub-rules. ModSec sub-rules carry a lower ``priority`` (50) than the
    generic rules (100) so they classify first.

    Every entry here is illustrative starter content taken from one reference
    environment, and this function only ever seeds an EMPTY catalog (see
    ``Preferences.maybe_seed_rule_catalog``) — so it shapes FRESH INSTALLS ONLY and
    never overwrites operator edits. Operators are expected to edit, disable, or
    replace these with the detections their own SIEM actually emits."""
    rules: list[RuleDefinition] = [
        RuleDefinition(
            name=name,
            description=f"Sample detection '{name}' (event.module) — replace with your own.",
            match=RuleMatch(field="event.module", op="equals", value=name),
            priority=100,
        )
        for name in _SAMPLE_EVENT_MODULES
    ]
    rules.extend(
        RuleDefinition(
            name=name,
            description=desc,
            match=RuleMatch(field="rule.id", op="prefix", value=prefix),
            priority=50,
        )
        for name, prefix, desc in _MODSEC_SUBRULES
    )
    return rules
