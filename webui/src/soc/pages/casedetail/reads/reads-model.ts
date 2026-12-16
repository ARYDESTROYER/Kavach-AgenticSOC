/**
 * Round 20 (LOGS SPEC 6.1): the pure words of "What the investigator read". Every sentence
 * here is built in code from the reads route's enums and counts; a value the route carries
 * from a log or a model (an entity value, a query, a widen note) is never part of a
 * sentence built here, it is shown beside one as plain text (#9).
 */
import type { EvidenceEventRef, InvestigationRead, InvestigationReadsView, NavOpts } from '@/lib/types';
import { recordKindCountsText, recordKindFilterWord } from '@/lib/record-kind';

/** The words of each read's tool (the route's `tool`). */
export const TOOL_WORDS: Readonly<Record<string, string>> = {
  opening_read: 'Opening read',
  investigate_entity: 'Entity profile',
  log_stats: 'Counts',
  search_logs: 'Events',
  log_fields: 'Fields',
  surrounding_events: 'Surrounding events',
  es_query: 'Event lookup',
};

/** "Opening read", "Entity profile", ...; an unknown tool keeps a readable name. */
export function toolWord(tool: string | null | undefined): string {
  const key = String(tool ?? '');
  if (TOOL_WORDS[key]) return TOOL_WORDS[key];
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Read';
}

const WIDEN_WORDS: Readonly<Record<string, string>> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days' };

const WIDEN_REASON_WORDS: Readonly<Record<string, string>> = {
  no_activity_in_window: 'no activity in the case window',
  need_baseline: 'a baseline was needed',
  need_first_seen_history: 'first-seen history was needed',
  other: 'another reason the AI gave',
};

/** "Widened to 7 days: no activity in the case window", or null for a read not widened. */
export function widenText(read: Pick<InvestigationRead, 'widen' | 'widen_reason'>): string | null {
  if (!read.widen) return null;
  const span = WIDEN_WORDS[read.widen] ?? read.widen;
  const why = read.widen_reason ? WIDEN_REASON_WORDS[read.widen_reason] : null;
  return why ? `Widened to ${span}: ${why}` : `Widened to ${span}`;
}

/** The window cell: the widen words, else the window's label in sentence case. */
export function windowWord(read: InvestigationRead): string {
  const widened = widenText(read);
  if (widened) return widened.split(':')[0];
  const label = (read.window_label || '').trim();
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : 'Not recorded';
}

/** The noun a read's count is in, by its kind filter (R20-D4: never "events" for every kind). */
export function readNoun(read: Pick<InvestigationRead, 'record_kind'>, count: number): string {
  const one = count === 1;
  switch (read.record_kind) {
    case 'alert':
      return one ? 'alert' : 'alerts';
    case 'event':
      return one ? 'event' : 'events';
    case 'undeclared':
      return one ? 'undeclared record' : 'undeclared records';
    default:
      return one ? 'record' : 'records';
  }
}

/** A reason as the route sent it, without a leading "Not read:" and a final full stop. */
function bareReason(reason: string | null | undefined): string {
  return String(reason ?? '')
    .trim()
    .replace(/^not read:\s*/i, '')
    .replace(/\.$/, '');
}

/** The read limit refusals, said once: "Not read: read limit". */
const READ_LIMIT_RE = /read limit/i;

/**
 * The result cell (SPEC 6.1): "41 records, exact"; "at least 200 events"; "Timed out";
 * "Source busy"; "Not searchable: {reason}"; "Not read: read limit"; "Not read: {reason}";
 * "Not read: the audit log could not be written"; "No outcome recorded".
 */
export function resultWords(read: InvestigationRead): string {
  switch (read.status) {
    case 'ok': {
      if (typeof read.hits !== 'number' || !Number.isFinite(read.hits)) return 'Read, count not recorded';
      const n = read.hits;
      const count = n.toLocaleString('en-US');
      return read.exact ? `${count} ${readNoun(read, n)}, exact` : `at least ${count} ${readNoun(read, n)}`;
    }
    case 'timeout':
      return 'Timed out';
    case 'busy':
      return 'Source busy';
    case 'not_searchable': {
      const why = bareReason(read.reason);
      return why ? `Not searchable: ${why}` : 'Not searchable';
    }
    case 'refused': {
      const why = bareReason(read.reason);
      if (!why || READ_LIMIT_RE.test(why)) return 'Not read: read limit';
      return `Not read: ${why}`;
    }
    case 'audit_failed':
      return 'Not read: the audit log could not be written';
    case 'error': {
      const why = bareReason(read.reason);
      return why ? `Failed: ${why}` : 'Failed';
    }
    case 'no_outcome':
    default:
      return 'No outcome recorded';
  }
}

