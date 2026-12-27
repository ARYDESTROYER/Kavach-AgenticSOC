/**
 * Round 21 (KGD SPEC 5.9, KGD-D12): find the guide for one target. Hosts import this module
 * and the small generated index only, never the guides themselves, which the lazy panel
 * loads. There is no API: the index is built with the Console.
 */
import type { AuthField, ConnectorManifest } from '@/lib/types';

// Named imports only, so the bundle carries the two used keys and not `schema` or `generator`.
import { guides as rawGuides, targets as rawTargets } from './guide-index.gen.json';
import type { GuideSurface, KeyGuideIndexEntry, KeyGuideIndexFile } from './types';

const GUIDES = rawGuides as KeyGuideIndexFile['guides'];

/** The index rows as entries, each with its guide's title and Help Center path. */
const ENTRIES: readonly KeyGuideIndexEntry[] = (rawTargets as KeyGuideIndexFile['targets']).map(
  ([surface, id, field, guide]) => ({ surface, id, field, guide, title: GUIDES[guide].title, help: GUIDES[guide].help }),
);

/** Every index entry (tests and the Browse connectors list read it). */
export function guideIndexEntries(): readonly KeyGuideIndexEntry[] {
  return ENTRIES;
}

/**
 * The guide for `(surface, id, field)`, exact target first. For `enrichment`, an entry with
 * `field: null` matches any of the provider's fields; for the surfaces without fields
 * (`secret`, `notification`) the entry's field is `null` and `field` is ignored.
 */
export function findGuide(surface: GuideSurface, id: string, field?: string | null): KeyGuideIndexEntry | null {
  const forTarget = ENTRIES.filter((entry) => entry.surface === surface && entry.id === id);
  if (!forTarget.length) return null;
  if (field) {
    const exact = forTarget.find((entry) => entry.field === field);
    if (exact) return exact;
  }
  return forTarget.find((entry) => entry.field === null) ?? null;
}

/** The connection fields of a manifest, auth fields first (the order the form shows). */
function manifestFields(manifest: ConnectorManifest): AuthField[] {
  return [...(manifest.auth_fields ?? []), ...(manifest.config_fields ?? [])];
}

/** One entry per connection field with a guide, in field order (Browse connectors). */
export function guidesForConnector(manifest: ConnectorManifest): KeyGuideIndexEntry[] {
  const out: KeyGuideIndexEntry[] = [];
  for (const field of manifestFields(manifest)) {
    const entry = findGuide('source', manifest.source_type, field.key);
    if (entry && entry.field === field.key && !out.some((seen) => seen.guide === entry.guide)) out.push(entry);
  }
  return out;
}

/**
 * A comma separated pattern string (a data view) as a list, for the hosts that pass index
 * patterns to the Elasticsearch key guide (KGD-D15). Here, not in `patterns.ts`, so the hosts
 * never load the panel's code.
 */
export function splitPatterns(text: string | null | undefined): string[] {
  return (text ?? '').split(',');
}

/** Whether any connection field of this manifest has a ready guide (KGD-D7). */
export function connectorHasGuide(manifest: ConnectorManifest): boolean {
  return guidesForConnector(manifest).length > 0;
}
