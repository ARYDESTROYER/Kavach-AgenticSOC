/**
 * settings-sections-meta, the COMPONENT-FREE half of the Settings section registry
 * (Round-5 Coupling-A).
 *
 * `settings-sections.ts` is the single source of truth for the Settings page, but it
 * necessarily imports every heavy section renderer component (BrandingEditor,
 * RolesInner, DangerZone, the embedded Account/Sessions/Users bodies, …). Two EAGER
 * consumers only need the section *metadata* + the search/jump helpers, never a
 * renderer:
 *   - `components/CommandPalette.tsx` (mounted in the always-on AppShell) → the Cmd-K
 *     "jump to a setting" search (`searchJumpTargets`), and
 *   - `pages/settings-dirty.ts` → the per-section dirty map (`SECTION_KEYS`).
 *
 * Because both were importing them from `settings-sections.ts`, the whole Settings
 * component tree (~195 kB) was being pulled into the FIRST-PAINT entry chunk via the
 * eager CommandPalette. This module carries the metadata + helpers with **zero
 * component imports**, so those eager consumers pay nothing for the Settings renderers.
 * `settings-sections.ts` re-exports everything here unchanged (back-compat) and layers
 * the `Component` renderers on top.
 *
 * Security: pure operator-facing metadata + search helpers; no secrets, no network, no
 * rendering.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Archive,
  Bell,
  BookOpenCheck,
  Brush,
  Database,
  DatabaseBackup,
  FileText,
  FlaskConical,
  Globe,
  GitBranch,
  Hash,
  KeyRound,
  ListChecks,
  ListTree,
  MessageSquare,
  MonitorSmartphone,
  Network,
  Percent,
  Palette,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Trash2,
  UserCircle2,
  Users as UsersIcon,
  Workflow,
  Zap,
} from 'lucide-react';

/* -------------------------------------------------------------- perms/groups */

/** A permission requirement (`resource:action`) gating a section. */
export interface SectionPerm {
  resource: string;
  action: string;
}

/*
 * The two grants most sections share. This module ships in the first-paint entry chunk
 * (the always-on command palette imports it), and a repeated object literal costs its
 * full text every time it appears in minified output, so the sections reference one
 * frozen object each instead of restating `{ resource, action }`.
 */
const SETTINGS_MANAGE: SectionPerm = Object.freeze({ resource: 'settings', action: 'manage' });
/** Round 20 (HEALTH-D1): Health is readable by every role that may read Settings. */
const SETTINGS_READ: SectionPerm = Object.freeze({ resource: 'settings', action: 'read' });
const USERS_MANAGE: SectionPerm = Object.freeze({ resource: 'users', action: 'manage' });

/**
 * The FIVE top-level Settings groups (Round-5 Sett-B IA regroup, 6 → 5). This is the
 * single highest-leverage IA change (RESEARCH_SETTINGS_IA §3.1): the old six groups
 * (`My account` · `Configuration` · `Triage logic` · `Integrations & context` ·
 * `Administration` · `Experimental`) collapse to five, with **Security promoted to its
 * own top-level group** (`security_access`) and `Roles` split out of Users.
 *
 * Only the group ids/labels + each section's `group` + display `title` change here,
 * every section `id` stays STABLE (deep-linked via `#/settings?s=<id>`). The router
 * (Sett-B redirect map) aliases the old standalone routes onto these sections.
 */
export type SectionGroupId =
  | 'account'
  | 'general'
  | 'integrations'
  | 'security_access'
  | 'organization';

export const SECTION_GROUP_ORDER: { id: SectionGroupId; label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'general', label: 'General' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'security_access', label: 'Security & access' },
  { id: 'organization', label: 'Organization' },
];

/* -------------------------------------------------------------- meta shape -- */

/**
 * The COMPONENT-FREE metadata for one Settings section, id/group/perm/keys/title/
 * blurb/icon/keywords/grid. `settings-sections.ts` pairs each of these with a
 * `Component` renderer to build the full {@link SettingsSectionDef}.
 */
export interface SectionMeta {
  id: string;
  /** Rail group id (see {@link SECTION_GROUP_ORDER}). */
  group: SectionGroupId;
  /** When set, the section is gated by this `resource:action` grant. */
  perm?: SectionPerm;
  /**
   * The top-level `Preferences` keys this section OWNS. Drives the per-section
   * "modified" dot + is the SINGLE source `settings-dirty.ts` derives `SECTION_KEYS`
   * from. Sections whose save lifecycle is independent of the page dirty-map (the
   * embedded bodies, secret keys, enrichment) own no keys.
   */
  ownedKeys?: readonly string[];
  /** Display name (rail label + section title). */
  title: string;
  /** Short one-liner shown in search and as the rail item's tooltip. Plain, no dashes. */
  blurb: string;
  /**
   * The section's help tip: one or two plain sentences on what it controls, beside its
   * `h2` (C8 option 1). Defaults to `blurb`.
   */
  help?: string;
  icon: LucideIcon;
  /** Extra keywords so search finds a section by the settings it contains. */
  keywords?: string[];
  /**
   * `full` for a section that is a table (Users, Roles, Sessions, Active sessions,
   * Enrichment, Detection and rules) or a body laid out for the full pane; every other
   * section is a form capped at 44rem (SPEC §4.9.6). The save bar and the footer note
   * follow the same width.
   */
  width?: 'full';
}

/* -------------------------------------------------------------- registry --- */

/**
 * The one authoritative section metadata table. Order is authoritative (drives rail
 * order within each group). Every existing section + its exact current label/id is
 * preserved. `settings-sections.ts` maps each id → a `Component` renderer.
 */
