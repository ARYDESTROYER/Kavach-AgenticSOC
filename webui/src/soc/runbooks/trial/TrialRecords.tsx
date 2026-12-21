/**
 * The trial's sampled cases: the Cases sub-view (Round 17, filters and the inspector Round 19,
 * SPEC §5.2). 50 a page from the server with "Show more" following the signed cursor; a refresh
 * of the view re-reads the first page and merges it in place, so pages loaded with "Show more"
 * stay. Round 19 adds the shared filter bar (attribute filters may list hidden cases; answer
 * filters consider only cases that can be shown, and the hidden count says how many they could
 * not consider), the sort, the Day and Match tier columns, a row inspector with the two
 * investigations side by side, and a CSV of the filtered table built in the browser.
 *
 * While a classification can still arrive (the case is open, or closed with its review
 * pending) both arms and whether a review was asked are hidden for every viewer. Cost needs
 * `cost:view` (the server sends none otherwise). Rule names and source labels are untrusted
 * text (#9).
 */
import * as React from 'react';
import { Download } from 'lucide-react';

import { Panel } from '@/design-system';
import { getRunbookTrialRecords } from '@/lib/api-runbooks';
import { csvDocument, type CsvCell } from '@/lib/csv';
import { downloadText, EXPORT_MIME, exportFileName } from '@/lib/download';
import type {
  RunbookTrialRecordArmView,
  RunbookTrialRecordView,
  RunbookTrialRecordsQuery,
  RunbookTrialTelemetry,
} from '@/lib/types-runbooks';
import { DataTable, type DataTableColumn } from '@/soc/components/DataTable';
import { FilterBar, type FilterBarFilter, type FilterChip } from '@/soc/components/FilterBar';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { formatCalendarDay } from '../shared/dates';
import { runbookFailure } from '../shared/errors';
import { CaseInspector } from './CaseInspector';
import { explainHiddenByBlinding } from './explain-telemetry';
import { TrialCaseLink, TrialFigure } from './parts';
import {
  ACTION_LABEL,
  ACTION_SHORT,
  EXCLUSION_LABEL,
  HIDDEN_UNTIL_CLOSED,
  INCUMBENT_LABEL,
  TIER_LABEL,
  entityWord,
  money,
  plural,
  recordDayText,
  severityWord,
  verdictWord,
} from './text';

/** The filters and the sort of the Cases sub-view (every key optional). */
export type TrialCaseFilters = Omit<RunbookTrialRecordsQuery, 'trial_id' | 'cursor'>;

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
  return record.review_requested ? 'Asked' : 'Not asked';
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
  if (record.review_requested == null && record.normal.hidden) return 'Hidden';
  return 'Not classified';
}


function tierText(record: RunbookTrialRecordView): string {
  return record.tier != null ? TIER_LABEL[String(record.tier)] ?? String(record.tier) : 'Not recorded';
}

/** The answer filters: they consider paired cases that can be shown only. */
const ANSWER_KEYS = ['disagreement', 'normal_action', 'trial_action', 'verdict_cell'] as const;

export function hasAnswerFilter(filters: TrialCaseFilters): boolean {
  return ANSWER_KEYS.some((key) => filters[key] != null && filters[key] !== '');
}

const VERDICT_KEYS = ['FALSE_POSITIVE', 'TRUE_POSITIVE', 'NEEDS_HUMAN', 'none'] as const;
const PEOPLE_LABEL: Readonly<Record<NonNullable<TrialCaseFilters['people']>, string>> = {
  false_positive: 'False positive',
  true_positive: 'Threat',
  waiting: 'Waiting for a classification',
  unlabelled: 'Can no longer be classified',
};
const SORT_LABEL: Readonly<Record<NonNullable<TrialCaseFilters['sort']>, string>> = {
  newest: 'Newest',
  oldest: 'Oldest',
  rule: 'Rule',
  case: 'Case',
};

/** The Day filter's options, newest first: each operator day labelled as the date it names. */
export function dayFilterChoices(days: ReadonlyArray<{ day: string }>): Array<{ value: string; label: string }> {
  return [...days].reverse().map((d) => ({ value: d.day, label: formatCalendarDay(d.day) }));
}

