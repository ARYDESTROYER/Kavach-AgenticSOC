/**
 * The Summary's Situation band (Round 18, D1 and D5): three instruments in one panel, before
 * the AI summary, so the first glance is the verdict, the two numerals and the clock.
 *
 *   VERDICT   the AI's verdict and confidence, the confidence drawn against the auto-close
 *             bar of today's policy, the combined result in words, and who settled the case
 *             (the code or a person) with "View record";
 *   RISK      the score and its five weighted factors as one stacked bar that adds up to it,
 *             with the ceiling of today's policy when auto-close is on for the verdict;
 *   SLA       the shown clock's phrase and one bar per clock (elapsed against the target).
 *
 * The header keeps the current values as chips; the band draws the instrument behind them
 * (the amended one-home rule). Each graphic is `role="img"` with a full-reading name and a
 * visually hidden list; colour is never alone (words, glyphs, hatching, ticks).
 *
 * SECURITY (#9): a person's name is a text node; every other word is ours. Read only: the
 * band never decides (#3); an automatic close is the case policy's, never the AI's.
 */
import * as React from 'react';
import { Check, Info } from 'lucide-react';

import { Panel } from '@/design-system';
import { explainSla } from '@/lib/explain/sla';
import { cn } from '@/lib/cn';
import type { Case, CaseRationale, InvestigationView, RiskBreakdown } from '@/lib/types';

import { ExplainTrigger } from '@/design-system/explain';

import { caseOutcome } from '@/soc/components/outcome';
import { semanticIcon } from '@/soc/components/palette';
import { ProvenanceTag } from '@/soc/components/ProvenanceTag';
import type { TriageChips } from '@/soc/pages/CaseDetail.api';

import { DecisionExplain } from '../explain/DecisionExplain';
import { FactExplain } from '../explain/FactExplain';
import { RiskExplain } from '../explain/RiskExplain';
import type { FpPolicy } from '../shared';
import { caseRiskFactors } from '../SignalProfile';
import { NO_SLA_EVENT_ACTIVITY } from '../triageReads';
import {
  EVENT_ACTIVITY_FACTS_LINK,
  EVENT_ACTIVITY_VERDICT_LEAD,
  EVENT_ACTIVITY_VERDICT_LINE,
  isEventActivity,
} from '@/lib/case-members';
import { explainNoSla } from '@/lib/explain/events';
import type { AssetRangeReading, SlaReadingWire } from '@/lib/explain/builders';
import { aiRunLine } from './AiSummaryModule';
import { decisionSummary } from './model';
import { HATCH_CRITICAL, HATCH_MUTED, InstrumentLabel, SrList, TRACK, TrackTick, useMinuteNow } from './parts';
import {
  contributionText,
  factorExplanation,
  gateReading,
  RISK_FACTOR_TONE,
  riskComposition,
  durationWords,
  storedFactorExplanation,
  slaInstrument,
  type GateReading,
  type SlaClockRow,
  type SlaInstrument,
} from './situation-model';
import { QUIET_LINK } from './SummaryModule';

/** The verdict word's ink and glyph colour (the verdict axis, `VERDICT_COLOR`). */
const VERDICT_TONE: Record<string, string> = {
  TRUE_POSITIVE: 'text-critical-text',
  FALSE_POSITIVE: 'text-info-text',
  NEEDS_HUMAN: 'text-warning-text',
};

/** The band word's ink for a score band. */
const BAND_TONE: Record<string, string> = {
  critical: 'text-critical-text',
  high: 'text-high-text',
  medium: 'text-medium-text',
  low: 'text-low-text',
};

const BAND_WORD: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

/** The SLA headline's ink by state. */
const SLA_TONE: Record<string, string> = {
  met: 'text-success-text',
  running: 'text-foreground',
  due_soon: 'text-warning-text',
  breached: 'text-critical-text',
};

/** A clock bar's fill by its row state: each at 3:1 or more on the panel (the contrast gate). */
const CLOCK_FILL: Record<SlaClockRow['state'], string> = {
  met: 'bg-success',
  running: 'bg-primary',
  // The warning fill is under 3:1 on a light panel; its panel text step clears it.
  due_soon: 'bg-warning-text',
  breached: 'bg-critical',
  late: 'bg-critical',
  not_due: 'bg-muted-foreground',
};

