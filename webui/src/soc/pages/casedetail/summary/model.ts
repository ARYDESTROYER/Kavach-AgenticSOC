/**
 * The case Summary's pure rules (Round 17, redrawn in Round 18): which modules render and
 * how wide, the AI summary's lead, the detection lead, the decision's words and the
 * case's history in order.
 *
 * Round 18 (the visual Summary, package SUM) keeps the words and puts the pictures in
 * their own pure models beside this one: `situation-model.ts` (the gate meter, the risk
 * composition, the SLA clocks), `activity-model.ts` (the two lanes), `scope-model.ts`,
 * `chain-model.ts` and `related-model.ts`. One rule per fact, so the tests, the Summary
 * and the docs agree.
 *
 * Nothing here fetches, decides or mutates a case (#3). Every case-derived value is
 * returned as PLAIN DATA for the caller to render as a text node (#9).
 */
import { recordedRiskInputs } from '@/lib/explain/risk';
import type { Case, CaseRationale, Provenance } from '@/lib/types';

import { isAutoClosedByAI } from '@/soc/components/badges';
import { decisionWords, triggerSentenceText } from '@/soc/components/caseActivityText';
import { caseOutcome, isHumanClosed } from '@/soc/components/outcome';

import { aiAssessed } from '../caseFacts';
import { caseHistoryItems, type CaseHistoryItem } from '../CaseHistory';
import { autoCloseClass, type FpPolicy } from '../shared';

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

/**
 * The last event's time as recorded at scoring: the first event plus the span the risk
 * score recorded (`risk_breakdown.inputs.span_seconds`), or null when either is missing.
 * The Case has no `last_seen_millis` of its own, so a caller labels this "at scoring".
 */
export function lastSeenAtScoring(c: Case): number | null {
  const first = epochField(c.first_seen_millis);
  const span = recordedRiskInputs(c.risk_breakdown)?.span_seconds;
  if (first === null || typeof span !== 'number' || !Number.isFinite(span) || span < 0) return null;
  return first + Math.round(span * 1000);
}

/** A recorded number of the trigger, or null. */
function triggerNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 120 as "2 minutes", 90 as "90 seconds", 3600 as "1 hour" (a correlation window). */
export function windowWords(seconds: number): string {
  const unit = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  if (seconds >= 3600 && seconds % 3600 === 0) return unit(seconds / 3600, 'hour');
  if (seconds >= 60 && seconds % 60 === 0) return unit(seconds / 60, 'minute');
  return unit(Math.round(seconds), 'second');
}

/**
 * The detection lead (Round 17 review; the Activity's detection lane since Round 18): how
 * the detection fired, from the trigger's structured fields only, never the rule or the
 * entity (the case title and the Scope already name them): "Every occurrence is investigated · source
 * severity 90", "At least 5 events in 2 minutes · source severity 50 to 75" (the source's own scale,
 * never the case's severity band). A trigger recorded before those
 * fields existed reads as its stored sentence; Evidence keeps the stored sentence in full.
 * A case built from event records (`origin_role` `event`) reads "Every occurrence is
 * clustered": a signal, not the rule's mode, sends event clusters to an investigation
 * (Round 19 EVR), so it never claims an investigation the case may not have had.
 * Our own words from an enum and numbers (#9); empty when nothing was recorded.
 */
