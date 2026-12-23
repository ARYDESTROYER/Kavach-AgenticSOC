/**
 * Round 19 SRC (sources SPEC 5.5): the editable draft of one source, shared by the source
 * page's Configuration tab and the Add source flow. Pure: it reads a stored source into a
 * fully controlled draft and folds a draft back into the one atomic save body. Ported from
 * the retired `SourceEditor` (feeds, the wire shape of a feed), with three Round 19 rules:
 *
 *  - One place for field mappings. A `field_mappings_extra[k]` value (the old Advanced
 *    accordion, which won over `config[k]`) is shown as the effective value with "Moved from
 *    Advanced settings"; a save writes it to `config[k]` and removes it from
 *    `field_mappings_extra`, so the precedence cannot hide a value again (S12).
 *  - The feed role is a required choice (D40): a new feed has no role until a person picks
 *    one (a suggestion from the test is pre-selected and says so), never a silent Events.
 *  - An un-fed source stays un-fed: its pattern is `data_view_pattern` until someone splits
 *    it into feeds.
 */
import type { AuthField, ConnectorManifest, FieldMappingsExtra, IndexPattern, SourceInstance } from '@/lib/types';
import type { SourceTestFix, SourceTestSuggestions } from '@/lib/types-sources';

/* --------------------------------------------------------------- mappings --- */

export const MAPPING_KEYS = [
  'time_field',
  'source_ip_field',
  'user_field',
  'host_field',
  'rule_field',
  'rule_name_field',
  'severity_field',
  'message_field',
] as const;
export type MappingKey = (typeof MAPPING_KEYS)[number];

export interface MappingDef {
  key: MappingKey;
  label: string;
  placeholder: string;
  help: string;
  /** The help for a push source, where nothing is polled (SRC-X18). */
  pushHelp?: string;
  /** Field families that suit this mapping (for the field pickers). */
  families: string[];
}

export const MAPPING_DEFS: MappingDef[] = [
  {
    key: 'time_field',
    label: 'Time field',
    placeholder: '@timestamp',
    help: 'The event time. It drives the poll cursor and the order events are read in.',
    pushHelp: 'The event time in each delivered record. It sets when each event happened and the order events are shown in.',
    families: ['date'],
  },
  {
    key: 'source_ip_field',
    label: 'Source IP',
    placeholder: 'source.ip',
    help: 'The field holding the source or client address, used for correlation and address search.',
    families: ['ip', 'keyword'],
  },
  {
    key: 'user_field',
    label: 'User',
    placeholder: 'user.name',
    help: 'The field holding the acting user or account name.',
    families: ['keyword', 'text'],
  },
  {
    key: 'host_field',
    label: 'Host',
    placeholder: 'host.name',
    help: 'The field holding the host or asset the event concerns.',
    families: ['keyword', 'text'],
  },
  {
    key: 'rule_field',
    label: 'Rule',
    placeholder: 'rule.id',
    help: 'The detection rule identity used for scope, correlation and the auto-forward allowlist.',
    families: ['keyword', 'number'],
  },
  {
    key: 'rule_name_field',
    label: 'Rule name',
    placeholder: 'rule.name',
    help: 'The readable detection or rule name shown in findings.',
    families: ['keyword', 'text'],
  },
  {
    key: 'severity_field',
    label: 'Severity',
    placeholder: 'event.severity',
    help: 'The numeric source severity. It drives the in-scope severity threshold.',
    families: ['number', 'keyword'],
  },
  {
    key: 'message_field',
    label: 'Message',
    placeholder: 'message',
    help: 'The field shown as the readable message when browsing logs and in chat.',
    families: ['text', 'keyword'],
  },
];

export const MAPPING_LABEL: Record<MappingKey, string> = Object.fromEntries(
  MAPPING_DEFS.map((d) => [d.key, d.label]),
) as Record<MappingKey, string>;

