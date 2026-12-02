/**
 * DecisionCard: the deterministic decision record (Round-7 #9a), shown in the Summary's
 * Decision record sheet since Round 17.
 *
 * The authority for whether a case closes or escalates is `case_manager.decide()` (#3),
 * evaluated against the operator-configured AutoClosePolicy, never raw model output. The
 * record shows what the code compared: the verdict, confidence and risk inputs, what the
 * decision did at the time, the exact matched policy clause (the thresholds `decide()`
 * compared against), the deterministic rationale string, and the objection window while
 * it is open.
 *
 * Round 16 (research explainability D1, D8): it shows the RECORDED decision: the
 * decision span's status and decider when the span says it reports the recorded decision
 * (`source: "recorded"`). A span of an older build is a read-time re-run of `decide()`
 * with today's policy, so it never supplies the outcome, the decider or a fresh objection
 * window here. The thresholds come from the gate recorded at decision time when the span
 * carries one, otherwise from today's policy clause, labelled "thresholds not recorded".
 * Both auto-close conditions are stated with their numbers, and a "policy changed since"
 * note appears when today's policy differs.
 *
 * Round 17 (review): a flat label and value list on the sheet's own background, no tinted
 * card, chips or accent border, so every value reads at full contrast and wraps rather
 * than being cut. What the decision did is labelled "At decision time", never shown as a
 * live status (the header has the case's current status). Who settled the case is the
 * Summary Decision module's tag, so it is not repeated here.
 *
 * SECURITY (#9): the deterministic rationale and any status or verdict tokens are our own
 * or backend-derived controlled strings, rendered as PLAIN text nodes only, never
 * markup, never an href or CSS value. This record only READS; it never decides or mutates.
 */
import * as React from 'react';
import { GitBranch, Lock } from 'lucide-react';

import type { Case, CaseRationale } from '@/lib/types';
import type { DecisionPayload, TimelineResponse, TraceSpan } from '@/soc/pages/CaseDetail.api';
import { DASH, formatTimestamp, humanizeToken } from '@/lib/format';
import { cn } from '@/lib/cn';
import { ExplainTrigger } from '@/design-system/explain';
import { displayScore, trimmed } from '@/lib/explain/rounding';
import type { Explanation } from '@/lib/explain/types';
import {
  FAILED_RUN_SENTENCE,
  compareWithPolicy,
  comparisonSentence,
  readDecision,
  type DecisionThresholds,
} from '@/lib/explain/decision';

import { isAutoClosedByAI } from '@/soc/components/badges';
import { decisionPayload } from '@/soc/components/TraceTimeline';

/* ------------------------------------------------------------------ helpers -- */

/** Find the terminal `decision` span in a timeline (the one `decide()` produced). */
function terminalDecisionSpan(timeline: TimelineResponse | null): TraceSpan | null {
  const spans = timeline?.spans ?? [];
  const decisions = spans.filter((s) => s.kind === 'decision');
  return decisions.length ? decisions[decisions.length - 1] : null;
}

/** The decision owner that means "an operator's rule-level declaration closed this". */
const ANALYST_POLICY = 'analyst_policy';

/** True for a parseable instant still in the future (an objection window still open). */
function isFutureInstant(iso?: string | null): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > Date.now();
}

/** The rule-level declaration that closed this case, when one did. */
function analystPolicyRules(c: Case): string[] {
  const policy = (c as { analyst_policy?: { rule_ids?: unknown } }).analyst_policy;
  const rules = policy?.rule_ids;
  return Array.isArray(rules) ? rules.map((r) => String(r)) : [];
}

