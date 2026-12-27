import { describe, expect, it } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';

import { connectorHasGuide, findGuide, guideIndexEntries, guidesForConnector } from '../lookup';

const manifest = (source_type: string, keys: string[]): ConnectorManifest => ({
  source_type,
  display_name: source_type,
  category: 'siem',
  auth_fields: keys.map((key) => ({ key, label: key, type: 'text' })),
  config_fields: [],
});

describe('findGuide (KGD SPEC 5.9)', () => {
  it('finds the exact source field target', () => {
    expect(findGuide('source', 'elasticsearch', 'es_api_key')?.guide).toBe('elasticsearch-read-key');
    expect(findGuide('source', 'elasticsearch', 'es_url')?.guide).toBe('elastic-cloud-endpoint');
  });

  it('matches an enrichment entry without a field for any of its fields', () => {
    expect(findGuide('enrichment', 'urlhaus', 'abusech_auth_key')?.guide).toBe('abusech-auth-key');
    expect(findGuide('enrichment', 'virustotal')?.guide).toBe('virustotal-key');
    expect(findGuide('enrichment', 'virustotal', 'any_field')?.guide).toBe('virustotal-key');
  });

  it('returns null for an unknown target or a source field without a guide', () => {
    expect(findGuide('source', 'elasticsearch', 'es_ca_cert')).toBeNull();
    expect(findGuide('source', 'syslog', 'port')).toBeNull();
    expect(findGuide('enrichment', 'shodan')).toBeNull();
    expect(findGuide('secret', 'embedding_api_key')).toBeNull();
  });

  it('lists a connector guides in field order, one per field', () => {
    const entries = guidesForConnector(manifest('elasticsearch', ['es_url', 'es_api_key', 'es_ca_cert']));
    expect(entries.map((e) => e.guide)).toEqual(['elastic-cloud-endpoint', 'elasticsearch-read-key']);
    expect(connectorHasGuide(manifest('syslog', ['host', 'port']))).toBe(false);
    expect(connectorHasGuide(manifest('webhook', ['auth', 'token']))).toBe(true);
  });

  it('holds an entry for every host target of SPEC 5.10', () => {
    const targets: Array<[Parameters<typeof findGuide>[0], string, string?]> = [
      ['source', 'elasticsearch', 'es_api_key'],
      ['source', 'elasticsearch', 'es_url'],
      ['source', 'webhook', 'token'],
      ['source', 'hec', 'token'],
      ['source', 'azure_event_hub', 'connection_string'],
      ['secret', 'es_api_key'],
      ['secret', 'openai_api_key'],
      ['secret', 'anthropic_api_key'],
      ['secret', 'abuseipdb_api_key'],
      ['secret', 'virustotal_api_key'],
      ['enrichment', 'virustotal'],
      ['enrichment', 'abuseipdb'],
      ['enrichment', 'urlhaus'],
      ['enrichment', 'threatfox'],
      ['enrichment', 'malwarebazaar'],
      ['enrichment', 'greynoise'],
      ['notification', 'teams'],
    ];
    for (const [surface, id, field] of targets) {
      expect(findGuide(surface, id, field), `${surface}/${id}/${field ?? ''}`).not.toBeNull();
    }
    expect(guideIndexEntries().length).toBe(targets.length);
  });
});
