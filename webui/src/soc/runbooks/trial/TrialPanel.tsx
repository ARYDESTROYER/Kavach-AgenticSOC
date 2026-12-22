/**
 * The Trial view of a runbook (Round 17), the editor's "Trial" view, loaded lazily (its
 * own chunk: nothing of it reaches the entry or the editor until the view is opened).
 *
 * Round 19 (SPEC §5.2): six sub-views. Overview is the Round 17 view with the progress card,
 * a returned trial's banner and the sampled line; Outcomes, Breakdowns, Over time and Sample
 * and spend read the telemetry in their own lazy chunk; Cases is the filtered list of sampled
 * cases with the two investigations side by side. A matrix cell or a breakdown row opens Cases
 * with that filter and focus on its heading.
 *
 * Laid out like a mature A/B or shadow evaluation: the one reading and the progress first,
 * then the comparison of the same paired cases, where the two differ and the People column
 * beside it, the breakdowns by the guidance the normal investigation had and by rule, the
 * sampled cases (blinded while a case is open), what was left out of the comparison and
 * earlier trials. Every figure explains itself; no composite score; no rate without its n.
 */
import * as React from 'react';

import { Callout, Panel, PANEL_GAP } from '@/design-system';
import { cn } from '@/lib/cn';
import type { RunbookTrialSummary, RunbookTrialView } from '@/lib/types-runbooks';
import { Button } from '@/ui/button';

import { formatDay } from '../shared/dates';
import { TrialIncumbents, TrialRules } from './TrialBreakdowns';
import { TrialComparison } from './TrialComparison';
import { TrialDisagreements, TrialPeople } from './TrialDisagreements';
import { ReturnedBanner, TrialProgressCard } from './TrialProgress';
import { TrialReading } from './TrialReading';
import { TrialRecords, type TrialCaseFilters } from './TrialRecords';
import { explainTrialApart, explainTrialSpend } from './explain';
import { explainSampledLine, explainVerdictDecision } from './explain-telemetry';
import { TrialFigure } from './parts';
import { EXCLUSION_LABEL, NO_TRIAL_TEXT, RATE_FROM_TEXT, READING_LABEL, TRIAL_WHAT, money, plural, type TrialTab } from './text';
import { useTrialTelemetry } from './useTrialTelemetry';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

/** One line of "Not in the comparison": a count with its explanation, then the words. */
interface ApartLine {
  key: string;
  count: React.ReactNode;
  rest: string;
}