export function detectionLead(c: Case): string {
  const raw = (c as { trigger_reason?: unknown }).trigger_reason;
  const t = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!t) return '';
  const mode = typeof t.mode === 'string' ? t.mode : '';
  const n = triggerNumber(t.n);
  const windowSeconds = triggerNumber(t.window_seconds);
  const observed = triggerNumber(t.observed_count);
  let how = '';
  if (mode === 'every') how = c.origin_role === 'event' ? 'Every occurrence is clustered' : 'Every occurrence is investigated';
  else if (mode === 'threshold' && n !== null && n > 0 && windowSeconds !== null && windowSeconds > 0) {
    how = `At least ${Math.round(n).toLocaleString('en-US')} event${n === 1 ? '' : 's'} in ${windowWords(windowSeconds)}`;
  } else if (mode === 'never') how = 'Investigated on request';
  else if (observed !== null && observed > 0) {
    how = `${Math.round(observed).toLocaleString('en-US')} matching event${observed === 1 ? '' : 's'}`;
  }
  const low = triggerNumber(t.severity_min);
  const high = triggerNumber(t.severity_max);
  // Correlation leaves a zero severity out of its sentence; so does the lead.
  const severity =
    low !== null && high !== null && (low || high)
      ? low === high
        ? `source severity ${String(low)}`
        : `source severity ${String(low)} to ${String(high)}`
      : '';
  if (how) return [how, severity].filter(Boolean).join(' · ');
  // An older trigger carries only its sentence.
  return triggerSentenceText(typeof t.sentence === 'string' ? t.sentence : '');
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
 * The decision's title (the Round 17 Decision module's; Round 18 draws the decision line
 * in the Situation band). Who settled the case is its provenance tag (Code, or Analyst
 * when a person did), so the title never repeats the tag and never names a status:
 * "Decision", or "Analyst policy" for an operator's declared-benign close, which the Code
 * tag alone would not say.
 */
export function decisionTitle(c: Case): string {
  return caseOutcome(c).source === 'analyst_policy' ? 'Analyst policy' : 'Decision';
}

/** Who settled the case, as the Situation band's decision line reads it. */
export type DecidedBy = 'none' | 'code' | 'analyst' | 'analyst_policy';

export interface DecisionSummary {
  decidedBy: DecidedBy;
  /** The module's provenance: the code (and an operator's policy) or the person. */
  kind: Extract<Provenance, 'code' | 'analyst'>;
  title: string;
  /**
   * The decision line, a sentence: who settled the case and how ("Closed by meera.pillai.",
   * "Sent to an analyst by the case policy."). A person's name in it is UNTRUSTED text the
   * caller renders as a text node (#9).
   */
  line: string;
  /** A muted line under it: what the code did before a person settled the case, or empty. */
  secondary: string;
  /**
   * The Situation band's one decision row, without a full stop: "Resolved by asha.iyer",
   * "Sent to an analyst by the case policy", "Closed automatically by the case policy".
   * What the code did before a person settled the case is the Decision record's.
   */
  short: string;
  /** The auto-close reading, or null. */
  autoClose: string | null;
  /** Who holds the authority, said once on the case. */
  authority: string;
}

/**
 * The person who ended the case: the newest closing action in its history (a closing verb,
 * or a status change to closed or resolved), else the classification's analyst. Empty when
 * neither is recorded. UNTRUSTED text (#9).
 */
export function closingAnalyst(c: Case): string {
  const history = Array.isArray(c.history) ? c.history : [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object' || entry.event !== 'analyst_action') continue;
    if (!closedByAction(c, entry)) continue;
    const who = typeof entry.analyst === 'string' ? entry.analyst.trim() : '';
    if (who) return who;
  }
  return (caseOutcome(c).by ?? '').trim();
}