/** The words of one filter's value, for its chip. */
export function filterChipLabel(key: keyof TrialCaseFilters, value: string, labels: ReadonlyMap<string, string>): string {
  switch (key) {
    case 'rule':
      return `Rule: ${value === 'not_recorded' ? 'Not recorded' : value}`;
    case 'day':
      return `Day: ${formatCalendarDay(value)}`;
    case 'severity':
      return `Severity: ${severityWord(value)}`;
    case 'source_id':
      return `Source: ${value === 'not_recorded' ? 'Not recorded' : labels.get(value) ?? value}`;
    case 'entity_kind':
      return `Entity kind: ${entityWord(value)}`;
    case 'tier':
      return `Match tier: ${TIER_LABEL[value] ?? value}`;
    case 'incumbent':
      return `Guidance: ${INCUMBENT_LABEL[value as keyof typeof INCUMBENT_LABEL] ?? value}`;
    case 'people':
      return `People: ${PEOPLE_LABEL[value as keyof typeof PEOPLE_LABEL] ?? value}`;
    case 'disagreement':
      return value === 'true' ? 'The two disagreed' : 'The two agreed';
    case 'normal_action':
      return `Normal investigation: ${ACTION_SHORT[value as keyof typeof ACTION_SHORT] ?? value}`;
    case 'trial_action':
      return `Trial: ${ACTION_SHORT[value as keyof typeof ACTION_SHORT] ?? value}`;
    case 'verdict_cell': {
      const [n, t] = value.split(':');
      return `Verdicts: ${verdictWord(n)} and ${verdictWord(t)}`;
    }
    case 'excluded':
      return value === 'true' ? 'Left out' : value === 'false' ? 'In the comparison' : `Left out: ${EXCLUSION_LABEL[value as keyof typeof EXCLUSION_LABEL] ?? value}`;
    default:
      return `${String(key)}: ${value}`;
  }
}

/** The CSV rows of the filtered table: "Hidden" in every arm cell of a hidden record. */
export function recordsCsv(records: RunbookTrialRecordView[], costWithheld: boolean): string {
  const header: CsvCell[] = [
    'Case', 'Day', 'Rule', 'Match tier', 'Severity', 'Source', 'Entity kind', 'Guidance',
    'Normal verdict', 'Normal would', 'Trial verdict', 'Trial would', 'People', 'Review',
    ...(costWithheld ? [] : ['Trial cost']),
  ];
  const rows: CsvCell[][] = [header];
  for (const r of records) {
    const hidden = r.normal.hidden === 'until_closed';
    const arm = (a: RunbookTrialRecordArmView, part: 'verdict' | 'action'): CsvCell => {
      if (hidden) return 'Hidden';
      if (part === 'verdict') return verdictWord(a.verdict);
      return a.action ? ACTION_SHORT[a.action] : '';
    };
    rows.push([
      r.case_number || r.case_id,
      r.day ?? r.sampled_at,
      r.rule,
      tierText(r),
      // The words the table shows ("Low", "IP address"), never the stored keys.
      r.severity ? severityWord(r.severity) : '',
      r.source_label ?? r.source_id ?? '',
      r.entity_kind ? entityWord(r.entity_kind) : '',
      INCUMBENT_LABEL[r.incumbent_kind],
      arm(r.normal, 'verdict'),
      arm(r.normal, 'action'),
      r.excluded ? 'Left out' : arm(r.with_trial, 'verdict'),
      r.excluded ? '' : arm(r.with_trial, 'action'),
      peopleText(r),
      reviewText(r),
      ...(costWithheld ? [] : [hidden ? 'Hidden' : r.with_trial.cost_usd ?? '']),
    ]);
  }
  return csvDocument(rows);
}

/** The most rows the CSV reads (40 pages of 50). */
export const CSV_MAX_ROWS = 2_000;

export interface TrialRecordsProps {
  runbookId: string;
  trialId: string;
  costWithheld: boolean;
  /** Bumped by the view's refresh, so the first page follows it. */
  refreshKey: number;
  /** Round 19: the filters and sort (controlled by the Trial view so a figure can set them). */
  filters?: TrialCaseFilters;
  onFiltersChange?: (filters: TrialCaseFilters) => void;
  /** The telemetry, for the filter choices (rules, days, sources and the rest). */
  telemetry?: RunbookTrialTelemetry | null;
  /** The runbook's title, for the CSV file name. */
  title?: string;
}

