/**
 * The Summary's "Related cases" module (Round 18; the Round 17 Context's count before it):
 * the cases that relate to this one, from the case store only (the triage read's `related`:
 * correlation linked first, then the same entity), and the case's campaign.
 *
 * The verdict mix leads (`role="img"`, its counts in words beside it): one dot per case
 * up to three related cases, a mix bar from four (a long bar for one or two cases is weight
 * without comparison). Then one row per case: the verdict glyph and word, the case number
 * (a hover card; it opens the case), the title and how it relates ("Same user · same
 * rule", "Linked by correlation"); a narrow module puts the relationship and status under
 * the title. The campaign is one chip in the module's caption, named by `campaignLabel`
 * (never an empty control). Never colour alone: every dot, segment and row has its words;
 * a linked case whose verdict was not read is its own outlined class ("not read"), never
 * counted as not assessed. At most five rows show; "+N more in Related cases" opens the
 * rest on Evidence.
 *
 * SECURITY (#9): titles, numbers and the campaign's name are case data, rendered as text
 * nodes. Read only (#3).
 */
import type * as React from 'react';
import { Network } from 'lucide-react';

import type { Case } from '@/lib/types';
import { cn } from '@/lib/cn';

import { CaseHoverCard } from '@/soc/components/CaseHoverCard';
import { semanticIcon } from '@/soc/components/palette';
import type { Campaign } from '@/soc/pages/Campaigns.api';

import { statusWords } from '../caseFacts';
import { HATCH_MUTED } from './parts';
import { campaignLabel, MIX_BAR_AT, mixKey, type MixKey, type RelatedItem, type RelatedReading } from './related-model';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/**
 * Each class's mark, never colour alone (the counts are in words beside it): the three
 * verdicts filled (each at 3:1 or more on the panel; the light warning fill is not, so
 * needs-human takes its panel text step), "not assessed" hatched and "not read" an outline.
 */
const MIX_FILL: Record<MixKey, string> = {
  TRUE_POSITIVE: 'bg-critical',
  NEEDS_HUMAN: 'bg-warning-text',
  FALSE_POSITIVE: 'bg-info',
  NONE: 'border border-muted-foreground bg-transparent',
  NOT_READ: 'border border-dashed border-muted-foreground bg-transparent',
};

/** The forced-colours marker of a class's mark (`parts.tsx`): a fill, a hatch, or none (an outline). */
function mixMarks(key: MixKey): { fill?: string; hatch?: string; style?: React.CSSProperties } {
  if (key === 'NONE') return { hatch: '', style: { backgroundImage: HATCH_MUTED } };
  if (key === 'NOT_READ') return {};
  return { fill: '' };
}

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


