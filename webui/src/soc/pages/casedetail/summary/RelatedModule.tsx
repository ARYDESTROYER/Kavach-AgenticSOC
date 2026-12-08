/**
 * The Summary's "Related cases" module (Round 18; the Round 17 Context's count before it):
 * the cases that relate to this one, from the case store only (the triage read's `related`:
 * correlation linked first, then the same entity), and the case's campaign.
 *
 * A verdict mix bar leads (`role="img"`, its counts in words beside it), then one row per
 * case: the verdict glyph and word, the case number (a hover card; it opens the case), the
 * title and how it relates ("Same user · same rule", "Linked by correlation"). The campaign
 * is its own row. Never colour alone: every segment and dot has its words.
 *
 * SECURITY (#9): titles and numbers are case data, rendered as text nodes. Read only (#3).
 */
import { Shield } from 'lucide-react';

import type { Case } from '@/lib/types';
import { cn } from '@/lib/cn';

import { CaseHoverCard } from '@/soc/components/CaseHoverCard';
import { semanticIcon } from '@/soc/components/palette';
import type { Campaign } from '@/soc/pages/Campaigns.api';

import { statusWords } from '../caseFacts';
import type { MixKey, RelatedItem, RelatedReading } from './related-model';
import { SummaryLink, SummaryModule } from './SummaryModule';

const MIX_FILL: Record<MixKey, string> = {
  TRUE_POSITIVE: 'bg-critical',
  NEEDS_HUMAN: 'bg-warning',
  FALSE_POSITIVE: 'bg-info',
  NONE: 'bg-muted-foreground/50',
};

const VERDICT_INK: Record<string, string> = {
  TRUE_POSITIVE: 'text-critical-text',
  FALSE_POSITIVE: 'text-info-text',
  NEEDS_HUMAN: 'text-warning-text',
};

/** A partial case for the hover card (what the triage read carries). */
function hoverCase(item: RelatedItem): Case {
  return {
    case_id: item.case_id,
    case_number: item.label,
    title: item.title,
    verdict: item.verdict ?? undefined,
    status: item.status ?? undefined,
  } as unknown as Case;
}

export interface RelatedModuleProps {
  related: RelatedReading;
  campaign?: Campaign | null;
  onOpenCase?: (caseId: string) => void;
  onOpenCampaign?: () => void;
  onOpenRelated?: () => void;
  className?: string;
}

export function RelatedModule({ related, campaign = null, onOpenCase, onOpenCampaign, onOpenRelated, className }: RelatedModuleProps) {
  const total = related.items.length;
  return (
    <SummaryModule
      id="related"
      title="Related cases"
      provenance="code"
      link={
        <SummaryLink onClick={onOpenRelated} testId="summary-link-related">
          Related cases
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/related">
      {total ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
          <div role="img" aria-label={related.name} className="flex h-2 min-w-[8rem] flex-1 gap-0.5 overflow-hidden rounded-full" data-testid="summary-related-mix">
            {related.mix.map((m) => (
              <span key={m.key} aria-hidden className={cn('h-full', MIX_FILL[m.key])} style={{ flex: `${m.count} 1 0%` }} />
            ))}
          </div>
          <p className="text-xs tabular-nums text-muted-foreground" data-summary-value="count">
            {related.mix.map((m) => `${m.count} ${m.words}`).join(' · ')}
          </p>
        </div>
      ) : null}
      <ul className="mt-2 divide-y divide-border/60" data-testid="summary-related-rows">
        {related.items.map((item) => {
          const Glyph = semanticIcon(item.verdict ?? 'undetermined');
          return (
            <li
              key={item.case_id}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 @[48rem]/related:flex-nowrap"
              data-related={item.case_id}
            >
              <span
                className={cn(
                  'inline-flex w-28 shrink-0 items-center gap-1.5 text-xs font-medium',
                  item.verdict ? VERDICT_INK[item.verdict] : 'text-muted-foreground',
                )}
                title={item.verdictWords}
              >
                {Glyph ? <Glyph className="size-3.5 shrink-0" aria-hidden /> : null}
                <span className="truncate">{item.verdictShort}</span>
              </span>
              <CaseHoverCard case={hoverCase(item)}>
                <button
                  type="button"
                  onClick={onOpenCase ? () => onOpenCase(item.case_id) : undefined}
                  disabled={!onOpenCase}
                  className="inline-flex min-h-6 shrink-0 items-center rounded-sm font-mono text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-foreground disabled:no-underline"
                  data-summary-value="id"
                >
                  {/* UNTRUSTED number: plain text. */}
                  {item.label}
                </button>
              </CaseHoverCard>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground @[48rem]/related:order-last">
                {[item.relationWords, item.status ? statusWords(item.status) : ''].filter(Boolean).join(' · ')}
              </span>
              {/* A narrow module puts the title on its own line under the number. */}
              <span
                className="order-last w-full min-w-0 truncate text-sm text-foreground @[48rem]/related:order-none @[48rem]/related:w-auto @[48rem]/related:flex-1"
                title={item.title || undefined}
                data-summary-value="quoted"
              >
                {/* UNTRUSTED title: plain text. */}
                {item.title}
              </span>
            </li>
          );
        })}
        {campaign ? (
          <li className="flex min-w-0 items-center gap-3 py-1.5" data-testid="summary-campaign">
            <span className="inline-flex w-28 shrink-0 items-center gap-1.5 text-xs font-medium text-foreground">
              <Shield className="size-3.5 shrink-0" aria-hidden />
              Campaign
            </span>
            {onOpenCampaign ? (
              <button
                type="button"
                onClick={onOpenCampaign}
                className="min-h-6 min-w-0 truncate rounded-sm text-left text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={campaign.name}
                data-summary-value="quoted"
              >
                {/* UNTRUSTED name: plain text. */}
                {campaign.name}
              </button>
            ) : (
              <span className="min-w-0 truncate text-sm text-foreground" data-summary-value="quoted">
                {campaign.name}
              </span>
            )}
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground" data-summary-value="count">
              {campaign.case_count.toLocaleString('en-US')} case{campaign.case_count === 1 ? '' : 's'}
            </span>
          </li>
        ) : null}
      </ul>
      </div>
    </SummaryModule>
  );
}

export default RelatedModule;
