/**
 * Round 19 SRC (sources SPEC 5.5, D40): the source draft. One place for mappings (a value
 * from the retired Advanced settings moves to the source's own mapping on save, pull and
 * push), all eight keys from suggestions, a feed role a person must choose, an un-fed
 * source that stays un-fed, fixes that change only the draft, and the severity ladder's
 * three states (ported from the retired SourceEditor tests).
 */
import { describe, expect, it } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';
import {
  applyFix,
  applySuggestions,
  connectionFields,
  draftCeiling,
  draftConfig,
  draftFrom,
  draftProblems,
  feedToWire,
  MAPPING_KEYS,
  splitIntoFeeds,
  syslogPortProblem,
  enableConflict,
} from '../draft';
import { applyMappingSuggestions } from '../sections/FieldMappingSection';

const ES: ConnectorManifest = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [
    { key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true, default: 'all-logs-*' },
    { key: 'time_field', label: 'Timestamp field', type: 'string', default: '@timestamp' },
    { key: 'user_field', label: 'User field', type: 'string', default: 'user.name' },
  ],
} as unknown as ConnectorManifest;

const HOOK: ConnectorManifest = {
  source_type: 'webhook',
  display_name: 'Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  auth_fields: [{ key: 'token', label: 'Bearer token', type: 'password', secret: true }],
  config_fields: [{ key: 'auth_mode', label: 'Authentication', type: 'select', options: ['none', 'bearer'] }],
} as unknown as ConnectorManifest;

const saved = (config: Record<string, unknown>, extra: Partial<SourceInstance> = {}): SourceInstance => ({
  id: 'es-1',
  source_type: 'elasticsearch',
  ingest_mode: 'pull',
  enabled: true,
  config,
  ...extra,
});

describe('one place for mappings', () => {
  it('never shows a mapping key or the pattern in Connection', () => {
    expect(connectionFields(ES).map((f) => f.key)).toEqual(['es_url', 'es_api_key']);
  });

  it('shows an Advanced value as the effective one and moves it to config on save (pull)', () => {
    const d = draftFrom(ES, saved({ user_field: 'actor', field_mappings_extra: { user_field: 'user.email', host_field: 'agent.name' } }));
    expect(d.mappings.user_field).toBe('user.email');
    expect(d.moved).toEqual(expect.arrayContaining(['user_field', 'host_field']));
    const cfg = draftConfig(d, ES);
    expect(cfg.user_field).toBe('user.email');
    expect(cfg.host_field).toBe('agent.name');
    expect(cfg.field_mappings_extra).toBeUndefined();
  });

  it('moves an Advanced value for a push source too, and keeps unknown keys', () => {
    const d = draftFrom(HOOK, {
      id: 'wh',
      source_type: 'webhook',
      ingest_mode: 'push_http',
      config: { field_mappings_extra: { source_ip_field: 'client.addr', other: 'x' } },
    });
    const cfg = draftConfig(d, HOOK);
    expect(cfg.source_ip_field).toBe('client.addr');
    expect(cfg.field_mappings_extra).toEqual({ other: 'x' });
    expect(cfg.index_patterns).toBeUndefined();
  });

  it('applies all eight suggested keys to empty mappings only', () => {
    const d = draftFrom(ES, saved({ user_field: 'actor' }));
    const all = Object.fromEntries(MAPPING_KEYS.map((k) => [k, `s.${k}`]));
    const { draft, filled } = applyMappingSuggestions(d, all);
    expect(filled).toHaveLength(7);
    expect(draft.mappings.user_field).toBe('actor');
    expect(draft.mappings.time_field).toBe('s.time_field');
    expect(draft.mappings.rule_name_field).toBe('s.rule_name_field');
  });
});

