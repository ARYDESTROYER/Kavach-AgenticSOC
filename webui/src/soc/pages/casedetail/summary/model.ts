/**
 * The case Summary's pure rules (Round 17): which modules render and how wide, the AI
 * summary's lead, the Detection rows, the Decision's words and the short Timeline.
 *
 * Moved here from the Round 16 Brief (`OverviewPanel` and `DecisionLane`) and narrowed to
 * what the Summary shows; one rule per fact, so the tests, the Summary and the docs agree.
 *
 * Nothing here fetches, decides or mutates a case (#3). Every case-derived value is
 * returned as PLAIN DATA for the caller to render as a text node (#9).
 */
import type { Case, CaseRationale, Provenance } from '@/lib/types';

import { isAutoClosedByAI } from '@/soc/components/badges';
import { decisionWords } from '@/soc/components/caseActivityText';
import { caseOutcome, isHumanClosed } from '@/soc/components/outcome';

import { aiAssessed, entityScope, entityTypeLabel, type EntityScope } from '../caseFacts';
import { caseHistoryItems, type CaseHistoryItem } from '../CaseHistory';
import { autoCloseClass, type FpPolicy } from '../shared';
import { caseEventCount } from '../SignalProfile';

/* ------------------------------------------------------------------ text -- */

/** At most this many sentences of the AI's reading lead the Summary. */
export const SUMMARY_SENTENCES = 3;

/** The first `max` sentences of a longer text (falls back to the trimmed whole). */
export function leadSentences(text: string | null | undefined, max = SUMMARY_SENTENCES): string {
  const trimmed = (text || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  // A sentence ends at . ! or ? followed by a space, so "62.5" or "10.0.0.5" never split.
  return trimmed.split(/(?<=[.!?])\s+/).slice(0, max).join(' ').trim();
}

/** Compare two prose sentences ignoring case, spacing and trailing punctuation. */
export function normalizeSentence(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
}

/** The UTC day of a time, `2026-11-03`. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** "04:21 UTC", or "2026-11-03 04:21 UTC" when `withDate`. */
export function utcTime(ms: number, withDate: boolean): string {
  const iso = new Date(ms).toISOString();
  return `${withDate ? `${iso.slice(0, 10)} ` : ''}${iso.slice(11, 16)} UTC`;
}

/** "04:21": the clock of a time in UTC (the Timeline's column). */
export function utcClock(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16);
}