const CLOCK_INK: Record<SlaClockRow['state'], string> = {
  met: 'text-success-text',
  running: 'text-foreground',
  due_soon: 'text-warning-text',
  breached: 'text-critical-text',
  late: 'text-critical-text',
  not_due: 'text-muted-foreground',
};

/* ------------------------------------------------------------------ verdict -- */

function GateMeter({ gate }: { gate: GateReading }) {
  const conf = gate.confidence;
  const off = gate.kind === 'off';
  return (
    // The gate track is capped at 28rem: a long track for one number reads as empty.
    <div className={cn('relative mt-2.5 w-full max-w-[28rem]', gate.bar !== null ? 'mb-6' : 'mb-2')}>
      <div
        role="img"
        aria-label={gate.name}
        data-summary-graphic=""
        data-testid="summary-gate-meter"
        data-gate={gate.kind}
        data-gate-result={gate.result}
        className={cn('relative h-2.5 w-full', TRACK)}
      >
        {off ? (
          // Auto-close off: only the part past the confidence is hatched, never the confidence.
          <span
            aria-hidden
            data-testid="summary-gate-hatch"
            data-summary-hatch=""
            className="absolute inset-y-0 right-0 rounded-r-full"
            style={{ left: `${conf ?? 0}%`, backgroundImage: HATCH_MUTED }}
          />
        ) : null}
        {conf !== null ? (
          <>
            <span aria-hidden data-summary-fill="accent" className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${conf}%` }} />
            {/* The confidence itself: a dot with the panel's ring, so it reads over the fill. */}
            <span
              aria-hidden
              data-summary-fill="accent"
              className="absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 border-panel bg-primary"
              style={{ left: `calc(${conf}% - 7px)` }}
            />
          </>
        ) : null}
        {gate.bar !== null ? <TrackTick at={gate.bar} label={`bar ${gate.barText}`} testId="summary-gate-bar" /> : null}
      </div>
    </div>
  );
}

function VerdictInstrument({
  c,
  rationale,
  policy,
  aiRun,
  onOpenRecord,
  onOpenFacts,
}: {
  c: Case;
  rationale: CaseRationale | null;
  policy: FpPolicy | undefined;
  aiRun: InvestigationView | null;
  onOpenRecord?: (opener: HTMLElement | null) => void;
  /** Opens the case facts inspector (the waiting card and the Event activity tools). */
  onOpenFacts?: () => void;
}) {
  const gate = gateReading(c, policy);
  const d = decisionSummary(c, rationale, policy);
  const outcome = caseOutcome(c);
  const Glyph = semanticIcon(gate.verdict ?? '');
  const runLine = aiRunLine(aiRun, Boolean(gate.verdict));
  const undecided = d.decidedBy === 'none';
  const automationCount = Array.isArray(c.automation_actions) ? c.automation_actions.length : 0;
  const agreement =
    outcome.source === 'analyst' && outcome.agreement === 'agrees'
      ? 'agrees'
      : outcome.source === 'analyst' && outcome.agreement === 'overrides'
        ? 'overrides'
        : null;
  // The meter draws today's policy; the decision explainer reads the gate recorded then.
  const todays = gate.kind === 'on' || gate.kind === 'off';

  return (
    // Round 21 (TOUR S19): the triage tour's verdict step on a phone, where the case header
    // leaves the verdict and the risk out; the risk instrument follows it.
    <div className="flex min-w-0 flex-1 flex-col" data-instrument="verdict" data-testid="summary-verdict" data-tour="cm.verdict">
      <InstrumentLabel provenance={gate.verdict ? 'ai' : undefined}>AI verdict</InstrumentLabel>
      <div className="mt-1 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p
          className={cn(
            'flex min-w-0 items-center gap-2 text-xl font-semibold',
            gate.verdict ? VERDICT_TONE[gate.verdict] ?? 'text-foreground' : 'text-muted-foreground',
          )}
          data-testid="summary-verdict-word"
        >
          {Glyph && gate.verdict ? <Glyph className="size-5 shrink-0" aria-hidden /> : null}
          <span className="min-w-0">{gate.verdictWords}</span>
        </p>
        {gate.confidence !== null ? (
          <DecisionExplain caseRecord={c}>
            <span className="inline-flex items-baseline gap-1" data-testid="summary-confidence">
              <span className="text-2xl font-semibold tabular-nums text-foreground">{gate.confidenceText}</span>
              <span className="text-xs text-muted-foreground">confidence</span>
            </span>
          </DecisionExplain>
        ) : null}
      </div>
      {gate.verdict ? (
        <>
          <GateMeter gate={gate} />
          {/* One caption line; the whole two-condition sentence, and the gate recorded at
              decision time beside today's policy, are the decision explainer's. */}
          <DecisionExplain caseRecord={c}>
            <span className="block text-xs text-muted-foreground" data-testid="summary-gate-caption" title={gate.caption}>
              <span className="text-foreground">{gate.short}</span>
              {todays ? <span> · today&apos;s policy</span> : null}
            </span>
          </DecisionExplain>
          <SrList
            label="Auto-close comparison"
            items={[
              gate.confidence !== null ? `Confidence: ${gate.confidenceText}` : 'Confidence: not recorded',
              gate.bar !== null ? `Auto-close bar, today's policy: ${gate.barText}` : 'Auto-close bar: none',
              gate.ceiling !== null ? `Risk ceiling, today's policy: ${gate.ceiling}` : 'Risk ceiling: none',
              gate.caption,
            ]}
          />
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="summary-gate-caption">
          {runLine ??
            (isEventActivity(c) ? (
              onOpenFacts ? (
                <>
                  {`${EVENT_ACTIVITY_VERDICT_LEAD} `}
                  <button
                    type="button"
                    data-testid="summary-open-facts"
                    className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={onOpenFacts}
                  >
                    {EVENT_ACTIVITY_FACTS_LINK}
                  </button>
                </>
              ) : (
                EVENT_ACTIVITY_VERDICT_LINE
              )
            ) : (
              'The AI has not assessed this case yet.'
            ))}
        </p>
      )}
      <div
        className="mt-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-3"
        data-testid="summary-decision"
        data-decided-by={d.decidedBy}
      >
        <ProvenanceTag kind={d.kind} variant="icon" />
        {/* Our own words; a person's name in them is a text node (#9). */}
        <p className="min-w-0 text-sm text-foreground" data-testid="decision-line" title={[d.line, d.secondary].filter(Boolean).join(' ')}>
          {d.short}
        </p>
        {agreement ? (
          <span
            className={cn('inline-flex items-center gap-1 text-xs', agreement === 'agrees' ? 'text-success-text' : 'text-warning-text')}
            data-testid="decision-agreement"
          >
            {agreement === 'agrees' ? <Check className="size-3.5 shrink-0" aria-hidden /> : <Info className="size-3.5 shrink-0" aria-hidden />}
            {agreement === 'agrees' ? 'agrees with AI' : 'differs from AI'}
          </span>
        ) : null}
        {!undecided && onOpenRecord ? (
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="summary-view-record"
            onClick={(event) => onOpenRecord(event.currentTarget)}
            className={cn(QUIET_LINK, 'ml-auto shrink-0 text-xs')}
          >
            <span data-summary-value={automationCount > 0 ? 'count' : undefined}>
              {automationCount > 0
                ? `View record · ${automationCount.toLocaleString()} automation${automationCount === 1 ? '' : 's'}`
                : 'View record'}
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- risk -- */

function RiskInstrument({
  c,
  triage,
  policy,
  assetRange,
}: {
  c: Case;
  triage: TriageChips | null;
  policy: FpPolicy | undefined;
  assetRange: AssetRangeReading | null;
}) {
  const comp = riskComposition(c, (triage?.risk?.breakdown ?? null) as RiskBreakdown | null, policy);
  const factors = new Map(caseRiskFactors(c, triage).map((f) => [f.key, f]));
  return (
    <div className="@container/risk flex min-w-0 flex-1 flex-col" data-instrument="risk" data-testid="summary-risk">
      <InstrumentLabel provenance="code">Risk score</InstrumentLabel>
      <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        {comp.shown !== null ? (
          <>
            <RiskExplain caseId={c.case_id} score={c.risk_score} breakdown={c.risk_breakdown} assetRange={assetRange}>
              <span className="inline-flex items-baseline gap-1">
                <span className="text-2xl font-semibold tabular-nums text-foreground" data-testid="summary-risk-score">
                  {comp.shown}
                </span>
                <span className="text-sm text-muted-foreground">/100</span>
              </span>
            </RiskExplain>
            {comp.band ? <span className={cn('text-sm font-medium', BAND_TONE[comp.band])}>{BAND_WORD[comp.band]}</span> : null}
          </>
        ) : (
          <span className="text-sm text-muted-foreground">No risk score recorded</span>
        )}
        {comp.lead ? (
          <span className="ml-auto text-xs text-muted-foreground" data-testid="summary-risk-lead">
            {comp.lead}
          </span>
        ) : null}
      </div>
      <div className={cn('relative mt-2.5 w-full', comp.ceiling !== null ? 'mb-6' : 'mb-2.5')}>
        <div
          role="img"
          aria-label={comp.name}
          data-summary-graphic=""
          data-testid="summary-risk-bar"
          data-recorded={comp.recorded ? 'true' : 'false'}
          className={cn('relative h-2.5 w-full', TRACK)}
        >
          {comp.recorded
            ? comp.segments
                .filter((s) => s.contribution > 0)
                .map((s, i, all) => {
                  // Each part sits at the sum of the parts before it, so the fill ends
                  // exactly at the score; the 2px separator is painted INSIDE the part
                  // (an inset shadow), never added beside it as a gap.
                  const left = Math.max(0, Math.min(100, s.offset));
                  const width = Math.max(0, Math.min(100 - left, s.contribution));
                  return (
                    <span
                      key={s.key}
                      aria-hidden
                      data-factor={s.key}
                      data-summary-fill=""
                      data-summary-sep={i > 0 ? '' : undefined}
                      className={cn(
                        'absolute inset-y-0',
                        RISK_FACTOR_TONE[s.key].bg,
                        i === 0 && 'rounded-l-full',
                        i === all.length - 1 && left + width >= 99.95 && 'rounded-r-full',
                        i > 0 && 'shadow-[inset_2px_0_0_hsl(var(--panel))]',
                      )}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  );
                })
            : comp.shown !== null ? (
                <span
                  aria-hidden
                  data-summary-fill="muted"
                  className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground"
                  style={{ width: `${comp.shown}%` }}
                />
              ) : null}
          {comp.ceiling !== null ? <TrackTick at={comp.ceiling} label={`ceiling ${comp.ceiling}`} testId="summary-risk-ceiling" /> : null}
        </div>
      </div>
      {comp.recorded ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1" data-testid="summary-risk-legend" aria-label="Risk factors, largest part first">
          {comp.segments.map((s) => {
            const factor = factors.get(s.key);
            const zero = s.contribution <= 0;
            return (
              <li key={s.key} className="min-w-0" data-legend-factor={s.key}>
                {/* Each part explains itself: factor x weight / sum of the weights. */}
                <ExplainTrigger
                  explanation={factorExplanation(s, comp.denominator, factor?.definition ?? '', factor?.caseReason ?? '')}
                >
                  <span className={cn('inline-flex min-h-6 items-center gap-1.5 text-xs', zero ? 'text-muted-foreground' : 'text-foreground')}>
                    <span
                      aria-hidden
                      // Forced colours keep a part's swatch like the part itself (`parts.tsx`).
                      data-summary-fill={zero ? undefined : ''}
                      className={cn('size-2.5 shrink-0 rounded-sm', zero ? 'border border-muted-foreground/60 bg-transparent' : RISK_FACTOR_TONE[s.key].bg)}
                    />
                    {s.label}
                    <span className="tabular-nums text-muted-foreground">{contributionText(s.contribution)}</span>
                  </span>
                </ExplainTrigger>
              </li>
            );
          })}
        </ul>
      ) : comp.shown !== null ? (
        <div data-testid="summary-risk-unrecorded">
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">{comp.unrecorded}</span>
          </p>
          {comp.stored.length ? (
            // The stored factor values, unweighted (0 to 100 each): the inspector no longer
            // lists them (D3), so they stay readable here. Each value is its own words.
            <ul className="mt-1.5 grid gap-x-4 gap-y-1 @[26rem]/risk:grid-cols-2" aria-label="Stored risk factors, 0 to 100" data-testid="summary-risk-stored">
              {comp.stored.map((f) => {
                const factor = factors.get(f.key);
                return (
                  <li key={f.key} className="min-w-0" data-stored-factor={f.key}>
                    <ExplainTrigger explanation={storedFactorExplanation(f, factor?.definition ?? '', factor?.caseReason ?? '')}>
                      <span className="inline-flex min-h-6 w-full min-w-0 items-center gap-2 text-xs">
                        <span className="w-24 shrink-0 truncate text-foreground">{f.label}</span>
                        <span aria-hidden className={cn('relative h-1.5 w-16 shrink-0', TRACK)}>
                          <span
                            className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground"
                            data-summary-fill="muted"
                            style={{ width: `${f.value}%` }}
                          />
                        </span>
                        <span className="tabular-nums text-muted-foreground">{contributionText(f.value)}</span>
                      </span>
                    </ExplainTrigger>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------------- SLA -- */

/** Where the target sits on a clock bar, and whether the overrun is drawn broken. */
export function clockLayout(fraction: number): { target: number; fill: number; broken: boolean } {
  if (fraction <= 1) return { target: 100, fill: Math.max(0, fraction) * 100, broken: false };
  if (fraction > 4) return { target: 25, fill: 100, broken: true };
  return { target: 100 / fraction, fill: 100, broken: false };
}

function ClockBar({ row }: { row: SlaClockRow }) {
  const layout = clockLayout(row.fraction);
  const over = row.fraction > 1;
  return (
    <div className="min-w-0" data-testid={`summary-sla-${row.key}`} data-sla-row-state={row.state}>
      <div className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
        {/* Past its target the tick carries no label of its own (it hung into the next
            row): the row's label names the target the tick marks. */}
        <span className="text-muted-foreground">
          {row.label}
          {over ? <span data-summary-value="policy"> · {durationWords(row.target)} target</span> : null}
        </span>
        <FactExplain explanation={row.wire ? explainSla(row.wire) : null}>
          <span className={cn('min-w-0 truncate text-right font-medium tabular-nums', CLOCK_INK[row.state])} title={row.words}>
            {row.words}
          </span>
        </FactExplain>
      </div>
      <div className="relative mt-1.5 w-full">
        <div
          role="img"
          aria-label={`${row.label} clock: ${row.words}.`}
          data-summary-graphic=""
          className={cn('relative h-2 w-full', TRACK)}
        >
          {over ? (
            <>
              <span aria-hidden data-summary-fill="" className={cn('absolute inset-y-0 left-0 rounded-l-full', CLOCK_FILL[row.state])} style={{ width: `${layout.target}%` }} />
              <span
                aria-hidden
                data-summary-hatch="critical"
                className="absolute inset-y-0 right-0 rounded-r-full"
                style={{ left: `${layout.target}%`, backgroundImage: HATCH_CRITICAL }}
              />
              {layout.broken ? (
                // A break in the overrun: the part past four times the target is not to scale.
                <span aria-hidden className="absolute -inset-y-1 w-1.5 -skew-x-12 bg-panel" style={{ left: '62%' }} />
              ) : null}
              <TrackTick at={layout.target} testId={`summary-sla-${row.key}-target`} />
            </>
          ) : (
            <span
              aria-hidden
              data-summary-fill={row.state === 'not_due' ? 'muted' : ''}
              className={cn('absolute inset-y-0 left-0 rounded-full', CLOCK_FILL[row.state])}
              style={{ width: `${layout.fill}%` }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Round 19 (EVR, SPEC 5.3, C11): the SLA cell of an Event activity case, which has no SLA
 * until someone assigns, acknowledges or investigates it.
 */
function NoSlaInstrumentView() {
  return (
    <div className="flex min-w-0 flex-1 flex-col" data-instrument="sla" data-testid="summary-sla" data-sla-state="not_tracked">
      <InstrumentLabel provenance="code">SLA</InstrumentLabel>
      <div className="mt-1">
        <FactExplain explanation={explainNoSla()}>
          <span className="text-lg font-semibold text-muted-foreground" data-testid="summary-sla-headline">
            {NO_SLA_EVENT_ACTIVITY}
          </span>
        </FactExplain>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Its clocks start when someone picks it up.</p>
    </div>
  );
}

function SlaInstrumentView({ sla, reading }: { sla: SlaInstrument; reading: SlaReadingWire | null }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col" data-instrument="sla" data-testid="summary-sla" data-sla-state={sla.state}>
      <InstrumentLabel
        provenance="code"
        aside={
          sla.priority ? (
            <span className="text-xs font-medium text-muted-foreground" data-summary-value="id">
              {sla.priority}
            </span>
          ) : null
        }
      >
        SLA
      </InstrumentLabel>
      <div className="mt-1">
        <FactExplain explanation={explainSla(reading)}>
          <span className={cn('text-lg font-semibold', SLA_TONE[sla.state] ?? 'text-foreground')} data-testid="summary-sla-headline">
            {sla.headline}
          </span>
        </FactExplain>
      </div>
      <div className="mt-2 space-y-3">
        {sla.clocks.map((row) => (
          <ClockBar key={row.key} row={row} />
        ))}
      </div>
      <SrList label="SLA clocks" items={sla.clocks.map((r) => `${r.label}: ${r.words}`)} />
    </div>
  );
}

/* --------------------------------------------------------------------- band -- */

/** The band's name: its visually hidden heading, which names its region. */
const BAND_TITLE = 'Situation';

export interface SituationBandProps {
  c: Case;
  rationale: CaseRationale | null;
  policy?: FpPolicy;
  triage?: TriageChips | null;
  serverSla?: SlaReadingWire | null;
  assetRange?: AssetRangeReading | null;
  aiRun?: InvestigationView | null;
  onOpenDecisionRecord?: (opener: HTMLElement | null) => void;
  /** Opens the case facts inspector (Event activity's waiting card and tools, X12). */
  onOpenFacts?: () => void;
  className?: string;
}

export function SituationBand({
  c,
  rationale,
  policy,
  triage = null,
  serverSla = null,
  assetRange = null,
  aiRun = null,
  onOpenDecisionRecord,
  onOpenFacts,
  className,
}: SituationBandProps) {
  const now = useMinuteNow();
  const headingId = React.useId();
  const sla = slaInstrument(serverSla, now);
  const noSla = !sla && isEventActivity(c);
  const cells = sla || noSla ? 3 : 2;
  return (
    <Panel
      as="section"
      aria-labelledby={headingId}
      data-summary-module="situation"
      data-testid="summary-situation"
      className={cn('min-w-0', className)}
    >
      {/* The band's heading, for heading navigation (every other module has a visible h3);
          the three instruments under it are h4s. */}
      <h3 id={headingId} className="sr-only">
        {BAND_TITLE}
      </h3>
      <div className="@container/band">
        {/* Three up from a 48rem band (each instrument needs about 15rem); between 34rem
            and 48rem the verdict and the risk sit side by side with the SLA under them. */}
        <div
          className={cn(
            'grid gap-x-8 gap-y-5 @[34rem]/band:grid-cols-2',
            cells === 3 && '@[48rem]/band:grid-cols-3 @[48rem]/band:gap-x-6 @[64rem]/band:gap-x-8',
          )}
          data-band-cells={cells}
        >
          <div className="flex min-w-0">
            <VerdictInstrument
              c={c}
              rationale={rationale}
              policy={policy}
              aiRun={aiRun}
              onOpenRecord={onOpenDecisionRecord}
              onOpenFacts={onOpenFacts}
            />
          </div>
          <div
            className={cn(
              'flex min-w-0 border-border/60 @[34rem]/band:border-l @[34rem]/band:pl-8',
              cells === 3 && '@[48rem]/band:pl-6 @[64rem]/band:pl-8',
            )}
          >
            <RiskInstrument c={c} triage={triage} policy={policy} assetRange={assetRange} />
          </div>
          {sla ? (
            <div
              className={cn(
                'flex min-w-0 border-border/60 @[34rem]/band:col-span-2 @[34rem]/band:border-t @[34rem]/band:pt-4',
                '@[48rem]/band:col-span-1 @[48rem]/band:border-l @[48rem]/band:border-t-0 @[48rem]/band:pl-6 @[48rem]/band:pt-0 @[64rem]/band:pl-8',
              )}
            >
              <SlaInstrumentView sla={sla} reading={serverSla} />
            </div>
          ) : noSla ? (
            <div
              className={cn(
                'flex min-w-0 border-border/60 @[34rem]/band:col-span-2 @[34rem]/band:border-t @[34rem]/band:pt-4',
                '@[48rem]/band:col-span-1 @[48rem]/band:border-l @[48rem]/band:border-t-0 @[48rem]/band:pl-6 @[48rem]/band:pt-0 @[64rem]/band:pl-8',
              )}
            >
              <NoSlaInstrumentView />
            </div>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

export default SituationBand;