describe('feeds (D40)', () => {
  it('keeps a stored feed without a role as "not declared" and asks for one', () => {
    const d = draftFrom(ES, saved({ index_patterns: ['logs-*'] }));
    expect(d.feeds[0].role).toBeNull();
    expect(draftProblems({ ...d, config: { es_url: 'https://x:9200' } }, ES).map((p) => p.field)).toContain('feed-0-role');
  });

  it('writes a chosen role and only non-default fields', () => {
    const d = draftFrom(ES, saved({ index_patterns: [{ pattern: 'alerts-*', role: 'alerts' }] }));
    expect(feedToWire(d.feeds[0])).toEqual({ pattern: 'alerts-*', role: 'alerts', auto_correlate: true, id: 'alerts' });
  });

  it('saves a disabled feed without a role as still not declared, never as Events (BE-SEAM-9)', () => {
    const d = draftFrom(
      ES,
      saved({ index_patterns: [{ pattern: 'winlogbeat-*', id: 'win', enabled: false }, { pattern: 'alerts-*', role: 'alerts' }] }),
    );
    expect(d.feeds[0]).toMatchObject({ role: null, enabled: false });
    // A disabled feed is not asked for its role, so the source saves...
    expect(draftProblems({ ...d, config: { es_url: 'https://x:9200' } }, ES).map((p) => p.field)).not.toContain('feed-0-role');
    // ...and the feed is stored with no role: it stays undeclared (D40, D41).
    const [win, alerts] = draftConfig(d, ES).index_patterns as Array<Record<string, unknown>>;
    expect(win).toEqual({ pattern: 'winlogbeat-*', id: 'win', enabled: false, auto_correlate: true });
    expect('role' in win).toBe(false);
    expect(alerts.role).toBe('alerts');
    // Read back, it is still not declared, and turning it on asks for its role.
    const again = draftFrom(ES, saved({ index_patterns: [win] }));
    expect(again.feeds[0].role).toBeNull();
    const on = { ...again, config: { es_url: 'https://x:9200' }, feeds: [{ ...again.feeds[0], enabled: true }] };
    expect(draftProblems(on, ES).map((p) => p.field)).toContain('feed-0-role');
  });

  it('keeps an un-fed source un-fed, its pattern in data_view_pattern', () => {
    const d = draftFrom(ES, saved({ data_view_pattern: 'logs-demo-*' }));
    expect(d.feeds).toEqual([]);
    const cfg = draftConfig(d, ES);
    expect(cfg.data_view_pattern).toBe('logs-demo-*');
    expect(cfg.index_patterns).toBeUndefined();
  });

  it('splits an un-fed source into an Alerts feed and an Events feed', () => {
    const d = splitIntoFeeds(draftFrom(ES, saved({ data_view_pattern: 'logs-*' })), 'events');
    expect(d.feeds.map((f) => [f.id, f.role, f.pattern])).toEqual([
      ['alerts', 'alerts', 'logs-*'],
      ['events', 'events', 'logs-*'],
    ]);
    expect(draftConfig(d, ES).data_view_pattern).toBe('logs-*,logs-*');
  });

  it('pre-selects a suggested role only where nobody chose one', () => {
    const d = draftFrom(ES, saved({ index_patterns: [{ pattern: 'a-*', id: 'a' }, { pattern: 'b-*', id: 'b', role: 'events' }] }));
    const s = applySuggestions(d, { time_field: null, roles: { a: 'alerts', b: 'alerts' }, mappings: {}, severity_scale_max: 16, patterns: [] });
    expect(s.feeds[0]).toMatchObject({ role: 'alerts', suggested: 'alerts' });
    expect(s.feeds[1]).toMatchObject({ role: 'events', suggested: 'alerts' });
    expect(s.severityScaleMax).toBe('16');
  });
});

describe('fixes change only the draft (F5)', () => {
  const d = draftFrom(ES, saved({ index_patterns: [{ pattern: 'logs-2026.12.13', id: 'f1', role: 'events' }] }));
  it('applies each kind', () => {
    expect(applyFix(d, { kind: 'set_time_field', feed_id: null, field: null, value: 'event.created', label: 'x' }).mappings.time_field).toBe('event.created');
    expect(applyFix(d, { kind: 'set_mapping', feed_id: null, field: 'host_field', value: 'agent.name', label: 'x' }).mappings.host_field).toBe('agent.name');
    expect(applyFix(d, { kind: 'set_severity_scale', feed_id: null, field: null, value: 16, label: 'x' }).severityScaleMax).toBe('16');
    expect(applyFix(d, { kind: 'set_pattern', feed_id: 'f1', field: null, value: 'logs-*', label: 'x' }).feeds[0].pattern).toBe('logs-*');
    expect(applyFix(d, { kind: 'set_feed_role', feed_id: 'f1', field: null, value: 'alerts', label: 'x' }).feeds[0].role).toBe('alerts');
  });
  it('ignores a mapping key it does not know', () => {
    expect(applyFix(d, { kind: 'set_mapping', feed_id: null, field: 'not_a_key', value: 'x', label: 'x' })).toBe(d);
  });
});

