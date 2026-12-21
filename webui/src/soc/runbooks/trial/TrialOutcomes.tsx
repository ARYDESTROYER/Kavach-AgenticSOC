/**
 * Outcomes (Round 19 TRIAL, SPEC §5.2): what each investigation got right, side by side on the
 * same paired cases. Accuracy as interval bars (no rate below 30), the paired difference the
 * reading tests, the outcomes 2x2 of each arm, verdict against decision, the agreement matrices
 * (a cell opens Cases with that filter), the distributions of time, cost, confidence, risk,
 * calls, tokens and tool steps, calibration, and the risk score check.
 *
 * Only classified cases count where people's answer is needed; only cases that can be shown
 * count where either arm's answer is (the server sends the hidden counts, said beside each
 * figure). Every figure explains itself; values render as text (#9).
 */
import type * as React from 'react';

import { Panel, PANEL_GAP } from '@/design-system';
import { cn } from '@/lib/cn';
import type {
  RunbookTrialDistribution,
  RunbookTrialOutcomeArm,
  RunbookTrialShare,
  RunbookTrialTelemetry,
} from '@/lib/types-runbooks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { explainTrialShare } from './explain';
import {
  METRIC_TITLE,
  binEdge,
  explainBin,
  explainCalibration,
  explainMatrixCell,
  explainOutcomeCell,
  explainPairedDifference,
  explainPercentile,
  explainRiskDiffers,
  explainVerdictDecision,
  metricValue,
} from './explain-telemetry';
import { ARM_COLOUR, ARM_NAME, ArmLegend, ChartPanel, HistogramTable, IntervalBar, TrialHistogram, TrialMatrix, type HistogramBin } from './TrialCharts';
import type { TrialCaseFilters } from './TrialRecords';
import { TrialFigure } from './parts';
import { ACTION_SHORT, percent, plural, verdictWord } from './text';

const NO_CLASSIFIED = 'No paired case has a classification yet.';
const noShown = (blinded: number) => `No paired case can be shown yet: ${plural(blinded, 'case')} ${blinded === 1 ? 'is' : 'are'} still open or in review.`;

function shareSubject(measure: string, arm: 'normal' | 'trial') {
  return { measure, arm: arm === 'normal' ? 'normal investigation' : 'trial', counted: measure, of: 'Classified paired cases' };
}

function Accuracy({ t }: { t: RunbookTrialTelemetry }) {
  const n = t.normal_outcomes;
  const tr = t.trial_outcomes;
  const classified = n?.classified ?? 0;
  const rows: Array<{ title: string; get: (arm: RunbookTrialOutcomeArm) => RunbookTrialShare; metric: string }> = [
    { title: 'Right calls', get: (a) => a.right_calls, metric: 'trial_right_calls' },
    { title: 'Agreed with people', get: (a) => a.agreed, metric: 'trial_agreed' },
  ];
  const d = t.paired_difference;
  return (
    <Panel as="section" title="Accuracy" caption="Over paired cases people classified" data-trial-accuracy="">
      {!n || !tr || classified === 0 ? (
        <p className="text-sm text-muted-foreground">{NO_CLASSIFIED}</p>
      ) : (
        <div className="space-y-4">
          {rows.map((row) => (
            <div key={row.title} className="space-y-2">
              <h3 className="text-sm font-medium text-foreground">{row.title}</h3>
              {(['normal', 'trial'] as const).map((arm) => {
                const share = row.get(arm === 'normal' ? n : tr);
                const e = explainTrialShare(share, shareSubject(row.title, arm), row.metric);
                const explanation = { ...e, caveats: [...e.caveats, 'The two arms ran on the same cases, so compare them with the paired test, not by whether these bars overlap.'] };
                return (
                  <IntervalBar
                    key={arm}
                    label={ARM_NAME[arm]}
                    count={share.count}
                    of={share.of}
                    rate={share.rate}
                    interval={share.interval}
                    minimum={share.minimum}
                    explanation={explanation}
                    colour={ARM_COLOUR[arm]()}
                  />
                );
              })}
            </div>
          ))}
          <p className="text-sm text-foreground" data-trial-paired-difference="">
            {`Of ${plural(d.classified, 'classified disagreement')}, the trial was right on `}
            <TrialFigure explanation={explainPairedDifference(d)}>{d.c.toLocaleString()}</TrialFigure>
            {` and the normal investigation on ${d.b.toLocaleString()}.`}
          </p>
        </div>
      )}
    </Panel>
  );
}

