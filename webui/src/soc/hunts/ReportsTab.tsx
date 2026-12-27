/**
 * The Reports tab (Round 20, HUNT SPEC 6.2): a day list on the left (newest first, 90 days,
 * the zone named once in its header), the selected report on the right. Each day row: the
 * reviewed date with its weekday, an outcome mark (Succeeded, Partial, Failed, Missed,
 * Running), a separate "Manual" mark on a manual run, and its leads and new leads. Missed days
 * come from the schedule's day ring (the review did not run, so there is no report). On a
 * phone the day list is a select above the report.
 *
 * The selected report is the route's `run` (`#/hunts?run=<run_id>`), else the newest report.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { PANEL_PADDING_X, Panel } from '@/design-system';
import type { HuntDayRecord, HuntReportSummary, HuntScheduleState } from '@/lib/types-hunts';
import { useTimeFormat } from '@/soc/appearance';
import { EmptyState } from '@/soc/components/EmptyState';
import { useNavigateOptional } from '@/soc/router';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { Mark } from './parts';
import { ReportView } from './ReportView';
import {
  NEVER_RUN,
  REPORT_MARK_TONE,
  REPORT_MARK_WORDS,
  missedLine,
  plural,
  reviewDay,
  scheduleZone,
  shortWeekday,
  type ReportMark,
} from './text';
import type { HuntLeadFrame } from './useHunts';

/** A row of the day list: a report, or a day the review missed. */
export type DayRow =
  | { kind: 'report'; key: string; date: string; mark: ReportMark; report: HuntReportSummary }
  | { kind: 'missed'; key: string; date: string; mark: 'missed'; day: HuntDayRecord };