function SeparateFacts({ view }: { view: RunbookTrialView }) {
  const s = view.separate;
  const l = view.lookups;
  const lines: ApartLine[] = [];
  const figure = (title: string, n: number, noun: string, summary: string, caveat: string) => (
    <TrialFigure explanation={explainTrialApart(title, n, summary, caveat)}>{plural(n, noun)}</TrialFigure>
  );
  if (s) {
    if (s.identical_by_construction) {
      const n = s.identical_by_construction;
      lines.push({
        key: 'identical',
        count: figure(
          'Same by construction',
          n,
          'case',
          `${plural(n, 'sampled case')} the router closed on its benign shortcut, before any runbook is read.`,
          'Counted, never investigated again and never stored as records: the runbook could not have changed them.',
        ),
        rest: 'the router closed on its benign shortcut, before any runbook is read: the same by construction, counted at no cost.',
      });
    }
    if (s.not_consulted) {
      const n = s.not_consulted;
      lines.push({
        key: 'not_consulted',
        count: figure(
          'Never read the runbook',
          n,
          'separate investigation',
          `${plural(n, 'separate investigation')} reached a verdict without reading the runbook.`,
          'Left out of the comparison: the version could not have made the difference.',
        ),
        rest: 'never read the runbook.',
      });
    }
    if (s.pending) {
      const n = s.pending;
      lines.push({
        key: 'pending',
        count: figure(
          'Still running',
          n,
          'separate investigation',
          `${plural(n, 'separate investigation')} queued or running now.`,
          'Counted once it ends; one lost to a server restart is left out under its own reason.',
        ),
        rest: 'still running.',
      });
    }
    for (const [reason, n] of Object.entries(s.excluded ?? {})) {
      const label = EXCLUSION_LABEL[reason as keyof typeof EXCLUSION_LABEL] ?? reason;
      const lower = `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
      lines.push({
        key: `excluded:${reason}`,
        count: figure('Left out', n, 'case', `${plural(n, 'sampled case')} left out: ${lower}.`, 'Never scored as left for a person.'),
        rest: `left out: ${lower}.`,
      });
    }
  }
  if (l && l.records) {
    const lookups = l.ok + l.empty + l.partial + l.error + l.not_applicable;
    const whose = l.records === 1 ? 'its' : 'their';
    const parts = [
      `${l.ok.toLocaleString()} returned data`,
      `${l.empty.toLocaleString()} came back empty`,
      `${l.partial.toLocaleString()} partial`,
      `${l.error.toLocaleString()} failed`,
      ...(l.not_applicable ? [`${l.not_applicable.toLocaleString()} did not apply`] : []),
    ];
    lines.push({
      key: 'lookups',
      count: figure(
        'Lookup dry run',
        l.records,
        'case',
        `The trial version's lookups ran read-only on ${plural(l.records, 'case')} the normal investigation sent to a person: ${plural(lookups, 'lookup')} in all.`,
        'Only these counts are kept: never the results, the tables or any log value.',
      ),
      rest: `had a lookup dry run: of ${whose} ${plural(lookups, 'lookup')}, ${parts.join(', ')}. Only these counts are kept.`,
    });
  }
  if (!view.cost_withheld && view.spend_usd != null) {
    lines.push({
      key: 'spend',
      count: <TrialFigure explanation={explainTrialSpend(view.spend_usd)}>{money(view.spend_usd)}</TrialFigure>,
      rest: 'spent on separate investigations so far, inside the daily AI budget.',
    });
  }
  if (!lines.length) return null;
  return (
    <Panel as="section" title="Not in the comparison" data-trial-separate="">
      <ul className="list-disc space-y-1 pl-5 text-sm text-foreground marker:text-muted-foreground">
        {lines.map((line) => (
          <li key={line.key} data-trial-apart={line.key}>
            {line.count} {line.rest}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PreviousTrials({ previous, highlight }: { previous: RunbookTrialSummary[]; highlight: string | null }) {
  if (!previous.length) return null;
  return (
    <Panel as="section" title="Earlier trials" count={previous.length} data-trial-previous="">
      <ul className="divide-y divide-border/70 text-sm">
        {previous.map((t) => (
          <li
            key={t.trial_id}
            id={`earlier-trial-${t.trial_id}`}
            tabIndex={-1}
            className={cn(
              'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-sm py-2 first:pt-0 last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              highlight === t.trial_id && 'bg-info/10',
            )}
            data-earlier-trial={t.trial_id}
          >
            <span className="text-foreground">
              Trial of v{t.version.toLocaleString()}
              {t.started_at ? `, started ${formatDay(t.started_at)}` : ''}
            </span>
            <span className="text-muted-foreground">
              {t.paired != null ? `${plural(t.paired, 'paired case')} · ` : ''}
              {t.reading ? READING_LABEL[t.reading] : 'No reading'}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The telemetry sub-views (Outcomes, Breakdowns, Over time, Sample and spend): their own lazy chunk. */
const TrialTelemetryView = React.lazy(() => import('./TrialTelemetryView'));

export interface TrialPanelProps {
  runbookId: string;
  view: RunbookTrialView;
  /** The signed-in person, so the starter reads "you". */
  username: string | null;
  /** Runbook titles by id, to name the guidance the normal investigation had. */
  titles: ReadonlyMap<string, string>;
  /** Bumped on every refresh of the view. */
  refreshKey: number;
  /** Round 19: the sub-view shown (the editor holds it, so its band can show the control). */
  tab?: TrialTab;
  onTab?: (tab: TrialTab) => void;
  /** The viewer may see costs (`cost:view`) and source names (`sources:read`). */
  costView?: boolean;
  sourcesView?: boolean;
  /** The last refresh of the view failed: said above the last figures, with Retry. */
  error?: string | null;
  onRetry?: () => void;
  /** The empty Trial view offers the header's trial control (or its reason). */
  emptyAction?: React.ReactNode;
  /** Step titles of the version, for the step breakdowns. */
  stepTitles?: ReadonlyMap<string, string>;
}

export function TrialPanel({
  runbookId,
  view,
  username,
  titles,
  refreshKey,
  tab: tabProp,
  onTab,
  costView = true,
  error = null,
  onRetry,
  emptyAction = null,
  stepTitles,
}: TrialPanelProps) {
  const trial = view.trial;
  const [ownTab, setOwnTab] = React.useState<TrialTab>('overview');
  const tab = tabProp ?? ownTab;
  const setTab = onTab ?? setOwnTab;
  const [filters, setFilters] = React.useState<TrialCaseFilters>({});
  const [highlight, setHighlight] = React.useState<string | null>(null);
  const telemetry = useTrialTelemetry(runbookId, trial?.trial_id ?? null, !!trial, refreshKey);
  // A new trial starts with no filters.
  const trialId = trial?.trial_id ?? null;
  React.useEffect(() => setFilters({}), [trialId]);

  /** A matrix cell or breakdown row: the Cases sub-view with that filter, focus on its heading. */
  const showCases = React.useCallback(
    (next: TrialCaseFilters) => {
      setFilters(next);
      setTab('cases');
      window.setTimeout(() => {
        const heading = document.querySelector<HTMLElement>('[data-trial-records] :is(h2, h3)');
        if (!heading) return;
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus();
      }, 60);
    },
    [setTab],
  );

  const openEarlier = (id: string) => {
    setHighlight(id);
    window.setTimeout(() => {
      const el = document.getElementById(`earlier-trial-${id}`);
      el?.scrollIntoView?.({ block: 'center' });
      el?.focus();
    }, 0);
  };

  if (!trial) {
    return (
      <Panel as="section" title="Trial" data-trial-panel="none">
        <div className="space-y-3">
          <p className="text-sm text-foreground">{NO_TRIAL_TEXT}</p>
          <p className="max-w-[46rem] text-sm text-muted-foreground">{TRIAL_WHAT}</p>
          {emptyAction ? <div data-trial-empty-action="">{emptyAction}</div> : null}
        </div>
      </Panel>
    );
  }

  const sampled = trial.counters.sampled;
  const paired = view.reading?.paired ?? 0;
  const vd = telemetry.telemetry?.verdict_decision ?? null;
  const shown = telemetry.telemetry ? telemetry.telemetry.matrix_n : null;
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-panel={trial.phase} data-trial-tab={tab}>
      {error ? (
        <Callout
          intent="error"
          role="alert"
          title="The trial could not be read again"
          action={
            onRetry ? (
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            ) : undefined
          }
        >
          {`${error} The figures below are the last ones read.`}
        </Callout>
      ) : null}
      {tab === 'overview' ? (
        <>
          <ReturnedBanner trial={trial} previous={view.previous ?? []} username={username} onOpenEarlier={openEarlier} />
          <TrialReading view={view} username={username} meters={!view.progress} />
          {view.progress ? (
            <TrialProgressCard
              progress={view.progress}
              reading={view.reading}
              endedAt={trial.ended_at}
              test={{ b: view.test?.b ?? 0, c: view.test?.c ?? 0 }}
            />
          ) : null}
          <TrialComparison view={view} version={trial.version} />
          <p className="-mt-2 text-xs text-muted-foreground" data-trial-rate-note="">
            {RATE_FROM_TEXT}
          </p>
          <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
            <TrialDisagreements
              view={view}
              extra={
                vd && shown != null ? (
                  <p className="text-sm text-muted-foreground" data-trial-same-verdict-different-decision="">
                    {'Same verdict, different decision on '}
                    <TrialFigure explanation={explainVerdictDecision('same_verdict_different_decision', vd.same_verdict_different_decision, telemetry.telemetry?.verdict_decision_hidden ?? 0)}>
                      {vd.same_verdict_different_decision.toLocaleString()}
                    </TrialFigure>
                    {` of the ${plural(shown, 'case')} that can be shown.`}
                  </p>
                ) : null
              }
            />
            <TrialPeople view={view} />
          </div>
          <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
            <TrialIncumbents view={view} titles={titles} />
            <TrialRules rows={view.per_rule ?? []} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" data-trial-sampled-line="">
            <span className="text-foreground">
              <TrialFigure explanation={explainSampledLine(trial.counters, paired)}>{plural(sampled, 'sampled case')}</TrialFigure>
              {`: ${paired.toLocaleString()} paired, ${Math.max(0, sampled - paired).toLocaleString()} not in the comparison.`}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setTab('cases')} data-trial-open-cases="">
              Open the recorded cases
            </Button>
          </div>
          <SeparateFacts view={{ ...view, spend_usd: costView ? view.spend_usd : null }} />
          <PreviousTrials previous={view.previous ?? []} highlight={highlight} />
        </>
      ) : tab === 'cases' ? (
        <TrialRecords
          runbookId={runbookId}
          trialId={trial.trial_id}
          costWithheld={view.cost_withheld}
          refreshKey={refreshKey}
          filters={filters}
          onFiltersChange={setFilters}
          telemetry={telemetry.telemetry}
        />
      ) : (
        <React.Suspense
          fallback={
            <div className="surface-panel h-64">
              <RegionLoadingState page="runbooks" layout="panel" shape="panel" label="Loading the trial" />
            </div>
          }
        >
          <TrialTelemetryView
            tab={tab}
            state={telemetry}
            view={view}
            titles={titles}
            onShowCases={showCases}
            stepTitles={stepTitles}
          />
        </React.Suspense>
      )}
    </div>
  );
}

export default TrialPanel;
