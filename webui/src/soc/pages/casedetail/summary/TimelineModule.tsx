/**
 * The Summary's "Timeline" module (Round 17): the case's story in at most five rows, oldest
 * first. The first event and the case opening lead, then the case's history in append order
 * in the History's own words (`summaryTimeline`): consecutive events that arrived fold into
 * one row, the newest thing a person did always shows (with "The AI investigation then
 * replaced the close." when a run replaced their close), and "{n} more in Activity" says
 * what was folded, where it was folded. A case that spans days shows each day's date on
 * its first row. "Times in UTC" sits quietly at the module's foot (the list's name says it
 * too).
 *
 * Each row carries an icon tag for who produced it: the source, the code (decisions are the
 * code's, #3, whatever ran before them) or a person. "How this case was built" opens the
 * six-stage story beside the case; "All activity" opens the Activity tab (Alt+5).
 *
 * SECURITY (#9): a person's name is UNTRUSTED, rendered as a text node; titles are Console
 * words. Read only (#3).
 */
import * as React from 'react';

import type { Case } from '@/lib/types';
import { cn } from '@/lib/cn';

import { ProvenanceTag } from '@/soc/components/ProvenanceTag';

import { summaryTimeline, utcClock, utcDay, type TimelineRow } from './model';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/** Whether the Timeline module has something to show. */
export function hasTimeline(c: Case): boolean {
  return summaryTimeline(c).rows.length > 0;
}


export interface TimelineModuleProps {
  c: Case;
  /** Open the Activity tab (Alt+5). */
  onOpenActivity?: () => void;
  /** Open "How this case was built" beside the case; the opener gets focus back. */
  onOpenBuildStory?: (opener: HTMLElement | null) => void;
  className?: string;
}

/** The row grid: the time column widens when a date shows on a day's first row. */
function rowCols(multiDay: boolean): string {
  return multiDay ? 'grid-cols-[4.5rem_0.75rem_minmax(0,1fr)]' : 'grid-cols-[2.75rem_0.75rem_minmax(0,1fr)]';
}

function Row({ row, showDate, multiDay }: { row: TimelineRow; showDate: boolean; multiDay: boolean }) {
  const iso = row.ms !== null ? new Date(row.ms).toISOString() : undefined;
  return (
    <li
      className={cn('grid items-baseline gap-x-2.5', rowCols(multiDay))}
      data-timeline-row={row.key}
      data-kind={row.kind}
    >
      <time dateTime={iso} className="text-xs tabular-nums text-muted-foreground" data-summary-value="time">
        {row.ms !== null ? (
          <>
            {showDate ? <span className="block text-2xs">{utcDay(row.ms)}</span> : multiDay ? <span className="sr-only">{utcDay(row.ms)} </span> : null}
            {utcClock(row.ms)}
          </>
        ) : null}
      </time>
      <ProvenanceTag kind={row.kind} variant="icon" className="translate-y-0.5" />
      <p className="min-w-0 text-sm text-foreground">
        {/* Events that arrived: the title carries their raw count. */}
        <span data-summary-value={row.key.endsWith('-attach') ? 'count' : undefined}>{row.title}</span>
        {row.who ? (
          <>
            <span className="text-muted-foreground"> by </span>
            {/* UNTRUSTED name: plain text. */}
            {row.who}
          </>
        ) : null}
        {row.note ? (
          <span className="block text-xs text-muted-foreground" data-testid="summary-timeline-note">
            {row.note}
          </span>
        ) : null}
      </p>
    </li>
  );
}

export function TimelineModule({ c, onOpenActivity, onOpenBuildStory, className }: TimelineModuleProps) {
  const { rows, folds, multiDay } = summaryTimeline(c);
  let lastDay: string | null = null;
  const items: React.ReactNode[] = [];
  const foldRow = (count: number, at: number) => (
    <li key={`more-${at}`} className={cn('grid gap-x-2.5', rowCols(multiDay))} data-testid="summary-timeline-more">
      <span aria-hidden />
      <span aria-hidden />
      {onOpenActivity ? (
        <button type="button" onClick={onOpenActivity} className={cn(QUIET_LINK, 'justify-self-start')}>
          <span data-summary-value="count">{count.toLocaleString()} more in Activity</span>
        </button>
      ) : (
        <span className="text-sm text-muted-foreground" data-summary-value="count">
          {count.toLocaleString()} more in Activity
        </span>
      )}
    </li>
  );
  rows.forEach((row, i) => {
    // Each run of folded rows sits where it happened, so the list stays oldest first.
    for (const fold of folds) if (fold.after === i) items.push(foldRow(fold.count, i));
    const day = row.ms !== null ? utcDay(row.ms) : null;
    const showDate = multiDay && day !== null && day !== lastDay;
    if (day !== null) lastDay = day;
    items.push(<Row key={row.key} row={row} showDate={showDate} multiDay={multiDay} />);
  });

  return (
    <SummaryModule
      id="timeline"
      title="Timeline"
      link={
        <SummaryLink onClick={onOpenActivity} shortcut="Alt+5" testId="summary-link-activity">
          All activity
        </SummaryLink>
      }
      className={className}
    >
      <ol className="space-y-2.5" aria-label="Case timeline, oldest first, times in UTC" data-testid="summary-timeline-rows">
        {items}
      </ol>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-4">
        {onOpenBuildStory ? (
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="summary-build-story"
            onClick={(event) => onOpenBuildStory(event.currentTarget)}
            className={QUIET_LINK}
          >
            How this case was built
          </button>
        ) : null}
        {/* The time zone of the time column, said once and quietly. */}
        <p className="ml-auto text-xs text-muted-foreground" aria-hidden data-testid="summary-timeline-zone">
          Times in UTC
        </p>
      </div>
    </SummaryModule>
  );
}

export default TimelineModule;
