/**
 * Records by kind (Round 20 CHATUI D33, SPEC 6.9): a categories chart whose dimension is
 * LOGS's record-kind dimension and whose every label is one of LOGS's kind words renders
 * as one 8px proportional bar of the kinds present, in three NEUTRAL tones (Alert the
 * foreground, Event and Undeclared lighter steps of the muted ink; `aria-hidden`, the
 * entries print every figure), then one entry per kind: the Kind cell's glyph and word,
 * the count and its share of the block's total (whole per cent by largest remainder, so
 * the shares add to 100). Desktop: the entries in one row; a narrow block: one a row, the
 * count and share right-aligned. Drawn only from a block LOGS produces; the block's view
 * menu still offers the table.
 */
import { cn } from '@/lib/cn';
import { ExplainTrigger } from '@/design-system/explain';
import { RECORD_KINDS, recordKindWord, type RecordKind } from '@/lib/record-kind';
import { isRecordKindDimension, recordKindOfCell } from '../../record-kind-words';
import { kindShareExplanation } from '../explain-figures';
import { RecordKindCell } from '../renderers/RecordKind';
import type { ChartBlock } from '../schema';

const TONE: Record<RecordKind, string> = {
  alert: 'bg-foreground',
  event: 'bg-muted-foreground/55',
  undeclared: 'bg-muted-foreground/25',
};

/** Whole per cents that add to 100 (largest remainder; ties to the earlier kind). */
export function largestRemainder(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, n) => sum + Math.max(0, n), 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((n) => (Math.max(0, n) * 100) / total);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((sum, n) => sum + n, 0);
  const order = exact.map((value, index) => ({ index, rest: value - floors[index] })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] += 1;
    left -= 1;
  }
  return floors;
}

/** The kinds and counts of a Records by kind block, in LOGS's order, else null. */
export function kindShareOf(block: ChartBlock): Array<{ kind: RecordKind; count: number }> | null {
  if (block.x.kind !== 'category' || !isRecordKindDimension(block.x.label) || block.series.length !== 1) return null;
  const counts = new Map<RecordKind, number>();
  for (let i = 0; i < block.x.values.length; i += 1) {
    const kind = recordKindOfCell(block.x.values[i]);
    const value = block.series[0].values[i];
    if (!kind || typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    counts.set(kind, (counts.get(kind) ?? 0) + value);
  }
  const entries = RECORD_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({ kind, count: counts.get(kind) ?? 0 }));
  return entries.length ? entries : null;
}

export function KindShare({ entries }: { entries: Array<{ kind: RecordKind; count: number }> }) {
  const shares = largestRemainder(entries.map((e) => e.count));
  const total = entries.reduce((sum, e) => sum + e.count, 0);
  const drawn = entries.filter((e) => e.count > 0);
  return (
    <div className="@container/kindshare min-w-0" data-testid="kind-share">
      <div className="mt-0.5 flex h-2 gap-0.5" aria-hidden>
        {drawn.map((e, i) => (
          <span
            key={e.kind}
            className={cn(
              'h-full min-w-1 forced-colors:bg-[CanvasText]',
              TONE[e.kind],
              i === 0 && 'rounded-l',
              i === drawn.length - 1 && 'rounded-r',
            )}
            style={{ flexGrow: e.count, flexBasis: 0 }}
            data-kind-segment={e.kind}
          />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-[1fr_auto_2.75rem] items-baseline gap-x-3 gap-y-2 @[30rem]/kindshare:flex @[30rem]/kindshare:flex-wrap @[30rem]/kindshare:gap-x-7">
        {entries.map((e, i) => (
          <li key={e.kind} className="contents @[30rem]/kindshare:flex @[30rem]/kindshare:items-baseline @[30rem]/kindshare:gap-2" data-kind-entry={e.kind}>
            <RecordKindCell kind={e.kind} />
            <span className="text-right text-sm font-semibold tabular-nums text-foreground">{e.count.toLocaleString('en-GB')}</span>
            {/* The share is worked out here: its Explain says how (review C10). */}
            <span className="text-right text-sm tabular-nums text-muted-foreground" data-kind-share="">
              <ExplainTrigger explanation={kindShareExplanation(recordKindWord(e.kind), e.count, total, shares[i])}>{shares[i]}%</ExplainTrigger>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
