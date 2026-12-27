/**
 * Round 19 (EVT SPEC 5.13): the event table as a list at phone width (390px). Line one:
 * the time, the level and the source's short name; line two: the message, two lines at
 * most. Each item is one button that opens the event. Values are text (#9). An alert carries
 * the one alert glyph after its level (Round 20, LOGS SPEC 6.3).
 */
import { PANEL_PADDING_X } from '@/design-system';
import { cn } from '@/lib/cn';
import { isAlertRow } from '@/lib/record-kind';
import type { LogExploreRow } from '@/lib/types-logs';

import { useTimeFormat } from '@/soc/appearance';

import { shortSourceName, shownRule } from './event-columns';
import { eventRowKey } from './EventTable';
import { LogLevelBadge } from './LogLevelBadge';
import { RecordKindGlyph } from './RecordKindGlyph';
import { useSourceNames } from './source-types';

export interface EventPhoneListProps {
  rows: readonly LogExploreRow[];
  caption: string;
  onOpenEvent: (row: LogExploreRow, index: number) => void;
  scaleMaxBySource?: Readonly<Record<string, number>>;
  emptyText?: string;
  /**
   * Inside a panel (Round 21 UIG2-D15): no edge, radius or fill of its own, a hairline above
   * the first row, and rows on the panel's inset.
   */
  flush?: boolean;
}

export function EventPhoneList({ rows, caption, onOpenEvent, scaleMaxBySource, emptyText = 'No events to show.', flush = false }: EventPhoneListProps) {
  const time = useTimeFormat();
  const names = useSourceNames();
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul
      aria-label={caption}
      className={cn('divide-y divide-border/70', flush ? 'border-t border-border/70' : 'rounded-md border border-border bg-card')}
      data-testid="event-phone-list"
    >
      {rows.map((row, index) => {
        const source = row.source_name || names[row.source_id] || row.source_id;
        return (
          <li key={eventRowKey(row, index)} data-testid="event-row" data-tour="logs.event-row">
            <button
              type="button"
              onClick={() => onOpenEvent(row, index)}
              aria-label={`Open event at ${time.clock(row.ts_ms || row.ts, { seconds: true })} from ${source}`}
              className={cn(
                'flex w-full min-w-0 flex-col gap-0.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                flush ? PANEL_PADDING_X : 'px-3',
              )}
            >
              <span className="flex min-w-0 items-center gap-2 text-xs">
                <span className="font-mono tabular-nums text-foreground">{time.clock(row.ts_ms || row.ts, { seconds: true })}</span>
                <LogLevelBadge level={row.level} severity={row.severity} scaleMax={scaleMaxBySource?.[row.source_id] ?? row.scale_max ?? 100} />
                {isAlertRow(row) ? (
                  <span className="inline-flex shrink-0 text-foreground" data-testid="event-alert-glyph">
                    <RecordKindGlyph kind="alert" />
                    <span className="sr-only">, alert</span>
                  </span>
                ) : null}
                <span className="min-w-0 truncate text-muted-foreground">{shortSourceName(source)}</span>
              </span>
              <span className="line-clamp-2 text-xs text-foreground/90 [overflow-wrap:anywhere]">{row.message || shownRule(row)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default EventPhoneList;
