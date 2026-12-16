/**
 * Series legend (BLOCKS.md "Legend"): shown only for ≥ 2 series. Each item is a toggle
 * button (`aria-pressed` = the series is shown) with a hit target of at least 24×24
 * (WCAG 2.5.8). At least one series always stays visible — the last visible toggle
 * refuses to hide and says so. Swatches mirror the mark (a rect for bars, a line for
 * lines) and carry the semantic glyph when the series is semantic (WCAG 1.4.1). Labels
 * are plain text; untrusted ones render mono (G7). Colours stay bound to the series.
 *
 * `singleMarker` (the donut, Round 13 SPEC-chat T16): ONE marker per item, the semantic
 * shape drawn in the series colour when there is one, else the colour swatch, never a
 * swatch AND a grey glyph side by side.
 *
 * Round 20 (CHATUI D36): a legend names AND counts. A series that is a severity reads as
 * its `SeverityWord` (the Round 19 glyph and word in the severity's text colour), followed
 * by the series total summed from the block's own data (muted, tabular); any other series
 * keeps its swatch and label, with its total when the unit is a count. Items sit 20px
 * apart, the first on the text edge.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import { useAnnouncer } from '@/soc/components/announcer';
import { SeverityWord } from '@/soc/components/SeverityWord';
import { ExplainTrigger } from '@/design-system/explain';

import { legendTotalExplanation } from '../explain-figures';

import type { SeriesStyle } from './series';

export interface LegendProps {
  items: SeriesStyle[];
  /** `hidden[k]` → series k is hidden. Omit for a static (non-toggle) legend. */
  hidden?: ReadonlyArray<boolean>;
  onToggle?: (index: number) => void;
  shape: 'rect' | 'line';
  untrusted?: boolean;
  /** Optional value + share text per item (donut legends are the direct label). */
  values?: ReadonlyArray<string>;
  /** One marker per item: the semantic shape in the series colour, else the swatch. */
  singleMarker?: boolean;
  /** Per item, the severity band it is (drawn as its SeverityWord), else null (D36). */
  severities?: ReadonlyArray<string | null>;
  /** Per item, the series total from the block's own data (D36), else null. */
  totals?: ReadonlyArray<string | null>;
  /** Per item, the values its total adds up (the total's Explain, review C10). */
  totalValues?: ReadonlyArray<ReadonlyArray<number | null> | null>;
  className?: string;
  ariaLabel?: string;
}

function Swatch({ color, shape }: { color: string; shape: 'rect' | 'line' }) {
  return shape === 'line' ? (
    <span className="h-0.5 w-3 shrink-0 rounded-full forced-colors:border" style={{ backgroundColor: color }} aria-hidden />
  ) : (
    <span className="size-2.5 shrink-0 rounded-[2px] forced-colors:border" style={{ backgroundColor: color }} aria-hidden />
  );
}