/** The campaign as one chip: its label (never empty), its size, and it opens the campaigns page. */
function CampaignChip({ campaign, onOpen }: { campaign: Campaign; onOpen?: () => void }) {
  const label = campaignLabel(campaign);
  const size = typeof campaign.case_count === 'number' && campaign.case_count > 0 ? campaign.case_count : 0;
  const body = (
    <>
      <Network className="size-3.5 shrink-0" aria-hidden />
      {/* UNTRUSTED name or entity value: plain text. */}
      <span className="min-w-0 truncate" data-summary-value="quoted">
        {label}
      </span>
      {size && !/^Campaign of /.test(label) ? (
        <span className="shrink-0 tabular-nums text-muted-foreground" data-summary-value="count">
          · {size.toLocaleString('en-US')} case{size === 1 ? '' : 's'}
        </span>
      ) : null}
    </>
  );
  const chip = 'inline-flex min-h-6 max-w-full min-w-0 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-foreground';
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      aria-label={`Part of campaign: ${label}${size ? `, ${size.toLocaleString('en-US')} case${size === 1 ? '' : 's'}` : ''}. Open campaigns.`}
      className={cn(chip, 'transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
      data-testid="summary-campaign"
    >
      {body}
    </button>
  ) : (
    <span className={chip} title={label} data-testid="summary-campaign">
      {body}
    </span>
  );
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
  const total = related.total;
  const bar = total >= MIX_BAR_AT;
  return (
    <SummaryModule
      id="related"
      title="Related cases"
      provenance="code"
      link={
        <SummaryLink onClick={onOpenRelated} testId="summary-link-related">
          All related
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/related">
        {campaign ? (
          <div className="mb-2.5 flex min-w-0">
            <CampaignChip campaign={campaign} onOpen={onOpenCampaign} />
          </div>
        ) : null}
        {total ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            {bar ? (
              <div
                role="img"
                aria-label={related.name}
                data-summary-graphic=""
                className="flex h-2 min-w-[8rem] max-w-[32rem] flex-1 gap-0.5 overflow-hidden rounded-full"
                data-testid="summary-related-mix"
                data-mix="bar"
              >
                {related.mix.map((m) => {
                  const marks = mixMarks(m.key);
                  return (
                    <span
                      key={m.key}
                      aria-hidden
                      data-mix-key={m.key}
                      data-summary-fill={marks.fill}
                      data-summary-hatch={marks.hatch}
                      className={cn('h-full rounded-[2px]', MIX_FILL[m.key])}
                      style={{ flex: `${m.count} 1 0%`, ...marks.style }}
                    />
                  );
                })}
              </div>
            ) : (
              // One dot per case: a unit chart for a handful, never a long bar of one colour.
              <div role="img" aria-label={related.name} data-summary-graphic="" className="flex items-center gap-1" data-testid="summary-related-mix" data-mix="dots">
                {related.items.map((item) => {
                  const key = mixKey(item);
                  const marks = mixMarks(key);
                  return (
                    <span
                      key={item.case_id}
                      aria-hidden
                      data-mix-key={key}
                      data-summary-fill={marks.fill}
                      data-summary-hatch={marks.hatch}
                      className={cn('size-2.5 rounded-full', MIX_FILL[key])}
                      style={marks.style}
                    />
                  );
                })}
              </div>
            )}
            <p className="text-xs tabular-nums text-muted-foreground" data-summary-value="count">
              {related.mix.map((m) => `${m.count} ${m.words}`).join(' · ')}
            </p>
          </div>
        ) : null}
        {total ? (
          <ul className="mt-2 divide-y divide-border/60" data-testid="summary-related-rows">
            {related.items.map((item) => {
              const Glyph = semanticIcon(item.verdict ?? 'undetermined');
              const relation = [item.relationWords, item.status ? statusWords(item.status) : ''].filter(Boolean).join(' · ');
              return (
                <li
                  key={item.case_id}
                  className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 py-1.5 @[48rem]/related:grid-cols-[7rem_auto_minmax(0,1fr)_auto]"
                  data-related={item.case_id}
                >
                  <span
                    className={cn(
                      'inline-flex min-w-0 items-center gap-1.5 text-xs font-medium',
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
                      className="inline-flex min-h-6 w-fit shrink-0 items-center rounded-sm font-mono text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-foreground disabled:no-underline"
                      data-summary-value="id"
                    >
                      {/* UNTRUSTED number: plain text. */}
                      {item.label}
                    </button>
                  </CaseHoverCard>
                  {/* A narrow module puts the title, then the relationship, under the number. */}
                  <span
                    className="col-span-2 min-w-0 truncate text-sm text-foreground @[48rem]/related:col-span-1"
                    title={item.title || undefined}
                    data-summary-value="quoted"
                  >
                    {/* UNTRUSTED title: plain text. */}
                    {item.title}
                  </span>
                  {relation ? (
                    <span className="col-span-2 min-w-0 text-xs text-muted-foreground @[48rem]/related:col-span-1 @[48rem]/related:text-right">
                      {relation}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {related.more > 0 ? (
          onOpenRelated ? (
            <button type="button" onClick={onOpenRelated} className={cn(QUIET_LINK, 'mt-1 text-xs')} data-testid="summary-related-more">
              <span data-summary-value="count">+{related.more.toLocaleString('en-US')} more in Related cases</span>
            </button>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="summary-related-more">
              <span data-summary-value="count">+{related.more.toLocaleString('en-US')} more in Related cases</span>
            </p>
          )
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default RelatedModule;
