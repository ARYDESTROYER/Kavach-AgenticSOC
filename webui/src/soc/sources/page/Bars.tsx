/**
 * Round 19 SRC (sources SPEC 5.2 Overview): a small hand-built column chart for the source
 * page (volume per hour or day with the usual band, polls per hour, cases per day). CSS
 * columns on tokens, so it reads in both themes, never shifts layout (a fixed height) and
 * costs no chart library in this chunk. The numbers are also a screen reader table.
 * The usual band is drawn at 16% of `--chart-1`; stacked alerts and events use
 * `--chart-1` and `--chart-2` and are named in a legend (never colour alone).
 */
import * as React from 'react';

import { cn } from '@/lib/cn';

export interface BarItem {
  key: string;
  /** The column's label for the table and the tooltip ("13 Dec, 14:00 UTC"). */
  label: string;
  value: number;
  /** The usual range of this column, when known. */
  band?: [number, number] | null;
  /** Stacked parts (alerts at the bottom, events above), when the split is known. */
  stack?: { alerts: number; events: number } | null;
  /** A failure part (polls), drawn on top in the critical ink. */
  failed?: number;
}

export interface BarsProps {
  caption: string;
  items: BarItem[];
  /** The value column's header in the table ("Events"). */
  valueLabel: string;
  /** Text under the left and right ends of the axis. */
  axisStart?: string;
  axisEnd?: string;
  /** A line under the axis (the zone, the band legend). */
  note?: React.ReactNode;
  height?: number;
  className?: string;
}

export function Bars({ caption, items, valueLabel, axisStart, axisEnd, note, height = 112, className }: BarsProps) {
  const max = Math.max(1, ...items.map((i) => Math.max(i.value, i.band?.[1] ?? 0)));
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const stacked = items.some((i) => i.stack);
  return (
    <figure className={cn('space-y-1.5', className)}>
      <div className="relative flex items-end gap-px border-b border-border" style={{ height }} aria-hidden="true">
        {items.map((item) => (
          <div key={item.key} className="relative flex h-full min-w-0 flex-1 items-end" title={`${item.label}: ${item.value.toLocaleString('en-GB')}`}>
            {item.band ? (
              <div
                className="absolute inset-x-0 rounded-sm bg-chart-1/15"
                style={{ bottom: pct(item.band[0]), height: `calc(${pct(item.band[1])} - ${pct(item.band[0])})`, minHeight: 2 }}
              />
            ) : null}
            {item.stack ? (
              <div className="relative flex w-full flex-col justify-end" style={{ height: pct(item.value) }}>
                <div className="w-full bg-chart-2" style={{ height: item.value ? `${(item.stack.events / item.value) * 100}%` : 0 }} />
                <div className="w-full rounded-b-[1px] bg-chart-1" style={{ height: item.value ? `${(item.stack.alerts / item.value) * 100}%` : 0 }} />
              </div>
            ) : (
              <div className="relative flex w-full flex-col justify-end rounded-t-[2px]" style={{ height: pct(item.value), minHeight: item.value > 0 ? 2 : 0 }}>
                {item.failed ? (
                  <div className="w-full rounded-t-[2px] bg-critical" style={{ height: item.value ? `${(item.failed / item.value) * 100}%` : 0 }} />
                ) : null}
                <div className={cn('w-full flex-1 bg-chart-1', !item.failed && 'rounded-t-[2px]')} />
              </div>
            )}
          </div>
        ))}
      </div>
      {axisStart || axisEnd ? (
        <div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
          <span>{axisStart}</span>
          <span>{axisEnd}</span>
        </div>
      ) : null}
      {note ? <figcaption className="text-xs text-muted-foreground">{note}</figcaption> : null}
      {stacked ? (
        <p className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-hidden="true">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm bg-chart-1" /> Alerts
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm bg-chart-2" /> Events
          </span>
        </p>
      ) : null}
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">{valueLabel}</th>
            {items.some((i) => i.band) ? <th scope="col">Usual range</th> : null}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.key}>
              <td>{i.label}</td>
              <td>{i.value.toLocaleString('en-GB')}</td>
              {items.some((x) => x.band) ? <td>{i.band ? `${i.band[0]} to ${i.band[1]}` : 'not shown'}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export default Bars;