export function Legend({
  items,
  hidden,
  onToggle,
  shape,
  untrusted,
  values,
  singleMarker = false,
  severities,
  totals,
  totalValues,
  className,
  ariaLabel = 'Series',
}: LegendProps) {
  const announce = useAnnouncer();
  const toggleable = Boolean(onToggle && hidden);
  const visibleCount = hidden ? hidden.filter((h) => !h).length : items.length;

  const toggle = (index: number) => {
    if (!onToggle || !hidden) return;
    const willHide = !hidden[index];
    if (willHide && visibleCount <= 1) {
      announce('At least one series must stay visible');
      return;
    }
    onToggle(index);
    const nextVisible = visibleCount + (willHide ? -1 : 1);
    announce(`Showing ${nextVisible} of ${items.length} series`);
  };

  return (
    <ul aria-label={ariaLabel} className={cn('-ms-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs', className)}>
      {items.map((it, i) => {
        const Icon = it.icon;
        const shown = hidden ? !hidden[i] : true;
        const severity = severities?.[i] ?? null;
        const total = totals?.[i] ?? null;
        const sumValues = totalValues?.[i] ?? null;
        // The total's hover line says how it was added up (C10). Inside the toggle button
        // the trigger is the figure itself, with no control of its own.
        const totalNode = (className: string) =>
          total === null ? null : (
            <ExplainTrigger mode="row-hover" explanation={sumValues ? legendTotalExplanation(it.label, sumValues, total) : null}>
              <span className={className} data-legend-total="">
                {total}
              </span>
            </ExplainTrigger>
          );
        const body = severity ? (
          <>
            <SeverityWord severity={severity} />
            {totalNode('shrink-0 font-normal tabular-nums text-muted-foreground')}
          </>
        ) : (
          <>
            {singleMarker && Icon ? (
              <span className="inline-flex shrink-0 forced-colors:text-[CanvasText]" style={{ color: it.color }} data-legend-marker="shape" aria-hidden>
                <Icon className="size-3.5" />
              </span>
            ) : (
              <>
                <Swatch color={it.color} shape={shape} />
                {Icon ? <Icon className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
              </>
            )}
            <span className={cn('min-w-0 truncate', untrusted && 'font-mono')} title={it.label}>
              {it.label}
            </span>
            {values?.[i] ? (
              <span className={cn('shrink-0 tabular-nums text-muted-foreground', singleMarker && 'ml-auto pl-3')}>{values[i]}</span>
            ) : null}
            {total !== null && !values?.[i] ? totalNode('shrink-0 tabular-nums text-muted-foreground') : null}
          </>
        );
        return (
          <li key={it.key} className="min-w-0 max-w-full">
            {toggleable ? (
              <button
                type="button"
                aria-pressed={shown}
                onClick={() => toggle(i)}
                className={cn(
                  'inline-flex min-h-6 min-w-6 max-w-full items-center gap-1.5 rounded-sm px-1.5 py-0.5',
                  'font-medium text-foreground hover:bg-hover',
                  !shown && 'text-muted-foreground line-through decoration-muted-foreground/60',
                  focusRing,
                )}
              >
                {body}
              </button>
            ) : (
              <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 px-1.5 py-0.5 font-medium text-foreground">{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Legend visibility state with the "at least one visible" invariant. */
export function useSeriesVisibility(count: number): [boolean[], (index: number) => void] {
  const [hidden, setHidden] = React.useState<boolean[]>(() => Array.from({ length: count }, () => false));
  React.useEffect(() => {
    setHidden((cur) => (cur.length === count ? cur : Array.from({ length: count }, () => false)));
  }, [count]);
  const toggle = React.useCallback((index: number) => {
    setHidden((cur) => {
      const next = cur.slice();
      next[index] = !next[index];
      if (next.every(Boolean)) return cur;
      return next;
    });
  }, []);
  return [hidden.length === count ? hidden : Array.from({ length: count }, () => false), toggle];
}

/** Severity band keys a legend draws as their SeverityWord (D36). */
const SEVERITY_SERIES = new Set(['critical', 'high', 'medium', 'low', 'info']);

/**
 * Each series' severity band when the chart's series ARE severities (every series but
 * "other" carries a severity key), else nulls: a chart that only partly reads severities
 * keeps its swatches.
 */
export function legendSeverities(series: ReadonlyArray<{ key: string; semantic?: string | null }>): Array<string | null> {
  const bands = series.map((s) => {
    const key = String(s.semantic ?? '').toLowerCase();
    return SEVERITY_SERIES.has(key) ? key : null;
  });
  const named = series.filter((s) => s.key !== 'other');
  return named.length && named.every((s) => SEVERITY_SERIES.has(String(s.semantic ?? '').toLowerCase())) ? bands : series.map(() => null);
}

/**
 * Each series' total from the block's own data, as the legend prints it (whole numbers
 * with grouping), when the unit is a count; nulls otherwise (D36).
 */
export function legendTotals(series: ReadonlyArray<{ values: ReadonlyArray<number | null> }>, unit: string | null | undefined): Array<string | null> {
  if (unit && unit !== 'count') return series.map(() => null);
  return series.map((s) => {
    let sum = 0;
    for (const v of s.values) if (typeof v === 'number' && Number.isFinite(v)) sum += v;
    return Math.round(sum).toLocaleString('en-GB');
  });
}