export const SETTINGS_SECTIONS_META: SectionMeta[] = [
  /* ---- My account (Personal) ------------------------------------------- */
  {
    id: 'profile',
    group: 'account',
    title: 'Profile',
    blurb: 'Your display name, photo, secondary email, timezone and language.',
    help: 'How you appear across the Console. Your username and role are managed by an administrator.',
    icon: UserCircle2,
    keywords: ['profile', 'account', 'display name', 'avatar', 'photo', 'email', 'timezone', 'locale', 'language'],
  },
  {
    id: 'account_security',
    group: 'account',
    title: 'Security & two-factor',
    blurb: 'Two-factor authentication for your own account.',
    help: 'Protect your account with a code from an authenticator app each time you sign in.',
    icon: ShieldCheck,
    keywords: ['security', 'mfa', '2fa', 'two factor', 'totp', 'authenticator', 'password'],
  },
  {
    id: 'sessions',
    group: 'account',
    title: 'Sessions & activity',
    blurb: 'Where you are signed in, and your recent account activity.',
    help: 'The devices signed in to your account and what your account did recently. Sign out any device you do not recognise.',
    icon: MonitorSmartphone,
    width: 'full',
    keywords: ['sessions', 'devices', 'activity', 'sign out', 'revoke', 'login history', 'remember me', 'remembered', 'stay signed in', 'expires'],
  },
  {
    id: 'customization',
    group: 'account',
    title: 'Appearance',
    blurb: 'Your theme, table density, time zone, saved views, and the organization terminology.',
    help: 'Your theme, how tightly table rows sit, the time zone times are shown in, and your saved views. Administrators can also set the organization terminology here. The default theme is set in Branding.',
    icon: Palette,
    width: 'full',
    keywords: ['theme', 'dark mode', 'light mode', 'appearance', 'saved views', 'views', 'terminology', 'labels', 'rename', 'customize', 'customization', 'columns', 'reduce transparency', 'transparency', 'frosted glass', 'blur', "what's new", 'release notes', 'table density', 'density', 'compact', 'row height', 'time zone', 'timezone', 'utc', 'local time', 'tour', 'tours', 'guided tour', 'onboarding'],
  },

  /* ---- General (org, low blast radius) ---------------------------------- */
  {
    id: 'general',
    group: 'general',
    title: 'Data scope',
    blurb: 'Index pattern, entity fields, evidence fields and polling.',
    help: 'Where the agent reads events from, which fields it maps entities from, and how often it polls.',
    icon: Database,
    keywords: ['data view', 'index', 'fields', 'polling', 'poll', 'lookback', 'timestamp', 'severity', 'sources', 'evidence'],
    ownedKeys: [
      'data_view_pattern',
      'time_field',
      'source_ip_field',
      'user_field',
      'host_field',
      'rule_field',
      'rule_name_field',
      'severity_field',
      'severity_threshold',
      'investigate_lookback',
      'evidence_fields',
      'evidence_max_chars_per_event',
      'polling_enabled',
      'poll_interval_seconds',
      'poll_batch_size',
      'cold_start_lookback_minutes',
    ],
  },
  {
    id: 'models',
    group: 'general',
    title: 'Models',
    blurb: 'The model used for each agent role.',
    help: 'Which model each agent role uses. Model prices, providers and self-hosted models are on the Models page.',
    icon: Sparkles,
    keywords: ['llm', 'model', 'router', 'investigator', 'formatter', 'chat', 'embedding', 'anthropic', 'openai'],
    ownedKeys: [
      'router_model',
      'investigator_model',
      'formatter_model',
      'standup_model',
      'chat_model',
      'overview_model',
      'embedding_model',
    ],
  },
  {
    // Round 14 (D30): moved from the Jobs page. Visible with models:read, as it was there;
    // it saves through this page like every other preference, so changing it needs
    // settings:manage (without it the section is read-only).
    id: 'discounted-inference',
    group: 'general',
    title: 'Discounted inference',
    blurb: 'Live Flex for alert investigations and the optional async Batch queue.',
    help: 'Run compatible alert investigations on a cheaper service tier. The usage ledger records the tier each call actually used, and neither path changes a verdict or a case decision.',
    icon: Percent,
    perm: Object.freeze({ resource: 'models', action: 'read' }),
    keywords: ['discounted', 'flex', 'batch', 'cheaper', 'service tier', 'cost', 'severity floor', 'providers', 'async'],
    ownedKeys: ['batch'],
  },
  {
    // Chat revamp SPEC §4.2: the curated `chat_agent` editor. Ungated like Models: the
    // limits are useful to read, and saving still needs settings:manage on the server.
    id: 'chat_agent',
    group: 'general',
    title: 'Chat assistant',
    blurb: 'Per-question limits, the daily chat spending limit, typed-out answers, suggested questions, and which indicators chat may send to enrichment.',
    help: 'How the read-only assistant answers in Workspace and Case Manager chat.',
    icon: MessageSquare,
    keywords: ['chat', 'assistant', 'lookups', 'tokens', 'type out answers', 'typed-out answers', 'internal domains', 'email', 'e-mail', 'chat limits', 'question limits', 'unlimited', 'bounded', 'spending limit', 'daily limit', 'chat budget', 'animated logo', 'timeouts', 'questions at once', 'suggestions', 'suggested questions', 'live data'],
    ownedKeys: ['chat_agent'],
  },
  {
    // Round 18 (UI/UX item 13): titled "Detection" until 0.2.1, beside "Detection & rules",
    // which hid the auto-close policy (non-negotiable 3's operator control) behind a name
    // that did not say so. The title names the section's first group too (Correlation:
    // alerts to open a case, the window), so a person looking for it is not sent to the
    // rule editor next door; it fits the 248px rail without truncating. The id stays
    // `detection`, so every `#/settings?s=detection` link and anchor keeps working, and
    // "detection" still finds it in search.
    id: 'detection',
    group: 'general',
    title: 'Correlation, risk, auto-close',
    blurb: 'Correlation, risk weights, asset criticality, escalation, auto-close and cross-source links.',
    help: 'How events become cases and how risky a case is. The close or escalate decision is always made by code against the auto-close policy here, and new detections use these settings once you save them.',
    icon: Workflow,
    keywords: ['detection', 'correlation', 'risk', 'weights', 'escalation', 'auto-close', 'autonomy', 'false positive', 'cross-source', 'entity', 'asset criticality', 'asset', 'cidr', 'crown jewel', 'auto-close review', 'close policy', 'decision policy'],
    // Both the legacy `fp_auto_close` scalar AND the live `auto_close` policy block are
    // owned here (Round-5 R1 moves the auto-close editor onto `prefs.auto_close`).
    // `asset_networks`/`asset_criticality` are owned here too (Round-6: the Asset
    // criticality editor sits beside Risk weights; the deterministic risk model reads
    // both, so the modified-dot must track them).
    ownedKeys: [
      'default_correlation',
      'risk_weights',
      'escalation_confidence',
      'critical_severity',
      'fp_auto_close',
      'auto_close',
      'cross_source_correlation',
      'asset_networks',
      'asset_criticality',
      'auto_close_review',
    ],
  },
  {
    id: 'detection_rules',
    group: 'general',
    title: 'Detection & rules',
    blurb: 'Detection rules (match, threshold, anomaly) and case automation rules in one place.',
    help: 'Detection rules (match and threshold, or anomaly) and case automation rules in one place. The close or escalate decision is always made by code; a rule can recommend, tag, notify or propose, never set a case status.',
    icon: ListChecks,
    // Gate on the UNIFIED `rules` resource the router enforces (G6 R9 / M2), NOT the
    // legacy `automation` resource, so a custom role granted `rules:read` sees this
    // section (and the editor loads, ledger and rollback all resolve on the same grant).
    perm: { resource: 'rules', action: 'read' },
    width: 'full',
    keywords: [
      'rules',
      'detection rule',
      'detection & rules',
      'match',
      'threshold',
      'correlation',
      'suppression',
      'anomaly',
      'baseline',
      'case automation',
      'automation',
      'rule catalog',
      'condition',
      'predicate',
      'mitre',
    ],
    ownedKeys: ['rule_catalog', 'threshold_automation'],
  },
  {
    id: 'cases',
    group: 'general',
    title: 'Cases',
    blurb: 'The case number format and a live preview.',
    help: 'The format of the case number people see and say. The internal case id never changes, and changing the format never renumbers existing cases.',
    icon: Hash,
    perm: SETTINGS_MANAGE,
    keywords: ['case id', 'case number', 'nomenclature', 'sequence', 'prefix', 'template'],
    ownedKeys: ['case_id_format'],
  },
  {
    id: 'case_policy',
    group: 'general',
    title: 'SLA, priority & suppression',
    blurb: 'SLA targets, the impact and urgency priority matrix, suppression rules and declared-benign rules.',
    help: 'SLA targets and the priority matrix are advisory: they order the queue and never change a case decision. Suppression drops matching events before triage.',
    icon: Timer,
    perm: SETTINGS_MANAGE,
    keywords: [
      'sla',
      'service level',
      'response time',
      'resolution',
      'priority',
      'priority matrix',
      'impact',
      'urgency',
      'suppression',
      'suppress',
      'drop event',
      'mute',
      'noise',
      'analyst policy',
      'declared benign',
    ],
    ownedKeys: ['sla', 'priority_matrix', 'suppression_rules', 'analyst_rule_policies'],
  },
  {
    id: 'automation',
    group: 'general',
    title: 'Automation',
    // Round-6: the per-rule editor moved to the unified "Detection & rules" home; this
    // section keeps only the master enable switch and links there.
    blurb: 'The master switch for case automation rules, which act after the decision is made.',
    help: 'Case automation rules react to a case after code has made the close or escalate decision. A rule can tag, recommend, notify, queue a reinvestigation or draft an approval proposal; it never sets a case status. You write the rules in Detection & rules.',
    icon: Zap,
    perm: SETTINGS_MANAGE,
    keywords: ['automation', 'rules', 'threshold', 'tag', 'notify', 'proposal', 'enable', 'daily event review', 'hunting'],
    ownedKeys: ['threshold_automation'],
  },
  {
    id: 'standup',
    group: 'general',
    title: 'Standup',
    blurb: 'The daily summary window and cadence.',
    help: 'The window and cadence of the shift standup summary, built from aggregates only.',
    icon: FileText,
    keywords: ['standup', 'summary', 'digest', 'aggregate', 'report'],
    ownedKeys: ['standup'],
  },

  /* ---- Integrations (connectors + outbound + context) ------------------ */
  {
    id: 'notifications',
    group: 'integrations',
    title: 'Alerting & notifications',
    blurb: 'Outbound channels, triggers, deduplication and digests.',
    help: 'Send alerts about decided cases to email, chat, paging or webhook channels. Notifications never change a case decision.',
    icon: Bell,
    perm: SETTINGS_MANAGE,
    width: 'full',
    keywords: ['alerting', 'notifications', 'email', 'slack', 'teams', 'webhook', 'pagerduty', 'telegram', 'channels'],
    ownedKeys: ['notifications'],
  },
  {
    id: 'enrichment',
    group: 'integrations',
    title: 'Enrichment',
    blurb: 'Threat intelligence lookups such as AbuseIPDB, VirusTotal and GeoIP, cached in Redis.',
    help: 'The providers that look up an indicator. Results are cached, and a provider that needs a key stays off until its key is set. Changes here save at once.',
    icon: Globe,
    width: 'full',
    keywords: ['enrichment', 'abuseipdb', 'virustotal', 'geoip', 'reputation', 'cache', 'ttl', 'circl', 'hashlookup', 'dshield', 'onionoo', 'tor', 'spamhaus', 'cymru', 'robtex', 'crt.sh', 'crowdsec', 'safe browsing', 'ipqualityscore', 'ipdata', 'apivoid', 'maltiverse', 'securitytrails', 'criminal ip', 'netlas', 'hybrid analysis', 'metadefender', 'emailrep'],
    // Owns NO page-dirty keys: the section's enable/fusion/provider toggles AND the
    // cache TTL all persist via IMMEDIATE settings PUTs (self-contained provider
    // editor), so the buffered page-save can never re-send a stale `enrichment` block
    // and clobber a provider toggle.
  },
  {
    id: 'knowledge',
    group: 'integrations',
    title: 'Knowledge & threat context',
    blurb: 'Retrieval, the threat context panel, MITRE ATT&CK, and resolved-case precedents.',
    help: 'What the agent may retrieve while it investigates, and what the threat context panel shows. Imported documents are always treated as untrusted.',
    icon: ShieldAlert,
    perm: SETTINGS_MANAGE,
    keywords: ['rag', 'retrieval', 'knowledge', 'threat context', 'mitre', 'ioc', 'resolved cases', 'precedent', 'promotion', 'futility'],
    ownedKeys: ['rag', 'threat_context', 'precedent'],
  },
  {
    // Round 14 (SPEC §4.9.6, §4.10.19): every key of `Preferences.runbooks`.
    id: 'runbooks',
    group: 'integrations',
    title: 'Runbooks',
    blurb: 'Attaching runbooks to cases, guidance for the agent, AI help and publishing rules.',
    help: 'How runbooks reach cases and the agent. Only Published runbook text is trusted, and a runbook never closes or escalates a case.',
    icon: BookOpenCheck,
    perm: SETTINGS_MANAGE,
    // "step approvals", the words of the "Honour step approvals" setting. The command
    // palette ranks a page whose name is the query (Approvals) above every Settings
    // target, so this keyword never takes the typed page name's Enter.
    keywords: ['runbook', 'runbooks', 'procedure', 'checklist', 'auto attach', 'fallback', 'generic incident', 'guidance', 'publish', 'approver', 'review', 'step approvals', 'draft note'],
    ownedKeys: ['runbooks'],
  },

  /* ---- Security & access (org, HIGH blast radius) ----------------------- */
  {
    id: 'admin_users',
    group: 'security_access',
    title: 'Users',
    blurb: 'Add accounts, assign roles, reset passwords, and turn accounts on or off.',
    help: 'Operator accounts and the role each one has. A turned-off account cannot sign in.',
    icon: UsersIcon,
    perm: USERS_MANAGE,
    width: 'full',
    keywords: ['users', 'accounts', 'add user', 'reset password', 'enable', 'disable', 'admin', 'identity'],
  },
  {
    id: 'roles',
    group: 'security_access',
    title: 'Roles & permissions',
    blurb: 'Custom roles, the permission matrix, inheritance and explicit denies.',
    help: 'What each role may see and do. A deny always wins over a grant.',
    icon: KeyRound,
    perm: { resource: 'roles', action: 'manage' },
    width: 'full',
    keywords: ['roles', 'rbac', 'permissions', 'matrix', 'grants', 'denies', 'custom role', 'inherit'],
  },
  {
    id: 'security',
    group: 'security_access',
    title: 'Single sign-on & policy',
    blurb: 'Single sign-on (OIDC) providers and the session policy.',
    help: 'Sign-in through your identity provider, and how long sessions last before people sign in again.',
    icon: ShieldCheck,
    perm: SETTINGS_MANAGE,
    keywords: ['security', 'sso', 'oidc', 'single sign-on', 'google', 'microsoft', 'session policy', 'token', 'idle', 'access ttl', 'csrf', 'rate limit', 'remember me', 'stay signed in', 'keep me signed in', 'session length', 'session lifetime', 'remembered device', 'team activity'],
    // Round 15 (SPEC D3.4): the Team activity switch is owned here too.
    ownedKeys: ['sso', 'session_policy', 'mfa', 'team_activity'],
  },
  {
    id: 'admin_sessions',
    group: 'security_access',
    title: 'Active sessions',
    blurb: 'Review and sign out sessions across all accounts.',
    help: 'Every signed-in session across all accounts. Signing one out ends it at its next request.',
    icon: Network,
    perm: USERS_MANAGE,
    width: 'full',
    keywords: ['sessions', 'active sessions', 'terminate', 'revoke', 'force sign out', 'admin'],
  },
  {
    id: 'keys',
    group: 'security_access',
    title: 'Secret keys',
    blurb: 'Write-only API keys for Elasticsearch, models and enrichment.',
    help: 'Keys are write-only: the Console shows only whether one is set. Enter a value to replace a key and leave a field blank to keep it. A key typed here lasts until the backend restarts; set it in the environment to keep it.',
    icon: KeyRound,
    perm: SETTINGS_MANAGE,
    keywords: ['api key', 'secret', 'credentials', 'token', 'anthropic', 'openai', 'abuseipdb', 'virustotal'],
  },

  /* ---- Organization (cosmetic + advanced + destructive) ---------------- */
  // Round 20 (HEALTH-D1): first in Organization, the section an administrator opens first
  // when something is wrong. A viewer with `settings:read` only sees it alone here.
  {
    id: 'health',
    group: 'organization',
    title: 'Health',
    blurb: 'Whether this deployment is healthy and the figures behind it.',
    help: 'A live reading of this deployment: a verdict with its reasons, a state for each part, and the server, store, sources, AI, background work, live updates, caches and audit trail behind it. Figures marked This process start again after a restart.',
    icon: Activity,
    perm: SETTINGS_READ,
    width: 'full',
    keywords: ['health', 'status', 'uptime', 'memory', 'cpu', 'processor', 'diagnostics', 'metrics', 'performance', 'event loop', 'requests', 'errors'],
  },
  {
    id: 'appearance',
    group: 'organization',
    title: 'Branding',
    blurb: 'The organization wordmark, logo, accent colors and default theme.',
    help: 'The organization wordmark, logo, accent colors, default theme and sign-in page.',
    icon: Brush,
    perm: SETTINGS_MANAGE,
    width: 'full',
    keywords: ['branding', 'appearance', 'theme', 'logo', 'favicon', 'colour', 'color', 'white-label', 'accent'],
  },
  {
    id: 'release_updates',
    group: 'organization',
    title: 'Updates & releases',
    blurb: 'The public source repository, the Stable and Testing channels, and update discovery.',
    help: 'Where Agentic SOC looks for newer releases. Discovery only links to a release; it never installs one.',
    icon: GitBranch,
    perm: SETTINGS_MANAGE,
    keywords: ['updates', 'release', 'repository', 'github', 'stable', 'testing', 'branch', 'version'],
    ownedKeys: ['release_updates'],
  },
  {
    id: 'advanced',
    group: 'organization',
    title: 'Advanced',
    blurb: 'Per-case caps, the kill switch, background scans, event routing, investigator log access, the auto-forward allowlist and the settings lock.',
    help: 'Limits and switches that affect every investigation. Change them with care.',
    icon: SlidersHorizontal,
    perm: SETTINGS_MANAGE,
    keywords: ['advanced', 'caps', 'kill switch', 'suppression', 'rule catalog', 'read-only', 'lock', 'budget', 'allowlist', 'event routing', 'investigator log access'],
    // NOTE: `excluded_rules` / `in_scope_rules` are intentionally NOT owned here: no
    // control in the Settings tree edits them, so listing them lit a dirty dot that
    // could never trigger. Re-add them only if/when a real editor is built.
    ownedKeys: [
      'caps',
      'auto_forward_allowlist',
      'background_scan_enabled',
      // Round 19 (EVR): the Event routing group.
      'events_routing',
      // Round 20 (LOGS): the Investigator log access group.
      'investigator_logs',
      'rag',
      'read_only_settings_mode',
    ],
  },
  {
    id: 'advanced_all',
    group: 'organization',
    title: 'All settings',
    blurb: 'Every engine preference, generated from the backend schema.',
    help: 'Every engine preference, generated from the backend schema. Prefer the curated sections; this list covers the rest. Structured rule lists point to their own sections, and managed knobs (Demo mode, the settings lock) are read-only here.',
    icon: ListTree,
    perm: SETTINGS_MANAGE,
    keywords: ['schema', 'all settings', 'advanced', 'generic', 'long tail', 'raw', 'every setting', 'knobs', 'reflector'],
  },
  {
    id: 'demo',
    group: 'organization',
    title: 'Experimental & Demo',
    blurb: 'Fill the Console with isolated, zero-cost, reversible synthetic data.',
    help: 'Explore the whole Console with an isolated, zero-cost, reversible synthetic dataset before you connect a live source.',
    icon: FlaskConical,
    perm: { resource: 'demo', action: 'manage' },
    width: 'full',
    keywords: ['demo', 'experimental', 'sample', 'synthetic', 'sandbox', 'simulated', 'seed', 'try it', 'preview'],
  },
  {
    id: 'storage',
    group: 'organization',
    title: 'Storage & retention',
    blurb: 'Hot, Warm and archive lifecycle for the state Agentic SOC owns.',
    help: 'How long Agentic SOC keeps its own state on each storage tier. Connected source logs are never touched, and nothing is ever deleted.',
    icon: Archive,
    perm: SETTINGS_MANAGE,
    keywords: ['storage', 'retention', 'hot', 'warm', 'archive', 'glacier', 'ilm', 'lifecycle', 'audit', 'usage'],
    ownedKeys: ['storage_lifecycle'],
  },
  {
    id: 'data_export',
    group: 'organization',
    title: 'Data export',
    blurb: 'Download a secret-free bundle of the state you choose.',
    help: 'Download a secret-free bundle of the Agentic SOC state you choose, assembled in the background. Credentials, tokens, sessions, users, environment secrets and upstream raw logs are never included.',
    icon: DatabaseBackup,
    perm: { resource: 'data_export', action: 'export' },
    // 'audit' finds this section in the Settings search (it exports an Audit scope). Chat
    // app help drops it from the console map (CONSOLE_KEYWORD_DROP in
    // console-map.contract.test.ts): audit events are exported from the Audit log's own
    // Export menu (`audit:export`), so "How do I export the audit log?" must lead there.
    keywords: ['export', 'download', 'backup', 'portable', 'analysis bundle', 'cases', 'audit', 'usage', 'configuration'],
  },
  {
    id: 'danger',
    group: 'organization',
    // Gate on `users:manage` to match BOTH the DangerZone body's own <Can> guard and the
    // backend `users:manage` admission/execution gate for tiered_reset Jobs; otherwise a
    // principal with only settings:manage saw the rail entry + outer guard pass but a
    // blank (body-gated) panel.
    perm: USERS_MANAGE,
    title: 'Danger zone',
    blurb: 'Reset cases, sources or the whole tenant in tiers. Never wipes environment secrets.',
    help: 'Reset Agentic SOC data in explicit tiers. Each reset asks for an exact phrase and a fresh sign-in; environment secrets and upstream logs are never touched.',
    icon: Trash2,
    // A form-width section (44rem), as DangerZone renders itself: each tier's button stays
    // within reach of its name.
    keywords: ['danger', 'reset', 'factory reset', 'wipe', 'delete', 'destructive', 'revoke all', 'kill switch'],
  },
];

