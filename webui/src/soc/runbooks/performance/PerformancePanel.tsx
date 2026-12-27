/**
 * Performance (Round 19 TRIAL, SPEC §5.7): how a published runbook does on live cases, for
 * every runbook with a version that was ever published (built-ins included). The runs started
 * in the window (started, completed, abandoned, median and p90 to complete), by version, the
 * steps and phases in step order, how runs were attached, the cases it guided and what people
 * confirmed about them, and the cohorts with and without a completed run (comparison, not
 * cause). Its own lazy chunk; no cost; every figure explains itself; titles are text (#9).
 */
import * as React from 'react';

import { Callout, LoadingState, Panel, PANEL_GAP } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { getRunbookPerformance } from '@/lib/api-runbooks';
import { cn } from '@/lib/cn';
import type { RunbookPerformance } from '@/lib/types-runbooks';
import { BAR_FILL } from '@/soc/components/BarList';
import { DataTable, type DataTableColumn } from '@/soc/components/DataTable';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { Button } from '@/ui/button';

import { isCaseFiguresHidden, runbookFailure } from '../shared/errors';
import { PHASE_LABEL } from '../shared/labels';
import { plural } from '../trial/text';
import {
  explainAgreed,
  explainAttached,
  explainAutoClosedThreats,
  explainCohorts,
  explainConfirmed,
  explainGuided,
  explainGuidedOutcome,
  explainMedianToComplete,
  explainMttr,
  explainPhase,
  explainRunCount,
  explainStep,
  minutes,
} from './explain';
import { peopleOnlyCount } from '@/soc/runbooks/selection/method-words';

/** The windows Performance offers (the window grammar of `/runbooks/metrics`). */
export const PERFORMANCE_WINDOWS = [
  { value: 'now-7d', label: '7 days' },
  { value: 'now-30d', label: '30 days' },
  { value: 'now-90d', label: '90 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
] as const;
export type PerformanceWindow = (typeof PERFORMANCE_WINDOWS)[number]['value'];

export const SCOPE_TEXT = 'Runbook figures are hidden while row-level data scope is on.';
export const NO_CASES_TEXT = "You need permission to read cases to see this runbook's performance.";

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; data: RunbookPerformance }
  | { kind: 'error'; message: string; last: RunbookPerformance | null }
  | { kind: 'scope' };

export function usePerformance(runbookId: string, window: PerformanceWindow, enabled: boolean) {
  const [state, setState] = React.useState<State>({ kind: 'loading' });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return undefined;
    const ctrl = new AbortController();
    setState((s) => (s.kind === 'ready' ? s : { kind: 'loading' }));
    getRunbookPerformance(runbookId, window, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ kind: 'ready', data });
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        const failure = runbookFailure(err, 'The runbook figures could not be read right now.');
        if (isCaseFiguresHidden(failure) === 'scope') setState({ kind: 'scope' });
        else setState((s) => ({ kind: 'error', message: failure.message, last: s.kind === 'ready' ? s.data : s.kind === 'error' ? s.last : null }));
      });
    return () => ctrl.abort();
  }, [runbookId, window, enabled, tick]);
  return { state, retry: () => setTick((t) => t + 1) };
}

