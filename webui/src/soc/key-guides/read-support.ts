/**
 * Round 21 (KGD-D6, SPEC 8.1): what the Console says about a connector this backend cannot
 * read yet (`read_support === 'not_yet'`: OpenSearch and the Wazuh indexer today). An older
 * server sends no `read_support`, which reads as supported.
 */
import type { ConnectorManifest } from '@/lib/types';

export const NOT_READ_YET_TITLE = 'Not read by this backend yet';

/** Whether this backend cannot read the connector's source yet. */
export function cannotReadYet(manifest: Pick<ConnectorManifest, 'read_support'> | null | undefined): boolean {
  return manifest?.read_support === 'not_yet';
}

/** The sentence for a connector this backend cannot read yet. */
export function notReadYetText(manifest: Pick<ConnectorManifest, 'source_type' | 'display_name'>): string {
  const product =
    manifest.source_type === 'opensearch'
      ? 'OpenSearch'
      : manifest.source_type === 'wazuh'
        ? 'the Wazuh indexer'
        : manifest.display_name || 'this source';
  return `This backend cannot read ${product} yet. You can save the source, but Test connection will say that it reads Elasticsearch only.`;
}