/* --------------------------------------------------- setting-level index --- *
 * Round-5 Sett-C, the SINGLE source for setting-LEVEL search + card-level deep-links.
 *
 * Each entry names a specific group WITHIN a section by its `anchor` (the `id=` on the
 * `SettingsGroup`), so search can deepen from section-level to setting-level and a jump can
 * scroll to and highlight that group via `#/settings?s=<section>&a=<anchor>`. This is a
 * small hand-kept table (the anchors live in the section renderers), deliberately NOT
 * reflected from the schema: it is the operator-facing label and synonyms, not the wire
 * shape. Keep it in sync when a section adds or renames a `SettingsGroup id=`. */
export interface SettingAnchor {
  /** The owning section id. */
  section: SectionId;
  /** The `SettingsGroup id=` (its DOM `id`), the `&a=` deep-link target. */
  anchor: string;
  /** Human label (the group title). */
  label: string;
  /** Extra search synonyms. */
  keywords: string[];
}

export const SETTING_ANCHORS: readonly SettingAnchor[] = [
  // General › Data scope
  { section: 'general', anchor: 'general-sources', label: 'Data sources', keywords: ['sources', 'connectors', 'feeds'] },
  { section: 'general', anchor: 'general-mapping', label: 'Log scope and field mapping', keywords: ['index pattern', 'data view', 'field mapping', 'fields', 'entity', 'severity'] },
  { section: 'general', anchor: 'general-evidence', label: 'Case evidence fields', keywords: ['evidence', 'projection', 'url', 'http', 'user agent', 'process', 'prompt fields', 'free text', 'contains', 'searchable'] },
  { section: 'general', anchor: 'general-polling', label: 'Polling', keywords: ['poll', 'interval', 'batch size', 'lookback', 'cold start'] },
  // General › Detection
  { section: 'detection', anchor: 'detection-correlation', label: 'Correlation', keywords: ['clustering', 'group by', 'window', 'trigger after'] },
  { section: 'detection', anchor: 'detection-risk', label: 'Risk weights', keywords: ['risk', 'weights', 'severity weight', 'asset criticality'] },
  { section: 'detection', anchor: 'detection-asset', label: 'Asset criticality', keywords: ['asset', 'criticality', 'cidr', 'network', 'crown jewel', 'high value'] },
  { section: 'detection', anchor: 'detection-escalation', label: 'Escalation', keywords: ['escalation', 'confidence', 'critical severity'] },
  { section: 'detection', anchor: 'detection-autoclose', label: 'Auto-close policy', keywords: ['auto-close', 'autonomy', 'false positive', 'true positive', 'needs human'] },
  { section: 'detection', anchor: 'detection-crosssource', label: 'Cross-source correlation', keywords: ['cross-source', 'link', 'shared entity', 'related cases'] },
  // General › SLA, priority & suppression
  { section: 'case_policy', anchor: 'case-policy-sla', label: 'SLA targets', keywords: ['sla', 'response', 'resolution', 'timer', 'breach', 'mttr'] },
  { section: 'case_policy', anchor: 'case-policy-priority', label: 'Priority matrix', keywords: ['priority', 'impact', 'urgency', 'p1', 'p2', 'matrix'] },
  { section: 'case_policy', anchor: 'case-policy-suppression', label: 'Suppression rules', keywords: ['suppression', 'suppress', 'drop', 'mute', 'benign', 'noise'] },
  // General › Automation (Round 20, HUNT SPEC 6.1): the daily event review's link group.
  { section: 'automation', anchor: 'automation-daily-event-review', label: 'Daily event review', keywords: ['hunt', 'hunts', 'threat hunting', '06:00', 'morning review', 'leads', 'random sample', 'first seen', 'rare', 'schedule'] },
  // Integrations › Knowledge & threat context
  { section: 'knowledge', anchor: 'knowledge-rag', label: 'Retrieval', keywords: ['rag', 'retrieval', 'top k', 'vector', 'bm25'] },
  { section: 'knowledge', anchor: 'knowledge-threat', label: 'Threat context panel', keywords: ['threat context', 'ioc', 'mitre', 'reputation'] },
  { section: 'knowledge', anchor: 'knowledge-corpus', label: 'Knowledge corpus', keywords: ['resolved cases', 'knowledge corpus', 'mitre corpus', 'precedent'] },
  // Integrations › Runbooks
  // Round 21 (R21-RBS SPEC 8.1): how a runbook is chosen, the first rows of Runbooks on cases.
  { section: 'runbooks', anchor: 'runbooks-selection', label: 'How a runbook is chosen', keywords: ['runbook selection', 'selection method', 'weighted score', 'similar description', 'ai shortlist', 'compare methods', 'choose runbook'] },
  { section: 'runbooks', anchor: 'runbooks-cases', label: 'Runbooks on cases', keywords: ['auto attach', 'attach', 'fallback', 'generic incident', 'no runbook', 'fallback runbook'] },
  { section: 'runbooks', anchor: 'runbooks-publishing', label: 'Publishing and review', keywords: ['publish', 'approver', 'distinct approver', 'review', 'step approvals', 'cadence'] },
  // Round 17: runbook trials
  { section: 'runbooks', anchor: 'runbooks-trials', label: 'Trials', keywords: ['trial', 'runbook trial', 'in trial', 'start trial', 'separate investigation', 'trial spend', 'sample rate', 'require a trial'] },
  // Security & access › Single sign-on & policy (Round 15, SPEC D3.4)
  { section: 'security', anchor: 'security-team-activity', label: 'Team activity page', keywords: ['team activity', 'analyst work', 'who did what', 'per-person', 'monitoring', 'daily work'] },
  // Account › Appearance (Round 21, TOUR SPEC 5.9): the one-time tour offer.
  { section: 'customization', anchor: 'tours-auto', label: 'Offer guided tours', keywords: ['tour', 'tours', 'guided tour', 'onboarding'] },
  // Organization › Advanced
  { section: 'advanced', anchor: 'advanced-caps', label: 'Per-case caps', keywords: ['caps', 'budget', 'max tokens', 'max cost', 'concurrency'] },
  { section: 'advanced', anchor: 'advanced-killswitch', label: 'Kill switch', keywords: ['kill switch', 'pause', 'stop', 'disable'] },
  { section: 'advanced', anchor: 'advanced-scans', label: 'Background scans', keywords: ['background scan', 'scans', 'automated scans', 'comprehensive ingestion'] },
  { section: 'advanced', anchor: 'advanced-event-routing', label: 'Event routing', keywords: ['events', 'event routing', 'signal', 'volume', 'routing score', 'event activity', 'role'] },
  // Round 20 (LOGS SPEC 6.4): how the automatic investigator reads your logs.
  { section: 'advanced', anchor: 'advanced-investigator-logs', label: 'Investigator log access', keywords: ['investigator', 'log access', 'read limit', 'case window', 'opening read', 'read all sources', 'compare'] },
  { section: 'advanced', anchor: 'advanced-allowlist', label: 'Auto-forward allowlist', keywords: ['allowlist', 'auto-forward'] },
  { section: 'advanced', anchor: 'advanced-suppression', label: 'Suppression rules in retrieval', keywords: ['suppression', 'retrieval', 'trusted context'] },
  { section: 'advanced', anchor: 'advanced-lock', label: 'Settings lock', keywords: ['read-only', 'lock', 'settings lock'] },
  // Organization › Storage & retention
  { section: 'storage', anchor: 'storage-effective', label: 'Effective lifecycle', keywords: ['effective', 'backend', 'capability', 'ilm', 'status'] },
  { section: 'storage', anchor: 'storage-policy', label: 'Desired policy', keywords: ['hot days', 'warm days', '180 days', '90 days', 'glacier', 'archive'] },
  { section: 'storage', anchor: 'storage-preview', label: 'Preview and apply', keywords: ['preview', 'apply', 'source logs', 'cases', 'audit', 'usage', 'safe scope'] },
  // Organization › Updates & releases
  { section: 'release_updates', anchor: 'release-source', label: 'Source and channels', keywords: ['repository', 'github', 'stable', 'testing', 'branch', 'interval'] },
  { section: 'release_updates', anchor: 'release-observed', label: 'Observed revisions', keywords: ['update', 'version', 'commit', 'check', 'source revision'] },
];

