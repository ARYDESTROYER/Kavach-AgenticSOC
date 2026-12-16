/**
 * Health › Caches and enrichment (HEALTH SPEC 6.5.7, caption "This process"). The cache's
 * uses come from a closed map of key families (HEALTH-D30); no key is ever shown.
 */
import { SettingRow } from '@/soc/pages/settings/primitives';

import { CACHE_FAMILY_WORDS } from '../copy';
import { formatCount, formatMs, formatPercent } from '../format';
import { explainCacheHits } from '../explain';
import { linkTarget, sectionState } from '../health-view';
import { HealthGroup, PageLink, RowValue } from '../parts';
import type { GroupProps } from './shared';

export function CachesGroup({ health, can }: GroupProps) {
  const c = health.caches.cache;
  const e = health.caches.enrichment;
  const enrichment = linkTarget('#/settings?s=enrichment');
  const canEnrichment =
    enrichment?.kind === 'page' && (!enrichment.perm || can(enrichment.perm.resource, enrichment.perm.action));

  const cache = !c.configured
    ? { text: "This server's memory (no cache server configured)", tone: 'neutral' as const }
    : !c.connected
      ? { text: 'Cache server · not connected since this server started', tone: 'warning' as const }
      : c.errors_15m > 0
        ? {
            text: `Cache server · ${c.errors_15m === 1 ? '1 error' : `${formatCount(c.errors_15m)} errors`} in 15 minutes, using memory for those`,
            tone: 'warning' as const,
          }
        : { text: `Cache server · answering${c.ping_ms !== null ? ` · ${formatMs(c.ping_ms)}` : ''}`, tone: 'neutral' as const };

  const families = c.families.filter((f) => f.reads > 0);
  const hitText = `${formatPercent(c.hit_rate)} of ${formatCount(c.reads_15m)} ${c.reads_15m === 1 ? 'read' : 'reads'}`;

  return (
    <HealthGroup section="caches" state={sectionState(health, 'caches')} health={health}>
      <SettingRow
        variant="status"
        label="Cache"
        help="Where enrichment results and notification checks are cached."
        status={<RowValue tone={cache.tone}>{cache.text}</RowValue>}
      />
      <SettingRow
        variant="status"
        label="Hit rate"
        help="Reads served from the cache, last 15 minutes."
        status={
          c.reads_15m === 0 || c.hit_rate === null ? (
            <RowValue>No reads yet</RowValue>
          ) : (
            <RowValue explanation={explainCacheHits(c, hitText)}>{hitText}</RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="By use"
        help="The uses of the cache."
        status={
          <RowValue>
            {families.length
              ? families
                  .map((f) => `${CACHE_FAMILY_WORDS[f.family]} ${formatPercent(f.hits / f.reads)} of ${formatCount(f.reads)}`)
                  .join(' · ')
              : 'No reads yet'}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Memory cache"
        help="Entries kept in this server's memory."
        status={
          <RowValue>
            {formatCount(c.memory_entries)} of {formatCount(c.memory_cap)}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Enrichment providers"
        help="Providers that look up indicators."
        status={
          <RowValue>
            {e.enabled
              ? `${formatCount(e.providers_on)} on · ${formatCount(e.providers_need_key)} need a key · ${formatCount(e.keyless_on)} work without a key`
              : 'Enrichment is off'}
          </RowValue>
        }
        action={canEnrichment ? <PageLink href="#/settings?s=enrichment">Enrichment</PageLink> : undefined}
      />
    </HealthGroup>
  );
}
