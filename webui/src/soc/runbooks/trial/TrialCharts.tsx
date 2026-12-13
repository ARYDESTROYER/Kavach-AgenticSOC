/**
 * The trial telemetry's chart pieces (Round 19 TRIAL, SPEC §5): the two-arm histogram, the
 * agreement matrix, the interval bar, and the Panel whose chart can be read as a table.
 *
 * Built on the kit's rules: token colours through `palette.ts` in both themes (the normal
 * investigation `categorical(0)`, the trial `categorical(1)`, each named in a legend), no
 * animation (the kit's charts set none, so reduced motion needs nothing), every value as
 * plain text. Each chart Panel has a "Show as table" toggle (a button with `aria-pressed`)
 * that swaps the chart for a table of the same numbers. Lazy only: part of the telemetry chunk.
 */
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import type { Explanation } from '@/lib/explain/types';
import { categorical } from '@/soc/components/palette';
import { Button } from '@/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { TrialFigure } from './parts';
import { plural } from './text';

/** The two arms' colours and names, everywhere a chart shows both. */
export const ARM_COLOUR = { normal: () => categorical(0), trial: () => categorical(1) } as const;
export const ARM_NAME = { normal: 'Normal investigation', trial: 'Trial' } as const;

const AXIS_TICK = { fill: 'hsl(var(--muted-foreground))', fontSize: 11 } as const;

/** The legend of the two arms: a swatch beside each name (the names carry the meaning). */
export function ArmLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
      {(['normal', 'trial'] as const).map((arm) => (
        <li key={arm} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: ARM_COLOUR[arm]() }} />
          {ARM_NAME[arm]}
        </li>
      ))}
    </ul>
  );
}

/**
 * A Panel whose chart can be read as a table instead. `table` is the same numbers; the toggle
 * is a button with `aria-pressed`, so a screen reader hears which one shows.
 */
export function ChartPanel({
  title,
  caption,
  chart,
  table,
  footer,
  testId,
  empty,
}: {
  title: string;
  caption?: string;
  chart: React.ReactNode;
  table: React.ReactNode;
  footer?: React.ReactNode;
  testId: string;
  /** When set, the Panel says this instead of a chart or a table. */
  empty?: string | null;
}) {
  const [asTable, setAsTable] = React.useState(false);
  return (
    <Panel
      as="section"
      title={title}
      caption={caption}
      data-trial-chart={testId}
      actions={
        empty ? undefined : (
          <Button type="button" variant="ghost" size="sm" className="h-8" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
            Show as table
          </Button>
        )
      }
    >
      {empty ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="space-y-3">
          {asTable ? table : chart}
          {footer}
        </div>
      )}
    </Panel>
  );
}

const TOOLTIP_STYLE = {
  background: 'hsl(var(--popover))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 6,
  color: 'hsl(var(--popover-foreground))',
  fontSize: 12,
} as const;

/** A tooltip value as cases ("3 cases"); a gap reads "Not recorded", never 0. */
export function casesValue(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? plural(value, 'case') : 'Not recorded';
}

/** One line of a day chart: its data key, its legend name and its colour. */
export interface DaySeries {
  key: string;
  label: string;
  colour: string;
}

/** A legend of named swatches (the names carry the meaning). */
export function SeriesLegend({ series }: { series: DaySeries[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: s.colour }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Whole-number counts by operator day: a line per series with a dot on each day, whole-number
 * ticks only (a count of cases has no quarter), and no smoothing (`linear`, or `stepAfter` for a
 * running total that holds until the next day's computation). A `null` is a gap, never 0.
 */
export function TrialDayLines({
  data,
  series,
  ariaLabel,
  height = 200,
  curve = 'linear',
}: {
  data: Array<Record<string, string | number | null>>;
  series: DaySeries[];
  ariaLabel: string;
  height?: number;
  curve?: 'linear' | 'stepAfter';
}) {
  return (
    <div className="space-y-2">
      <div role="img" aria-label={ariaLabel} style={{ height }} data-trial-day-lines={curve}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="x" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} tick={AXIS_TICK} width={32} allowDecimals={false} domain={[0, 'auto']} />
            <Tooltip
              cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeOpacity: 0.25 }}
              contentStyle={TOOLTIP_STYLE}
              separator=": "
              formatter={casesValue}
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type={curve}
                dataKey={s.key}
                name={s.label}
                stroke={s.colour}
                strokeWidth={2}
                dot={{ r: 2.5, fill: s.colour, strokeWidth: 0 }}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <SeriesLegend series={series} />
    </div>
  );
}

export interface HistogramBin {
  label: string;
  normal: number;
  trial: number;
}

/** Two bars per bin, the normal investigation and the trial (a grouped Recharts BarChart). */
export function TrialHistogram({ bins, ariaLabel, height = 180, showNormal = true }: { bins: HistogramBin[]; ariaLabel: string; height?: number; showNormal?: boolean }) {
  return (
    <div role="img" aria-label={ariaLabel} style={{ height }} data-trial-histogram="">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bins} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS_TICK} interval={0} />
          <YAxis tickLine={false} axisLine={false} tick={AXIS_TICK} width={32} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted))', fillOpacity: 0.5 }} contentStyle={TOOLTIP_STYLE} separator=": " formatter={casesValue} />
          {showNormal ? <Bar dataKey="normal" name={ARM_NAME.normal} fill={ARM_COLOUR.normal()} radius={[3, 3, 0, 0]} isAnimationActive={false} /> : null}
          <Bar dataKey="trial" name={showNormal ? ARM_NAME.trial : 'Cases'} fill={ARM_COLOUR.trial()} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The histogram's numbers as a table (the same bins, the same explanations). */
