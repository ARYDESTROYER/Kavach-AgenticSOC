/**
 * HealthTrend (Round 20, HEALTH SPEC 6.6): one small trend after a row's value.
 *
 * An inline SVG, 96 by 24 px (72 by 20 below 640 px), drawn as a line in `--chart-1` with a
 * dot on the last point, or as bars (calls, requests) with the failures stacked in
 * `--critical`. No axes, no fill, no animation. A `null` point is a gap (the line breaks).
 * After the SVG a muted "highest {value}, last hour" label gives the shape a scale in the
 * value's own unit and names its window; the row's current reading counts towards that
 * highest, so the label never reads below the figure beside it. The bar form's failure
 * legend shows only when the window holds a failure, and a window of bars that are all zero
 * says "None, last hour" instead of an empty chart. The image is named in words ("Memory,
 * last hour: from 398 MB to 412 MB, highest 430 MB."). With fewer than three points there is
 * no SVG: "Collecting since {time}". In forced colours the marks are `CanvasText`.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';

export type TrendWindowName = 'hour' | 'day';

export interface HealthTrendProps {
  /** The row's label, which starts the image's name ("Memory"). */
  label: string;
  /** The points, oldest first; `null` is a gap. */
  points: readonly (number | null)[] | null | undefined;
  /** Stacked failures for the bar form (same length as `points`). */
  failures?: readonly (number | null)[] | null;
  /** The window the points cover. */
  window: TrendWindowName;
  /** How a value reads ("412 MB"). */
  format: (value: number) => string;
  /** When the series started, for "Collecting since {time}" (already formatted). */
  collectingSince: string;
  variant?: 'line' | 'bars';
  /** The failures' word in the bar form's name and legend ("Failed", "Server errors"). */
  failuresLabel?: string;
  /** After the highest value: the bar form's step ("per 10 s"). */
  maxSuffix?: string;
  /** The row's current reading, in the drawn unit: it counts towards the highest value. */
  current?: number | null;
  className?: string;
}

const VIEW_W = 96;
const VIEW_H = 24;
const PAD = 2;

export function windowWords(window: TrendWindowName): string {
  return window === 'day' ? 'last 24 hours' : 'last hour';
}

/** The polyline segments of a series: one array of "x,y" pairs per unbroken run. */
export function lineSegments(points: readonly (number | null)[], max: number, min: number): string[] {
  const n = points.length;
  const span = max - min || 1;
  const segments: string[] = [];
  let current: string[] = [];
  points.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      if (current.length) segments.push(current.join(' '));
      current = [];
      return;
    }
    const x = n === 1 ? VIEW_W / 2 : (i / (n - 1)) * VIEW_W;
    const y = VIEW_H - PAD - ((v - min) / span) * (VIEW_H - 2 * PAD);
    current.push(`${round(x)},${round(y)}`);
  });
  if (current.length) segments.push(current.join(' '));
  return segments;
}

const round = (n: number) => Math.round(n * 100) / 100;

function stats(points: readonly (number | null)[]) {
  const values = points.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!values.length) return null;
  return {
    count: values.length,
    first: values[0],
    last: values[values.length - 1],
    max: Math.max(...values),
    min: Math.min(...values),
  };
}

