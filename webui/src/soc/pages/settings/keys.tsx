/**
 * Secret keys settings section (Round-5 Sett-A decomposition; Round 14 grouped panels).
 *
 * Keys are WRITE-ONLY:
 * the console only ever knows whether a key is configured (a boolean), never the
 * value. Entered values are buffered in the page's `secretDraft` and pushed via the
 * dedicated secrets route through the Settings-wide Save/Discard bar (#10).
 *
 * Round 21 (KGD, F13): a key with a guide shows **Where do I find this?** under its field,
 * in the row's content box; the Elasticsearch key guide writes in every pattern the
 * deployment's key reads: its own (`logPatterns`, KGD-D15) and those of the sources on its
 * connection (review KGD2-C3).
 */
import type { ConfiguredStatus, SourceInstance } from '@/lib/types';
import { KeyGuideTrigger, splitPatterns, type GuidePatterns } from '@/soc/key-guides';

import { SecretInput, SettingRow, SettingsGroup, SettingsSection } from './primitives';

type SecretGroup = 'Data access' | 'AI runtime' | 'Threat intelligence';

export const SECRET_KEYS: Array<{ key: string; label: string; help: string; group: SecretGroup }> = [
  { key: 'es_api_key', label: 'Elasticsearch read-only API key', help: "Read-only key for the deployment's own log indices.", group: 'Data access' },
  { key: 'es_mgmt_api_key', label: 'Elasticsearch management API key', help: 'Scoped to tlsoc-agent-* bookkeeping indices.', group: 'Data access' },
  { key: 'openai_api_key', label: 'OpenAI API key', help: 'Default runtime for GPT-5.6 Luna completion roles and embeddings.', group: 'AI runtime' },
  { key: 'anthropic_api_key', label: 'Anthropic API key', help: 'Optional alternate runtime for Claude models.', group: 'AI runtime' },
  { key: 'embedding_api_key', label: 'Embedding API key', help: 'Defaults to the OpenAI key when blank.', group: 'AI runtime' },
  { key: 'abuseipdb_api_key', label: 'AbuseIPDB API key', help: 'IP reputation. The same key as on its enrichment panel.', group: 'Threat intelligence' },
  { key: 'virustotal_api_key', label: 'VirusTotal API key', help: 'File, URL and IP reputation. The same key as on its enrichment panel.', group: 'Threat intelligence' },
];

const SECRET_GROUPS: SecretGroup[] = ['Data access', 'AI runtime', 'Threat intelligence'];

/**
 * Whether an Elasticsearch source reads through the deployment's own key: it has no address
 * and no key of its own (it chose "This deployment's Elasticsearch connection",
 * `es/source_connection.py` rule 2). A Demo row reads the Demo copy, never this key.
 */
export function readsWithDeploymentKey(source: SourceInstance): boolean {
  if (source.demo || source.source_type !== 'elasticsearch') return false;
  const url = source.config?.es_url;
  if (typeof url === 'string' ? url.trim() : url) return false;
  return !(source.configured_secrets ?? []).includes('es_api_key');
}

/** A saved source's read patterns: its read feeds, else its data view pattern. */
function sourceReadPatterns(source: SourceInstance): string[] {
  const feeds = Array.isArray(source.config?.index_patterns) ? source.config.index_patterns : [];
  const read = feeds.filter((feed) => feed && feed.role !== 'ignore').map((feed) => String(feed.pattern ?? ''));
  if (read.length) return read;
  const view = source.config?.data_view_pattern;
  return splitPatterns(typeof view === 'string' ? view : '');
}

/**
 * Every index pattern the deployment's read key must cover, for the Elasticsearch key guide
 * (KGD SPEC 5.9.4): the deployment's own data view pattern and the read patterns of each
 * source on the deployment's connection (review KGD2-C3), de-duplicated in order.
 */
export function deploymentPatterns(
  logPatterns: string | null | undefined,
  sources: readonly SourceInstance[] = [],
): GuidePatterns | undefined {
  const all = [...splitPatterns(logPatterns), ...sources.filter(readsWithDeploymentKey).flatMap(sourceReadPatterns)];
  const values = [...new Set(all.map((p) => p.trim()).filter(Boolean))];
  return values.length ? { values, of: 'deployment' } : undefined;
}

export function KeysSection({
  configured,
  draft,
  setDraft,
  saving,
  readOnly,
  logPatterns,
  sources,
}: {
  configured: ConfiguredStatus;
  draft: Record<string, string>;
  setDraft: (d: Record<string, string>) => void;
  saving: boolean;
  readOnly: boolean;
  /** The deployment's `data_view_pattern`, written into the Elasticsearch key guide. */
  logPatterns?: string;
  /** The saved sources: those on the deployment's connection add their patterns. */
  sources?: readonly SourceInstance[];
}) {
  const set = (k: string, v: string) => setDraft({ ...draft, [k]: v });
  const patterns = deploymentPatterns(logPatterns, sources);
  return (
    <SettingsSection title="Secret keys">
      {SECRET_GROUPS.map((group) => (
        <SettingsGroup key={group} title={group}>
          {SECRET_KEYS.filter((key) => key.group === group).map((key) => (
            <SettingRow key={key.key} variant="field" controlWidth="18rem">
              <SecretInput
                label={key.label}
                secretKey={key.key}
                configured={configured[key.key]}
                value={draft[key.key] || ''}
                help={key.help}
                onChange={(value) => set(key.key, value)}
                disabled={saving || readOnly}
              />
              <KeyGuideTrigger
                surface="secret"
                id={key.key}
                patterns={key.key === 'es_api_key' ? patterns : undefined}
                className="pt-1"
              />
            </SettingRow>
          ))}
        </SettingsGroup>
      ))}
    </SettingsSection>
  );
}
