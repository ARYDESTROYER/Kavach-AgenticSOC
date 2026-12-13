/**
 * Round 19 SRC (sources SPEC 4.6, 5.4, 5.5): save a draft in ONE audited request. The
 * source and its secret values go together (`secrets`), with the `updated_at` the editor
 * opened (`expected_updated_at`, 409 `source_changed` when someone saved first). A key with
 * more access than Agentic SOC allows is refused with 422 `source_key_too_powerful` and
 * nothing is written (D9). Only after the server accepted the source does a primary source
 * also wire the deployment's shared connection, as the setup wizard always has (the same
 * key the save just checked).
 */
import { api } from '@/lib/api';
import { saveSourceAtomic, type SourceSaveResponse } from '@/lib/api-sources';
import { KNOWN_SECRET_KEYS } from '@/lib/connectors';
import type { ConnectorManifest, SecretsUpdate, SourceInstance } from '@/lib/types';

import { draftCeiling, draftConfig, draftSecrets, manifestIsPull, type SourceDraft } from './draft';

export interface SaveDraftOptions {
  /** The stored source being edited (its `updated_at` guards the save). */
  existing?: SourceInstance | null;
  /** Save turned off ("Save without a passing test"). */
  forceDisabled?: boolean;
}

export async function saveDraft(
  draft: SourceDraft,
  manifest: ConnectorManifest,
  { existing, forceDisabled }: SaveDraftOptions = {},
): Promise<SourceSaveResponse> {
  const pull = manifestIsPull(manifest, existing ?? undefined);
  const config = draftConfig(draft, manifest);
  const secrets = draftSecrets(draft);
  const isPrimary = pull && draft.isPrimary;
  const response = await saveSourceAtomic({
    id: draft.id,
    source_type: manifest.source_type,
    display_name: draft.displayName.trim() || manifest.display_name,
    enabled: forceDisabled ? false : draft.enabled,
    is_primary: isPrimary,
    ingest_mode: existing?.ingest_mode ?? null,
    config,
    severity_scale_max: draftCeiling(draft),
    ...(Object.keys(secrets).length ? { secrets } : {}),
    ...(existing?.updated_at ? { expected_updated_at: existing.updated_at } : {}),
  });
  if (isPrimary && response.sources?.some((s) => s.id === draft.id && s.is_primary)) {
    const global: Partial<SecretsUpdate> = {};
    for (const [key, value] of Object.entries(secrets)) {
      if (KNOWN_SECRET_KEYS.has(key as keyof SecretsUpdate)) global[key as keyof SecretsUpdate] = value;
    }
    if (typeof config.es_url === 'string' && config.es_url) global.es_url = config.es_url;
    if (typeof config.es_ca_cert === 'string' && config.es_ca_cert) global.es_ca_cert = config.es_ca_cert;
    if (Object.keys(global).length) await api.updateSecrets(global as SecretsUpdate);
  }
  return response;
}