export function HealthTrend({
  label,
  points,
  failures,
  window,
  format,
  collectingSince,
  variant = 'line',
  failuresLabel = 'Failed',
  maxSuffix,
  current,
  className,
}: HealthTrendProps) {
  const series = points ?? [];
  const drawn = stats(series);
  const s =
    drawn && typeof current === 'number' && Number.isFinite(current) && current > drawn.max
      ? { ...drawn, max: current }
      : drawn;
  if (!s || s.count < 3) {
    return (
      <span className={cn('text-xs text-muted-foreground', className)} data-health-trend="collecting">
        Collecting since {collectingSince}
      </span>
    );
  }
  const windowText = windowWords(window);
  const failureMax = failures ? Math.max(0, ...failures.filter((v): v is number => typeof v === 'number')) : 0;
  const highest = `highest ${format(s.max)}${maxSuffix ? ` ${maxSuffix}` : ''}, ${windowText}`;
  if (variant === 'bars' && s.max <= 0) {
    // Nothing happened in the window: no empty chart, no failure legend. The zero-width
    // spacer keeps the chart's height, so the row does not move when a bar appears.
    return (
      <span className={cn('inline-flex items-center text-xs text-muted-foreground', className)} data-health-trend="none">
        <span className="h-5 w-0 sm:h-6" aria-hidden="true" />
        None, {windowText}
      </span>
    );
  }
  const name =
    variant === 'bars' && failures
      ? `${label}, ${windowText}: from ${format(s.first)} to ${format(s.last)}, highest ${format(s.max)}; ${failuresLabel.toLowerCase()} up to ${format(failureMax)}.`
      : `${label}, ${windowText}: from ${format(s.first)} to ${format(s.last)}, highest ${format(s.max)}.`;
  return (
    <span className={cn('inline-flex items-center gap-2', className)} data-health-trend={variant}>
      <svg
        role="img"
        aria-label={name}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="none"
        className="h-5 w-[4.5rem] shrink-0 overflow-visible sm:h-6 sm:w-24"
      >
        {variant === 'bars' ? (
          <Bars points={series} failures={failures ?? null} max={s.max} />
        ) : (
          <Line points={series} max={s.max} min={s.min} />
        )}
      </svg>
      <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground" aria-hidden="true">
        {highest}
      </span>
      {variant === 'bars' && failures && failureMax > 0 ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground" aria-hidden="true">
          <span className="size-2 shrink-0 rounded-sm bg-critical forced-colors:bg-[CanvasText]" />
          {failuresLabel}
        </span>
      ) : null}
    </span>
  );
}

function Line({ points, max, min }: { points: readonly (number | null)[]; max: number; min: number }) {
  const segments = lineSegments(points, max, min);
  const last = segments[segments.length - 1]?.split(' ').pop();
  const endsOnPoint = points.length > 0 && points[points.length - 1] !== null;
  const [lx, ly] = (last ?? '0,0').split(',');
  return (
    <>
      {segments.map((seg, i) => (
        <polyline
          key={i}
          points={seg.includes(' ') ? seg : `${seg} ${seg}`}
          fill="none"
          className="stroke-chart-1 forced-colors:stroke-[CanvasText]"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {endsOnPoint && last ? (
        <line
          x1={lx}
          y1={ly}
          x2={lx}
          y2={ly}
          className="stroke-chart-1 forced-colors:stroke-[CanvasText]"
          strokeWidth={4}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </>
  );
}

function Bars({
  points,
  failures,
  max,
}: {
  points: readonly (number | null)[];
  failures: readonly (number | null)[] | null;
  max: number;
}) {
  const n = points.length;
  const slot = VIEW_W / Math.max(1, n);
  const width = Math.max(slot * 0.7, 0.4);
  const scale = max > 0 ? (VIEW_H - PAD) / max : 0;
  return (
    <>
      {points.map((v, i) => {
        if (v === null || !Number.isFinite(v) || v <= 0) return null;
        const failed = Math.min(v, Math.max(0, failures?.[i] ?? 0));
        const h = v * scale;
        const fh = failed * scale;
        const x = round(i * slot + (slot - width) / 2);
        return (
          <React.Fragment key={i}>
            <rect
              x={x}
              y={round(VIEW_H - h)}
              width={round(width)}
              height={round(h - fh)}
              className="fill-chart-1 forced-colors:fill-[CanvasText]"
            />
            {fh > 0 ? (
              <rect
                x={x}
                y={round(VIEW_H - fh)}
                width={round(width)}
                height={round(fh)}
                className="fill-critical forced-colors:fill-[CanvasText]"
              />
            ) : null}
          </React.Fragment>
        );
      })}
    </>
  );
}

export default HealthTrend;