/** The qualifying analyst-precedent fact this investigation was given, if any. */
interface PrecedentSignalView {
  status?: string;
  reason?: string;
  qualifies?: boolean;
  confirmed_false_positive?: number;
  confirmed_true_positive?: number;
  min_confirmed?: number;
  top_score?: number | null;
  min_similarity?: number;
  truncated?: boolean;
  rule_ids?: unknown;
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/**
 * Why a precedent signal did not qualify, in words, by its status. A status the server
 * reads no counts for (`disabled`, `not_applicable`, an unreadable history) never shows
 * counts: its zeros were not read, so stating them would invent a history.
 */
const PRECEDENT_NOT_USED: Record<string, string> = {
  disabled: 'not used, because precedent promotion is off',
  not_applicable: 'not used, because this case has no detection rule to match',
  unavailable: 'not used, because the confirmed history could not be read',
};
const PRECEDENT_WHY: Record<string, string> = {
  conflicting: 'this rule has confirmed malicious outcomes',
  insufficient: 'fewer confirmed benign outcomes than needed',
  not_retrieved: 'no matching precedent was retrieved for this case',
  unavailable: 'the read was cut short, so the counts are lower bounds',
};

/** True when the server read this rule's confirmed counts for the signal. */
function precedentCounted(signal: PrecedentSignalView): boolean {
  const status = String(signal.status || '');
  if (signal.qualifies || ['qualified', 'conflicting', 'insufficient', 'not_retrieved'].includes(status)) return true;
  // An unavailable read carries counts only when it was cut short (lower bounds).
  return status === 'unavailable' && signal.truncated === true;
}

function outcomes(n: number, kind: string, atLeast: boolean): string {
  return `${atLeast ? 'at least ' : ''}${n.toLocaleString('en-US')} confirmed ${kind}`;
}

/**
 * The precedent line (research data-visibility R9): always shown, so a decision that did
 * not lean on precedent says why. Counts, the minimum and the reason are our own data,
 * stated only when the server read them; the reason is shown in words.
 */
export function precedentLine(signal: PrecedentSignalView | null): string {
  if (!signal) return 'Precedent: not recorded for this investigation.';
  const status = String(signal.status || '');
  if (!precedentCounted(signal)) {
    return `Precedent: ${PRECEDENT_NOT_USED[status] ?? 'not used for this investigation'}.`;
  }
  const atLeast = signal.truncated === true;
  const benign = count(signal.confirmed_false_positive);
  const malicious = count(signal.confirmed_true_positive);
  const counts = `${outcomes(benign, 'benign', atLeast)} and ${outcomes(malicious, 'malicious', atLeast)} outcome${
    malicious === 1 ? '' : 's'
  } for this rule`;
  const needed = count(signal.min_confirmed);
  const neededText = needed ? `; ${needed.toLocaleString('en-US')} needed` : '';
  if (signal.qualifies) return `Precedent: ${counts}${neededText}; it qualified as evidence.`;
  const why = PRECEDENT_WHY[status];
  return `Precedent: ${counts}${neededText}; it did not qualify${why ? ` (${why})` : ''}.`;
}

/** The precedent facts in full (research data-visibility R9): the click panel of the line. */
export function precedentExplanation(signal: PrecedentSignalView | null): Explanation | null {
  if (!signal) return null;
  const counted = precedentCounted(signal);
  const source = 'Recorded with the investigation';
  const inputs: Explanation['inputs'] = [
    { key: 'status', label: 'Status', value: humanizeToken(signal.status || 'unknown'), source },
  ];
  if (counted) {
    const atLeast = signal.truncated === true ? 'at least ' : '';
    inputs.push(
      { key: 'benign', label: 'Confirmed benign', value: `${atLeast}${count(signal.confirmed_false_positive).toLocaleString('en-US')}`, source },
      { key: 'malicious', label: 'Confirmed malicious', value: `${atLeast}${count(signal.confirmed_true_positive).toLocaleString('en-US')}`, source },
    );
  }
  if (count(signal.min_confirmed)) {
    inputs.push({ key: 'min_confirmed', label: 'Benign outcomes needed', value: count(signal.min_confirmed).toLocaleString('en-US'), source: 'Precedent settings' });
  }
  if (typeof signal.top_score === 'number' && Number.isFinite(signal.top_score)) {
    inputs.push({
      key: 'top_score',
      label: 'Best match',
      value: `${trimmed(signal.top_score, 4)} against a floor of ${trimmed(count(signal.min_similarity), 4)}`,
      source,
    });
  }
  if (signal.truncated) inputs.push({ key: 'truncated', label: 'History read', value: 'Cut short', source });
  return {
    metric: 'precedent',
    title: 'Precedent',
    value: signal.status ?? null,
    display: precedentLine(signal),
    summary: precedentLine(signal),
    formula: 'qualifies when no confirmed malicious outcome, at least the needed confirmed benign outcomes, and a match above the floor',
    inputs,
    steps: [],
    provenance: 'recorded',
    provenanceNote: 'Recorded when the investigation ran.',
    caveats: ['Precedent can add evidence for the AI. It never closes a case on its own.'],
  };
}
function precedentSignal(c: Case): PrecedentSignalView | null {
  const raw = (c as { precedent_signal?: PrecedentSignalView | null }).precedent_signal;
  return raw && typeof raw === 'object' ? raw : null;
}

/* --------------------------------------------------------------- clause row -- */

/**
 * One label and value of the decision record, on the sheet's background (no tile, so the
 * value is never cut: it wraps). `value` is controlled text.
 */
const Fact: React.FC<{ label: string; value: string; mono?: boolean; testId?: string }> = ({ label, value, mono, testId }) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className={cn('min-w-0 break-words text-foreground', mono && 'font-mono tabular-nums')} data-testid={testId}>
      {value}
    </dd>
  </>
);