function Bars({ items }: { items: Array<{ key: string; label: string; value: number; display: React.ReactNode; sub?: string }> }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{item.label}</span>
            <span className="shrink-0 tabular-nums text-foreground">{item.display}</span>
          </div>
          <span aria-hidden className="block h-1.5 w-full rounded-full bg-muted">
            <span className={cn('block h-1.5 rounded-full', BAR_FILL)} style={{ width: `${((item.value / max) * 100).toFixed(1)}%` }} />
          </span>
          {item.sub ? <span className="block text-xs text-muted-foreground">{item.sub}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Figure({ explanation, children }: { explanation: Parameters<typeof ExplainTrigger>[0]['explanation']; children: React.ReactNode }) {
  return (
    <span className="tabular-nums">
      <ExplainTrigger explanation={explanation}>{children}</ExplainTrigger>
    </span>
  );
}

export function PerformanceView({ data, noneLive }: { data: RunbookPerformance; noneLive: boolean }) {
  const p = data.partial;
  const r = data.runs;
  const g = data.guided;
  const w = data.window_label;
  const kpi = (label: string, key: 'started' | 'completed' | 'abandoned') => (
    <KpiTile label={label} value={r[key].toLocaleString()} explain={(numeral) => <ExplainTrigger explanation={explainRunCount(r, key, w, p)}>{numeral}</ExplainTrigger>} />
  );
  const columns: DataTableColumn<RunbookPerformance['by_version'][number]>[] = [
    { id: 'version', header: 'Version', width: '6rem', cell: (v) => `v${v.version.toLocaleString()}`, text: (v) => `v${v.version}` },
    {
      id: 'started',
      header: 'Started',
      align: 'right',
      kind: 'number',
      cell: (v) => <Figure explanation={explainRunCount(v, 'started', w, p)}>{v.started.toLocaleString()}</Figure>,
    },
    {
      id: 'completed',
      header: 'Completed',
      align: 'right',
      kind: 'number',
      cell: (v) => <Figure explanation={explainRunCount(v, 'completed', w, p)}>{v.completed.toLocaleString()}</Figure>,
    },
    {
      id: 'median',
      header: 'Median to complete',
      align: 'right',
      cell: (v) => (
        <Figure explanation={explainMedianToComplete(v.version, v.median_minutes, v.completed, v.p90_minutes, p)}>
          {v.median_minutes == null ? 'Not enough runs' : `${minutes(v.median_minutes)} min`}
        </Figure>
      ),
    },
    { id: 'guided', header: 'Guided cases', align: 'right', kind: 'number', cell: (v) => v.guided_cases.toLocaleString() },
    { id: 'auto', header: 'Auto-closed', align: 'right', kind: 'number', cell: (v) => v.auto_closed.toLocaleString() },
    { id: 'escalated', header: 'Escalated', align: 'right', kind: 'number', cell: (v) => v.escalated.toLocaleString() },
    { id: 'person', header: 'Left for a person', align: 'right', kind: 'number', cell: (v) => v.left_for_person.toLocaleString() },
  ];
  // Round 21 (R21-RBS 8.5): the automatic runs a selection method attached for people only.
  const peopleOnly = Math.max(0, data.attached_people_only ?? 0);
  const attach = (['rule', 'fallback', 'person', 'suggestion'] as const).map((key) => ({
    key,
    label: { rule: 'Rule', fallback: 'Fallback', person: 'Person', suggestion: 'Suggestion' }[key],
    value: data.attached_by[key] ?? 0,
    display: (
      <Figure explanation={explainAttached(key, data.attached_by[key] ?? 0, p, key === 'rule' ? peopleOnly : 0)}>
        {(data.attached_by[key] ?? 0).toLocaleString()}
      </Figure>
    ),
    sub: key === 'rule' && peopleOnly > 0 ? peopleOnlyCount(peopleOnly) : undefined,
  }));
  const withRun = data.cohorts.with_completed_run;
  const without = data.cohorts.without;
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-performance="">
      {noneLive ? (
        <p className="text-sm text-muted-foreground" data-performance-none-live="">
          No version is live; these figures are the runs and cases of its earlier versions.
        </p>
      ) : null}
      {p ? (
        <p className="text-sm text-muted-foreground" data-performance-partial="">
          Some figures are lower bounds: the read reached its limit.
        </p>
      ) : null}
      <Panel as="section" title="Runs" caption={w} data-performance-runs="">
        {r.started === 0 ? (
          <p className="text-sm text-muted-foreground">No run of this runbook started in this window.</p>
        ) : (
          <KpiStrip label="Runs" density="comfortable">
            {kpi('Started', 'started')}
            {kpi('Completed', 'completed')}
            {kpi('Abandoned', 'abandoned')}
            <KpiTile
              label="Median to complete"
              value={r.median_minutes == null ? 'Not enough runs' : `${minutes(r.median_minutes)} min`}
              explain={(numeral) => <ExplainTrigger explanation={explainMedianToComplete(null, r.median_minutes, r.completed, r.p90_minutes, p)}>{numeral}</ExplainTrigger>}
            />
            <KpiTile
              label="Nine in ten within"
              value={r.p90_minutes == null ? 'Not yet' : `${minutes(r.p90_minutes)} min`}
              sub={r.p90_minutes == null ? 'Needs 10 completed runs' : undefined}
              explain={(numeral) => <ExplainTrigger explanation={explainMedianToComplete(null, r.median_minutes, r.completed, r.p90_minutes, p)}>{numeral}</ExplainTrigger>}
            />
          </KpiStrip>
        )}
      </Panel>
      {data.by_version.length ? (
        <Panel as="section" title="By version" padding="none" data-performance-versions="">
          <DataTable columns={columns} rows={data.by_version} getRowId={(v) => String(v.version)} surface="panel" ariaLabel="Runs and guided cases by version" />
        </Panel>
      ) : null}
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <Panel as="section" title="Steps" caption="Median minutes per step, in step order" data-performance-steps="">
          {stepsRead(data) ? (
            <Bars
              items={data.steps.map((s) => ({
                key: s.step_id,
                label: s.title || s.step_id,
                value: s.median_minutes ?? 0,
                display: <Figure explanation={explainStep(s, p)}>{s.median_minutes == null ? 'Not enough runs' : `${minutes(s.median_minutes)} min`}</Figure>,
                sub: s.skipped ? `Not applicable ${s.skipped.toLocaleString()}` : undefined,
              }))}
            />
          ) : (
            <p className="text-sm text-muted-foreground">No completed run in this window.</p>
          )}
        </Panel>
        <div className={cn('flex min-w-0 flex-col', PANEL_GAP)}>
          <Panel as="section" title="Phases" data-performance-phases="">
            {data.phases.length ? (
              <Bars
                items={data.phases.map((ph) => ({
                  key: ph.phase,
                  label: PHASE_LABEL[ph.phase] ?? ph.phase,
                  value: ph.median_minutes ?? 0,
                  display: <Figure explanation={explainPhase(ph, p)}>{ph.median_minutes == null ? 'Not enough runs' : `${minutes(ph.median_minutes)} min`}</Figure>,
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">No completed run in this window.</p>
            )}
          </Panel>
          <Panel as="section" title="How runs were attached" data-performance-attached="">
            <Bars items={attach} />
          </Panel>
        </div>
      </div>
      <Panel as="section" title="Cases it guided" caption={w} data-performance-guided="">
        {g.cases === 0 ? (
          <p className="text-sm text-muted-foreground">No case was guided by this runbook in this window.</p>
        ) : (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Guided cases', <Figure key="g" explanation={explainGuided(g, w, p)}>{g.cases.toLocaleString()}</Figure>],
              ['Auto-closed', <Figure key="a" explanation={explainGuidedOutcome(g, 'auto_closed', p)}>{g.auto_closed.toLocaleString()}</Figure>],
              ['Escalated', <Figure key="e" explanation={explainGuidedOutcome(g, 'escalated', p)}>{g.escalated.toLocaleString()}</Figure>],
              ['Left for a person', <Figure key="l" explanation={explainGuidedOutcome(g, 'left_for_person', p)}>{g.left_for_person.toLocaleString()}</Figure>],
              [
                'Confirmed false positives and threats',
                <Figure key="c" explanation={explainConfirmed(g, p)}>{`${g.people_false_positive.toLocaleString()} and ${g.people_threat.toLocaleString()}`}</Figure>,
              ],
              ['Auto-closed, then confirmed a threat', <Figure key="t" explanation={explainAutoClosedThreats(g, p)}>{g.auto_closed_threats.toLocaleString()}</Figure>],
              [
                'Agreed with people',
                <Figure key="ag" explanation={explainAgreed(g.agreed, p)}>
                  {g.agreed.rate == null ? `${g.agreed.count.toLocaleString()} of ${g.agreed.of.toLocaleString()}` : `${Math.round(g.agreed.rate * 1000) / 10}%`}
                </Figure>,
              ],
              ['Median time to resolve', <Figure key="m" explanation={explainMttr(g.mttr_p50_minutes, g.mttr_cases, p)}>{g.mttr_p50_minutes == null ? 'Not enough cases' : `${minutes(g.mttr_p50_minutes)} min`}</Figure>],
            ].map(([label, value]) => (
              <div key={label as string} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-base font-semibold text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>
      <Panel as="section" title="With and without a completed run" caption="Comparison, not cause" data-performance-cohorts="">
        {withRun.cases + without.cases === 0 ? (
          <p className="text-sm text-muted-foreground">No case was guided by this runbook in this window.</p>
        ) : (
          <p className="text-sm text-foreground">
            {'Median time to resolve with a completed run: '}
            <Figure explanation={explainCohorts(withRun.mttr_p50_minutes, withRun.cases, without.mttr_p50_minutes, without.cases, p)}>
              {withRun.mttr_p50_minutes == null ? 'not enough cases' : `${minutes(withRun.mttr_p50_minutes)} min`}
            </Figure>
            {` over ${plural(withRun.cases, 'case')}; `}
            {without.cases === 0
              ? 'every guided case people handled had a completed run.'
              : `without: ${without.mttr_p50_minutes == null ? 'not enough cases' : `${minutes(without.mttr_p50_minutes)} min`} over ${plural(without.cases, 'case')}.`}
          </p>
        )}
      </Panel>
    </div>
  );
}

/**
 * Whether the Steps panel has anything to show: a step with a median or a skip. With no
 * completed run every step reads "Not enough runs", so the panel says it once instead, as
 * Phases does.
 */
export function stepsRead(data: { steps: ReadonlyArray<{ median_minutes: number | null; skipped: number }> }): boolean {
  return data.steps.some((s) => s.median_minutes != null || s.skipped > 0);
}

export interface PerformancePanelProps {
  runbookId: string;
  canCases: boolean;
  /** No version is live now (moved back to trial with no version meanwhile). */
  noneLive?: boolean;
}

export function PerformancePanel({ runbookId, canCases, noneLive = false }: PerformancePanelProps) {
  const [window, setWindow] = React.useState<PerformanceWindow>('now-30d');
  const { state, retry } = usePerformance(runbookId, window, canCases);
  if (!canCases) {
    return (
      <Panel as="section" title="Performance" data-performance-panel="no-cases">
        <p className="text-sm text-muted-foreground">{NO_CASES_TEXT}</p>
      </Panel>
    );
  }
  const data = state.kind === 'ready' ? state.data : state.kind === 'error' ? state.last : null;
  return (
    <div className="space-y-4" data-performance-panel={state.kind}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">Performance</h2>
        <SegmentedControl<PerformanceWindow>
          aria-label="Window"
          size="sm"
          value={window}
          onValueChange={setWindow}
          options={PERFORMANCE_WINDOWS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>
      {state.kind === 'scope' ? (
        <Panel as="section" title="Performance">
          <p className="text-sm text-muted-foreground">{SCOPE_TEXT}</p>
        </Panel>
      ) : null}
      {state.kind === 'error' ? (
        <Callout
          intent="error"
          role="alert"
          title="The runbook figures could not be read"
          action={
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          }
        >
          {state.message}
        </Callout>
      ) : null}
      {state.kind === 'loading' && !data ? (
        <Panel as="section" title="Runs">
          <LoadingState label="Reading the runs of this runbook" />
        </Panel>
      ) : null}
      {data ? <PerformanceView data={data} noneLive={noneLive} /> : null}
    </div>
  );
}

export default PerformancePanel;
