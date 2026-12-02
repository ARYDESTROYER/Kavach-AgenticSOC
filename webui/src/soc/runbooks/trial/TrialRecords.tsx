/**
 * The trial's sampled cases (Round 17): 50 a page from the server, newest first, with
 * "Show more" following the signed cursor. A refresh of the view re-reads the first page
 * and merges it in place, so pages loaded with "Show more" stay. While a classification can
 * still arrive (the case is open, or closed with its review pending) both arms and whether
 * a review was asked are hidden for every viewer, so nobody working or reviewing the case
 * learns either AI path's answer here. Cost needs `cost:view` (the server sends none
 * otherwise). Rule names are untrusted text (#9).
 */
import * as React from 'react';

import { Panel } from '@/design-system';
import { getRunbookTrialRecords } from '@/lib/api-runbooks';
import type { RunbookTrialRecordArmView, RunbookTrialRecordView } from '@/lib/types-runbooks';
import { DataTable, type DataTableColumn } from '@/soc/components/DataTable';
import { Button } from '@/ui/button';

import { formatDay } from '../shared/dates';
import { runbookFailure } from '../shared/errors';
import { TrialCaseLink } from './parts';
import { ACTION_LABEL, EXCLUSION_LABEL, HIDDEN_RULE, HIDDEN_UNTIL_CLOSED, usd } from './text';

function verdictWord(verdict: string | null): string {
  switch ((verdict ?? '').toUpperCase()) {
    case 'FALSE_POSITIVE':
      return 'False positive';
    case 'TRUE_POSITIVE':
      return 'Threat';
    case 'NEEDS_HUMAN':
      return 'Needs a person';
    default:
      return 'No verdict';
  }
}

/** One arm of a record in words: hidden, the action and the verdict, or why it is missing. */
export function armText(arm: RunbookTrialRecordArmView, record: RunbookTrialRecordView, which: 'normal' | 'trial'): string {
  if (arm.hidden === 'until_closed') return HIDDEN_UNTIL_CLOSED;
  if (which === 'trial' && record.excluded) return 'Left out';
  if (which === 'trial' && arm.status === 'pending') return 'Running';
  if (which === 'trial' && arm.status === 'identical') return 'Same, not run';
  if (!arm.action) return verdictWord(arm.verdict);
  return `${ACTION_LABEL[arm.action]} · ${verdictWord(arm.verdict)}`;
}

/** One arm in its cell: the action on the first line and the verdict under it, so neither is cut. */
function ArmCell({ arm, record, which }: { arm: RunbookTrialRecordArmView; record: RunbookTrialRecordView; which: 'normal' | 'trial' }) {
  const muted = !!arm.hidden || (which === 'trial' && record.excluded);
  const text = armText(arm, record, which);
  const [first, second] = text.split(' · ');
  return (
    <span
      className={muted ? 'text-muted-foreground' : undefined}
      title={which === 'trial' && record.excluded && record.exclusion_reason ? EXCLUSION_LABEL[record.exclusion_reason] : undefined}
      data-arm-hidden={arm.hidden ?? undefined}
    >
      <span className="block">{first}</span>
      {second ? <span className="block text-xs text-muted-foreground">{second}</span> : null}
    </span>
  );
}

function reviewText(record: RunbookTrialRecordView): string {
  if (record.review_requested == null) return 'Hidden';
  return record.review_requested ? 'Requested' : 'None';
}

/**
 * A refreshed first page merged into the rows already shown: each re-read record replaces
 * its stale copy, a new one goes on top, and the rows of later pages stay.
 */
export function mergeFirstPage(current: RunbookTrialRecordView[], first: RunbookTrialRecordView[]): RunbookTrialRecordView[] {
  const fresh = new Map(first.map((r) => [r.record_id, r]));
  const known = new Set(current.map((r) => r.record_id));
  const added = first.filter((r) => !known.has(r.record_id));
  return [...added, ...current.map((r) => fresh.get(r.record_id) ?? r)];
}

function peopleText(record: RunbookTrialRecordView): string {
  if (record.people === 'false_positive') return 'False positive';
  if (record.people === 'true_positive') return 'Threat';
  return 'Not classified';
}

export interface TrialRecordsProps {
  runbookId: string;
  trialId: string;
  costWithheld: boolean;
  /** Bumped by the view's refresh, so the first page follows it. */
  refreshKey: number;
}