function OutcomeGrid({ arm, label }: { arm: RunbookTrialOutcomeArm; label: string }) {
  const cell = (close: boolean, threat: boolean) => {
    const n = threat ? (close ? arm.closed_threat : arm.not_closed_threat) : close ? arm.closed_false_positive : arm.not_closed_false_positive;
    return (
      <TableCell density="compact" className="text-right tabular-nums">
        <TrialFigure explanation={explainOutcomeCell(arm, label, close, threat)}>{n.toLocaleString()}</TrialFigure>
      </TableCell>
    );
  };
  const rate = (title: string, share: RunbookTrialShare, metric: string) => (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{title}</span>
      <TrialFigure explanation={explainTrialShare(share, { measure: title, arm: label.toLowerCase(), counted: title, of: title === 'Missed threats' ? 'Confirmed threats' : 'Confirmed false positives' }, metric)}>
        {share.rate == null ? `${share.count.toLocaleString()} of ${share.of.toLocaleString()}` : `${percent(share.rate)} (${share.count.toLocaleString()} of ${share.of.toLocaleString()})`}
      </TrialFigure>
    </div>
  );
  return (
    <div className="min-w-0 space-y-3" data-trial-outcome-arm={arm.arm}>
      <h3 className="text-sm font-medium text-foreground">{label}</h3>
      <Table aria-label={`${label}: what it would do with the cases people classified`}>
        <TableHeader>
          <TableRow>
            <TableHead density="compact">People confirmed</TableHead>
            <TableHead density="compact" className="text-right">
              Would close
            </TableHead>
            <TableHead density="compact" className="text-right">
              Would not close
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell density="compact">False positive</TableCell>
            {cell(true, false)}
            {cell(false, false)}
          </TableRow>
          <TableRow>
            <TableCell density="compact">Threat</TableCell>
            {cell(true, true)}
            {cell(false, true)}
          </TableRow>
        </TableBody>
      </Table>
      {rate('Missed threats', arm.missed_threat_rate, `trial_missed_rate_${arm.arm}`)}
      {rate('Extra work for people', arm.extra_work_rate, `trial_extra_work_${arm.arm}`)}
    </div>
  );
}

function VerdictDecision({ t }: { t: RunbookTrialTelemetry }) {
  const vd = t.verdict_decision;
  const total = Object.values(vd).reduce((a, b) => a + b, 0);
  const cell = (key: keyof typeof vd) => (
    <TableCell density="compact" className="text-right tabular-nums">
      <TrialFigure explanation={explainVerdictDecision(key, vd[key], t.verdict_decision_hidden)}>{vd[key].toLocaleString()}</TrialFigure>
    </TableCell>
  );
  return (
    <Panel as="section" title="Verdict against decision" data-trial-verdict-decision="">
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">{noShown(t.verdict_decision_hidden)}</p>
      ) : (
        <div className="space-y-2">
          <Table aria-label="Verdicts and decisions of the two investigations">
            <TableHeader>
              <TableRow>
                <TableHead density="compact">Verdicts</TableHead>
                <TableHead density="compact" className="text-right">
                  Same decision
                </TableHead>
                <TableHead density="compact" className="text-right">
                  Different decision
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell density="compact">The same</TableCell>
                {cell('same_verdict_same_decision')}
                {cell('same_verdict_different_decision')}
              </TableRow>
              <TableRow>
                <TableCell density="compact">Different</TableCell>
                {cell('different_verdict_same_decision')}
                {cell('different_verdict_different_decision')}
              </TableRow>
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground">{`${t.verdict_decision_hidden.toLocaleString()} hidden while open or in review.`}</p>
        </div>
      )}
    </Panel>
  );
}

const ACTIONS = [
  { key: 'close', label: ACTION_SHORT.close },
  { key: 'escalate', label: ACTION_SHORT.escalate },
  { key: 'person', label: ACTION_SHORT.person },
];
const VERDICTS = ['FALSE_POSITIVE', 'TRUE_POSITIVE', 'NEEDS_HUMAN', 'none'].map((key) => ({ key, label: verdictWord(key) }));

