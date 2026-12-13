/**
 * Round 19 SRC (sources SPEC 4.6, 5.4, 5.5): save a draft in ONE audited request. The
 * source and its secret values go together (`secrets`), with the `updated_at` the editor
 * opened (`expected_updated_at`, 409 `source_changed` when someone saved first). A key with
 * more access than Agentic SOC allows is refused with 422 `source_key_too_powerful` and
 * nothing is written (D9).
 *
 * A source save never re-points the deployment's own connection (SRC-X1). Each source with
 * an address of its own gets a client of its own (D38), so a primary source needs nothing
 * from the deployment's settings, and changing those settings from here could move the
 * deployment's own storage to another cluster. A saved address change without the key for
 * that address is refused by the server (422 `source_key_required`, S17).
 */
import { saveSourceAtomic, type SourceSaveResponse } from '@/lib/api-sources';
import type { ConnectorManifest, SourceInstance } from '@/lib/types';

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
  const secrets: Record<string, string | null> = draftSecrets(draft);
  // The deployment's connection uses the deployment's key: the saved key is cleared in the
  // same save rather than left bound to an address the source no longer reads (S17).
  if (draft.useDeployment && (existing?.configured_secrets ?? []).includes('es_api_key') && !secrets.es_api_key) {
    secrets.es_api_key = null;
  }
  return saveSourceAtomic({
    id: draft.id,
    source_type: manifest.source_type,
    display_name: draft.displayName.trim() || manifest.display_name,
    enabled: forceDisabled ? false : draft.enabled,
    is_primary: pull && draft.isPrimary,
    ingest_mode: existing?.ingest_mode ?? null,
    config,
    severity_scale_max: draftCeiling(draft),
    ...(Object.keys(secrets).length ? { secrets } : {}),
    ...(existing?.updated_at ? { expected_updated_at: existing.updated_at } : {}),
  });
}
