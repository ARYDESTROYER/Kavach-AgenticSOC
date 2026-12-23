/**
 * Round 21 SRC part 2 (SPEC 6.1, 6.2, 13.2): presets in the Console. `applyPreset` seeds a new
 * draft with the preset's config, `preset_id`, its role for a push connector only, its field
 * mapping, its ladder maximum, its pattern for a pull connector and its name, and never writes a
 * manifest default; the saved body holds those; "Use the plain connector instead" keeps what the
 * person typed; "Not built yet" is computed from the known types without a manifest.
 */
import { describe, expect, it } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';
import { draftConfig, draftFrom } from '../draft';
import {
  applyPreset,
  capabilityExplanation,
  evidenceFieldsSentence,
  notBuiltYet,
  plainDraft,
  presetById,
  presetEntries,
  presetGroupLabel,
  presetOfSource,
  serverHasPresets,
  storedPresetId,
} from '../presets';
import { presetLinkHref } from '../add/PresetSetup';
import { ELASTIC, FORTIGATE, SURICATA, SYSLOG, WEBHOOK, WINDOWS } from './preset-fixtures';

describe('applyPreset', () => {
  it('seeds a push draft with the config, preset id, role, ceiling and name, and no manifest default', () => {
    const draft = applyPreset(draftFrom(SYSLOG, null), FORTIGATE, SYSLOG);
    expect(draft.config).toEqual({ protocol: 'tcp', port: 5515, framing: 'auto', format_hint: 'cef', preset_id: FORTIGATE.id, role: 'events' });
    expect(draft.severityScaleMax).toBe('8');
    expect(draft.displayName).toBe('Fortinet FortiGate (CEF)');
    // The manifest's bind_host default is never written into the saved body.
    const saved = draftConfig(draft, SYSLOG);
    expect(saved).not.toHaveProperty('bind_host');
    expect(saved).toMatchObject({ preset_id: FORTIGATE.id, role: 'events', format_hint: 'cef', port: 5515 });
  });

  it('copies nested config values, so editing the draft never changes the preset', () => {
    const draft = applyPreset(draftFrom(WEBHOOK, null), SURICATA, WEBHOOK);
    (draft.config.severity_value_map as Record<string, number>)['1'] = 99;
    expect((SURICATA.config.severity_value_map as Record<string, number>)['1']).toBe(75);
    expect(draft.severityScaleMax).toBe('');
  });

  it('gives a pull draft the pattern and no role key (a pull role lives on its feeds)', () => {
    const draft = applyPreset(draftFrom(ELASTIC, null), WINDOWS, ELASTIC);
    expect(draft.pattern).toBe('logs-system.security-*,winlogbeat-*');
    expect(draft.config).not.toHaveProperty('role');
    expect(draft.config.preset_id).toBe(WINDOWS.id);
  });

  it('fills the mapping fields the preset names', () => {
    const preset = { ...SURICATA, field_mapping: { source_ip_field: 'src_ip', rule_field: ' alert.signature_id ' } };
    const draft = applyPreset(draftFrom(WEBHOOK, null), preset, WEBHOOK);
    expect(draft.mappings.source_ip_field).toBe('src_ip');
    expect(draft.mappings.rule_field).toBe('alert.signature_id');
  });
});

describe('plainDraft', () => {
  it('keeps the id, typed secrets and a changed name; resets the preset name and drops preset_id', () => {
    const seeded = { ...applyPreset(draftFrom(SYSLOG, null), FORTIGATE, SYSLOG), id: 'fw-1', secrets: { token: 'typed' } };
    const plain = plainDraft(seeded, FORTIGATE, SYSLOG);
    expect(plain.id).toBe('fw-1');
    expect(plain.secrets).toEqual({ token: 'typed' });
    expect(plain.config).not.toHaveProperty('preset_id');
    expect(plain.config).not.toHaveProperty('role');
    expect(plain.displayName).toBe('Syslog');
    expect(plainDraft({ ...seeded, displayName: 'Edge firewalls' }, FORTIGATE, SYSLOG).displayName).toBe('Edge firewalls');
  });
});