/* -------------------------------------------------------------- derived ---- */

/** The stable section id union, DERIVED from the registry (single source). */
export type SectionId =
  | 'profile'
  | 'account_security'
  | 'sessions'
  | 'customization'
  | 'general'
  | 'models'
  | 'discounted-inference'
  | 'chat_agent'
  | 'keys'
  | 'detection'
  | 'detection_rules'
  | 'cases'
  | 'case_policy'
  | 'automation'
  | 'standup'
  | 'notifications'
  | 'security'
  | 'admin_users'
  | 'roles'
  | 'admin_sessions'
  | 'knowledge'
  | 'runbooks'
  | 'enrichment'
  | 'health'
  | 'appearance'
  | 'release_updates'
  | 'advanced'
  | 'advanced_all'
  | 'demo'
  | 'storage'
  | 'data_export'
  | 'danger';

/** Fast id → section META lookup (used by the search/jump helpers below). */
export const SECTION_META_BY_ID: Record<string, SectionMeta> = Object.fromEntries(
  SETTINGS_SECTIONS_META.map((s) => [s.id, s]),
);

/**
 * "Settings → <section title> → <group>": how Console copy points a person at a place in
 * Settings (Round 18), built from the section's title here so a renamed section renames
 * every pointer to it (a hard-coded "under Detection" outlived the rename of that section).
 */