/** Manifest keys that the page shows in their own sections, never in Connection. */
const NOT_CONNECTION = new Set<string>([...MAPPING_KEYS, 'data_view_pattern']);

/** The manifest fields the Connection section shows (connection and receiver settings). */
export function connectionFields(manifest: ConnectorManifest): AuthField[] {
  return [...(manifest.auth_fields ?? []), ...(manifest.config_fields ?? [])].filter((f) => !NOT_CONNECTION.has(f.key));
}

/** The manifest default of one key, as text (`''` when none). */
export function manifestDefault(manifest: ConnectorManifest | null, key: string): string {
  const f = [...(manifest?.auth_fields ?? []), ...(manifest?.config_fields ?? [])].find((x) => x.key === key);
  return f && typeof f.default === 'string' ? f.default : '';
}

/** Whether a connector polls (pull) rather than receives. */
export function manifestIsPull(manifest: ConnectorManifest | null, source?: SourceInstance): boolean {
  if (source?.ingest_mode) return source.ingest_mode === 'pull';
  return (manifest?.ingest_modes ?? [])[0] === 'pull';
}

/** Whether a connector reads through the Elasticsearch client (URL, key, CA). */
export function manifestIsElasticFamily(manifest: ConnectorManifest | null): boolean {
  return [...(manifest?.auth_fields ?? [])].some((f) => f.key === 'es_url');
}

/* ------------------------------------------------------------------ feeds --- */

export type FeedRole = 'events' | 'alerts' | 'ignore';

export interface FeedRow {
  /** Stable React key, never derived from the pattern and never persisted. */
  uid: string;
  id: string;
  label: string;
  pattern: string;
  /** `null` until a person chooses (D40). */
  role: FeedRole | null;
  /** The role a test suggested, pre-selected into `role` and labelled. */
  suggested: FeedRole | null;
  /** The reason sentence of the suggestion ("Suggested: Alerts, because ..."). */
  suggestedWhy: string | null;
  enabled: boolean;
  query: string;
  severityFloor: number | null;
  correlate: boolean;
  autoInvestigate: boolean | null;
  pollInterval: number | null;
  fieldMapping: FieldMappingsExtra;
  messageField: string;
}

let feedUidSeq = 0;
export function nextFeedUid(): string {
  feedUidSeq += 1;
  return `feed-uid-${feedUidSeq}`;
}

export function slugPattern(pattern: string): string {
  return (
    pattern
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'feed'
  );
}

export function emptyFeed(pattern = '', role: FeedRole | null = null): FeedRow {
  return {
    uid: nextFeedUid(),
    id: pattern ? slugPattern(pattern) : '',
    label: '',
    pattern,
    role,
    suggested: null,
    suggestedWhy: null,
    enabled: true,
    query: '',
    severityFloor: null,
    correlate: true,
    autoInvestigate: null,
    pollInterval: null,
    fieldMapping: {},
    messageField: '',
  };
}

function coerceRole(v: unknown): FeedRole | null {
  return v === 'alerts' || v === 'ignore' || v === 'events' ? v : null;
}

/** The role-derived auto-investigate default when `auto_investigate` is unset. */
export function derivedAutoInvestigate(row: Pick<FeedRow, 'role' | 'correlate'>): boolean {
  if (row.role === 'ignore') return false;
  if (row.role === 'alerts') return true;
  return row.correlate;
}

/**
 * The feed rows of a stored config. A bare string or a dict without `role` reads as "role
 * not declared" (`null`), so the editor asks for it (D40); an un-fed source has no rows.
 */
