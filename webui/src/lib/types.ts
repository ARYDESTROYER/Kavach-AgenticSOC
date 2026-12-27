/**
 * TypeScript mirrors of the backend data contracts (subset the UI consumes).
 *
 * These mirror, but do not import from, the Python Pydantic models in
 * `backend/app/`. Keep them additive-compatible: the backend forwards arbitrary
 * JSON so unknown fields are harmless. See:
 *   - `backend/app/connectors/base.py`  (ConnectorManifest / AuthField / ConnectionTest)
 *   - `backend/app/config.py`           (Preferences / SourceInstance)
 *   - `backend/app/api/routes.py`       (endpoint shapes)
 *
 * The Round 14 contracts live in type-only modules beside this one
 * (`types-audit.ts`, `types-dashboards.ts`, `types-rules.ts`, `types-runbooks.ts`)
 * and are re-exported at the end of this module, so `@/lib/types` names every
 * contract. Their names never repeat a name declared here (a test pins it).
 */
import type { AuditExportJobParams } from './types-audit';
import type { HuntOutcome, HuntingConfig } from './types-hunts';
import type {
  CaseSelectionFacts,
  MatchExplanation,
  RunbookGuidanceStatus,
  RunbookSelectionMethod,
  RunbookSelectionPosture,
  RunbookTrialView,
} from './types-runbooks';

// --------------------------------------------------------------------------- //
// Auth (optional; the gate is a no-op when `enabled` is false).
// --------------------------------------------------------------------------- //
/** The six SOC operator roles (Wave 1 RBAC). Mirrors backend `UserRole`. */
export type UserRole =
  | 'super_admin'
  | 'soc_manager'
  | 'analyst_tier2'
  | 'analyst_tier1'
  | 'responder'
  | 'auditor';

export interface AuthUser {
  username: string;
  role?: UserRole | string;
  must_change_password?: boolean;
  /** Wave 2 (MFA): whether this account has a second factor enrolled. */
  mfa_enabled?: boolean;
  /**
   * Round 17: how many digits an authenticator code has (the `mfa.digits` setting, 6 to
   * 8), on the signed-in GET /api/auth/me user, so the fresh sign-in code entry matches it.
   */
  mfa_digits?: number;
  // ---- Round-2 Wave 2: self-service profile fields (all additive, defaulted). //
  // Every value here is operator/user-entered → render as PLAIN text (#9). The
  // backend `User.public()` projection NEVER includes password_hash/mfa_secret.
  /** Friendly name shown instead of the username (or ""). */
  display_name?: string;
  /** A short handle / nickname (or ""). */
  alias?: string;
  /** A bounded `data:image/(png|webp|jpeg)` URL for the user avatar (or ""). */
  avatar?: string;
  /** A secondary contact email (or ""). */
  alt_email?: string;
  /** IANA timezone id the user prefers (e.g. "Europe/London"), or "". */
  timezone?: string;
  /** BCP-47 locale tag (e.g. "en-US"), or "". */
  locale?: string;
}

/**
 * Why a session ended (Round 12, GET /api/auth/me `reason`). The server reports it
 * once, clears the cookie, and the sign-in page explains it calmly.
 */
export type SessionEndReason =
  | 'revoked'
  | 'idle_expired'
  | 'absolute_expired'
  | 'tv_mismatch'
  | (string & {});

/** The live session summary on an authenticated GET /api/auth/me (Round 12). */
export interface AuthSessionSummary {
  /** True when this session came from a "Remember me" sign-in. */
  remember: boolean;
  /** When the server will end the session regardless of activity (ISO). */
  expires_at?: string;
  /** When the session ends if it stays idle (ISO; moves with activity). */
  idle_expires_at?: string;
}

/** GET /api/auth/me — describes whether auth is on and the session state. */
export interface AuthMe {
  authenticated: boolean;
  auth_enabled: boolean;
  user: AuthUser | null;
  /** Present when the presented session has ended (registry-aware, Round 12). */
  reason?: SessionEndReason;
  /**
   * The limit that ended it, in seconds. Reported for API clients; the Console never
   * shows it (Round 14 SPEC §4.1).
   */
  lifetime_seconds?: number;
  /** Whether the ended session had been remembered. */
  remembered?: boolean;
  /** The live session summary (authenticated only). */
  session?: AuthSessionSummary;
  /**
   * Round 14 (SPEC §4.4.5, D16): true when row-level data scope (`can_object`) is on
   * and applies to this viewer's role for cases. Case-derived dashboard widgets then
   * do not fetch and read "Hidden while row-level scope is on.".
   */
  object_scoped?: boolean;
}

// --------------------------------------------------------------------------- //
// Account / profile self-service (Round-2 Wave 2) — GET/PUT /api/account/me.
// --------------------------------------------------------------------------- //
/**
 * GET /api/account/me — the signed-in user's own profile. The route nests it under
 * `user` (`env_managed` beside it); `api.account.*` return it flat, as typed here.
 *
 * `username` + `role` are read-only identity; the rest are self-editable. Every
 * value is user-entered → render as PLAIN text (#9). Secrets are NEVER present
 * (the backend `public()` projection excludes password_hash/mfa_secret/etc).
 *
 * `env_managed:true` means the principal is the env single-admin (not a stored
 * KV user): the profile is a read-only stub and PUT is rejected server-side.
 */
export interface AccountProfile {
  username: string;
  role?: UserRole | string;
  /** True for the env-provisioned single admin (no editable stored profile). */
  env_managed?: boolean;
  /** Whether this account has a TOTP second factor enrolled. */
  mfa_enabled?: boolean;
  display_name?: string;
  alias?: string;
  /** A bounded `data:image/...` avatar URL, or "". */
  avatar?: string;
  alt_email?: string;
  timezone?: string;
  locale?: string;
  created_at?: string;
  last_login_at?: string | null;
  [key: string]: unknown;
}

/**
 * Body for PUT /api/account/me — all fields optional (partial update). Omitted
 * fields are left untouched; an empty string clears a value.
 */
export interface AccountProfileBody {
  display_name?: string;
  alias?: string;
  alt_email?: string;
  timezone?: string;
  locale?: string;
}

// --------------------------------------------------------------------------- //
// Sessions & access policy (Round-2 Wave 3) — /api/sessions, /api/admin/sessions,
// /api/auth/refresh, /api/auth/reauth, /api/account/activity, prefs.session_policy.
//
// Every session field is request-derived (User-Agent / IP / geo) and therefore
// UNTRUSTED → render `ua_*`, `ip`, `ip_city`, `ip_country`, `location` as PLAIN
// text (#9). The backend NEVER returns the JWT, the refresh token, or any hash —
// only non-secret session metadata (#10).
// --------------------------------------------------------------------------- //
/**
 * One registered session (GET /api/sessions own; GET /api/admin/sessions all).
 *
 * `current:true` marks the session the caller is using right now ("This device").
 * All UA/IP/geo values are request-derived → render PLAIN, never as markup/links.
 */
export interface Session {
  /** Opaque 128-bit session id (the `sid` JWT claim). */
  sid: string;
  /** The owning account (admin console shows it; own listing omits/echoes it). */
  username?: string;
  /** True for the session the request was made from ("This device"). */
  current?: boolean;
  /** Whether the session has been revoked (admin listings may include these). */
  revoked?: boolean;
  /** ISO timestamps for the session lifecycle (all optional / best-effort). */
  created_at?: string;
  last_active_at?: string | null;
  last_authn_at?: string | null;
  absolute_expiry_at?: string | null;
  idle_expiry_at?: string | null;
  revoked_at?: string | null;
  /** Who revoked it (admin/self/system) + why — plain text. */
  revoked_by?: string | null;
  revoke_reason?: string | null;
  /** Request-derived network + geo (UNTRUSTED — render PLAIN). */
  ip?: string | null;
  ip_city?: string | null;
  ip_country?: string | null;
  /** Pre-composed "City, Country" label when the backend supplies one. */
  location?: string | null;
  /** Parsed User-Agent fields + the raw header (UNTRUSTED — render PLAIN). */
  ua_raw?: string | null;
  ua_browser?: string | null;
  ua_os?: string | null;
  /** The client kind (e.g. "web"/"api"/"cli") + the MFA method used at sign-in. */
  client_type?: string | null;
  mfa_method?: string | null;
  /**
   * True for a "Remember me" sign-in (Round 12) that is still live and still
   * remembered under the current policy; false once the session has ended.
   */
  remember?: boolean;
  /** The remembered lifetime granted at sign-in, in seconds (0 when not remembered). */
  remember_seconds?: number;
  /**
   * The earliest moment the server ends this session if it is not used again: the
   * earlier of the inactivity deadline and the hard limit (ISO, live policy). In the
   * past for a session that has ended.
   */
  expires_at?: string | null;
  /** When inactivity ends it (moves with each request; ISO, live policy). */
  effective_idle_expires_at?: string | null;
  /** The hard limit activity never extends (ISO, live policy). */
  effective_absolute_expires_at?: string | null;
  /**
   * Whether the session can still be used under the live policy (the same check
   * every request runs). Absent from older backends.
   */
  active?: boolean;
  /** Why an ended session ended (empty while active). */
  ended_reason?: '' | 'revoked' | 'idle_expired' | 'absolute_expired' | string;
  [key: string]: unknown;
}

/** GET /api/sessions and GET /api/admin/sessions — the session listing. */
export interface SessionsResponse {
  sessions: Session[];
  count?: number;
  [key: string]: unknown;
}

/**
 * Preferences.session_policy — the token/session lifecycle policy (admin-editable
 * under Settings > Security). All durations are in SECONDS. Defaulted + additive:
 * an absent block uses the backend's generous defaults (so existing sessions never
 * expire mid-run). Booleans gate the optional new-device / terminate notifications.
 */
export interface SessionPolicy {
  /** Short-lived access-token lifetime (seconds). */
  access_ttl?: number;
  /** Idle window — a session is revoked after this long without activity (seconds). */
  idle_timeout?: number;
  /** Hard cap on a session's total lifetime regardless of activity (seconds). */
  absolute_lifetime?: number;
  /** Refresh-token lifetime (seconds). */
  refresh_ttl?: number;
  /** Step-up "sudo" window — sensitive actions re-prompt after this long (seconds). */
  sudo_reauth_window?: number;
  /** Email the user when a session is created from a new device/location. */
  notify_on_new_device?: boolean;
  /** Email the user when one of their sessions is terminated. */
  notify_on_terminate?: boolean;
  /** The "Remember me" sign-in policy (Round 12). */
  remember_me?: RememberMePolicy;
  [key: string]: unknown;
}

/**
 * Preferences.session_policy.remember_me (Round 12, SPEC §3.1). Durations are in
 * SECONDS. The server repairs out-of-range values (1 h .. 24 h).
 */
export interface RememberMePolicy {
  /** Offer "Remember me" on the sign-in page (default true). */
  enabled?: boolean;
  /** How long a remembered device stays signed in (3600..86400, default 86400). */
  duration_seconds?: number;
  /** Optional inactivity limit for remembered sessions; null = none. */
  idle_seconds?: number | null;
  /** Roles that are never remembered. */
  excluded_roles?: string[];
  /** Allow a remembered session on a plain-HTTP console (not recommended). */
  allow_insecure_http?: boolean;
}

/**
 * One recent audit event for the signed-in user (GET /api/account/activity).
 * Every value is system/operator-derived → render PLAIN. The shape is loose (the
 * backend forwards audit docs verbatim); the well-known fields are documented.
 */
export interface ActivityEvent {
  /** Audit doc id (react key). */
  id?: string;
  /** When it happened (ISO). */
  ts?: string;
  /** The action type (e.g. "AUTH_EVENT" / "USER_MGMT" / "SESSION") — plain text. */
  action?: string;
  /** The friendly event name the Audit log shows (e.g. "Signed in"), when the server sends it. */
  event_label?: string;
  /** A short human-readable summary of the event (UNTRUSTED — plain text). */
  detail?: string;
  /** The actor (usually the user themselves) — plain text. */
  actor?: string;
  /** Request-derived network context for the event (UNTRUSTED — plain text). */
  ip?: string | null;
  ua_browser?: string | null;
  ua_os?: string | null;
  location?: string | null;
  [key: string]: unknown;
}

/**
 * GET /api/account/activity: the user's recent audit trail. The server answers
 * `{activity: [...]}` with audit records (`action`, `action_type`, `result_summary`,
 * `client.ip`, ...); `activityRows` in the Sessions page maps them onto
 * {@link ActivityEvent}. `events` is read too, so a differently shaped answer still shows.
 */
export interface ActivityResponse {
  activity?: ActivityEvent[];
  events?: ActivityEvent[];
  count?: number;
  [key: string]: unknown;
}

/**
 * POST /api/auth/reauth: the step-up result. The body carries only non-secret
 * confirmation (no token is returned to JS).
 */
export interface ReauthResult {
  ok: boolean;
  /** Echoed user (post-reauth identity), when present. */
  user?: AuthUser;
  [key: string]: unknown;
}

/**
 * POST /api/auth/login (200). Two shapes (Wave 2):
 *   - normal:   { token, user }
 *   - MFA step: { requires_mfa:true, pending_token } (NO session yet — phase 2 at
 *               /api/auth/mfa/verify). 401s surface as an ApiError with `detail`.
 */
export interface LoginResult {
  token?: string;
  user?: AuthUser;
  /** Present (true) when the account needs a second factor before a session. */
  requires_mfa?: boolean;
  /**
   * Present (true) when MFA is MANDATED for the account but not yet ENROLLED: no
   * code challenge is possible, so the client must complete enrollment at
   * /api/auth/mfa/enroll-setup + /enroll-confirm using the same `pending_token`
   * (confirm mints the full session). Branch on this BEFORE `requires_mfa`.
   */
  mfa_enrollment_required?: boolean;
  /** A short-lived half-auth token to exchange at /api/auth/mfa/verify. */
  pending_token?: string;
  /** Round 17: with `requires_mfa`, how many digits the authenticator code has (6 to 8). */
  mfa_digits?: number;
  /** Round 12: whether this sign-in was remembered (persistent, bounded cookie). */
  remembered?: boolean;
  /** Why a remember request was or was not granted. */
  remember_reason?: RememberReason;
  /** When the new session's token expires (ISO). */
  session_expires_at?: string;
}

/** The server's Remember-me decision (Round 12). */
export type RememberReason =
  | 'ok'
  | 'not_requested'
  | 'disabled'
  | 'role_excluded'
  | 'insecure_transport'
  | (string & {});

/** GET /api/setup/status `remember_me` — the public sign-in policy (Round 12). */
export interface RememberMeStatus {
  enabled: boolean;
  /** The lifetime a new remembered sign-in gets (the policy duration, capped by the absolute lifetime). */
  duration_seconds: number;
  /**
   * How long a remembered device may go unused before it is signed out (seconds);
   * 0 or absent when no inactivity limit is shorter than `duration_seconds`.
   */
  idle_seconds?: number;
  /** True when THIS console's transport would refuse a remembered session. */
  insecure_blocked: boolean;
  /** Whether the session cookie is marked Secure (AUTH_COOKIE_SECURE); never a secret. */
  secure_cookies?: boolean;
  /**
   * Whether AUTH_COOKIE_SECURE was set explicitly rather than left at its `false`
   * default, so the console can say "AUTH_COOKIE_SECURE=false" or "not set" truthfully.
   * Absent from an older server; never a value.
   */
  secure_cookies_configured?: boolean;
  /** How long a sign-in WITHOUT Remember me lasts (the token lifetime, AUTH_TOKEN_HOURS). */
  standard_session_seconds?: number;
}

// --------------------------------------------------------------------------- //
// MFA (TOTP) — Wave 2 / F3.
// --------------------------------------------------------------------------- //
/** POST /api/auth/mfa/setup — the enrollment payload (shown ONCE). */
export interface MfaSetupResult {
  /** The Base32 TOTP secret (also encoded in `otpauth_uri`) — for manual entry. */
  secret: string;
  /** The `otpauth://totp/...` URI to render as a QR for authenticator apps. */
  otpauth_uri: string;
  /** 10 single-use recovery codes — show + let the operator save them now. */
  recovery_codes: string[];
}

// --------------------------------------------------------------------------- //
// SSO (OIDC) — Wave 2 / F4.
// --------------------------------------------------------------------------- //
/** One enabled SSO provider for the login screen (GET /api/auth/sso/providers). */
export interface SsoProviderPublic {
  id: string;
  type: 'google' | 'microsoft' | 'generic' | string;
  display_name: string;
}

export interface SsoProvidersResponse {
  providers: SsoProviderPublic[];
}

/** GET /api/auth/sso/authorize — the IdP redirect URL. */
export interface SsoAuthorizeResult {
  auth_url: string;
}

/** A configured SSO provider (the admin editor; mirrors backend `SSOProvider`). */
export interface SsoProviderConfig {
  id: string;
  type: 'google' | 'microsoft' | 'generic';
  display_name?: string;
  enabled?: boolean;
  client_id?: string;
  tenant?: string | null;
  discovery_url?: string | null;
  scopes?: string;
  allowed_domains?: string[];
  allowed_tenants?: string[];
  group_claim?: string | null;
  group_role_map?: Record<string, string>;
  auto_create_users?: boolean;
  default_role?: string;
}

/** Preferences.sso block (admin editor). */
export interface SsoConfig {
  enabled?: boolean;
  providers?: SsoProviderConfig[];
}

/** Preferences.mfa block (admin tuning; per-user enrollment is self-service). */
export interface MfaConfig {
  issuer?: string;
  digits?: number;
  period?: number;
  enforce_for_roles?: string[];
}

/** A managed multi-user account (GET/POST/PUT /api/users). Never carries a hash. */
export interface User {
  username: string;
  role: UserRole | string;
  active: boolean;
  must_change_password: boolean;
  created_at: string;
  last_login_at: string | null;
  /** Whether the user has ENROLLED a TOTP factor (self-service; admin can only force-disable). */
  mfa_enabled?: boolean;
  /**
   * The admin-set MFA MANDATE (required ≠ enrolled — no secret is minted). A mandated
   * but unenrolled user is walked through enrollment at their next sign-in.
   */
  mfa_required?: boolean;
  /** Full/display name ("" when unset). Operator-entered → render as PLAIN text (#9). */
  display_name?: string;
  /** Contact email ("" when unset). Operator-entered → render as PLAIN text (#9). */
  email?: string;
  /** Contact/mobile number ("" when unset). Operator-entered → render as PLAIN text (#9). */
  phone?: string;
  /**
   * Free-form per-user bag; the custom-role assignment rides here under
   * `custom_roles` (names only — see PUT /api/users/{username}/roles).
   */
  prefs?: { custom_roles?: string[] } & Record<string, unknown>;
}

/**
 * POST /api/users — the create-user request (users:manage). Everything beyond
 * username/password/role is additive; the SERVER stays authoritative for validation
 * (password ≥ 8, base role must be a built-in, email/phone sanity checks, and
 * `custom_roles` must name EXISTING custom roles).
 */
export interface UserCreateOptions {
  username: string;
  password: string;
  /** Base role — one of the six built-ins (backend default: analyst_tier1). */
  role?: string;
  /** Full name (≤200 chars; plain text, #9). */
  display_name?: string;
  /** Contact email (≤200 chars; must contain "@", no whitespace — server-validated). */
  email?: string;
  /** Mobile number (charset "+ 0-9 space - ( )" — server-validated). */
  phone?: string;
  /** Mandate MFA: they must set up an authenticator at their next sign-in. */
  mfa_required?: boolean;
  /** EXISTING custom roles to attach at creation (persisted like the assign endpoint). */
  custom_roles?: string[];
}

export interface UsersResponse {
  users: User[];
}

/** GET /api/roles — the role → resource → [actions] permission matrix for the UI. */
export interface RolesResponse {
  roles: string[];
  default_role: string;
  rbac_enabled: boolean;
  matrix: Record<string, Record<string, string[]>>;
}

/**
 * GET /api/account/permissions: the signed-in person's effective grants, answered by
 * the server's own permission resolver (the base role together with every assigned
 * custom role, each with its denies applied). The Console's permission checks read
 * only this map, so they show exactly what the API allows.
 */
export interface AccountPermissions {
  authenticated: boolean;
  /** The base role; `super_admin` when auth or RBAC is off. */
  role: string;
  /** The assigned custom roles that take part in the decision. */
  custom_roles: string[];
  /** False when RBAC is off: everyone signed in holds every action. */
  rbac_enabled: boolean;
  /** resource → the actions held on it; concrete actions only, never `*`. */
  permissions: Record<string, string[]>;
}

// --------------------------------------------------------------------------- //
// Agent personas. Runbooks (the one procedure feature since Round 14) are mirrored
// in `types-runbooks.ts` and re-exported at the end of this module.
// --------------------------------------------------------------------------- //
/** One specialist persona the router can specialise the investigator into. */
export interface AgentPersona {
  id: string;
  label: string;
  specialization: string;
  focus_tools: string[];
  keywords: string[];
}

export interface PersonasResponse {
  enabled: boolean;
  personas: AgentPersona[];
}

export interface SchedulerWorkerHealth {
  enabled: boolean;
  gated: boolean;
  running: boolean;
  cadence: string;
  last_attempt_at: string;
  last_success_at: string;
  last_error: string;
  processed: number;
}

export interface SchedulerHealthResponse {
  scheduler_runtime_running: boolean;
  workers: Record<string, SchedulerWorkerHealth>;
}

// --------------------------------------------------------------------------- //
// Connectors (the wizard renders forms dynamically from these).
// --------------------------------------------------------------------------- //
export type AuthFieldType =
  | 'string'
  | 'password'
  | 'number'
  | 'bool'
  | 'select'
  | 'textarea'
  | 'multiselect';

/** One input the wizard renders for a connector (mirrors `AuthField`). */
export interface AuthField {
  key: string;
  label: string;
  type: AuthFieldType;
  required?: boolean;
  secret?: boolean;
  default?: unknown;
  options?: string[] | null;
  help?: string;
  placeholder?: string;
  group?: string;
  /**
   * Contextual help (F9). All operator/author-controlled (trusted) but rendered as
   * plain text / inside a code block, never as markup. `help_link` is a "learn more"
   * URL; `help_code` is an example snippet shown in `help_code_language`.
   */
  help_link?: string;
  help_code?: string;
  help_code_language?: string;
  /**
   * Round 21 (KGD-D11): the Console may offer to generate this secret. `token` offers 32
   * random bytes, base64url; absent or `''` offers nothing (an older server sends neither).
   */
  generate?: '' | 'token';
}

export type ConnectorCategory =
  | 'siem'
  | 'edr_xdr'
  | 'transport'
  | 'queue'
  | 'object_store'
  | 'file'
  | string;

/** Self-description of a connector (mirrors `ConnectorManifest`). */
export interface ConnectorManifest {
  source_type: string;
  display_name: string;
  category: ConnectorCategory;
  version?: string;
  description?: string;
  ingest_modes?: string[];
  query_language?: string;
  capabilities?: string[];
  auth_fields?: AuthField[];
  config_fields?: AuthField[];
  docs_url?: string | null;
  requires_pip?: string[];
  /**
   * A concise "how to add this source" guide (F9), authored per connector. Markdown-
   * ish plain text (trusted) — rendered as plain text, never as live markup.
   * Round 21 (KGD-D7): one `N. ` step per line with only `**UI name**` and `code` marks.
   */
  setup_help?: string;
  /**
   * Round 21 (KGD-D6): `not_yet` when this backend cannot read the source yet (OpenSearch,
   * the Wazuh indexer). Absent reads as `supported` (an older server).
   */
  read_support?: 'supported' | 'not_yet';
  /** Round 21: vendor presets over this connector (absent on an older server). */
  presets?: ConnectorPreset[];
}

/** Round 21 (SRC SPEC 3.5): a preset's product category, which picks its category mark. */
export type PresetCategory = 'firewall' | 'endpoint' | 'identity' | 'cloud_audit' | 'threat_finding'
  | 'ids' | 'network_monitor' | 'host_events' | 'structured_log' | 'log_pipeline';
/** How much of each record a preset maps. */
export type PresetCapability = 'fields_mapped' | 'partly_mapped' | 'message_only';
/** A page a preset was checked against: an allowlisted https link or a `help:` article. */
export interface PresetLink { label: string; href: string; publisher: string }
/**
 * Round 21 (SRC SPEC 3.1): a named starting point over a connector Agentic SOC already
 * ships (mirrors `connectors/presets.py` `ConnectorPreset`). Trusted copy authored in
 * code; `sample` is synthetic data, shown as text.
 */
export interface ConnectorPreset {
  id: string;
  name: string;
  vendor: string;
  category: PresetCategory;
  base_type: string;
  summary: string;
  capability: PresetCapability;
  unmapped_note: string;
  keywords: string[];
  config: Record<string, unknown>;
  field_mapping: Partial<Record<MappingKeyName, string>>;
  severity_scale_max: number | null;
  role: 'alerts' | 'events';
  data_view_pattern: string | null;
  evidence_fields_extra: string[];
  steps: string[];
  warnings: string[];
  sample: string;
  sample_content_type: string | null;
  links: PresetLink[];
  verified_on: string;
  verified_against: string;
}

export interface ConnectorsResponse {
  connectors: ConnectorManifest[];
}

/** Result of a 'Test connection' click (mirrors `ConnectionTest`). */
export interface ConnectionTest {
  ok: boolean;
  message?: string;
  sample_count?: number | null;
  detail?: Record<string, unknown>;
  /**
   * The access tier the probe verified: `read_only` (a correctly-scoped read-only
   * key) or `full` (cluster-monitor present). Absent for connectors that don't
   * distinguish.
   */
  mode?: 'read_only' | 'full' | string | null;
  /** Whether the tested key carries the `cluster:monitor` privilege. */
  cluster_monitor?: boolean | null;
}

// --------------------------------------------------------------------------- //
// Sources (configured connector instances; mirrors `SourceInstance`).
// --------------------------------------------------------------------------- //
/**
 * One index/data-view pattern a source reads, classified by the kind of records
 * it holds. The backend uses `role` to decide whether a pattern carries raw
 * `events` or pre-triaged `alerts`. `role` is open-ended (the backend validates),
 * but the two canonical values are enumerated for editor help.
 */
export interface IndexPattern {
  pattern: string;
  /**
   * The kind of records this feed carries. `alerts` = pre-triaged detections, every
   * one auto-investigated; `events` = raw logs, correlated then allowlist-gated;
   * `ignore` (Wave 6) = the feed is dropped (skipped at ingest entirely). Absent on a
   * legacy entry whose role was never declared: the backend reads it as `events` and keeps
   * the Round 10 routing for it (D40, D41); the editor writes it only once chosen.
   */
  role?: 'events' | 'alerts' | 'ignore' | string;
  /**
   * Per-pattern (sub-source) Auto-Correlate toggle (F6, legacy). Defaults TRUE so
   * today's behaviour is byte-identical. Historically drove BOTH correlation and
   * auto-forward; Wave 6 splits it into `correlate` + `auto_investigate` but keeps
   * this key in sync so the current backend preserves identical behaviour.
   */
  auto_correlate?: boolean;

  // --- Wave 6 per-feed customization (all optional; back-compat preserved) --- //
  /**
   * Whether this feed's events are correlated into clusters. Defaults TRUE; the
   * Wave-6 split of the overloaded `auto_correlate`.
   */
  correlate?: boolean;
  /**
   * Stable feed id. Absent on legacy/bare-string entries → the backend derives
   * `slug(pattern)`. Lets two feeds share a base pattern but keep distinct cursors.
   */
  id?: string;
  /** Operator-facing label for the feed (cosmetic; falls back to the pattern). */
  label?: string;
  /** Whether the feed is polled at all. Defaults TRUE. */
  enabled?: boolean;
  /**
   * A connector-native filter (e.g. an ES query_string) applied to this feed only.
   * Operator-authored + TRUSTED — never interpolated into an LLM prompt.
   */
  query?: string | null;
  /**
   * Per-feed field-mapping override. Merged over the source-level mapping
   * (`{...source.field_mappings_extra, ...feed.field_mapping}`).
   */
  field_mapping?: FieldMappingsExtra;
  /** Per-feed message-field override; falls back to the source-level message field. */
  message_field?: string | null;
  /**
   * OCSF severity_id floor (1-6). Events below it still register as a candidate +
   * live-tail (#4 — never dropped) but do NOT auto-forward. `null`/absent = no floor.
   */
  severity_floor?: number | null;
  /**
   * Split out of the overloaded `auto_correlate`: whether clusters from this feed
   * are auto-forwarded to AI investigation. `null`/absent → the role-derived default
   * (`true` for alerts, `auto_correlate` for events).
   */
  auto_investigate?: boolean | null;
  /** Per-feed poll interval override (seconds). `null`/absent = inherit the source. */
  poll_interval_seconds?: number | null;
}

/**
 * Per-source field-mapping overrides (F9). Each is the source-native field whose
 * value maps onto the canonical entity / message / severity / rule column. Blank
 * falls back to the global `Preferences` mapping.
 */
export interface FieldMappingsExtra {
  source_ip_field?: string;
  user_field?: string;
  host_field?: string;
  message_field?: string;
  severity_field?: string;
  rule_field?: string;
}

/** Round 21: the eight field mapping keys a preset may seed (`connectors/presets.py` `MAPPING_KEYS`). */
export type MappingKeyName = 'time_field' | 'source_ip_field' | 'user_field' | 'host_field'
  | 'rule_field' | 'rule_name_field' | 'severity_field' | 'message_field';

/**
 * How a source derives the primary entity for a cluster. `auto` lets the backend
 * pick from the mapped fields; the rest pin a specific dimension. Open-ended (the
 * backend accepts arbitrary strings) but the canonical values are enumerated.
 */
export type EntityStrategy = 'auto' | 'ip' | 'host' | 'user' | 'rule';

/**
 * The additive, optional `config` fields a source may carry (mirrors the backend
 * `SourceInstance.config` additions). `SourceInstance.config` stays a loose
 * `Record<string, unknown>` so unknown keys round-trip unharmed; this type
 * documents the well-known additions and can be intersected onto a config value
 * (e.g. `cfg as SourceConfigExtras`) when a surface reads them.
 */
export interface SourceConfigExtras {
  /**
   * Per-source feeds: index/data-view patterns + their role (events / alerts /
   * ignore) and per-feed Wave-6 customization. Kept under the legacy wire key
   * `index_patterns` so old configs round-trip unchanged.
   */
  index_patterns?: IndexPattern[];
  /** How this source picks the cluster's primary entity. */
  entity_strategy?: EntityStrategy | string;
  /** The field whose value is shown as the human-readable message column. */
  message_field?: string;
  /**
   * Per-source Auto-Correlate toggle (F6). Defaults TRUE. When false, this source's
   * clusters are NOT auto-forwarded to AI investigation (manual triage only) — they
   * still correlate into clusters.
   */
  auto_correlate?: boolean;
  /** Per-source field-mapping overrides (F9); falls back to global Preferences. */
  field_mappings_extra?: FieldMappingsExtra;
  /**
   * Per-source override of the case-evidence projection (the raw-record paths the
   * agent sees and can search for). Omitted inherits the global
   * `Preferences.evidence_fields`; `[]` pins the narrow identity-only projection.
   */
  evidence_fields?: string[];
  /** Per-source override of the per-event evidence size budget, in characters. */
  evidence_max_chars_per_event?: number;
  [key: string]: unknown;
}

export interface SourceInstance {
  id: string;
  source_type: string;
  display_name?: string;
  enabled?: boolean;
  ingest_mode?: string;
  /** Read-only connector category, including active Demo Mode overlays. */
  category?: string;
  /** Source-native transport/format hints returned by compatible backends. */
  protocol?: string;
  format?: string;
  /**
   * Server-authoritative browse capability (GET /api/sources). It is the SAME
   * `_source_can_browse` predicate the browse routes gate on — never re-derive it
   * client-side from connector manifests or health. Optional only so an older
   * backend degrades to "unknown".
   */
  can_browse?: boolean;
  is_primary?: boolean;
  /**
   * Loose connector config. Unknown keys round-trip unharmed; the well-known
   * additive keys are documented by `SourceConfigExtras` (`index_patterns`,
   * `entity_strategy`, `message_field`).
   */
  config?: Record<string, unknown> & Partial<SourceConfigExtras>;
  configured_secrets?: string[];
  /**
   * The operator-DECLARED ceiling of this source's NATIVE severity ladder — one number
   * that describes any ladder (0-10, 0-16, 0-1000). Every severity surface projects a raw
   * source severity through `min(100, max(0, raw / severity_scale_max * 100))`.
   *
   * `null`/absent means UNDECLARED, which projects through the IDENTITY (ceiling 100, the
   * canonical OCSF `severity_score` scale). Declare it for any source that does NOT rate
   * severity on 0-100, or its ratings read ~10x too low on the severity chip, in the
   * Noise-Reduction funnel and against a feed's `severity_floor`.
   */
  severity_scale_max?: number | null;
  created_at?: string;
  updated_at?: string;
  /** Read-only synthetic overlay row surfaced only while Demo Mode is active. */
  demo?: boolean;
}