export function settingsPathText(sectionId: SectionId, group?: string): string {
  const title = SECTION_META_BY_ID[sectionId]?.title ?? sectionId;
  return ['Settings', title, ...(group ? [group] : [])].join(' → ');
}

/** Grouped, rail-ordered META view. */
export interface SectionGroupMeta {
  id: SectionGroupId;
  label: string;
  sections: SectionMeta[];
}

export const SECTION_GROUPS_META: SectionGroupMeta[] = SECTION_GROUP_ORDER.map((g) => ({
  id: g.id,
  label: g.label,
  sections: SETTINGS_SECTIONS_META.filter((s) => s.group === g.id),
})).filter((g) => g.sections.length > 0);

/** Sections that take the full content width (tables and full-pane bodies); every other section is a 44rem form. */
export const FULL_WIDTH_SECTIONS: ReadonlySet<string> = new Set(
  SETTINGS_SECTIONS_META.filter((s) => s.width === 'full').map((s) => s.id),
);

/** Type guard: is a string a known section id? */
export function isSectionId(v: string): v is SectionId {
  return v in SECTION_META_BY_ID;
}

/**
 * The per-section dirty-map: section id → the top-level Preferences keys it OWNS.
 * DERIVED from the registry so `settings-dirty.ts` never hand-syncs it again. Only
 * sections that declare `ownedKeys` appear (the embedded bodies / secret keys /
 * enrichment manage their own save lifecycle and own no page-dirty keys).
 */
