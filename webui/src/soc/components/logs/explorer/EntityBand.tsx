/**
 * Round 19 (EVT SPEC 5.5a): the entity band, shown when the query has exactly one entity
 * term at its top AND level (`@ip:"10.40.1.42"`). Line one: the kind and the value, the
 * role asked ("Any role", "As source", "As destination") and Remove, which takes the term
 * out of the query. Line two: first and last seen in the range, and Matched as: how many
 * events hold the value in each role field (the roles overlap, so these counts do not add
 * up; the Explain says so). Actions: Ask AI about the value and Copy value. The value is
 * source data shown as text (#9).
 */
import * as React from 'react';
import { Copy, X } from 'lucide-react';

import { copyText } from '@/lib/clipboard';
import type { LogHistogramResult, LogQueryEntity } from '@/lib/types-logs';

import { ExplainTrigger } from '@/design-system/explain';
import { Button } from '@/ui/button';
import { useTimeFormat } from '@/soc/appearance';

import { LazyAskAi } from '../LazyAskAi';
import type { Explanation } from '@/lib/explain/types';

const KIND_WORDS: Record<string, string> = { ip: 'IP', user: 'User', host: 'Host', domain: 'Domain', hash: 'Hash', url: 'URL' };
const ROLE_WORDS: Record<string, string> = { any: 'Any role', source: 'As source', destination: 'As destination' };

export interface EntityBandProps {
  entity: LogQueryEntity;
  /** The chart's first and last event of the run. */
  firstMs: number | null | undefined;
  lastMs: number | null | undefined;
  /** The chart of this run is still reading: first and last seen belong to an older run. */
  pending?: boolean;
  matched: LogHistogramResult | null;
  matchedError?: string | null;
  onRemove: () => void;
}

/** The Matched as counts, in the server's series order, only those with events. */
export function matchedCounts(result: LogHistogramResult | null): Array<{ key: string; label: string; count: number }> {
  if (!result) return [];
  const totals: Record<string, number> = {};
  for (const bucket of result.buckets ?? []) {
    for (const [key, value] of Object.entries(bucket.counts ?? {})) totals[key] = (totals[key] ?? 0) + (Number(value) || 0);
  }
  return (result.series ?? [])
    .map((s) => ({ key: String((s as { key?: string }).key ?? ''), label: String((s as { label?: string }).label ?? '') }))
    .map((s) => ({ ...s, count: totals[s.key] ?? 0 }))
    .filter((s) => s.count > 0);
}

function explainMatched(rows: Array<{ label: string; count: number }>, total: number): Explanation {
  return {
    metric: 'logs_matched_as',
    title: 'Matched as',
    value: total,
    display: rows.map((r) => `${r.label} ${r.count.toLocaleString('en-US')}`).join(', '),
    summary: `How many of the ${total.toLocaleString('en-US')} matching events hold the value in each role field. An event can hold it in several, so the counts do not add up.`,
    formula: 'per role: the events whose role field holds the value',
    inputs: rows.map((r) => ({ key: r.label, label: r.label, value: r.count.toLocaleString('en-US'), source: 'Counted by the sources' })),
    steps: [],
    provenance: 'server_computed',
    caveats: ['The roles overlap, so these counts do not add up to the total.'],
  };
}

export function EntityBand({ entity, firstMs, lastMs, pending = false, matched, matchedError = null, onRemove }: EntityBandProps) {
  const time = useTimeFormat();
  const [announce, setAnnounce] = React.useState('');
  const kind = KIND_WORDS[entity.kind] ?? entity.kind;
  const counts = matchedCounts(matched);
  const total = matched?.total?.count ?? 0;
  return (
    <section
      aria-label={`${kind} ${entity.value}`}
      // On the page's panel (Round 21 UIG2-D15): no box of its own.
      className="group/ask flex flex-wrap items-start justify-between gap-3"
      data-testid="logs-entity-band"
    >
      <div className="min-w-0 space-y-1 text-sm">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="text-muted-foreground">{kind}</span>
          <span className="min-w-0 break-all font-mono font-medium text-foreground">{entity.value}</span>
          <span className="text-muted-foreground">{ROLE_WORDS[entity.role] ?? ROLE_WORDS.any}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {pending
            ? 'Finding when it was first and last seen'
            : firstMs && lastMs
              ? `First seen ${time.eventTime(firstMs)}, last seen ${time.eventTime(lastMs)} in this range`
              : 'Not seen in this range'}
          {counts.length ? (
            <>
              {' · '}
              <ExplainTrigger explanation={explainMatched(counts, total)}>
                {`Matched as: ${counts.map((c) => `${c.label} ${c.count.toLocaleString('en-US')}`).join(', ')}`}
              </ExplainTrigger>
            </>
          ) : null}
          {matchedError ? ` · ${matchedError}` : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <LazyAskAi kind={entity.kind as 'ip'} value={entity.value} reveal={false} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={async () => setAnnounce((await copyText(entity.value)) ? 'Copied the value.' : 'Could not copy the value.')}
        >
          <Copy className="size-3.5" aria-hidden />
          Copy value
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={onRemove}>
          <X className="size-3.5" aria-hidden />
          Remove
        </Button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </section>
  );
}

export default EntityBand;