export interface SourcesResponse {
  sources: SourceInstance[];
}

/**
 * One row of GET /api/sources/health (Round-4). Read-only, per-source runtime
 * health for the Log Sources table — NEVER carries a secret value (#10). A PULL
 * source reports its durable poll position (`last_poll_millis`, 0 = never polled);
 * a PUSH source reports its in-memory live-tail `buffer_depth`. `kind` distinguishes
 * a pull connector from a push receiver.
 */
export interface SourceHealthRow {
  source_id: string;
  source_name: string;
  source_type: string;
  enabled: boolean;
  is_primary: boolean;
  ingest_mode: string;
  kind: 'push' | 'pull' | 'unknown' | string;
  can_browse: boolean;
  /** Source-native transport and record format (demo/compatible backends only). */
  protocol?: string;
  format?: string;
  /** PUSH live-tail buffer depth (# of recently received events). */
  buffer_depth: number;
  /** PULL durable cursor position as epoch millis (0 = never polled / N/A). */
  last_poll_millis: number;
  // --- Coverage observability (A5.2) — additive, advisory (#3), NEVER a secret (#10). //
  /**
   * Wall-clock ISO of the poller's LAST TICK ATTEMPT (independent of whether any
   * event arrived), from the poller's in-memory last-tick snapshot. `null` when never
   * polled or on a PUSH source. This is the server truth that disambiguates
   * "legitimately quiet" from "broken connector" — the old client-side 24h cursor
   * heuristic could not.
   */
  last_poll_at?: string | null;
  /**
   * Whether that last poll ATTEMPT succeeded. `null` when never polled. A `false`
   * (paired with `last_poll_error`) means the connector is broken, not merely idle.
   */
  last_poll_ok?: boolean | null;
  /**
   * The connector error string from the last FAILED poll. UNTRUSTED (source-controlled)
   * → render as PLAIN text only, never as markup (#9). `null` when healthy.
   */
  last_poll_error?: string | null;
  /**
   * Wall-clock / event watermark epoch millis of the last observed event (0 = never
   * seen). Drives `worst_last_event_seconds` and the honest "Last Event" column.
   */
  last_event_millis?: number;
  /** Smoothed recent ingest rate (events/min); 0 when idle / unknown. */
  events_per_min?: number;
  /** Lifetime counters for the bounded synthetic source runtime. */
  events_total?: number;
  alerts_total?: number;
  events_received?: number;
  alerts_emitted?: number;
  healthy?: boolean;
  state?: string;
  last_error?: string | null;
  /**
   * The server's v0 flat SILENT-source flag: an ENABLED source with no recent events
   * past the flat silence threshold (now − last_event > k × poll_interval). This is the
   * backend truth that replaces the pure-client 24h staleness guess.
   */
  silent?: boolean;
  // --- Round 19 (SRC, sources SPEC 4.8): additive; types for the wire in lib/types-sources.ts. //
  /** The classifier's word for a failed poll (`dns`, `unauthorized`, `credential_lost`...). */
  poll_error_kind?: string | null;
  /** The fixed sentence the Console shows under Error (server-authored, plain text). */
  status_reason?: string | null;
  /** Error and warning findings: key too powerful, key lost, poll failed, not Elasticsearch,
   * receiver retrying, window truncated, an Events feed that mostly holds alerts. */
  findings?: { level: 'error' | 'warning'; code: string; sentence: string }[];
  /** Secret NAMES whose values were lost at restart (never a value). */
  secret_lost?: string[];
  key_posture?: {
    status: 'ok' | 'too_powerful' | 'unknown';
    reasons: string[];
    sentence: string;
    checked_at?: string | null;
    via: 'test' | 'check' | 'save';
  } | null;
  /** The last stored test (`stale` when the configuration changed since). */
  last_test?: {
    finished_at: string;
    overall: 'ready' | 'warnings' | 'problems' | 'incomplete';
    counts: Record<string, number>;
    config_hash: string;
    stale: boolean;
    hosts_24h?: number | null;
    hosts_quiet?: number | null;
    actor?: string;
    complete?: boolean;
  } | null;
  /** 16 hex over the non-secret configuration, compared with `last_test.config_hash`. */
  config_hash?: string | null;
  receiver?: {
    state: 'not_started' | 'running' | 'listening' | 'retrying' | 'stopped' | 'route';
    since?: string | null;
    error?: string | null;
    restarts: number;
    bound?: string | null;
    auth_failures: number;
  } | null;
  /** Events ingested in the last 24 hours (durable hourly counters; Demo: held events). */
  events_24h?: number | null;
  /** 24 hourly counts, oldest first. */
  volume_24h?: number[] | null;
  /** `held` on the Demo Elasticsearch row (events in the Demo copy, never ingested). */
  volume_unit?: 'held' | 'ingested';
  /** Round 20 (LOGS SPEC 4.4): the agents' read limiter at this source over the last 60
   * minutes, per class. Process-local. Demo rows carry it too: a Demo simulator's memory reads
   * take no permit, so its row reads zeros. */
  read_limiter?: SourceReadLimiterCounters;
  /** `true` on the Demo-Mode overlay rows (never a real configured source). */
  demo?: boolean;
}

/** Round 20 (LOGS SPEC 4.4): per-class read counters, keyed `chat`, `investigation`, `review`. */
export interface SourceReadLimiterCounters {
  granted: Record<string, number>;
  waited: Record<string, number>;
  refused: Record<string, number>;
  capacity: number;
  window_minutes: number;
  process_local: boolean;
}

/** Response of GET /api/sources/health. */
export interface SourcesHealthResponse {
  sources: SourceHealthRow[];
}

/**
 * GET /api/sources/coverage — the aggregate "am I seeing everything?" rollup (A5.5;
 * the Google SecOps Health-Hub big-number model). Read-only, advisory (#3), NO secrets.
 * Every value is an aggregate count/rate over the ACTIVE tenant view: real configured
 * sources off-demo, or the four isolated synthetic overlays in Demo Mode.
 * `alerts_triaged_24h` uses the SAME 24h window the noise-reduction funnel's `cases`
 * stage uses, so the two agree.
 */
export interface SourceCoverage {
  /** True when the aggregate describes the isolated synthetic source view. */
  demo?: boolean;
  /** Total configured sources. */
  sources_total: number;
  /** Sources currently enabled (the poller/receivers actually read from). */
  sources_enabled: number;
  /** Enabled sources flagged SILENT (no recent events past the flat silence threshold). */
  sources_silent: number;
  /** Summed smoothed ingest rate across enabled sources (events/min). */
  events_per_min: number;
  /** Cases opened in the last 24h (cross-consistent with the noise funnel's `cases`). */
  alerts_triaged_24h: number;
  /** Worst (largest) seconds-since-last-event across enabled sources (0 when none seen). */
  worst_last_event_seconds: number;
  /** Round 19 (SRC): events ingested in the last 24 hours across enabled sources. */
  events_24h?: number;
  /** Round 19 (SRC): the same count as `alerts_triaged_24h`, named for what it counts. */
  cases_opened_24h?: number;
}

/**
 * One normalised log row returned by GET /api/sources/{id}/logs.
 *
 * Every field is source-controlled and therefore UNTRUSTED: render `message` and
 * the entity columns as plain text, and `_raw` only inside a fenced code block —
 * never as markup.
 */
export interface SourceLogRow {
  id: string;
  ts: string;
  source_ip: string | null;
  user: string | null;
  host: string | null;
  rule: string | null;
  /**
   * Review of the Round 20 integration (NP-2, additive): the event's rule name (`rule` keeps the
   * rule identity it carried; chat names this where `rule` is the event's own module).
   */
  rule_name?: string | null;
  severity: number;
  message: string;
  _raw: Record<string, unknown>;
  /**
   * Round 18 (LOGQ, additive): the index a pull source's event came from, so the row
   * can be opened again by index and id together (`GET /api/logs/event`).
   */
  index?: string;
  /** Round 19 (EVT, additive): the role of the feed the event came from. */
  role?: 'events' | 'alerts';
  /** Round 19 (EVT, additive): the id of that feed (`''` for a source without feeds). */
  feed_id?: string;
  /** Round 20 (LOGS): the record's kind from its feed's declared role (`role` reads `events`
   * for an undeclared record; this does not). */
  record_kind?: RecordKind;
}

/**
 * Round 18 (LOGQ SPEC §8): `GET /api/logs/event?source_id=&id=&index=` (`sources:read`),
 * one raw log event read again from its source on the read-only log client for the
 * analyst's "View event". `available` is false with a `reason` when it cannot be shown.
 * `row` is the {@link SourceLogRow} projection without `_raw`; `raw` is the document.
 * Every value is UNTRUSTED source data: render as text, never as markup. Never sent to a
 * model. Opening one writes one coalesced `logs.event_viewed` audit row per viewer and
 * source per ten minutes.
 */
export interface LogEventView {
  source_id: string;
  source_name: string;
  id: string;
  index: string | null;
  available: boolean;
  reason: 'not_found' | 'aged_out' | 'source_unavailable' | null;
  ts: string | null;
  row: Partial<Omit<SourceLogRow, '_raw'>> & { source_id?: string; source_name?: string };
  raw: Record<string, unknown>;
}

/**
 * GET /api/sources/{id}/logs — a window of recent events from a source.
 *
 * `mode:"buffer"` = a push source's PROCESS-LOCAL, VOLATILE in-memory live tail (the
 * server ignores from/to/query and nothing survives a restart); `mode:"search"` = a
 * real backing read against a pull source, where from/to/query apply.
 *
 * BOUNDED, NOT COMPLETE: the server clamps `limit` to 1..200 and there is NO
 * pagination. Rows are always "the most recent `count`" — render them as such.
 * `truncated` is true when more rows demonstrably existed; false does NOT prove
 * completeness.
 */
export interface SourceLogsResponse {
  source_id: string;
  mode: 'buffer' | 'search' | string;
  count: number;
  total?: number;
  /** Effective server-side row cap for this response (clamped to 1..200). */
  limit?: number;
  /** True when more rows existed than the cap returned. */
  truncated?: boolean;
  query?: string | null;
  logs: SourceLogRow[];
}

/** Query params for GET /api/sources/{id}/logs (all optional). */
export interface SourceLogsQuery {
  limit?: number;
  query?: string;
  from?: string;
  to?: string;
}

/** Payload for POST /api/sources (mirrors `SourceUpsert`). */
export interface SourceUpsert {
  id: string;
  source_type: string;
  display_name?: string;
  enabled?: boolean;
  ingest_mode?: string | null;
  is_primary?: boolean;
  config?: Record<string, unknown>;
  /**
   * Three-state on the wire (see `SourceInstance.severity_scale_max`):
   *   - OMITTED       -> keep whatever the stored source already declares.
   *   - a number > 0  -> declare that ceiling.
   *   - explicit null -> CLEAR the declaration (back to the 100 identity projection, or
   *                      the connector's seeded default where one exists).
   * A body that is not editing the ceiling (an Enabled toggle, a bulk action, a
   * make-primary) MUST omit the key entirely; sending `undefined` in a JSON body is the
   * same as omitting it, but never send `null` unless the operator is clearing it.
   */
  severity_scale_max?: number | null;
}

/**
 * Ruling I47: a source a `POST /api/sources` save demoted from primary, with the revision
 * (`updated_at`) the demotion gave it. The save answers them as `demoted`, so the next save of
 * one of them sends the new revision instead of being refused as `source_changed`.
 */
export interface SourceRevision {
  id: string;
  updated_at: string;
}

// --------------------------------------------------------------------------- //
// Setup wizard.
// --------------------------------------------------------------------------- //
/** Known secret keys the backend accepts on POST /api/setup/secrets. */
export interface SecretsUpdate {
  es_api_key?: string | null;
  es_mgmt_api_key?: string | null;
  es_url?: string | null;
  es_ca_cert?: string | null;
  openai_api_key?: string | null;
  anthropic_api_key?: string | null;
  abuseipdb_api_key?: string | null;
  virustotal_api_key?: string | null;
  embedding_api_key?: string | null;
}

export type ConfiguredStatus = Record<string, boolean>;

/**
 * The per-provider SSO client-secret configured map (Round-6 #21): `provider_id → bool`
 * (true iff THAT provider has a client secret set — never the value, #10). The backend
 * returns this ADDITIVELY inside `configured` (alongside the legacy scalar
 * `sso_client_secrets` boolean, kept for compat). `ConfiguredStatus`'s boolean index
 * signature can't express this nested map, so read it via `configuredSsoById(configured)`
 * for an accurate PER-provider badge even with 2+ providers.
 */
export type SsoClientSecretsById = Record<string, boolean>;

/** Safely read the additive per-provider SSO configured map out of `configured` (#21). */
export function configuredSsoById(configured: ConfiguredStatus): SsoClientSecretsById {
  const raw = (configured as Record<string, unknown>)['sso_client_secrets_by_id'];
  return raw && typeof raw === 'object' ? (raw as SsoClientSecretsById) : {};
}

export interface SetupStatus {
  setup_complete: boolean;
  /** Round 12: the public "Remember me" policy for the sign-in page. */
  remember_me?: RememberMeStatus;
  // Wave-1 OOBE + auth fields (additive).
  needs_user?: boolean;
  auth_enabled?: boolean;
  rbac_enabled?: boolean;
  user_count?: number;
  seeded_default?: boolean;
  configured: ConfiguredStatus;
  /**
   * Round 15 (SPEC D2.1): whether the default investigation models (router and
   * investigator) can be called with the credentials the backend holds.
   */
  ai_runtime_ready?: boolean;
  /**
   * Their provider family (`openai`, `anthropic`, `openai_compatible`, `azure`, `bedrock`,
   * `vertex`, `mock`). Only the authenticated `POST /api/setup/secrets` answer carries it;
   * the wizard patches it in after saving a key.
   */
  ai_runtime_provider?: string;
  data_view_pattern?: string;
  entity_mapping?: {
    source_ip_field?: string;
    user_field?: string;
    host_field?: string;
  };
  /** Historical Elasticsearch/log-surface probe; not the SQL owned-state probe. */
  es_connected?: boolean;
  /** Whether the configured owned-state backend itself depends on Elasticsearch. */
  es_required_for_state?: boolean;
  es_connection_role?: 'owned_state_and_log_source' | 'log_source_only';
  state_backend?: 'elasticsearch' | 'postgres' | 'sqlite' | string;
}

export interface HealthResponse {
  status: string;
  version?: string;
  /** Compatibility alias for state_store_connected. */
  es_connected?: boolean;
  state_store_connected?: boolean;
  state_backend?: 'elasticsearch' | 'postgres' | 'sqlite' | string;
  store_type?: string;
  setup_complete?: boolean;
  /**
   * A subsystem the product depends on is impaired while the state store itself is
   * reachable (e.g. an empty knowledge corpus, or a provider rejecting our
   * credentials). Additive: `status` keeps its historical state-store meaning.
   */
  degraded?: boolean;
  /**
   * Opaque, closed-vocabulary codes naming each active degradation. `/api/health` is
   * public, so it carries no counts or source names — the authenticated
   * `/api/diagnostics/health` surface owns that detail.
   */
  degraded_reasons?: string[];
}

/** Public, non-secret runtime release identity from `/api/health/build-info`. */
export interface BuildInfoResponse {
  service: string;
  version: string;
  release_channel: string;
  commit_sha: string;
  build_time: string;
  state_backend: string;
  ocsf_version: string;
  provenance_complete?: boolean;
  provenance_missing?: string[];
  /**
   * Additive: a build identity that IS stamped but is not an exact source revision
   * (`commit_sha_not_exact_source_revision`) or is half-stamped
   * (`build_identity_partially_stamped`). Never narrows `provenance_complete`, which
   * keeps its broad "was it stamped at all" semantics so non-git builders stay honest.
   */
  provenance_advisories?: string[];
}

// --------------------------------------------------------------------------- //
// Read-only upstream release discovery.
// --------------------------------------------------------------------------- //
/** Operator-configurable source used only to discover branch metadata. */
export interface ReleaseUpdateConfig {
  enabled: boolean;
  repository_url: string;
  stable_branch: string;
  testing_branch: string;
  check_interval_minutes: number;
}

export type UpstreamReleaseState = 'available' | 'unavailable' | 'disabled';
export type UpstreamReleaseChannel = 'stable' | 'testing';

/** One bounded, plain-data branch observation returned by the backend. */
export interface UpstreamReleaseCandidate {
  channel: UpstreamReleaseChannel;
  branch: string;
  state: UpstreamReleaseState;
  version: string | null;
  commit_sha: string | null;
  commit_url: string | null;
  source_url: string | null;
  checked_at: string | null;
  stale: boolean;
  error_code: string | null;
  error_message: string | null;
}

/** GET/POST `/api/releases/upstream*` response. Discovery never activates code. */
export interface UpstreamReleasesResponse {
  enabled: boolean;
  repository_url: string;
  checked_at: string | null;
  cache: {
    hit: boolean;
    stale: boolean;
    max_age_seconds: number;
  };
  channels: {
    stable: UpstreamReleaseCandidate;
    testing: UpstreamReleaseCandidate;
  };
}

// --------------------------------------------------------------------------- //
// Supervised system updates (standalone Docker Compose deployment only).
// --------------------------------------------------------------------------- //
/** Durable lifecycle returned by the separately supervised updater. */
export type SystemUpdateJobStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'rolling_back'
  | 'rolled_back'
  | 'cancelled';

/** Ordered, allow-listed phases. The browser never submits a phase or command. */
export type SystemUpdateStage =
  | 'validating'
  | 'verifying_artifacts'
  | 'pulling_images'
  | 'quiescing'
  | 'backing_up'
  | 'updating_backend'
  | 'verifying_backend'
  | 'updating_webui'
  | 'verifying_webui'
  | 'observing'
  | 'rolling_back'
  | 'restoring_release'
  | 'completed';

/** Plain-data release identity selected and verified by the backend/supervisor. */
export interface SystemUpdateRelease {
  release_id: string;
  version: string;
  channel: 'stable';
  tag: string;
  commit_sha: string;
  /** Display-only provenance. It is never echoed in a mutation request. */
  repository_url: string;
}

export interface SystemUpdateCheck {
  code: string;
  label: string;
  status: 'pass' | 'fail' | 'warning';
  detail: string;
}

export interface SystemUpdateNotice {
  code: string;
  message: string;
  remediation?: string | null;
}

export interface SystemUpdateComponent {
  id: 'backend' | 'webui' | 'help_center' | string;
  label: string;
  current_version?: string | null;
  target_version?: string | null;
  scope: 'updated' | 'bundled' | 'unchanged';
  will_update: boolean;
}

export interface SystemUpdateBackupPlan {
  required: boolean;
  kind: 'postgres_custom_format' | 'none';
  state: 'planned' | 'ready' | 'not_required' | 'unavailable';
  verified: boolean;
  description: string;
}

export interface SystemUpdateRollbackPlan {
  automatic: boolean;
  supported: boolean;
  state: 'planned' | 'ready' | 'unavailable' | 'not_required';
  description: string;
}

export type SystemUpdateReleaseDiscoveryState =
  | 'not_checked'
  | 'current'
  | 'candidate_observed'
  | 'unavailable'
  | 'stale'
  | 'error';

/**
 * Read-only branch observation. It is deliberately not an installable release:
 * signed release identity and component coordinates arrive only after supervisor
 * preflight verifies the immutable Stable assets.
 */
export interface SystemUpdateObservedRelease {
  release_id: string;
  version: string;
  channel: 'stable';
  provenance: 'mutable_stable_branch_metadata';
  verification: 'signed_supervisor_preflight_required';
}

export interface SystemUpdateReleaseDiscovery {
  state: SystemUpdateReleaseDiscoveryState;
  checked_at?: string | null;
  branch: string;
  observed_release?: SystemUpdateObservedRelease | null;
  issue?: SystemUpdateNotice | null;
}

/** Durable, redacted job projection. It contains no host path, command, URL, or image. */
export interface SystemUpdateJob {
  job_id: string;
  release_id: string;
  status: SystemUpdateJobStatus;
  stage: SystemUpdateStage;
  progress: number;
  message: string;
  started_at?: string | null;
  updated_at?: string | null;
  error?: SystemUpdateNotice | null;
  rollback?: SystemUpdateRollbackPlan | null;
  receipt?: SystemUpdateReceipt | null;
  /** Separate evidence for a later operator rollback; the success receipt remains immutable. */
  rollback_receipt?: SystemUpdateReceipt | null;
}

export interface SystemUpdateStatusResponse {
  capability: {
    supported: boolean;
    blockers: SystemUpdateNotice[];
    warnings: SystemUpdateNotice[];
    scope: {
      deployment_profile: 'standalone_compose_postgres_v1';
      state_backend: string;
      components_updated: string[];
      infrastructure_not_updated: string[];
    };
    supervisor: {
      available: boolean;
      protocol_version?: string | null;
      updater_version?: string | null;
      min_protocol_version?: string | null;
    };
    bootstrap_required: boolean;
  };
  current: {
    version: string;
    channel: 'stable' | 'testing';
    commit_sha: string;
  };
  release_discovery: SystemUpdateReleaseDiscovery;
  active_job: SystemUpdateJob | null;
  last_job: SystemUpdateJob | null;
  checked_at: string;
}

export interface SystemUpdatePreflightResponse {
  preflight_token: string;
  expires_at: string;
  release: SystemUpdateRelease;
  checks: SystemUpdateCheck[];
  blockers: SystemUpdateNotice[];
  warnings: SystemUpdateNotice[];
  components: SystemUpdateComponent[];
  backup: SystemUpdateBackupPlan;
  rollback: SystemUpdateRollbackPlan;
}

export interface SystemUpdateReceipt {
  job_id: string;
  release_id: string;
  status: SystemUpdateJobStatus;
  before: { version: string; commit_sha: string };
  after: { version: string; commit_sha: string };
  components: string[];
  backup_id?: string | null;
  rollback_performed: boolean;
  started_at: string;
  completed_at: string;
}

// --------------------------------------------------------------------------- //
// Durable background jobs (ordinary application work; NOT the supervised updater).
// --------------------------------------------------------------------------- //
export type BackgroundJobStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'partial'
  | 'failed'
  | 'cancelled';

export type BackgroundJobKind =
  | 'case_reinvestigate'
  | 'case_lifecycle'
  | 'case_assign'
  | 'case_tag'
  | 'data_export_archive'
  | 'data_export_segment'
  | 'precedent_bootstrap'
  | 'runbook_reindex'
  | 'rag_import'
  | 'rag_rebuild'
  | 'tiered_reset'
  | 'storage_lifecycle_apply'
  /** A replay experiment (submitted from the replay harness; never from a Console page). */
  | 'replay_experiment'
  /**
   * Round 20 (HUNT-D24): one run of the daily event review. Listed and shown only: it is
   * started from the Hunts page, never submitted here (`POST /api/jobs` answers 422).
   */
  | 'hunt_run'
  /** Round 14 (SPEC §4.5.6): params `AuditExportJobParams` (`types-audit.ts`). */
  | 'audit_export';

export interface BackgroundJobProgress {
  done: number;
  total: number;
  unit: string;
}

export interface BackgroundJobFailure {
  item_ref: string;
  reason: string;
}

export interface BackgroundJobResult {
  kind: string;
  artifact_id?: string | null;
  counts: Record<string, number>;
}

export interface BackgroundJob {
  job_id: string;
  kind: BackgroundJobKind;
  actor: string;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  status: BackgroundJobStatus;
  progress: BackgroundJobProgress;
  failures: BackgroundJobFailure[];
  failure_count: number;
  /** Number of failures omitted from the bounded `failures` array. */
  failures_truncated: number;
  request_fingerprint: string;
  result?: BackgroundJobResult | null;
  /** Secret-free resume scope. Render values only as plain data. */
  params: Record<string, unknown>;
  cancel_requested: boolean;
}

/**
 * The params of the job kinds whose strict server model the Console mirrors (the
 * `*Params` models in `backend/app/api/routes_jobs.py`, where an unknown key answers
 * `422`). A submit that names one of these kinds as a literal is checked against its
 * mirror by `tsc`, so a stray field (for example the single-case
 * `require_open_steps_reason`) fails the Type check gate instead of the request.
 */
export interface BackgroundJobParamsByKind {
  case_lifecycle: CaseLifecycleParams;
  audit_export: AuditExportJobParams;
}

/** The params a submit of job kind `K` sends: its mirror, or a free object for the rest. */
export type BackgroundJobParams<K extends BackgroundJobKind> = K extends keyof BackgroundJobParamsByKind
  ? BackgroundJobParamsByKind[K]
  : Record<string, unknown>;

/**
 * `POST /api/jobs`. With a literal `kind` the params are that kind's mirror; a `kind`
 * typed as the whole union (a shared submit helper) accepts any of them.
 */
export interface BackgroundJobSubmit<K extends BackgroundJobKind = BackgroundJobKind> {
  kind: K;
  idempotency_key: string;
  params: BackgroundJobParams<K>;
}

/** The analyst verbs a `case_lifecycle` job applies to every case it names. */
export type CaseLifecycleAction =
  | 'close'
  | 'reopen'
  | 'escalate'
  | 'confirm_fp'
  | 'acknowledge'
  | 'hold'
  | 'resume'
  | 'resolve'
  | 'set_disposition'
  | 'deescalate'
  | 'set_status';

/**
 * Params of the `case_lifecycle` job (`POST /api/jobs`; mirrors `CaseLifecycleParams`
 * in `backend/app/api/routes_jobs.py`). The model is strict: an unknown key answers
 * `422`, so a bulk close never forwards `require_open_steps_reason` (single-case
 * actions only). The server sorts and de-duplicates `case_ids`, so a retry that only
 * reorders them binds the same request.
 */
export interface CaseLifecycleParams {
  /** 1 to 5,000 case ids, each 1 to 200 characters. */
  case_ids: string[];
  action: CaseLifecycleAction;
  /** At most 4,000 characters. */
  note?: string;
  /** At most 1,000 characters. */
  reason?: string;
  /** At most 4,000 characters. */
  resolution?: string | null;
  /** Required by `set_disposition`; at most 80 characters. */
  disposition?: Disposition | null;
  /** True only when a person chose `disposition` for this submission (see `CaseActionInput`). */
  disposition_declared?: boolean;
  /** Required by `set_status`. */
  status?: CaseStatus | null;
  /**
   * Round 14 (SPEC §4.10.15, D34): the bulk dialog's one shared reason for closing
   * cases whose active runbook still has required steps open (1 to 5,000 characters
   * since Round 17; whitespace collapses and a blank reason is absent). Optional: a bulk
   * close never fails an item for open steps.
   */
  open_steps_reason?: string | null;
}

/**
 * What a bulk action passes for a `case_lifecycle` job before the selection is added:
 * the params without `case_ids`. Type a bulk helper's input with it (never with the
 * single-case `CaseActionInput`), so a single-case field fails `tsc` instead of
 * turning the job into a `422`.
 */
export type CaseLifecycleInput = Omit<CaseLifecycleParams, 'case_ids'>;

export interface RelatedLlmBatchJob {
  id: string;
  provider: string;
  state: string;
  model: string;
  discount: number;
  requests: number;
  retrieved: number;
  submitted_at: string | null;
  polled_at: string | null;
}

export interface SystemWorkerHealth {
  enabled: boolean;
  gated: boolean;
  running: boolean;
  cadence: string;
  last_attempt_at: string;
  last_success_at: string;
  last_error: string;
  processed: number;
}

export interface BackgroundJobsResponse {
  jobs: BackgroundJob[];
  total: number;
  limit: number;
  offset: number;
  /** Present only with models:read; null otherwise. */
  related?: {
    llm_batches: RelatedLlmBatchJob[];
    total: number;
    truncated: boolean;
  } | null;
  /** Present only with automation:read; never projected into the personal Inbox. */
  system_workers?: {
    scheduler_runtime_running: boolean;
    workers: Record<string, SystemWorkerHealth>;
  } | null;
}

// --------------------------------------------------------------------------- //
// Models (per-role pickers).
// --------------------------------------------------------------------------- //
export interface ModelsResponse {
  providers: Record<string, string[]>;
  configured: ConfiguredStatus;
  /**
   * model id → OpenAI-compatible `base_url` for operator-registered self-hosted /
   * LiteLLM models (task 7). Lets the per-role picker thread a custom model's endpoint
   * onto the saved `ModelConfig`; absent for a backend that predates custom models.
   */
  base_urls?: Record<string, string>;
}

/** Per-role model selection (mirrors `ModelConfig`). */
export interface ModelConfig {
  provider: string;
  model: string;
  temperature?: number;
  max_tokens?: number;
  /**
   * Optional per-role endpoint overrides (Round 3 Wave 2b + task 7). `base_url` pins an
   * OpenAI-compatible / self-hosted (vLLM/Ollama/LiteLLM) or Azure-resource endpoint so
   * a role bound to a custom model routes to the right server; `api_version`/`region`
   * carry Azure/Bedrock specifics. All optional → an unset config is byte-identical.
   */
  base_url?: string;
  api_version?: string;
  region?: string;
}

export const MODEL_ROLES = [
  'router',
  'investigator',
  'formatter',
  'standup',
  'chat',
  'overview',
  'embedding',
] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];

// --------------------------------------------------------------------------- //
// Preferences (the subset the UI reads/writes; mirrors `Preferences`).
// --------------------------------------------------------------------------- //
export interface RiskWeights {
  volume?: number;
  velocity?: number;
  reputation?: number;
  diversity?: number;
  asset_criticality?: number;
}

export interface CorrelationRule {
  mode?: 'every' | 'threshold' | 'never';
  n?: number;
  window_seconds?: number;
  /**
   * The entity dimension this rule groups on. Mirrors the full backend `EntityType`
   * (see {@link EntityTypeFull}: ip/user/host/file_hash/domain/rule) so the rules
   * editor's wider selection round-trips without a cast. Absent → the backend default.
   */
  group_by?: EntityTypeFull;
}

export interface CapsConfig {
  max_tool_calls?: number;
  max_tokens?: number;
  timeout_seconds?: number;
  kill_switch?: boolean;
  /**
   * Round-4 (additive): the fan-out concurrency ceiling — how many investigations
   * may run in parallel behind the pipeline semaphore. Defaults to 3; advisory to
   * throughput only (never feeds the deterministic decision, #3).
   */
  max_concurrent?: number;
  max_auto_investigations_per_tick?: number;
  /** Round 20 (LOGS): source reads one v2 investigation may make (1 to 100). */
  max_log_reads_per_investigation?: number;
  /** Round 20 (LOGS): the read limiter's refill per source per minute (10 to 6,000). */
  max_log_reads_per_minute_per_source?: number;
}

/** Round 20 (LOGS SPEC 4.1): how the automatic investigator reads your logs. */
export interface InvestigatorLogsConfig {
  mode?: 'v1' | 'v2';
  sources?: 'all' | 'origin';
  max_window?: '24h' | '7d' | '30d';
  opening_read?: boolean;
  /** 2 to 20; the opening read counts one. */
  max_tool_calls?: number;
  /** At least 1,000. */
  max_tokens?: number;
  /** At least 30. */
  timeout_seconds?: number;
  enrich_counterparts?: boolean;
  /** Internal migration marker (kept as stored on a settings write). */
  mode_version?: number;
}

export interface EnrichmentConfig {
  enabled?: boolean;
  use_abuseipdb?: boolean;
  use_virustotal?: boolean;
  use_geoip?: boolean;
  cache_ttl_seconds?: number;
}

/**
 * Compounding guards for the LOWER-TRUST `model_unconfirmed` precedent tier
 * (`RagConfig.unconfirmed_precedent`). Every guard is inert while
 * {@link RagConfig.use_unconfirmed_resolved_cases} is false.
 *
 * The tier indexes the agent's OWN auto-closed verdicts — prior model judgements, not
 * analyst decisions — so these bounds exist to stop one unreviewed close becoming
 * quotable precedent, and to stop a run being dominated by an echo of itself.
 */