export function HistogramTable({
  caption,
  bins,
  explain,
  showNormal = true,
}: {
  caption: string;
  bins: HistogramBin[];
  explain: (index: number, arm: 'normal' | 'trial') => Explanation | null;
  showNormal?: boolean;
}) {
  return (
    <Table aria-label={caption}>
      <TableHeader>
        <TableRow>
          <TableHead density="compact">Range</TableHead>
          {showNormal ? (
            <TableHead density="compact" className="text-right">
              {ARM_NAME.normal}
            </TableHead>
          ) : null}
          <TableHead density="compact" className="text-right">
            {showNormal ? ARM_NAME.trial : 'Cases'}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bins.map((bin, i) => (
          <TableRow key={bin.label}>
            <TableCell density="compact">{bin.label}</TableCell>
            {showNormal ? (
              <TableCell density="compact" className="text-right tabular-nums">
                <TrialFigure explanation={explain(i, 'normal')}>{bin.normal.toLocaleString()}</TrialFigure>
              </TableCell>
            ) : null}
            <TableCell density="compact" className="text-right tabular-nums">
              <TrialFigure explanation={explain(i, 'trial')}>{bin.trial.toLocaleString()}</TrialFigure>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * An agreement matrix: rows are the normal investigation, columns the trial. Each cell is a
 * button with its count in the default ink on the card surface and a solid `info` bar under
 * it whose width is the count over the largest cell (decorative, redundant with the number,
 * so no new contrast pair). Enter or a click opens Cases with that cell's filter.
 */
export function TrialMatrix({
  rows,
  columns,
  count,
  label,
  cellLabel,
  explain,
  onCell,
  testId,
}: {
  rows: Array<{ key: string; label: string }>;
  columns: Array<{ key: string; label: string }>;
  count: (row: string, column: string) => number;
  label: string;
  cellLabel: (row: string, column: string, n: number) => string;
  explain: (row: string, column: string, n: number) => Explanation;
  onCell: (row: string, column: string) => void;
  testId: string;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => columns.map((c) => count(r.key, c.key))));
  return (
    // The cells are buttons, so a keyboard reaches and scrolls the matrix without a stop of its own.
    <div className="overflow-x-auto" data-trial-matrix={testId}>
      <table className="w-full min-w-[28rem] border-separate border-spacing-1 text-sm">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            <th scope="col" className="px-2 py-1 text-left text-xs font-normal text-muted-foreground">
              Normal investigation, then trial
            </th>
            {columns.map((c) => (
              <th key={c.key} scope="col" className="px-2 py-1 text-left text-xs font-medium text-foreground">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="px-2 py-1 text-left text-xs font-medium text-foreground">
                {r.label}
              </th>
              {columns.map((c) => {
                const n = count(r.key, c.key);
                const agree = r.key === c.key;
                return (
                  <td key={c.key} className="p-0 align-top">
                    <ExplainTrigger explanation={explain(r.key, c.key, n)} mode="row-hover">
                      <button
                        type="button"
                        className="block w-full rounded-md border border-border/70 bg-card px-2 py-1.5 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-card"
                        onClick={() => onCell(r.key, c.key)}
                        disabled={n === 0}
                        aria-label={cellLabel(r.key, c.key, n)}
                        data-matrix-cell={`${r.key}:${c.key}`}
                      >
                        <span className={agree ? 'block text-base font-semibold tabular-nums text-foreground' : 'block text-base tabular-nums text-foreground'}>
                          {n.toLocaleString()}
                        </span>
                        <span aria-hidden className="mt-1 block h-1 w-full rounded-full bg-muted">
                          <span className="block h-1 rounded-full bg-info" style={{ width: `${((n / max) * 100).toFixed(1)}%` }} />
                        </span>
                      </button>
                    </ExplainTrigger>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A rate with its interval on a 0 to 100% track: a dot at the rate, a bar from the low to the
 * high bound. Below the minimum only the counts are shown (no rate without its n).
 */
export function IntervalBar({
  label,
  count,
  of,
  rate,
  interval,
  minimum,
  explanation,
  colour,
}: {
  label: string;
  count: number;
  of: number;
  rate: number | null;
  interval: [number, number] | null;
  minimum: number;
  explanation: Explanation | null;
  colour: string;
}) {
  const ready = rate != null && of >= minimum;
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)_auto] items-center gap-3 text-sm" data-interval-bar={label}>
      <span className="text-muted-foreground">{label}</span>
      {ready ? (
        <span className="relative block h-3 rounded-full bg-muted" aria-hidden>
          {interval ? (
            <span
              className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-60"
              style={{ left: `${interval[0] * 100}%`, width: `${Math.max(0.5, (interval[1] - interval[0]) * 100)}%`, background: colour }}
            />
          ) : null}
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card"
            style={{ left: `${(rate ?? 0) * 100}%`, background: colour }}
          />
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">{`Rate from ${minimum.toLocaleString()} classified cases`}</span>
      )}
      <TrialFigure explanation={explanation}>{`${count.toLocaleString()} of ${of.toLocaleString()}`}</TrialFigure>
    </div>
  );
}