describe('the severity ladder (three states)', () => {
  it('reads blank as "not declared" and a number as declared', () => {
    const d = draftFrom(ES, saved({}, { severity_scale_max: 16 }));
    expect(d.severityScaleMax).toBe('16');
    expect(draftCeiling(d)).toBe(16);
    expect(draftCeiling({ ...d, severityScaleMax: '' })).toBeNull();
  });
  it('refuses a ceiling of zero or below before it reaches the API', () => {
    const d = { ...draftFrom(ES, saved({ data_view_pattern: 'x' })), config: { es_url: 'https://x:9200' } };
    expect(draftProblems({ ...d, severityScaleMax: '0' }, ES).map((p) => p.field)).toContain('severity_scale_max');
  });
});

describe('use the deployment connection', () => {
  it('drops the URL and CA and needs no URL', () => {
    const d = { ...draftFrom(ES, null), useDeployment: true, config: { es_url: 'https://old:9200', es_ca_cert: 'x' } };
    const cfg = draftConfig(d, ES);
    expect(cfg.es_url).toBeUndefined();
    expect(cfg.es_ca_cert).toBeUndefined();
    expect(draftProblems(d, ES).map((p) => p.field)).not.toContain('es_url');
  });

  it('asks for the key when a saved address changes (S17, SRC-C1)', () => {
    const saved = { es_url: 'https://siem.corp.example:9200', data_view_pattern: 'logs-*' };
    const source = { id: 'corp', source_type: 'elasticsearch', display_name: 'Corp', enabled: true, is_primary: false,
      ingest_mode: 'pull', config: saved, configured_secrets: ['es_api_key'] } as unknown as SourceInstance;
    const base = draftFrom(ES, source);
    const sentence = 'Enter the API key (read-only) for this address. A saved key is never sent to a new address.';
    // The same address in another spelling is not a change.
    expect(draftProblems({ ...base, config: { ...base.config, es_url: 'https://SIEM.corp.example:9200/' } }, ES, ['es_api_key'], saved)
      .map((p) => p.sentence)).not.toContain(sentence);
    const moved = { ...base, config: { ...base.config, es_url: 'https://attacker.example:9200' } };
    expect(draftProblems(moved, ES, ['es_api_key'], saved)).toContainEqual({ field: 'es_api_key', sentence });
    // A new key for the new address, or the deployment's connection, saves.
    expect(draftProblems({ ...moved, secrets: { es_api_key: 'new' } }, ES, ['es_api_key'], saved).map((p) => p.field)).not.toContain('es_api_key');
    expect(draftProblems({ ...moved, useDeployment: true }, ES, ['es_api_key'], saved).map((p) => p.field)).not.toContain('es_api_key');
    // A new source has no saved key to keep.
    expect(draftProblems(moved, ES, [], null).map((p) => p.field)).not.toContain('es_api_key');
  });
});