export const SECTION_KEYS: Record<string, readonly string[]> = Object.fromEntries(
  SETTINGS_SECTIONS_META.filter((s) => s.ownedKeys && s.ownedKeys.length > 0).map((s) => [
    s.id,
    s.ownedKeys as readonly string[],
  ]),
);

/* ------------------------------------------------------- search / jump ----- *
 * Round-5 Sett-C, shared search helpers used by BOTH the Settings rail filter and the
 * Cmd-K palette so their RBAC filter + matching stay identical (single source). */

/** A Cmd-K / rail jump target: a whole section, or a specific card within one. */
export interface SettingsJumpTarget {
  section: SectionId;
  /** When set, the target is a specific card (`&a=<anchor>`); else the section head. */
  anchor?: string;
  /** Label shown in the palette / result list. */
  label: string;
  /** The section's own title (for grouping / "in <section>" context). */
  sectionTitle: string;
  icon: LucideIcon;
  /** The gating grant (mirrors the section perm), the caller RBAC-filters on it. */
  perm?: SectionPerm;
}

/** The haystack for one section (title + blurb + keywords), lower-cased once. */
function sectionHaystack(s: SectionMeta): string {
  return [s.title, s.blurb, ...(s.keywords ?? [])].join(' ').toLowerCase();
}