export function deriveFeeds(cfg: Record<string, unknown>): FeedRow[] {
  const existing = cfg.index_patterns;
  const rows: FeedRow[] = [];
  if (!Array.isArray(existing)) return rows;
  for (const item of existing) {
    if (typeof item === 'string' && item.trim()) {
      rows.push(emptyFeed(item.trim(), null));
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<IndexPattern> & Record<string, unknown>;
    if (typeof p.pattern !== 'string' || !p.pattern.trim()) continue;
    const pattern = p.pattern.trim();
    const role = coerceRole(p.role);
    const legacyAuto = p.auto_correlate !== false;
    const hasCorrelate = typeof p.correlate === 'boolean';
    const correlate = hasCorrelate ? (p.correlate as boolean) : legacyAuto || role === 'alerts';
    const autoInvestigate = typeof p.auto_investigate === 'boolean' ? p.auto_investigate : null;
    rows.push({
      uid: nextFeedUid(),
      id: typeof p.id === 'string' && p.id ? p.id : slugPattern(pattern),
      label: typeof p.label === 'string' ? p.label : '',
      pattern,
      role,
      suggested: null,
      suggestedWhy: null,
      enabled: p.enabled !== false,
      query: typeof p.query === 'string' ? p.query : '',
      severityFloor:
        typeof p.severity_floor === 'number' && p.severity_floor >= 1 && p.severity_floor <= 6 ? p.severity_floor : null,
      correlate,
      autoInvestigate,
      pollInterval:
        typeof p.poll_interval_seconds === 'number' && p.poll_interval_seconds > 0 ? p.poll_interval_seconds : null,
      fieldMapping: p.field_mapping && typeof p.field_mapping === 'object' ? (p.field_mapping as FieldMappingsExtra) : {},
      messageField: typeof p.message_field === 'string' ? p.message_field : '',
    });
  }
  return rows;
}

const FEED_MAPPING_KEYS: (keyof FieldMappingsExtra)[] = [
  'source_ip_field',
  'user_field',
  'host_field',
  'message_field',
  'severity_field',
  'rule_field',
];

/**
 * One feed row as its stored `index_patterns` entry (only non-default fields written). A
 * feed whose role was never declared (a disabled legacy entry, which a save does not ask
 * about) is stored without `role`, so it stays undeclared and keeps the Round 10 routing
 * until someone chooses its role (D40, D41); a save never declares it as Events by itself.
 */
export function feedToWire(row: FeedRow): IndexPattern {
  const pattern = row.pattern.trim();
  // The routing an undeclared feed keeps reads it as events (the backend's default).
  const role = row.role ?? 'events';
  const wire: IndexPattern = { pattern, auto_correlate: derivedAutoInvestigate({ role, correlate: row.correlate }) };
  if (row.role != null) wire.role = row.role;
  const id = (row.id || slugPattern(pattern)).trim();
  if (id) wire.id = id;
  if (row.label.trim()) wire.label = row.label.trim();
  if (!row.enabled) wire.enabled = false;
  if (row.query.trim()) wire.query = row.query.trim();
  if (row.severityFloor != null) wire.severity_floor = row.severityFloor;
  if (!row.correlate) wire.correlate = false;
  if (row.autoInvestigate !== null) wire.auto_investigate = row.autoInvestigate;
  if (row.pollInterval != null) wire.poll_interval_seconds = row.pollInterval;
  if (row.messageField.trim()) wire.message_field = row.messageField.trim();
  const fm: FieldMappingsExtra = {};
  for (const key of FEED_MAPPING_KEYS) {
    const v = (row.fieldMapping[key] || '').trim();
    if (v) fm[key] = v;
  }
  if (Object.keys(fm).length) wire.field_mapping = fm;
  return wire;
}

/* ------------------------------------------------------------------ draft --- */

export interface SourceDraft {
  sourceType: string;
  id: string;
  displayName: string;
  enabled: boolean;
  isPrimary: boolean;
  /** Manifest connection and receiver values (no mapping keys, no pattern). */
  config: Record<string, unknown>;
  /** Secret values typed in this draft; never pre-filled. */
  secrets: Record<string, string>;
  /** The un-fed pattern (`data_view_pattern`); used while `feeds` is empty. */
  pattern: string;
  feeds: FeedRow[];
  mappings: Record<MappingKey, string>;
  /** Keys whose value came from the retired Advanced settings (`field_mappings_extra`). */
  moved: MappingKey[];
  entityStrategy: string;
  autoCorrelate: boolean;
  /** Text: blank is "not declared" (the 0 to 100 identity). */
  severityScaleMax: string;
  /** "This deployment's Elasticsearch connection" (a blank URL, the deployment's client). */
  useDeployment: boolean;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

/** A draft from a stored source, or a new draft for a connector. */
export function draftFrom(manifest: ConnectorManifest, source?: SourceInstance | null): SourceDraft {
  const cfg = { ...((source?.config as Record<string, unknown>) ?? {}) };
  const fme = (cfg.field_mappings_extra && typeof cfg.field_mappings_extra === 'object'
    ? (cfg.field_mappings_extra as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const mappings = {} as Record<MappingKey, string>;
  const moved: MappingKey[] = [];
  for (const key of MAPPING_KEYS) {
    const extra = str(fme[key]).trim();
    if (extra) {
      mappings[key] = extra;
      moved.push(key);
    } else {
      mappings[key] = str(cfg[key]).trim();
    }
  }
  const config: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg)) {
    if ((MAPPING_KEYS as readonly string[]).includes(k)) continue;
    config[k] = v;
  }
  const feeds = deriveFeeds(cfg);
  const pull = manifestIsPull(manifest, source ?? undefined);
  return {
    sourceType: manifest.source_type,
    id: source?.id ?? '',
    displayName: source?.display_name ?? manifest.display_name,
    enabled: source?.enabled ?? true,
    isPrimary: source?.is_primary ?? false,
    config,
    secrets: {},
    pattern: pull ? str(cfg.data_view_pattern) || (source ? '' : manifestDefault(manifest, 'data_view_pattern')) : '',
    feeds,
    mappings,
    moved,
    entityStrategy: str(cfg.entity_strategy) || 'auto',
    autoCorrelate: cfg.auto_correlate !== false,
    severityScaleMax: source?.severity_scale_max != null ? String(source.severity_scale_max) : '',
    useDeployment: false,
  };
}

/** Fold a draft into the stored `config` (sources SPEC 5.5). */
export function draftConfig(draft: SourceDraft, manifest: ConnectorManifest): Record<string, unknown> {
  const cfg: Record<string, unknown> = { ...draft.config };
  const pull = manifestIsPull(manifest);
  if (pull) {
    const feeds = draft.feeds.filter((f) => f.pattern.trim()).map(feedToWire);
    if (feeds.length) {
      cfg.index_patterns = feeds;
      const readable = feeds.filter((f) => f.role !== 'ignore').map((f) => f.pattern);
      cfg.data_view_pattern = (readable.length ? readable : [feeds[0].pattern]).join(',');
    } else {
      delete cfg.index_patterns;
      const p = draft.pattern.trim();
      if (p) cfg.data_view_pattern = p;
      else delete cfg.data_view_pattern;
    }
  }
  if (draft.useDeployment) {
    delete cfg.es_url;
    delete cfg.es_ca_cert;
  }
  for (const key of MAPPING_KEYS) {
    const v = (draft.mappings[key] ?? '').trim();
    if (v) cfg[key] = v;
    else delete cfg[key];
  }
  const fme = cfg.field_mappings_extra && typeof cfg.field_mappings_extra === 'object'
    ? { ...(cfg.field_mappings_extra as Record<string, unknown>) }
    : null;
  if (fme) {
    for (const key of MAPPING_KEYS) delete fme[key];
    if (Object.keys(fme).length) cfg.field_mappings_extra = fme;
    else delete cfg.field_mappings_extra;
  }
  const es = (draft.entityStrategy || 'auto').trim();
  if (es && es !== 'auto') cfg.entity_strategy = es;
  else delete cfg.entity_strategy;
  if (draft.autoCorrelate) delete cfg.auto_correlate;
  else cfg.auto_correlate = false;
  // Round 21 (SRC R1): the server answers 422 to a key this kind of connector refuses, also
  // after a type change, so a key carried forward from another connector is dropped here:
  // a records list field outside the JSON payload receivers, severity values on a pull source.
  if (pull || manifest.source_type === 'syslog') delete cfg.records_path;
  if (pull) delete cfg.severity_value_map;
  return cfg;
}

/** The secret values typed in this draft (blank ones dropped). */
export function draftSecrets(draft: SourceDraft): Record<string, string> {
  return Object.fromEntries(Object.entries(draft.secrets).filter(([, v]) => typeof v === 'string' && v.trim() !== ''));
}

export interface DraftProblem {
  field: string;
  sentence: string;
}

/**
 * `scheme://host:port` of a URL (host lower-cased, the port defaulted, no credentials), the
 * server's `endpoint_of`; a blank URL is `''`, one that does not parse its trimmed text.
 */
export function endpointOf(url: unknown): string {
  const text = typeof url === 'string' ? url.trim() : '';
  if (!text) return '';
  try {
    const u = new URL(text);
    const scheme = u.protocol.replace(/:$/, '').toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return text.toLowerCase();
    const port = u.port || (scheme === 'https' ? '443' : '80');
    return `${scheme}://${u.hostname.toLowerCase()}:${port}`;
  } catch {
    return text.toLowerCase();
  }
}

/**
 * S17 (SRC-C1): a saved key never follows its source to a new address. Editing a saved
 * source's address needs the key for that address (the server refuses the save otherwise);
 * choosing the deployment's connection clears the saved key on save instead.
 */
export function keyAddressProblem(
  draft: SourceDraft,
  manifest: ConnectorManifest,
  configuredSecrets: string[],
  savedConfig: Record<string, unknown> | null | undefined,
): DraftProblem | null {
  if (!savedConfig || draft.useDeployment || !configuredSecrets.includes('es_api_key')) return null;
  if ((draft.secrets.es_api_key ?? '').trim()) return null;
  if (endpointOf(draft.config.es_url) === endpointOf(savedConfig.es_url)) return null;
  const label = connectionFields(manifest).find((f) => f.key === 'es_api_key')?.label ?? 'API key (read-only)';
  return { field: 'es_api_key', sentence: `Enter the ${label} for this address. A saved key is never sent to a new address.` };
}

/* -------------------------------------------------------- syslog ports --- */

/** A manifest field's raw default (a number stays a number), else `undefined`. */
function fieldDefault(manifest: ConnectorManifest | null, key: string): unknown {
  return [...(manifest?.auth_fields ?? []), ...(manifest?.config_fields ?? [])].find((f) => f.key === key)?.default;
}

interface Listener {
  port: number;
  socket: 'udp' | 'tcp';
  bind: string;
}

/** Where a syslog source listens, its unsaved values read as the manifest's defaults (514, UDP, all addresses). */
export function syslogListener(config: Record<string, unknown> | null | undefined, manifest: ConnectorManifest | null): Listener {
  const cfg = config ?? {};
  const rawPort = cfg.port ?? fieldDefault(manifest, 'port') ?? 514;
  const port = Number(rawPort);
  const protocol = String(cfg.protocol ?? fieldDefault(manifest, 'protocol') ?? 'udp').toLowerCase();
  const bind = String(cfg.bind_host ?? fieldDefault(manifest, 'bind_host') ?? '0.0.0.0').trim() || '0.0.0.0';
  return { port: Number.isFinite(port) ? port : 514, socket: protocol === 'udp' ? 'udp' : 'tcp', bind };
}

const ANY_ADDRESS = new Set(['0.0.0.0', '::', '[::]']);

/**
 * SRC-D6: two enabled syslog sources on one port, socket class (UDP, or TCP and TLS together)
 * and an overlapping bind address cannot both listen. The source being edited is left out by
 * its id; a disabled source never binds. The server does not check this (the receiver's R4
 * check reports a listener that could not bind), so the Console says it before the save.
 */
export function syslogPortProblem(
  draft: SourceDraft,
  manifest: ConnectorManifest,
  sources: readonly SourceInstance[] | null | undefined,
): DraftProblem | null {
  if (manifest.source_type !== 'syslog' || !draft.enabled || !sources?.length) return null;
  const mine = syslogListener(draft.config, manifest);
  for (const other of sources) {
    if (other.source_type !== 'syslog' || other.id === draft.id || other.enabled === false || other.demo === true) continue;
    const theirs = syslogListener(other.config as Record<string, unknown> | undefined, manifest);
    if (theirs.port !== mine.port || theirs.socket !== mine.socket) continue;
    const overlap = theirs.bind === mine.bind || ANY_ADDRESS.has(theirs.bind) || ANY_ADDRESS.has(mine.bind);
    if (!overlap) continue;
    const name = other.display_name || other.id;
    return {
      field: 'port',
      sentence: `${name} already listens on ${mine.socket === 'udp' ? 'UDP' : 'TCP'} port ${mine.port}. Choose another port.`,
    };
  }
  return null;
}

/**
 * SRC-D6 on the writes that only turn a saved source on (the list's switch, its bulk Turn on
 * and the source page's menu): the same check a save makes, on the stored config. `others` are
 * the sources as they will be, so a bulk Turn on also checks the ones it has just turned on.
 */
export function enableConflict(
  source: SourceInstance,
  manifest: ConnectorManifest | null | undefined,
  others: readonly SourceInstance[],
): DraftProblem | null {
  if (!manifest || source.source_type !== 'syslog' || source.demo === true) return null;
  return syslogPortProblem({ ...draftFrom(manifest, source), enabled: true }, manifest, others);
}

/** Problems that keep a draft from saving: a required field, a feed without a role, a ceiling, a taken port. */
export function draftProblems(
  draft: SourceDraft,
  manifest: ConnectorManifest,
  configuredSecrets: string[] = [],
  savedConfig?: Record<string, unknown> | null,
  sources?: readonly SourceInstance[] | null,
): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const moved = keyAddressProblem(draft, manifest, configuredSecrets, savedConfig);
  if (moved) problems.push(moved);
  const port = syslogPortProblem(draft, manifest, sources);
  if (port) problems.push(port);
  for (const f of connectionFields(manifest)) {
    if (!f.required) continue;
    if (draft.useDeployment && (f.key === 'es_url' || f.key === 'es_api_key')) continue;
    const missing = f.secret
      ? !draft.secrets[f.key] && !configuredSecrets.includes(f.key)
      : draft.config[f.key] === undefined || draft.config[f.key] === null || draft.config[f.key] === '';
    if (missing && f.default == null) problems.push({ field: f.key, sentence: `${f.label} is required.` });
  }
  if (manifestIsPull(manifest)) {
    if (!draft.feeds.length && !draft.pattern.trim()) {
      problems.push({ field: 'data_view_pattern', sentence: 'Enter the index pattern this source reads.' });
    }
    draft.feeds.forEach((f, i) => {
      if (!f.pattern.trim()) return;
      if (f.enabled && f.role == null) {
        problems.push({ field: `feed-${i}-role`, sentence: `Choose a role for feed ${i + 1} (${f.pattern.trim()}).` });
      }
    });
  }
  const raw = draft.severityScaleMax.trim();
  if (raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      problems.push({ field: 'severity_scale_max', sentence: 'Severity ladder maximum must be a number greater than 0.' });
    }
  }
  return problems;
}

