/**
 * The Metrics tab (Round 20, HUNT SPEC 6.2): 90 days of the daily event review. Lead precision
 * overall and per method with the Wilson interval, only from 30 graded sample leads ("Not enough
 * graded leads yet ({n} of 30)."), the leads graded by choice apart; leads and new leads per day
 * (a small bar chart from the reports index); runs, missed days, outcomes per method, data
 * problems, reads and time per run (median and 95th percentile), cost per run only when the
 * answer carries it, and the ATT&CK techniques the hunts covered. In Demo mode, "Demo figures".
 */
import * as React from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { getHuntMetrics } from '@/lib/api-hunts';
import { cn } from '@/lib/cn';
import { fmtNumber } from '@/lib/format';
import type { HuntMethodMetrics, HuntMetrics, HuntReportSummary } from '@/lib/types-hunts';
import { Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { DelayedLoadingState } from '@/soc/components/DelayedLoadingState';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import { LoadError } from '@/soc/components/LoadError';
import { token } from '@/soc/components/palette';
import { Badge } from '@/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { PRECISION_MIN_GRADED, explainDataProblems, explainLeadCount, explainPrecision, explainRuns } from './explain';
import { writeErrorText } from './parts';
import { GRADE_WORDS, SLOT_NAMES, SLOT_OUTCOME_WORDS, methodWord, plural, reviewDay, shortWeekday } from './text';

/** "13.3%", or the not-enough sentence (6.5). */
export function precisionText(m: HuntMethodMetrics | undefined): string {
  if (!m || typeof m.precision !== 'number') {
    return `Not enough graded leads yet (${m?.graded_sample ?? 0} of ${PRECISION_MIN_GRADED}).`;
  }
  return `${Math.round(m.precision * 1000) / 10}%`;
}

function pct(v: number): string {
  return `${Math.round(v * 1000) / 10}%`;
}

function percentiles(p: { median?: number | null; p95?: number | null } | null | undefined, format: (v: number) => string): string {
  if (!p || typeof p.median !== 'number') return 'Not measured';
  return `${format(p.median)} median, ${typeof p.p95 === 'number' ? format(p.p95) : 'not measured'} at the 95th percentile`;
}

export interface MetricsTabProps {
  reports: HuntReportSummary[];
  library?: Record<string, string>;
  /** The phone layout: By method as a list of rows, not a sideways-scrolling table. */
  phone?: boolean;
}

export function MetricsTab({ reports, library, phone = false }: MetricsTabProps) {
  const [metrics, setMetrics] = React.useState<HuntMetrics | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    setError(null);
    getHuntMetrics(controller.signal).then(
      (m) => {
        if (!controller.signal.aborted) setMetrics(m);
      },
      (e: unknown) => {
        if (!controller.signal.aborted) setError(e);
      },
    );
    return () => controller.abort();
  }, [nonce]);
  if (error) return <LoadError error={error} title="The metrics could not be loaded." fallback={writeErrorText(error, 'Try again.')} onRetry={() => setNonce((n) => n + 1)} />;
  if (!metrics) {
    return (
      <div className="min-h-[28rem]">
        <DelayedLoadingState label="Loading the metrics" layout="panel" shape="panel" />
      </div>
    );
  }
  const overall = metrics.precision;
  const overallExplain = explainPrecision(overall);
  const cost = !metrics.cost_withheld && metrics.cost_per_run ? metrics.cost_per_run : null;
  return (
    <div className="space-y-4" data-testid="hunt-metrics">
      {/* The page's one Demo notice is above the tabs; this says where these figures come from. */}
      {metrics.demo ? (
        <p className="text-sm text-muted-foreground" data-testid="hunt-metrics-demo">
          Demo figures: computed from the Demo reports and their graded leads.
        </p>
      ) : null}
      <KpiStrip label="Daily event review, last 90 days">
        <KpiTile
          label="Lead precision"
          value={typeof overall?.precision === 'number' ? pct(overall.precision) : 'Not enough'}
          context={
            typeof overall?.precision === 'number' && overall.precision_interval
              ? `95% interval ${pct(overall.precision_interval[0])} to ${pct(overall.precision_interval[1])}`
              : `${overall?.graded_sample ?? 0} of ${PRECISION_MIN_GRADED} graded sample leads`
          }
          explain={overallExplain ? (numeral) => <ExplainTrigger explanation={overallExplain}>{numeral}</ExplainTrigger> : undefined}
        />
        <KpiTile
          label="Runs"
          value={fmtNumber(metrics.runs ?? 0)}
          context={`${plural(metrics.missed_days ?? 0, 'missed day')}`}
          explain={(numeral) => <ExplainTrigger explanation={explainRuns(metrics)}>{numeral}</ExplainTrigger>}
        />
        <KpiTile
          label="Leads"
          value={fmtNumber(overall?.leads ?? 0)}
          context={`${fmtNumber(overall?.new_leads ?? 0)} new`}
          explain={(numeral) => <ExplainTrigger explanation={explainLeadCount(metrics)}>{numeral}</ExplainTrigger>}
        />
        <KpiTile
          label="Data problems"
          value={fmtNumber(metrics.data_problems ?? 0)}
          context={`${plural(metrics.suppressions_active ?? 0, 'active suppression')}`}
          explain={(numeral) => <ExplainTrigger explanation={explainDataProblems(metrics)}>{numeral}</ExplainTrigger>}
        />
      </KpiStrip>
      {typeof overall?.precision !== 'number' ? (
        <p className="text-sm text-muted-foreground" data-testid="hunt-precision-wait">
          {precisionText(overall)}
        </p>
      ) : null}

      <LeadsPerDay reports={reports} />

      <Panel title="By method" caption="precision from graded sample leads only" padding="none" data-testid="hunt-metrics-methods">
        {phone ? (
          // The phone list pattern (ListRows' look, rows divided by hairlines): plain markup, so the
          // Hunts chunk adds no shared chunk to the entry's preload map for one list.
          // eslint-disable-next-line jsx-a11y/no-redundant-roles
          <ul role="list" aria-label="By method" className="divide-y divide-border/70" data-testid="hunt-metrics-methods-list">
            {(metrics.by_method ?? []).map((m) => (
              <li key={m.method} className="flex min-w-0 items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-base font-medium text-foreground">{methodWord(m.method, library)}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground" data-testid="hunt-method-figures">
                    {`${plural(m.runs ?? 0, 'run')}, ${plural(m.leads ?? 0, 'lead')} (${fmtNumber(m.new_leads ?? 0)} new), ${fmtNumber(m.graded_sample ?? 0)} graded (${fmtNumber(m.useful ?? 0)} useful, ${fmtNumber(m.benign ?? 0)} benign), ${fmtNumber(m.promoted ?? 0)} promoted`}
                  </p>
                </div>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                  <ExplainTrigger explanation={explainPrecision(m)}>
                    <span>{typeof m.precision === 'number' ? pct(m.precision) : `${m.graded_sample ?? 0} of ${PRECISION_MIN_GRADED} graded`}</span>
                  </ExplainTrigger>
                </span>
              </li>
            ))}
          </ul>
        ) : (
        <div className="overflow-x-auto">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Runs</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="text-right">Graded</TableHead>
                <TableHead className="text-right">Useful</TableHead>
                <TableHead className="text-right">Benign</TableHead>
                <TableHead>Precision</TableHead>
                <TableHead className="text-right">Promoted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(metrics.by_method ?? []).map((m) => {
                const ex = explainPrecision(m);
                return (
                  <TableRow key={m.method}>
                    <TableCell>{methodWord(m.method, library)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.runs ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.leads ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.new_leads ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.graded_sample ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.useful ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.benign ?? 0)}</TableCell>
                    <TableCell className={cn(typeof m.precision !== 'number' && 'text-muted-foreground')}>
                      <ExplainTrigger explanation={ex}>
                        <span>{typeof m.precision === 'number' ? pct(m.precision) : `${m.graded_sample ?? 0} of ${PRECISION_MIN_GRADED} graded`}</span>
                      </ExplainTrigger>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(m.promoted ?? 0)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Outcomes by method" data-testid="hunt-metrics-outcomes">
          <ul className="space-y-1 text-sm">
            {Object.entries(metrics.outcomes ?? {}).map(([slot, counts]) => (
              <li key={slot} className="flex flex-wrap justify-between gap-2">
                <span className="text-foreground">{SLOT_NAMES[slot] ?? `Method ${slot}`}</span>
                <span className="text-muted-foreground">
                  {Object.entries(counts)
                    .map(([o, n]) => `${SLOT_OUTCOME_WORDS[o as keyof typeof SLOT_OUTCOME_WORDS] ?? o} ${n}`)
                    .join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Per run" data-testid="hunt-metrics-runs">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Reads</dt>
            <dd>{percentiles(metrics.reads_per_run, (v) => fmtNumber(v))}</dd>
            <dt className="text-muted-foreground">Time</dt>
            <dd>{percentiles(metrics.seconds_per_run, (v) => `${v.toFixed(1)} s`)}</dd>
            {cost ? (
              <>
                <dt className="text-muted-foreground">Cost</dt>
                <dd>{percentiles(cost, (v) => `$${v.toFixed(2)}`)}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">Graded by choice</dt>
            <dd>
              {Object.entries(metrics.graded_by_choice ?? {})
                .map(([g, n]) => `${GRADE_WORDS[g as keyof typeof GRADE_WORDS] ?? g} ${n}`)
                .join(', ') || 'None'}
            </dd>
          </dl>
        </Panel>
      </div>

      <Panel title="ATT&CK techniques covered" count={metrics.techniques_covered?.length ?? 0} data-testid="hunt-metrics-techniques">
        {(metrics.techniques_covered ?? []).length ? (
          <div className="flex flex-wrap gap-1.5">
            {(metrics.techniques_covered ?? []).map((t) => (
              <Badge key={t} variant="outline" size="sm" className="font-mono font-normal">
                {t}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No hunt has run yet.</p>
        )}
      </Panel>
    </div>
  );
}

/** The bars of the leads chart: one per reviewed date, oldest first (pure, for the test). */
export function leadsPerDayRows(reports: readonly HuntReportSummary[]): { date: string; label: string; seen: number; fresh: number; leads: number }[] {
  return reports
    .filter((r) => r.kind !== 'manual' && r.state !== 'running')
    .slice(0, 30)
    .reverse()
    .map((r) => {
      const leads = r.leads ?? 0;
      const fresh = Math.min(leads, r.new_leads ?? 0);
      return { date: r.reviewed_date, label: `${shortWeekday(r.reviewed_date)} ${reviewDay(r.reviewed_date).replace(/ \d{4}$/, '')}`, seen: leads - fresh, fresh, leads };
    });
}

function LeadsTooltip({ active, payload }: { active?: boolean; payload?: { payload?: { date: string; leads: number; fresh: number } }[] }) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-elev2">
      <p className="font-medium text-foreground">{`${shortWeekday(row.date)} ${reviewDay(row.date)}`}</p>
      <p className="text-muted-foreground">{`${plural(row.leads, 'lead')}, ${fmtNumber(row.fresh)} new`}</p>
    </div>
  );
}

/** Leads and new leads per reviewed date, from the reports index (scheduled and Demo runs). */
function LeadsPerDay({ reports }: { reports: HuntReportSummary[] }) {
  const rows = leadsPerDayRows(reports);
  if (!rows.length) return null;
  const zone = reports[0]?.zone ?? 'UTC';
  return (
    <Panel title="Leads per day" caption={`the last ${plural(rows.length, 'report')}, reviewed dates in ${zone}`} data-testid="hunt-leads-per-day">
      <div role="img" aria-label={`Leads per reviewed date, the last ${plural(rows.length, 'report')}; the table below has the figures.`} className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="20%" maxBarSize={56}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} interval="preserveStartEnd" minTickGap={12} />
            <YAxis allowDecimals={false} width={32} tickLine={false} axisLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
            <Tooltip content={<LeadsTooltip />} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
            <Bar dataKey="fresh" name="New" stackId="leads" fill={token('primary')} isAnimationActive={false} />
            {/* The chart kit's "Other" grey (chart-8): at least 3:1 against the panel in both
                themes (WCAG 1.4.11), where a tinted muted grey was not. */}
            <Bar dataKey="seen" name="Seen before" stackId="leads" fill={token('chart-8')} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 flex gap-4 text-xs text-muted-foreground" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm bg-primary" /> New
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm bg-chart-8" /> Seen before
        </span>
      </p>
      <table className="sr-only">
        <caption>Leads per reviewed date</caption>
        <thead>
          <tr>
            <th scope="col">Reviewed date</th>
            <th scope="col">Leads</th>
            <th scope="col">New</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.date}>
              <td>{reviewDay(d.date)}</td>
              <td>{d.leads}</td>
              <td>{d.fresh}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