describe('syslog port conflicts (SRC-D6)', () => {
  const SYSLOG_M = {
    source_type: 'syslog',
    display_name: 'Syslog',
    category: 'transport',
    ingest_modes: ['push_syslog'],
    auth_fields: [],
    config_fields: [
      { key: 'bind_host', label: 'Listen address', type: 'string', default: '0.0.0.0' },
      { key: 'port', label: 'Port', type: 'int', default: 514 },
      { key: 'protocol', label: 'Protocol', type: 'select', default: 'udp', options: ['udp', 'tcp', 'tls'] },
    ],
  } as unknown as ConnectorManifest;
  const other = (config: Record<string, unknown>, extra: Partial<SourceInstance> = {}): SourceInstance =>
    ({ id: 'fw-a', source_type: 'syslog', display_name: 'Edge firewalls', enabled: true, config, ...extra }) as SourceInstance;
  const draftWith = (config: Record<string, unknown>) => ({ ...draftFrom(SYSLOG_M, null), id: 'fw-b', config });

  it('reads unsaved values as the defaults, 514 and UDP on every address', () => {
    expect(syslogPortProblem(draftWith({}), SYSLOG_M, [other({})])?.sentence).toBe(
      'Edge firewalls already listens on UDP port 514. Choose another port.',
    );
  });

  it('tells UDP from TCP, and counts TLS as TCP', () => {
    expect(syslogPortProblem(draftWith({ protocol: 'tcp' }), SYSLOG_M, [other({ protocol: 'udp' })])).toBeNull();
    expect(syslogPortProblem(draftWith({ protocol: 'tls', port: 6514 }), SYSLOG_M, [other({ protocol: 'tcp', port: 6514 })])?.sentence).toBe(
      'Edge firewalls already listens on TCP port 6514. Choose another port.',
    );
  });

  it('ignores a turned off source and the source being edited', () => {
    expect(syslogPortProblem(draftWith({}), SYSLOG_M, [other({}, { enabled: false })])).toBeNull();
    expect(syslogPortProblem(draftWith({}), SYSLOG_M, [other({}, { id: 'fw-b' })])).toBeNull();
  });

  it('overlaps every address with a specific one, and two specific addresses do not conflict', () => {
    expect(syslogPortProblem(draftWith({ bind_host: '192.0.2.10' }), SYSLOG_M, [other({ bind_host: '0.0.0.0' })])).not.toBeNull();
    expect(syslogPortProblem(draftWith({ bind_host: '192.0.2.10' }), SYSLOG_M, [other({ bind_host: '192.0.2.11' })])).toBeNull();
  });

  it('is one of the problems that keep the draft from saving', () => {
    const problems = draftProblems(draftWith({}), SYSLOG_M, [], null, [other({})]);
    expect(problems.find((p) => p.field === 'port')).toBeDefined();
  });

  it('also stops turning a saved source on, which is a save too (SRC2 C1)', () => {
    const off = other({}, { id: 'fw-b', display_name: 'Core switches', enabled: false });
    expect(enableConflict(off, SYSLOG_M, [other({}), off])?.sentence).toBe('Edge firewalls already listens on UDP port 514. Choose another port.');
    expect(enableConflict(off, SYSLOG_M, [other({ port: 5514 }), off])).toBeNull();
    expect(enableConflict({ ...off, demo: true }, SYSLOG_M, [other({}), off])).toBeNull();
    expect(enableConflict(off, null, [other({}), off])).toBeNull();
  });
});

describe('keys a connector refuses after a type change (SRC R1)', () => {
  it('drops records_path for pull and syslog and severity_value_map for pull, keeping them for JSON receivers', () => {
    const carried = { records_path: 'Records', severity_value_map: { '1': 75 } };
    const pull = { ...draftFrom(ES, null), pattern: 'logs-*', config: { ...carried } };
    expect(draftConfig(pull, ES)).not.toHaveProperty('records_path');
    expect(draftConfig(pull, ES)).not.toHaveProperty('severity_value_map');
    const SYSLOG_M = { source_type: 'syslog', display_name: 'Syslog', category: 'transport', ingest_modes: ['push_syslog'], auth_fields: [], config_fields: [] } as unknown as ConnectorManifest;
    const syslog = { ...draftFrom(SYSLOG_M, null), config: { ...carried } };
    expect(draftConfig(syslog, SYSLOG_M)).not.toHaveProperty('records_path');
    expect(draftConfig(syslog, SYSLOG_M)).toHaveProperty('severity_value_map');
    const HOOK_M = { source_type: 'webhook', display_name: 'Webhook', category: 'transport', ingest_modes: ['push_http'], auth_fields: [], config_fields: [] } as unknown as ConnectorManifest;
    const hook = { ...draftFrom(HOOK_M, null), config: { ...carried } };
    expect(draftConfig(hook, HOOK_M)).toMatchObject(carried);
  });

  it('keeps a stored format_hint the manifest does not list (an older Console reading newer data)', () => {
    const OLD = {
      source_type: 'syslog', display_name: 'Syslog', category: 'transport', ingest_modes: ['push_syslog'], auth_fields: [],
      config_fields: [{ key: 'format_hint', label: 'Format', type: 'select', default: 'auto', options: ['auto', 'syslog5424'] }],
    } as unknown as ConnectorManifest;
    const source = { id: 'fw', source_type: 'syslog', display_name: 'FW', enabled: true, config: { format_hint: 'cef', preset_id: 'fortinet-fortigate-cef' } } as SourceInstance;
    expect(draftConfig(draftFrom(OLD, source), OLD)).toMatchObject({ format_hint: 'cef', preset_id: 'fortinet-fortigate-cef' });
  });
});