/**
 * The decision line's words (the Situation band). The code's record in words (`decisionWords`, shared with the
 * Timeline): an automatic close reads "Closed automatically by the case policy.", never as
 * the AI's (#3). On a case a person ended, the line is the person's decision ("Closed by
 * meera.pillai.") and what the code did before it is the muted secondary line. The
 * auto-close reading is checked against the entry for the case's verdict, and the authority
 * sentence is said once. The header's current values (verdict, confidence, risk, status,
 * outcome and owner) never appear here; the model's reading is the AI summary's (G17).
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
      secondary: '',
      short: 'No decision yet',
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
  const resolved = String(c.status || '').toLowerCase() === 'resolved';
  if (personClosed) {
    const who = closingAnalyst(c);
    return {
      decidedBy: 'analyst',
      kind,
      title,
      line: `${resolved ? 'Resolved' : 'Closed'} by ${who || 'an analyst'}.`,
      secondary: codeLine ? `Before that: ${codeLine}` : '',
      short: `${resolved ? 'Resolved' : 'Closed'} by ${who || 'an analyst'}`,
      autoClose,
      authority: `A person ${resolved ? 'resolved' : 'closed'} this case, not the case policy.`,
    };
  }
  return {
    decidedBy: policyClosed ? 'analyst_policy' : 'code',
    kind,
    title,
    line: policyClosed
      ? `${outcome.headline}${outcome.by ? ` by ${outcome.by}` : ''}.`
      : codeLine || 'The server-side case policy recorded the outcome shown for this case.',
    secondary: '',
    short: policyClosed
      ? `${outcome.headline}${outcome.by ? ` by ${outcome.by}` : ''}`
      : (words?.route || 'The case policy recorded the outcome').replace(/\.$/, ''),
    autoClose,
    authority: policyClosed
      ? 'Closed by an operator rule that declared this detection benign. No model was asked.'
      : 'Made by code against the auto-close policy, never by the model.',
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

/** One event of the case's history (the Activity's case clock). Titles are Console words; `who` is UNTRUSTED. */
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
  /**
   * Round 19 (EVR, C16): where an hourly `attach` row starts (its `first_ts`), so the case
   * clock draws it as a span to `ms`. Absent for every other row.
   */
  fromMs?: number | null;
}

/** Where folded rows sit: after `after` shown rows, `count` rows are in Activity. */
export interface TimelineFold {
  after: number;
  count: number;
}