/** An epoch-millis field of the case, or null. */
export function epochField(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/* ------------------------------------------------------------- detection -- */

/** The Detection module's Entity row. Plain data (#9). */
export interface DetectionEntity {
  /** The entity-type token as stored (`ip`, `user`), for the Ask AI chip. */
  type: string;
  /** "User", "IP", or empty when the type is unknown. */
  typeLabel: string;
  value: string;
  scope: EntityScope | null;
}

/** The Detection module's Events row: a raw count and two recorded times, nothing derived. */
export interface DetectionEvents {
  count: number;
  /** "6 events", "1 event", or empty when the case holds none. */
  countText: string;
  /**
   * "16:39 to 16:42 UTC" (dated when the days differ), "first seen 16:39 UTC" when only the
   * first time is recorded, or empty when neither is.
   */
  span: string;
}

export interface DetectionFacts {
  entity: DetectionEntity | null;
  events: DetectionEvents | null;
}

/**
 * The Detection module's rows (Round 17, orchestrator D1): the primary entity and the
 * events. The rule and the source are the case title's and the inspector's, never repeated
 * here. A row with no value is null.
 */
export function detectionFacts(c: Case): DetectionFacts {
  const value = c.entity?.value ? String(c.entity.value).trim() : '';
  const type = String(c.entity?.type || c.entity_type || '').trim();
  const entity: DetectionEntity | null = value
    ? { type, typeLabel: type ? entityTypeLabel(type) : '', value, scope: entityScope(type, value) }
    : null;

  // One rule for the count, the inspector's (`SignalProfile.caseEventCount`).
  const count = caseEventCount(c);
  const first = epochField(c.first_seen_millis) ?? epochField(c.detected_at);
  const last = epochField(c.last_seen_millis);
  let span = '';
  if (first !== null) {
    const dated = last !== null && utcDay(first) !== utcDay(last);
    span =
      last !== null && last !== first
        ? `${utcTime(first, dated).replace(/ UTC$/, '')} to ${utcTime(last, dated)}`
        : `first seen ${utcTime(first, false)}`;
  }
  const events: DetectionEvents | null =
    count || span
      ? { count, countText: count ? `${count.toLocaleString()} event${count === 1 ? '' : 's'}` : '', span }
      : null;
  return { entity, events };
}

/* -------------------------------------------------------------- decision -- */

/**
 * The auto-close reading of a case the code decided or has yet to decide (one line), or
 * null when a person closed the case or the case was never assessed. `policy` is the
 * auto-close entry for the case's verdict (`policyForVerdict`, B27). Needs human never
 * auto-closes, whatever the policy says (code-enforced). Our own copy (#9).
 */
export function autoCloseLine(policy: FpPolicy | undefined, c: Case): string | null {
  if (isHumanClosed(c) || !aiAssessed(c)) return null;
  const cls = autoCloseClass(c.verdict);
  if (cls === 'needs_human') return 'Needs human review verdicts never auto-close. A person decides.';
  if (!policy) return null;
  const what = cls === 'true_positive' ? 'True-positive' : 'False-positive';
  if (!policy.enabled) {
    // Never beside a recorded AI close: the policy changed after it, and the record says so.
    if (isAutoClosedByAI(c.status, c.decision_by)) return null;
    return `${what} auto-close is off, so a person decides.`;
  }
  if (typeof policy.min_confidence !== 'number') return null;
  const conf = typeof c.confidence === 'number' ? c.confidence : null;
  const risk = typeof c.risk_score === 'number' ? c.risk_score : null;
  const confOk = conf !== null && conf >= policy.min_confidence;
  const riskOk = typeof policy.max_risk_score !== 'number' || (risk !== null && risk <= policy.max_risk_score);
  const bar = policy.min_confidence.toFixed(2);
  if (confOk && riskOk) {
    return `Eligible for auto-close: confidence is at or above the ${bar} bar and risk is within the policy ceiling.`;
  }
  if (!confOk) return `Below the ${bar} auto-close confidence bar, so it is held for a human.`;
  return 'Above the confidence bar, but risk exceeds the auto-close ceiling, so it is held for a human.';
}

/**
 * The Decision module's title. Who settled the case is its provenance tag (Code, or
 * Analyst when a person did), so the title never repeats the tag and never names a status:
 * "Decision", or "Analyst policy" for an operator's declared-benign close, which the Code
 * tag alone would not say.
 */
export function decisionTitle(c: Case): string {
  return caseOutcome(c).source === 'analyst_policy' ? 'Analyst policy' : 'Decision';
}

/** Who settled the case, as the Decision module reads it. */
export type DecidedBy = 'none' | 'code' | 'analyst' | 'analyst_policy';

export interface DecisionSummary {
  decidedBy: DecidedBy;
  /** The module's provenance: the code (and an operator's policy) or the person. */
  kind: Extract<Provenance, 'code' | 'analyst'>;
  title: string;
  /** The decision line, a sentence; empty on a person's close with no policy record. */
  line: string;
  /** The auto-close reading, or null. */
  autoClose: string | null;
  /** Who holds the authority, said once on the case. */
  authority: string;
}

/**
 * The Decision module's words (moved from the Round 16 `DecisionLane`, unchanged): the
 * code's record in words (`decisionWords`, shared with the History), the auto-close
 * reading against the entry for the case's verdict, and the authority sentence. The
 * verdict, confidence, risk, status and owner are the header's and never appear here (the
 * one-home rule); the model's reading is the AI summary's (G17).
 */
export function decisionSummary(c: Case, rationale: CaseRationale | null | undefined, policy: FpPolicy | undefined): DecisionSummary {
  const outcome = caseOutcome(c);
  const humanClosed = isHumanClosed(c);
  // An operator's declared-benign policy is neither a person's case work nor the model's.
  const policyClosed = outcome.source === 'analyst_policy';
  const title = decisionTitle(c);
  const kind = humanClosed && !policyClosed ? 'analyst' : 'code';
  const undecided = !humanClosed && !policyClosed && !aiAssessed(c) && !String(c.decision_by ?? '').trim();
  if (undecided) {
    return {
      decidedBy: 'none',
      kind: 'code',
      title,
      line: "No decision yet. The code decides after the AI's verdict.",
      autoClose: null,
      authority: '',
    };
  }
  const autoClose = autoCloseLine(policy, c);
  // The record in words: the route, and the reason it gives unless the auto-close reading
  // already says why. Any other text is never shown as it is: the Decision record keeps it.
  const words = decisionWords(rationale?.decision_rationale);
  const codeLine = words ? [words.route, autoClose ? '' : words.why].filter(Boolean).join(' ') : '';
  const personClosed = humanClosed && !policyClosed;
  const line = policyClosed
    ? `${outcome.headline}${outcome.by ? ` by ${outcome.by}` : ''}.`
    : personClosed
      ? codeLine
        ? `Before the analyst: ${codeLine}`
        : ''
      : codeLine || 'The server-side case policy recorded the outcome shown for this case.';
  const resolvedByHuman = String(c.status || '').toLowerCase() === 'resolved';
  const authority = policyClosed
    ? 'Closed by an operator rule that declared this detection benign. No model was asked.'
    : humanClosed
      ? `${resolvedByHuman ? 'Resolved' : 'Closed'} by an analyst (a human lifecycle action). The deterministic policy did not ${resolvedByHuman ? 'resolve' : 'close'} this case.`
      : 'Made by code against the auto-close policy, never by the model.';
  return {
    decidedBy: policyClosed ? 'analyst_policy' : humanClosed ? 'analyst' : 'code',
    kind,
    title,
    line,
    autoClose,
    authority,
  };
}

/* -------------------------------------------------------- replaced close -- */

/** The analyst verbs that end a case (`routes._ACTION_STATUS`: closed or resolved). */
const CLOSING_ACTIONS = new Set(['close', 'confirm_fp', 'resolve']);

/** The terminal statuses a person's close moves a case into. */
const TERMINAL = new Set(['closed', 'resolved']);

/**
 * Whether a person's lifecycle action ended the case: a closing verb, or a status change
 * (`set_status`, the status menu and the bulk form) whose move on the status timeline,
 * made at the same time (`case.updated_at`), went to closed or resolved.
 */
function closedByAction(c: Case, entry: Record<string, unknown>): boolean {
  const action = String(entry.action ?? '');
  if (CLOSING_ACTIONS.has(action)) return true;
  if (action !== 'set_status') return false;
  const ts = String(entry.ts ?? '');
  const moves = Array.isArray(c.status_history) ? c.status_history : [];
  return Boolean(ts) && moves.some((m) => m?.at === ts && TERMINAL.has(String(m?.to_status ?? '').toLowerCase()));
}

/** The sentence a replaced close carries (the replaced-close notice's words, FXF). */
export const CLOSE_REPLACED_TEXT = 'The AI investigation then replaced the close.';

/**
 * The history index of a person's close that a later AI run replaced, or -1: the case is
 * open, and walking the history back from its newest entry, events that arrived (`attach`)
 * are skipped, a `decision` is noted, and the first entry by a person settles it (D10).
 */
export function replacedCloseIndex(c: Case): number {
  const status = String(c.status ?? '').toLowerCase();
  if (TERMINAL.has(status)) return -1;
  const history = Array.isArray(c.history) ? c.history : [];
  let decided = false;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object') continue;
    const event = String(entry.event ?? '');
    if (event === 'attach') continue;
    if (event === 'decision') {
      decided = true;
      continue;
    }
    return decided && event === 'analyst_action' && closedByAction(c, entry) ? i : -1;
  }
  return -1;
}

