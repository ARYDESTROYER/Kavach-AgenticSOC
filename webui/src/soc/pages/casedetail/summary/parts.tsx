/**
 * Small drawing parts the Summary's graphics share (Round 18): the hatching that marks a
 * part that does not apply or an overrun, the visually hidden list that carries a
 * graphic's data for assistive technology, an instrument's label row, and a minute clock
 * for readings that run against now.
 *
 * Hand-built CSS only: no chart library in the case pane, nothing added to the entry chunk.
 * Colours are theme tokens; every value renders as a text node (#9).
 *
 * Forced colours (Windows High Contrast) paint every background colour as Canvas, drop
 * gradients and box shadows, so a fill, a hatch or a ring outline would vanish. Each drawn
 * part carries a marker the theme's forced-colours block maps to a system colour
 * (`styles/theme.css`, "The case Summary's graphics"): `data-summary-fill` (a fill: ""
 * CanvasText, "accent" Highlight, "muted" GrayText), `data-summary-hatch` (a hatch:
 * "" GrayText, "critical" CanvasText) and `data-summary-sep` (a part's inset separator,
 * Canvas). A track ({@link TRACK}) draws a real 1px outline there in place of its ring.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import type { Provenance } from '@/lib/types';

import { ProvenanceTag } from '@/soc/components/ProvenanceTag';

/**
 * Diagonal hatching from a token, for "does not apply" (auto-close off, a step not
 * applicable). The stripes are the full muted ink (4.5:1 on the panel, so at least 3:1 as a
 * graphic, WCAG 1.4.11), thin so the hatch reads lighter than a fill: a skipped step never
 * looks like an open one.
 */
export const HATCH_MUTED =
  'repeating-linear-gradient(135deg, hsl(var(--muted-foreground)) 0 1.5px, transparent 1.5px 5px)';

/** Diagonal hatching in the critical colour, for the part of an SLA clock past its target. */
export const HATCH_CRITICAL =
  'repeating-linear-gradient(135deg, hsl(var(--critical)) 0 3px, hsl(var(--critical) / 0.45) 3px 6px)';

/** A graphic's data as a visually hidden list (the MitreHeatmap pattern, WCAG 1.1.1). */
export function SrList({ label, items }: { label: string; items: readonly string[] }) {
  if (!items.length) return null;
  return (
    // `mirror`: it repeats a graphic's reading in words (the Summary's number rule).
    <ul className="sr-only" aria-label={label} data-summary-value="mirror">
      {items.map((item, i) => (
        <li key={`${i}-${item}`}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * An instrument's label row: a muted label, then its provenance tag on the right. The label
 * is a level 4 heading (the band's own heading is a visually hidden h3), so heading
 * navigation reaches the verdict, the risk and the SLA like every other module.
 */
export function InstrumentLabel({
  children,
  provenance,
  aside,
}: {
  children: React.ReactNode;
  provenance?: Provenance;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <h4 className="min-w-0 truncate text-xs font-medium text-muted-foreground">{children}</h4>
      <span className="flex shrink-0 items-center gap-2">
        {aside}
        {provenance ? <ProvenanceTag kind={provenance} variant="icon" /> : null}
      </span>
    </div>
  );
}

/**
 * A track of the Summary's graphics (the gate meter, the risk bar, the SLA clocks): the
 * muted fill with a 1px structural outline, so the track's extent reads at 3:1 against the
 * panel in both themes even where nothing fills it (`--panel-border-strong`, in the
 * contrast gate). Fills are drawn over it. The ring is a box shadow, which forced colours
 * drop, so there the track draws a real 1px outline in the system text colour instead.
 */
export const TRACK =
  'rounded-full bg-muted ring-1 ring-inset ring-border-strong forced-colors:outline forced-colors:outline-1 forced-colors:-outline-offset-1';

/**
 * A labelled tick over a track (a threshold), at `at` percent; its label sits under it,
 * 11px on one line: a track that carries one keeps 24px under it (`mb-6`), so the label
 * clears the next line by at least 4px.
 */
export function TrackTick({
  at,
  label,
  className,
  testId,
}: {
  at: number;
  label?: string;
  className?: string;
  testId?: string;
}) {
  const left = Math.max(0, Math.min(100, at));
  // A label near an end hugs that end, so it never runs off the track.
  const align = left > 82 ? 'right-0 translate-x-0' : left < 18 ? 'left-0 translate-x-0' : 'left-1/2 -translate-x-1/2';
  return (
    <span
      aria-hidden
      data-testid={testId}
      data-summary-fill=""
      className={cn('absolute -bottom-1 -top-1 w-0.5 rounded-full bg-foreground', className)}
      style={{ left: `calc(${left}% - 1px)` }}
    >
      {label ? (
        // A threshold of today's policy, as configured (`policy`, the Summary's number rule).
        <span
          className={cn('absolute top-full mt-0.5 whitespace-nowrap text-2xs font-medium leading-none text-foreground', align)}
          data-summary-value="policy"
        >
          {label}
        </span>
      ) : null}
    </span>
  );
}

/** Milliseconds now, refreshed every minute while mounted (a running clock reads to now). */
export function useMinuteNow(): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