export interface SummaryTimeline {
  /** The rows to show, oldest first. */
  rows: TimelineRow[];
  /** How many rows were folded in all (0 when none). */
  hidden: number;
  /**
   * Each run of folded rows, in order, where it sits among the shown rows: one
   * "{n} more in Activity" row per gap, so the list stays in time order (a run before and
   * a run after a kept person row are two gaps).
   */
  folds: TimelineFold[];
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

/**
 * The provenance of a history row: events come from the source, a person's work is the
 * person's, and everything else is the code's. `caseHistoryItems` never gives a decision
 * or an analyst policy close a person actor (#3), so both read as the code's.
 */
function rowKind(event: string, item: CaseHistoryItem): TimelineRow['kind'] {
  if (event === 'attach') return 'source';
  return item.actor === 'person' ? 'analyst' : 'code';
}

/**
 * A decision row in the decision line's words (one phrasing per fact, Round 17 review):
 * the route `decide()`'s recorded rationale gives, else the same words from the entry's
 * status. Never "by the AI" (#3). The History keeps its own short titles.
 */
function decisionRowTitle(entry: Record<string, unknown> | undefined, fallback: string): string {
  const rationale = typeof entry?.rationale === 'string' ? entry.rationale : '';
  const route = decisionWords(rationale)?.route ?? '';
  if (route) return route.replace(/\.$/, '');
  const status = String(entry?.status ?? '').toLowerCase();
  if (status === 'closed') return 'Closed automatically by the case policy';
  if (status === 'resolved') return 'Resolved automatically by the case policy';
  if (status === 'needs_human' || status === 'escalated' || entry?.escalate === true) {
    return 'Sent to an analyst by the case policy';
  }
  return fallback;
}

/**
 * The Summary's short Timeline (Round 17): the first event and the case opening lead,
 * then the case's history in append order (the History's own words and actors, never
 * re-sorted by time), oldest first. Consecutive `attach` entries fold into one row; a
 * decision row uses the decision line's words. With more than {@link TIMELINE_MAX}
 * rows it keeps the first two and the newest two, always keeps the newest person row
 * (with the replaced-close sentence when a run replaced it), shows a lone folded row
 * rather than a marker for it while there is room, and says where each run of folded
 * rows sits.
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
    const raw = history[index] as Record<string, unknown> | undefined;
    if (event === 'attach') {
      const added = Number(raw?.added_events);
      const count = Number.isFinite(added) && added > 0 ? Math.round(added) : 0;
      // Round 19 (EVR, C16): an hourly entry spans `first_ts` to `ts`.
      const firstMs = typeof raw?.first_ts === 'string' ? epochField(raw.first_ts) : null;
      const from = firstMs !== null && ms !== null && firstMs < ms ? firstMs : null;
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
      if (from !== null) row.fromMs = from;
      attachRun = { row, added: count, known: count > 0 };
      rows.push(row);
      continue;
    }
    attachRun = null;
    const kind = rowKind(event, item);
    rows.push({
      key: item.key,
      ms,
      title: event === 'decision' ? decisionRowTitle(raw, item.title) : item.title,
      who: kind === 'analyst' ? item.who : '',
      kind,
      note: index === replaced ? CLOSE_REPLACED_TEXT : '',
    });
  }

  const days = new Set(rows.filter((r) => r.ms !== null).map((r) => utcDay(r.ms as number)));
  const multiDay = days.size > 1;
  if (rows.length <= max) return { rows, hidden: 0, folds: [], multiDay };

  // Keep the first two and the newest two; the newest person row (with its sentence)
  // takes the place of the second newest when it is older than both.
  const last = rows.length - 1;
  const keep = new Set<number>([0, 1, last - 1, last]);
  let person = -1;
  for (let i = last; i >= 0; i -= 1) {
    if (rows[i].kind === 'analyst') {
      person = i;
      break;
    }
  }
  if (person >= 2 && person < last - 1) {
    keep.delete(last - 1);
    keep.add(person);
  }
  // A gap of one row takes the same space as its marker: show the row while there is room.
  const kept = () => [...keep].sort((a, b) => a - b);
  for (const [i, j] of pairs(kept())) {
    if (j - i === 2 && keep.size < max) keep.add(i + 1);
  }
  const shownIdx = kept();
  const folds: TimelineFold[] = [];
  shownIdx.forEach((index, position) => {
    const next = shownIdx[position + 1];
    if (next !== undefined && next - index > 1) folds.push({ after: position + 1, count: next - index - 1 });
  });
  const shown = shownIdx.map((i) => rows[i]);
  return { rows: shown, hidden: rows.length - shown.length, folds, multiDay };
}

/** Consecutive pairs of a sorted list. */
function pairs(list: number[]): Array<[number, number]> {
  return list.slice(1).map((value, i) => [list[i], value]);
}

/* --------------------------------------------------------------- modules -- */

/** The Summary's modules, in their one DOM order (Round 18). */
export const SUMMARY_MODULE_ORDER = [
  'situation',
  'ai-summary',
  'response',
  'attack-chain',
  'activity',
  'scope',
  'related',
] as const;
export type SummaryModuleId = (typeof SUMMARY_MODULE_ORDER)[number];

/** How the Attack chain draws: none, compact chips (one or two tactics) or the full strip. */
export type AttackChainForm = 'none' | 'compact' | 'full';

/** Which modules have something to draw (a module with nothing to draw does not render). */
export interface SummaryModuleInputs {
  response: boolean;
  attackChain: AttackChainForm;
  activity: boolean;
  scope: boolean;
  related: boolean;
}

/** The modules that render, in order. The Situation band and the AI summary always render. */
export function summaryModules(input: SummaryModuleInputs): SummaryModuleId[] {
  return SUMMARY_MODULE_ORDER.filter((id) => {
    if (id === 'response') return input.response;
    if (id === 'attack-chain') return input.attackChain !== 'none';
    if (id === 'activity') return input.activity;
    if (id === 'scope') return input.scope;
    if (id === 'related') return input.related;
    return true;
  });
}

/** The span classes, each written out whole so Tailwind generates them. */
const SPAN_TWO: Record<1 | 2, string> = { 1: '', 2: '@[36rem]/summary:col-span-2' };
const SPAN_THREE: Record<1 | 2 | 3, string> = {
  1: '@[64rem]/summary:col-span-1',
  2: '@[64rem]/summary:col-span-2',
  3: '@[64rem]/summary:col-span-3',
};

/** A module's preferred span at three columns and at two. */
/** What the spans need to know about the modules' content beyond which ones render. */
export interface SummarySpanOptions {
  /**
   * The Scope is short: no events read (or no pair to draw), so only the primary entity
   * and a few recorded values. It then sits beside the Related cases, and the Activity
   * takes the row, so a short Scope never leaves a half-empty panel beside a tall one.
   */
  scopeShort?: boolean;
}

function preferred(
  id: SummaryModuleId,
  modules: readonly SummaryModuleId[],
  options: SummarySpanOptions,
): { three: 1 | 2 | 3; two: 1 | 2 } {
  const shortScope = Boolean(options.scopeShort) && modules.includes('scope');
  switch (id) {
    case 'ai-summary':
      return { three: modules.includes('response') ? 2 : 3, two: 2 };
    case 'response':
      return { three: 1, two: 2 };
    case 'attack-chain':
      // The chain takes the row in both forms: its 15-tick strip reads as the kill chain's
      // rail across the pane, and a one-column chain beside a tall module left a blank panel.
      return { three: 3, two: 2 };
    case 'activity':
      return { three: shortScope ? 3 : 2, two: 2 };
    // A Scope that draws its flow is about as tall as the Activity, so at two columns it
    // takes the row rather than stand beside the short Related cases.
    case 'scope':
      return { three: 1, two: shortScope ? 1 : 2 };
    case 'related':
      return { three: shortScope ? 2 : 3, two: shortScope ? 1 : 2 };
    case 'situation':
    default:
      return { three: 3, two: 2 };
  }
}

/**
 * Pack spans row by row over `columns`: a module that does not fit closes the row by
 * widening the module before it, and the last module fills its row, so no cell is empty.
 */
function pack(ids: readonly SummaryModuleId[], want: (id: SummaryModuleId) => number, columns: number): Map<SummaryModuleId, number> {
  const out = new Map<SummaryModuleId, number>();
  let row: SummaryModuleId[] = [];
  let used = 0;
  const close = () => {
    if (row.length && used < columns) {
      const last = row[row.length - 1];
      out.set(last, (out.get(last) ?? 1) + (columns - used));
    }
    row = [];
    used = 0;
  };
  for (const id of ids) {
    const span = Math.min(columns, Math.max(1, want(id)));
    if (used + span > columns) close();
    out.set(id, span);
    row.push(id);
    used += span;
    if (used === columns) close();
  }
  close();
  return out;
}

/**
 * The column span of each rendered module (Round 18). Reading order and DOM order stay the
 * module order; the grid follows the case pane (`@container/summary`).
 *
 *   - One column below a 36rem pane: every module takes the row.
 *   - Two columns (from 36rem): every module takes the row, except a short Scope (no
 *     events read) and the Related cases, which sit side by side when both are there.
 *   - Three columns (from 64rem): the Situation band takes the row; the AI summary takes
 *     two columns with the Response beside it (the row when there is none); the Attack
 *     chain takes the row (its strip is the kill chain's rail across the pane); the
 *     Activity takes two columns with the Scope beside it, two modules of about one
 *     height; the Related cases take the row. A short Scope (no events read) sits beside
 *     the Related cases instead, and the Activity takes the row. Rows are packed so none
 *     has a hole.
 */
export function summarySpans(
  modules: readonly SummaryModuleId[],
  options: SummarySpanOptions = {},
): Partial<Record<SummaryModuleId, string>> {
  const three = pack(modules, (id) => preferred(id, modules, options).three, 3);
  const two = pack(modules, (id) => preferred(id, modules, options).two, 2);
  const out: Partial<Record<SummaryModuleId, string>> = {};
  for (const id of modules) {
    const w = (two.get(id) ?? 2) as 1 | 2;
    const t = (three.get(id) ?? 3) as 1 | 2 | 3;
    out[id] = [SPAN_TWO[w], SPAN_THREE[t]].filter(Boolean).join(' ');
  }
  return out;
}
