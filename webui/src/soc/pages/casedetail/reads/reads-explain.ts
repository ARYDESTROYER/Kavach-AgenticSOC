/**
 * Round 20 (LOGS SPEC 6.1; the house rule "every new figure has an Explain"): the
 * explanations behind the figures of "What the investigator read": the header's read count,
 * each read's result and its counts by kind. Pure builders over the reads route's numbers;
 * the Explain kit renders them and computes nothing. An entity value, a query or a note the
 * route carries from a log or a model is never part of a sentence here (#9).
 */
import type { Explanation } from '@/lib/explain/types';
import { recordKindCountsText } from '@/lib/record-kind';
import type { InvestigationRead, InvestigationReadsView } from '@/lib/types';

import { kindCountsWords, kindFilterWord, readNoun, readSourceName, resultWords, toolWord } from './reads-model';

/** Where the read cap is set, as the Settings page names it. */
export const READ_CAP_SETTING = 'Settings, Advanced, Per-case caps, Log reads per investigation';

const n = (value: number) => value.toLocaleString('en-US');

/** "7 of 12 reads" (all sources) or "1 read" (the original access): what is counted. */
export function explainReadsUsed(view: InvestigationReadsView): Explanation {
  const reads = view.reads ?? [];
  const used = typeof view.used === 'number' ? view.used : reads.length;
  const sources = new Set(reads.map((r) => r.source_id).filter(Boolean)).size;
  if (view.mode === 'v2' && typeof view.cap === 'number') {
    return {
      metric: 'investigation_reads_used',
      title: 'Reads used',
      value: used,
      display: `${n(used)} of ${n(view.cap)} reads`,
      summary: `${n(used)} of the ${n(view.cap)} source reads this investigation may make: one lookup on one source counts once, so a lookup on 3 sources counts 3.`,
      formula: 'sum over the tool calls of the sources each one read',
      inputs: [
        { key: 'used', label: 'Reads used', value: n(used), source: 'This investigation run' },
        { key: 'cap', label: 'Read cap', value: n(view.cap), source: READ_CAP_SETTING },
        { key: 'rows', label: 'Rows listed', value: n(reads.length), source: 'One row per read and source' },
        { key: 'sources', label: 'Sources read', value: n(sources), source: 'This investigation run' },
      ],
      steps: [],
      provenance: 'recorded',
      provenanceNote: 'Recorded by the investigation when it ran, with the cap in force then.',
      caveats: [
        'A read refused before it was sent (the cap reached, a busy source) is listed but used nothing.',
        'The opening read counts each source it read.',
      ],
    };
  }
  return {
    metric: 'investigation_reads_used',
    title: 'Reads',
    value: used,
    display: `${n(used)} read${used === 1 ? '' : 's'}`,
    summary: `${n(used)} event lookup${used === 1 ? '' : 's'} this investigation made with the original access: the case's own source, the last 24 hours.`,
    formula: 'count of the investigation run’s event lookups',
    inputs: [
      { key: 'used', label: 'Reads', value: n(used), source: 'This investigation run' },
      { key: 'rows', label: 'Rows listed', value: n(reads.length), source: 'One row per read' },
    ],
    steps: [],
    provenance: 'recorded',
    caveats: ['The original access has no read cap: its tool call cap bounds it.'],
  };
}

/** One read's result: "41 records, exact", "at least 200 events", or why it read nothing. */
export function explainReadResult(read: InvestigationRead): Explanation {
  const display = resultWords(read);
  const what = `${toolWord(read.tool)} on ${readSourceName(read)}`;
  const inputs = [
    { key: 'source', label: 'Source', value: readSourceName(read), source: 'The read' },
    { key: 'kinds', label: 'Kinds read', value: kindFilterWord(read), source: 'The read' },
    { key: 'window', label: 'Window', value: read.window_label || 'Not recorded', source: 'The read' },
  ];
  if (read.status === 'ok' && typeof read.hits === 'number') {
    const noun = readNoun(read, read.hits);
    return {
      metric: 'investigation_read_result',
      title: `${read.read_id}, result`,
      value: read.hits,
      display,
      summary: read.exact
        ? `${what}: the source counted every ${readNoun(read, 1)} that matched in the read's window, ${n(read.hits)} ${noun}.`
        : `${what}: at least ${n(read.hits)} ${noun} matched; the source stopped counting there, so the figure is a lower bound.`,
      formula: read.exact ? 'count of matching records in the window' : 'matching records counted, up to the source’s count limit',
      inputs: [{ key: 'hits', label: 'Matched', value: n(read.hits), source: read.exact ? 'Exact count' : 'Lower bound' }, ...inputs],
      steps: [],
      provenance: 'recorded',
      provenanceNote: 'Recorded on the investigation’s audit row for this read.',
      caveats: ['At most five of the matching records reached the AI as samples; the rest were counted, never shown to it.'],
    };
  }
  return {
    metric: 'investigation_read_result',
    title: `${read.read_id}, result`,
    value: null,
    display,
    summary: `${what}: ${display}.`,
    formula: 'the read’s recorded outcome',
    inputs,
    steps: [],
    provenance: read.status === 'no_outcome' ? 'not_recorded' : 'recorded',
    caveats:
      read.status === 'ok'
        ? ['The read ran but its count was not recorded (an investigation from before this release).']
        : ['A read that was not sent, timed out or failed counts nothing.'],
  };
}

/** One read's counts by kind ("3 alerts, 38 events"), and what they were counted in. */
export function explainKindCounts(read: InvestigationRead): Explanation | null {
  const counts = read.record_kinds ?? null;
  const text = recordKindCountsText(counts);
  if (!text) return null;
  const sum = Object.values(counts ?? {}).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  const returned = typeof read.hits === 'number' && sum !== read.hits;
  return {
    metric: 'investigation_read_kinds',
    title: `${read.read_id}, counts by kind`,
    value: sum,
    display: kindCountsWords(read),
    summary: returned
      ? `${text}: counted in the ${n(sum)} records this read returned, of the ${n(read.hits ?? 0)} that matched.`
      : `${text}: every matching record, by the role its feed declares.`,
    formula: 'records per kind, from each feed’s declared role',
    inputs: Object.entries(counts ?? {}).map(([kind, value]) => ({
      key: kind,
      label: kind.charAt(0).toUpperCase() + kind.slice(1),
      value: n(value),
      source: 'The read',
    })),
    steps: [],
    provenance: 'recorded',
    caveats: [
      'A record whose feed declares no role is Undeclared: it is never counted as an alert or an event.',
      ...(returned ? ['A search counts kinds in the rows it returned, not over its whole total.'] : []),
    ],
  };
}