/** The declared ceiling: `null` clears it, a number declares it. */
export function draftCeiling(draft: SourceDraft): number | null {
  const raw = draft.severityScaleMax.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A stable text of a draft, for the dirty check. */
export function draftKey(draft: SourceDraft | null): string {
  if (!draft) return '';
  const { feeds, ...rest } = draft;
  return JSON.stringify({ ...rest, feeds: feeds.map(({ uid: _uid, suggested: _s, suggestedWhy: _w, ...f }) => f) });
}

/** A URL-safe id from a display name, with a short suffix so two names never collide. */
export function newSourceId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48)
      .replace(/^-+|-+$/g, '') || 'source';
  return `${slug}-${Date.now().toString(36).slice(-4)}`;
}

/* ------------------------------------------------------------- test fixes --- */

/**
 * Apply a one-click fix from a check to a draft (F5). Never saves: the change stays in
 * the draft until the person saves. `set_feed_role` on the synthetic feed (`""`) splits
 * an un-fed source into an Alerts feed and an Events feed on its pattern.
 */
export function applyFix(draft: SourceDraft, fix: SourceTestFix): SourceDraft {
  const value = String(fix.value);
  switch (fix.kind) {
    case 'set_time_field':
      return { ...draft, mappings: { ...draft.mappings, time_field: value } };
    case 'set_mapping': {
      const key = (fix.field ?? '') as MappingKey;
      if (!(MAPPING_KEYS as readonly string[]).includes(key)) return draft;
      return { ...draft, mappings: { ...draft.mappings, [key]: value } };
    }
    case 'set_severity_scale':
      return { ...draft, severityScaleMax: value };
    case 'set_pattern': {
      if (!fix.feed_id) return { ...draft, pattern: value };
      return {
        ...draft,
        feeds: draft.feeds.map((f) => (f.id === fix.feed_id ? { ...f, pattern: value } : f)),
      };
    }
    case 'set_feed_role': {
      const role = coerceRole(value);
      if (!role) return draft;
      if (!fix.feed_id) return splitIntoFeeds(draft, role);
      return { ...draft, feeds: draft.feeds.map((f) => (f.id === fix.feed_id ? { ...f, role } : f)) };
    }
    default:
      return draft;
  }
}