/** Whether a person's newest close was replaced by a later AI run (see {@link replacedCloseIndex}). */
export function closeReplaced(c: Case): boolean {
  return replacedCloseIndex(c) >= 0;
}

/* -------------------------------------------------------------- timeline -- */

/** One row of the Summary's Timeline. Titles are Console words; `who` is UNTRUSTED. */
export interface TimelineRow {
  key: string;
  /** Epoch millis of the row, or null when it carries no readable time. */
  ms: number | null;
  title: string;
  /** A person's name (a text node, #9), shown as "by {who}". */
  who: string;
  /** Who produced it: the source, the code or a person. */
  kind: Extract<Provenance, 'source' | 'code' | 'analyst'>;
  /** A sentence after the title (the replaced close). */
  note: string;
}

export interface SummaryTimeline {
  /** The rows to show, oldest first; `elided` marks where the folded rows sit. */
  rows: TimelineRow[];
  /** How many rows were folded into "{n} more in Activity" (0 when none). */
  hidden: number;
  /** Where the "more" row goes: after this many shown rows (null when none is hidden). */
  hiddenAfter: number | null;
  /** The rows span more than one UTC day: each day's first row shows its date. */
  multiDay: boolean;
}

/** At most this many rows show on the Summary; Activity holds the whole history. */
export const TIMELINE_MAX = 5;