/**
 * All jump targets, every section PLUS every setting-level card anchor, as a flat list,
 * in rail order. The caller (rail filter / palette) applies its own RBAC filter via each
 * target's `perm`, then substring-matches `label`/keywords. Section targets come first so a
 * bare section jump ranks above its cards.
 */
export function allJumpTargets(): SettingsJumpTarget[] {
  const sectionTargets: SettingsJumpTarget[] = SETTINGS_SECTIONS_META.map((s) => ({
    section: s.id as SectionId,
    label: s.title,
    sectionTitle: s.title,
    icon: s.icon,
    perm: s.perm,
  }));
  const anchorTargets: SettingsJumpTarget[] = SETTING_ANCHORS.map((a) => {
    const parent = SECTION_META_BY_ID[a.section];
    return {
      section: a.section,
      anchor: a.anchor,
      label: a.label,
      sectionTitle: parent?.title ?? a.section,
      icon: parent?.icon ?? SlidersHorizontal,
      perm: parent?.perm,
    };
  });
  return [...sectionTargets, ...anchorTargets];
}

/**
 * Substring-search the jump targets. `hasPerm` gates a target the caller can't reach; a
 * blank query returns the SECTION targets only (no card noise). Deepens the filter from
 * section-level to setting-level: a term like "auto-close" or "kill switch" now surfaces
 * the exact card, not just its parent section.
 */
