/**
 * Why a case is still waiting for an investigation (Round 16 SPEC §4.5 WP14, research
 * data-visibility R13). Shown only for a case with no AI verdict that records an
 * `awaiting_reason`: the reason in plain words, and "Why is this waiting?", a popover that
 * reads `GET /api/cases/{id}/forwarding` when it opens. That route walks the same
 * deterministic gates ingest walked, with today's settings, and for the risk floor it
 * gives the routing score against the floor. The routing score uses only the signals
 * available before enrichment, so it can differ from the case's stored risk.
 *
 * Round 19 (EVR, SPEC 5.3): a cluster from a feed declared as Events goes to an
 * investigation on a signal. The popover shows the decision as it was recorded ("At the
 * time") before today's walk ("With today's settings"), the six signals with their states,
 * and the events share of the AI budget. An Event activity case gets its tools under the
 * card (`EventActivityActions`, lazy).
 *
 * It is also the inspector's hold-reason fact (research data-visibility R6): while a case
 * is on hold, the reason the Hold dialog recorded (`status_reason`), as "On hold: ...".
 *
 * The stored reason is machine text that is never printed raw: it is mapped to the
 * Console's words. The gate and signal sentences are the server's own words over
 * configuration and numbers, never log text; the hold reason is a person's text. All of
 * them are rendered as text nodes (#9). It only narrates: nothing here decides or changes
 * the case (#3).
 */
import * as React from 'react';
import { Ban, Check, Clock, Minus } from 'lucide-react';

import { getCaseForwarding, type CaseForwarding, type CaseForwardingSignal } from '@/lib/api-case-records';
import { isEventActivity } from '@/lib/case-members';
import { errorMessage } from '@/lib/errorMessage';
import { dailyResetText, eventsShareSentence } from '@/lib/events-share';
import { explainRoutingSignals } from '@/lib/explain/events';
import { formatDayTime, type ViewerZone } from '@/lib/time';
import type { Case } from '@/lib/types';
import { ExplainTrigger } from '@/design-system/explain';
import { useViewerZone } from '@/soc/appearance';

import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';

const EventActivityActions = React.lazy(() => import('./EventActivityActions'));

export interface AwaitingReasonProps {
  caseRecord: Case;
  /**
   * Round 19 (the integration review DEMO-2): the case's rule values name the module that logged
   * the events (the triage read's `rule_kind`), so the Event activity tools do not offer the
   * allowlist action.
   */
  ruleIsModule?: boolean;
  /** The triage read that says so has not answered yet (the allowlist action waits for it). */
  ruleKindPending?: boolean;
  /** Injectable for tests. */
  load?: (caseId: string, signal?: AbortSignal) => Promise<CaseForwarding>;
}

/** The stored reason, read defensively (it is not on every case). */
export function awaitingReasonOf(c: Case): string {
  const value = (c as { awaiting_reason?: unknown }).awaiting_reason;
  return typeof value === 'string' ? value.trim() : '';
}