export interface UnconfirmedPrecedentConfig {
  /** Minimum MODEL confidence (0..1) on the auto-closed case before it may be precedent. */
  min_confidence?: number;
  /** How often the same (entity-type, rule set, outcome) pattern must recur. 1 disables. */
  min_recurrence?: number;
  /** Age-out horizon in days, applied to the case's terminal timestamp. */
  max_age_days?: number;
  /** Hard cap on the FRACTION of one retrieval that may be unconfirmed precedent (0 blocks it). */
  max_context_share?: number;
  /** Multiplier (0..1) demoting an unconfirmed chunk's final ranking score. */
  rank_penalty?: number;
  /** Bound on how many unconfirmed precedents the projection may hold at all. */
  max_items?: number;
}

export interface RagConfig {
  enabled?: boolean;
  top_k?: number;
  min_score?: number;
  use_runbooks?: boolean;
  use_mitre?: boolean;
  use_resolved_cases?: boolean;
  use_suppression_rules?: boolean;
  /** Inject imported threat-intel corpus (source="threat_context") as TRUSTED fenced context (F11). */
  use_threat_context?: boolean;
  /**
   * The LOWER-TRUST precedent tier — DEFAULT FALSE. Additionally indexes the agent's own
   * auto-closed cases as a distinct `model_unconfirmed` tier: prior MODEL JUDGEMENTS, never
   * analyst decisions. Requires `use_resolved_cases`; always outranked by analyst-confirmed
   * precedent, bounded by {@link unconfirmed_precedent}, and still UNTRUSTED-fenced (#9).
   */
  use_unconfirmed_resolved_cases?: boolean;
  /** Compounding bounds on the lower-trust tier above. */
  unconfirmed_precedent?: UnconfirmedPrecedentConfig;
}

export interface StandupConfig {
  enabled?: boolean;
  window_hours?: number;
  interval_seconds?: number;
}

/**
 * Cross-source correlation (F6) — a GLOBAL, opt-in second pass that groups open
 * cases/clusters sharing an entity within a window across >= `min_sources` distinct
 * sources, surfaced as RELATED (never force-merged). Defaults disabled so the
 * 1:1 cluster→case signature is byte-identical out of the box.
 */
export interface CrossSourceCorrelationConfig {
  enabled?: boolean;
  time_window_seconds?: number;
  min_sources?: number;
  entity_keys?: string[];
}

export interface FpAutoCloseConfig {
  enabled?: boolean;
  min_confidence?: number;
  max_risk_score?: number;
  objection_window_minutes?: number;
}

// --------------------------------------------------------------------------- //
// Threshold automation (F10) — Preferences.threshold_automation.
//
// Rules match a case AFTER the deterministic CaseManager.decide()/apply() has run
// and saved. A matched rule can only TAG, attach a non-binding RECOMMENDATION,
// send a NOTIFICATION, QUEUE a playbook re-investigation (which itself re-runs
// decide() with new context), or create a HITL Proposal for an approval-required
// action. Automation NEVER sets status/disposition and NEVER auto-closes —
// NEEDS_HUMAN / escalated cases are always held for a human (code-enforced).
// --------------------------------------------------------------------------- //
/** The action a matched automation rule performs (all #3-safe). */
export type AutomationActionType =
  | 'tag'
  | 'recommend'
  | 'notify'
  | 'run_playbook'
  | 'request_approval'
  | string;

/**
 * The match criteria for an automation rule. All conditions are ANDed; an absent
 * condition is "any". `verdict`/`status`/`entity_type` are case-insensitive token
 * matches; `source_id`/`rule_name` are exact/contains matches (backend decides);
 * `min_risk`/`min_severity` are floors (0..100 / 0..n).
 */
export interface AutomationConditions {
  verdict?: string;
  min_risk?: number;
  min_severity?: number;
  status?: string;
  source_id?: string;
  rule_name?: string;
  entity_type?: string;
}

/** One operator-authored threshold-automation rule. */
export interface AutomationRule {
  id: string;
  /**
   * Optional operator-facing DISPLAY name, independent of the immutable `id`, so a rule
   * can be renamed after creation (mirrors backend `CaseAutomationRule.name`; additive,
   * defaults ""). Plain operator text → render escaped (#9); falls back to `id` when
   * blank. Never feeds the matcher or `decide()` (#3).
   */
  name?: string;
  enabled?: boolean;
  /** Lower runs first (priority order). Defaults to 100. */
  priority?: number;
  conditions?: AutomationConditions;
  action: AutomationActionType;
  /**
   * Action-specific payload (operator-authored, TRUSTED). Well-known keys:
   *   - tag:              { tags: string[] }
   *   - recommend:        { text: string }
   *   - notify:           { channel_id?: string }
   *   - run_playbook:     { playbook_id: string }
   *   - request_approval: { kind: string, ... }
   */
  payload?: Record<string, unknown>;
}

/** Preferences.threshold_automation — disabled by default (byte-identical OOTB). */
export interface ThresholdAutomationConfig {
  enabled?: boolean;
  rules?: AutomationRule[];
}

/** Preferences.threat_context — the threat-context panel + reusable-knowledge loop (F11). */
export interface ThreatContextConfig {
  enabled?: boolean;
  mitre_enabled?: boolean;
  reuse_resolved_cases?: boolean;
  /** A reputation score at/above this is treated as malicious (0..100). */
  ioc_malicious_threshold?: number;
}

/**
 * Desired lifecycle for Agentic SOC's OWN state. Connected SIEM/log indices are
 * deliberately outside this policy because the Console consumes them read-only.
 * Automatic deletion is not supported in this release and is fixed to `false`.
 */
export interface StorageLifecycleConfig {
  enabled: boolean;
  /** Days append-only ledgers remain on the Hot tier. */
  hot_days: number;
  /** Additional days append-only ledgers remain on the Warm tier. */
  warm_days: number;
  /** The desired archive provider; archive export/restore is not configured yet. */
  archive_target: 'aws_glacier';
  glacier_storage_class: 'GLACIER' | 'DEEP_ARCHIVE';
  delete_after_archive: false;
}

export interface StorageLifecycleCapability {
  supported: boolean;
  /** Control-plane and managed-index privileges are sufficient to detach policy safely. */
  can_manage?: boolean;
  privileged?: boolean;
  index_privileged?: boolean;
  hot_ready?: boolean;
  warm_ready?: boolean;
  roles?: string[];
  ilm_mode?: string;
  reason?: string;
}

export interface StorageLifecycleTier {
  id: 'hot' | 'warm' | 'archive' | string;
  label: string;
  from_day: number;
  until_day: number | null;
  enforcement: string;
  status: string;
}

export interface StorageLifecycleTarget {
  id: 'audit' | 'usage' | 'cases' | 'live_metadata' | 'source_logs' | string;
  label: string;
  enforcement: string;
  reason: string;
}

export interface StorageLifecycleAttachmentStatus {
  verified: boolean;
  template_attached: boolean;
  indices_total: number;
  indices_attached: number;
  all_existing_indices_attached: boolean;
  attached: boolean;
  reason: string;
}

/** Capability-aware projection returned by GET/POST `/api/storage/lifecycle*`. */
export interface StorageLifecycleStatus {
  state_backend: 'elasticsearch' | 'postgres' | 'sqlite' | string;
  effective_state: 'active' | 'disabled' | 'not_configured' | 'blocked' | 'advisory' | string;
  policy_name: string | null;
  capabilities: StorageLifecycleCapability;
  attachments?: Record<string, StorageLifecycleAttachmentStatus>;
  inspection_error?: string | null;
  policy: StorageLifecycleConfig & { archive_from_days: number };
  tiers: StorageLifecycleTier[];
  targets: StorageLifecycleTarget[];
  archive: {
    enforcement: string;
    status: string;
    storage_class: StorageLifecycleConfig['glacier_storage_class'];
    reason: string;
  };
  delete_enabled: false;
}

/**
 * The complete preferences object is large; we type the fields the UI touches
 * and keep an index signature so unknown fields round-trip unharmed.
 */
export interface Preferences {
  sources?: SourceInstance[];

  data_view_pattern?: string;
  time_field?: string;
  investigate_lookback?: string;

  source_ip_field?: string;
  user_field?: string;
  host_field?: string;

  rule_field?: string;
  rule_name_field?: string;
  severity_field?: string;
  severity_threshold?: number;
  in_scope_rules?: string[];
  excluded_rules?: string[];

  /**
   * The extra raw-record paths the agent sees per sample event, the `es_query`
   * tool returns per row, and free-text search is matched against — ONE list
   * driving all three (`backend/app/evidence_fields.py`). `["*"]` ships the whole
   * record bounded only by `evidence_max_chars_per_event`; `[]` is the narrow
   * identity-only projection. Overridable per source via `SourceConfigExtras`.
   */
  evidence_fields?: string[];
  /** Serialised-character budget for ONE projected event (0 disables the extras). */
  evidence_max_chars_per_event?: number;

  poll_interval_seconds?: number;
  poll_batch_size?: number;
  cold_start_lookback_minutes?: number;
  polling_enabled?: boolean;

  router_model?: ModelConfig;
  investigator_model?: ModelConfig;
  formatter_model?: ModelConfig;
  standup_model?: ModelConfig;
  chat_model?: ModelConfig;
  overview_model?: ModelConfig;
  embedding_model?: ModelConfig;

  fp_auto_close?: FpAutoCloseConfig;
  escalation_confidence?: number;
  critical_severity?: number;

  default_correlation?: CorrelationRule;
  /** Global, opt-in cross-source correlation (F6; default disabled). */
  cross_source_correlation?: CrossSourceCorrelationConfig;
  risk_weights?: RiskWeights;

  caps?: CapsConfig;
  /** Round 20 (LOGS): investigator log access (`v1` by default). */
  investigator_logs?: InvestigatorLogsConfig;

  background_scan_enabled?: boolean;
  auto_forward_allowlist?: string[];
  /** Round 19 (EVR): how a cluster from a feed declared as Events reaches an investigation. */
  events_routing?: EventsRoutingConfig;

  enrichment?: EnrichmentConfig;
  rag?: RagConfig;
  standup?: StandupConfig;

  /** Security (Wave 2): MFA tuning + SSO/OIDC providers. */
  mfa?: MfaConfig;
  sso?: SsoConfig;

  /** Token/session lifecycle policy (Round-2 Wave 3; admin-editable). */
  session_policy?: SessionPolicy;

  /** Customisable human-facing case-ID nomenclature (F7). */
  case_id_format?: CaseIdFormatConfig;

  /** Outbound alerting / notifications (F5 / Wave 4; default disabled). */
  notifications?: NotificationConfig;

  /** Threshold automation (F10; default disabled). #3-safe, never auto-closes. */
  threshold_automation?: ThresholdAutomationConfig;
  /** Threat-context panel + reusable-knowledge loop (F11). */
  threat_context?: ThreatContextConfig;

  /** Capability-aware Hot/Warm/archive intent for Agentic SOC-owned state. */
  storage_lifecycle?: StorageLifecycleConfig;

  /** Public GitHub source and refs used for read-only release discovery. */
  release_updates?: ReleaseUpdateConfig;

  setup_complete?: boolean;
  read_only_settings_mode?: boolean;

  [key: string]: unknown;
}

export interface SettingsResponse {
  prefs: Preferences;
  configured: ConfiguredStatus;
  read_only: boolean;
}

// --------------------------------------------------------------------------- //
// Settings schema reflector (GET /api/settings/schema) — Round-5 Sett-C / Rules R7.
// A best-effort, purely-descriptive JSON description of the Preferences model used by
// the generic "Advanced (all settings)" renderer. Carries NO values beyond defaults and
// NO secrets.
// --------------------------------------------------------------------------- //
/** A coarse, UI-friendly type tag for one settings field (mirrors `_type_name`). */
export type SettingsFieldType =
  | 'boolean'
  | 'integer'
  | 'number'
  | 'string'
  | 'enum'
  | 'array'
  | 'object'
  | 'union';

/** The element-model descriptor for a `list[Model]` / `dict[str, Model]` field. */
export interface SettingsElementSchema {
  /** `'list'` or `'dict'` container. */
  container: 'list' | 'dict';
  /** The element Pydantic model name. */
  model: string;
  /** The element model's own fields. */
  fields: SettingsSchemaField[];
}

/** One field descriptor. `element` is present only for collections OF a model. */
export interface SettingsSchemaField {
  name: string;
  type: SettingsFieldType;
  /** JSON-safe default (may be null when not representable). */
  default: unknown;
  required: boolean;
  /** Enumerated choices for an enum / Literal field, else null. */
  choices: string[] | null;
  description: string | null;
  /** Declared lower bound (`ge`), when the backend field declares one. */
  minimum?: number;
  /** Declared upper bound (`le`), when the backend field declares one. */
  maximum?: number;
  /** Additive (Sett-C): the element-model descriptor for list/dict-of-model fields. */
  element?: SettingsElementSchema;
}

/** One section: an `object` (nested model) or the synthetic `general` scalar `group`. */
export interface SettingsSchemaSection {
  key: string;
  title: string;
  kind: 'object' | 'group';
  model: string | null;
  fields: SettingsSchemaField[];
}

export interface SettingsSchema {
  sections: SettingsSchemaSection[];
}

// --------------------------------------------------------------------------- //
// Notifications / alerting (F5 / Wave 4) — Preferences.notifications + endpoints.
// --------------------------------------------------------------------------- //
/** The kinds of delivery channel (mirrors backend `NotificationChannelConfig.type`). */
export type NotificationChannelType =
  | 'email'
  | 'resend'
  | 'ses'
  | 'slack'
  | 'teams'
  | 'webhook'
  | 'pagerduty'
  | 'telegram';

/** SMTP message security for an email channel. */
export type EmailSecurity = 'starttls' | 'ssl' | 'none';

/**
 * One configured notification channel. Channel-specific NON-secret fields live in
 * `config` (email: provider/host/port/security/username/from_addr/recipients/region;
 * slack/teams/webhook: url; telegram: chat_id; pagerduty: source_name). The SECRET
 * (SMTP password / API key / sensitive URL / token / routing key) is NEVER carried
 * here — only the configured field NAMES in `configured_secrets` (the UI shows ✓).
 */
export interface NotificationChannel {
  id: string;
  type: NotificationChannelType | string;
  enabled: boolean;
  name?: string;
  config?: Record<string, unknown>;
  /** The secret field names configured for this channel (names only, never values). */
  configured_secrets?: string[];
}

/** When notifications fire + the severity/risk floors (mirrors backend). */
export interface NotificationTriggers {
  on_case_created?: boolean;
  on_escalated?: boolean;
  on_true_positive?: boolean;
  on_needs_human?: boolean;
  on_closed?: boolean;
  /** Round 20 (HUNT-D16): the daily event review's line to the channels (default off). */
  on_daily_review?: boolean;
  /** 0..100 risk floor. */
  min_severity?: number;
  min_risk?: number;
}

/** Optional digest batching. */
export interface NotificationDigest {
  enabled?: boolean;
  interval_minutes?: number;
}

/**
 * The triggers a notification template can target (mirrors the backend renderer's
 * template set; the live PREVIEW endpoint accepts one of these keys via ?trigger=).
 */
export const NOTIFICATION_TEMPLATE_TRIGGERS = [
  'case.new',
  'case.escalation',
  'case.resolved',
  'digest.daily',
  'test',
] as const;
export type NotificationTemplateTrigger =
  (typeof NOTIFICATION_TEMPLATE_TRIGGERS)[number];

/**
 * A per-trigger template OVERRIDE. Any omitted field falls back to the built-in
 * default for that trigger. All three parts are operator-authored TRUSTED strings;
 * the SERVER-SIDE renderer (POST /api/notifications/preview) is authoritative for
 * escaping every interpolated case/log var (#9) — the UI never escapes locally.
 */
export interface NotificationTemplate {
  subject?: string;
  html?: string;
  text?: string;
}

/** Per-trigger overrides (mirrors backend `NotificationTemplates`). */
export type NotificationTemplates = Partial<
  Record<NotificationTemplateTrigger, NotificationTemplate>
>;

/** Preferences.notifications — the full alerting config (default disabled). */
export interface NotificationConfig {
  enabled?: boolean;
  channels?: NotificationChannel[];
  triggers?: NotificationTriggers;
  dedup_window_seconds?: number;
  rate_limit_per_hour?: number;
  digest?: NotificationDigest;
  default_recipients?: string[];
  base_url?: string;
  /** Operator-authored per-trigger template overrides (Wave 7). */
  templates?: NotificationTemplates;
}

/**
 * POST /api/notifications/preview?trigger= — the SERVER-rendered subject + HTML +
 * text for a sample case, with escaping already applied authoritatively. `variables`
 * (when returned) is the whitelisted variable reference list for the editor.
 */
export interface NotificationPreview {
  trigger: string;
  subject: string;
  html: string;
  text: string;
  /** The variable names available to this trigger's template (for the reference list). */
  variables?: string[];
  /** Whether an operator override is in effect (vs the built-in default). */
  is_override?: boolean;
}

/** One email provider preset (GET /api/notifications/providers). */
export interface EmailPreset {
  id: string;
  host: string;
  port: number;
  security: EmailSecurity | string;
  username_hint?: string;
  fixed_username?: string | null;
}

/** GET /api/notifications/providers — presets + the available channel types. */
export interface NotificationProviders {
  email_presets: EmailPreset[];
  channel_types: string[];
}

/** POST /api/notifications/test — a sample send to one channel. */
export interface NotificationTestResult {
  ok: boolean;
  detail?: string;
}

/** One per-channel send record (POST /api/cases/{id}/notify). */
export interface NotificationSendRecord {
  channel_id: string;
  type: string;
  ok: boolean;
  detail?: string;
  trigger?: string;
  ts?: string;
}

/** POST /api/cases/{id}/notify — the manual-notify result. */
export interface NotifyCaseResult {
  ok: boolean;
  sent: NotificationSendRecord[];
}

// --------------------------------------------------------------------------- //
// Demo mode (Round-2 Wave 5) — /api/demo/{status,enable,reset,disable}.
//
// First-class, REVERSIBLE tenant state (off | seeded | live). When the mode is not
// 'off' the backend serves cases/metrics/cost/etc. from a SEPARATE, throwaway
// in-memory store seeded with synthetic data, run through a deterministic $0 MOCK
// LLM and a SANDBOXED auto-close policy COPY — the real durable cursor, real stores
// and live policy are NEVER touched. Disabling stops the tick task and hard-deletes
// all demo data by `run_id`, returning the real state intact. Every demo case is
// tagged `['demo', …]` plus a run tag; generated case ids use the normal configured
// case-id allocator. All synthetic text is data (plain-rendered). Mutations are gated
// by the dedicated demo:manage grant.
// --------------------------------------------------------------------------- //
/** The demo tenant mode. 'seeded' = static synthetic history; 'live' = also ticks. */
export type DemoMode = 'off' | 'seeded' | 'live';

/**
 * The operator-tunable demo knobs (mirrors backend `Preferences.demo`). Shown when
 * arming demo mode; defaulted so an absent block uses the backend defaults.
 */
export interface DemoConfig {
  /** Off / seeded (static synthetic history) / live (also simulates new incidents). */
  mode?: DemoMode;
  /** Deterministic seed — the same seed reproduces the same synthetic events. */
  seed?: number;
  /** How many days of trailing "old" synthetic history to pre-generate. */
  history_days?: number;
  /** Live-sim tick cadence in seconds (live mode only). */
  tick_seconds?: number;
  /** Jitter fraction applied to the tick interval (0..1). */
  tick_jitter?: number;
  /** At each source-alert interval, probability of emitting a storyline instead (0..1). */
  incident_rate?: number;
  /** Source-native alert cadence across the Splunk, QRadar, and Wazuh demo feeds. */
  alert_interval_seconds?: number;
  /** Four-source logical throughput target (events/sec, pre-aggregated and bounded). */
  event_rate_per_second?: number;
  /** Pre-seed "just happened" window in minutes (recent cases + processed events). */
  preseed_recent_minutes?: number;
  /** How many recent cases to pre-seed on enable. */
  preseed_case_count?: number;
  /** How many already-processed events to pre-seed on enable. */
  preseed_event_count?: number;
  /** Force tuning/baseline/campaign/HITL ON in the isolated demo sandbox (default true). */
  force_capabilities?: boolean;
}

/** One non-secret runtime counter row for a synthetic native-format source. */
export interface DemoSourceActivity {
  key?: string;
  source_id: string;
  display_name?: string;
  source_type?: string;
  category?: string;
  ingest_mode?: string;
  protocol?: string;
  wire_format?: string;
  rate_share?: number;
  enabled?: boolean;
  healthy?: boolean;
  state?: string;
  buffer_depth?: number;
  events_total?: number;
  alerts_total?: number;
  system_detections_total?: number;
  last_event_millis?: number;
  events_per_min?: number;
  can_browse?: boolean;
  last_error?: string | null;
  demo?: boolean;
}

export interface DemoIncidentSourceResult {
  source_id: string;
  events: number;
  native_alerts: number;
  system_detections: number;
  investigated?: number;
}

/** Result of the cooldown-aware POST /api/demo/incident presentation control. */
export interface DemoIncidentResult {
  triggered: boolean;
  reason: string;
  scenario_id: string;
  scenario_name?: string;
  events: number;
  native_alerts: number;
  system_detections: number;
  cooldown_seconds: number;
  sources: Record<string, DemoIncidentSourceResult>;
}

/**
 * GET /api/demo/status — the live demo tenant state. `mode!=='off'` means demo data
 * is active and the READ endpoints are serving from the isolated demo store (real
 * cases are hidden). `run_id` is the opaque id every demo row is tagged with (the
 * disable path hard-deletes by it). Counts are best-effort for the banner/badges.
 */
