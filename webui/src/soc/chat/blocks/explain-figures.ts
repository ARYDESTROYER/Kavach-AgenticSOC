/**
 * The Explain of the figures the chat computes in the browser (Round 20 CHATUI review C10;
 * the house rule: every new figure has an Explain). Two figures are added up here rather
 * than sent: a chart legend's series total (D36) and a Records by kind share (D33). Their
 * inputs are the numbers the answer's own block holds, so the explanation names them and
 * the arithmetic, and says the Console did the adding. Type-only imports: no runtime cost.
 */
import type { Explanation } from '@/lib/explain/types';

/** At most this many terms are written out in a step; the rest are counted. */
const TERMS_SHOWN = 12;

function grouped(n: number): string {
  return Math.round(n).toLocaleString('en-GB');
}

/** "Sum of this series over the chart": the legend total of one series (D36). */
export function legendTotalExplanation(label: string, values: ReadonlyArray<number | null>, total: string): Explanation {
  const counted = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const skipped = values.length - counted.length;
  const shown = counted.slice(0, TERMS_SHOWN).map(grouped);
  const rest = counted.length - shown.length;
  const expression = counted.length ? `${shown.join(' + ')}${rest > 0 ? ` + ${rest} more` : ''}` : 'no values';
  return {
    metric: 'chat_legend_total',
    title: `${label}: total`,
    value: total,
    display: total,
    summary: `Sum of this series over the chart: ${counted.length} ${counted.length === 1 ? 'point adds' : 'points add'} up to ${total}.`,
    formula: 'sum(the series values the chart holds)',
    inputs: [
      { key: 'points', label: 'Points with a value', value: String(counted.length), source: 'This chart' },
      ...(skipped ? [{ key: 'empty', label: 'Points without a value', value: String(skipped), source: 'This chart' }] : []),
    ],
    steps: [{ label: 'Add the values', expression, result: total }],
    rounding: 'To a whole number, grouped in thousands',
    provenance: 'server_computed',
    provenanceNote: 'The values are the ones the answer holds; the Console adds them up.',
    caveats: ['Totals come only from the numbers the chart holds: a cut or grouped chart counts what it shows.'],
  };
}

/** "Share of the block's total": one kind's share in Records by kind (D33). */
export function kindShareExplanation(word: string, count: number, total: number, share: number): Explanation {
  const exact = total > 0 ? (count * 100) / total : 0;
  return {
    metric: 'chat_record_kind_share',
    title: `${word}: share`,
    value: share,
    display: `${share}%`,
    summary: `Share of the block's total: ${grouped(count)} of ${grouped(total)} records is ${exact.toFixed(1)}%, shown as ${share}%.`,
    formula: 'count / total x 100, whole per cent by largest remainder',
    inputs: [
      { key: 'count', label: `${word} records`, value: grouped(count), source: 'This block' },
      { key: 'total', label: 'All records', value: grouped(total), source: 'This block' },
    ],
    steps: [
      { label: 'Share', expression: `${grouped(count)} / ${grouped(total)} x 100`, result: `${exact.toFixed(2)}%` },
      { label: 'Whole per cent', expression: 'largest remainder, so the shares add to 100', result: `${share}%` },
    ],
    rounding: 'Whole per cent by largest remainder: the kinds with the biggest remainders round up until the shares add to 100',
    provenance: 'server_computed',
    provenanceNote: 'The counts are the ones the answer holds; the Console works out the shares.',
    caveats: [],
  };
}