export function TrialRecords({
  runbookId,
  trialId,
  costWithheld,
  refreshKey,
  filters: controlled,
  onFiltersChange,
  telemetry = null,
  title = runbookId,
}: TrialRecordsProps) {
  const [own, setOwn] = React.useState<TrialCaseFilters>({});
  const filters = controlled ?? own;
  const setFilters = onFiltersChange ?? setOwn;
  const [rows, setRows] = React.useState<RunbookTrialRecordView[]>([]);
  const [total, setTotal] = React.useState(0);
  const [filteredTotal, setFilteredTotal] = React.useState<number | null>(null);
  const [hiddenByBlinding, setHiddenByBlinding] = React.useState(0);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error' | 'more'>('loading');
  const [error, setError] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<RunbookTrialRecordView | null>(null);
  const [csv, setCsv] = React.useState<{ busy: boolean; read: number } | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);
  const isPhone = useMediaQuery('(max-width: 767px)');
  // Whether "Show more" loaded a later page for this trial and these filters: a refresh then
  // merges the first page in place instead of replacing every row with it.
  const pagedRef = React.useRef(false);
  const filterKey = JSON.stringify(filters);
  const scopeKey = `${trialId}|${filterKey}`;
  const scopeRef = React.useRef(scopeKey);
  if (scopeRef.current !== scopeKey) {
    scopeRef.current = scopeKey;
    pagedRef.current = false;
  }

  React.useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => (s === 'ready' && pagedRef.current ? s : 'loading'));
    getRunbookTrialRecords(runbookId, { trial_id: trialId, ...filters }, ctrl.signal)
      .then((page) => {
        if (ctrl.signal.aborted) return;
        if (pagedRef.current) {
          setRows((prev) => mergeFirstPage(prev, page.records));
        } else {
          setRows(page.records);
          setCursor(page.next_cursor);
        }
        setTotal(page.total);
        setFilteredTotal(page.filtered_total ?? null);
        setHiddenByBlinding(page.hidden_by_blinding ?? 0);
        setState('ready');
        setError(null);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(runbookFailure(err, 'The recorded cases could not be read right now.').message);
        setState('error');
      });
    return () => ctrl.abort();
    // `filters` is read through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runbookId, trialId, refreshKey, filterKey, reloadTick]);

  const more = async () => {
    if (!cursor) return;
    setState('more');
    try {
      const page = await getRunbookTrialRecords(runbookId, { trial_id: trialId, ...filters, cursor });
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
      const failure = runbookFailure(err, 'More cases could not be read right now.');
      if (failure.code === 'runbook_trial_cursor_invalid') {
        // The cursor belongs to other filters or an earlier read: start from the first page.
        pagedRef.current = false;
        setReloadTick((t) => t + 1);
        return;
      }
      setError(failure.message);
      setState('ready');
    }
  };

  const downloadCsv = async () => {
    setCsv({ busy: true, read: 0 });
    try {
      const all: RunbookTrialRecordView[] = [];
      let next: string | null = null;
      for (let page = 0; page < 40 && all.length < CSV_MAX_ROWS; page += 1) {
        const got = await getRunbookTrialRecords(runbookId, { trial_id: trialId, ...filters, ...(next ? { cursor: next } : {}) });
        all.push(...got.records);
        setCsv({ busy: true, read: all.length });
        next = got.next_cursor;
        if (!next) break;
      }
      downloadText(exportFileName('runbook-trial', title, 'csv'), EXPORT_MIME.csv, recordsCsv(all.slice(0, CSV_MAX_ROWS), costWithheld));
    } catch (err) {
      setError(runbookFailure(err, 'The cases could not be read for the download.').message);
    } finally {
      setCsv(null);
    }
  };

  // ---- filter choices (from the telemetry; plain text) ---------------------------------- //
  const sourceLabels = new Map((telemetry?.breakdowns.source ?? []).map((r) => [r.key, r.label] as const));
  const choices = (key: 'rule' | 'severity' | 'source' | 'entity_kind') =>
    (telemetry?.breakdowns[key] ?? []).map((r) => ({
      value: r.key,
      label: key === 'severity' ? severityWord(r.key) : key === 'entity_kind' ? entityWord(r.key) : r.key === 'not_recorded' ? 'Not recorded' : r.label || r.key,
    }));
  const dayChoices = dayFilterChoices(telemetry?.days ?? []);

  const set = (key: keyof TrialCaseFilters, value: string | null) => {
    const next: TrialCaseFilters = { ...filters };
    if (value == null || value === '' || value === 'any') delete next[key];
    else (next as Record<string, unknown>)[key] = key === 'tier' ? Number(value) : value;
    setFilters(next);
  };
  const ANY = 'any';
  const selectFilter = (
    id: keyof TrialCaseFilters,
    label: string,
    options: Array<{ value: string; label: string }>,
  ): FilterBarFilter | null => {
    if (!options.length) return null;
    const current = filters[id];
    return {
      id: String(id),
      label,
      active: current != null,
      control: ({ placement }) => (
        <Select value={current != null ? String(current) : ANY} onValueChange={(v) => set(id, v)}>
          <SelectTrigger aria-label={label} className={placement === 'bar' ? 'h-9 w-44' : 'h-9 w-full'}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{`Any ${label.toLowerCase()}`}</SelectItem>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ),
    };
  };
  const actionOptions = (['close', 'escalate', 'person'] as const).map((a) => ({ value: a, label: ACTION_SHORT[a] }));
  const barFilters = [
    selectFilter('rule', 'Rule', choices('rule')),
    selectFilter('disagreement', 'Disagreement', [
      { value: 'true', label: 'The two disagreed' },
      { value: 'false', label: 'The two agreed' },
    ]),
    selectFilter('people', 'People', Object.entries(PEOPLE_LABEL).map(([value, label]) => ({ value, label }))),
    selectFilter('day', 'Day', dayChoices),
    selectFilter('severity', 'Severity', choices('severity')),
    selectFilter('source_id', 'Source', choices('source')),
    selectFilter('entity_kind', 'Entity kind', choices('entity_kind')),
    selectFilter('tier', 'Match tier', ['3', '2', '1', '0'].map((v) => ({ value: v, label: TIER_LABEL[v] }))),
    selectFilter('incumbent', 'Guidance', (['none', 'earlier_version', 'other_runbook'] as const).map((v) => ({ value: v, label: INCUMBENT_LABEL[v] }))),
    selectFilter('normal_action', 'Normal action', actionOptions),
    selectFilter('trial_action', 'Trial action', actionOptions),
    selectFilter('verdict_cell', 'Verdicts', VERDICT_KEYS.flatMap((n) => VERDICT_KEYS.map((t) => ({ value: `${n}:${t}`, label: `${verdictWord(n)} and ${verdictWord(t)}` })))),
    selectFilter('excluded', 'Excluded', [
      { value: 'false', label: 'In the comparison' },
      { value: 'true', label: 'Left out' },
      ...Object.entries(EXCLUSION_LABEL).map(([value, label]) => ({ value, label: `Left out: ${label}` })),
    ]),
  ].filter((f): f is FilterBarFilter => !!f);
  const chips: FilterChip[] = (Object.keys(filters) as Array<keyof TrialCaseFilters>)
    .filter((key) => key !== 'sort' && filters[key] != null)
    .map((key) => ({ id: String(key), label: filterChipLabel(key, String(filters[key]), sourceLabels), onRemove: () => set(key, null) }));
  const anyFilter = chips.length > 0;

  const columns: DataTableColumn<RunbookTrialRecordView>[] = [
    {
      id: 'case',
      header: 'Case',
      width: '8.5rem',
      cell: (r) => <TrialCaseLink caseId={r.case_id} label={r.case_number} />,
      text: (r) => r.case_number || r.case_id,
    },
    { id: 'day', header: 'Day', width: '8rem', kind: 'time', cell: (r) => <span className="whitespace-nowrap">{recordDayText(r)}</span>, text: recordDayText },
    {
      id: 'rule',
      header: 'Rule',
      minWidth: '9rem',
      cell: (r) => <span className="font-mono text-xs">{r.rule || 'No rule recorded'}</span>,
      text: (r) => r.rule,
    },
    { id: 'tier', header: 'Match tier', width: '7.5rem', cell: (r) => tierText(r), text: tierText },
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
    { id: 'people', header: 'People', width: '8rem', wrap: true, cell: (r) => peopleText(r), text: peopleText },
    {
      id: 'review',
      header: 'Review',
      width: '6.5rem',
      cell: (r) => (r.review_requested ? 'Asked' : <span className="text-muted-foreground">{reviewText(r)}</span>),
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
            cell: (r: RunbookTrialRecordView) => (r.with_trial.hidden ? '' : money(r.with_trial.cost_usd ?? null)),
          },
        ]),
  ];

  const sort = filters.sort ?? 'newest';
  const matchCount = filteredTotal ?? total;

  return (
    <Panel
      as="section"
      title="Recorded cases"
      caption="The sampled cases the trial stored. Cases the same by construction are counted, never stored."
      count={state === 'loading' ? undefined : total}
      padding="none"
      data-trial-records=""
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select value={sort} onValueChange={(v) => set('sort', v === 'newest' ? null : v)}>
            <SelectTrigger aria-label="Sort" className="h-8 w-32" data-trial-sort="">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SORT_LABEL) as Array<keyof typeof SORT_LABEL>).map((key) => (
                <SelectItem key={key} value={key}>
                  {SORT_LABEL[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void downloadCsv()}
            aria-busy={csv?.busy || undefined}
            disabled={!!csv?.busy || matchCount === 0}
            data-trial-csv=""
          >
            <Download aria-hidden />
            Download CSV
          </Button>
        </div>
      }
    >
      <div className="space-y-2 px-4 pb-3 xl:px-5 3xl:px-6">
        <p className="text-xs text-muted-foreground" data-trial-cases-legend="">
          Hidden: both answers stay hidden until the case is classified, or closed with no review pending. Review: Asked, Not asked, or
          Hidden.
        </p>
        {barFilters.length ? (
          <FilterBar aria-label="Case filters" filters={barFilters} chips={chips} onClearAll={anyFilter ? () => setFilters(filters.sort ? { sort: filters.sort } : {}) : undefined} />
        ) : null}
        {state !== 'loading' ? (
          <p className="text-sm text-foreground" role="status" data-trial-match-count="">
            {`${plural(matchCount, 'case')} ${matchCount === 1 ? 'matches' : 'match'}.`}
            {hasAnswerFilter(filters) && hiddenByBlinding > 0 ? (
              <span className="text-muted-foreground" data-trial-hidden-by-blinding="">
                {' '}
                <TrialFigure explanation={explainHiddenByBlinding(hiddenByBlinding)}>{plural(hiddenByBlinding, 'case')}</TrialFigure>
                {` matching the other filters ${hiddenByBlinding === 1 ? 'is' : 'are'} hidden while open or in review, so this filter cannot consider them.`}
              </span>
            ) : null}
          </p>
        ) : null}
        {csv?.busy ? (
          <p className="text-xs text-muted-foreground" role="status">{`Reading the cases for the download: ${csv.read.toLocaleString()} so far.`}</p>
        ) : null}
        {error ? (
          <p className="text-sm text-critical-text" role="status">
            {error}
          </p>
        ) : null}
      </div>
      {isPhone ? (
        <ul className="divide-y divide-border/70" aria-label="Recorded cases of the trial" data-trial-cases-cards="">
          {state === 'loading' && !rows.length ? (
            <li className="px-4 py-6 text-sm text-muted-foreground">Reading the recorded cases.</li>
          ) : rows.length ? (
            rows.map((r) => (
              <li key={r.record_id} className="space-y-1 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <TrialCaseLink caseId={r.case_id} label={r.case_number} />
                  <span className="text-xs text-muted-foreground">{recordDayText(r)}</span>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">{r.rule || 'No rule recorded'}</p>
                <p className="text-sm text-foreground">{`Normal: ${armText(r.normal, r, 'normal')}`}</p>
                <p className="text-sm text-foreground">{`Trial: ${armText(r.with_trial, r, 'trial')}`}</p>
                <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => setSelected(r)}>
                  {`Compare ${r.case_number || 'the case'}`}
                </Button>
              </li>
            ))
          ) : (
            <li className="px-4 py-6 text-sm text-muted-foreground">
              {anyFilter ? 'No sampled case matches these filters.' : 'No case has been sampled yet.'}
            </li>
          )}
        </ul>
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(r) => r.record_id}
          getRowLabel={(r) => r.case_number || r.case_id}
          getRowActionLabel={(r) => `Compare the two investigations of ${r.case_number || r.case_id}`}
          onRowClick={(r) => setSelected(r)}
          surface="panel"
          stickyFirstColumn
          loading={state === 'loading' && !rows.length}
          ariaLabel="Recorded cases of the trial"
          emptyState={
            state === 'ready' ? (
              <p className="px-4 py-6 text-sm text-muted-foreground xl:px-5 3xl:px-6">
                {anyFilter ? 'No sampled case matches these filters.' : 'No case has been sampled yet.'}
              </p>
            ) : undefined
          }
        />
      )}
      {cursor ? (
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-muted-foreground xl:px-5 3xl:px-6">
          <span>
            Showing {rows.length.toLocaleString()} of {matchCount.toLocaleString()}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => void more()} aria-busy={state === 'more' || undefined}>
            Show more
          </Button>
        </div>
      ) : null}
      <CaseInspector record={selected} onOpenChange={(open) => (open ? undefined : setSelected(null))} costWithheld={costWithheld} />
    </Panel>
  );
}