export interface DemoStatus {
  mode: DemoMode;
  /** True when `mode !== 'off'` (convenience; the UI may derive it itself). */
  active?: boolean;
  /** The current run's opaque id (present while active); demo rows are tagged with it. */
  run_id?: string | null;
  /** The seed the current/last run used. */
  seed?: number;
  history_days?: number;
  tick_seconds?: number;
  tick_jitter?: number;
  incident_rate?: number;
  alert_interval_seconds?: number;
  event_rate_per_second?: number;
  preseed_recent_minutes?: number;
  preseed_case_count?: number;
  preseed_event_count?: number;
  force_capabilities?: boolean;
  /** When the current run was seeded (ISO). */
  started_at?: string | null;
  /** Best-effort count of synthetic cases in the demo store. */
  case_count?: number;
  /** Count of pre-seed events already batch-processed (ingested volume). */
  preseed_events?: number;
  /** Whether the live-sim tick task is running (live mode). */
  ticking?: boolean;
  /** Explicit alias for clients that do not use the legacy `ticking` name. */
  simulator_running?: boolean;
  /** ── Live capability signal (demo overhaul) — "these features are working". ── */
  /** Open HITL approval proposals awaiting review in the demo. */
  proposals_open?: number;
  /** Cross-case campaigns the demo campaign-correlator found. */
  campaigns_found?: number;
  /** Threshold-tuning observations recorded in the demo. */
  tuning_events?: number;
  /** Seeded/indexed RAG corpus chunks in the demo. */
  rag_chunks?: number;
  /** The four native demo source ids (Splunk, QRadar, Wazuh, and syslog). */
  sources?: string[];
  /** Bounded per-source activity counters; never contains secrets or real-source data. */
  source_activity?: DemoSourceActivity[];
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Pervasive customization (Round-2 Wave 7) — /api/prefs/*, /api/views/*,
// /api/terminology. Two-store model: ORG defaults on Preferences.customization
// (admin-only PUT) + PERSONAL prefs in the per-user UserPrefsStore (the 'default'
// bucket when auth is off). The cascade resolver merges ORG ← USER.
//
// EVERY terminology label / saved-view name / filter value here is user/operator-
// INFLUENCEABLE config → render as PLAIN text (#9), never markup, never an LLM
// prompt input.
// --------------------------------------------------------------------------- //
/** The user's colour-mode preference. 'system' follows the OS. */
export type ThemeMode = 'light' | 'dark' | 'system';

/**
 * A named, reusable list configuration (filters + sort + optional columns) for a
 * UI surface (e.g. 'cases'). `shared:true` marks an org-shared view (a user may
 * clone one into their personal set). All free-text is plain data (#9).
 */
export interface SavedView {
  id: string;
  name: string;
  /** The UI surface this view targets (e.g. 'cases'). */
  scope: string;
  /** Who created it ("" for a system/org view). */
  owner?: string;
  /** An org-shared view (surfaced to every user). */
  shared?: boolean;
  /** Free-form filter bag the frontend interprets. */
  filters?: Record<string, unknown>;
  /** Sort token, e.g. '-updated_at' (descending) / 'title'. */
  sort?: string;
  /** Pinned visible/ordered column ids, or null/undefined → surface default. */
  columns?: string[] | null;
  created_at?: string;
  updated_at?: string;
}

/** Per-table column layout: ordered ids, hidden ids, and a px-width map. */
export interface ColumnState {
  /** Ordered column ids (visible-or-not). */
  order?: string[];
  /** Column ids the user hid. */
  hidden?: string[];
  /** column id → pixel width. */
  widths?: Record<string, number>;
}

/** Terminology label-override map (e.g. `{ case: 'incident' }`). Plain data (#9). */
export type Terminology = Record<string, string>;

/** The caller's raw PERSONAL prefs bucket (GET /api/prefs/user). */
export interface UserPrefs {
  saved_views?: SavedView[];
  tables?: Record<string, ColumnState>;
  theme_mode?: ThemeMode;
  last_list_state?: Record<string, Record<string, unknown>>;
  pinned_view_ids?: string[];
  /**
   * Small UI-prefs bag. `misc.chat_stream_mode` is the viewer's chat live mode
   * (`'steps' | 'text'`, chat revamp D2); the backend normalises it and drops an
   * invalid value so the org default (`chat_agent.default_stream_mode`) applies.
   * Round 13: `misc.chat_suggest_start` and `misc.chat_suggest_follow_ups` are the
   * personal suggestion switches ({@link ChatSuggestPrefs}; absent means on).
   * Round 14: `misc.dashboards_hidden` and `misc.dismissed_intros` are lists the
   * server normalises on load (`Round14PrefsMisc` in `types-dashboards.ts`).
   */
  misc?: Record<string, unknown>;
  /** Saved chat prompts (≤ 50; title ≤ 60, text ≤ 2000). Plain user text (#9). */
  chat_prompts?: ChatPrompt[];
  updated_at?: string;
}

/** The ORG customization defaults (GET/PUT /api/prefs/org; PUT admin-only). */
export interface OrgCustomization {
  terminology?: Terminology;
  default_saved_views?: SavedView[];
  default_theme?: ThemeMode;
  default_pinned_view_ids?: string[];
  /**
   * Per-role immutable default custom-dashboard layouts (Round-5 / G7). Mirrors
   * backend `CustomizationConfig.default_dashboards` (`config.py:626`); the
   * `/api/prefs/org` route projects this field, so it is typed here (not only on the
   * superset {@link CustomizationConfig}). Defaulted + additive.
   */
  default_dashboards?: Record<string, DashboardLayout>;
  [key: string]: unknown;
}

/**
 * The MERGED customization cascade (GET /api/prefs/effective) hydrated once by the
 * PrefsContext on mount. `org` echoes the org defaults so the UI can offer
 * "reset to org default" affordances. All plain data (#9).
 */
export interface EffectivePrefs {
  terminology: Terminology;
  theme_mode: ThemeMode;
  saved_views: SavedView[];
  pinned_view_ids: string[];
  tables: Record<string, ColumnState>;
  last_list_state: Record<string, Record<string, unknown>>;
  misc: Record<string, unknown>;
  org: {
    terminology: Terminology;
    default_theme: ThemeMode;
    default_saved_views: SavedView[];
    default_pinned_view_ids: string[];
  };
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Cases / analytics surfaces.
// --------------------------------------------------------------------------- //
export interface Entity {
  /**
   * Correlation grouping-key type. Mirrors the backend `EntityType` enum (all SIX
   * values — see {@link EntityTypeFull}): ip/user/host plus file_hash/domain/rule,
   * where `rule` is the always-resolvable terminal fallback cluster. A case grouped
   * on a rule/domain/file_hash is therefore typed correctly (the old
   * ip|user|host union under-typed `Case.entity`). The Investigate picker only
   * OFFERS the ip/user/host subset (see `ENTITY_OPTIONS` there).
   */
  type: EntityTypeFull;
  value: string;
}

export interface Evidence {
  summary: string;
  /** Native event ids only (cited members, and the native ids of cited samples the AI saw). */
  event_ids?: string[];
  query?: string;
  /** Round 20 (LOGS-D10): the events a finding cites, on any source (filled by code). */
  event_refs?: EvidenceEventRef[];
  /** Round 20: each cited read's rendering per source, at most 4. */
  queries?: EvidenceQuery[];
  /** Round 20: the read refs cited (`R2`), at most 10. */
  read_refs?: string[];
}

// --- Round 20 (LOGS SPEC 4.6): record kinds, evidence references, investigation reads. --- //
/** A record's kind from its feed's declared role; `undeclared` is never called alert or event. */
export type RecordKind = 'alert' | 'event' | 'undeclared';

/** One event a finding cites: a case member, a sample row the AI saw, or a row of a cited
 * read the AI was not shown. Every value is untrusted text. */
export interface EvidenceEventRef {
  source_id: string;
  index?: string;
  id: string;
  cited?: 'member' | 'sample' | 'read';
  /** `R2` or `R2.3`. */
  read_ref?: string | null;
}

/** One source's rendering of a cited read. */
export interface EvidenceQuery {
  source_id?: string;
  source_name?: string;
  language?: 'kql' | 'ring' | 'other';
  query?: string;
  grammar?: string | null;
}

export type InvestigationReadStatus =
  | 'ok'
  | 'timeout'
  | 'error'
  | 'busy'
  | 'not_searchable'
  | 'refused'
  | 'audit_failed'
  | 'no_outcome';

/** One source read of one investigation run (`GET /api/cases/{id}/investigation-reads`). */
export interface InvestigationRead {
  read_id: string;
  tool: string;
  source_id?: string | null;
  source_name?: string;
  window_from?: string | null;
  window_to?: string | null;
  window_label?: string;
  widen?: '24h' | '7d' | '30d' | null;
  widen_reason?: 'no_activity_in_window' | 'need_baseline' | 'need_first_seen_history' | 'other' | null;
  /** Model-written, untrusted text. */
  widen_note?: string | null;
  record_kind?: RecordKind | 'any';
  /** `{kind, value}`; the value is untrusted. */
  entity?: Record<string, string> | null;
  status?: InvestigationReadStatus;
  reason?: string;
  hits?: number | null;
  exact?: boolean;
  record_kinds?: Record<string, number> | null;
  /** Present only for viewers holding `sources:read`. */
  query?: string | null;
  language?: string | null;
  logs_link?: Record<string, unknown> | null;
  event_refs?: EvidenceEventRef[];
  cited?: boolean;
  ts?: string;
}

export interface InvestigationRunRef {
  run_id: string;
  ts: string;
  mode: 'v1' | 'v2';
  read_nothing?: 'router' | 'no_source' | 'killed' | null;
}

export interface InvestigationReadsView {
  case_id: string;
  run_id?: string | null;
  mode?: 'v1' | 'v2' | null;
  read_nothing?: 'router' | 'no_source' | 'killed' | null;
  runs?: InvestigationRunRef[];
  reads?: InvestigationRead[];
  cap?: number | null;
  used?: number;
  ungrounded?: number;
  fail_safe?: boolean;
  window?: Record<string, string> | null;
  sources_visible?: boolean;
  partial?: boolean;
  /** The sources the run could not read and why (the "No log source could be read" state). */
  not_read?: Array<{ source_id?: string | null; source?: string | null; reason?: string | null }>;
}

/** Round 20 (LOGS SPEC 4.7): why the investigator log access comparison is unavailable. */
export type InvestigatorLogsComparisonReason = 'demo' | 'trials_off' | 'mode_is_v2';

/** `GET /api/investigator-logs/comparison` (and the start and stop answers): the runbook trial
 * view's shape for the comparison (subject `investigator_mode`), null before any ran. */
export interface InvestigatorLogsComparison {
  /** A comparison can start now (false in Demo, with trials off, and while investigations
   *  read all sources, `mode_is_v2`, when the last comparison's view stays readable). */
  available: boolean;
  reason: InvestigatorLogsComparisonReason | null;
  view: RunbookTrialView | null;
}

/** `POST /api/investigator-logs/comparison/start`. */
export interface InvestigatorLogsComparisonStartBody {
  target_pairs?: number;
  min_days?: number;
  max_cases_per_day?: number;
}

/** `POST /api/investigator-logs/comparison/stop`. */
export interface InvestigatorLogsComparisonStopBody {
  note?: string | null;
}

/** Analyst feedback / grading attached to a closed case (mirrors backend). */
export interface CaseFeedback {
  ts?: string;
  analyst?: string;
  /** Analyst's overall assessment of the agent verdict. */
  assessment?: 'agree' | 'partial' | 'disagree' | string;
  /** 0..1 quality scores. */
  accuracy?: number;
  reasoning_quality?: number;
  action_appropriateness?: number;
  /** The real-world outcome the analyst recorded. */
  actual_outcome?: string;
  /** Estimated analyst minutes saved by the agent. */
  time_saved_minutes?: number;
  comment?: string;
  /** Snapshot of the AI verdict that was graded. */
  ai_verdict?: string;
  ai_confidence?: number;
  /**
   * Round 15 (SPEC D6.7): `'auto_close_review'` marks a review of a randomly sampled
   * automatic close; `review_id` names its ledger entry. Both empty for an ordinary
   * grade. An older build drops them on save, so a review grade is also recognised
   * from the case's `auto_close_review` history event (`isReviewGrade`).
   */
  origin?: string;
  review_id?: string;
}

/** A free-form analyst comment on a case (mirrors backend). */
export interface CaseComment {
  ts?: string;
  author?: string;
  body?: string;
}

/**
 * Lifecycle status axis (F8). Keeps the original three values
 * (open/needs_human/closed) and adds the richer states. `needs_human` is a
 * retained, deprecated alias rendered "Open · awaiting analyst" in the UI. Unknown
 * values still render safely (the StatusBadge degrades gracefully).
 */
export type CaseStatus =
  | 'new'
  | 'open'
  | 'needs_human'
  | 'investigating'
  | 'escalated'
  | 'on_hold'
  | 'resolved'
  | 'closed'
  | string;

/** Investigative OUTCOME axis (F8), orthogonal to {@link CaseStatus}. */
export type Disposition =
  | 'true_positive'
  | 'false_positive'
  | 'benign'
  | 'suspicious'
  | 'duplicate'
  | 'undetermined'
  | string;

/** Round 19 (EVR): where a case's member events came from. */
export type CaseOriginRole = 'alert' | 'event' | 'mixed';

/** Round 19 (EVR): one routing signal as recorded (numbers and fixed words only). */
export interface CaseRoutingSignal {
  signal: 'allowlist' | 'rule' | 'severity' | 'reputation' | 'anomaly' | 'asset' | string;
  state: 'fired' | 'not_fired' | 'learning' | 'off' | 'unavailable' | 'not_read' | 'not_applicable' | string;
  value: number | null;
  threshold: number | null;
}

/** Round 19 (EVR): `Case.routing`, the events routing decision as recorded (backend `CaseRouting`). */
export interface CaseRouting {
  mode: 'signal' | 'volume' | string;
  gate: 'alert' | 'allowlist' | 'signal' | 'volume' | 'no_signal' | 'risk_floor' | 'events_share' | string;
  forwarded_by: string | null;
  fired: string[];
  rank: number;
  role_declared: boolean;
  decided_at_ms: number;
  signals: CaseRoutingSignal[];
  /** What held a cluster the gate sent: the events share or the per-tick cap; absent or null otherwise. */
  held?: 'share' | 'cap' | null;
}

/** One append-only lifecycle transition on a case (status timeline). */
export interface StatusHistoryEntry {
  from_status?: string;
  to_status?: string;
  by?: string;
  at?: string;
  reason?: string;
}

export interface Case {
  case_id: string;
  /** Immutable producing build for a newly created case; null/absent on legacy rows. */
  app_version?: string | null;
  /** Immutable creating commit SHA; `unknown` is explicit, null/absent is historical. */
  build_sha?: string | null;
  /** Human-facing DISPLAY id (template-driven, F7). "" → fall back to case_id. */
  case_number?: string;
  cluster_signature?: string;
  created_at?: string;
  updated_at?: string;
  source_surface?: string;
  origin_surface?: string;
  rule_ids?: string[];
  entity?: Entity;
  member_event_ids?: string[];
  member_event_keys?: string[];
  /**
   * Round 19 (EVR): the roles of the member events since creation (`null`: created before
   * 0.2.1 or members from a feed with no declared role, read as unknown).
   */
  origin_role?: CaseOriginRole | null;
  /** Every distinct member event attached; the lists keep the newest 1,000. */
  member_count?: number;
  /** Each retained member's event time, parallel to the keys (0 when unknown). */
  member_event_millis?: number[];
  /** The newest evicted member's event time (0: nothing evicted). */
  member_floor_millis?: number;
  /** The events routing decision as recorded when it was made. */
  routing?: CaseRouting | null;
  risk_score?: number;
  verdict?: string;
  confidence?: number;
  evidence?: Evidence[];
  mitre?: string[];
  recommended_action?: string;
  reproduce_query?: string;
  status?: CaseStatus;
  /** Investigative outcome (F8). null/undefined → "Undetermined" in the UI. */
  disposition?: Disposition | null;
  /** Free-text reason for the current lifecycle state (why on hold / how resolved). */
  status_reason?: string;
  /** Deprecated wire-compatibility flag; operator UI renders only Escalated. */
  escalation_level?: number;
  /** Append-only lifecycle transition trail (from→to, by, when, reason). */
  status_history?: StatusHistoryEntry[];
  decision_by?: string;
  /**
   * The deterministic rule-identity precedent fact this investigation was given, and
   * why it did or did not qualify. `null`/absent means the run predates the seam or
   * never reached the investigator — never "no precedent exists".
   */
  precedent_signal?: PrecedentSignalRecord | null;
  /** The operator declaration that closed this case with no model call, when one did. */
  analyst_policy?: AnalystPolicyRecord | null;
  /**
   * Round 21 (R21-RBS): the selection facts recorded before the verdict (rule names, the
   * techniques the source reported, the AI's recorded choice, the latest investigation's
   * guidance). Untrusted and shown as text; absent on a case created before Round 21 ("not
   * recorded"). Nothing reads it to decide the case (#3).
   */
  selection_facts?: CaseSelectionFacts | null;
  title?: string;
  summary?: string;
  /** The case's own AI spend; `null` for a viewer without `cost:view`. */
  token_cost?: number | null;
  error?: string;
  agent_persona?: string;
  /** Kept readable for cases investigated before Round 14; never written by new code. */
  playbook_id?: string;
  /**
   * Round 14 (SPEC §4.10.9): the Published runbook whose guidance the investigator
   * received, and its version. Null or absent on older cases (history is never rewritten).
   */
  runbook_id?: string | null;
  runbook_version?: number | null;
  /** The source instance this case originated from (additive; mirrors backend). */
  source_id?: string | null;
  /** Human-readable display name of the originating source (additive). */
  source_name?: string | null;
  /** The kind of the case's primary entity (e.g. "ip"/"user"/"host"/"rule"). */
  entity_type?: string | null;
  /** Analyst grading entries (POST /api/cases/{id}/feedback). */
  feedback?: CaseFeedback[];
  /** Free-form analyst tags (POST /api/cases/{id}/tags). */
  tags?: string[];
  /** Analyst comments thread (POST /api/cases/{id}/comment). */
  comments?: CaseComment[];
  /** Assigned analyst (POST /api/cases/{id}/assign). Backend default is `''`, so an
   *  UNASSIGNED case carries an empty string rather than null — test for blankness. */
  assignee?: string;
  /**
   * Lifecycle interval anchors, mirroring `models.py` `Case.detected_at` /
   * `acknowledged_at` / `first_response_at`. All three are optional on the backend and
   * default to None, so a deployment where nothing has populated them yet is the NORMAL
   * case, not an error: a reader must distinguish "no case here has been acknowledged"
   * from "zero acknowledged" and say the former rather than counting the latter.
   *
   * ADVISORY / REPORTING ONLY. `decide()` never reads them (#3).
   */
  detected_at?: string | null;
  acknowledged_at?: string | null;
  first_response_at?: string | null;
  /**
   * Which detection path opened this case — the backend `DetectionSource` vocabulary
   * (`detection` | `anomaly` | `rule`). Optional and defaulted None, and ADVISORY only
   * (#3). This is the product's own word for the concept; it is not a vendor "sensor".
   */
  detection_source?: string | null;
  /** Outbound notification send records (F5; additive, optional). */
  notifications_sent?: NotificationSendRecord[];
  /**
   * Cross-source linkage (F6). `related_case_ids` are cases grouped with this one by
   * a shared entity within the cross-source window (RELATED, never merged);
   * `cross_source_cluster_id` is the stable id of that cross-source group;
   * `source_breakdown` maps source_id → contributing event/case count. All additive.
   */
  related_case_ids?: string[];
  cross_source_cluster_id?: string;
  source_breakdown?: Record<string, number>;
  /**
   * Threshold-automation audit trail (F10; additive). Each entry records a SAFE
   * action automation applied (tag/recommend/notify/queued playbook) or a Proposal
   * it drafted for approval — NEVER a status change. Values are operator/agent text
   * → render as plain text.
   */
  automation_actions?: AutomationActionRecord[];
  /** Cumulative knowledge references (F11; UNTRUSTED text). Always an array. */
  knowledge_used?: Array<Record<string, unknown>>;
  /**
   * Whether the case's complete lifetime retrieval history is interpretable. Legacy
   * cases stay `unavailable`; this marker is authoritative over array presence.
   */
  retrieval_history_status?: 'available' | 'unavailable';
  /**
   * Whether at least one instrumented retrieval completed for this case. An empty
   * knowledge array is a measured zero only when this is `measured`.
   */
  retrieval_observation_status?: 'measured' | 'not_measured' | 'unavailable';
  /**
   * FP objection-window deadline (Round-7; additive). When the deterministic
   * auto-close policy schedules a false-positive close behind an objection window,
   * this is the ISO instant it expires (a human may object until then). `null` /
   * absent when no objection window is pending. Matches the backend flat field.
   */
  objection_window_expires_at?: string | null;
  /**
   * Advisory triage BANDS (Round-7; additive, ADVISORY — never feed `decide()`, #3).
   * The backend derives these read-time in `engine/priority.py` and populates them on
   * `GET /api/cases` + `GET /api/cases/{id}`. All are PLAIN enum-ish labels (render as
   * plain text). `severity_band` is one of the 5 severity bands
   * (critical/high/medium/low/info); `severity_source` records WHO graded severity
   * ('source_asserted' = SIEM-supplied vs 'derived' = code-derived) for the provenance tag;
   * `impact_band`/`urgency_band` are 3-band (high/medium/low); `priority_level` is the
   * ITIL P-level (e.g. "P1"). All optional — absent when the advisory pass is off.
   */
  severity_band?: string;
  severity_source?: string;
  impact_band?: string;
  urgency_band?: string;
  priority_level?: string;
  [key: string]: unknown;
}

/** One recorded threshold-automation action on a case (F10; audit). */
export interface AutomationActionRecord {
  /** The kind of action automation took. */
  action?: AutomationActionType;
  /** The rule id that matched. */
  rule_id?: string;
  /** When it ran (ISO). */
  at?: string;
  /** A human-readable note about what happened (UNTRUSTED-safe plain text). */
  detail?: string;
  /** For request_approval: the created Proposal id. */
  proposal_id?: string;
  [key: string]: unknown;
}

export interface CasesResponse {
  cases: Case[];
  total: number;
  /**
   * Whether `total` is the PROVEN count of rows matching the requested `from`/`to`
   * window across the whole corpus. `true` on the bundled Elasticsearch/SQL stores,
   * which push the window down as a real backend clause.
   *
   * `false` means `total` answers a DIFFERENT question than the one asked and must not
   * be labelled with the requested range — either a third-party case repository fell
   * back to the bounded-scan compatibility path (so `total` is a lower bound), or a
   * supplied `from`/`to` bound could not be parsed and was dropped, so the window that
   * was applied is wider than the one requested (an unreadable bound is never silently
   * resolved to `now()`, which would empty the window instead).
   *
   * `null`/absent when NO window was requested and the flag does not apply.
   *
   * A windowed `total` is no longer capped at the page size, so a client must NOT
   * infer truncation from `cases.length >= 200` when it asked for a window.
   */
  window_total_exact?: boolean | null;

  // ---- Paging / sort ECHOES --------------------------------------------- //
  // Present ONLY on a response to a request that engaged one of the paging/sort
  // parameters (`sort_field` / `sort_order` / `status_group`). A request that sends
  // none of them receives the byte-identical legacy envelope, so every field below is
  // optional and a client must treat absence as "this server was not asked".

