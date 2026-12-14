/**
 * Round 19 SRC (sources SPEC 5.1): the "Last 24 hours" cell, a 64 by 16 inline SVG of 24
 * hourly bars, named for a screen reader ("Events per hour, last 24 hours: N in all").
 * Tokens only (`--chart-1`), so it reads in both themes and in forced colours (the bars
 * fall back to CanvasText there). A missing series reads as a dash, never as zeros.
 */

import { DASH } from '@/lib/format';

export interface SparklineProps {
  /** Hourly counts, oldest first (24 expected; fewer are drawn as they are). */
  values: number[] | null | undefined;
  /** The noun under the name, "Events" by default. */
  label?: string;
  className?: string;
}

export function sparklineTotal(values: number[] | null | undefined): number {
  return (values ?? []).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
}

export function Sparkline({ values, label = 'Events', className }: SparklineProps) {
  if (!values || values.length === 0) {
    return <span className="text-muted-foreground">{DASH}</span>;
  }
  const total = sparklineTotal(values);
  const max = Math.max(1, ...values);
  const width = 64;
  const height = 16;
  const gap = 1;
  const barW = Math.max(1, (width - gap * (values.length - 1)) / values.length);
  const name = `${label} per hour, last 24 hours: ${total.toLocaleString('en-GB')} in all`;
  return (
    <svg
      role="img"
      aria-label={name}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      data-testid="source-sparkline"
    >
      <title>{name}</title>
      <line x1={0} y1={height - 0.5} x2={width} y2={height - 0.5} className="stroke-border" strokeWidth={1} />
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(1.5, (v / max) * (height - 1)) : 0;
        return (
          <rect
            key={i}
            x={i * (barW + gap)}
            y={height - 1 - h}
            width={barW}
            height={h}
            rx={0.5}
            className="fill-chart-1 forced-colors:fill-[CanvasText]"
          />
        );
      })}
    </svg>
  );
}

export default Sparkline;