/** Turn an un-fed source into feeds on its pattern (an Alerts and an Events feed). */
export function splitIntoFeeds(draft: SourceDraft, suggested: FeedRole | null = null): SourceDraft {
  if (draft.feeds.length) return draft;
  const pattern = draft.pattern.trim() || '*';
  const alerts = { ...emptyFeed(pattern, 'alerts'), id: 'alerts', label: 'Alerts', query: 'event.kind:(alert OR signal)' };
  const events = { ...emptyFeed(pattern, 'events'), id: 'events', label: 'Events', query: 'NOT event.kind:(alert OR signal)' };
  if (suggested) {
    alerts.suggested = 'alerts';
    events.suggested = 'events';
  }
  return { ...draft, feeds: [alerts, events] };
}

/** Pre-select a test's suggestions into a draft (only where a person has not chosen). */
export function applySuggestions(draft: SourceDraft, s: SourceTestSuggestions | null, why?: Record<string, string>): SourceDraft {
  if (!s) return draft;
  const mappings = { ...draft.mappings };
  if (s.time_field && !mappings.time_field) mappings.time_field = s.time_field;
  for (const [k, v] of Object.entries(s.mappings ?? {})) {
    if ((MAPPING_KEYS as readonly string[]).includes(k) && v && !mappings[k as MappingKey]) mappings[k as MappingKey] = v;
  }
  const feeds = draft.feeds.map((f) => {
    const sug = coerceRole(s.roles?.[f.id]);
    if (!sug) return f;
    return { ...f, suggested: sug, suggestedWhy: why?.[f.id] ?? null, role: f.role ?? sug };
  });
  return {
    ...draft,
    mappings,
    feeds,
    severityScaleMax: !draft.severityScaleMax && s.severity_scale_max ? String(s.severity_scale_max) : draft.severityScaleMax,
  };
}