describe('lookup', () => {
  it('lists presets only under their own base connector and ignores another type', () => {
    const odd = { ...WEBHOOK, presets: [SURICATA, { ...FORTIGATE }] } as ConnectorManifest;
    expect(presetEntries([SYSLOG, odd]).map((e) => e.preset.id)).toEqual([FORTIGATE.id, SURICATA.id]);
    expect(presetById([SYSLOG, WEBHOOK], 'webhook', FORTIGATE.id)).toBeNull();
    expect(presetById([SYSLOG, WEBHOOK], 'syslog', FORTIGATE.id)?.name).toBe(FORTIGATE.name);
    const source = { id: 's', source_type: 'webhook', display_name: 'x', enabled: true, config: { preset_id: FORTIGATE.id } };
    expect(presetOfSource(source, [SYSLOG, WEBHOOK])).toBeNull();
    expect(storedPresetId(source)).toBe(FORTIGATE.id);
    expect(storedPresetId({ config: {} })).toBeNull();
  });

  it('knows an older server lists no presets', () => {
    const { presets: _drop, ...bare } = SYSLOG as ConnectorManifest & { presets?: unknown };
    void _drop;
    expect(serverHasPresets([bare as ConnectorManifest])).toBe(false);
    expect(serverHasPresets([SYSLOG])).toBe(true);
  });

  it('names a group by category and explains each capability', () => {
    expect(presetGroupLabel('cloud_audit')).toBe('Cloud');
    expect(presetGroupLabel('threat_finding')).toBe('Cloud');
    expect(presetGroupLabel('ids')).toBe('Network monitoring');
    expect(capabilityExplanation({ capability: 'fields_mapped', unmapped_note: '' })).toMatch(/come from each record/);
    expect(capabilityExplanation({ capability: 'message_only', unmapped_note: '' })).toMatch(/Stored and searchable as text/);
    expect(capabilityExplanation({ capability: 'partly_mapped', unmapped_note: 'The rule is the log ID.' })).toBe('The rule is the log ID.');
  });
});

describe('notBuiltYet', () => {
  it('lists the reserved types without a manifest, and a manifest for splunk removes Splunk', () => {
    const without = notBuiltYet([SYSLOG]).map((m) => m.sourceType);
    expect(without).toContain('splunk');
    expect(without).not.toContain('syslog');
    expect(without).not.toContain('generic');
    const splunk = { ...SYSLOG, source_type: 'splunk' } as ConnectorManifest;
    expect(notBuiltYet([SYSLOG, splunk]).map((m) => m.sourceType)).not.toContain('splunk');
  });

  it('says nothing while no manifest is loaded, rather than listing every type (SRC2 C2)', () => {
    expect(notBuiltYet([])).toEqual([]);
  });
});

describe('preset links (SRC2 T2, #9 defence in depth)', () => {
  it('keeps an https page on a plain host, and turns help: into the Help Center article', () => {
    expect(presetLinkHref({ href: 'https://docs.fortinet.com/document/fortigate/7.4.1/x' })).toBe('https://docs.fortinet.com/document/fortigate/7.4.1/x');
    expect(presetLinkHref({ href: 'help:sources/presets#start-from-a-preset' })).toMatch(
      /^\/docs\/\d+\.\d+\/sources\/presets\/#start-from-a-preset$/,
    );
  });

  it.each([
    'javascript:alert(1)',
    'http://docs.fortinet.com/x',
    'https://user@docs.fortinet.com/x',
    'https://docs.fortinet.com:8443/x',
    'data:text/html,hi',
    '//docs.fortinet.com/x',
  ])('is never a link for %s', (href) => {
    expect(presetLinkHref({ href })).toBeNull();
  });
});

describe('evidenceFieldsSentence', () => {
  it('says the three cases: none, the wildcard, and a copy cut at 64', () => {
    expect(evidenceFieldsSentence([], ['a'])).toBeNull();
    expect(evidenceFieldsSentence(['x'], ['*'])).toBe('Your global list already includes every field, so nothing is added.');
    expect(evidenceFieldsSentence(['x', 'y'], ['a'])).toBe(
      'A copy of your global list as it is now, with 2 fields from the preset first. Later changes to the global list do not reach this source.',
    );
    const global = Array.from({ length: 64 }, (_, i) => `f${i}`);
    expect(evidenceFieldsSentence(['x'], global)).toMatch(/ 1 of your global fields is left out, because a source holds at most 64\.$/);
  });
});
