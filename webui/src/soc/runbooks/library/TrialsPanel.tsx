/**
 * The library's Trials panel (Round 19 TRIAL, SPEC §5.6): every running trial and every trial
 * ended in the last 90 days, newest first, so a team compares them in one place. Reads
 * `GET /api/runbook-trials` (stored readings, never recomputed here) for a viewer with
 * `cases:read`; without it nothing is fetched and the panel is not drawn. A row opens the
 * runbook on its Trial view (the href carries the id only, so a new tab opens its default view).
 * Lazy: its own chunk. Titles and names render as text (#9).
 */
import * as React from 'react';

import { Callout, Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { getRunbookTrials } from '@/lib/api-runbooks';
import { cn } from '@/lib/cn';
import { formatTimestamp } from '@/lib/time';
import type { RunbookTrialListItem, RunbookTrialsOverview } from '@/lib/types-runbooks';
import { DataTable, type DataTableColumn } from '@/soc/components/DataTable';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { safeRouteHref, useRouteLinkClick } from '@/soc/route-link';
import { pageHash, useNavigateOptional } from '@/soc/router';
import { Button } from '@/ui/button';

import { formatDay } from '../shared/dates';
import { isCaseFiguresHidden, runbookFailure } from '../shared/errors';
import { explainTrialsPanelReading } from '../trial/explain-telemetry';
import { END_SHORT_LABEL, READING_LABEL, READING_TONE, TRIAL_SCOPE_TEXT, money } from '../trial/text';
import { TRIALS_BODY_CLASS } from '../shared/trials-frame';

/** The heading id the Agent effectiveness link lands on (`runbookPanel: 'trials'`). */
export const TRIALS_HEADING_ID = 'runbook-trials-heading';

const DOT: Readonly<Record<string, string>> = {
  neutral: 'bg-muted-foreground/60',
  success: 'bg-success',
  info: 'bg-info',
  warning: 'bg-warning',
  critical: 'bg-critical',
};

/** "Moved back from Published, v1's text": a moved-back trial names the text it copied. */
export function originText(t: Pick<RunbookTrialListItem, 'trial_origin' | 'returned_from_version'>): string | null {
  if (t.trial_origin !== 'returned') return null;
  return t.returned_from_version != null ? `Moved back from Published, v${t.returned_from_version.toLocaleString()}'s text` : 'Moved back from Published';
}

/** The trials the panel lists: running and ended in the last 90 days, with the running count of the limit. */
export function trialsCaption(data: Pick<RunbookTrialsOverview, 'running' | 'max_active_trials'>): string {
  return `Running and ended in the last 90 days; ${data.running.toLocaleString()} of at most ${data.max_active_trials.toLocaleString()} running now.`;
}

function who(name: string | null | undefined, username: string | null): string {
  if (!name) return 'someone';
  return username && name === username ? 'you' : name;
}

/** The reading cell: a dot and the word, or how the trial ended. */
export function readingText(t: RunbookTrialListItem): string {
  if (t.phase === 'ended') return `Ended${t.ended_at ? ` ${formatDay(t.ended_at)}` : ''}: ${t.end_reason ? END_SHORT_LABEL[t.end_reason] : 'Stopped'}`;
  return t.reading ? READING_LABEL[t.reading] : 'No reading yet';
}

function RunbookLink({ t }: { t: RunbookTrialListItem }) {
  const navigate = useNavigateOptional();
  const href = safeRouteHref(pageHash('runbooks', { id: t.runbook_id }));
  const fallback = useRouteLinkClick(href);
  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (!navigate) {
          fallback(event);
          return;
        }
        event.preventDefault();
        navigate('runbooks', { id: t.runbook_id, runbookView: 'trial' });
      }}
      className="rounded-sm font-medium text-foreground underline-offset-2 [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-trial-runbook-link={t.runbook_id}
    >
      {t.title || t.runbook_id}
    </a>
  );
}

function ReadingCell({ t }: { t: RunbookTrialListItem }) {
  const text = readingText(t);
  const tone = t.phase === 'ended' ? 'neutral' : t.reading ? READING_TONE[t.reading] : 'neutral';
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[tone])} />
      {t.reading && t.phase !== 'ended' ? (
        <ExplainTrigger explanation={explainTrialsPanelReading(t.reading, t.reading_at, formatDay)}>{text}</ExplainTrigger>
      ) : (
        <span>{text}</span>
      )}
    </span>
  );
}

/** "31 of 100 paired" over a thin bar; the bar is a progressbar named for its runbook. */
function ProgressCell({ t }: { t: RunbookTrialListItem }) {
  const share = t.target_pairs > 0 ? Math.max(0, Math.min(1, t.paired / t.target_pairs)) : 0;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="text-sm tabular-nums text-foreground">{`${t.paired.toLocaleString()} of ${t.target_pairs.toLocaleString()} paired`}</span>
      <span
        role="progressbar"
        aria-label={`Paired cases of ${t.title || t.runbook_id}`}
        aria-valuemin={0}
        aria-valuemax={t.target_pairs}
        aria-valuenow={Math.min(t.paired, t.target_pairs)}
        className="block h-1.5 w-full max-w-[10rem] overflow-hidden rounded-full bg-muted"
      >
        <span className={cn('block h-full rounded-full', share >= 1 ? 'bg-success' : 'bg-info')} style={{ width: `${(share * 100).toFixed(1)}%` }} />
      </span>
    </span>
  );
}