/** Words for what the code did at decision time (the recorded status and decider). */
const AT_DECISION: Record<string, string> = {
  needs_human: 'Sent to an analyst',
  escalated: 'Sent to an analyst and escalated',
  closed: 'Closed automatically',
  resolved: 'Resolved automatically',
};

/**
 * What the recorded decision did, in words ("Sent to an analyst and escalated"), or null
 * when the decision recorded no status. A close the decider recorded as a person's or an
 * operator policy's says so. Our own words from enum tokens (#9).
 */
function outcomeAtDecision(status: unknown, decisionBy: unknown, escalate: boolean): string | null {
  const s = String(status ?? '').toLowerCase().trim();
  if (!s) return null;
  const by = String(decisionBy ?? '').toLowerCase().trim();
  if ((s === 'closed' || s === 'resolved') && by === ANALYST_POLICY) return 'Closed by an analyst policy';
  if ((s === 'closed' || s === 'resolved') && (by === 'analyst' || by === 'human')) {
    return s === 'resolved' ? 'Resolved by an analyst' : 'Closed by an analyst';
  }
  if (s === 'needs_human' && escalate) return AT_DECISION.escalated;
  return Object.prototype.hasOwnProperty.call(AT_DECISION, s) ? AT_DECISION[s] : humanizeToken(s);
}

/* --------------------------------------------------------------- component -- */

export interface DecisionCardProps {
  c: Case;
  rationale: CaseRationale | null;
  timeline: TimelineResponse | null;
}

/**
 * The pinned deterministic-decision authority card. Prefers the exact values recorded
 * on the terminal decision span, falling back to the rationale, then the case.
 */
/** True when two policy entries name different bars (the "policy changed since" test). */
function thresholdsDiffer(a: DecisionThresholds | null, b: DecisionThresholds | null): boolean {
  if (!a || !b) return false;
  return (
    (a.enabled !== null && b.enabled !== null && a.enabled !== b.enabled) ||
    (a.min_confidence !== null && b.min_confidence !== null && a.min_confidence !== b.min_confidence) ||
    (a.max_risk_score !== null && b.max_risk_score !== null && a.max_risk_score !== b.max_risk_score)
  );
}