/** The day list: every report (newest first) and the missed days that have no report. */
export function dayRows(reports: readonly HuntReportSummary[], days: readonly HuntDayRecord[] = []): DayRow[] {
  const rows: DayRow[] = reports.map((r) => ({ kind: 'report', key: r.run_id, date: r.reviewed_date, mark: r.state as ReportMark, report: r }));
  const covered = new Set(reports.filter((r) => r.kind !== 'manual').map((r) => r.reviewed_date));
  for (const d of days) {
    if (d.state === 'missed' && !covered.has(d.reviewed_date)) {
      rows.push({ kind: 'missed', key: `missed-${d.fire_date}`, date: d.reviewed_date, mark: 'missed', day: d });
    }
  }
  return rows.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

function rowCounts(row: DayRow): string {
  if (row.kind === 'missed') return 'Did not run';
  if (row.report.state === 'running') return 'Running';
  return `${plural(row.report.leads ?? 0, 'lead')}, ${row.report.new_leads ?? 0} new`;
}

export interface ReportsTabProps {
  schedule: HuntScheduleState | null;
  reports: HuntReportSummary[];
  runId?: string;
  /** A lead key to bring into view in the report. */
  leadKey?: string;
  canReadSources: boolean;
  canManage: boolean;
  demo: boolean;
  phone: boolean;
  library?: Record<string, string>;
  leadFrame: HuntLeadFrame | null;
  runFrame: { run_id: string; seq: number } | null;
}

export function ReportsTab({ schedule, reports, runId, leadKey, canReadSources, canManage, demo, phone, library, leadFrame, runFrame }: ReportsTabProps) {
  const navigate = useNavigateOptional();
  const t = useTimeFormat();
  const rows = React.useMemo(() => dayRows(reports, schedule?.days ?? []), [reports, schedule?.days]);
  const zone = reports[0]?.zone ?? scheduleZone(schedule);
  // A linked run (Jobs, the Inbox, the Standup, the audit log) opens that run, also when the day
  // list does not hold it: its report shows, or "This report is no longer kept", never another.
  const selectedRun = runId || reports[0]?.run_id;
  const [missedKey, setMissedKey] = React.useState<string | null>(null);
  const missed = missedKey ? rows.find((r) => r.key === missedKey && r.kind === 'missed') : undefined;

  if (!rows.length) {
    const neverOn = !schedule?.enabled_at && schedule?.state !== 'on';
    return (
      <EmptyState
        state="first-use"
        title={neverOn ? NEVER_RUN.title : 'No reports yet'}
        description={neverOn ? NEVER_RUN.body : 'The first report appears here when the review has run.'}
        action={
          neverOn ? (
            canManage && !demo ? (
              // The title row holds the page's one primary action; this one repeats it quietly.
              <Button type="button" variant="outline" onClick={() => navigate('hunts', { tab: 'schedule' })}>
                {NEVER_RUN.action}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">{NEVER_RUN.ask}</p>
            )
          ) : undefined
        }
        data-testid="hunts-empty"
      />
    );
  }

  const choose = (row: DayRow) => {
    if (row.kind === 'missed') {
      setMissedKey(row.key);
      return;
    }
    setMissedKey(null);
    navigate('hunts', { run: row.report.run_id });
  };
  const activeKey = missed ? missed.key : selectedRun;

  const list = phone ? (
    // Round 21 (TOUR S19): the hunts tour's days step points here on a phone.
    <div className="space-y-1" data-tour="hunt.days">
      <label htmlFor="hunt-day-select" className="text-xs text-muted-foreground">
        {`Report (dates in ${zone})`}
      </label>
      <Select
        value={activeKey ?? ''}
        onValueChange={(key) => {
          const row = rows.find((r) => r.key === key);
          if (row) choose(row);
        }}
      >
        <SelectTrigger id="hunt-day-select" className="w-full">
          <SelectValue placeholder="Choose a report" />
        </SelectTrigger>
        <SelectContent>
          {rows.map((row) => (
            <SelectItem key={row.key} value={row.key}>
              {`${shortWeekday(row.date)} ${reviewDay(row.date)}, ${REPORT_MARK_WORDS[row.mark]}${row.kind === 'report' && row.report.kind === 'manual' ? ', manual' : ''}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  ) : (
    // A panel (Round 21 UIG2-D14), titled by what the list is; the zone is its caption, named
    // once. Its title is an h2, a sibling of the report's own h2 beside it (an h3 straight
    // under the page's h1 would skip a level). Rows are divided by hairlines and each carries
    // a 2px start rule, transparent but for the selected one, so selecting shifts nothing and
    // forced colours keep the mark.
    <Panel
      as="div"
      padding="none"
      title="By day"
      level={2}
      caption={`dates in ${zone}`}
      className="self-start lg:sticky lg:top-4"
      data-testid="hunt-day-panel"
      data-tour="hunt.days"
    >
      <nav aria-label="Reports by day" data-testid="hunt-day-list">
        <ul className="max-h-[70vh] divide-y divide-border/70 overflow-y-auto">
          {rows.map((row) => {
            const active = row.key === activeKey;
            return (
              <li key={row.key}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => choose(row)}
                  className={cn(
                    'flex w-full flex-col gap-0.5 border-l-2 border-transparent py-2 text-left text-sm hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    PANEL_PADDING_X,
                    // A forced palette draws the reserved transparent rule in CanvasText on
                    // every row: Canvas hides it, and the selected row's rule is Highlight.
                    active
                      ? 'border-l-primary bg-muted forced-colors:border-l-[Highlight]'
                      : 'forced-colors:border-l-[Canvas]',
                  )}
                  data-testid="hunt-day-row"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {shortWeekday(row.date)} {reviewDay(row.date)}
                    </span>
                    {row.kind === 'report' && row.report.kind === 'manual' ? (
                      <Badge variant="outline" size="sm">
                        Manual
                      </Badge>
                    ) : null}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <Mark tone={REPORT_MARK_TONE[row.mark]} className="text-xs">
                      {REPORT_MARK_WORDS[row.mark]}
                    </Mark>
                    <span className="text-xs tabular-nums text-muted-foreground">{rowCounts(row)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </Panel>
  );

  return (
    <div className={cn('grid gap-4', phone ? 'grid-cols-1' : 'grid-cols-[15rem_minmax(0,1fr)]')}>
      {list}
      <div className="min-w-0">
        {missed && missed.kind === 'missed' ? (
          <EmptyState
            state="no-data"
            title={`No report for ${reviewDay(missed.date)}`}
            description={missedLine(missed.day, missed.day.claimed_at ? t.dayTime(missed.day.claimed_at) : '')}
            data-testid="hunt-missed-day"
          />
        ) : selectedRun ? (
          <ReportView
            runId={selectedRun}
            canReadSources={canReadSources}
            demo={demo}
            phone={phone}
            suppressionDays={schedule?.plan?.suppression_default_days}
            library={library}
            leadFrame={leadFrame}
            refreshKey={runFrame && runFrame.run_id === selectedRun ? runFrame.seq : 0}
            focusLeadKey={selectedRun === runId ? leadKey : undefined}
          />
        ) : null}
      </div>
    </div>
  );
}
