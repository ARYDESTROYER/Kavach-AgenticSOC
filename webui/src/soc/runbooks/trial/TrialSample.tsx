/**
 * Sample and spend (Round 19 TRIAL, SPEC §5.2): how the trial got its cases and what it cost.
 * The funnel from the new cases that matched the version to the classified disagreements (each
 * step with its count, what it is part of, and why cases left at that step), the limits a trial
 * runs under, the spend (total, per paired case, projected to the target, by model and by
 * role), the blind reviews, and how long people took on the cases sent to them.
 *
 * Whole-trial totals may include cases still open (they say nothing of a single case). Costs
 * need `cost:view`; without it the Spend card says so and never shows "$0" for a withheld
 * figure. Model and role names are plain text (#9).
 */
import { Panel, PANEL_GAP } from '@/design-system';
import { cn } from '@/lib/cn';
import type { RunbookTrialSpendRow, RunbookTrialTelemetry, RunbookTrialView } from '@/lib/types-runbooks';
import { BAR_FILL } from '@/soc/components/BarList';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import {
  FUNNEL_WORDS,
  explainFunnelStep,
  explainLimit,
  explainPeopleResolve,
  explainPerPaired,
  explainProjectedSpend,
  explainReviews,
  explainSkip,
  explainSpendRow,
  explainSpendTotal,
  explainSpentToday,
} from './explain-telemetry';
import { DistributionPanel } from './TrialOutcomes';
import { TrialFact, TrialFigure } from './parts';
import { SPEND_HIDDEN_TEXT, money, percent, plural, reasonLabel } from './text';

/** Funnel steps nested under the step they are part of. */
const NESTED = new Set(['identical', 'recorded', 'not_recorded', 'left_out', 'running', 'not_consulted']);