export function TrialRecords({ runbookId, trialId, costWithheld, refreshKey }: TrialRecordsProps) {
  const [rows, setRows] = React.useState<RunbookTrialRecordView[]>([]);
  const [total, setTotal] = React.useState(0);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error' | 'more'>('loading');
  const [error, setError] = React.useState<string | null>(null);
  // Whether "Show more" loaded a later page for this trial: a refresh then merges the first
  // page in place instead of replacing every row with it.
  const pagedRef = React.useRef(false);
  const trialRef = React.useRef(trialId);
  if (trialRef.current !== trialId) {
    trialRef.current = trialId;
    pagedRef.current = false;
  }

  React.useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => (s === 'ready' ? s : 'loading'));
    getRunbookTrialRecords(runbookId, { trial_id: trialId }, ctrl.signal)
      .then((page) => {
        if (ctrl.signal.aborted) return;
        if (pagedRef.current) {
          setRows((prev) => mergeFirstPage(prev, page.records));
        } else {
          setRows(page.records);
          setCursor(page.next_cursor);
        }
        setTotal(page.total);
        setState('ready');
        setError(null);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(runbookFailure(err, 'The sampled cases could not be read right now.').message);
        setState('error');
      });
    return () => ctrl.abort();
  }, [runbookId, trialId, refreshKey]);

  const more = async () => {
    if (!cursor) return;
    setState('more');
    try {
      const page = await getRunbookTrialRecords(runbookId, { trial_id: trialId, cursor });
      pagedRef.current = true;
      // A record added since the first page shifts the pages by one: never show it twice.
      setRows((prev) => {
        const known = new Set(prev.map((r) => r.record_id));
        return [...prev, ...page.records.filter((r) => !known.has(r.record_id))];
      });
      setTotal(page.total);
      setCursor(page.next_cursor);
      setState('ready');
    } catch (err) {
      setError(runbookFailure(err, 'More cases could not be read right now.').message);
      setState('ready');
    }
  };

  const columns: DataTableColumn<RunbookTrialRecordView>[] = [
    {
      id: 'case',
      header: 'Case',
      width: '8.5rem',
      cell: (r) => <TrialCaseLink caseId={r.case_id} label={r.case_number} />,
      text: (r) => r.case_number || r.case_id,
    },
    { id: 'sampled', header: 'Sampled', width: '7.5rem', kind: 'time', cell: (r) => formatDay(r.sampled_at) },
    {
      id: 'rule',
      header: 'Rule',
      minWidth: '9rem',
      cell: (r) => <span className="font-mono text-xs">{r.rule || 'No rule recorded'}</span>,
      text: (r) => r.rule,
    },
    {
      id: 'normal',
      header: 'Normal investigation',
      minWidth: '9rem',
      wrap: true,
      cell: (r) => <ArmCell arm={r.normal} record={r} which="normal" />,
      text: (r) => armText(r.normal, r, 'normal'),
    },
    {
      id: 'trial',
      header: 'With this runbook',
      minWidth: '9rem',
      wrap: true,
      cell: (r) => <ArmCell arm={r.with_trial} record={r} which="trial" />,
      text: (r) =>
        r.excluded && r.exclusion_reason ? `Left out: ${EXCLUSION_LABEL[r.exclusion_reason]}` : armText(r.with_trial, r, 'trial'),
    },
    { id: 'people', header: "People's classification", width: '9.5rem', wrap: true, cell: (r) => peopleText(r), text: peopleText },
    {
      id: 'review',
      header: 'Review',
      width: '7rem',
      cell: (r) => (r.review_requested ? 'Requested' : <span className="text-muted-foreground">{reviewText(r)}</span>),
      text: reviewText,
    },
    ...(costWithheld
      ? []
      : [
          {
            id: 'cost',
            header: 'Trial cost',
            width: '6.5rem',
            kind: 'number' as const,
            cell: (r: RunbookTrialRecordView) => (r.with_trial.hidden ? '' : usd(r.with_trial.cost_usd ?? null)),
          },
        ]),
  ];

  return (
    <Panel
      as="section"
      title="Sampled cases"
      count={state === 'loading' ? undefined : total}
      caption={HIDDEN_RULE}
      padding="none"
      data-trial-records=""
    >
      {error ? (
        <p className="px-4 pb-3 text-sm text-critical-text xl:px-5 3xl:px-6" role="status">
          {error}
        </p>
      ) : null}
      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(r) => r.record_id}
        surface="panel"
        stickyFirstColumn
        loading={state === 'loading' && !rows.length}
        ariaLabel="Sampled cases of the trial"
        emptyState={
          state === 'ready' ? (
            <p className="px-4 py-6 text-sm text-muted-foreground xl:px-5 3xl:px-6">No case has been sampled yet.</p>
          ) : undefined
        }
      />
      {cursor ? (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-muted-foreground xl:px-5 3xl:px-6">
          <span>
            Showing {rows.length.toLocaleString()} of {total.toLocaleString()}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => void more()} aria-busy={state === 'more' || undefined}>
            Show more
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