/** The event name behind a history item (`caseHistoryItems` keys are `{index}-{event}`). */
function itemEvent(item: CaseHistoryItem): { index: number; event: string } {
  const dash = item.key.indexOf('-');
  return { index: Number(item.key.slice(0, dash)), event: item.key.slice(dash + 1) };
}

/** The provenance of a history row: the code decides (#3), events come from the source. */
function rowKind(event: string, item: CaseHistoryItem): TimelineRow['kind'] {
  if (event === 'attach') return 'source';
  if (event === 'decision' || event === 'analyst_policy') return 'code';
  return item.actor === 'person' ? 'analyst' : 'code';
}

/**
 * The Summary's short Timeline (Round 17): the first event and the case opening lead,
 * then the case's history in append order (the History's own words and actors, never
 * re-sorted by time), oldest first. Consecutive `attach` entries fold into one row. With
 * more than {@link TIMELINE_MAX} rows it keeps the first two and the newest two, always
 * keeps the newest person row (with the replaced-close sentence when a run replaced it),
 * and says how many it folded.
 */
export function summaryTimeline(c: Case, max = TIMELINE_MAX): SummaryTimeline {
  const rows: TimelineRow[] = [];
  const first = epochField(c.first_seen_millis) ?? epochField(c.detected_at);
  if (first !== null) rows.push({ key: 'first-event', ms: first, title: 'First event', who: '', kind: 'source', note: '' });
  const opened = epochField(c.created_at);
  if (opened !== null) rows.push({ key: 'case-opened', ms: opened, title: 'Case opened', who: '', kind: 'code', note: '' });

  const replaced = replacedCloseIndex(c);
  const history = Array.isArray(c.history) ? c.history : [];
  // `caseHistoryItems` is newest first: the Summary reads oldest first.
  const items = [...caseHistoryItems(c)].reverse();
  let attachRun: { row: TimelineRow; added: number; known: boolean } | null = null;
  for (const item of items) {
    const { index, event } = itemEvent(item);
    const ms = item.ts ? epochField(item.ts) : null;
    if (event === 'attach') {
      const raw = history[index] as Record<string, unknown> | undefined;
      const added = Number(raw?.added_events);
      const count = Number.isFinite(added) && added > 0 ? Math.round(added) : 0;
      if (attachRun) {
        attachRun.added += count;
        attachRun.known = attachRun.known && count > 0;
        attachRun.row.ms = ms ?? attachRun.row.ms;
        attachRun.row.title = attachRun.known
          ? `${attachRun.added.toLocaleString('en-US')} new event${attachRun.added === 1 ? '' : 's'} attached`
          : 'New events attached';
        continue;
      }
      const row: TimelineRow = { key: item.key, ms, title: item.title, who: '', kind: 'source', note: '' };
      attachRun = { row, added: count, known: count > 0 };
      rows.push(row);
      continue;
    }
    attachRun = null;
    const kind = rowKind(event, item);
    rows.push({
      key: item.key,
      ms,
      title: item.title,
      who: kind === 'analyst' ? item.who : '',
      kind,
      note: index === replaced ? CLOSE_REPLACED_TEXT : '',
    });
  }

  const days = new Set(rows.filter((r) => r.ms !== null).map((r) => utcDay(r.ms as number)));
  const multiDay = days.size > 1;
  if (rows.length <= max) return { rows, hidden: 0, hiddenAfter: null, multiDay };

  const head = rows.slice(0, 2);
  let tail = rows.slice(-2);
  // The newest person row always shows, with its sentence (the newest row stays last).
  let person = -1;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].kind === 'analyst') {
      person = i;
      break;
    }
  }
  if (person >= 2 && person < rows.length - 2) tail = [rows[person], rows[rows.length - 1]];
  const shown = [...head, ...tail];
  return { rows: shown, hidden: rows.length - shown.length, hiddenAfter: head.length, multiDay };
}