function Funnel({ t }: { t: RunbookTrialTelemetry }) {
  const matched = t.funnel.find((s) => s.key === 'matched')?.count ?? 0;
  const max = Math.max(1, matched, ...t.funnel.map((s) => s.count));
  return (
    <Panel as="section" title="From matched cases to classified disagreements" data-trial-funnel="">
      {matched === 0 ? (
        <p className="text-sm text-muted-foreground">No new case has matched this version yet.</p>
      ) : (
        <ol className="space-y-3">
          {t.funnel.map((step) => {
            const words = FUNNEL_WORDS[step.key] ?? step.key;
            const reasons = Object.entries(step.reasons ?? {}).filter(([, n]) => n > 0);
            return (
              <li key={step.key} className={cn('space-y-1', NESTED.has(step.key) && 'pl-4')} data-funnel-step={step.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 text-foreground">{words.charAt(0).toUpperCase() + words.slice(1)}</span>
                  <span className="shrink-0 text-muted-foreground">
                    <TrialFigure explanation={explainFunnelStep(step)} className="font-medium text-foreground">
                      {step.count.toLocaleString()}
                    </TrialFigure>
                    {step.of != null ? ` of ${step.of.toLocaleString()}` : ''}
                  </span>
                </div>
                <span aria-hidden className="block h-1.5 w-full rounded-full bg-muted">
                  <span className={cn('block h-1.5 rounded-full', BAR_FILL)} style={{ width: `${((step.count / max) * 100).toFixed(1)}%` }} />
                </span>
                {reasons.length ? (
                  <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground marker:text-muted-foreground">
                    {reasons.map(([reason, n]) => (
                      <li key={reason}>
                        {`${reasonLabel(reason)}: `}
                        <TrialFigure explanation={step.key === 'sampled' ? explainSkip(reason, n) : explainFunnelStep({ ...step, count: n, reasons: {} })}>
                          {n.toLocaleString()}
                        </TrialFigure>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

/** The Limits card's names: the Settings labels, so a figure here reads as the setting it is. */
export const LIMIT_LABEL = {
  spentToday: 'Spent today (UTC)',
  dailySpend: 'Daily trial spend cap (UTC day)',
  casesPerDay: 'Cases per trial per day',
  shadowRuns: 'Separate investigations per day',
  headroom: 'Stop trials at this share of the daily budget',
  capDays: 'Days a cap was reached',
} as const;

function Limits({ t, view }: { t: RunbookTrialTelemetry; view: RunbookTrialView }) {
  const l = t.limits;
  const settings = view.trial?.settings;
  const fact = (label: string, value: string, snapshot: boolean) => (
    <TrialFact label={label}>
      <TrialFigure explanation={explainLimit(label, value, snapshot)}>{value}</TrialFigure>
    </TrialFact>
  );
  const skipped = Object.values(l.skips).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);
  return (
    <Panel as="section" title="Limits" data-trial-limits="">
      <div className="space-y-3">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {t.cost_withheld ? null : (
            <TrialFact label={LIMIT_LABEL.spentToday}>
              <TrialFigure explanation={explainSpentToday(l.trials_spent_today_usd, l.daily_spend_usd)}>{money(l.trials_spent_today_usd)}</TrialFigure>
            </TrialFact>
          )}
          {t.cost_withheld ? null : fact(LIMIT_LABEL.dailySpend, money(l.daily_spend_usd), false)}
          {fact(LIMIT_LABEL.casesPerDay, (settings?.max_cases_per_day ?? l.max_cases_per_day).toLocaleString(), true)}
          {fact(LIMIT_LABEL.shadowRuns, l.max_shadow_runs_per_day.toLocaleString(), false)}
          {fact(LIMIT_LABEL.headroom, percent(l.budget_headroom), false)}
          {fact(LIMIT_LABEL.capDays, l.cap_days.toLocaleString(), true)}
        </dl>
        {/* The skipped cases are counted once, under Sampled in the funnel above. */}
        <p className="text-sm text-muted-foreground" data-trial-limits-skips="">
          {skipped
            ? `${plural(skipped, 'matched case')} ${skipped === 1 ? 'was' : 'were'} not sampled for a limit; the funnel above names each limit.`
            : 'No case was skipped for a limit.'}
        </p>
      </div>
    </Panel>
  );
}

function SpendTable({ caption, rows, withheld }: { caption: string; rows: RunbookTrialSpendRow[]; withheld: boolean }) {
  if (!rows.length) return null;
  return (
    <Table aria-label={caption}>
      <TableHeader>
        <TableRow>
          <TableHead density="compact">{caption}</TableHead>
          <TableHead density="compact" className="text-right">
            Calls
          </TableHead>
          <TableHead density="compact" className="text-right">
            Tokens
          </TableHead>
          {withheld ? null : (
            <TableHead density="compact" className="text-right">
              Cost
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const e = explainSpendRow(row);
          return (
            <TableRow key={row.name}>
              <TableCell density="compact" className="[overflow-wrap:anywhere]">
                {row.name === 'other' ? 'Other' : row.name}
              </TableCell>
              <TableCell density="compact" className="text-right tabular-nums">
                <TrialFigure explanation={e}>{row.calls.toLocaleString()}</TrialFigure>
              </TableCell>
              <TableCell density="compact" className="text-right tabular-nums">
                <TrialFigure explanation={e}>{row.tokens.toLocaleString()}</TrialFigure>
              </TableCell>
              {withheld ? null : (
                <TableCell density="compact" className="text-right tabular-nums">
                  <TrialFigure explanation={e}>{money(row.cost_usd)}</TrialFigure>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Spend({ t, view }: { t: RunbookTrialTelemetry; view: RunbookTrialView }) {
  const sp = t.spend;
  const recorded = view.trial?.counters.recorded ?? 0;
  const remaining = view.progress?.remaining_pairs ?? 0;
  const nothing = !t.cost_withheld && (sp.spend_usd ?? 0) === 0 && !sp.by_model.length;
  return (
    <Panel as="section" title="Spend" data-trial-spend-card="">
      {nothing ? (
        <p className="text-sm text-muted-foreground">Nothing spent yet.</p>
      ) : (
        <div className="space-y-4">
          {t.cost_withheld ? (
            <p className="text-sm text-muted-foreground" data-trial-spend-hidden="">
              {SPEND_HIDDEN_TEXT}
            </p>
          ) : (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
              <TrialFact label="Spent">
                <TrialFigure explanation={explainSpendTotal(sp.spend_usd, recorded)}>{money(sp.spend_usd)}</TrialFigure>
              </TrialFact>
              <TrialFact label="Per paired case">
                {t.paired > 0 ? (
                  <TrialFigure explanation={explainPerPaired(sp.spend_usd, t.paired, sp.per_paired_usd)}>{money(sp.per_paired_usd)}</TrialFigure>
                ) : (
                  <span className="text-sm font-normal text-muted-foreground">Needs 1 paired case</span>
                )}
              </TrialFact>
              <TrialFact label="Projected to the target">
                {t.paired > 0 ? (
                  <TrialFigure explanation={explainProjectedSpend(sp.per_paired_usd, remaining, sp.projected_to_target_usd)}>
                    {money(sp.projected_to_target_usd)}
                  </TrialFigure>
                ) : (
                  <span className="text-sm font-normal text-muted-foreground">Needs 1 paired case</span>
                )}
              </TrialFact>
            </dl>
          )}
          <SpendTable caption="Model" rows={sp.by_model} withheld={t.cost_withheld} />
          <SpendTable caption="Role" rows={sp.by_role} withheld={t.cost_withheld} />
        </div>
      )}
    </Panel>
  );
}

function Reviews({ t }: { t: RunbookTrialTelemetry }) {
  const r = t.reviews;
  return (
    <Panel as="section" title="Blind reviews" caption="Disagreements with an automatic close, reviewed without either answer" data-trial-reviews="">
      {r.requested === 0 ? (
        <p className="text-sm text-muted-foreground">No blind review was asked.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-foreground">
            <TrialFigure explanation={explainReviews(r)}>{plural(r.requested, 'review')}</TrialFigure>
            {` asked: ${r.completed.toLocaleString()} completed, ${r.pending.toLocaleString()} waiting, ${r.expired.toLocaleString()} expired.`}
          </p>
          {r.completed > 0 ? (
            <p className="text-sm text-muted-foreground">
              {`Of the completed ones, the trial was right on ${r.trial_right.toLocaleString()} and the normal investigation on ${r.normal_right.toLocaleString()}. Classified false positive ${r.classifications.false_positive.toLocaleString()}, threat ${r.classifications.true_positive.toLocaleString()}, benign ${r.classifications.benign.toLocaleString()}, unsure ${r.classifications.unsure.toLocaleString()}.`}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

export function TrialSample({ t, view }: { t: RunbookTrialTelemetry; view: RunbookTrialView }) {
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-sample="">
      <Funnel t={t} />
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <Limits t={t} view={view} />
        <Spend t={t} view={view} />
      </div>
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <Reviews t={t} />
        {t.people_resolve ? (
          <div className="min-w-0 space-y-1">
            <DistributionPanel d={t.people_resolve} hidden={0} people />
            {t.people_resolve.n_normal > 0 ? (
              <p className="px-1 text-xs text-muted-foreground">
                {'People resolved half within '}
                <TrialFigure explanation={explainPeopleResolve(t.people_resolve, 50)}>
                  {t.people_resolve.p50_normal == null ? 'not enough cases' : `${Math.round(t.people_resolve.p50_normal / 60).toLocaleString()} minutes`}
                </TrialFigure>
                . A comparison, not a cause.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default TrialSample;