export interface TrialsPanelProps {
  /** The viewer may read cases (else nothing is fetched and nothing drawn). */
  canCases: boolean;
  /** The viewer may start trials (the empty panel shows only to them). */
  canPublish: boolean;
  username: string | null;
  /** Bumped when the library is read again. */
  refreshKey?: number;
}

export function TrialsPanel({ canCases, canPublish, username, refreshKey = 0 }: TrialsPanelProps) {
  const [state, setState] = React.useState<
    { kind: 'loading' } | { kind: 'ready'; data: RunbookTrialsOverview } | { kind: 'error'; message: string } | { kind: 'scope' }
  >({ kind: 'loading' });
  const [tick, setTick] = React.useState(0);
  const isPhone = useMediaQuery('(max-width: 767px)');

  React.useEffect(() => {
    if (!canCases) return undefined;
    const ctrl = new AbortController();
    setState((s) => (s.kind === 'ready' ? s : { kind: 'loading' }));
    getRunbookTrials(ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ kind: 'ready', data });
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        const failure = runbookFailure(err, 'Trials could not be read right now.');
        if (isCaseFiguresHidden(failure) === 'scope') setState({ kind: 'scope' });
        else setState({ kind: 'error', message: 'Trials could not be read right now.' });
      });
    return () => ctrl.abort();
  }, [canCases, tick, refreshKey]);

  if (!canCases) return null;
  const data = state.kind === 'ready' ? state.data : null;
  // A viewer who cannot publish sees the panel only when a trial runs (Round 21, UIL L8):
  // nothing is drawn while the answer is read, so the page moves only where a trial runs.
  if (!canPublish && (state.kind === 'loading' || (data && !data.trials.length))) return null;
  const columns: DataTableColumn<RunbookTrialListItem>[] = [
    { id: 'runbook', header: 'Runbook', minWidth: '12rem', wrap: true, cell: (t) => <RunbookLink t={t} />, text: (t) => t.title },
    {
      id: 'version',
      header: 'Version',
      width: '9rem',
      wrap: true,
      cell: (t) => (
        <span className="flex flex-col">
          <span>{`v${t.version.toLocaleString()}`}</span>
          {originText(t) ? <span className="text-xs text-muted-foreground">{originText(t)}</span> : null}
        </span>
      ),
      text: (t) => `v${t.version}`,
    },
    { id: 'reading', header: 'Reading', width: '12rem', wrap: true, cell: (t) => <ReadingCell t={t} />, text: readingText },
    { id: 'progress', header: 'Progress', width: '12rem', cell: (t) => <ProgressCell t={t} />, text: (t) => `${t.paired} of ${t.target_pairs}` },
    {
      id: 'days',
      header: 'Days',
      width: '8rem',
      cell: (t) => `${t.days_running.toLocaleString()} of at least ${t.min_days.toLocaleString()}`,
    },
    ...(data && !data.cost_withheld
      ? [{ id: 'spend', header: 'Spend', width: '6rem', align: 'right' as const, kind: 'number' as const, cell: (t: RunbookTrialListItem) => money(t.spend_usd) }]
      : []),
    {
      id: 'started',
      header: 'Started',
      width: '10rem',
      wrap: true,
      // To the minute, so two trials started on one day read apart.
      cell: (t) => `${formatTimestamp(t.started_at)} by ${who(t.started_by, username)}`,
    },
  ];
  return (
    <Panel
      as="section"
      title="Trials"
      titleId={TRIALS_HEADING_ID}
      count={data ? data.trials.length : undefined}
      caption={data ? trialsCaption(data) : undefined}
      padding="none"
      data-trials-panel={state.kind}
      data-tour="rb.trials"
    >
      <div className={TRIALS_BODY_CLASS}>
      {state.kind === 'scope' ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground xl:px-5">{TRIAL_SCOPE_TEXT}</p>
      ) : state.kind === 'error' ? (
        <div className="px-4 pb-4 xl:px-5">
          <Callout
            intent="error"
            role="alert"
            title={state.message}
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => setTick((t) => t + 1)}>
                Retry
              </Button>
            }
          >
            The library below is not affected.
          </Callout>
        </div>
      ) : data && !data.trials.length ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground xl:px-5">
          No runbook is in trial. Open a published runbook and choose Trial a change, or start a trial from a draft.
        </p>
      ) : isPhone ? (
        <ul className="divide-y divide-border/70" aria-label="Trials">
          {state.kind === 'loading'
            ? [0].map((i) => <li key={i} className="mx-4 my-2 h-14 rounded-md bg-muted/60" aria-hidden />)
            : (data?.trials ?? []).map((t) => (
                <li key={t.trial_id} className="space-y-1.5 px-4 py-3" data-trial-card={t.trial_id}>
                  <RunbookLink t={t} />
                  <p className="text-xs text-muted-foreground">{`v${t.version.toLocaleString()}${originText(t) ? `, ${originText(t)?.charAt(0).toLowerCase()}${originText(t)?.slice(1)}` : ''}`}</p>
                  <ReadingCell t={t} />
                  <ProgressCell t={t} />
                  <p className="text-xs text-muted-foreground">{`Day ${t.days_running.toLocaleString()} of at least ${t.min_days.toLocaleString()} · started ${formatTimestamp(t.started_at)} by ${who(t.started_by, username)}`}</p>
                </li>
              ))}
        </ul>
      ) : (
        <DataTable
          columns={columns}
          rows={data?.trials ?? []}
          getRowId={(t) => t.trial_id}
          surface="panel"
          loading={state.kind === 'loading'}
          loadingRows={1}
          loadingPage="runbooks"
          ariaLabel="Trials"
        />
      )}
      </div>
    </Panel>
  );
}

export default TrialsPanel;