export const DecisionCard: React.FC<DecisionCardProps> = ({ c, rationale, timeline }) => {
  const span = terminalDecisionSpan(timeline);
  const d: DecisionPayload = span ? decisionPayload(span) : {};
  const reading = readDecision(d);
  // A span that reports the recorded decision may supply the outcome; an older span is a
  // read-time re-run with today's policy and never does (D1).
  const recordedSpan = reading?.source === 'recorded';
  // The newest run failed (WP10 `run_failed`): code routed the case without comparing
  // anything with the auto-close policy, so no clause is shown as if it decided.
  const runFailed = reading?.runFailed === true;
  const gate = reading?.gate ?? null;

  const verdict = gate?.verdict ?? c.verdict ?? rationale?.verdict ?? d.verdict;
  const confidence =
    typeof gate?.confidence === 'number'
      ? gate.confidence
      : typeof c.confidence === 'number'
        ? c.confidence
        : typeof rationale?.confidence === 'number'
          ? rationale.confidence
          : d.confidence;
  const riskScore = typeof gate?.risk_score === 'number' ? gate.risk_score : c.risk_score;
  const status = (recordedSpan ? reading?.status : null) ?? c.status ?? rationale?.status;
  const decisionByRaw = (recordedSpan ? reading?.decisionBy : null) ?? c.decision_by ?? rationale?.decision_by;
  const escalate = recordedSpan ? d.escalate === true : String(status || '').toLowerCase() === 'escalated';

  // The DETERMINISTIC rationale string (our own / backend copy): plain text (#9). The
  // recorded rationale first; a read-time re-run's summary never stands in for it.
  const rationaleText = rationale?.decision_rationale || (recordedSpan ? span?.summary : '') || '';

  // The FP objection deadline: the recorded one only (a re-run computes "now + window").
  const objectionWindow =
    (recordedSpan ? reading?.objectionWindowExpiresAt : null) ?? c.objection_window_expires_at ?? null;
  const autoClosed = isAutoClosedByAI(status, decisionByRaw);
  const policyRules = analystPolicyRules(c);
  const precedent = precedentSignal(c);

  // The thresholds: recorded at decision time when the span carries the gate, else
  // today's policy clause, labelled so.
  const recordedThresholds: DecisionThresholds | null = gate
    ? {
        enabled: gate.class_enabled,
        min_confidence: gate.min_confidence,
        max_risk_score: gate.max_risk_score,
        objection_window_minutes: gate.objection_window_minutes,
        note: null,
      }
    : null;
  const currentThresholds = runFailed ? null : reading?.current ?? null;
  const thresholds = runFailed ? null : recordedThresholds ?? currentThresholds;
  const clause = d.policy_clause;
  const verdictText = typeof verdict === 'string' ? verdict : null;
  const comparison = thresholds
    ? compareWithPolicy(
        verdictText,
        typeof confidence === 'number' ? confidence : null,
        typeof riskScore === 'number' ? riskScore : null,
        thresholds,
      )
    : null;
  const policyChanged =
    reading?.policyChanged === true || (recordedThresholds !== null && thresholdsDiffer(recordedThresholds, currentThresholds));
  const todayComparison =
    policyChanged && currentThresholds
      ? compareWithPolicy(
          verdictText,
          typeof confidence === 'number' ? confidence : null,
          typeof riskScore === 'number' ? riskScore : null,
          currentThresholds,
        )
      : null;
  const autoClosable = thresholds?.enabled ?? clause?.auto_closable;
  const codeNote = thresholds?.note ?? clause?.note ?? null;

  // What the code did, at decision time (from the recorded decision only: the case's
  // current status may since have changed, and the header shows that).
  const atDecision = recordedSpan
    ? outcomeAtDecision(reading?.status, decisionByRaw, escalate)
    : policyRules.length
      ? 'Closed by an analyst policy'
      : null;
  const objectionOpen = isFutureInstant(objectionWindow);

  return (
    <section aria-label="Deterministic decision" data-testid="decision-card" className="space-y-4 text-sm">
      {/* The inputs decide() compared, as a flat list on the sheet's own background: no
          tinted card and no chips, so every value reads at full contrast and nothing is
          cut (Round 17 review). */}
      <dl
        className="grid grid-cols-[minmax(7rem,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2"
        data-testid="decision-inputs"
      >
        {atDecision ? <Fact label="At decision time" value={atDecision} testId="decision-at-time" /> : null}
        <Fact label="Verdict" value={verdict ? humanizeToken(verdict) : DASH} />
        <Fact
          label="Confidence"
          value={typeof confidence === 'number' ? `${Math.round((confidence <= 1 ? confidence * 100 : confidence))}%` : DASH}
        />
        <Fact label="Risk score" value={typeof riskScore === 'number' ? `${displayScore(riskScore)}/100` : DASH} />
      </dl>

      {/* ---------------------------------- the matched AutoClosePolicy clause */}
      {runFailed ? (
        <p className="text-foreground" data-testid="decision-run-failed">
          {FAILED_RUN_SENTENCE} No auto-close policy was evaluated for this run.
        </p>
      ) : thresholds || clause ? (
        <div className="space-y-2 border-t border-border/60 pt-4" data-testid="decision-clause">
          <div className="space-y-0.5 text-xs text-muted-foreground">
            <p className="flex items-center gap-1.5">
              <GitBranch className="h-3 w-3" aria-hidden />
              <span className="font-medium">Policy clause evaluated</span>
            </p>
            {/* Its own line, so a narrow sheet never wraps a separator to the start of a line. */}
            <p data-testid="decision-clause-basis">
              {recordedThresholds
                ? 'Thresholds as recorded at decision time.'
                : "Today's policy: the thresholds were not recorded for this decision."}
            </p>
          </div>
          {codeNote ? (
            /* TRUSTED policy note (our own copy): plain text node. */
            <p className="text-foreground">{codeNote}</p>
          ) : (
            <dl className="grid grid-cols-[minmax(7rem,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2">
              <Fact
                label="Verdict class"
                value={verdictText ? humanizeToken(verdictText) : clause?.verdict_class ? humanizeToken(clause.verdict_class) : DASH}
              />
              <Fact label="Auto-close" value={autoClosable ? 'On for this verdict' : 'Off for this verdict'} testId="decision-auto-close-state" />
              {typeof thresholds?.min_confidence === 'number' ? (
                <Fact label="Confidence bar" value={String(thresholds.min_confidence)} mono />
              ) : null}
              {typeof thresholds?.max_risk_score === 'number' ? (
                <Fact label="Risk ceiling" value={String(thresholds.max_risk_score)} mono />
              ) : null}
            </dl>
          )}
          {/* Both auto-close conditions with their numbers (D8), never half of the predicate. */}
          {comparison ? (
            <p className="text-foreground" data-testid="decision-conditions">
              {comparisonSentence(comparison)}
            </p>
          ) : null}
          {policyChanged ? (
            <p className="text-warning-text" role="note" data-testid="decision-policy-changed">
              {todayComparison
                ? `The auto-close policy changed since this decision. ${comparisonSentence(todayComparison, 'current')}`
                : 'The auto-close policy changed since this decision. The values above are the ones in force at the time.'}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* An operator's rule-level declaration closed this with NO model call, so the usual
          verdict and confidence story does not apply. */}
      {policyRules.length ? (
        <p className="text-muted-foreground" data-testid="decision-analyst-policy">
          {`Closed by an operator declaration that ${policyRules.join(', ')} is benign in this environment. No investigation ran and no model was called, so there is no verdict or confidence to report. Revoke the declaration in Detection & Rules to resume investigating this detection.`}
        </p>
      ) : null}

      {/* Why a close leaned on institutional history: auditable and reversible. */}
      {precedent?.qualifies ? (
        <p className="text-muted-foreground">
          {`Analyst-confirmed precedent was promoted for this investigation: ${precedent.confirmed_false_positive ?? 0} prior confirmed-benign outcome(s) for this exact detection rule were supplied to the investigator as evidence. The verdict remained the model's and the close or escalate decision remained the deterministic policy's.`}
        </p>
      ) : null}

      {/* The precedent facts behind the decision, always (data-visibility R9). */}
      <p className="text-xs text-muted-foreground" data-testid="decision-precedent">
        <ExplainTrigger explanation={precedentExplanation(precedent)}>{precedentLine(precedent)}</ExplainTrigger>
      </p>

      {/* ------------------------------------------ deterministic rationale */}
      {rationaleText ? (
        <div className="space-y-1 border-t border-border/60 pt-4">
          <p className="text-xs font-medium text-muted-foreground">Recorded rationale</p>
          {/* Controlled deterministic prose: plain text (#9). */}
          <p className="whitespace-pre-wrap break-words text-foreground" data-testid="decision-rationale">
            {rationaleText}
          </p>
        </div>
      ) : null}

      {/* ------------------------------------------------- objection window */}
      {objectionOpen ? (
        <p className="text-xs text-muted-foreground" data-testid="decision-objection">
          {autoClosed
            ? `Closed automatically; a person can reopen it until ${formatTimestamp(objectionWindow)}.`
            : `Objection window open until ${formatTimestamp(objectionWindow)}.`}
        </p>
      ) : null}

      <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          The close or escalate decision is made by deterministic code against the operator-configured auto-close
          policy, never by raw model output.
        </span>
      </p>
    </section>
  );
};

export default DecisionCard;