/** A routing score or floor as the server prints it: up to two decimals, never rounded to a pass. */
function score(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** The stored reasons Round 19 adds (`engine/events_routing.py`), matched exactly. */
export const NO_SIGNAL_REASON = 'no routing signal: event clusters go to an investigation on a signal, not on volume';
export const EVENTS_SHARE_REASON_DAILY = 'deferred: event investigations reached their share of the daily AI budget';
export const EVENTS_SHARE_REASON_MONTHLY = 'deferred: event investigations reached their share of the 30-day AI budget';

/** The signals, in their order and words (SPEC 4.3). */
export const SIGNAL_WORDS: Readonly<Record<string, string>> = {
  allowlist: 'Allowlisted rule',
  rule: 'Detection rule mapped to ATT&CK',
  severity: 'High or critical event',
  reputation: 'Known bad address',
  anomaly: 'Baseline anomaly',
  asset: 'Critical asset',
};

/** A signal state in words (also its screen reader word). */
export const SIGNAL_STATE_WORDS: Readonly<Record<string, string>> = {
  fired: 'Fired',
  not_fired: 'Did not fire',
  learning: 'Learning',
  off: 'Off',
  unavailable: 'Unavailable',
  not_read: 'Not read',
  not_applicable: 'Does not apply',
};

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AwaitingWordsOptions {
  /** `Case.routing.decided_at_ms`: when the routing decision was recorded. */
  decidedAtMs?: number | null;
  zone?: ViewerZone;
  now?: number;
}

/** The reason the ingest pipeline recorded, in plain words. */
export function awaitingWords(reason: string, opts: AwaitingWordsOptions = {}): string {
  const text = reason.trim();
  if (!text) return '';
  const now = opts.now ?? Date.now();
  // Exact matches first (Round 19 EVR): the stored reasons are never shown raw.
  if (text === NO_SIGNAL_REASON) {
    return 'No signal sent these events to an investigation. Event clusters are investigated on a signal (an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a known bad address in the reputation cache, a baseline anomaly, or a critical asset with a sign beyond volume), not on volume.';
  }
  if (text === EVENTS_SHARE_REASON_DAILY || text === EVENTS_SHARE_REASON_MONTHLY) {
    const decided = typeof opts.decidedAtMs === 'number' && opts.decidedAtMs > 0 ? opts.decidedAtMs : null;
    if (decided !== null && now - decided > DAY_MS) {
      return 'The budget stopped this more than a day ago. Investigate to run it.';
    }
    if (text === EVENTS_SHARE_REASON_MONTHLY) {
      return "Waiting for budget room. The AI spend reached the share of the 30-day budget kept for event clusters, so this starts when the 30-day spend falls below the share or the budget is raised.";
    }
    return `Waiting for budget room. The day's AI spend reached the share of the budget kept for event clusters, so this starts when there is room again (after ${dailyResetText(opts.zone ?? 'local', now)} or when the budget is raised).`;
  }
  if (/^deferred:/i.test(text)) {
    return 'Waiting for a free investigation slot. The cap on automatic investigations per poll was reached, so it starts on a later poll.';
  }
  if (text === 'automated background investigation is disabled') return 'Automatic investigation is turned off.';
  if (text === "every event is below its feed's severity floor") return "Every event is below its feed's severity floor.";
  if (text === 'auto-correlate is off for this source or feed') return 'Auto-correlate is off for this source or feed.';
  // The score is stored with up to two decimals (an older case stored a whole number).
  const floor = /^available-signal routing score (\d+(?:\.\d+)?) is below the auto-investigate floor (\d+(?:\.\d+)?)$/.exec(text);
  if (floor) {
    return `Its routing score, ${score(Number(floor[1]))}, is below the floor of ${score(Number(floor[2]))} for an automatic investigation.`;
  }
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.');
}

/** Whether the waiting words need the "Waiting:" label (not when they open with "Waiting"). */
export function waitingLabel(words: string): boolean {
  return !/^waiting\b/i.test(words.trim());
}

/** What each forwarding gate means, in plain words. */
export const GATE_WORDS: Record<string, string> = {
  ignored: 'Every event belongs to a feed set to be ignored.',
  suppressed: 'Every event matches a live suppression rule.',
  background_scan: 'Automatic investigation is turned off.',
  severity_floor: "Every event is below its feed's severity floor.",
  auto_correlate: 'Auto-correlate is off for this source or feed.',
  no_signal: 'No signal fired, so these events did not go to an investigation.',
  risk_floor: 'The routing score is below the floor for an automatic investigation.',
  events_share: "The day's AI spend reached the share of the budget kept for event clusters.",
  forwarded: 'With today\'s settings, these events would go to an investigation.',
  unknown: 'The events of this case can no longer be read, so the gates cannot be walked again.',
};

/** The routing decision as recorded, in plain words (`CaseRouting.gate`). */
export const RECORDED_GATE_WORDS: Record<string, string> = {
  alert: 'Sent to an investigation: an alerts-role detection.',
  allowlist: 'Sent to an investigation: a rule is on the auto-forward allowlist.',
  signal: 'Sent to an investigation on a signal.',
  volume: 'Sent to an investigation on the routing score.',
  no_signal: GATE_WORDS.no_signal,
  risk_floor: 'The routing score was below the floor for an automatic investigation.',
  events_share: 'Held: event investigations had reached their share of the AI budget.',
};

/** What held a cluster the gate sent (`CaseRouting.held`), in words. */
export const HELD_WORDS: Readonly<Record<'share' | 'cap', string>> = {
  share: 'event investigations had reached their share of the AI budget',
  cap: 'the limit on automatic investigations per poll was reached',
};

/** How a recorded forward was sent, as the opening of a held sentence. */
const SENT_OPENING: Readonly<Record<string, string>> = {
  alert: 'An alerts-role detection sent it',
  allowlist: 'A rule on the auto-forward allowlist sent it',
  volume: 'Its routing score reached the floor',
};

/**
 * The hold of a recorded decision: the record's `held`, or, for a record written before the
 * field, the stored waiting reason (a share or cap deferral) when the recorded gate sent it.
 */
export function recordedHold(
  recorded: { gate: string; held?: 'share' | 'cap' | null },
  reason?: string | null,
): 'share' | 'cap' | null {
  if (recorded.held === 'share' || recorded.held === 'cap') return recorded.held;
  const sent = ['alert', 'allowlist', 'signal', 'volume'].includes(recorded.gate);
  const text = (reason ?? '').trim();
  if (!sent || !text.startsWith('deferred:')) return null;
  return text === EVENTS_SHARE_REASON_DAILY || text === EVENTS_SHARE_REASON_MONTHLY ? 'share' : 'cap';
}

/** "A signal fired (High or critical event), but the investigation was held: ..." */
export function heldSentence(gate: string, fired: readonly string[], hold: 'share' | 'cap'): string {
  const opening =
    gate === 'signal' || (fired.length && !SENT_OPENING[gate])
      ? fired.length
        ? `A signal fired (${firedWords(fired)})`
        : 'A signal fired'
      : SENT_OPENING[gate] ?? 'It would have gone to an investigation';
  return `${opening}, but the investigation was held: ${HELD_WORDS[hold]}.`;
}

/** The fired signals in words, in their order ("Critical asset, Baseline anomaly"). */
export function firedWords(fired: readonly string[]): string {
  const order = Object.keys(SIGNAL_WORDS);
  return [...fired]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((name) => SIGNAL_WORDS[name] ?? name)
    .join(', ');
}

function SignalGlyph({ state }: { state: string }) {
  const cls = 'mt-0.5 size-3.5 shrink-0';
  if (state === 'fired') return <Check className={`${cls} text-success-text`} aria-hidden />;
  if (state === 'not_fired') return <Minus className={`${cls} text-muted-foreground`} aria-hidden />;
  if (state === 'learning') return <Clock className={`${cls} text-muted-foreground`} aria-hidden />;
  return <Ban className={`${cls} text-muted-foreground`} aria-hidden />;
}

export const SignalList: React.FC<{ signals: readonly CaseForwardingSignal[] }> = ({ signals }) => {
  const fired = signals.filter((s) => s.state === 'fired').length;
  return (
    <div className="space-y-1" data-testid="awaiting-signals">
      <p className="font-medium text-foreground">
        <ExplainTrigger explanation={explainRoutingSignals(fired)}>Signals</ExplainTrigger>
      </p>
      <ul className="space-y-1">
        {signals.map((s) => (
          <li key={s.signal} className="flex gap-1.5" data-signal={s.signal} data-signal-state={s.state}>
            <SignalGlyph state={s.state} />
            <span className="min-w-0">
              <span className="text-foreground">{SIGNAL_WORDS[s.signal] ?? s.signal}</span>
              <span className="sr-only">{` (${SIGNAL_STATE_WORDS[s.state] ?? s.state})`}</span>
              <span className="text-muted-foreground">{`: ${s.sentence}`}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * The signals as recorded at the time (X18): each with its state in the Console's words (the
 * record keeps states and numbers, never a sentence). Drawn under "At the time" when today's
 * walk has no signals to show (a push source, or events that cannot be read back).
 */
export const RecordedSignalList: React.FC<{
  signals: ReadonlyArray<{ signal: string; state: string }>;
}> = ({ signals }) => (
  <div className="space-y-1" data-testid="awaiting-recorded-signals">
    <p className="font-medium text-foreground">Signals checked</p>
    <ul className="space-y-1">
      {signals.map((s) => (
        <li key={s.signal} className="flex gap-1.5" data-signal={s.signal} data-signal-state={s.state}>
          <SignalGlyph state={s.state} />
          <span className="min-w-0">
            <span className="text-foreground">{SIGNAL_WORDS[s.signal] ?? s.signal}</span>
            <span className="text-muted-foreground">{`: ${SIGNAL_STATE_WORDS[s.state] ?? s.state}`}</span>
          </span>
        </li>
      ))}
    </ul>
  </div>
);

/** Today's walk could not run because the case's source is a push source (X18). */
export const PUSH_SOURCE_WORDS = "Push sources cannot be read back, so today's walk is not available.";

/** The events share line under today's walk, for an event-born cluster (SPEC 5.5). */
function shareLine(data: CaseForwarding, zone: ViewerZone): string | null {
  const share = data.events_share;
  if (!share || data.origin_role !== 'event') return null;
  const dailyCap = share.window === 'daily' && share.limit_usd !== null && share.share > 0 ? share.limit_usd / share.share : null;
  const monthlyCap = share.monthly_limit_usd !== null && share.share > 0 ? share.monthly_limit_usd / share.share : null;
  return eventsShareSentence({ share: { ...share, reached_at: null }, dailyCap, monthlyCap, zone });
}

export const ForwardingDetails: React.FC<{
  data: CaseForwarding;
  zone?: ViewerZone;
  /** The case's stored waiting reason: dates a hold on a record written before `held`. */
  awaitingReason?: string | null;
}> = ({ data, zone = 'local', awaitingReason = null }) => {
  const recorded = data.recorded ?? null;
  const signals = data.signals ?? [];
  // In signal mode the routing score belongs to the asset row (its server sentence);
  // volume mode, and a server before 0.2.1, keep the line.
  const signalMode = data.routing_mode === 'signal' && signals.length > 0;
  const share = shareLine(data, zone);
  const push = data.gate === 'unknown' && data.unknown_reason === 'push_source';
  const hold = recorded ? recordedHold(recorded, awaitingReason) : null;
  const recordedLine = recorded
    ? hold
      ? heldSentence(recorded.gate, recorded.fired, hold)
      : RECORDED_GATE_WORDS[recorded.gate] ?? GATE_WORDS[recorded.gate] ?? 'Recorded.'
    : null;
  const gateLine = push ? PUSH_SOURCE_WORDS : GATE_WORDS[data.gate] ?? data.sentence;
  // X6: the list under it repeats the server's no-signal and sent-on-a-signal sentences, and a
  // gate line the "At the time" block already said is not said twice.
  const sentenceRepeats = push || (signalMode && (data.gate === 'no_signal' || data.gate === 'forwarded'));
  const gateRepeats = recordedLine !== null && gateLine === recordedLine;
  const today = (
    <>
      {gateRepeats ? null : <p className="text-foreground">{gateLine}</p>}
      {data.sentence && GATE_WORDS[data.gate] && !sentenceRepeats ? (
        <p className="text-muted-foreground">{data.sentence}</p>
      ) : null}
      {!signalMode && typeof data.routing_total === 'number' && typeof data.risk_floor === 'number' ? (
        <p className="text-muted-foreground" data-testid="awaiting-routing">
          {`Routing score ${score(data.routing_total)} against a floor of ${score(data.risk_floor)}${
            data.routing_gate_applied ? '' : ' (the floor does not apply to these events)'
          }. The routing score uses only the signals known before enrichment, so it can differ from the case's risk.`}
        </p>
      ) : null}
      {signals.length ? <SignalList signals={signals} /> : null}
      {share ? (
        <p className="text-muted-foreground" data-testid="awaiting-share">
          {share}
        </p>
      ) : null}
      {(data.notes ?? []).length ? (
        <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
          {(data.notes ?? []).map((note, index) => (
            <li key={`${index}-${note}`}>{note}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
  if (!recorded) {
    return (
      <div className="space-y-2 text-xs" data-testid="awaiting-forwarding">
        {today}
        <p className="text-muted-foreground">This reading uses today&apos;s settings.</p>
      </div>
    );
  }
  const decided = recorded.decided_at ? formatDayTime(recorded.decided_at, { zone }) : null;
  const recordedSignals = (recorded.signals ?? []).filter((sig) => sig && typeof sig.signal === 'string');
  return (
    <div className="space-y-3 text-xs" data-testid="awaiting-forwarding">
      <section className="space-y-1" data-testid="awaiting-recorded" aria-label="At the time">
        <p className="font-medium text-foreground">{decided ? `At the time (${decided})` : 'At the time'}</p>
        <p className="text-foreground" data-testid="awaiting-recorded-gate">
          {recordedLine}
        </p>
        {recorded.fired.length && !hold ? (
          <p className="text-muted-foreground">{`Signals that fired: ${firedWords(recorded.fired)}.`}</p>
        ) : null}
        {!signals.length && recordedSignals.length ? <RecordedSignalList signals={recordedSignals} /> : null}
      </section>
      <section className="space-y-2 border-t border-border/60 pt-2" data-testid="awaiting-today" aria-label="With today's settings">
        <p className="font-medium text-foreground">With today&apos;s settings</p>
        {today}
      </section>
    </div>
  );
};

export const AwaitingReason: React.FC<AwaitingReasonProps> = ({
  caseRecord,
  load = getCaseForwarding,
  ruleIsModule = false,
  ruleKindPending = false,
}) => {
  const reason = awaitingReasonOf(caseRecord);
  const zone = useViewerZone();
  const [open, setOpen] = React.useState(false);
  const [state, setState] = React.useState<
    { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: CaseForwarding }
  >({ kind: 'loading' });
  const titleId = React.useId();

  React.useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setState({ kind: 'loading' });
    let pending: Promise<CaseForwarding>;
    try {
      pending = load(caseRecord.case_id, controller.signal);
    } catch (error) {
      pending = Promise.reject(error);
    }
    pending
      .then((data) => {
        if (!controller.signal.aborted) setState({ kind: 'ready', data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ kind: 'error', message: errorMessage(error, 'Why this case is waiting could not be loaded.') });
        }
      });
    return () => controller.abort();
  }, [open, caseRecord.case_id, load]);

  // The hold reason (data-visibility R6): the reason the Hold dialog recorded, while the
  // case is on hold. Person-written text: a plain text node (#9).
  const holdReason = caseRecord.status === 'on_hold' ? (caseRecord.status_reason ?? '').trim() : '';
  const hold = holdReason ? (
    <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground" data-testid="hold-reason">
      <span className="text-foreground">On hold: </span>
      {holdReason}
    </p>
  ) : null;
  if (caseRecord.verdict || !reason) return hold;
  const activity = isEventActivity(caseRecord);
  const words = awaitingWords(reason, { decidedAtMs: caseRecord.routing?.decided_at_ms ?? null, zone });
  return (
    <div className="space-y-1" data-testid="awaiting-reason">
      {hold}
      <p className="text-xs text-muted-foreground" data-testid="awaiting-words">
        {/* A sentence that starts "Waiting for ..." says it already (X14). */}
        {waitingLabel(words) ? <span className="text-foreground">Waiting: </span> : null}
        {words}
      </p>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Why is this waiting?
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-labelledby={titleId}
          className="max-h-[min(70vh,32rem)] w-[min(92vw,24rem)] space-y-2 overflow-y-auto"
        >
          <p id={titleId} className="text-sm font-semibold text-foreground">
            Why this case is waiting
          </p>
          {state.kind === 'loading' ? <p className="text-xs text-muted-foreground">Reading the gates.</p> : null}
          {state.kind === 'error' ? (
            <p role="alert" className="text-xs text-critical-text">
              {state.message}
            </p>
          ) : null}
          {state.kind === 'ready' ? <ForwardingDetails data={state.data} zone={zone} awaitingReason={reason} /> : null}
        </PopoverContent>
      </Popover>
      {activity ? (
        <React.Suspense fallback={null}>
          <EventActivityActions caseRecord={caseRecord} ruleIsModule={ruleIsModule} ruleKindPending={ruleKindPending} />
        </React.Suspense>
      ) : null}
    </div>
  );
};