export function searchJumpTargets(
  query: string,
  hasPerm: (resource: string, action: string) => boolean,
): SettingsJumpTarget[] {
  const q = query.trim().toLowerCase();
  const targets = allJumpTargets().filter(
    (t) => !t.perm || hasPerm(t.perm.resource, t.perm.action),
  );
  if (!q) return targets.filter((t) => !t.anchor);
  return targets.filter((t) => {
    if (t.anchor) {
      const anchor = SETTING_ANCHORS.find((a) => a.anchor === t.anchor);
      const hay = [t.label, ...(anchor?.keywords ?? [])].join(' ').toLowerCase();
      return hay.includes(q);
    }
    const def = SECTION_META_BY_ID[t.section];
    return def ? sectionHaystack(def).includes(q) : false;
  });
}

/**
 * Does a section match a query at SECTION or SETTING level? Used by the rail to decide
 * whether to show a section (a match on any of its cards keeps the section visible).
 */
export function sectionMatchesQuery(def: SectionMeta, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (sectionHaystack(def).includes(q)) return true;
  // Setting-level: any card anchor under this section whose label/keywords match.
  return SETTING_ANCHORS.some(
    (a) =>
      a.section === def.id &&
      [a.label, ...a.keywords].join(' ').toLowerCase().includes(q),
  );
}

/**
 * The matching card anchors under a section for a query (empty when none / blank query).
 * Lets the rail render a sub-list of matched settings beneath a section.
 */
export function matchedAnchorsForSection(sectionId: string, query: string): SettingAnchor[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SETTING_ANCHORS.filter(
    (a) => a.section === sectionId && [a.label, ...a.keywords].join(' ').toLowerCase().includes(q),
  );
}
