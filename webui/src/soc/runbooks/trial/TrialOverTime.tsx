/**
 * Over time (Round 19 TRIAL, SPEC §5.2): the trial day by day. Cases per day (matched, sampled
 * and paired; a gap where the day left the 120-day ring or no record exists), the paired test
 * over time from each day's stored snapshot (a gap on a day with no computation), and the
 * days the reading changed.
 *
 * Days are operator days (the day the case caps use); the spend cap counts the UTC day. No
 * spend by day and no disagreement on an open case by day: either could tell an open case's
 * answer. Every point explains itself in the table form; values render as text (#9).
 */
import { Panel, PANEL_GAP } from '@/design-system';
import { cn } from '@/lib/cn';
import type { RunbookTrialReading, RunbookTrialTelemetry } from '@/lib/types-runbooks';
import { categorical } from '@/soc/components/palette';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { formatCalendarDay } from '../shared/dates';
import { explainDayPoint, explainReadingChange, explainTestOverTime } from './explain-telemetry';
import { ARM_COLOUR, ChartPanel, TrialDayLines } from './TrialCharts';
import { TrialFigure } from './parts';
import { DAY_HIDDEN_TEXT, READING_LABEL } from './text';

/** An operator day (`YYYY-MM-DD`) as "25 Nov" (the year only when not this year), the date it names. */
export function dayLabel(day: string): string {
  return formatCalendarDay(day, { year: 'auto' });
}

/** The caption of the day series, naming the zone the days are in (an older server sends none: UTC). */
export function overTimeCaption(zone: string | null | undefined): string {
  return `Days in ${zone || 'UTC'}, the day the case caps use; the spend cap counts the UTC day.`;
}

/** The days the reading changed, oldest first. */
export function readingChanges(t: RunbookTrialTelemetry): Array<{ day: string; reading: RunbookTrialReading; paired: number }> {
  const out: Array<{ day: string; reading: RunbookTrialReading; paired: number }> = [];
  let last: RunbookTrialReading | null = null;
  for (const d of t.days) {
    if (d.reading == null) continue;
    if (d.reading !== last) out.push({ day: d.day, reading: d.reading, paired: d.reading_paired ?? 0 });
    last = d.reading;
  }
  return out;
}

export function TrialOverTime({ t }: { t: RunbookTrialTelemetry }) {
  const days = t.days;
  const caption = overTimeCaption(t.day_zone);
  if (!days.length) {
    return (
      <Panel as="section" title="Over time" caption={caption} data-trial-over-time="">
        <p className="text-sm text-muted-foreground">No day recorded yet.</p>
      </Panel>
    );
  }
  const perDay = days.map((d) => ({
    x: dayLabel(d.day),
    matched: d.in_ring ? d.population : null,
    sampled: d.in_ring ? d.sampled : null,
    paired: d.recorded > 0 || d.in_ring ? d.paired : null,
  }));
  const tests = days.map((d) => ({ x: dayLabel(d.day), b: d.b, c: d.c }));
  const changes = readingChanges(t);
  const notes = (
    <div className="space-y-0.5 text-xs text-muted-foreground">
      {t.days_truncated ? <p>Showing the last 90 days.</p> : null}
      <p>{DAY_HIDDEN_TEXT}</p>
    </div>
  );
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-over-time="">
      <ChartPanel
        title="Cases per day"
        caption={caption}
        testId="per-day"
        chart={
          <TrialDayLines
            data={perDay}
            series={[
              { key: 'matched', label: 'Matched', colour: categorical(0) },
              { key: 'sampled', label: 'Sampled', colour: categorical(1) },
              { key: 'paired', label: 'Paired', colour: categorical(2) },
            ]}
            height={220}
            ariaLabel={`Matched, sampled and paired cases on each of ${days.length.toLocaleString()} days`}
          />
        }
        table={
          <Table aria-label="Cases per day" scrollLabel="Cases per day, scrolls sideways">
            <TableHeader>
              <TableRow>
                <TableHead density="compact">Day</TableHead>
                <TableHead density="compact" className="text-right">
                  Matched
                </TableHead>
                <TableHead density="compact" className="text-right">
                  Sampled
                </TableHead>
                <TableHead density="compact" className="text-right">
                  Paired
                </TableHead>
                <TableHead density="compact" className="text-right">
                  Hidden
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days].reverse().map((d) => {
                const e = explainDayPoint(d, dayLabel(d.day));
                const cell = (v: number | null) => (
                  <TableCell density="compact" className="text-right tabular-nums">
                    <TrialFigure explanation={e}>{v == null ? 'Not recorded' : v.toLocaleString()}</TrialFigure>
                  </TableCell>
                );
                return (
                  <TableRow key={d.day} data-trial-day={d.day}>
                    <TableCell density="compact">{dayLabel(d.day)}</TableCell>
                    {cell(d.in_ring ? d.population : null)}
                    {cell(d.in_ring ? d.sampled : null)}
                    {cell(d.paired)}
                    {cell(d.blinded)}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        }
        footer={notes}
      />
      <ChartPanel
        title="Paired test over time"
        caption="Classified disagreements each investigation was right on, as computed that day"
        testId="test-over-time"
        empty={days.some((d) => d.b != null) ? null : 'No day has a stored reading yet.'}
        chart={
          <TrialDayLines
            data={tests}
            series={[
              { key: 'b', label: 'Normal right', colour: ARM_COLOUR.normal() },
              { key: 'c', label: 'Trial right', colour: ARM_COLOUR.trial() },
            ]}
            height={200}
            curve="stepAfter"
            ariaLabel="Cumulative right calls on classified disagreements, the normal investigation and the trial, by day"
          />
        }
        table={
          <Table aria-label="Paired test by day">
            <TableHeader>
              <TableRow>
                <TableHead density="compact">Day</TableHead>
                <TableHead density="compact" className="text-right">
                  Normal right
                </TableHead>
                <TableHead density="compact" className="text-right">
                  Trial right
                </TableHead>
                <TableHead density="compact">Reading</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days]
                .reverse()
                .filter((d) => d.b != null)
                .map((d) => {
                  const e = explainTestOverTime(d, dayLabel(d.day));
                  return (
                    <TableRow key={d.day}>
                      <TableCell density="compact">{dayLabel(d.day)}</TableCell>
                      <TableCell density="compact" className="text-right tabular-nums">
                        <TrialFigure explanation={e}>{(d.b ?? 0).toLocaleString()}</TrialFigure>
                      </TableCell>
                      <TableCell density="compact" className="text-right tabular-nums">
                        <TrialFigure explanation={e}>{(d.c ?? 0).toLocaleString()}</TrialFigure>
                      </TableCell>
                      <TableCell density="compact">{d.reading ? READING_LABEL[d.reading] : 'Not computed'}</TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        }
      />
      <Panel as="section" title="Reading by day" caption="The days the reading changed" data-trial-reading-by-day="">
        {changes.length ? (
          <ol className="space-y-1 text-sm">
            {changes.map((c) => (
              <li key={c.day} className="text-foreground">
                <TrialFigure explanation={explainReadingChange(dayLabel(c.day), c.reading, c.paired)}>
                  {`${dayLabel(c.day)}: ${READING_LABEL[c.reading]} (${c.paired.toLocaleString()} paired)`}
                </TrialFigure>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">No day has a stored reading yet.</p>
        )}
      </Panel>
    </div>
  );
}

export default TrialOverTime;