/** Whether a read's result is a failure or a refusal (drawn muted, never as a count). */
export function resultIsQuiet(read: InvestigationRead): boolean {
  return read.status !== 'ok';
}

/** "3 alerts, 38 events" from the read's counts by kind (empty when none). */
/** The read's kind counts ("1 alert, 5 events"). A search's counts come from the rows it
 *  returned, so when they add up to other than its total they say so ("5 events returned"),
 *  never a figure that reads as the whole. */
export function kindCountsWords(read: InvestigationRead): string {
  const text = recordKindCountsText(read.record_kinds ?? null);
  if (!text) return text;
  const sum = Object.values(read.record_kinds ?? {}).reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);
  return typeof read.hits === 'number' && sum !== read.hits ? `${text} returned` : text;
}

/** The kind filter word: "All kinds", "Alerts", "Events", "Undeclared". */
export function kindFilterWord(read: InvestigationRead): string {
  return recordKindFilterWord(read.record_kind ?? 'any');
}

/**
 * A read's source name, else the configured name of its source (`names`, from the sources
 * list), else its id, else "No source".
 */
export function readSourceName(
  read: Pick<InvestigationRead, 'source_name' | 'source_id'>,
  names?: Readonly<Record<string, string>>,
): string {
  const id = (read.source_id || '').trim();
  return (read.source_name || '').trim() || (id && (names?.[id] || '').trim()) || id || 'No source';
}

