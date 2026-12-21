/**
 * Round 19 SRC fix (SRC-X1, SRC-C1): a source save is one request and never re-points the
 * deployment's own connection, whatever the source (primary, saved turned off). Choosing
 * the deployment's connection clears the saved key in the same save.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

const { saveMock, updateSecretsMock } = vi.hoisted(() => ({ saveMock: vi.fn(), updateSecretsMock: vi.fn() }));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return { ...actual, saveSourceAtomic: saveMock };
});
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, updateSecrets: updateSecretsMock } };
});

import { draftFrom } from '../draft';
import { saveDraft } from '../save';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true }],
} as unknown as ConnectorManifest;

beforeEach(() => {
  saveMock.mockReset().mockImplementation(async (body: { id: string }) => ({
    ok: true,
    sources: [{ id: body.id, source_type: 'elasticsearch', is_primary: true, enabled: false, config: {} }],
    key_check: null,
  }));
  updateSecretsMock.mockReset();
});

describe('saveDraft', () => {
  it('saves a primary source turned off without touching the deployment connection', async () => {
    const draft = {
      ...draftFrom(ES, null),
      id: 'corp-es',
      isPrimary: true,
      config: { es_url: 'http://127.0.0.1:9200' },
      pattern: 'logs-*',
      secrets: { es_api_key: 'typed-key' },
    };
    await saveDraft(draft, ES, { forceDisabled: true });
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0]).toMatchObject({ enabled: false, is_primary: true, secrets: { es_api_key: 'typed-key' } });
    expect(updateSecretsMock).not.toHaveBeenCalled();
    await saveDraft({ ...draft }, ES, {});
    expect(updateSecretsMock).not.toHaveBeenCalled();
  });

  it("clears the saved key when the source moves to the deployment's connection", async () => {
    const existing = {
      id: 'corp-es',
      source_type: 'elasticsearch',
      display_name: 'Corp',
      enabled: true,
      is_primary: false,
      ingest_mode: 'pull',
      config: { es_url: 'https://siem.corp:9200', data_view_pattern: 'logs-*' },
      configured_secrets: ['es_api_key'],
    } as unknown as SourceInstance;
    const draft = { ...draftFrom(ES, existing), useDeployment: true };
    await saveDraft(draft, ES, { existing });
    expect(saveMock.mock.calls[0][0].secrets).toEqual({ es_api_key: null });
    expect(saveMock.mock.calls[0][0].config.es_url).toBeUndefined();
  });
});
