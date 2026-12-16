/**
 * The phone event list (Round 20 CHATUI D34, SPEC 6.9): below a 30rem block (a phone, a
 * narrow split), a table with a `record_kind` column renders its rows as a list instead of
 * a sideways-scrolling table, each item three lines:
 *
 *   [BellRing] Alert   15 Dec 05:25:41                               Destination
 *   Outbound beacon to rare host
 *   10.20.1.23 to 198.51.100.77 · port 443 · Corporate Elastic
 *
 * line 1 the Kind cell, the time and, at its end, "Matched as" when the table has it; line
 * 2 the rule, else the message; line 3 the source and destination addresses (mono) and the
 * port, then the source's name in a fan-out table. Items are divided by hairlines; an item
 * with an event reference is a button that opens the event sheet, as a table row's View
 * event does. Columns the list does not place stay in Expand, View event and every export.
 * Every value is plain text (#9).
 */
import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import { recordKindOfCell } from '../../record-kind-words';
import { compactTimeStyle, formatUtc, formatUtcCompact } from '../format';
import type { Cell, EventRef, TableBlock } from '../schema';
import { RecordKindCell } from './RecordKind';

function at(block: TableBlock, key: string): number {
  return block.columns.findIndex((column) => column.key === key);
}

function cellText(value: Cell | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  return String(value);
}

export interface EventListProps {
  block: TableBlock;
  /** The rows to list, in order (the table's sort and kind filter applied). */
  rows: readonly number[];
  onOpenEvent: (ref: EventRef) => void;
}

export function EventList({ block, rows, onOpenEvent }: EventListProps) {
  const col = {
    ts: at(block, 'ts'),
    kind: at(block, 'record_kind'),
    matched: at(block, 'matched_as'),
    rule: at(block, 'rule'),
    message: at(block, 'message'),
    ip: at(block, 'ip'),
    dest: at(block, 'dest_ip'),
    port: at(block, 'dest_port'),
    source: at(block, 'source'),
  };
  const read = (row: number, index: number) => (index >= 0 ? cellText(block.rows[row]?.[index]) : null);
  // The table's compact time ("15 Dec 05:25:41"), the zone named on each line (no header here).
  const timeStyle = col.ts >= 0 ? compactTimeStyle(block.rows.map((r) => r[col.ts])) : null;
  const timeText = (ts: string) => (timeStyle ? `${formatUtcCompact(ts, timeStyle)} UTC` : formatUtc(ts));
  return (
    <ul className="divide-y divide-border" aria-label={block.title ?? 'Records'} data-testid="event-list">
      {rows.map((row) => {
        const kind = col.kind >= 0 ? recordKindOfCell(block.rows[row]?.[col.kind]) : null;
        const ts = read(row, col.ts);
        const matched = read(row, col.matched);
        const headline = read(row, col.rule) ?? read(row, col.message);
        const ip = read(row, col.ip);
        const dest = read(row, col.dest);
        const port = read(row, col.port);
        const source = read(row, col.source);
        const ref = block.event_refs?.[row] ?? null;
        const body = (
          <>
            <span className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground">
              {kind ? <RecordKindCell kind={kind} size="xs" /> : null}
              {ts ? <span className="whitespace-nowrap tabular-nums">{timeText(ts)}</span> : null}
              {matched ? <span className="ms-auto min-w-0 truncate">{matched}</span> : null}
            </span>
            {headline ? <span className="mt-1.5 block min-w-0 break-words text-base font-medium text-foreground">{headline}</span> : null}
            {ip || dest || port || source ? (
              <span className="mt-0.5 block min-w-0 break-words text-xs text-muted-foreground">
                {ip ? <span className="font-mono">{ip}</span> : null}
                {ip && dest ? ' to ' : null}
                {dest ? <span className="font-mono">{dest}</span> : null}
                {port ? `${ip || dest ? ' · ' : ''}port ${port}` : null}
                {source ? `${ip || dest || port ? ' · ' : ''}${source}` : null}
              </span>
            ) : null}
          </>
        );
        return (
          <li key={row} className="min-w-0">
            {ref ? (
              <button
                type="button"
                onClick={() => onOpenEvent(ref)}
                className={cn('-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-3 text-left hover:bg-hover', focusRing)}
                data-testid="event-list-item"
              >
                {body}
              </button>
            ) : (
              <div className="py-3" data-testid="event-list-item">
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