/** The distinct sources a run's reads named, in their order. */
export function readSources(reads: readonly InvestigationRead[]): string[] {
  const out: string[] = [];
  for (const read of reads) {
    const id = read.source_id || '';
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** "{n} source(s)" or the one source's name. */
function sourcesWords(reads: readonly InvestigationRead[], names?: Readonly<Record<string, string>>): string {
  const ids = readSources(reads);
  if (ids.length === 1) {
    const read = reads.find((r) => r.source_id === ids[0]);
    return read ? readSourceName(read, names) : ids[0];
  }
  return `${ids.length.toLocaleString('en-US')} sources`;
}

/** A window's range in the viewer's zone (a formatter bound to it), or null without one. */
export type RangeText = (from: string, to: string) => string;

/**
 * The module's header line (SPEC 6.1). v2: "7 of 12 reads · 3 sources · case window 4 Dec,
 * 09:12 to 10:27 UTC"; v1: "1 read · Corporate Elastic · last 24 hours".
 */
export function headerLine(view: InvestigationReadsView, range: RangeText, names?: Readonly<Record<string, string>>): string {
  const { count, rest } = headerParts(view, range, names);
  return [count, ...rest].join(' · ');
}

/** The header line in two parts: the read count (its own Explain) and the rest. */
export function headerParts(
  view: InvestigationReadsView,
  range: RangeText,
  names?: Readonly<Record<string, string>>,
): { count: string; rest: string[] } {
  const reads = view.reads ?? [];
  const used = typeof view.used === 'number' ? view.used : reads.length;
  const count =
    view.mode === 'v2' && typeof view.cap === 'number'
      ? `${used.toLocaleString('en-US')} of ${view.cap.toLocaleString('en-US')} reads`
      : `${used.toLocaleString('en-US')} read${used === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (reads.length) parts.push(sourcesWords(reads, names));
  const win = view.window;
  if (view.mode === 'v2' && win && win.from && win.to) {
    parts.push(`${(win.label || 'case window').trim()} ${range(win.from, win.to)}`);
  } else if (view.mode !== 'v2') {
    const label = reads.find((r) => r.window_label)?.window_label || 'last 24 hours';
    parts.push(label);
  }
  return { count, rest: parts };
}

/** The read-nothing sentences (SPEC 6.1 states). */
export function readNothingText(view: InvestigationReadsView): string | null {
  switch (view.read_nothing) {
    case 'router':
      return 'This run read no logs: the router decided without an investigation.';
    case 'killed':
      return 'This run read no logs: automated investigation was stopped.';
    case 'no_source': {
      const reasons = (view.not_read ?? [])
        .map((entry) => {
          const name = (entry.source || entry.source_id || '').trim();
          const why = bareReason(entry.reason);
          return name && why ? `${name}, ${why}` : name || why;
        })
        .filter(Boolean);
      return reasons.length
        ? `No log source could be read: ${reasons.join('; ')}.`
        : 'No log source could be read.';
    }
    default:
      return null;
  }
}

/** The footer's grounding sentence, when the AI cited events it had not seen. */
export function ungroundedText(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || count <= 0) return null;
  return count === 1
    ? '1 cited event was not among the events this investigation saw and was removed.'
    : `${count.toLocaleString('en-US')} cited events were not among the events this investigation saw and were removed.`;
}

export const FAIL_SAFE_TEXT = "Most of the AI's citations could not be verified, so this case was sent to a person.";
export const V1_NOTE = "This investigation used the original log access: the case's own source, the last 24 hours.";
export const NO_SOURCES_READ_TEXT = 'Queries and events need permission to read sources.';
export const PARTIAL_TEXT = "Showing the reads in this case's newest audit rows. Older ones are in the Audit log.";
export const NO_RUN_TEXT = 'No investigation has run on this case yet.';
/** A case the AI did investigate (it has a verdict) whose audit rows hold no run of reads. */
export const NO_READS_RECORDED_TEXT = "No log reads were recorded for this case's investigation.";
export const ERROR_TEXT = 'The reads could not be loaded.';
export const RUNNING_TEXT = "This run's reads load when it finishes.";

/** The query's language in words. */
export function languageWord(language: string | null | undefined): string {
  switch (language) {
    case 'kql':
      return 'KQL';
    case 'ring':
      return 'In-memory events';
    case 'dsl':
      return 'Query DSL';
    default:
      return 'Structured query';
  }
}

/** The Logs view a read can open (`logs_link`: `{page: 'logs', opts}`), or null. */
export function logsLinkOpts(read: Pick<InvestigationRead, 'logs_link'>): NavOpts | null {
  const link = read.logs_link;
  if (!link || typeof link !== 'object') return null;
  const opts = (link as { opts?: unknown }).opts;
  if (!opts || typeof opts !== 'object') return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(opts as Record<string, unknown>)) {
    if (typeof value === 'string' && value) out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = String(value);
  }
  return Object.keys(out).length ? (out as NavOpts) : null;
}

/** A run picker option's words: "4 Dec 2026, 09:14 · All sources (this case's latest)". */
export function runLabel(run: { ts: string; mode: 'v1' | 'v2' }, index: number, dayTime: (ts: string) => string): string {
  const access = run.mode === 'v2' ? 'All sources' : 'Original access';
  return `${dayTime(run.ts)} · ${access}${index === 0 ? " (this case's latest)" : ''}`;
}

/** The refs of a read the event sheet steps through. */
export function readRefs(read: InvestigationRead): EvidenceEventRef[] {
  return (read.event_refs ?? []).filter((ref) => ref && ref.source_id && ref.id);
}

/** The entity a read searched (`{kind, value}`), or null. The value is UNTRUSTED text. */
export function readEntity(read: InvestigationRead): { kind: string; value: string } | null {
  const entity = read.entity && typeof read.entity === 'object' ? read.entity : null;
  if (!entity || typeof entity.value !== 'string' || !entity.value) return null;
  return { kind: typeof entity.kind === 'string' ? entity.kind : '', value: entity.value };
}

/**
 * The accessible name of a row: "R2, Entity profile for 10.0.0.5 on Corporate Elastic, 41
 * records, exact, cited" (the Cited badge is said too, so a screen reader moving between rows
 * hears it).
 */
export function rowName(read: InvestigationRead, names?: Readonly<Record<string, string>>): string {
  const entity = readEntity(read);
  const on = entity ? ` for ${entity.value}` : '';
  const cited = read.cited ? ', cited' : '';
  return `${read.read_id}, ${toolWord(read.tool)}${on} on ${readSourceName(read, names)}, ${resultWords(read)}${cited}`;
}