/* --------------------------------------------------------------- modules -- */

/** The Summary's modules, in their one DOM order. */
export const SUMMARY_MODULE_ORDER = ['ai-summary', 'next-step', 'decision', 'detection', 'context', 'timeline'] as const;
export type SummaryModuleId = (typeof SUMMARY_MODULE_ORDER)[number];

/** Which modules have something to say (a module with no data does not render). */
export interface SummaryModuleInputs {
  nextStep: boolean;
  detection: boolean;
  context: boolean;
  timeline: boolean;
}

/** The modules that render, in order. The AI summary and the Decision always render. */
export function summaryModules(input: SummaryModuleInputs): SummaryModuleId[] {
  return SUMMARY_MODULE_ORDER.filter((id) => {
    if (id === 'next-step') return input.nextStep;
    if (id === 'detection') return input.detection;
    if (id === 'context') return input.context;
    if (id === 'timeline') return input.timeline;
    return true;
  });
}

/** Full-width modules: the AI summary and the Next step span every column. */
const FULL = '@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3';
const TWO_COL_FILL = '@[36rem]/summary:col-span-2';
const THREE_COL_FILL_TWO = '@[64rem]/summary:col-span-2';
const THREE_COL_FILL_ALL = '@[64rem]/summary:col-span-3';
const THREE_COL_ONE = '@[64rem]/summary:col-span-1';

/**
 * The column span of each rendered module (critique 18: one generic rule, no hole in any
 * absence). The AI summary and the Next step take the whole row. The other modules flow
 * in rows of two (from a 36rem pane) or three (from 64rem), and the last module of an
 * unfinished row stretches to fill it, so a missing module never leaves an empty cell.
 */
export function summarySpans(modules: readonly SummaryModuleId[]): Partial<Record<SummaryModuleId, string>> {
  const out: Partial<Record<SummaryModuleId, string>> = {};
  const cards = modules.filter((id) => id !== 'ai-summary' && id !== 'next-step');
  for (const id of modules) if (id === 'ai-summary' || id === 'next-step') out[id] = FULL;
  const n = cards.length;
  cards.forEach((id, i) => {
    const last = i === n - 1;
    const classes: string[] = [];
    const twoFill = last && n % 2 === 1;
    if (twoFill) classes.push(TWO_COL_FILL);
    if (last && n % 3 === 1) classes.push(THREE_COL_FILL_ALL);
    else if (last && n % 3 === 2) classes.push(THREE_COL_FILL_TWO);
    else if (twoFill) classes.push(THREE_COL_ONE);
    out[id] = classes.join(' ');
  });
  return out;
}