function Matrices({ t, onShowCases }: { t: RunbookTrialTelemetry; onShowCases: (filters: TrialCaseFilters) => void }) {
  const count = (cells: typeof t.action_matrix) => (n: string, tr: string) => cells.find((c) => c.normal === n && c.trial === tr)?.count ?? 0;
  const caption = `From ${plural(t.matrix_n, 'paired case')}. ${t.matrix_hidden.toLocaleString()} hidden while open or in review.`;
  const words = (key: string) => ACTION_SHORT[key as keyof typeof ACTION_SHORT]?.toLowerCase() ?? key;
  return (
    <Panel as="section" title="Agreement" caption={caption} data-trial-matrices="">
      {t.matrix_n === 0 ? (
        <p className="text-sm text-muted-foreground">{noShown(t.matrix_hidden)}</p>
      ) : (
        <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium text-foreground">On the action</h3>
            <TrialMatrix
              testId="action"
              label="Actions of the normal investigation (rows) and the trial (columns)"
              rows={ACTIONS}
              columns={ACTIONS}
              count={count(t.action_matrix)}
              cellLabel={(n, tr, c) => `${plural(c, 'case')}: the normal investigation would ${words(n)}, the trial would ${words(tr)}. Show these cases.`}
              explain={(n, tr, c) => explainMatrixCell(words(n), words(tr), c, t.matrix_hidden, 'action')}
              onCell={(n, tr) => onShowCases({ normal_action: n as 'close', trial_action: tr as 'close' })}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium text-foreground">On the verdict</h3>
            <TrialMatrix
              testId="verdict"
              label="Verdicts of the normal investigation (rows) and the trial (columns)"
              rows={VERDICTS}
              columns={VERDICTS}
              count={count(t.verdict_matrix)}
              cellLabel={(n, tr, c) => `${plural(c, 'case')}: verdicts ${verdictWord(n)} and ${verdictWord(tr)}. Show these cases.`}
              explain={(n, tr, c) => explainMatrixCell(verdictWord(n).toLowerCase(), verdictWord(tr).toLowerCase(), c, t.matrix_hidden, 'verdict')}
              onCell={(n, tr) => onShowCases({ verdict_cell: `${n}:${tr}` })}
            />
          </div>
        </div>
      )}
    </Panel>
  );
}

/**
 * Why a percentile here can differ from the Overview's median of the same measure: the Overview
 * counts every paired case, these figures only the ones that can be shown.
 */
export function hiddenFromDistribution(hidden: number): string {
  return `Not counted here: ${plural(hidden, 'paired case')} still open or in review. The Overview's medians count every paired case.`;
}

/** A distribution's bins as the histogram reads them ("30s to 1m", "5m and above"). */
export function binsOf(d: RunbookTrialDistribution): HistogramBin[] {
  return d.bins.map((b) => ({
    label: b.high == null ? `${binEdge(d.metric, b.low)}+` : `${binEdge(d.metric, b.low)} to ${binEdge(d.metric, b.high)}`,
    normal: b.normal,
    trial: b.trial,
  }));
}

export function DistributionPanel({
  d,
  hidden,
  people = false,
  extra = null,
}: {
  d: RunbookTrialDistribution;
  hidden: number;
  people?: boolean;
  /** One more line under the facts (the risk score check). */
  extra?: React.ReactNode;
}) {
  const bins = binsOf(d);
  const n = d.n_normal + (people ? 0 : d.n_trial);
  const facts = people ? (
    <p className="text-sm text-foreground" data-trial-distribution-facts="">
      {'p50 '}
      <TrialFigure explanation={explainPercentile(d, 'normal', 50, hidden)}>{metricValue(d.metric, d.p50_normal)}</TrialFigure>
      {', p90 '}
      <TrialFigure explanation={explainPercentile(d, 'normal', 90, hidden)}>{metricValue(d.metric, d.p90_normal)}</TrialFigure>
    </p>
  ) : (
    <p className="text-sm text-foreground" data-trial-distribution-facts="">
      {'Normal p50 '}
      <TrialFigure explanation={explainPercentile(d, 'normal', 50, hidden)}>{metricValue(d.metric, d.p50_normal)}</TrialFigure>
      {', p90 '}
      <TrialFigure explanation={explainPercentile(d, 'normal', 90, hidden)}>{metricValue(d.metric, d.p90_normal)}</TrialFigure>
      {' · Trial p50 '}
      <TrialFigure explanation={explainPercentile(d, 'trial', 50, hidden)}>{metricValue(d.metric, d.p50_trial)}</TrialFigure>
      {', p90 '}
      <TrialFigure explanation={explainPercentile(d, 'trial', 90, hidden)}>{metricValue(d.metric, d.p90_trial)}</TrialFigure>
    </p>
  );
  const missing = d.missing_normal + d.missing_trial;
  const title = METRIC_TITLE[d.metric];
  const label = people
    ? `${title}: p50 ${metricValue(d.metric, d.p50_normal)}, p90 ${metricValue(d.metric, d.p90_normal)}`
    : `${title}: normal investigation p50 ${metricValue(d.metric, d.p50_normal)}, p90 ${metricValue(d.metric, d.p90_normal)}; trial p50 ${metricValue(d.metric, d.p50_trial)}, p90 ${metricValue(d.metric, d.p90_trial)}`;
  return (
    <ChartPanel
      title={title}
      testId={d.metric}
      empty={n === 0 ? (people ? 'No case sent to people is closed yet.' : noShown(hidden)) : null}
      chart={
        <div className="space-y-2">
          {people ? null : <ArmLegend />}
          <TrialHistogram bins={bins} ariaLabel={label} showNormal={!people} />
        </div>
      }
      table={
        <HistogramTable
          caption={`${title} by range`}
          bins={bins}
          showNormal={!people}
          explain={(i, arm) => explainBin(d, d.bins[i], people ? 'normal' : arm, hidden)}
        />
      }
      footer={
        <div className="space-y-1">
          {facts}
          {!people && hidden > 0 ? (
            <p className="text-xs text-muted-foreground" data-trial-distribution-hidden="">
              {hiddenFromDistribution(hidden)}
            </p>
          ) : null}
          {missing > 0 ? <p className="text-xs text-muted-foreground">{`Not recorded on ${plural(missing, 'older case')}.`}</p> : null}
          {extra}
        </div>
      }
    />
  );
}

