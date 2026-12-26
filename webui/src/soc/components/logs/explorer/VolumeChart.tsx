/**
 * Round 19 (EVT SPEC 5.4): the volume chart. Hand-built SVG stacked bars (at most 120, the
 * server's zero-filled buckets), split by Level (default), Kind or Source. Level colours
 * are the severity tokens with their glyphs in the legend; kinds take `--chart-1` (events),
 * `--chart-2` (alerts) and the grey `--chart-8` (undeclared: records whose feed declares no
 * role, Round 20 review CX-6); sources the categorical ramp (colour-vision safe). The Kind
 * split's wire value stays `role`. Under the Kind split the chart counts records, since
 * "Events" is one of the kinds it draws (R20-D4: an undeclared record is never called an
 * event); under Level and Source it keeps the Logs page's noun, events, or alerts when the query
 * keeps only alerts (`chartNoun`, ruling INT-R11). Hover or focus a bar for
 * its range and counts; click a bar to read that bucket; drag across bars to read the span
 * (the selection drawn with a 3:1 outline). The legend lists only the series with records in
 * range, as the tooltip does (review of the Round 20 integration, INT-R12: no "Undeclared 0");
 * each keeps the colour of its place in the server's list, so leaving one out never moves another's
 * colour, and a range with no records reads as the empty state. Keyboard: the chart is one tab stop; Left and
 * Right move the focused bar, Enter reads it, Shift with Left or Right extends a
 * selection, Escape clears it. Reduced motion: no transition. Series labels are our own
 * words or source names (text, #9).
 */
import * as React from 'react';

import type { LogHistogramResult, LogHistogramSplit } from '@/lib/types-logs';

import { Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { Button } from '@/ui/button';
import { useTimeFormat } from '@/soc/appearance';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { SEMANTIC_ICON, categorical, semanticColor } from '@/soc/components/palette';
import { useElementWidth } from '@/soc/hooks/useElementWidth';

import { chartNoun, explainChart, nounTitle, type CountNoun } from './explain';

const UNIT_WORDS: Record<string, string> = { s: 'second', m: 'minute', h: 'hour', d: 'day', w: 'week' };

/** "15m" as "15-minute", "1h" as "one-hour". */
export function intervalWords(interval: string): string {
  const m = /^(\d+)([smhdw])$/.exec(interval);
  if (!m) return interval;
  const unit = UNIT_WORDS[m[2]];
  return m[1] === '1' ? `one-${unit}` : `${m[1]}-${unit}`;
}

const SPLIT_WORDS: Record<LogHistogramSplit, string> = {
  level: 'level',
  role: 'kind',
  source: 'source',
  matched_as: 'matched as',
};

/**
 * "Records over time", "Alerts over time" or "Events over time": the chart's noun (`chartNoun`)
 * is "records" under the Kind split, where "Events" names one of the kinds the bars are split
 * into, and "alerts" when the page passes it for a query that keeps only alerts.
 */
export function chartTitle(split: LogHistogramSplit, noun?: CountNoun): string {
  return `${nounTitle(noun ?? chartNoun(split))} over time`;
}

/** The colour of a series. */
export function seriesColour(split: LogHistogramSplit, key: string, index: number): string {
  if (split === 'level') return semanticColor(key, index);
  if (split === 'role') {
    if (key === 'alerts') return 'hsl(var(--chart-2))';
    return key === 'undeclared' ? 'hsl(var(--chart-8))' : 'hsl(var(--chart-1))';
  }
  return categorical(index);
}

export interface VolumeChartProps {
  result: LogHistogramResult | null;
  phase: 'idle' | 'loading' | 'ready' | 'error';
  error?: string | null;
  split: LogHistogramSplit;
  onSplit: (split: LogHistogramSplit) => void;
  /** Read the window [from, to) (a bar or a dragged span). */
  onZoom: (fromMs: number, toMs: number) => void;
  onRetry: () => void;
  /** "Back to Last 24 hours" after a zoom. */
  back?: { label: string; onClick: () => void } | null;
  height?: number;
  /** Dim while a refinement reads. */
  dimmed?: boolean;
  /** What the bars count, as the page's status line says it (`chartNoun`); by the split when absent. */
  noun?: CountNoun;
}

interface Bar {
  start: number;
  end: number;
  counts: Record<string, number>;
  total: number;
}

export function VolumeChart({ result, phase, error, split, onSplit, onZoom, onRetry, back, height = 112, dimmed = false, noun: nounProp }: VolumeChartProps) {
  const time = useTimeFormat();
  const boxRef = React.useRef<HTMLDivElement>(null);
  const width = useElementWidth(boxRef) ?? 640;
  const [focus, setFocus] = React.useState<number | null>(null);
  const [hover, setHover] = React.useState<number | null>(null);
  const [selection, setSelection] = React.useState<[number, number] | null>(null);
  const drag = React.useRef<{ from: number; moved: boolean } | null>(null);

  const series = React.useMemo(
    () => (result?.series ?? []).map((s) => ({ key: String((s as { key?: string }).key ?? ''), label: String((s as { label?: string }).label ?? '') })),
    [result],
  );
  const bars = React.useMemo<Bar[]>(() => {
    const step = result?.interval_ms ?? 0;
    return (result?.buckets ?? []).map((b, i, all) => {
      const counts = b.counts ?? {};
      const total = Object.values(counts).reduce((sum, v) => sum + (Number(v) || 0), 0);
      const next = all[i + 1]?.start_ms;
      const end = next ?? Math.min(b.start_ms + step, result?.window.to_ms ?? b.start_ms + step);
      return { start: b.start_ms, end, counts, total };
    });
  }, [result]);
  const max = Math.max(1, ...bars.map((b) => b.total));
  const totals = React.useMemo(() => {
    const out: Record<string, number> = {};
    for (const b of bars) for (const s of series) out[s.key] = (out[s.key] ?? 0) + (b.counts[s.key] ?? 0);
    return out;
  }, [bars, series]);
  // INT-R12: the legend leaves out a series with no records in range; `index` is the series' place
  // in the server's list, which its colour is drawn from, as in the bars.
  const legend = React.useMemo(
    () => series.map((s, index) => ({ ...s, index })).filter((s) => (totals[s.key] ?? 0) > 0),
    [series, totals],
  );
  const plotH = height - 18;
  const barW = bars.length ? width / bars.length : width;
  const gap = barW > 4 ? 1 : 0;
  const active = hover ?? focus;
  const activeBar = active !== null ? bars[active] : null;
  const ready = phase === 'ready' || (phase === 'loading' && result !== null);
  const empty = ready && bars.every((b) => b.total === 0);
  const firstLoad = phase === 'loading' && result === null;
  // Axis labels: clock times within two days; past that, days at midnight in the zone.
  const spanMs = result ? result.window.to_ms - result.window.from_ms : 0;
  const maxTicks = Math.max(2, Math.floor(width / 96));
  const ticks = React.useMemo(() => {
    if (!bars.length) return [] as Array<{ index: number; label: string }>;
    if (spanMs > 2 * 86_400_000) {
      const days = bars
        .map((bar, index) => ({ index, start: bar.start }))
        .filter(({ start }) => time.clock(start, { seconds: false }) === '00:00');
      const step = Math.max(1, Math.ceil(days.length / maxTicks));
      return days.filter((_, i) => i % step === 0).map(({ index, start }) => ({ index, label: time.day(start, { year: 'auto' }) }));
    }
    const step = Math.max(1, Math.ceil(bars.length / maxTicks));
    return bars
      .map((bar, index) => ({ index, start: bar.start }))
      .filter(({ index }) => index > 0 && index % step === 0)
      .map(({ index, start }) => ({ index, label: time.clock(start, { seconds: false }) }));
  }, [bars, spanMs, maxTicks, time]);

  const indexAt = (clientX: number): number => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || !bars.length) return 0;
    return Math.max(0, Math.min(bars.length - 1, Math.floor(((clientX - box.left) / box.width) * bars.length)));
  };
  const zoomTo = (a: number, b: number) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const from = bars[lo]?.start;
    const to = bars[hi]?.end;
    if (from !== undefined && to !== undefined && to > from) onZoom(from, to);
    setSelection(null);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!bars.length) return;
    const at = focus ?? 0;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = Math.max(0, Math.min(bars.length - 1, at + (event.key === 'ArrowRight' ? 1 : -1)));
      if (event.shiftKey) setSelection((sel) => [sel ? sel[0] : at, next]);
      else setSelection(null);
      setFocus(next);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (selection) zoomTo(selection[0], selection[1]);
      else zoomTo(at, at);
    } else if (event.key === 'Escape' && selection) {
      event.preventDefault();
      event.stopPropagation();
      setSelection(null);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setFocus(event.key === 'Home' ? 0 : bars.length - 1);
    }
  };

  const noun = split === 'role' ? chartNoun(split) : (nounProp ?? chartNoun(split));
  const title = chartTitle(split, noun);
  const tooltip = activeBar ? (
    <div className="pointer-events-none rounded-md border border-border bg-popover px-2 py-1.5 text-xs shadow-menu" role="status">
      <p className="font-medium tabular-nums text-foreground">{`${time.range(activeBar.start, activeBar.end)}: ${activeBar.total.toLocaleString('en-US')} ${activeBar.total === 1 ? noun.slice(0, -1) : noun}`}</p>
      {series
        .filter((s) => (activeBar.counts[s.key] ?? 0) > 0)
        .map((s) => (
          <p key={s.key} className="tabular-nums text-muted-foreground">{`${s.label}: ${(activeBar.counts[s.key] ?? 0).toLocaleString('en-US')}`}</p>
        ))}
    </div>
  ) : null;

  const explanation = result ? explainChart(intervalWords(result.interval), SPLIT_WORDS[split], result.total, noun) : null;

  // On a panel (Round 21 UIG2-D15): the title is plain text, the chart's explanation is its
  // caption ("one-hour bars"), so the Explain path stays and the status line's total is not
  // repeated; Split by and the zoom's Back are the panel's actions.
  return (
    <Panel
      title={title}
      titleId="logs-volume-title"
      caption={
        explanation && result ? (
          <ExplainTrigger explanation={explanation}>{`${intervalWords(result.interval)} bars`}</ExplainTrigger>
        ) : undefined
      }
      actions={
        <>
          {back ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={back.onClick}>
              {back.label}
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground" aria-hidden>
            Split by
          </span>
          <SegmentedControl<LogHistogramSplit>
            size="sm"
            aria-label="Split by"
            value={split === 'matched_as' ? 'level' : split}
            onValueChange={onSplit}
            options={[
              { value: 'level', label: 'Level' },
              { value: 'role', label: 'Kind' },
              { value: 'source', label: 'Source' },
            ]}
          />
        </>
      }
      className="space-y-1.5"
      data-testid="logs-volume"
      data-tour="logs.chart"
      data-ready={phase === 'ready' ? '' : undefined}
    >
      <div className="relative">
        {dimmed ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] rounded-sm bg-background/45 motion-safe:animate-in motion-safe:fade-in-0" />
        ) : null}
        {/* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex --
            the chart is one tab stop whose arrows move between bars (SPEC 5.4) */}
        <div
          ref={boxRef}
          role="group"
          aria-label={title}
          aria-describedby="logs-volume-help"
          tabIndex={bars.length ? 0 : -1}
          onKeyDown={onKeyDown}
          onFocus={() => setFocus((f) => f ?? bars.length - 1)}
          onBlur={() => {
            setFocus(null);
            setSelection(null);
          }}
          onPointerDown={(e) => {
            if (!bars.length || e.button !== 0) return;
            const i = indexAt(e.clientX);
            drag.current = { from: i, moved: false };
            setSelection([i, i]);
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            const i = indexAt(e.clientX);
            setHover(i);
            if (drag.current) {
              if (i !== drag.current.from) drag.current.moved = true;
              setSelection([drag.current.from, i]);
            }
          }}
          onPointerLeave={() => setHover(null)}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d) return;
            zoomTo(d.from, indexAt(e.clientX));
          }}
          className="relative cursor-crosshair rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ height }}
        >
          {/* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
          <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden className="block">
            <line x1={0} x2={width} y1={plotH + 0.5} y2={plotH + 0.5} stroke="hsl(var(--border))" />
            {firstLoad
              ? Array.from({ length: 40 }, (_, i) => {
                  const h = 12 + ((i * 37) % 50);
                  const w = width / 40;
                  return <rect key={i} x={i * w + 1} y={plotH - h} width={Math.max(1, w - 2)} height={h} fill="hsl(var(--muted))" />;
                })
              : bars.map((bar, i) => {
                  let y = plotH;
                  return (
                    <g key={bar.start}>
                      {series.map((s, si) => {
                        const count = bar.counts[s.key] ?? 0;
                        if (!count) return null;
                        const h = Math.max(1, (count / max) * (plotH - 4));
                        y -= h;
                        return <rect key={s.key} x={i * barW + gap / 2} y={y} width={Math.max(1, barW - gap)} height={h} fill={seriesColour(split, s.key, si)} />;
                      })}
                      {active === i ? (
                        <rect x={i * barW} y={0} width={barW} height={plotH} fill="hsl(var(--foreground) / 0.06)" />
                      ) : null}
                    </g>
                  );
                })}
            {selection ? (
              <rect
                x={Math.min(selection[0], selection[1]) * barW}
                y={0.5}
                width={(Math.abs(selection[1] - selection[0]) + 1) * barW}
                height={plotH - 1}
                fill="hsl(var(--ring) / 0.12)"
                stroke="hsl(var(--ring))"
                strokeWidth={1.5}
              />
            ) : null}
          </svg>
          {/* Axis labels: a few starts in the viewer's zone. */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-4 text-2xs tabular-nums text-muted-foreground">
            {ticks.map((tick) => (
              <span key={tick.index} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(tick.index / bars.length) * 100}%` }}>
                {tick.label}
              </span>
            ))}
          </div>
          {/* The scale names the tallest bar: none over the skeleton, which has no data. */}
          {result && !firstLoad && !empty ? (
            <span className="pointer-events-none absolute left-1 top-0 text-2xs tabular-nums text-muted-foreground" data-testid="logs-volume-max">
              {max.toLocaleString('en-US')}
            </span>
          ) : null}
          {empty ? (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{`No ${noun} in this range`}</p>
          ) : null}
          {phase === 'error' && !result ? (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm">
              <span className="text-muted-foreground">The chart could not be drawn.</span>
              <Button type="button" variant="outline" size="sm" className="h-7" onClick={onRetry}>
                Try again
              </Button>
            </div>
          ) : null}
          {tooltip && activeBar ? (
            <div className="absolute top-0 z-10" style={{ left: Math.min(Math.max(0, (active ?? 0) * barW - 60), Math.max(0, width - 220)) }}>
              {tooltip}
            </div>
          ) : null}
        </div>
        <p id="logs-volume-help" className="sr-only">
          Left and Right move between bars, Enter reads that time, Shift with an arrow selects a span.
        </p>
      </div>
      {/* The legend's line is kept while the chart loads, so the rows below never move. */}
      <div className="min-h-4" data-testid="logs-volume-legend">
        {legend.length && !firstLoad ? (
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-label="Legend">
            {legend.map((s) => {
              const Icon = split === 'level' ? SEMANTIC_ICON[s.key] : null;
              return (
                <li key={s.key} className="inline-flex items-center gap-1.5">
                  {Icon ? (
                    <Icon className="size-3" style={{ color: seriesColour(split, s.key, s.index) }} aria-hidden />
                  ) : (
                    <span className="inline-block size-2.5 rounded-sm" style={{ background: seriesColour(split, s.key, s.index) }} aria-hidden />
                  )}
                  <span className="text-muted-foreground">{s.label}</span>
                  <span className="tabular-nums text-foreground">{(totals[s.key] ?? 0).toLocaleString('en-US')}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {phase === 'error' && result ? (
        <p className="text-xs text-muted-foreground">
          {error ?? 'The chart could not be drawn.'}{' '}
          <button type="button" className="font-medium text-primary hover:underline" onClick={onRetry}>
            Try again
          </button>
        </p>
      ) : null}
    </Panel>
  );
}

export default VolumeChart;