  /**
   * The fields THIS deployment can sort a case listing by. The drill-down builds its
   * sort menu from this rather than from a client-side literal, so a deployment whose
   * store supports a different set gets the right menu with no client change.
   */
  sortable_fields?: string[] | null;
  /**
   * What the server actually sorted by. A request that asked for a field outside
   * `sortable_fields` is answered in the DEFAULT order, and this is how a client finds
   * out rather than believing its sort was honoured.
   */
  sort_field?: string | null;
  sort_order?: string | null;
  /**
   * The limit the server actually applied, after its own clamp. Without this a client
   * that asked for more than the server serves cannot tell a CLAMP from a small result
   * set — the clamp emits no error, no header and no other signal.
   */
  limit_applied?: number | null;
  offset_applied?: number | null;
  /**
   * The deepest `offset` this endpoint accepts for `limit_applied`. Offset paging on
   * the bundled Elasticsearch backend has a hard result-window ceiling; a client uses
   * this to stop asking rather than to discover the ceiling as an error.
   */
  max_offset?: number | null;
  /**
   * Round 12 (WP-CM): the queue filters the server applied, echoed only when the
   * request sent them (`q`, `assignee`, `severity`). The search echo is the normalised,
   * case-folded term list joined by single spaces.
   */
  search_applied?: string | null;
  assignee_applied?: string | null;
  severity_applied?: string | null;
  verdict_applied?: string | null;
  /**
   * Round 14 (SPEC §4.6.1): the exact rule value the list was filtered by, echoed as
   * stored (never trimmed or case-folded); present only when `rule` was sent. Plain
   * text (#9).
   */
  rule_applied?: string | null;
  /** Round 14: the `closed_by` filter the server applied, present only when it was sent. */
  closed_by_applied?: CaseClosedBy | null;
  /** The multi-status lifecycle group that was applied, if any. */
  status_group_applied?: string | null;
  /** Round 19 (EVR): the Event activity filter applied, present only when `activity` was sent. */
  activity_applied?: CaseListActivity | null;
  /** Round 19 (EVR): `true` when `compact=true` left the three member lists out of every row. */
  compact_applied?: boolean;
  /** Round 19 (EVR): the routing mode beside an Event activity listing. */
  events_routing?: { mode: 'signal' | 'volume'; changed_on_upgrade: boolean } | null;
}

/** Round 19 (EVR): `GET /api/cases?activity=`: only Event activity, or everything else. */
export type CaseListActivity = 'exclude' | 'only';

/**
 * Who closed a terminal case, in the exact-aggregation engine's values (the
 * `closed_by` filter of `GET /api/cases`): `agent` (an automatic close), `analyst` (a
 * person), `analyst_policy` (an operator's declared-benign policy) and `system`
 * (deterministic routing, and older rows with no recorded decider). Any other value
 * answers `400`.
 */
export type CaseClosedBy = 'agent' | 'analyst' | 'analyst_policy' | 'system';

// --------------------------------------------------------------------------- //
// Global search (W7c) — GET /api/search?q= — powers the Cmd-K palette + top bar.
//
// Every title/label/entity value here is operator- or LOG-derived data →
// render as PLAIN text (#9), never as markup. No secrets are ever returned.
// --------------------------------------------------------------------------- //
/** One case hit from GET /api/search. */
export interface SearchCaseHit {
  type: 'case';
  id: string;
  case_number?: string;
  title?: string;
  status?: string;
  verdict?: string;
  entity?: string;
  source_name?: string;
}

/** One source hit from GET /api/search. */
export interface SearchSourceHit {
  type: 'source';
  id: string;
  label?: string;
  source_type?: string;
}

/**
 * One static nav target (a page or a Settings section) from GET /api/search.
 * `id` is a routable PageId; `type` distinguishes a top-level page from a
 * Settings sub-section (the palette routes both via the same navigate()).
 */
export interface SearchNavHit {
  type: 'page' | 'settings' | string;
  id: string;
  label: string;
}

/** GET /api/search — typed, bounded (cap 50) results for the command palette. */
export interface SearchResult {
  query: string;
  cases: SearchCaseHit[];
  sources: SearchSourceHit[];
  nav: SearchNavHit[];
}

// --------------------------------------------------------------------------- //
// Bulk case actions (W7c) — POST /api/cases/bulk.
//
// The SAME human-initiated lifecycle action as POST /api/cases/{id}/action,
// applied to N selected cases; each case is applied + AUDITED individually and is
// #3-safe (never an LLM auto-close, never decide()). RBAC-gated server-side
// (cases:close for close/resolve, cases:write otherwise). Partial-failure tolerant.
// --------------------------------------------------------------------------- //
/** One per-id outcome in a bulk action result. */
export interface BulkResultItem {
  id: string;
  ok: boolean;
  /** Present only when `ok` is false — the per-id failure reason (plain text). */
  error?: string;
}

/** POST /api/cases/bulk — the per-id outcome list. */
export interface BulkResult {
  results: BulkResultItem[];
}

/**
 * Navigation options threaded through `Navigate` (router.tsx / App.tsx) so
 * deep-links / drill-throughs can pre-seed a destination page's filters/tab.
 *
 * MOVED (Round-5 W0-F F1): the canonical definition now lives next to the shell
 * router in `@/soc/nav-types` (it is a UI navigation contract, not a backend data
 * mirror). This re-export shim keeps existing `import { NavOpts } from '@/lib/types'`
 * sites working; prefer importing from `@/soc/nav-types` in new code.
 */
export type { NavOpts } from '@/soc/nav-types';

/**
 * Payload for POST /api/cases/{id}/action — a unified analyst action on a case
 * (the case-detail flyout drives this). `action` is open-ended (the backend
 * validates), but the common verbs are enumerated for editor help. The extra
 * fields are additive and only meaningful for some verbs (e.g. `resolution` on a
 * close, `assignee`/`priority` on an escalate).
 */
export interface CaseActionInput {
  action:
    | 'close'
    | 'reopen'
    | 'escalate'
    | 'deescalate'
    | 'confirm_fp'
    | 'acknowledge'
    | 'hold'
    | 'resume'
    | 'resolve'
    | 'set_disposition'
    | 'set_status'
    | string;
  note?: string;
  /** Why (status_reason + status-timeline reason). */
  reason?: string;
  /** close / confirm_fp: why the case was resolved that way. */
  resolution?: string;
  /** escalate: the analyst/team to escalate to. */
  assignee?: string;
  /** escalate: low | medium | high | critical. */
  priority?: string;
  /** Optional follow-up tags to attach as part of the action. */
  tags?: string[];
  /** set_disposition / close: the investigative outcome to record. */
  disposition?: Disposition;
  /**
   * GROUND-TRUTH INTENT: true only when a human affirmatively chose `disposition` in
   * this very action. The backend applies the disposition either way but records it as
   * independent analyst evidence only when this is set, so a client echoing a stored
   * (model-derived) disposition back cannot manufacture ground truth. Omit it — the
   * default — unless the operator really made the choice.
   */
  disposition_declared?: boolean;
  /** set_status: the lifecycle status to move to. */
  status?: CaseStatus;
  /** Deprecated compatibility input; the Console does not expose escalation tiers. */
  level?: number;
  /**
   * Round 14 (SPEC §4.10.15, D34): why a person closes with required runbook steps
   * still open (at most 5,000 characters since Round 17, audited on
   * `case.closed_with_open_steps`). The server collapses runs of whitespace and treats a
   * blank reason as absent. Also a
   * `case_lifecycle` job param ({@link CaseLifecycleParams}), where one shared reason
   * covers the whole bulk close.
   */
  open_steps_reason?: string;
  /**
   * Round 14: ask the server to answer `409 runbook_steps_open` (with the open steps)
   * instead of closing when required steps are open and no reason is given. The
   * Console sends it so it can show the close dialog; a close never blocks otherwise.
   * Single-case actions only; a `case_lifecycle` job refuses it (422).
   */
  require_open_steps_reason?: boolean;
  /**
   * Round 15 (SPEC D4.2): what the person did about the case, at most 8 values
   * (`constants.CASE_ACTIONS_TAKEN_MAX`) from the fixed vocabulary (an unknown value
   * answers 422). Stored on the history entry and the audit row; never model text.
   */
  actions_taken?: CaseActionTaken[];
  /**
   * Round 15 (SPEC D6.9): the action was taken from an auto-close review ("Reopen
   * case", "Reopen and escalate"). Recorded only; single-case actions only (a bulk
   * body that sends it answers 422).
   */
  review_via?: 'auto_close_review' | null;
}

/** Round 15 (SPEC D4.2): the fixed "actions taken" vocabulary (`constants.CASE_ACTIONS_TAKEN`). */
export type CaseActionTaken =
  | 'no_action_needed'
  | 'blocked_indicator'
  | 'isolated_host'
  | 'disabled_account'
  | 'reset_credentials'
  | 'removed_malware'
  | 'patched_or_hardened'
  | 'notified_owner'
  | 'escalated_externally'
  | 'tuned_detection'
  | 'other';

/** Response from POST /api/settings/case-id/preview (F7 live preview). */
export interface CaseIdPreview {
  samples: string[];
  valid: boolean;
  error?: string;
}

/** Preferences.case_id_format — customisable case-ID nomenclature (F7). */
export interface CaseIdFormatConfig {
  enabled: boolean;
  template: string;
  prefix: string;
  reset_period: 'none' | 'calendar_year' | 'fiscal_year' | 'fiscal_quarter';
  seq_start: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  /**
   * Who authored a USER turn's text (SPEC §4.8.2). The server counts a client-history
   * user turn as user-authored ONLY when it says `user`; absent or any other origin
   * never authorises an indicator lookup on a later turn.
   */
  origin?: ChatOrigin;
}

/** One durably stored Workspace-chat message. Assistant rows retain the original
 * response envelope so tables, provenance, cost, and memory feedback survive a
 * reload instead of degrading into plain prose. */
export interface ChatConversationMessage extends ChatTurn {
  id: string;
  created_at: string;
  response?: ChatResponse | null;
  /**
   * Client-derived (user messages only): who authored the stored prompt (SPEC §4.8),
   * read from the stored `response.origin`. Absent = `user`. Ask again and the
   * composer's ↑ recall must keep a follow-up / starter / command / continue origin
   * after a reload, exactly as they do in the live session.
   */
  origin?: ChatOrigin;
  idempotency_key?: string | null;
  model?: string | null;
  source_id?: string | null;
  source_name?: string | null;
}

/** Compact row returned for the Workspace conversation rail. */
export interface ChatConversationSummary {
  id: string;
  title: string;
  preview?: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  /** Total turns ever accepted, including turns older than the retained window. */
  total_message_count?: number;
  model?: string | null;
  source_id?: string | null;
  source_name?: string | null;
  /** True when older turns were removed from this bounded transcript. */
  history_truncated?: boolean;
  oldest_retained_at?: string | null;
  // --- Chat revamp (SPEC §7.5; additive). Legacy rows: totals are null → show "—". ---
  /** Pinned conversations (≤ 10) are exempt from the 50-conversation eviction. */
  pinned?: boolean;
  /** This conversation's draft report, when one exists. */
  report_id?: string | null;
  /** The last composer time window used in this conversation. */
  time_range?: ChatTimeRange | null;
  total_tokens?: number | null;
  total_cost?: number | null;
  usage_turns?: number | null;
  /** Round 12 (SPEC D13): live state for the history rail and the nav indicator. */
  status?: ChatConversationStatus;
  /** An answer arrived that the owner has not opened yet. */
  unread?: boolean;
}

export type ChatConversationStatus = 'idle' | 'running' | 'needs_input' | 'failed';

/** Full per-user Workspace conversation returned when a rail row is opened. */
export interface ChatConversation extends ChatConversationSummary {
  messages: ChatConversationMessage[];
  /** Round 12 (SPEC D4): newest message id folded into the stored conversation summary. */
  summary_covers_through?: string | null;
  /**
   * Round 12 (WP-API): older messages not in `messages` (the read returns the newest
   * window). Read them with `GET chat/conversations/{id}/messages?before=<first id>`.
   */
  earlier_message_count?: number;
}

/** `GET /api/chat/conversations/{id}/messages` (Round 12): oldest first, full text. */
export interface ChatMessagePage {
  conversation_id: string;
  messages: ChatConversationMessage[];
  /** Older messages still before this page (0 = the page starts the conversation). */
  earlier_message_count: number;
}

export interface ChatConversationsResponse {
  conversations: ChatConversationSummary[];
  /** Retained row count (the backend's existing `total` contract). */
  total?: number;
  /** Total rows accepted before bounded retention evicted older conversations. */
  total_conversation_count?: number;
  history_truncated?: boolean;
  oldest_retained_at?: string | null;
  limit?: number;
  offset?: number;
  /** With `?q=` only (Round 12): the search hit its read budget; older messages of some conversations were not searched. */
  search_incomplete?: boolean;
}

export interface ChatTable {
  columns: string[];
  rows: Array<Array<string | number | null>>;
  truncated?: boolean;
}

/**
 * A memory mutation the chat engine performed on this turn (additive). The agent
 * may "remember"/"forget" facts conversationally; the UI surfaces what changed.
 */
export interface ChatMemoryAction {
  /** The operation the chat engine applied to operator memory. */
  op: 'add' | 'update' | 'delete' | 'remove' | string;
  /** The memory text added/updated (when applicable). */
  text?: string;
  /** Affected memory entry ids (when applicable). */
  ids?: string[];
}

/** A memory the chat engine suggests the operator save (additive; non-binding). */
export interface ChatMemorySuggestion {
  text: string;
  reason?: string;
}

export interface ChatResponse {
  /** The final answer prose (Markdown subset; render with the chat Markdown renderer). */
  answer: string;
  /** True only when an oversized response snapshot was compacted in saved history. */
  truncated?: boolean;
  table?: ChatTable | null;
  query?: string | null;
  discover?: Record<string, unknown> | null;
  case_id?: string | null;
  cost?: number;
  /** A memory mutation the agent performed on this turn (additive). */
  memory_action?: ChatMemoryAction | null;
  /** A memory the agent suggests the operator save (additive). */
  memory_suggestion?: ChatMemorySuggestion | null;
  /** Present only for the opt-in persisted Workspace-chat flow. */
  conversation_id?: string | null;
  /** Deterministic title derived from the first operator turn. */
  conversation_title?: string | null;
  /** Stable key echoed by persisted Workspace chat; reuse it for an explicit retry. */
  idempotency_key?: string | null;
  /** Effective execution provenance after backend defaults and overrides resolve. */
  effective_model?: string | null;
  effective_source_id?: string | null;
  effective_source_name?: string | null;
  // --- Chat revamp (SPEC §3.2; additive). Every field is optional so legacy saved
  // turns keep rendering; persisted values were validated leniently server-side. ---
  /**
   * Answer blocks (BLOCKS.md). Deliberately `unknown[]`: always pass them through
   * `parseBlocks()` (`soc/chat/blocks/schema.ts`) before rendering (G9).
   */
  blocks?: unknown[];
  blocks_version?: number;
  /** The run log: one entry per tool call or model step. */
  steps?: ChatStep[];
  /** `null` on legacy replays and turns that recorded no usage ("Usage not recorded"). */
  usage?: TurnUsage | null;
  /** Sources the answer cites by id (`D1` docs, `C2` case, `K3` knowledge, `M1` ATT&CK). */
  citations?: ChatCitation[];
  console_links?: ConsoleLink[];
  /** ≤ 3 follow-up chips (display-sanitised). Only the latest turn shows them. */
  follow_ups?: string[];
  answer_kind?: ChatAnswerKind;
  notice?: TurnNotice | null;
  /** The live mode this answer ran with (`null` on legacy rows). */
  stream_mode?: ChatStreamMode | null;
  turn_id?: string | null;
  /** The persisted assistant message id (reports reference it). */
  message_id?: string | null;
  /**
   * The persisted id of the question this answer replies to, when saved (Round 12
   * WP-FIX1): a live question carries it like a restored one, so a search hit or link
   * to it is found on screen. Never stored on the answer.
   */
  user_message_id?: string | null;
  /** A model-proposed memory change awaiting human confirmation (`memory:manage`). */
  memory_proposal?: MemoryProposal | null;
  /** Case turns only: whether the answer reached the case thread (null = not a case turn). */
  case_saved?: boolean | null;
  /** The `not_saved` notice whenever `case_saved` is false, whatever the top notice is. */
  case_save_notice?: TurnNotice | null;
  /** Round 12 (SPEC D10): a clarifying question instead of a guess. Model text: render as text. */
  clarify?: ChatClarify | null;
  /** Round 12 (SPEC D11): the report the server saved from this answer. */
  saved_report?: ChatSavedReport | null;
  /** Round 12 (WP-API): the report the answer asked for could not be saved (the answer is saved). */
  saved_report_error?: ChatReportSaveError | null;
  /** Round 12 (SPEC D3): continuation steps used for the final answer. */
  continued?: number;
  /** Round 12 (SPEC D4): earlier context was summarised in this turn. */
  compacted?: boolean;
  /**
   * Round 12 (final review): the chat command this turn replied to (`/compact`), or null
   * for an answer. A command reply is a quiet note: no source, no answer actions, and
   * real usage (zero when no model call ran).
   */
  command?: ChatCommand | null;
  /**
   * Round 20 (HUNT-07): a hypothesis hunt's outcome as the answer states it, compared with
   * the outcomes code computed for its `run_hunt` calls. The state is the assistant's
   * reading; the answer's blocks already show it as a callout marked as the assistant's.
   */
  hunt?: HuntOutcome | null;
}

/** Round 12 (SPEC §3.1). Options are model-authored: render as untrusted text (#9). */
export interface ChatClarify {
  /** ≤ 200 characters. */
  question: string;
  /** ≤ 4 options, each ≤ 80 characters. */
  options: string[];
  allow_custom: boolean;
}

/** Round 12 (SPEC D11): created by the server from the persisted message. */
export interface ChatSavedReport {
  id: string;
  title: string;
  items: number;
  /** Sections of the answer that did not fit the report's item or size limit. */
  skipped?: number;
}

/** Round 12 (WP-API): why the report a chat answer asked for was not saved. `message` is a server template. */
export interface ChatReportSaveError {
  code: 'report_limit' | 'report_unavailable' | 'report_empty';
  message: string;
  /** The same save may work later (offer "Save as report"). */
  retryable: boolean;
  /**
   * What the answer's header asked for (server-side: `POST /api/reports/from-answer`
   * reads them from the stored answer). Model-derived; the console never shows them.
   */
  title?: string | null;
  template?: ReportTemplateName | null;
}

/** `GET /api/chat/turns/active` (SPEC D13). `label` is an engine template. */
export interface ChatActiveTurn {
  turn_id: string;
  conversation_id?: string | null;
  case_id?: string | null;
  started_at: string;
  label: string;
  lookups: number;
  tokens: number;
  status: 'running' | 'needs_input';
}

export type ChatFeedbackRating = 'up' | 'down';
export type ChatFeedbackReason = 'wrong' | 'incomplete' | 'slow' | 'other';

/** `POST /api/chat/feedback` (SPEC §3.2). Stored and audited; never used for training. */
export interface ChatFeedbackRequest {
  conversation_id: string;
  message_id: string;
  rating: ChatFeedbackRating;
  reason?: ChatFeedbackReason | null;
  /** ≤ 1000 characters. */
  comment?: string;
}

// --------------------------------------------------------------------------- //
// Chat revamp contracts (docs/research/2026-10-chat-revamp/SPEC.md §3, §4.2, §4.5,
// §8, §9.1). Mirrors backend `models.py`; the shared enums are pinned to
// `soc/chat/chat-stream-events.contract.json` (and the block enums to
// `soc/chat/blocks/answer-blocks.contract.json`) by paired contract tests.
// Every string here may be model- or log-influenced: render as text (#9, G1/G7).
// --------------------------------------------------------------------------- //
export type ChatStreamMode = 'steps' | 'text';
export type ChatScope = 'logs' | 'cases' | 'metrics' | 'intel' | 'docs' | 'platform';
export type ChatOrigin =
  | 'user'
  | 'follow_up'
  | 'starter'
  | 'command'
  | 'continue'
  | 'clarify'
  | 'retry_step';
export type ChatStepKind = 'tool' | 'model';
export type ChatStepStatus = 'ok' | 'error' | 'denied' | 'timeout' | 'skipped' | 'cancelled';
export type ChatStepBasis = 'exact' | 'newest_n' | 'sample' | 'cached';
export type ChatAnswerKind = 'data' | 'product_help' | 'mixed' | 'conversation';
/** Round 12 (final review): the chat commands a reply can answer (`ChatResponse.command`). */
export type ChatCommand = 'compact';
export type TurnNoticeKind =
  | 'partial'
  | 'cap'
  | 'budget'
  | 'provider'
  | 'breaker'
  | 'denied'
  | 'timeout'
  | 'cancelled'
  | 'unsupported'
  | 'not_saved'
  | 'limited'
  | 'stopped_repeating'
  | 'compacted';
export type ChatCitationKind = 'doc' | 'case' | 'knowledge' | 'mitre' | 'query';
export type MemoryProposalOp = 'add' | 'remove';
export type ChatBudgetState = 'ok' | 'approaching' | 'reached';
export type TextStreamingReason = 'disabled_by_admin' | 'model_does_not_stream';
export type ReportTemplateName =
  | 'investigation'
  | 'hunt'
  | 'ioc'
  | 'shift'
  | 'posture'
  | 'custom'
  | 'executive'
  | 'monthly'
  | 'infographic'
  | 'investigation_brief';
export type ReportItemKind = 'block' | 'section';

/**
 * The composer time window (backend `TimeRange`). Each bound is `now`,
 * `now-<n>[m|h|d|w|M|y]` (lower-case `m` is minutes, `M` months, `y` years, so `now-6M`
 * is six months) or ISO-8601, and `from` may also be `"all"` (`{ from: 'all' }`, the
 * "All time" chip, which never clamps); `from < to` (else HTTP 422). Round 12 (SPEC
 * D7a): chat scope windows have no span limit. No range at all is the composer's
 * **Auto** default: no outer limit, each lookup's own default.
 * Named `ChatTimeRange` to stay distinct from `TimeRangePicker`'s own `TimeRange`.
 */
export interface ChatTimeRange {
  from: string;
  /** Defaults to `now` server-side. */
  to?: string;
}

/** `POST /api/chat` and `POST /api/chat/stream` body (same shape for both). */
export interface ChatRequest {
  message: string;
  case_id?: string | null;
  history?: ChatTurn[];
  context?: Record<string, unknown> | null;
  model?: string | null;
  source_id?: string | null;
  conversation_id?: string | null;
  persist_conversation?: boolean;
  idempotency_key?: string | null;
  /** Presentation only (D2); never part of the request identity. */
  stream_mode?: ChatStreamMode;
  /** Composer @-scopes; unknown values are dropped server-side. */
  scopes?: ChatScope[];
  time_range?: ChatTimeRange | null;
  /** Only `user` counts as user-authored for the indicator taint rule (§4.8). */
  origin?: ChatOrigin;
  /** The assistant message id this turn continues (after a `cap` notice). */
  continue_of?: string | null;
  /**
   * "Ask about this" (SPEC A7): the `console_map` topic the turn was started from
   * (`^[a-z0-9_:.-]{1,121}$`, the server's `CHAT_TOPIC_PATTERN`, a superset of the
   * console-link id grammar). Retrieval pins that topic's sections; never prompt text.
   */
  topic?: string | null;
}

/** Usage of one model call (or one query-embedding call on a tool step). */
export interface StepUsage {
  input_tokens: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  output_tokens: number;
  cost: number;
  latency_ms: number;
  /** The provider omitted usage or the call was cancelled mid-stream (show `≈`). */
  estimated?: boolean;
  embedding_calls?: number;
  embedding_tokens?: number;
  embedding_cost?: number;
}

/**
 * Running / final usage of a turn. "Input tokens" for users = uncached + cache read +
 * cache write; `total_tokens` also adds output and embedding tokens. `simulated`
 * marks Demo Mode synthetic pricing; `estimated` marks any estimated part.
 */
export interface TurnUsage {
  calls: number;
  embedding_calls: number;
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost: number;
  latency_ms: number;
  model: string | null;
  pricing_source: string | null;
  simulated: boolean;
  estimated: boolean;
  context_window: number | null;
  peak_prompt_tokens: number;
}

/** One run-log row (SPEC §3.3). `untrusted_params` and `query` are untrusted text. */
export interface ChatStep {
  /** Display order, 1-based. */
  index: number;
  /** Turn-global tool-call ordinal (`tN` artifact refs); tool steps only. */
  ordinal?: number | null;
  kind: ChatStepKind;
  tool?: string | null;
  /** Engine template ("Searched logs"). */
  label: string;
  /** Engine-whitelisted display chips; values display-sanitised. */
  params: Record<string, string | number | boolean | null>;
  status: ChatStepStatus;
  duration_ms: number;
  /** Engine template + numbers + enums only. */
  summary: string;
  untrusted_params?: Record<string, string>;
  /** Native query text (render as untrusted code). */
  query?: string | null;
  rows?: number | null;
  basis?: ChatStepBasis | null;
  /** e.g. "newest 200 of 1,284,113", "3 of 4 sources answered". */
  coverage?: string | null;
  sources?: string[];
  /** Model steps only. */
  usage?: StepUsage | null;
  /** Steps sharing a group ran in one parallel batch. */
  group?: number | null;
  /** Round 12: owner-scoped key for the step inspector. */
  observation_ref?: string | null;
  /** Round 12: progress of a long aggregate scan. */
  progress?: ChatStepProgress | null;
}

/** Round 12 (SPEC §3.1). `total` is null when the store cannot say up front. */
export interface ChatStepProgress {
  done: number;
  total?: number | null;
  /** Display noun ("cases"). */
  unit: string;
}

/** A cited source, referenced by id in the answer (SPEC §3.5). */
export interface ChatCitation {
  id: string;
  kind: ChatCitationKind;
  title: string;
  untrusted?: boolean;
  /** `/docs/<major.minor>/<path>/#anchor` (validated). */
  doc?: string | null;
  case_id?: string | null;
  /**
   * Round 16 (B42): the case's display number (`CASE-000043`) for a case citation.
   * Display text only; navigation uses `case_id`. Absent on older transcripts.
   */
  case_number?: string | null;
  /** `T1234` or `T1234.001`. */
  technique?: string | null;
  snippet?: string | null;
}

/**
 * A console destination resolved server-side from `console_map` (never from model
 * text). A link with `allowed: false` renders as plain text naming `requires`.
 */
export interface ConsoleLink {
  id: string;
  label: string;
  page: string;
  opts?: Record<string, string | number>;
  allowed: boolean;
  requires?: string | null;
}

/** A model-proposed memory change; confirmed by a human through the memory routes. */
export interface MemoryProposal {
  op: MemoryProposalOp;
  /** `add`: the proposed fact (≤ 500). */
  text?: string | null;
  /** `remove`: exact entry ids only. */
  ids?: string[];
}

/** Why a turn is partial, stopped, refused or not saved (SPEC §4.5). */
export interface TurnNotice {
  kind: TurnNoticeKind;
  message: string;
  retryable: boolean;
}

/** One row of the caller's tool catalogue (GET /api/chat/context). */
export interface ChatToolInfo {
  name: string;
  label: string;
  scope: ChatScope;
  data_source?: string;
  /** `resource:action` grants, all required. */
  requires: string[];
  /** A kind-gated tool (no `requires`) is allowed when at least one kind is. */
  allowed: boolean;
  /**
   * The grants the caller lacks (empty when allowed). For a kind-gated tool with no
   * usable kind: every per-kind grant, any ONE of which unlocks it.
   */
  missing?: string[];
  /** kind → the extra `resource:action` that kind needs. */
  kind_requires?: Record<string, string>;
  /** The kinds the caller may use. */
  kinds_allowed?: string[];
  /**
   * The deployment has the tool switched on (SPEC A30). Absent means true. `false` is a
   * tool the caller holds the grants for (`allowed` stays true) that configuration
   * turned off, e.g. `lookup_indicator` when `max_indicator_lookups` is 0: no grant
   * would help, so the UI says "Turned off on this deployment" and offers nothing that
   * needs it.
   */
  available?: boolean;
}

export interface TextStreamingInfo {
  available: boolean;
  reason?: TextStreamingReason | null;
}

/** The public §4.2 bounds (never `internal_domains`). */
export interface ChatContextBounds {
  max_model_calls: number;
  max_tool_calls: number;
  max_parallel: number;
  tool_timeout_s: number;
  model_step_timeout_s: number;
  turn_timeout_s: number;
  turn_token_ceiling: number;
  final_reserve_tokens: number;
  observation_chars: number;
  final_max_tokens: number;
  max_indicator_lookups: number;
  default_stream_mode: ChatStreamMode;
  allow_text_streaming: boolean;
  /** Round 12 (SPEC D13): animate the brand ring while chat works (`ChatAgentConfig.animated_brand`). */
  animated_brand?: boolean;
}

/** Effective per-million rates (present only with `models:read`). */
export interface ChatRates {
  input_per_million: number;
  output_per_million: number;
  cache_read_per_million?: number | null;
}

/** The daily budget the meter ring measures (present only with `models:read`). */
export interface ChatBudgetInfo {
  enabled: boolean;
  daily_limit: number | null;
  soft_warn_pct: number;
  on_exceed: 'warn' | 'block';
}

/**
 * `GET /api/chat/context` (SPEC §8): the composer meter and access catalogue.
 * Money fields are present only with `models:read`; `spent_today`/`remaining`
 * additionally need `cost:view`. Without them the meter shows tokens and
 * `budget_state` only.
 */
export interface ChatContextInfo {
  model: string | null;
  context_window: number | null;
  max_output_tokens: number;
  chars_per_token: number;
  static_prompt_tokens: number;
  history_tokens: number;
  history_exchanges?: number;
  tools: ChatToolInfo[];
  text_streaming: TextStreamingInfo;
  bounds: ChatContextBounds;
  /** actual ÷ estimate of the last turn in this conversation. */
  calibration?: number | null;
  budget_state?: ChatBudgetState | null;
  rates?: ChatRates | null;
  simulated?: boolean | null;
  budget?: ChatBudgetInfo | null;
  spent_today?: number | null;
  remaining?: number | null;
  /** §10.5 empty-state starters (server-built; Demo and production share the shape). */
  starters?: ChatStarter[];
  /** Round 12 (SPEC D1): chat limits mode. */
  limits_mode?: 'unlimited' | 'bounded';
  /** Round 12 (SPEC D7): operator timezone for calendar windows and buckets. */
  timezone?: string;
}

// ---- Round 13 chat starters (SPEC-chat §3.2.1; mirrors backend `models.py`). ---- //

/** What a starter card does when clicked (SPEC-chat §3.9). */
export type StarterAction = 'send' | 'open_conversation' | 'use_prompt';
/** The kind of a starter's typed reference. */
export type StarterRefKind = 'case' | 'rule' | 'source' | 'campaign' | 'technique' | 'conversation' | 'prompt';
/** Drives the decorative urgency dot only; the reason words carry the meaning. */
export type StarterUrgency = 'none' | 'attention' | 'critical';
/** Where starters show: a new Workspace chat, an open thread (catch-up line), Case Manager chat. */
export type StarterSurface = 'home' | 'thread' | 'case';

/**
 * A typed reference a card names or opens. Display it as text only; it is server-validated
 * against a strict per-kind grammar and the client never builds a link or a prompt from it.
 */
export interface ChatStarterRef {
  kind: StarterRefKind;
  /** 1..128 characters. */
  value: string;
}

/**
 * One starter card. Shown only if every tool in `tools` is allowed.
 *
 * For action `send`, `prompt` is both the visible question and the exact text the client
 * sends with `origin: 'starter'` (byte for byte; never edited, never placed in the
 * composer). `open_conversation` and `use_prompt` cards are display-only: `prompt` is
 * their card text and `ref` names the conversation or saved prompt. Every Round 13 field
 * is optional so a pre-Round-13 payload (and `GET /api/chat/context` `starters`) still
 * parses.
 */
export interface ChatStarter {
  /** The FAMILY id (one card per family). Pre-Round-13 ids stay valid. */
  id: string;
  /** Short family name for older clients (≤ 40). */
  label: string;
  /** Equals `reason` for older clients (≤ 120). */
  description: string;
  prompt: string;
  tools: string[];
  /** Round 13: the server template id the card was worded from. */
  template?: string | null;
  /** Round 13: why the card is here (≤ 60 by copy); muted, under the question. */
  reason?: string;
  /** Round 13: default `'send'`. */
  action?: StarterAction;
  ref?: ChatStarterRef | null;
  /** Round 13: opaque 16-hex key for `POST /api/chat/starters/events`. */
  key?: string | null;
  /** Round 13: default `'none'`. */
  urgency?: StarterUrgency;
  /** ISO 8601 UTC. */
  as_of?: string | null;
  /** ISO 8601 UTC. */
  expires_at?: string | null;
}

/** One clause of the catch-up line ("5 new cases (2 critical)"); clicking sends `starter`. */
export interface ChatCatchUpClause {
  /** 1..60 characters, rendered as text. */
  text: string;
  /** Always action `send`. */
  starter: ChatStarter;
}

/**
 * "Since {since_label}: clause, clause and clause." The server keeps the whole line at
 * most 160 characters (it drops clauses from the end); render it in exactly that shape.
 */
export interface ChatCatchUp {
  /** ISO 8601 UTC. */
  since: string;
  /** "09:12", "yesterday 18:40", "Mon 18:40" or "12 Oct" (operator time zone). */
  since_label: string;
  /** At most 4. */
  clauses: ChatCatchUpClause[];
}

/** `GET /api/chat/starters?surface=&conversation_id=&case_id=` (SPEC-chat §3.2.2). */
export interface ChatStartersInfo {
  surface: StarterSurface;
  /** `chat_agent.dynamic_starters`; false: the evergreen set only and no catch-up line. */
  enabled: boolean;
  /** ISO 8601 UTC. */
  as_of: string;
  /** ISO 8601 UTC (`as_of` + 120 s): refetch on focus after it. */
  expires_at: string;
  /** IANA time zone the labels were built in (`SlaPolicy.timezone`). */
  timezone: string;
  /** At most 6, server order. The client shows the first 4 (lane ≥ 560 px) or 3. */
  starters: ChatStarter[];
  catch_up?: ChatCatchUp | null;
}

/** `POST /api/chat/starters/events` body (204; 422 on unknown fields or bad keys; 429 past 30/min). */
export interface ChatStarterEvent {
  type: 'viewed' | 'used' | 'dismissed';
  /** Default `'home'`. */
  surface?: StarterSurface;
  /** At most 6 keys, each 16 lowercase hex characters. A `thread` `viewed` event carries none. */
  keys?: string[];
}

/**
 * Round 13 personal suggestion switches in `UserPrefs.misc` (SPEC-chat §3.2.1). Absent
 * means on; the backend removes a value that is not a boolean.
 */
export interface ChatSuggestPrefs {
  /** "Suggestions when a chat starts": the start cards and the thread catch-up line. */
  chat_suggest_start?: boolean;
  /** "Suggested follow-ups": the follow-up chips after an answer. */
  chat_suggest_follow_ups?: boolean;
}

// ---- end of Round 13 chat starters ------------------------------------------- //

/** `GET /api/chat/topics/{topic_id}`: the templated "Ask about this" question. */
export interface ChatTopicQuestion {
  topic: string;
  question: string;
}

/** `Preferences.chat_agent` (SPEC §4.2). Out-of-range stored values are clamped. */
export interface ChatAgentConfig {
  max_model_calls: number;
  max_tool_calls: number;
  max_parallel: number;
  tool_timeout_s: number;
  model_step_timeout_s: number;
  turn_timeout_s: number;
  turn_token_ceiling: number;
  final_reserve_tokens: number;
  observation_chars: number;
  final_max_tokens: number;
  max_concurrent_turns_per_user: number;
  max_concurrent_turns_global: number;
  max_indicator_lookups: number;
  max_indicator_lookups_per_conversation: number;
  /**
   * Round 18 (LOGQ SPEC §5): log source reads one chat question may make (one lookup
   * reading one source counts once; default 40, 1 to 400, repaired on load). Reaching
   * it is a stated notice ("Not read: ..."), not an error.
   */
  max_log_reads_per_turn: number;
  default_stream_mode: ChatStreamMode;
  allow_text_streaming: boolean;
  /** Domain suffixes never sent to third-party enrichment. */
  internal_domains: string[];
  allow_email_lookup: boolean;
  /** Round 12 (SPEC D13): the turning ring around the console logo while chat works (default on). */
  animated_brand?: boolean;
  /**
   * Round 12 (SPEC D1): `unlimited` (default) — the per-question knobs above
   * (`max_model_calls`, `max_tool_calls`, `turn_token_ceiling`, `final_reserve_tokens`,
   * `turn_timeout_s`, `final_max_tokens`, `observation_chars`) do not apply and a
   * question runs until it answers or the analyst presses Stop (the engine's loop
   * guards still apply); `bounded` keeps those knobs as caps.
   */
  limits_mode?: ChatLimitsMode;
  /**
   * Round 12 (SPEC D5): optional daily chat spending limit in US dollars; `null` / absent
   * = off (the default). The daily AI budget never pauses chat.
   */
  chat_daily_cap_usd?: number | null;
  /** Round 12: internal marker of the chat limits migration the block adopted (pass through). */
  chat_limits_version?: number;
  /**
   * Round 13 (SPEC-chat D9): new chats open with questions computed from live data each
   * viewer can read (no AI cost). Default on; off serves the evergreen set and no catch-up line.
   */
  dynamic_starters?: boolean;
}

/** `ChatAgentConfig.limits_mode` (Round 12 SPEC D1). */
export type ChatLimitsMode = 'unlimited' | 'bounded';

/** Declaration-merges the chat agent bounds onto `Preferences`. */
export interface Preferences {
  chat_agent?: ChatAgentConfig;
}

/** One saved composer prompt (`UserPrefs.chat_prompts`). */
export interface ChatPrompt {
  id: string;
  /** ≤ 60 characters. */
  title: string;
  /** ≤ 2000 characters. `{name}` placeholders are filled in before sending (Round 12). */
  text: string;
  /** Round 12 prompt library category. */
  category?: ChatPromptCategory | null;
  favorite?: boolean;
}

export type ChatPromptCategory = 'triage' | 'hunt' | 'ioc' | 'posture' | 'reporting' | 'app_help';

/** `PATCH /api/chat/conversations/{id}`: at least one of `title` / `pinned`. */
export interface ChatConversationUpdateRequest {
  /** 1..80 characters, single line. */
  title?: string;
  /** Pinning never changes `updated_at`; an 11th pin is 409 `chat_pin_limit`. */
  pinned?: boolean;
}

/** Where a `?q=` content search matched a conversation. */
export interface ChatConversationMatch {
  message_id?: string | null;
  /** ≤ 160 characters, display-sanitised. */
  snippet: string;
}

/** A conversation summary returned by a content search. */
export interface ChatConversationSearchHit extends ChatConversationSummary {
  match?: ChatConversationMatch | null;
}

// ---- Reports (SPEC §9) ------------------------------------------------------ //
export interface ReportItemSource {
  conversation_id: string;
  message_id: string;
  block_id?: string | null;
}

/** Captured server-side at add time. */
export interface ReportItemScope {
  window?: string | null;
  sources?: string[];
  /** The model id that produced the answer. */
  generated_by?: string | null;
  app_version?: string | null;
  demo?: boolean;
}

/** The `block` of a `section` item: a whole added answer. */
export interface ReportSectionSnapshot {
  /** The user's question. */
  title: string;
  /**
   * Raw block dicts: the answer's Markdown, then that turn's blocks (≤ 13 in all).
   * Pass through `parseBlocks(blocks, { limit: LIMITS.section_blocks })`.
   */
  blocks: unknown[];
  /** More blocks were offered than a section holds; caption it "top N" (G4). */
  truncated?: boolean;
}

export interface ReportItem {
  id: string;
  kind: ReportItemKind;
  /**
   * `kind: 'block'` → one answer block; `kind: 'section'` → a
   * {@link ReportSectionSnapshot}. Always re-validate client-side (`parseBlocks`).
   */
  block: unknown;
  /** User-authored note (≤ 500). */
  note?: string | null;
  source: ReportItemSource;
  scope: ReportItemScope;
  added_at: string;
}

/** The AI-written summary; stale when `based_on_version` < the report `version`. */
export interface ReportSummary {
  executive_summary: string;
  next_steps: string[];
  model?: string | null;
  usage: TurnUsage;
  generated_at: string;
  based_on_version: number;
}

/** `POST /api/reports/{id}/summary?dry_run=1`. */
export interface ReportSummaryEstimate {
  prompt_tokens: number;
  max_output_tokens: number;
  total_tokens: number;
  /** Present only with `models:read`. */
  cost?: number | null;
  simulated?: boolean;
  model?: string | null;
}

export interface Report {
  id: string;
  owner: string;
  /** ≤ 120 characters. */
  title: string;
  template: ReportTemplateName;
  conversation_id?: string | null;
  /** ≤ 40 items. */
  items: ReportItem[];
  summary?: ReportSummary | null;
  created_at: string;
  updated_at: string;
  /** Strict-CAS version: send it back as `expected_version`. */
  version: number;
}

/** One row of `GET /api/reports`. */
export interface ReportListEntry {
  id: string;
  title: string;
  template: ReportTemplateName;
  /** The conversation whose draft this report is (at most one per conversation). */
  conversation_id?: string | null;
  /**
   * The conversation the report came from: the one conversation all its items name, else
   * the draft's. Reports saved from an answer or a whole conversation carry only this.
   * Absent on rows written before it existed.
   */
  source_conversation_id?: string | null;
  item_count: number;
  created_at?: string | null;
  updated_at: string;
  version: number;
  has_summary?: boolean;
}

export interface ReportCreateRequest {
  title?: string;
  template?: ReportTemplateName;
  conversation_id?: string | null;
}

/** `PATCH /api/reports/{id}`; 409 `report_version_conflict` on a stale version. */
export interface ReportPatchRequest {
  expected_version: number;
  title?: string;
  template?: ReportTemplateName;
  /** A permutation of the remaining item ids. */
  item_order?: string[];
  /** item id → note (`null` clears it). */
  notes?: Record<string, string | null>;
  remove_items?: string[];
}

export interface ReportDeleteRequest {
  expected_version: number;
}

/**
 * `POST /api/reports/add` — add BY REFERENCE: the server loads the block (or the
 * whole answer as a section when `block_id` is absent) from the caller's persisted
 * Workspace message. Block JSON is never sent from the client.
 */
export interface ReportAddRequest {
  conversation_id: string;
  message_id: string;
  block_id?: string | null;
  report_id?: string | null;
}

export interface ReportSummaryRequest {
  idempotency_key?: string | null;
  expected_version?: number | null;
}

export type UsageProcessingTier = 'standard' | 'flex' | 'batch' | 'unconfirmed';

export interface UsageTierBreakdown {
  /** Actual tier recorded by the gateway; never inferred from requested policy. */
  key: UsageProcessingTier;
  cost: number;
  tokens: number;
  calls: number;
}

export interface DiscountedTierCoverage {
  /** Combined actual Flex + Batch ledger values. */
  calls: number;
  tokens: number;
  cost: number;
  /** Ratios use every ledger row as the denominator, including unconfirmed rows. */
  call_ratio: number;
  token_ratio: number;
  cost_ratio: number;
}

export interface ProcessingTierAttribution {
  confirmed_calls: number;
  /** Legacy/missing or future unknown tier values; never folded into standard. */
  unconfirmed_calls: number;
  /** Null until the ledger records requested tier and explicit fallback provenance. */
  fallback_calls: number | null;
  fallback_attribution_available: boolean;
  /** Always false: reporting must not reverse-engineer execution from policy intent. */
  requested_policy_inferred: false;
}

export interface UsageSummary {
  window_hours?: number;
  total_cost?: number;
  total_tokens?: number;
  call_count?: number;
  currency?: string;
  today_cost?: number;
  by_surface?: Array<{ key: string; cost: number; tokens: number; calls: number }>;
  by_model?: Array<{ key: string; cost: number; tokens: number; calls: number }>;
  by_role?: Array<{ key: string; cost: number; tokens: number; calls: number }>;
  /** Fixed standard/Flex/Batch/unconfirmed execution buckets from actual ledger rows. */
  by_processing_tier?: UsageTierBreakdown[];
  discounted_tier_coverage?: DiscountedTierCoverage;
  processing_tier_attribution?: ProcessingTierAttribution;
  cost_over_time?: Array<{ ts: number; cost: number }>;
  top_cost_drivers?: Array<{ key: string; cost: number; tokens: number; calls: number }>;
  [key: string]: unknown;
}

export interface StandupResponse {
  enabled?: boolean;
  generated_at?: string;
  window_hours?: number;
  summary?: string;
  aggregate?: Record<string, unknown>;
  /**
   * The summary's AI spend in USD. It follows `cost:view` (Round 16): without the grant
   * the key stays and reads `null`. Absent when the Standup is turned off.
   */
  cost?: number | null;
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Branding (GET/PUT /api/branding — PUBLIC; any field may be "").
// --------------------------------------------------------------------------- //
/** Operator-configurable white-label branding. Empty strings mean "use default". */
export interface Branding {
  /** Org / customer name shown as the wordmark. */
  org_name: string;
  /** Product name (e.g. "Triage console"). */
  product_name: string;
  /** Inline data: URL for a custom logo (renders in place of the glyph). */
  logo_data_url: string;
  /** Inline data: URL for a custom browser-tab favicon, or "". */
  favicon_data_url: string;
  /** Primary accent (#rrggbb) or "". */
  accent_color: string;
  /** Secondary accent (#rrggbb) or "". */
  accent_color2: string;
  /** Default theme; "system" follows the OS preference. */
  theme: 'dark' | 'light' | 'system' | '';
  /** Welcome line shown beneath the login wordmark, or "". */
  login_subtitle: string;
  /** Footer / classification banner line, or "". */
  footer_text: string;
  /** "Docs & help" / support link target (http/https), or "". */
  support_url: string;
  /** Default colour mode for brand-new sessions (no stored user pref). */
  dark_mode_default: boolean;
  // ---- Round-4 login white-label (all bounded PLAIN text; the server validator
  // rejects any `<` #9). All optional/additive; "" == use default. ---- //
  /** Login hero headline (plain text, bounded ≤120 chars), or "". */
  login_headline?: string;
  /** Login hero body copy (plain text, bounded ≤600 chars), or "". */
  login_body?: string;
  /** A few short feature bullets shown on the login hero (plain text each). */
  login_chips?: string[];
  /** Which login arrangement to render. */
  login_layout?: 'split' | 'centered' | 'full' | string;
  /** A KEY from a small curated illustration set (validated), not a URL; "" = none. */
  login_illustration?: string;
}

// --------------------------------------------------------------------------- //
// Metrics + feedback analytics (GET /api/metrics, GET /api/feedback/stats).
// --------------------------------------------------------------------------- //
/** Aggregate analyst-feedback quality stats (also nested in Metrics.feedback). */
export interface FeedbackStats {
  graded_cases: number;
  feedback_count: number;
  /** 0..1 agreement over grades that carry an assessment (agree/partial/disagree).
   *  `null` when graded cases exist but none carries an agreement signal (a grade on
   *  a settled Needs-human hand-off compares nothing) — render it as not measured. */
  agreement_rate: number | null;
  /** How many grades carry an agreement signal (the agreement denominator). */
  agreement_signals?: number;
  /**
   * 0..1 averages of the per-case quality scores, each over the grades that RATED it
   * (Round 15 SPEC D4.5). `0.0` when nothing rated it: read it with its `*_rated`
   * count, and show "not rated" when the count is 0.
   */
  avg_accuracy: number;
  avg_reasoning_quality: number;
  avg_action_appropriateness: number;
  /** Round 15 (SPEC D4.5): how many grades rated each sub-score (a value above 0). */
  accuracy_rated?: number;
  reasoning_quality_rated?: number;
  action_appropriateness_rated?: number;
  /** Total analyst minutes saved across graded cases. */
  time_saved_minutes: number;
  /** Distribution of recorded actual outcomes (label → count). */
  outcome_distribution: Record<string, number>;
  [key: string]: unknown;
}

/** One day's case count for the cases-per-day trend. */
export interface CasesPerDay {
  date: string;
  count: number;
}

/**
 * One UTC-day bucket of the burndown series (GET /api/metrics → `burndown`): how many
 * cases were `opened` that day vs how many reached a terminal (resolved/closed) state.
 * The open-vs-resolved burndown series (no Console chart draws it today). Advisory /
 * reporting only (never #3).
 */
export interface BurndownPoint {
  /** UTC date, `YYYY-MM-DD`. */
  date: string;
  /** Cases created that day. */
  opened: number;
  /** Cases that became terminal (first terminal transition, else updated_at) that day. */
  resolved: number;
}

/**
 * One UTC-day bucket of the timing-trend series (GET /api/metrics → `timing_trend`):
 * the mean latency (minutes) for each interval that COMPLETED that day. A series is
 * `null` for a day with no sample (never a fabricated 0). Powers the "Mean time to
 * detect / respond" multi-series trend. Advisory / reporting only (never #3).
 */
export interface TimingTrendPoint {
  /** UTC date, `YYYY-MM-DD`. */
  date: string;
  /** Mean detection latency (first event → case-open) for cases opened that day, or null. */
  mttd: number | null;
  /** Mean time-to-first-response for cases first-responded that day, or null. */
  respond: number | null;
  /** Mean time-to-resolution for cases resolved that day, or null. */
  resolve: number | null;
}

/**
 * The labelled-DASH-or-number p50/p90/mean/max block returned by the backend
 * `_stat_block` (mirrors `Metrics.posture.api.ts::StatBlock`). Numeric fields are the
 * backend DASH string `'—'` when unavailable; `reason` says why. Advisory only (#3).
 */
export interface StatBlock {
  p50: number | string;
  p90: number | string;
  mean: number | string;
  max: number | string;
  count: number;
  available: boolean;
  /** Honest reason the block is unavailable (plain text). */
  reason: string;
}

/**
 * The lifecycle-interval rollup on GET /api/metrics/posture (`posture.lifecycle`). MTTA
 * (acknowledge), MTTR (resolve), dwell (first-response) AND — additive — `mttd_minutes`
 * (real detection latency: the cluster's first event → case-open, from the case's
 * `first_seen_millis`; a labelled DASH when no case carries a first-event instant).
 */
export interface LifecycleIntervals {
  mtta_minutes: StatBlock;
  mttr_minutes: StatBlock;
  dwell_minutes: StatBlock;
  /** Mean-time-to-detect (detection latency). Additive; advisory only (never #3). */
  mttd_minutes: StatBlock;
}

/** Verdict-class breakdown returned by /api/metrics. */
export interface VerdictBreakdown {
  TRUE_POSITIVE: number;
  FALSE_POSITIVE: number;
  NEEDS_HUMAN: number;
  /** Unverdicted cases. */
  none: number;
  [key: string]: number;
}

/** Honest case-level knowledge-reference coverage from GET /api/metrics. */
export interface RetrievalHistoryMetrics {
  status: 'available' | 'unavailable' | 'insufficient_evidence';
  available: boolean;
  reason: string;
  loaded_cases: number;
  total_cases: number;
  truncated: boolean;
  eligible_cases: number;
  history_available_cases: number;
  history_unavailable_cases: number;
  completed_attempt_cases: number;
  cases_with_references: number | null;
  reference_coverage: number | null;
  formula: string;
}

/** GET /api/metrics — the analytics dashboard payload. */
export interface Metrics {
  total_cases: number;
  open_cases: number;
  needs_human_cases: number;
  closed_cases: number;
  by_status: Record<string, number>;
  /** Disposition (investigative outcome) breakdown (F8). */
  by_disposition?: Record<string, number>;
  by_verdict: VerdictBreakdown;
  persona_usage: Record<string, number>;
  /**
   * Cases per Published runbook that guided the investigation (Round 14, runbook id to
   * count; `none` when no runbook reached the investigator). Usage only: it never says a
   * runbook made a case faster or slower.
   */
  runbook_usage: Record<string, number>;
  /**
   * @deprecated Round 14: the retired procedure usage, kept by the server for one release
   * (read from the field earlier releases stored). Read `runbook_usage`.
   */
  playbook_usage: Record<string, number>;
  /** Mean normalised risk score (0..100). */
  avg_risk_score: number;
  /**
   * How many scored cases `avg_risk_score` divides by (Round 16, additive). The server
   * does not send the sum, so Average risk explains itself as the mean over this count.
   * Optional so an older backend reads as unknown.
   */
  avg_risk_case_count?: number;
  /**
   * Active Risk Index (Round-7; additive) — the canonical top-right instrument on the
   * Cyber Defence Center. The mean deterministic `risk_score` over NON-TERMINAL
   * (still-open) cases only, 0..100 (0.0 when there are no open cases). Distinct from
   * `avg_risk_score` (which spans ALL cases). Advisory presentation only (never #3).
   */
  active_risk_index?: number;
  /** How many non-terminal (open) cases the `active_risk_index` mean was taken over. */
  active_risk_case_count?: number;
  /**
   * Round 19: open Event activity counted now over the whole store (null when it could not be
   * counted). These cases are in `by_status`; the Case Manager's Active scope leaves them out.
   */
  event_activity_open?: number | null;
  /** Mean time-to-resolution in minutes. */
  mttr_minutes: number;
  resolved_count: number;
  cases_per_day: CasesPerDay[];
  /**
   * Open-vs-resolved per UTC day over the trend window (additive): the burndown series
   * (no Console chart draws it today). Each point is `{date, opened, resolved}`. Advisory
   * only (never #3).
   */
  burndown?: BurndownPoint[];
  /**
   * Per-UTC-day mean detect/respond/resolve latency (minutes; additive) — the
   * "Mean time to detect / respond" trend series. A series is `null` for a day with no
   * sample. Advisory only (never #3).
   */
  timing_trend?: TimingTrendPoint[];
  feedback: FeedbackStats;
  /**
   * Case-level reference coverage only. Missing/mixed/truncated history has a null
   * headline and is never presented as zero or as retrieval quality.
   */
  retrieval_history?: RetrievalHistoryMetrics;
  /**
   * Round 12 (additive). `total_cases`, `open_cases`, `needs_human_cases`,
   * `closed_cases`, `by_status`, `by_verdict` and `by_disposition` are exact store-wide
   * counts when `counts_exact` is true; when false, `counts_note` says which could not
   * be counted (those fall back to the analysed cases).
   */
  counts_exact?: boolean;
  counts_note?: string;
  /**
   * Round 12 (additive). Every other figure (average risk, active risk index, MTTR,
   * cases per day, burndown, timing trend, usage, feedback) is computed over the newest
   * `fetched` of `store_total` cases; `truncated` is true when that is not every case.
   */
  truncated?: boolean;
  store_total?: number;
  fetched?: number;
  /** Compact cost summary (shares the UsageSummary shape; fields optional). */
  cost: Partial<UsageSummary> & Record<string, unknown>;
  window_hours?: number;
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Bucketed metric trends (GET /api/metrics/trends?window_hours=) — the hover-
// trendline series behind the Overview (Cyber Defence Center) landing metrics.
// Buckets are zero-filled across the whole window and cohort-bucketed by case
// `created_at`; `fp_rate` mirrors the posture false-positive-rate semantics per
// bucket (null when the bucket has no verdicted denominator) and `alerts` comes
// from the durable noise counters (null when counters are absent). Aggregate
// counts only — no raw log text (#9). Advisory presentation only — never #3.
// --------------------------------------------------------------------------- //

/** One zero-filled trend bucket. `t` is the bucket-start instant (UTC ISO). */
export interface MetricsTrendBucket {
  t: string;
  /** Cases created in this bucket. */
  new_cases: number;
  /** Of this bucket's arrival cohort: now closed / auto-closed / FP-verdicted /
   *  needs-human / escalated. */
  closed: number;
  auto_closed: number;
  /**
   * The three-way LAST-WRITER `decision_by` partition of `closed`, over the same
   * policy-excluded graded cohort: `auto_closed` (agent) + `human_closed` (analyst) +
   * `system_closed` (the honest residual — deterministic SYSTEM routing plus legacy
   * records carrying no provenance) === `closed`, exactly, in every bucket. Never fold
   * `system_closed` into either side. Optional: older backends omit both, so a consumer
   * must treat their absence as "close attribution not reported", never as zero.
   *
   * HONESTY: `decision_by` records the LAST decider, not proof of who did the work — an
   * agent-closed case a human later merely acknowledges migrates into `human_closed`.
   */
  human_closed?: number;
  system_closed?: number;
  false_positives: number;
  needs_human: number;
  escalated: number;
  /** Cohort cases counted ONCE that reached a human (NEEDS_HUMAN verdict OR
   *  escalated). `needs_human` and `escalated` overlap — never sum them;
   *  chart this field instead. Optional: older backends omit it. */
  sent_to_human?: number;
  /** Percent 0-100, or null when the bucket has no verdicted denominator. */
  fp_rate: number | null;
  /** Raw alerts ingested (durable noise counters), or null when unavailable. */
  alerts: number | null;
}

/**
 * GET /api/metrics/trends — the bucketed trend payload (24-48 buckets spanning
 * the requested window). `truncated` reports a bounded case scan honestly.
 */
export interface MetricsTrends {
  window_hours: number;
  bucket_minutes: number;
  generated_at: string;
  buckets: MetricsTrendBucket[];
  /** True when the bounded case fetch could not cover the whole window. */
  truncated: boolean;
  store_total: number;
  fetched: number;
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Agent-improvement evidence (GET /api/metrics/agent-improvement).
// Aggregate-only and advisory: this contract contains no source/case identifiers,
// raw evidence, model calls, or deterministic decision input.
// --------------------------------------------------------------------------- //
export type AgentEvidenceStatus =
  | 'enough_data'
  | 'insufficient_evidence'
  | 'unavailable'
  | 'not_applicable';

export interface AgentComparisonReading {
  value: number | null;
  unadjusted_value?: number | null;
  available: boolean;
  status: AgentEvidenceStatus;
  reason: string;
  sample_count: number;
  minimum_sample: number;
  total_graded_cases?: number;
  comparable_graded_cases?: number;
  [key: string]: unknown;
}

export interface AgentComparisonMetric {
  label: string;
  unit: 'ratio' | 'minutes' | string;
  good_direction: 'up' | 'down';
  current: AgentComparisonReading;
  baseline: AgentComparisonReading;
  delta: { percentage_points?: number | null; relative?: number | null };
  direction: 'improving' | 'stable' | 'regressing' | 'insufficient_evidence';
  definition: {
    formula: string;
    numerator: string;
    denominator: string;
    eligibility: string;
    caveats: string;
  };
}

export interface AgentFalseNegativeReading {
  value: number | null;
  confirmed_positive_count: number;
  missed_positive_count: number;
}

export interface AgentReopenReading {
  candidate_agent_terminal_decisions: number;
  eligible_agent_terminal_decisions: number;
  right_censored_decisions: number;
  human_reopens: number;
  rate: number | null;
  follow_up_hours: number;
}

export interface AgentImprovementGuardrails {
  confirmed_false_negative_rate: {
    status: AgentEvidenceStatus;
    minimum_sample: number;
    current: AgentFalseNegativeReading;
    baseline: AgentFalseNegativeReading;
    material_increase_threshold: number;
    breached: boolean | null;
    definition: string;
  };
  reopen_after_agent_close_rate: {
    status: AgentEvidenceStatus;
    minimum_sample: number;
    current: AgentReopenReading;
    baseline: AgentReopenReading;
    material_increase_threshold: number;
    breached: boolean | null;
    caveat: string;
  };
}

export interface AgentImprovementCaseMix {
  dimensions: string[];
  minimum_per_stratum: number;
  baseline_total: number;
  current_total: number;
  baseline_covered: number;
  current_covered: number;
  comparable_mix_coverage: number | null;
  baseline_mix_coverage: number | null;
  current_mix_coverage: number | null;
  comparable_strata: number;
  baseline_only_strata: number;
  current_only_strata: number;
  suppressed_strata: number;
  adjusted_baseline_agreement: number | null;
  adjusted_current_agreement: number | null;
  adjusted_baseline_correction_rate: number | null;
  adjusted_current_correction_rate: number | null;
}

export interface AgentImprovementDailyPoint {
  date: string;
  window: 'current' | 'baseline';
  analyst_reported_agreement: number | null;
  correction_rate: number | null;
  false_negative_rate: number | null;
  review_turnaround_p50_minutes: number | null;
  quality_sample_count: number;
  confirmed_positive_sample_count: number;
  turnaround_sample_count: number;
  status: 'enough_data' | 'collecting_evidence';
}

export type AgentOutcomeDirection =
  | 'improving'
  | 'stable'
  | 'regressing'
  | 'up'
  | 'down'
  | 'insufficient_evidence';

export interface AgentOutcomeDefinition {
  formula: string;
  numerator: string;
  denominator: string;
  eligibility: string;
  caveats: string;
}

export interface AgentRecordedCaseCostPeriod {
  total_cost: number;
  call_count: number;
  costed_cases: number;
  cost_per_costed_case: number | null;
  cost_per_day: number;
}

export interface AgentRecordedCaseCostOutcome {
  label: string;
  unit: 'USD' | string;
  currency: 'USD' | string;
  status: AgentEvidenceStatus;
  reason: string;
  current: AgentRecordedCaseCostPeriod;
  baseline: AgentRecordedCaseCostPeriod;
  delta: {
    cost_per_day_relative: number | null;
    cost_per_costed_case_relative: number | null;
  };
  direction: AgentOutcomeDirection;
  cost_per_day_direction: AgentOutcomeDirection;
  definition: AgentOutcomeDefinition;
}

export interface AgentObservedTimeSavedPeriod {
  status: AgentEvidenceStatus;
  reason: string;
  human_owned_closure_p50_minutes: number | null;
  agent_closed_p50_minutes: number | null;
  observed_difference_minutes_per_case: number | null;
  observed_aggregate_elapsed_difference_minutes: number | null;
  /** Legacy positive-only projection; null when the observed cohort difference is negative. */
  estimated_total_minutes_saved: number | null;
  human_owned_closure_count: number;
  agent_closed_count: number;
  analyst_reported_total_minutes_saved: number | null;
  analyst_reported_sample_count: number;
  minimum_sample_per_owner: number;
}

export interface AgentObservedTimeSavedOutcome {
  label: string;
  unit: 'minutes' | string;
  status: AgentEvidenceStatus;
  reason: string;
  current: AgentObservedTimeSavedPeriod;
  baseline: AgentObservedTimeSavedPeriod;
  delta: { minutes_per_case: number | null };
  direction: AgentOutcomeDirection;
  definition: AgentOutcomeDefinition;
}

export interface AgentConfirmedPositivePeriod extends AgentComparisonReading {
  confirmed_positive_cases: number;
  outcome_evaluable_cases: number;
}

export interface AgentConfirmedPositiveCaseRateOutcome {
  label: string;
  unit: 'ratio' | string;
  status: AgentEvidenceStatus;
  reason: string;
  current: AgentConfirmedPositivePeriod;
  baseline: AgentConfirmedPositivePeriod;
  delta: { percentage_points: number | null };
  direction: AgentOutcomeDirection;
  definition: AgentOutcomeDefinition;
}

export interface AgentTruePositiveAlertYieldPeriod {
  value: null;
  true_positive_alerts: null;
  total_alerts: number | null;
  lineage_coverage: null;
}

export interface AgentTruePositiveAlertYieldOutcome {
  label: string;
  unit: 'ratio' | string;
  status: 'unavailable';
  reason: string;
  current: AgentTruePositiveAlertYieldPeriod;
  baseline: AgentTruePositiveAlertYieldPeriod;
  delta: { percentage_points: null };
  direction: 'insufficient_evidence';
  supported_alternative: 'confirmed_positive_case_rate';
  definition: AgentOutcomeDefinition;
}

export interface AgentAlertVolumePeriod {
  ingested_alerts: number | null;
  after_clustering_alerts: number | null;
  clustering_reduction_count: number | null;
  clustering_reduction_rate: number | null;
  ingested_per_day: number | null;
  after_clustering_per_day: number | null;
}

export interface AgentAlertVolumeOutcome {
  label: string;
  unit: 'alerts' | string;
  status: AgentEvidenceStatus;
  reason: string;
  window_basis: string;
  current: AgentAlertVolumePeriod;
  baseline: AgentAlertVolumePeriod;
  delta: {
    ingested_per_day_relative: number | null;
    after_clustering_per_day_relative: number | null;
  };
  direction: AgentOutcomeDirection;
  ingested_direction: AgentOutcomeDirection;
  after_clustering_direction: AgentOutcomeDirection;
  definition: AgentOutcomeDefinition;
  /**
   * Whether the two compared windows' per-SEVERITY-BAND splits may be compared at all.
   * The volume totals above are band-independent and stay comparable either way; the
   * per-band comparison is withheld (with a measured reason) when the two windows
   * cannot be shown to have banded on the same declared severity ceiling — the durable
   * counters store bands, not raw severities, so a historical split can never be
   * re-projected onto a changed ladder. Optional: an older backend omits it.
   */
  severity_band_comparison?: { available: boolean; reason: string };
}

export interface AgentTuningContextPeriod {
  applied_changes: number;
  rolled_back_changes: number;
}

export interface AgentTuningContextOutcome {
  label: string;
  status: AgentEvidenceStatus;
  reason: string;
  current: AgentTuningContextPeriod;
  baseline: AgentTuningContextPeriod;
  delta: { applied_changes: number };
  direction: AgentOutcomeDirection;
  cooccurring_after_clustering_direction: AgentOutcomeDirection;
  causal_claim: false;
  model_fine_tuning_evidence: false;
  definition: AgentOutcomeDefinition;
}

export interface AgentSourceGuidanceItem {
  id?: string;
  telemetry_kind?: string;
  title?: string;
  rationale?: string;
  affected_context?: string;
  evidence_gap_count?: number;
}

export interface AgentSourceGuidanceOutcome {
  status:
    | 'ready'
    | 'collecting_evidence'
    | 'insufficient_evidence'
    | 'unavailable'
    | 'not_available';
  reason: string;
  items: AgentSourceGuidanceItem[];
  long_term_objective: boolean;
  required_evidence: string;
}

export interface AgentOperationalOutcomes {
  recorded_case_cost: AgentRecordedCaseCostOutcome;
  observed_time_saved: AgentObservedTimeSavedOutcome;
  confirmed_positive_case_rate: AgentConfirmedPositiveCaseRateOutcome;
  true_positive_alert_yield: AgentTruePositiveAlertYieldOutcome;
  alert_volume: AgentAlertVolumeOutcome;
  tuning_context: AgentTuningContextOutcome;
  source_guidance: AgentSourceGuidanceOutcome;
}

export interface AgentPeriodComparisonMetric {
  status: AgentEvidenceStatus;
  reason: string;
  current: number | null;
  baseline: number | null;
  current_sample_count: number;
  baseline_sample_count: number;
  delta: number | null;
  direction: AgentOutcomeDirection;
}

export interface AgentPeriodComparison {
  label: string;
  status: AgentEvidenceStatus;
  reason: string;
  current: { start: string; end_exclusive: string; days: number };
  baseline: { start: string; end_exclusive: string; days: number };
  calendar_period: false;
  metrics: {
    analyst_reported_verdict_agreement: AgentPeriodComparisonMetric;
    material_analyst_correction_rate: AgentPeriodComparisonMetric;
    human_review_turnaround: AgentPeriodComparisonMetric;
    confirmed_positive_case_rate: AgentPeriodComparisonMetric;
  };
  /** Operational outcomes recomputed over these exact equal-length windows. */
  outcomes: AgentOperationalOutcomes;
}

export interface AgentImprovementEvidence {
  generated_at: string;
  synthetic: boolean;
  windows: {
    as_of_exclusive: string;
    current: { start: string; end_exclusive: string; days: number };
    baseline: { start: string; end_exclusive: string; days: number };
    timezone: 'UTC';
    complete_days_only: true;
  };
  headline: {
    state: 'improving' | 'stable' | 'mixed' | 'guardrail_breach' | 'insufficient_evidence';
    reason: string;
    improving_signals: number;
    regressing_signals: number;
    signal_domains: {
      analyst_grade_quality: 'improving' | 'stable' | 'regressing' | 'insufficient_evidence';
      human_review_turnaround: 'improving' | 'stable' | 'regressing' | 'insufficient_evidence';
    };
    guardrails_ready: boolean;
    comparable_mix_coverage: number | null;
    minimum_comparable_mix_coverage: number;
    composite_score: null;
  };
  metrics: {
    analyst_reported_verdict_agreement: AgentComparisonMetric;
    material_analyst_correction_rate: AgentComparisonMetric;
    human_review_turnaround: AgentComparisonMetric;
  };
  guardrails: AgentImprovementGuardrails;
  case_mix: AgentImprovementCaseMix;
  daily_points: AgentImprovementDailyPoint[];
  /** Additive operational domains. Omitted by older compatible backends. */
  outcomes?: AgentOperationalOutcomes | null;
  /** True 7d/7d and rolling 28d/28d trend checks. Omitted by older backends. */
  period_comparisons?: {
    week_over_week: AgentPeriodComparison;
    month_over_month: AgentPeriodComparison;
  } | null;
  exclusions: Record<string, number>;
  provenance: {
    truncated: boolean;
    store_total: number;
    fetched: number;
    aggregate_only: true;
    case_ids_included: false;
    billing: 'none';
    decision_authority: 'reporting_only';
  };
}

// --------------------------------------------------------------------------- //
// Provenance (Round-7 #9) — WHO produced a field's value: the raw log/SIEM `source`,
// the `ai` agent (LLM verdict/confidence), or deterministic `code` (risk/priority
// math). The ONE shared provenance vocabulary consumed by `ProvenanceTag` + the
// `DataTableColumn.provenance` header tag + the per-cell severity provenance.
// --------------------------------------------------------------------------- //
export type Provenance = 'source' | 'ai' | 'code' | 'analyst';

// --------------------------------------------------------------------------- //
// Noise-Reduction funnel (Round-7 ★) — GET /api/metrics/noise-reduction?window_hours=.
//
// A durable "total raw alerts by severity → what the AI reduced it to" funnel: the
// `ingested`/`clustered` stages come from durable noise counters (by severity band),
// the `cases` + outcome stages from a live tally of the case store. Powers the
// "Noise reduced by N%" headline on the Cyber Defence Center. Every value is an
// aggregate count / label (no raw log text). Advisory presentation only — never #3.
// --------------------------------------------------------------------------- //
/**
 * A per-severity-band count map for one funnel stage. Keyed by the 5 severity bands
 * (critical/high/medium/low/info); a band is omitted when its count is zero. The open
 * index signature keeps any additional/forward band round-tripping unharmed.
 */
export interface NoiseSeverityBreakdown {
  critical?: number;
  high?: number;
  medium?: number;
  low?: number;
  info?: number;
  [band: string]: number | undefined;
}

/**
 * One stage of the noise-reduction funnel. `key` walks the pipeline
 * (ingested → clustered → cases → auto_cleared → escalated → needs_human → `closed`;
 * a backend may append a `true_positive` residual). The trailing `closed` stage
 * (label "Closed by human") is the count of cases a HUMAN drove to a terminal state
 * (terminal AND NOT AI-auto-cleared) — the end of the linear flow the dashboard renders
 * as ingested → clustered → cases → auto_cleared → escalated → closed. `source` records
 * whether the stage was tallied from durable `counters` or the live `cases` store;
 * `deterministic` marks the stages produced by deterministic code (vs the LLM-influenced
 * `cases` stage and the human `closed` stage). `total` is the stage's headline count and
 * `by_severity` its per-band split.
 */
export interface NoiseStage {
  key: string;
  /** Operator-facing label for the stage (plain text). */
  label: string;
  source: 'counters' | 'cases' | string;
  deterministic: boolean;
  total: number;
  by_severity: NoiseSeverityBreakdown;
}

/**
 * GET /api/metrics/noise-reduction — the full funnel contract (Round-7 §D). `reduction`
 * percentages fall back to the em-dash placeholder `'—'` when they cannot be computed
 * (e.g. counters still warming up). `counters.available:false` (with a null `ingested`
 * total) signals the durable counters are warming up so the UI degrades to a case-only
 * funnel. `cases_meta` reports store-fetch truncation for an honest partial-data note.
 */
export interface NoiseReduction {
  window_hours: number;
  /** When the aggregation was computed (ISO). */
  generated_at: string;
  /** The severity bands, highest → lowest, the `by_severity` maps are keyed by. */
  bands: string[];
  stages: NoiseStage[];
  /** Candidates removed before clustering (suppressed rules / ignored feeds). */
  drops: { suppressed: number; ignored: number };
  reduction: {
    /** Overall % of raw alerts the AI cut, or `'—'` when not computable. */
    overall_pct: number | '—';
    /** % of alerts kept away from a human (auto-cleared), or `'—'`. */
    human_reduction_pct: number | '—';
  };
  counters: {
    /** Whether durable ingest counters are populated for this window. */
    available: boolean;
    /** When the counters began accumulating (ISO), or null when unavailable. */
    since: string | null;
    /**
     * When the RETAINED counters start covering (ISO): `since` bounded by the 90-day
     * retention floor. Additive (Round 12); absent from older servers.
     */
    coverage_start?: string | null;
    /**
     * True when the alert stages do not cover the whole window: the counters started
     * (or retention now starts) inside it, or a counted case predates them. Alert-based
     * reductions are then withheld or flagged as partial coverage.
     */
    incomplete: boolean;
  };
  cases_meta: {
    /** True when the case-store fetch hit its cap (funnel counts are a partial tally). */
    truncated: boolean;
    /** Best-effort total cases in the store for the window. */
    store_total: number;
    /** How many cases were actually fetched + tallied. */
    fetched: number;
  };
  /** Round 19 (EVR): records from feeds declared as Events, over the hours written with the split. */
  role_split?: NoiseRoleSplit;
  /** Round 19 (EVR): the Alert reduction on its stated basis; `null` when it could not be read. */
  alert_reduction?: NoiseAlertReduction | null;
  /** Round 19 (EVR): the Event activity lane; `null` without a split. */
  event_lane?: NoiseEventLane | null;
  /** Round 19 (EVR): the routing counters per UTC day of the window (oldest first). */
  routing_by_day?: NoiseRoutingDay[];
  [key: string]: unknown;
}

/** Round 19 (EVR): `NoiseReduction.role_split`. */
export interface NoiseRoleSplit {
  available: boolean;
  /** Every hour with counts carries the split (hours before the upgrade have none). */
  complete: boolean;
  /** The first split hour in the window (ISO), or `null`. */
  from: string | null;
  events_ingested: number | null;
  other_ingested: number | null;
  events_clustered: number | null;
}

/**
 * Round 19 (EVR): `NoiseReduction.alert_reduction`. `alert_feeds`: records from every feed
 * except those declared as Events and the cases they opened; `all_records`: every record.
 */
export interface NoiseAlertReduction {
  basis: 'alert_feeds' | 'all_records';
  records: number | null;
  cases: number;
  /** A percentage, or the em-dash placeholder when not computable. */
  rate: NoiseReduction['reduction']['overall_pct'] | null;
  from: string | null;
}

/** Round 19 (EVR): `NoiseReduction.event_lane`. */
export interface NoiseEventLane {
  records: number;
  clusters: number;
  /** Open Event activity counted now over the whole store; null when it could not be counted. */
  event_activity_open: number | null;
  /** Event clusters sent to an investigation on a signal (not on the routing score). */
  forwarded_on_signal: number;
  /** Held without a signal, or waiting on the events share or the per-tick cap. */
  held: number;
}

/** Round 19 (EVR): one UTC day of `NoiseReduction.routing_by_day`. */
export interface NoiseRoutingDay {
  day: string;
  by_signal: Record<string, number>;
  no_signal: number;
  deferred_share: number;
  deferred_cap: number;
  undeclared_volume: number;
  event_clusters: number;
}

/** Round 19 (EVR): `GET /api/events-routing`. */
export interface EventsRoutingSummary {
  mode: 'signal' | 'volume';
  changed_on_upgrade: boolean;
  /** Sources still routed on the routing score because a feed declares no role (names need `sources:read`). */
  undeclared: Array<{ source_id: string; name: string; implicit: boolean }>;
  /** `null` when the count could not be read. */
  counts: { event_activity_open: number | null };
}

/**
 * One selected-window case lineage returned by the lazy Noise Reduction drill-down.
 * ``clustering`` is the same bounded/redacted projection used by Threat Context;
 * it never contains raw alert ids or payloads.
 */
export interface NoiseLineageRow {
  case_id: string;
  display_id: string;
  created_at: string;
  severity: string;
  clustering: {
    available?: boolean;
    /** Round 19: what the inputs were (`event`, `mixed`, `alert`, or null before the roles). */
    origin_role?: 'alert' | 'event' | 'mixed' | null;
    cluster_id?: string;
    input_count?: number;
    /** Round 19: how many of `input_count` members the case still lists (it keeps the newest). */
    input_listed?: number;
    input_refs?: string[];
    input_refs_truncated?: number;
    source_count?: number;
    source_breakdown?: Record<string, number>;
    correlation?: {
      mode?: string;
      threshold?: number;
      window_seconds?: number;
      group_by?: string;
      observed_count?: number;
      matched_rule?: string;
      rule_values?: string[];
      reason?: string;
    };
    opened_case?: {
      case_id?: string;
      display_id?: string;
      status?: string;
      verdict?: string;
    };
    limitations?: string;
    [key: string]: unknown;
  };
  outcome: {
    key: 'auto_cleared' | 'closed_by_human' | 'escalated' | 'awaiting_analyst' | string;
    label: string;
    /** Aggregate Noise Reduction branch that currently accounts for the row. */
    funnel_stage: 'auto_cleared' | 'escalated' | 'closed' | string;
    terminal: boolean;
    status: string;
    verdict: string;
    disposition: string;
    decision_by: string;
  };
}

/** GET /api/metrics/noise-reduction/lineage — bounded, selected-window drill-down. */
export interface NoiseLineage {
  window_hours: number;
  generated_at: string;
  rows: NoiseLineageRow[];
  meta: {
    returned: number;
    window_cases_in_fetched_page: number;
    fetched_cases: number;
    store_total: number;
    limit: number;
    truncated: boolean;
    store_truncated: boolean;
  };
  limitations: string;
}

// --------------------------------------------------------------------------- //
// Operator diagnostics — the SILENT failures, made observable.
// GET /api/diagnostics/health (settings:read) · GET /api/metrics/auto-close-health
// (metrics:view). Both are read-only, seed-free, and ADVISORY: nothing here is ever
// an input to the deterministic close/escalate decision (#3).
//
// THE CONTRACT THAT MATTERS: `alerts` are positively-detected conditions and
// `unknowns` are signals that could NOT be evaluated. They are separate lists on
// purpose — an empty `alerts` with a non-empty `unknowns` is "we could not tell",
// never "everything is fine". There is deliberately no composite health score.
// --------------------------------------------------------------------------- //

/** One diagnostics finding — an entry in either `alerts` or `unknowns`. */
export interface DiagnosticsFinding {
  id: string;
  /** `critical` | `warning` on an alert; always `unknown` on an unknown. */
  severity: string;
  title: string;
  /** Plain-text explanation (rendered escaped, never as markup). */
  detail: string;
  /** Suggested operator remediation; may be empty. */
  remediation: string;
}

/** The last RAG projection's per-source before/after outcome (in-process only). */
export interface DiagnosticsProjection {
  /** False until a projection has run IN THIS PROCESS — reported, never faked as zero. */
  available: boolean;
  /** `recorded` | `not_yet_projected`. */
  state: string;
  scope: string;
  reason: string;
  sources: Record<string, Record<string, unknown>>;
  shrank_sources: string[];
  collapsed_sources: string[];
}

/** How much analyst-confirmed ground truth the fetched case history actually holds. */
export interface PrecedentGroundTruth {
  analyst_confirmed_cases: number;
  terminal_cases: number;
  scanned_cases: number;
  by_outcome: Record<string, number>;
  by_evidence_source: Record<string, number>;
  zero_analyst_confirmed_cases: boolean;
  truncated: boolean;
  store_total: number;
  fetched: number;
}

/**
 * The per-case precedent fact. `status` is one of `qualified` | `insufficient` |
 * `conflicting` | `not_retrieved` | `unavailable` | `disabled` | `not_applicable`.
 */
export interface PrecedentSignalRecord {
  status: string;
  reason: string;
  qualifies: boolean;
  rule_identity: string;
  rule_ids: string[];
  confirmed_false_positive: number;
  confirmed_true_positive: number;
  retrieved_matching: number;
  top_score: number | null;
  min_confirmed: number;
  min_similarity: number;
  truncated: boolean;
}

/** The operator declaration(s) that closed a case deterministically, with no LLM call. */
export interface AnalystPolicyRecord {
  policy_ids: string[];
  rule_ids: string[];
  reasons: string[];
}

/** Precedent-corpus health: size, per-source counts, and the explicit starvation flag. */
export interface PrecedentCorpusHealth {
  /** The corpus itself could be read at all. */
  available: boolean;
  /** The analyst-confirmed count below is a trustworthy TOTAL (not a lower bound). */
  known: boolean;
  reason: string;
  /** `ok` | `starved` | `disabled` | `unknown`. */
  status: string;
  status_reason: string;
  rag_enabled: boolean;
  precedent_source: string;
  precedent_source_enabled: boolean;
  /** True when the lower-trust `model_unconfirmed` tier shares this corpus source. */
  unconfirmed_tier_enabled: boolean;
  precedent_documents: number;
  precedent_chunks: number;
  analyst_confirmed_precedent_documents: number;
  analyst_confirmed_count_exact: boolean;
  /** THE flag: "0 analyst-confirmed precedents available", as a diagnosable state. */
  zero_analyst_confirmed_precedents: boolean;
  /** True only when the source is ENABLED and positively known to be empty. */
  starved: boolean;
  total_chunks: number;
  total_documents: number;
  chunks_by_source: Record<string, number>;
  documents_by_source: Record<string, number>;
  projection: DiagnosticsProjection;
  ground_truth: PrecedentGroundTruth;
}

/** Analyst-confirmed precedent held for ONE rule identity (the canonical rule set). */
export interface RulePrecedentCounts {
  rule_identity: string;
  rule_ids: string[];
  false_positive: number;
  true_positive: number;
  total: number;
  unanimous_false_positive: boolean;
}

/** How analyst-confirmed precedent is spread across rule identities. */
export interface PrecedentDistribution {
  /** False ONLY when the corpus could not be read — an empty map is a real zero. */
  available: boolean;
  reason: string;
  /** The corpus read hit its bound, so every count is a LOWER bound. */
  truncated: boolean;
  /** The operator turned the precedent source OFF — configured, not unmeasurable. */
  disabled: boolean;
  scanned_chunks: number;
  rule_identities: number;
  /** Precedent projected before rule identity existed: retrievable, not rule-matchable. */
  unattributed_documents: number;
  total_confirmed: number;
  returned: number;
  by_rule: RulePrecedentCounts[];
}

/** A rule whose precedent is abundant but is NOT changing the outcome. */
export interface FutileRule {
  rule_identity: string;
  rule_ids: string[];
  rules: string;
  cases: number;
  measurable_cases: number;
  /** Cases that never reached a decision — excluded from the auto-close rate. */
  undecided: number;
  routed_to_human: number;
  auto_closed: number;
  analyst_closed: number;
  /** Cases a human had to look at: routed to one, or closed by one. */
  human_involved: number;
  policy_closed: number;
  auto_close_rate: number | null;
  analyst_confirmed_benign: number;
  analyst_confirmed_malicious: number;
  detail: string;
  remediation: string;
}

/** Is the precedent an operator has built actually changing anything? */
export interface PrecedentEffectiveness {
  promotion_enabled: boolean;
  promotion_min_confirmed: number;
  window_size: number;
  window_stratified: boolean;
  distribution: PrecedentDistribution;
  /** True only when the futility report actually RAN. An empty `futile_rules` with
   *  this false means "not measured", never "measured, nothing found". */
  futility_measured: boolean;
  /** Why it did not run, when it did not. */
  futility_reason: string;
  futile_rules: FutileRule[];
  futile_rule_count: number;
}

/** The in-place SQL schema-migration outcome. `failed` breaks strict audit writes. */
export interface SchemaMigrationHealth {
  available: boolean;
  /** `ok` | `failed` | `not_applicable`. */
  state: string;
  state_backend: string;
  detail: string;
  /** Remediation SQL, when the backend supplied one. */
  remediation: string;
  failed: boolean;
  reason: string;
}

/** One window's auto-close tally. `rate` is the DASH string when it cannot be measured. */
export interface AutoCloseWindow {
  decided: number;
  auto_closed: number;
  routed_to_human: number;
  analyst_decided: number;
  /** 0..1 — or the backend DASH string `'—'` when `available` is false. */
  rate: number | string;
  available: boolean;
  /** Honest reason the rate is unavailable (plain text). Never a fabricated 0. */
  reason: string;
}

/** A read-only mirror of the operator's auto-close policy (display only, #3). */
export interface AutoClosePolicySnapshot {
  available: boolean;
  any_enabled: boolean;
  false_positive_enabled: boolean;
  true_positive_enabled: boolean;
  reason: string;
}

/**
 * The explicit auto-close health status. NEVER a score:
 * `disabled` (configured off) · `no_volume` (nothing decided — a quiet period, not an
 * outage) · `collapsed` (rate fell to ~0 while volume held steady — THE outage signal) ·
 * `never_fired` · `degraded` · `insufficient_evidence` · `ok`.
 */
export type AutoCloseHealthStatus =
  | 'disabled'
  | 'no_volume'
  | 'collapsed'
  | 'never_fired'
  | 'degraded'
  | 'insufficient_evidence'
  | 'ok';

/** GET /api/metrics/auto-close-health — the rolling auto-close signal. */
export interface AutoCloseHealth {
  window_hours: number;
  generated_at: string;
  current: AutoCloseWindow;
  baseline: AutoCloseWindow;
  lifetime: AutoCloseWindow;
  policy: AutoClosePolicySnapshot;
  status: AutoCloseHealthStatus | string;
  reason: string;
  collapsed: boolean;
  volume_steady: boolean;
  comparable: boolean;
  needs_attention: boolean;
  thresholds: Record<string, number>;
  truncated: boolean;
  store_total: number;
  fetched: number;
}

/**
 * Why the auto-close bar was or was not met, as recorded in the append-only DECISION
 * audit row. Mirrors `case_manager.decide()`'s predicate; `unrecorded` is first-class
 * (the row predates the tokens, or no policy was available to classify against) and is
 * never guessed at.
 */
export type AutoCloseGateOutcome =
  | 'cleared'
  | 'blocked_confidence'
  | 'blocked_risk'
  | 'blocked_confidence_and_risk'
  | 'class_disabled'
  | 'not_closable'
  | 'unrecorded';

/** Gate-outcome counts. Keys are `AutoCloseGateOutcome`; every outcome is always present. */
export type AutoCloseGateCounts = Record<AutoCloseGateOutcome | string, number>;

/**
 * One window of the RECORDED auto-close tally. Same rate contract as
 * `AutoCloseWindow` (`rate` is the DASH string when it cannot be measured) plus the
 * counts that keep the population honest.
 *
 * `analyst_decided` is STRUCTURALLY ZERO here — `decide()` only ever authors `agent`
 * or `system`, so any analyst share in the legacy series is a later overwrite.
 */
export interface RecordedAutoCloseWindow {
  decided: number;
  auto_closed: number;
  routed_to_human: number;
  /** Always 0 under this predicate; retained for shape-compatibility with the legacy block. */
  analyst_decided: number;
  /**
   * The deliberate $0 operator-declared-benign population, outside the rate entirely.
   * Almost all of it has NO decision record (the analyst-policy close never calls
   * `decide()`), and such a case has no decision instant, so that part is SET-WIDE and
   * repeats across blocks — see `policy_closed_no_decision_record`.
   */
  policy_closed: number;
  /** The set-wide part of `policy_closed`: closed by operator rule, `decide()` never ran. */
  policy_closed_no_decision_record: number;
  /**
   * Terminal/verdicted cases with no decision entry — `decide()` demonstrably never
   * ran. Analyst-policy closes are NOT pooled here; they are named above.
   */
  no_decision_record: number;
  /** Decisions whose recorded timestamp could not be read (set-wide, so it repeats per block). */
  unusable_timestamp: number;
  /** Decisions taken during a recorded dependency outage; out of numerator AND denominator. */
  excluded_outage: number;
  excluded_outage_by_subsystem: Record<string, number>;
  gate: AutoCloseGateCounts;
  /** Decisions the append-only trail can explain (everything but `unrecorded`). */
  gate_explained: number;
  /** 0..1 — `gate_explained / decided`. An EVIDENCE-QUALITY figure, not a performance one. */
  gate_coverage: number;
  /** Decisions whose verdict class was a candidate for auto-close at all. */
  closable_class: number;
  /** 0..1 — or the backend DASH string when `available` is false. */
  rate: number | string;
  available: boolean;
  reason: string;
}

/**
 * An interval the deployment holds POSITIVE EVIDENCE was an outage, derived from its
 * own provider-health / RAG-health records. `start` is null when no success was ever
 * observed (open-ended backwards); `start_known` says so explicitly.
 */
export interface AutoCloseOutageWindow {
  start: string | null;
  end: string;
  /**
   * `llm_provider`, and only its COMPLETION channel — the one that gates verdict
   * production. A degraded embedding channel and a stale knowledge corpus both fail
   * soft (verdicts still ran), so they appear under `outage.context` instead.
   */
  subsystem: string;
  detail: string;
  start_known: boolean;
}

/** A non-completion provider channel reporting a failure. Context, never an exclusion. */
export interface AutoCloseDegradedChannel {
  key: string;
  channel: string;
  state: string;
  last_failure_at: string;
  last_success_at: string;
  detail: string;
}

/**
 * Dependency conditions that are real but do NOT stop a verdict being produced, so
 * none of them removes a decision from the denominator. Render beside the windows.
 */
export interface AutoCloseDependencyContext {
  degraded_channels: AutoCloseDegradedChannel[];
  /** ISO-8601 instant a collapsed projection refusal left the corpus stale, or ''. */
  corpus_stale_since: string;
  corpus_stale_detail: string;
  note: string;
}

/** One bucket of the gate-breakdown time series. */
export interface RecordedAutoCloseGateBucket {
  /** Bucket START, ISO-8601 UTC. */
  t: string;
  decided: number;
  auto_closed: number;
  /** Windowable policy closes only — the set-wide record-less ones belong to no bucket. */
  policy_closed: number;
  excluded_outage: number;
  closable_class: number;
  gate: AutoCloseGateCounts;
  gate_explained: number;
  gate_coverage: number;
}

/**
 * The bucketed gate breakdown. An EVIDENCE-QUALITY signal: how much of the trail can
 * still explain why auto-close did or did not fire. `tuning_target` is always false —
 * never drive a threshold change from this; the tuner learns from independent
 * analyst-confirmed outcomes instead. Render the `disclaimer` wherever it is shown.
 */
export interface RecordedAutoCloseGateSeries {
  signal: 'evidence_quality' | string;
  tuning_target: false;
  bucket_minutes: number;
  outcomes: AutoCloseGateOutcome[];
  closable_outcomes: AutoCloseGateOutcome[];
  audit_rows_seen: number;
  /**
   * How far back the DECISION audit page was read, or null when the caller did not
   * say. A decision anchored outside this span stays `unrecorded` — the audit row is
   * paired to the anchored decision by INSTANT, never borrowed from a later run — so
   * render this beside `gate_coverage` to explain a low number.
   */
  audit_span_hours: number | null;
  buckets: RecordedAutoCloseGateBucket[];
  disclaimer: string;
}

/**
 * The recorded-series status. The legacy `AutoCloseHealthStatus` vocabulary plus
 * `outage_excluded` — every decision in the window was taken during a recorded
 * dependency outage, so auto-close cannot be measured from them.
 */
export type RecordedAutoCloseHealthStatus = AutoCloseHealthStatus | 'outage_excluded';

/**
 * GET /api/metrics/auto-close-health/recorded — the auto-close rate measured from the
 * APPEND-ONLY decision trail.
 *
 * A SEPARATE series from `AutoCloseHealth`, not a replacement: the legacy endpoint is
 * unchanged and still served. Expect the two to differ. This one anchors each case on
 * its FIRST recorded decision (stable under reinvestigation) and reads what that entry
 * RECORDED, so a later analyst acknowledge/re-tag/reopen can never move a historical
 * number; it also excludes recorded dependency outages. `legacy_series.note` carries
 * the discontinuity in prose — surface it beside any comparison.
 */
export interface RecordedAutoCloseHealth {
  window_hours: number;
  generated_at: string;
  /** `first` (default, stable under reinvestigation) or `last` (the legacy clock). */
  anchor: 'first' | 'last' | string;
  source: 'append_only_decision_trail' | string;
  current: RecordedAutoCloseWindow;
  baseline: RecordedAutoCloseWindow;
  lifetime: RecordedAutoCloseWindow;
  policy: AutoClosePolicySnapshot;
  status: RecordedAutoCloseHealthStatus | string;
  reason: string;
  collapsed: boolean;
  volume_steady: boolean;
  comparable: boolean;
  needs_attention: boolean;
  outage: {
    /**
     * false means "we hold no health OBSERVATION" — NEVER "there was no outage". It is
     * keyed off the recorded provider rows, not off whether a tracker object exists, so
     * a deployment that has never made a model call reports false.
     */
    evidence_available: boolean;
    /** What the health records SAY. */
    windows: AutoCloseOutageWindow[];
    /**
     * What was actually EXCLUDED. Identical to `windows` except where a window had no
     * known start (nothing on record ever succeeded): that one is clamped backwards to
     * the earliest instant the report covers rather than extrapolated over all history.
     */
    applied_windows: AutoCloseOutageWindow[];
    excluded_current: number;
    excluded_lifetime: number;
    /** Real but non-gating dependency conditions. Nothing here excludes a decision. */
    context: AutoCloseDependencyContext;
  };
  gate_series: RecordedAutoCloseGateSeries;
  legacy_series: { name: string; note: string };
  thresholds: Record<string, number>;
  truncated: boolean;
  store_total: number;
  fetched: number;
}

/** GET /api/diagnostics/health — the operator diagnostics roll-up. */
export interface DiagnosticsHealth {
  generated_at: string;
  window_hours: number;
  demo_active: boolean;
  state_backend: string;
  precedent_corpus: PrecedentCorpusHealth;
  /** Per-rule precedent distribution + the "more confirmations will not help" finding. */
  precedent_effectiveness?: PrecedentEffectiveness;
  schema_migration: SchemaMigrationHealth;
  auto_close: AutoCloseHealth;
  /** POSITIVELY DETECTED conditions. */
  alerts: DiagnosticsFinding[];
  /** Signals that could NOT be evaluated. Not problems — and not a clean bill either. */
  unknowns: DiagnosticsFinding[];
  alert_count: number;
  unknown_count: number;
}

/**
 * GET /api/rag/precedent/bootstrap — preview of the bulk lower-trust ratification
 * (POST adds `ratified`/`indexed`/`remaining`). Read-only; the tier is never enabled here.
 */
export interface PrecedentBootstrapStatus {
  tier_enabled: boolean;
  use_resolved_cases: boolean;
  use_unconfirmed_resolved_cases: boolean;
  trust_class: string;
  provenance: string;
  acknowledgement_required: string;
  max_batch: number;
  guards: UnconfirmedPrecedentConfig;
  /** Explicit statements of what bootstrapping does NOT do (plain text). */
  does_not: string[];
  eligible: number;
  pending: number;
}

// --------------------------------------------------------------------------- //
// Knowledge / RAG corpus management (GET/POST/DELETE /api/rag/*).
// --------------------------------------------------------------------------- //
/** One retrieved chunk (a search hit or a document's constituent chunk). */
export interface RagChunk {
  /** The chunk text (UNTRUSTED — render fenced, never as markup). */
  text: string;
  /** The source corpus the chunk came from (e.g. "runbook", "case", "import"). */
  source: string;
  /** Relevance score (present on search hits; absent for raw document chunks). */
  score?: number;
  /** This chunk's index within its parent document (present on document chunks). */
  chunk_index?: number;
  /** Arbitrary per-chunk metadata the backend attached. */
  metadata?: Record<string, unknown>;
}

/** A document indexed into the RAG corpus (GET /api/rag/documents). */
export interface RagDocument {
  document_id: string;
  title: string;
  source: string;
  chunk_count: number;
  embedding_model?: string;
  dim?: number;
  added_at?: string;
  tags?: string[];
  /**
   * Round 19 (UIX SPEC 4.2): on a resolved-case document (`source` `resolved_case`,
   * id `resolved_case:<case_id>`) only: the case number, or null when the case has none,
   * the caller lacks `cases:read`, row scope hides it, or it is not among the 200 most
   * recently updated closed cases. Plain text (#9). Other documents omit the key.
   */
  case_label?: string | null;
  /** Round 19 (UIX SPEC 4.2): the instant that case became terminal (ISO), else null. */
  case_closed_at?: string | null;
  /** Populated only by GET /api/rag/documents/{id} (the drill-in view). */
  chunks?: RagChunk[];
  [key: string]: unknown;
}

/** GET /api/rag/documents — the corpus listing. */
export interface RagDocumentsResponse {
  documents: RagDocument[];
  count: number;
}

/**
 * GET /api/nav/counts (Round 19 UIX SPEC 4.1, `proposals:read`): the navigation rail's
 * counts. `approvals` is the proposals waiting for a decision (pending or applying), the
 * set the Approvals page's Pending view shows. A store that cannot be read answers 0.
 */
export interface NavCounts {
  approvals: number;
}

/** GET /api/rag/stats — corpus health header. */
export interface RagStats {
  total_chunks: number;
  by_source: Record<string, number>;
  embedding_model?: string;
  dim?: number;
  document_count: number;
  [key: string]: unknown;
}

/** POST /api/rag/import (201/200) — the indexed document summary. */
export interface RagImportResult {
  document_id: string;
  title: string;
  source: string;
  chunk_count: number;
  [key: string]: unknown;
}

/** GET /api/rag/search — what RAG would retrieve for a query. */
export interface RagSearchResponse {
  query: string;
  count: number;
  chunks: RagChunk[];
}

// --------------------------------------------------------------------------- //
// Operator memory (durable facts the agents always know) — /api/memory/*.
// --------------------------------------------------------------------------- //
/** One durable memory entry (mirrors the backend `MemoryEntry`). */
export interface MemoryEntry {
  id: string;
  /** The fact text (UNTRUSTED when agent-authored — render as plain text). */
  text: string;
  category?: string;
  tags?: string[];
  /** Who authored the memory — a human operator, or an agent (conversationally). */
  source: 'human' | 'agent' | string;
  author?: string;
  /** Only approved entries may be injected as trusted operator context. */
  review_status?: 'approved' | 'pending';
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string;
  updated_at?: string;
  /** Inactive entries are retained but not injected into prompts. */
  active: boolean;
  [key: string]: unknown;
}

/** GET /api/memory — the memory listing. */
export interface MemoryResponse {
  entries: MemoryEntry[];
  count: number;
}

// --------------------------------------------------------------------------- //
// Approval queue — agent-drafted proposals (GET/POST /api/proposals/*).
// --------------------------------------------------------------------------- //
/** The kinds of recommendation the agent can draft for human approval. */
export type ProposalKind = 'suppression' | 'memory' | 'tuning' | 'automation_ack' | string;

/** The lifecycle state of a drafted proposal. */
export type ProposalStatus = 'pending' | 'applying' | 'approved' | 'rejected' | string;

/**
 * One agent-drafted recommendation awaiting human approval.
 *
 * Nothing here is applied automatically: a `suppression` rule only goes live, and
 * a `memory` fact is only saved, once a human approves it. `payload` is
 * kind-specific and SOURCE-INFLUENCED (it derives from log events), so every value
 * inside it — and `rationale` — is UNTRUSTED and must render as plain text / the
 * `InlineCode` primitive (`soc/components/CodeBlock`), never as markup.
 *
 * - `kind === 'suppression'` → `payload` carries `{ field, value, reason? }` (the
 *   candidate `field == value` rule).
 * - `kind === 'memory'` → `payload` carries `{ text, category? }` (the candidate
 *   durable fact).
 * - `kind === 'tuning'` → `payload` carries a bounded threshold change or a
 *   review-only evidence/history acknowledgement. The payload explains why the
 *   proposal exists and the exact recommended operator action.
 * - `kind === 'automation_ack'` → `payload` carries the automation rule/checkpoint
 *   context. Approval records acknowledgement only and materialises nothing.
 */
export interface Proposal {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  /** Kind-specific, source-influenced payload — render its values as plain text. */
  payload: Record<string, unknown>;
  /** Why the agent drafted this (UNTRUSTED — render as plain text). */
  rationale: string;
  /** The agent's confidence in the recommendation (0..1). */
  confidence: number;
  /** The case(s) that motivated this proposal. */
  source_case_ids: string[];
  created_by: string;
  created_at: string;
  decided_by?: string | null;
  decided_at?: string | null;
  /** Durable first decision intent; retries cannot switch approve/reject. */
  decision_intent?: 'approve' | 'reject' | null;
  /** Stable append-only audit timestamp reused by a retry. */
  decision_audit_at?: string | null;
  applying_at?: string | null;
  /** Last failed materialisation/finalisation attempt, surfaced for a safe retry. */
  approval_error?: string | null;
  expires_at?: string | null;
  [key: string]: unknown;
}

/** GET /api/proposals — the approval queue listing. */
export interface ProposalsResponse {
  proposals: Proposal[];
  count: number;
}

/** Well-known fields on a `suppression` proposal's `payload` (all UNTRUSTED). */
export interface SuppressionPayload {
  field?: string;
  value?: unknown;
  reason?: string;
  [key: string]: unknown;
}

/** Well-known fields on a `memory` proposal's `payload` (all UNTRUSTED). */
export interface MemoryPayload {
  text?: string;
  category?: string;
  [key: string]: unknown;
}

/** Well-known fields on an acknowledgement-only automation proposal. */
export interface AutomationAcknowledgementPayload {
  rule_id?: string;
  requested_kind?: string;
  reason?: string;
  requested_action?: string;
  [key: string]: unknown;
}

/** Well-known fields on an evidence-grounded tuning proposal. */
export interface TuningProposalPayload {
  tuning?: true;
  action?: 'apply_change' | 'collect_evidence' | 'review_history' | string;
  reason_code?: string;
  reason?: string;
  recommended_action?: string;
  rule_id?: string;
  target?: string;
  before?: unknown;
  after?: unknown;
  analyst_samples?: number;
  observed_cases?: number;
  unconfirmed_cases?: number;
  confirmed_false_positives?: number;
  confirmed_true_positives?: number;
  evidence_basis?: string;
  record_id?: string;
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Case decision rationale (GET /api/cases/{id}/rationale).
// --------------------------------------------------------------------------- //
/** A knowledge snippet the investigator retrieved through RAG. */
export interface RationaleKnowledge {
  source: string;
  snippet: string;
  /** Retrieval score recorded for this immutable investigation run, when available. */
  score?: number | null;
  /** Durable document identity and revision used by the retriever. */
  document_id?: string;
  revision?: number | string | null;
  content_hash?: string;
  /** Exact query groups that returned this reference. */
  query_groups?: string[];
}

/** A tool invocation the investigator ran during this case. */
export interface RationaleTool {
  tool: string;
  query?: string;
  summary?: string;
}

/**
 * The procedure an investigation from before Round 14 was given (the retired playbook
 * feature) and why. Kept so old cases still explain themselves; a Round 14 run reports
 * {@link RationaleRunbook} instead and leaves this empty.
 */
export interface RationalePlaybook {
  id: string;
  version?: string;
  reason?: string;
  consulted?: boolean;
}

/**
 * Round 14 (SPEC §4.10.9): the runbook that guided the latest investigation run.
 * Selected and consulted are different facts: `id` is set only when the runbook's
 * Published guidance reached the investigator (`consulted`), while `selected_id`
 * names the runbook the matcher chose even when the run never used it (the cheap
 * router path, guidance turned off, a runbook over the guidance budget). Every string
 * is plain text (#9); a runbook never decides the case (#3).
 */
export interface RationaleRunbook {
  id: string;
  version: number | null;
  /** The runbook title when it was recorded, else empty. */
  title: string;
  /** Why it was chosen (the match explanation in words), or why no runbook guided the run. */
  reason: string;
  consulted: boolean;
  /** The matcher's choice; empty when nothing matched or on a run before Round 14. */
  selected_id: string;
  /** The guidance outcome; empty on a run before Round 14. */
  status: RunbookGuidanceStatus | '';
  /** The match tier (3 rule, 2 technique, 1 other criteria, 0 the fallback), when one matched. */
  tier: MatchExplanation['tier'] | null;
  explanation: MatchExplanation | null;
  /**
   * Round 21 (R21-RBS 8.5): the method that chose the runbook and how sure it was. Absent
   * on a run recorded before Round 21.
   */
  selection_method?: RunbookSelectionMethod;
  posture?: RunbookSelectionPosture;
}

/** One procedure selected for the latest run, kept distinct from consultation. */
export interface RationaleProcedureSelection {
  selected_id: string;
  selection_reason: string;
  consulted: boolean;
}

/** Round 14: the runbook half of the latest run's procedure provenance. */
export interface RationaleRunbookProvenance extends RationaleProcedureSelection {
  version: number | null;
  title: string;
}

/** One exact retrieval query issued by the latest investigation run. */
export interface RationaleRetrievalQueryGroup {
  group: string;
  query: string;
}

/** Append-only latest-run projection of selected and actually consulted procedures. */
export interface RationaleProcedureProvenance {
  persona: RationaleProcedureSelection;
  /** The retired playbook selection of a run before Round 14 (empty on newer runs). */
  playbook: RationaleProcedureSelection;
  /** Round 14: the runbook selection of the latest run (absent from an older server). */
  runbook?: RationaleRunbookProvenance;
  consultation_path: string;
  /** Latest-run retrieval observation; missing legacy telemetry is unavailable. */
  retrieval_status?: 'measured' | 'not_attempted' | 'unavailable';
  /** Stable machine-readable reason for a skipped or unavailable observation. */
  retrieval_reason?: string;
  retrieval_query_groups: RationaleRetrievalQueryGroup[];
  knowledge: RationaleKnowledge[];
}

/** One immutable adaptive-threshold snapshot on this case's processing path. */
export interface RationalePlatformTuning {
  record_id?: string;
  target: 'correlation_n' | 'severity_floor' | string;
  rule_id: string;
  before?: number;
  after?: number;
  applied_at?: string;
  rationale?: string;
}

/** Cached enrichment used in the decision (null when none applied). */
export interface RationaleEnrichment {
  reputation_score?: number;
  is_malicious?: boolean;
  country?: string;
  [key: string]: unknown;
}

/**
 * GET /api/cases/{id}/rationale — the explainable decision trace consumed by the
 * Cases surface (the case-detail engineer wires this; defined here as the shared
 * contract).
 */
export interface CaseRationale {
  case_id: string;
  verdict?: string;
  confidence?: number;
  status?: string;
  decision_by?: string;
  /** Selected persona retained for backward compatibility; it does not prove use. */
  persona?: string;
  /** Exact selected-vs-consulted facts from the latest procedure-provenance audit row. */
  procedure_provenance?: RationaleProcedureProvenance;
  /** The procedure of an investigation before Round 14 (legacy rows; read beside `runbook`). */
  playbook?: RationalePlaybook | null;
  /** Round 14: the runbook that guided the latest run (absent from an older server). */
  runbook?: RationaleRunbook | null;
  /** Operator memories the investigation drew on. */
  memory_used?: string[];
  knowledge?: RationaleKnowledge[];
  /** Whether tuning provenance was recorded for this investigation run. */
  platform_tuning_status?: 'recorded' | 'not_recorded' | 'unavailable';
  /** Thresholds snapshotted at investigation time; never inferred from live config. */
  platform_tuning?: RationalePlatformTuning[];
  enrichment?: RationaleEnrichment | null;
  tools?: RationaleTool[];
  reasoning?: string;
  decision_rationale?: string;
  mitre?: string[];
  evidence?: Evidence[];
  [key: string]: unknown;
}

// --------------------------------------------------------------------------- //
// Threat-context panel (F11) — GET /api/cases/{id}/threat-context.
//
// Assembled per-case, parallel-fetched + fail-open per section: a missing /
// errored section degrades to an empty list, never errors the whole panel. EVERY
// field is intel/log-derived and UNTRUSTED — render as plain text / CodeBlock,
// never as markup, and never as live links beyond a known MITRE technique URL.
// --------------------------------------------------------------------------- //
/** One IOC's reputation lookup (AbuseIPDB / VirusTotal / GeoIP-derived). */
export interface IocReputation {
  /** The indicator value (UNTRUSTED — plain text). */
  indicator: string;
  /** The kind of indicator (ip / domain / hash / url / …). */
  type?: string;
  /** 0..100 reputation/abuse score, when available. */
  reputation_score?: number;
  /** Backend wire key used by the threat-context assembler (additive alias). */
  score?: number;
  /** Whether the score crosses the configured malicious threshold. */
  is_malicious?: boolean;
  /** Country / source label (UNTRUSTED — plain text). */
  country?: string;
  /** The enrichment source that produced this (e.g. "abuseipdb"). */
  source?: string;
  /** Backend wire map of provider id → provider result. */
  sources?: Record<string, unknown>;
  [key: string]: unknown;
}

/** One MITRE ATT&CK technique resolved from the bundled corpus. */
export interface MitreTechnique {
  /** The technique id, e.g. "T1110" or "T1110.001". */
  id: string;
  /** The technique name (from the curated corpus — TRUSTED). */
  name?: string;
  /** Tactic phase labels (e.g. "credential-access"). */
  tactics?: string[];
  /** Applicable platforms. */
  platforms?: string[];
  /** Canonical MITRE ATT&CK URL for the technique. */
  url?: string;
  /** Short description (from the corpus — TRUSTED). */
  description?: string;
  [key: string]: unknown;
}

/** A related case surfaced by the threat-context assembly (Wave 5 / F6 linkage). */
export interface ThreatContextRelatedCase {
  case_id: string;
  case_number?: string;
  /** UNTRUSTED — plain text. */
  title?: string;
  verdict?: string;
  status?: string;
  disposition?: Disposition | null;
  risk_score?: number;
  created_at?: string;
  /** Why it relates (shared entity / cross-source / resolved-case match). */
  reason?: string;
  [key: string]: unknown;
}

/** Asset / entity context for the case's primary entity. */
export interface ThreatContextAsset {
  /** The entity value (UNTRUSTED — plain text). */
  entity?: string;
  entity_type?: string;
  /** Operator-recorded criticality, when known. */
  criticality?: string | number;
  /** Backend-projected network context (all source/operator-derived). */
  is_internal?: boolean;
  networks?: unknown[];
  /** Free-form KV context (UNTRUSTED values — plain text). */
  attributes?: Record<string, unknown>;
  [key: string]: unknown;
}

/** GET /api/cases/{id}/threat-context — the assembled panel (all sections fail-open). */
export interface ThreatContextPanel {
  case_id?: string;
  /** A short threat summary banner (UNTRUSTED — plain text). */
  summary?: string;
  ioc_reputation?: IocReputation[];
  mitre_techniques?: MitreTechnique[];
  related_cases?: ThreatContextRelatedCase[];
  /** Redacted persisted alert → correlation-cluster → case explanation. */
  clustering?: Record<string, unknown>;
  asset_context?: ThreatContextAsset | null;
  evidence?: Evidence[];
  generated_at?: string;
  /** Present + true when the feature is disabled in Preferences. */
  disabled?: boolean;
  [key: string]: unknown;
}

// =========================================================================== //
// Round-5 W0-F F1 — REAL backend config-type mirrors (APPENDED SECTION).
//
// Hand-mirrored EXACTLY from `backend/app/config.py` + `backend/app/models.py`
// (the source of truth). Additive + defaulted so unknown/absent fields round-trip
// unharmed. NONE of these blocks feed the deterministic `decide()` (#3): auto-close
// is the tunable policy `decide()` reads; tuning/batch/baseline/campaign/SLA/
// priority are advisory/plumbing. Every operator-authored string here (rule name,
// rule field value, dashboard/widget name, login copy) is UNTRUSTED at render →
// plain text / SVG `<text>` / CodeBlock (#9), never markup. Secrets are NEVER
// mirrored (#10). NOTE: `CorrelationRule`, `RiskWeights`, `CapsConfig`,
// `FpAutoCloseConfig` and `Branding` are already defined above; `CapsConfig`
// (`max_concurrent`) and `Branding` (`login_*`) were extended in place.
// =========================================================================== //

// ---- Auto-close policy (the field `case_manager.decide()` reads) — config.py. -- //
/**
 * Per-verdict-class auto-close thresholds (mirrors backend `VerdictAutoClose`).
 *
 * Auto-close is a normal calibration surface. The decision is enforced
 * deterministically in `engine/case_manager.decide()` against this data; the LLM
 * verdict feeds the policy, never bypasses it (#3). `enabled` gates auto-close for
 * the verdict class; the confidence/risk bars + objection window tune when.
 */
export interface VerdictAutoClose {
  enabled?: boolean;
  /** Verdict confidence must be >= this (0..1). */
  min_confidence?: number;
  /** Cluster risk must be <= this (0..100). */
  max_risk_score?: number;
  /** Reopen (objection) window in minutes before a true close. */
  objection_window_minutes?: number;
}

/**
 * Operator-configured auto-close policy, one entry per verdict class (mirrors
 * backend `AutoClosePolicy`). Conservative defaults: FALSE_POSITIVE may auto-close
 * above a bar; TRUE_POSITIVE auto-close is OFF by default (explicit opt-in);
 * NEEDS_HUMAN NEVER auto-closes — enforced in code regardless of this value.
 * This is the field `Preferences.auto_close` that `decide()` acts on.
 */
export interface AutoClosePolicy {
  false_positive?: VerdictAutoClose;
  true_positive?: VerdictAutoClose;
  /** Code-enforced never-auto-close; the toggle is effectively locked OFF. */
  needs_human?: VerdictAutoClose;
}

// ---- Detection rule catalog + correlation (config.py). ---------------------- //
/**
 * The full set of entity types the backend correlates / groups on (mirrors backend
 * `EntityType`). The classic per-rule ladder is ip/user/host/rule; `file_hash`/
 * `domain` are extra keys the opt-in cross-source pass may group on.
 */
export type EntityTypeFull = 'ip' | 'user' | 'host' | 'file_hash' | 'domain' | 'rule';

/** Per-rule correlation mode (mirrors backend `CorrelationMode`). */
export type CorrelationMode = 'every' | 'threshold' | 'never';

/**
 * A single field predicate that classifies a raw log into a detection rule
 * (mirrors backend `RuleMatch`). `field` is a dotted path; `op` selects the test.
 * `field`/`value` are operator-authored + LOG-adjacent → render as plain text (#9).
 */
export interface RuleMatch {
  field: string;
  op: 'equals' | 'prefix' | 'tag' | 'exists' | string;
  value?: string | null;
}

/**
 * Optional per-detection-rule schedule metadata (mirrors backend `RuleSchedule`;
 * G6 R5 "Schedule" tab). ADVISORY ONLY — the poller's durable per-feed cursor owns
 * cadence today; these persist the operator's intent + round-trip losslessly. Never
 * feeds `decide()` (#3). Snake_case wire keys (the FE `ScheduleForm` uses camelCase;
 * the rules adapter maps `intervalSeconds` ⇄ `interval_seconds`).
 */
export interface RuleSchedule {
  interval_seconds?: number | null;
  lookback_seconds?: number | null;
}

/**
 * Optional per-detection-rule alert-storm suppression metadata (mirrors backend
 * `RuleSuppression`; G6 R5). ADVISORY/STORAGE ONLY — persists the operator's intent so
 * the Suppression editor round-trips; the engine does NOT silently DROP events from this
 * per-rule block (any real DROP stays a HITL Proposal via `Preferences.suppression_rules`,
 * #3/#4-safe). `by` fields are operator/log-adjacent → render as plain text (#9).
 */
export interface RuleSuppression {
  by?: string[];
  scope?: 'per_run' | 'per_window' | string;
  window_seconds?: number | null;
  missing_field?: 'suppress' | 'keep' | string;
}

/**
 * A config-driven, pre-baked-but-editable detection rule (mirrors backend
 * `RuleDefinition`). Rules classify an event via `match`, may carry a `correlation`
 * override + per-role `model_override`, and are evaluated in ascending `priority`
 * (then list order). `model_override` never echoes a key (#10); its values are
 * `ModelConfig` selections only. `name`/`description` are operator text → plain (#9).
 * `mitre`/`schedule`/`suppression` are ADDITIVE, defaulted G6-editor metadata (advisory
 * only — none feeds `decide()`, #3): `mitre` maps the rule to ATT&CK technique ids
 * (coverage heatmap), `schedule`/`suppression` persist the operator's cadence/storm
 * intent. `mitre` values are operator/log-adjacent → render as plain text (#9).
 */
export interface RuleDefinition {
  name: string;
  enabled?: boolean;
  description?: string;
  match: RuleMatch;
  correlation?: CorrelationRule | null;
  /** Per-role model overrides for this rule (role → selection). Never carries a key. */
  model_override?: Record<string, ModelConfig>;
  priority?: number;
  /** ATT&CK technique ids this rule maps to (advisory; coverage heatmap). */
  mitre?: string[];
  schedule?: RuleSchedule | null;
  suppression?: RuleSuppression | null;
}

// NOTE: `CorrelationRule` is defined earlier in this file (Preferences section).
// Its `group_by` there enumerates ip/user/host; the backend `EntityType` superset
// (`EntityTypeFull`) additionally permits file_hash/domain/rule — the backend
// validates, so wider strings round-trip. `Preferences.correlation_rules` is a
// `Record<string, CorrelationRule>` (rule name → override); `Preferences.rule_catalog`
// is a `RuleDefinition[]`; both are additive + defaulted (see the additions below).

// ---- Asset criticality (CIDR + exact-value) — config.py. -------------------- //
/**
 * An internal-asset network (mirrors backend `AssetNetwork`): every IP inside
 * `cidr` inherits `criticality` (0..100) in the deterministic risk score's
 * asset-criticality component (max wins; falls back to the exact-value map). `cidr`
 * is operator-authored → render as plain text (#9).
 */
export interface AssetNetwork {
  cidr: string;
  /** 0..100 criticality every IP in the CIDR inherits. */
  criticality?: number;
}

/**
 * The exact-value asset criticality map (mirrors backend
 * `Preferences.asset_criticality`): entity value → 0..100 criticality. Higher
 * precedence than the CIDR-derived value only where an exact match exists.
 */
export type AssetCriticalityMap = Record<string, number>;

// ---- SLA policy (Round-3; advisory) — config.py. ---------------------------- //
/**
 * One SLA tier's response + resolution targets in minutes (mirrors backend
 * `SlaTarget`). Advisory only — surfaces at-risk/breached badges + MTTR reporting,
 * never gates the deterministic decision (#3).
 */
export interface SlaTarget {
  response_minutes?: number;
  resolve_minutes?: number;
}

/**
 * Per-priority SLA response/resolution policy (mirrors backend `SlaPolicy`).
 * Default OFF so today's behaviour is unchanged; `targets` is keyed by priority
 * level (P1..P4). Advisory (#3). `timezone` is a plain IANA id.
 */
export interface SlaPolicy {
  enabled?: boolean;
  /** Priority level (e.g. "P1") → its SLA targets. */
  targets?: Record<string, SlaTarget>;
  /** When true the SLA clock runs only during business hours (default 24x7). */
  business_hours_only?: boolean;
  timezone?: string;
}

// ---- Priority matrix (Round-3 ITIL; advisory) — config.py. ------------------ //
/**
 * Impact × Urgency → Priority (P1..P4) mapping (mirrors backend `PriorityMatrix`,
 * ITIL-style). Default OFF. Advisory: a later wave derives `Case.priority_level`
 * from `impact_band` × `urgency_band` via this matrix; it NEVER changes the verdict
 * or the deterministic decision (#3). `levels` are the band labels (high → low);
 * `matrix` maps `"{impact}/{urgency}"` → a P-level.
 */
export interface PriorityMatrix {
  enabled?: boolean;
  /** Band labels high → low (drives the grid render). */
  levels?: string[];
  /** Fallback P-level for any unmapped impact/urgency pair. */
  default_priority?: string;
  /** `"{impact}/{urgency}"` → P-level. */
  matrix?: Record<string, string>;
}

// ---- Round-4 config blocks (all default OFF/safe; ADVISORY — never feed #3). - //
/**
 * Nightly threshold auto-TUNING policy (mirrors backend `ThresholdTuningConfig`,
 * all 8 fields). Default OFF. When enabled a later wave observes per-rule FP rates
 * and PROPOSES bounded threshold adjustments (never applies them silently — the
 * decision stays deterministic, #3).
 */
export interface ThresholdTuningConfig {
  enabled?: boolean;
  /** Minimum observations before a suggestion is considered. */
  min_samples?: number;
  /** Caps how far a correlation `n` may move per cadence. */
  max_n_step?: number;
  /** Target false-positive rate (0..1). */
  fp_rate_target?: number;
  /** Z-score for the Wilson confidence interval on the observed FP rate. */
  wilson_z?: number;
  /** EWMA smoothing factor for the running FP-rate estimate (0..1). */
  ewma_alpha?: number;
  /** When the tuner runs. */
  cadence?: 'hourly' | 'nightly' | 'weekly' | 'manual' | string;
  /** Evaluate a suggestion against recent data before it can apply (default ON). */
  shadow_eval?: boolean;
}

/**
 * Discounted-inference policy (mirrors backend `BatchConfig`). Compatible live
 * OpenAI alert investigations prefer Flex by default; the separate async Batch
 * queue remains opt-in for low-urgency work. The ledger records the tier actually
 * used, and deterministic case authority is unchanged.
 */
export interface BatchConfig {
  enabled?: boolean;
  /** OCSF severity_id (1-6) at/below which a candidate is batch-eligible; 3 == medium. */
  severity_floor?: number;
  /** Providers whose batch APIs may be used. */
  providers?: string[];
  /** Legacy compatibility field; ignored. Live Flex uses prefer_discounted_alerts. */
  flex?: boolean;
  /** Prefer live discounted processing for compatible case/alert inference. */
  prefer_discounted_alerts?: boolean;
  /** Retry at standard service when discounted live capacity is unavailable. */
  fallback_to_standard?: boolean;
}

/**
 * Anomaly-detection BASELINE policy (mirrors backend `BaselineConfig`). Default
 * ON. It warms per-series streaming sketches and flags
 * modified-z-score deviations as ANOMALY candidates (advisory — never feeds #3).
 */
export interface BaselineConfig {
  enabled?: boolean;
  /** EWMA decay half-life in days. */
  half_life_days?: number;
  /** `warmup_multiplier` × `min_samples` guards a cold series. */
  warmup_multiplier?: number;
  /** The modified-z deviation bar. */
  modified_z_threshold?: number;
  /** Bounds the quantile (t-digest) sketch size. */
  tdigest_compression?: number;
  /** How observations are bucketed for seasonality. */
  seasonality?: 'none' | 'hour_of_day' | 'hour_of_week' | 'day_of_week' | string;
}

/**
 * Cross-case CAMPAIGN-clustering policy (mirrors backend `CampaignConfig`). Default
 * OFF. When enabled a later wave groups related cases (shared entities / overlapping
 * MITRE) into a running `Campaign` for the UI (advisory — never force-merges cases
 * or feeds #3). `cadence` is how often the clustering pass runs.
 */
export interface CampaignConfig {
  enabled?: boolean;
  cadence?: 'hourly' | 'daily' | 'weekly' | 'manual' | string;
}

/**
 * LLM cost-budget ceiling (mirrors backend `BudgetConfig`, Round-3 cost governance).
 * Default OFF so today's behaviour is byte-identical. When enabled the rolling spend
 * (from the usage/cost ledger) is compared against the ceilings; a budget block
 * affects whether an investigation RUNS — it never alters a case that DID run (#3).
 */
export interface BudgetConfig {
  enabled?: boolean;
  daily_usd?: number | null;
  monthly_usd?: number | null;
  /** Warn at this fraction of a ceiling (0..1). */
  soft_warn_pct?: number;
  /**
   * Round 19 (EVR): the share of each ceiling that investigations of event clusters may
   * use (0..1, default 0.6). 1 turns the share off.
   */
  events_share?: number;
  /** Whether crossing a ceiling merely warns or BLOCKS further LLM spend. */
  on_exceed?: 'warn' | 'block' | string;
}

/**
 * Round 19 (EVR, SPEC 4.12): `GET /api/budget/status` `events_share`, the events share of
 * the AI budget now. `reached` reaches every caller; the amounts are `null` without
 * `cost:view`. `reached_at` is the newest `routing.events_share_reached` row of the UTC day.
 */
export interface EventsShareStatus {
  share: number;
  applies: boolean;
  reached: boolean;
  /** `off` (budget off), `share_off` (share 1.0), `no_ceiling`, `warn_mode`, `applies`. */
  reason: 'off' | 'share_off' | 'no_ceiling' | 'warn_mode' | 'applies' | string;
  window: 'daily' | 'monthly' | null;
  limit_usd: number | null;
  monthly_limit_usd: number | null;
  reached_at: string | null;
}

/**
 * Round 19 (EVR): `Preferences.events_routing` (mirrors backend `EventsRoutingConfig`).
 * Routing only: never read by the close or escalate decision.
 */
export interface EventsRoutingConfig {
  /** `signal`: an event cluster goes to an investigation on a signal; `volume`: the routing score gate. */
  mode?: 'signal' | 'volume';
  severity_signal?: 'high' | 'critical' | 'off';
  mitre_rule_signal?: boolean;
  /** 1 to 100, default 70. */
  asset_criticality_min?: number;
  /** 0 to 168 hours, default 24. */
  asset_cooldown_hours?: number;
  /** 30 to 3600 seconds, default 120. */
  attach_save_seconds?: number;
  /** Set by the upgrade; cleared when an admin saves `mode`. */
  changed_on_upgrade?: boolean;
}

/**
 * Preferences.customization — ORG-level pervasive-customization defaults (mirrors
 * backend `CustomizationConfig`). The ORG side of the two-store model, merged
 * ORG ← USER by the cascade resolver. Superset of {@link OrgCustomization} the
 * `/api/prefs/org` route projects; every free-text label is plain data (#9).
 */
export interface CustomizationConfig {
  terminology?: Terminology;
  default_saved_views?: SavedView[];
  default_theme?: ThemeMode;
  default_pinned_view_ids?: string[];
  /** Per-role immutable default dashboards (G7 custom dashboards). */
  default_dashboards?: Record<string, DashboardLayout>;
  [key: string]: unknown;
}

// ---- Custom dashboards (G7) — mirrors backend `UserPrefs.dashboards` +
// `DashboardLayout`/`DashboardWidget` (`models.py` / `stores/dashboards.py`). The
// `react-grid-layout` item shape `{i,x,y,w,h,minW,minH,static}` IS the persistence
// schema. `schema_version` present from day one (zero-migration KV store). Widget
// TYPE is server-allowlisted on PUT; `title`/`name` are UNTRUSTED → plain text/SVG
// (#9), never `dangerouslySetInnerHTML`. Layout is ADVISORY, never feeds #3. ------ //
/**
 * One widget placed on a custom dashboard (mirrors backend `DashboardWidget` —
 * `models.py:648`). The grid geometry `{x,y,w,h,minW,minH,static}` doubles as the
 * react-grid-layout item shape.
 *
 * WIRE CONTRACT (the source of truth is the backend): the stable id is **`i`** and the
 * declarative config bag is **`options`** — these are what every route reads/writes
 * verbatim (`routes_dashboards.py`). Serialize a widget through
 * `layout-utils.normalizeWidget()` (the mandatory serialization boundary) before it
 * crosses the wire so it always carries a concrete `i`/`options`.
 *
 * `id`/`config` are LEGACY registry-side aliases (`registry.ts` `buildDefaultWidgets` /
 * `reconcileWidgets` produce `id`); `layout-utils.widgetId()` / `widgetOptions()` read
 * EITHER, and `normalizeWidget()` upgrades the registry shape to the wire `i`/`options`.
 * Prefer `i`/`options` in NEW code — a widget written with only `id`/`config` and sent
 * WITHOUT `normalizeWidget` would be silently re-keyed by the backend (fresh `i`, dropped
 * config). `type` is a `WidgetType` from the widget registry (server-allowlisted on PUT).
 */
export interface DashboardWidget {
  /** Stable per-widget id AND the react-grid-layout `i` — the WIRE key (preferred). */
  i?: string;
  /**
   * LEGACY registry-side id alias (`registry.ts` writes this). Read via
   * `layout-utils.widgetId()`; upgraded to `i` by `normalizeWidget()`. Prefer `i`.
   */
  id?: string;
  /** Widget kind — a key from the widget registry (server-allowlisted). */
  type: string;
  /** Grid position + size (react-grid-layout units). */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Minimum grid width/height the widget may be resized to. */
  minW?: number;
  minH?: number;
  /** When true the widget is pinned (not draggable/resizable). */
  static?: boolean;
  /**
   * Declarative per-widget options bag (title, time-range, metric key, …) — the WIRE
   * key (preferred). Values are operator-authored → render plain text / SVG `<text>`
   * (#9), never markup.
   */
  options?: Record<string, unknown>;
  /**
   * LEGACY registry-side alias of `options`. Read via `layout-utils.widgetOptions()`;
   * upgraded to `options` by `normalizeWidget()`. Prefer `options`.
   */
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * One saved custom dashboard (mirrors backend `DashboardLayout`). Persisted per-user
 * in the `DashboardStore` (KV, zero-migration) and surfaced under
 * `UserPrefs.dashboards` (`Record<dashboardId, DashboardLayout>`). `name` is
 * operator-authored + allowlist-validated → render as plain text (#9). Layout is
 * advisory presentation only (never feeds the deterministic decision, #3).
 */
export interface DashboardLayout {
  /** Stable dashboard id (the map key under `UserPrefs.dashboards`). */
  id: string;
  /** Operator-facing dashboard name (UNTRUSTED — plain text, allowlist-validated). */
  name: string;
  /** Grid column count (mirrors backend `DashboardLayout.columns`, default 12). */
  columns?: number;
  /** The widgets placed on this dashboard (their geometry is the RGL layout). */
  widgets?: DashboardWidget[];
  /**
   * Optional per-breakpoint override map (RGL responsive layouts), keyed by
   * breakpoint name (lg/md/sm/xs/xxs) → widget placements. Mirrors the backend
   * `DashboardLayout.layouts` field + its sanitizer. Absent/empty → the single
   * `widgets` layout is authoritative (the current builder emits only `widgets`).
   */
  layouts?: Record<string, DashboardWidget[]>;
  /** Store schema version (present from day one for zero-migration evolution). */
  schema_version?: number;
  created_at?: string;
  updated_at?: string;
  /**
   * Round 14 (SPEC §4.4.1): the window the board's time-range picker starts on.
   * Absent or null means the client default `now-24h`.
   */
  default_window?: 'now-24h' | 'now-7d' | 'now-30d' | 'now-90d' | null;
  /**
   * Round 14: the built-in board this one was copied from (for example
   * `builtin:soc-operations`), shown as "Copied from SOC operations". Plain data.
   */
  derived_from?: string | null;
  [key: string]: unknown;
}

// ---- Additive Preferences fields (documented; the loose index signature on
// `Preferences` already lets them round-trip). Declaration-merged onto the existing
// `Preferences` interface above so a surface reading these is typed. -------------- //
/**
 * Additive `Preferences` fields mirrored from `config.py` in Round-5 W0-F F1.
 * Declaration-merges onto the `Preferences` interface defined earlier; all optional
 * + defaulted (an absent block uses the backend default). Wire keys are byte-
 * identical to `config.py`.
 */
export interface Preferences {
  /** The auto-close policy `decide()` reads (per-verdict-class thresholds). */
  auto_close?: AutoClosePolicy;
  /** Config-driven detection rules (empty preserves single-`rule_field` behaviour). */
  rule_catalog?: RuleDefinition[];
  /** Which seed version produced the built-in rules (no-op reseed guard). */
  rule_catalog_seed_version?: number;
  /** Per-rule model selection, keyed by rule name. Never carries a secret key (#10). */
  rule_model_override?: Record<string, ModelConfig>;
  /** Per-rule correlation overrides (rule name → correlation rule). */
  correlation_rules?: Record<string, CorrelationRule>;
  /** Exact-value asset criticality map (entity value → 0..100). */
  asset_criticality?: AssetCriticalityMap;
  /** CIDR-based internal-asset criticality networks. */
  asset_networks?: AssetNetwork[];
  /** Operator field==value suppression rules (matching events are dropped). */
  suppression_rules?: SuppressionRuleConfig[];
  analyst_rule_policies?: AnalystRulePolicyConfig[];
  precedent?: PrecedentConfig;
  /** Per-priority SLA response/resolution policy (advisory, #3-safe). */
  sla?: SlaPolicy;
  /** Impact × Urgency → Priority matrix (advisory, #3-safe). */
  priority_matrix?: PriorityMatrix;
  /** LLM cost-budget ceiling (governs whether an investigation runs, #3-safe). */
  budget?: BudgetConfig;
  /** Nightly threshold auto-tuning policy (Round-4; default OFF). */
  threshold_tuning?: ThresholdTuningConfig;
  /** Batch-inference cost policy (Round-4; default OFF). */
  batch?: BatchConfig;
  /** Anomaly-detection baseline policy (Round-4; default OFF). */
  baseline?: BaselineConfig;
  /** Cross-case campaign-clustering policy (Round-4; default OFF). */
  campaign?: CampaignConfig;
  /** ORG-level pervasive-customization defaults (terminology / views / dashboards). */
  customization?: CustomizationConfig;
  /** Round 15 (SPEC D3.4): the Team activity page switch. */
  team_activity?: TeamActivityConfig;
  /** Round 15 (SPEC D6.2): the random auto-close review sample. */
  auto_close_review?: AutoCloseReviewConfig;
  /** Round 20 (HUNT): the daily event review's plan, saved only through the Hunts page. */
  hunting?: HuntingConfig;
}

/** `Preferences.team_activity` (Round 15 SPEC D3.4). Repaired on load, never rejected. */
export interface TeamActivityConfig {
  /** Show the Team activity page (default true). */
  enabled: boolean;
}

/**
 * `Preferences.auto_close_review` (Round 15 SPEC D6.2). Repaired on load; a settings
 * write out of range answers 422. Never read by `decide()` (#3).
 */
export interface AutoCloseReviewConfig {
  /** Send a small random sample of automatic closes to a person (default true). */
  enabled: boolean;
  /** Share of automatic closes picked, 0 to 0.5 (default 0.05). */
  sample_rate: number;
  /** Most cases picked a day, 0 to 200 (default 10). */
  daily_cap: number;
  /** Most cases of one rule picked a day, 1 to 50 (default 3). */
  per_rule_daily_cap: number;
  /** Days a pick waits before it shows as expired, 1 to 30 (default 7). */
  expiry_days: number;
}

/**
 * An operator field==value suppression rule (mirrors backend `SuppressionRule`).
 * Matching events are DROPPED (not investigated). All fields beyond field/value/
 * reason are additive provenance for agent-PROPOSED rules. `field`/`value`/`reason`/
 * `rationale` are operator/agent text → render as plain text (#9).
 */
/**
 * An operator's explicit, audited, revocable declaration that a detection is benign in
 * THIS estate. Matching clusters close deterministically with no LLM call, as
 * `decision_by='analyst_policy'`. Unlike `SuppressionRuleConfig` (a field==value event
 * DROP) the case stays visible, audited and reopenable.
 */
/** `Preferences.precedent.promotion` — the analyst-precedent promotion opt-in. */
export interface PrecedentPromotionConfig {
  enabled?: boolean;
  min_confirmed?: number;
  min_similarity?: number;
  max_conflicting?: number;
  [key: string]: unknown;
}

/** `Preferences.precedent.window` — how the bounded projection window is filled. */
export interface PrecedentWindowConfig {
  size?: number;
  /** DEPRECATED alias, now the master switch for window fairness (axes + cap). */
  stratify_by_rule?: boolean;
  /** Ordered projection METADATA KEYS to round-robin over, e.g. rule identity then outcome. */
  stratify_by?: string[];
  /** Largest share of the window one operator transaction may occupy. Soft + deferred. */
  max_transaction_fraction?: number;
  [key: string]: unknown;
}

/** `Preferences.precedent` — promotion, window fairness and futility reporting. */
export interface PrecedentConfig {
  promotion?: PrecedentPromotionConfig;
  window?: PrecedentWindowConfig;
  futility?: Record<string, unknown>;
  distribution_ttl_seconds?: number;
  [key: string]: unknown;
}

export interface AnalystRulePolicyConfig {
  id: string;
  rule_id: string;
  reason?: string;
  /** Optional scope: when set, the declaration applies only to that source instance. */
  source_id?: string | null;
  enabled?: boolean;
  /** Optional risk ceiling — above it the case is investigated instead of closed. */
  max_risk_score?: number | null;
  created_by?: string;
  created_at?: string;
  expires_at?: string | null;
  /** Derived server-side: enabled AND not expired. */
  live?: boolean;
  [key: string]: unknown;
}

export interface SuppressionRuleConfig {
  field: string;
  value: string;
  reason?: string;
  /** Proposer's justified confidence (0..1); 1.0 for operator-authored. */
  confidence?: number;
  /** Why the rule exists (UNTRUSTED for agent-drafted — plain text). */
  rationale?: string;
  /** The closed case(s) that motivated an agent-drafted rule. */
  source_case_ids?: string[];
  /** "agent" when proposer-drafted, else the operator. */
  created_by?: string;
  /** Auto-expiry (ISO) so an agent rule self-retires; null/absent = never. */
  expires_at?: string | null;
  /** Operator off-switch without deleting the rule. */
  enabled?: boolean;
  [key: string]: unknown;
}

// ---- Custom dashboards on the per-user prefs bucket (G7). -------------------- //
/**
 * Additive `UserPrefs` field mirrored from backend `UserPrefs.dashboards`
 * (`models.py`). Declaration-merges onto the `UserPrefs` interface defined earlier.
 * Per-user saved custom dashboards, keyed by dashboard id (mirrors `saved_views`).
 * Defaulted `{}`; zero-migration KV persistence via the `DashboardStore`.
 */
export interface UserPrefs {
  /** Per-user saved custom dashboards (dashboard id → layout). */
  dashboards?: Record<string, DashboardLayout>;
}

// --------------------------------------------------------------------------- //
// Round 16 contracts (SPEC §4.3 WP01), mirrored from `backend/app/models.py`.
// Type-only: zero runtime bytes. Every string a case, source or person controls is
// rendered as a text node (#9).
// --------------------------------------------------------------------------- //

/** How the velocity factor was found: `rate`, or 0 below 3 events. */
export type RiskVelocityRule = 'below_min_events' | 'rate';
/** Where the reputation input came from. */
export type RiskReputationSource = 'enrichment' | 'not_ip_entity' | 'enrichment_off' | 'not_looked_up';
/** How the asset policy matched the entity (the matched range is never stored). */
export type RiskAssetMatch = 'network' | 'exact' | 'none';

/** The five risk weights in force when a score was computed. */
export interface RiskWeightsSnapshot {
  volume: number;
  velocity: number;
  reputation: number;
  diversity: number;
  asset_criticality: number;
}

/** The reference points at which a factor reaches full score. */
export interface RiskReferences {
  volume: number;
  velocity: number;
  diversity: number;
}

/**
 * What one risk score was computed from (backend `RiskInputs`, recorded beside
 * `compute_risk`). `rule_values` are source-controlled strings (at most 50, each at
 * most 256 characters); `rule_type_count` is the count the diversity factor used.
 */
export interface RiskInputs {
  event_count: number;
  span_seconds: number;
  effective_window_seconds: number;
  rate_per_minute: number | null;
  velocity_rule: RiskVelocityRule;
  rule_values: string[];
  rule_type_count: number;
  reputation_input: number;
  reputation_source: RiskReputationSource;
  asset_value: number;
  asset_match: RiskAssetMatch;
  weights: RiskWeightsSnapshot;
  total_weight: number;
  zero_weight_fallback: boolean;
  refs: RiskReferences;
  scored_at: string;
  inputs_version: number;
}

/**
 * A case's stored risk factors (each rounded to 2 decimals) and total. `inputs` is
 * absent on every score computed before the inputs were recorded ("not recorded").
 */
export interface RiskBreakdown {
  volume?: number;
  velocity?: number;
  reputation?: number;
  diversity?: number;
  asset_criticality?: number;
  total?: number;
  inputs?: RiskInputs | null;
}

/** Additive `Case` field mirrored from backend `Case.risk_breakdown`. */
export interface Case {
  risk_breakdown?: RiskBreakdown | null;
}

export type InvestigationState = 'queued' | 'running' | 'finished';
export type InvestigationPhase = 'queued' | 'triage' | 'specialist' | 'evidence' | 'verdict' | 'decision';
export type InvestigationTrigger = 'automatic' | 'manual' | 'job' | 'drain' | 'detection';
export type InvestigationOutcome =
  | 'decided'
  | 'routed_to_person'
  | 'closed_by_policy'
  | 'unchanged'
  | 'cancelled'
  | 'failed';

/**
 * One AI investigation run (backend `InvestigationView`). Ids, enums, ISO timestamps and
 * integers only. `requested_by_you` and `requested_by` come only from the caller-scoped
 * route; `requested_by` only for a holder of `users:manage`.
 */
export interface InvestigationView {
  run_id: string;
  case_id: string | null;
  state: InvestigationState;
  phase: InvestigationPhase;
  trigger: InvestigationTrigger;
  queued_at: string;
  started_at: string | null;
  deadline_at: string | null;
  time_cap_seconds: number;
  finished_at: string | null;
  outcome: InvestigationOutcome | null;
  status_after: string | null;
  verdict_after: string | null;
  requested_by_you?: boolean;
  requested_by?: string | null;
}

/** The investigation gate's use. */
export interface InvestigationSlots {
  in_use: number;
  cap: number;
}

/** `GET /api/investigations/active` (memory only; another replica's runs are not seen). */
export interface InvestigationsActive {
  items: InvestigationView[];
  recent: InvestigationView[];
  new_runs: number;
  slots: InvestigationSlots;
  process_local: boolean;
  generated_at: string;
}

/** The `case.investigation` SSE frame: a view without the viewer fields, plus two counts. */
export type InvestigationFrame = Omit<InvestigationView, 'requested_by_you' | 'requested_by'> & {
  active: number;
  new_runs: number;
};

/** How a trace span's cost and latency were found. */
export type TraceSpanCostBasis = 'exact' | 'split';

/**
 * The bounded audit record behind one trace span (backend `TraceSpanDetail`). The texts
 * can carry fenced UNTRUSTED log data: render them in `CodeBlock` or as text (#9).
 */
export interface TraceSpanDetail {
  tool_input: unknown;
  query_text: string | null;
  tool_output_summary: string | null;
  prompt_excerpt: string | null;
  result_summary: string | null;
  outcome: string | null;
  run_id: string | null;
  app_version: string | null;
  build_sha: string | null;
  truncated: boolean;
}

/** Where a ledger row's rates came from. */
export type UsagePriceBasis = 'catalog' | 'overlay' | 'custom' | 'mock' | 'demo_simulated';

/** One ledger row of a case (backend `UsageDoc`); the rate fields are absent on older rows. */
export interface CaseUsageRow {
  app_version?: string | null;
  build_sha?: string | null;
  ts: string;
  surface: string;
  case_id?: string | null;
  role: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost: number;
  currency: string;
  latency_ms: number;
  outcome: string;
  pricing_source: string;
  cache_read_tokens: number;
  cache_write_tokens: number;
  batch: boolean;
  processing_tier: string;
  idempotency_key?: string | null;
  failure_class: string;
  attempts: number;
  usage_estimated: boolean;
  input_rate_per_million?: number | null;
  output_rate_per_million?: number | null;
  cache_read_rate_per_million?: number | null;
  cache_write_rate_per_million?: number | null;
  cache_write_ttl?: string | null;
  price_basis?: UsagePriceBasis | string | null;
}

/** A case's ledger spend split as the Console shows it. */
export interface CaseUsageTotals {
  pipeline: number;
  chat: number;
  /** Runbook AI help (surface `runbook`); absent from a server before it was split out. */
  runbook?: number;
  other: number;
}

/** `GET /api/cases/{case_id}/usage` (served only with `cost:view`). */
export interface CaseUsagePage {
  case_id: string;
  rows: CaseUsageRow[];
  returned: number;
  rows_total: number | null;
  truncated: boolean;
  totals: CaseUsageTotals;
  token_cost: number | null;
  reconciles: boolean | null;
}

export type CaseEventsUnavailableReason = 'aged_out' | 'push_source_not_retrievable' | 'source_unavailable';

/**
 * One raw record behind a case: the `/api/logs` row contract plus where it came from and
 * which findings cite it. Every value is source-controlled UNTRUSTED data (#9).
 */
export interface CaseEventRow {
  id: string;
  ts: string;
  source_ip?: string | null;
  user?: string | null;
  host?: string | null;
  rule?: string | null;
  severity?: unknown;
  message?: string | null;
  _raw?: Record<string, unknown>;
  index?: string | null;
  source_id?: string | null;
  in_evidence?: number[];
  [key: string]: unknown;
}

/** `GET /api/cases/{case_id}/events`. */
export interface CaseEventsPage {
  case_id: string;
  available: boolean;
  reason: CaseEventsUnavailableReason | null;
  returned: number;
  expected: number;
  /** Round 19 (EVR): every member event the case attached (the lists keep the newest 1,000). */
  member_total?: number;
  truncated: boolean;
  limit: number;
  next_cursor: string | null;
  rows: CaseEventRow[];
}

/** How a related case relates to the open one (Round 18; our own tokens, never case data). */
export type TriageRelationship = 'correlated' | 'same_entity' | 'same_rule';

/**
 * Round 18 (the visual case Summary): one entry of the triage read's `related`
 * (`GET /api/cases/{id}/triage`, `routes_triage._related_cases`). At most five, from the
 * case store only: the cases correlation linked to this one first, then cases with the
 * same entity, newest first. `title` is case data: render it as a text node (#9).
 */
export interface TriageRelatedCase {
  case_id: string;
  case_number: string;
  title: string;
  /** The AI verdict token (`TRUE_POSITIVE`, ...) or null. */
  verdict: string | null;
  /** The status token (`escalated`, `closed`, ...) or null. */
  status: string | null;
  created_at: string | null;
  relationship: TriageRelationship[];
}

/**
 * The What's new keys of `UserPrefs.misc` (normalised on load by the backend):
 * `whats_new_seen` is the newest release-notes update id seen, `whats_new_auto` the
 * "Show What's new after updates" switch (absent means on).
 */
export interface WhatsNewPrefsMisc {
  whats_new_seen?: string;
  whats_new_auto?: boolean;
}

/**
 * Round 21 (TOUR): the guided tour keys of `UserPrefs.misc` (normalised on load by the backend):
 * `tours_seen` the tours finished (`<tour>.<version>`), `tours_offer` the one-time offer
 * (`<tour>:<times left>`), `tours_auto` the "Offer guided tours" switch (absent means on).
 */
export interface TourPrefsMisc {
  tours_seen?: string[];
  tours_offer?: string | null;
  tours_auto?: boolean;
}

// --------------------------------------------------------------------------- //
// Round 14 contracts, re-exported (type-only: zero runtime bytes). New code may
// import them from here or from their own module; both name the same declarations.
// --------------------------------------------------------------------------- //
export type * from './types-audit';
export type * from './types-dashboards';
export type * from './types-rules';
export type * from './types-runbooks';