function Calibration({ t }: { t: RunbookTrialTelemetry }) {
  const any = t.calibration.some((b) => b.normal_classified + b.trial_classified > 0);
  return (
    <Panel as="section" title="Calibration" caption="How often each was right at each confidence, over classified paired cases" data-trial-calibration="">
      {!any ? (
        <p className="text-sm text-muted-foreground">{NO_CLASSIFIED}</p>
      ) : (
        <Table aria-label="Right calls by confidence">
          <TableHeader>
            <TableRow>
              <TableHead density="compact">Confidence</TableHead>
              <TableHead density="compact" className="text-right">
                {ARM_NAME.normal}
              </TableHead>
              <TableHead density="compact" className="text-right">
                {ARM_NAME.trial}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.calibration.map((b) => (
              <TableRow key={b.low}>
                <TableCell density="compact">{`${percent(b.low)} to ${percent(b.high)}`}</TableCell>
                {(['normal', 'trial'] as const).map((arm) => {
                  const share = arm === 'normal' ? b.normal_right : b.trial_right;
                  return (
                    <TableCell key={arm} density="compact" className="text-right tabular-nums">
                      <TrialFigure explanation={explainCalibration(b, arm)}>
                        {share.of === 0 ? 'None' : share.rate == null ? `${share.count.toLocaleString()} of ${share.of.toLocaleString()}` : `${percent(share.rate)} of ${share.of.toLocaleString()}`}
                      </TrialFigure>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

export function TrialOutcomes({ t, onShowCases }: { t: RunbookTrialTelemetry; onShowCases: (filters: TrialCaseFilters) => void }) {
  const hidden = t.matrix_hidden;
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-outcomes="">
      <Accuracy t={t} />
      <Panel as="section" title="Outcomes" caption="What each would do with the cases people classified" data-trial-outcomes-grid="">
        {t.normal_outcomes && t.trial_outcomes && t.normal_outcomes.classified > 0 ? (
          <div className={cn('grid min-w-0 items-start md:grid-cols-2', PANEL_GAP)}>
            <OutcomeGrid arm={t.normal_outcomes} label={ARM_NAME.normal} />
            <OutcomeGrid arm={t.trial_outcomes} label={ARM_NAME.trial} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{NO_CLASSIFIED}</p>
        )}
      </Panel>
      <VerdictDecision t={t} />
      <Matrices t={t} onShowCases={onShowCases} />
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        {t.distributions.map((d) => (
          <DistributionPanel
            key={d.metric}
            d={d}
            hidden={hidden}
            extra={
              d.metric === 'risk_score' ? (
                <p className="text-sm text-foreground" data-trial-risk-differs="">
                  {'Risk scores differ on '}
                  <TrialFigure explanation={explainRiskDiffers(t.risk_differs, t.matrix_n)}>{plural(t.risk_differs, 'case')}</TrialFigure>.
                </p>
              ) : null
            }
          />
        ))}
      </div>
      <Calibration t={t} />
    </div>
  );
}

export default TrialOutcomes;
