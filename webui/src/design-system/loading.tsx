import * as React from 'react';

import { cn } from '@/lib/cn';

export type LoadingLayout = 'page' | 'panel' | 'table' | 'inline';
/** Round 21 (UIL-D14): the page outline lives in the route fallback, not in a shape. */
export type LoadingShapeKind = 'none' | 'panel' | 'rows';
/**
 * Round 21 (UIL-D7): `ring` draws the one turning ring and its words; `frame` draws only
 * static geometry, hidden from assistive technology, while another region of the same wait
 * holds the ring.
 */
export type LoadingPresence = 'ring' | 'frame';

export interface LoadingGlyphProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** `xs` (16px) is the button and inline wait (Round 21, UIL-D11). */
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const GLYPH_SIZE: Record<NonNullable<LoadingGlyphProps['size']>, string> = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-8',
  lg: 'size-10',
};

/**
 * The one blocking-load motion mark used by the Console. It is intentionally
 * familiar: one Fluent/Material-style indeterminate arc rotates and changes length
 * over a quiet track. Under `prefers-reduced-motion`, the same ring remains visible
 * as a static partial arc. Since Round 21 (UIL L7) it is also the one button and inline
 * wait (`size="xs"`, 16px, in place of the icon it replaces) and the glyph of a running
 * background job (with `data-live-marker`); other attributes pass through.
 */
export const LoadingGlyph = React.forwardRef<HTMLSpanElement, LoadingGlyphProps>(
  ({ size = 'md', className, ...props }, ref) => (
    <span
      ref={ref}
      className={cn('relative inline-flex shrink-0 items-center justify-center', GLYPH_SIZE[size], className)}
      aria-hidden="true"
      data-testid="console-loading-glyph"
      {...props}
    >
      <svg
        viewBox="0 0 32 32"
        className="console-progress-ring size-full"
        fill="none"
        aria-hidden="true"
        data-loading-motion="indeterminate-ring"
      >
        <circle
          cx="16"
          cy="16"
          r="12"
          className="stroke-border/45"
          strokeWidth="2.25"
          data-loading-track="true"
        />
        <circle
          cx="16"
          cy="16"
          r="12"
          pathLength="100"
          className="console-progress-ring__arc stroke-primary"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeDasharray="26 74"
          data-loading-arc="true"
        />
      </svg>
    </span>
  ),
);
LoadingGlyph.displayName = 'LoadingGlyph';

export interface LoadingShapeProps extends React.HTMLAttributes<HTMLDivElement> {
  kind: Exclude<LoadingShapeKind, 'none'>;
  rows?: number;
}

const StaticBlock = ({ className }: { className: string }) => (
  <span className={cn('block rounded-sm bg-muted/75', className)} />
);

/**
 * Motionless geometry reserved behind a blocking loader. It keeps the resolved
 * content footprint stable without layering several competing shimmer animations.
 */
export const LoadingShape: React.FC<LoadingShapeProps> = ({
  kind,
  rows = 4,
  className,
  ...props
}) => {
  if (kind === 'rows') {
    return (
      <div
        className={cn('pointer-events-none absolute inset-x-5 inset-y-4 flex flex-col justify-between opacity-35', className)}
        aria-hidden="true"
        data-loading-shape="rows"
        {...props}
      >
        {Array.from({ length: Math.max(2, Math.min(rows, 6)) }).map((_, index) => (
          <div key={index} className="grid grid-cols-[1.1fr_1.6fr_.8fr] gap-5">
            <StaticBlock className="h-3.5" />
            <StaticBlock className="h-3.5" />
            <StaticBlock className="h-3.5" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn('pointer-events-none absolute inset-5 opacity-30', className)}
      aria-hidden="true"
      data-loading-shape="panel"
      {...props}
    >
      <StaticBlock className="h-4 w-36" />
      <StaticBlock className="mt-3 h-3 w-64 max-w-[70%]" />
      <div className="absolute inset-x-0 bottom-0 grid grid-cols-2 gap-4">
        <StaticBlock className="h-14" />
        <StaticBlock className="h-14" />
      </div>
    </div>
  );
};

export interface LoadingStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Visible and accessible description of what is loading ("Loading {noun}"). */
  label: string;
  /**
   * Optional secondary context. A first load passes none (Round 21, UIL-D8); a dialog that
   * explains a wait may keep one.
   */
  description?: string;
  layout?: LoadingLayout;
  /** Static content geometry behind the central glyph. */
  shape?: LoadingShapeKind;
  /** Row count hint when `shape="rows"`. */
  shapeRows?: number;
  /** `ring` (default) or `frame`: the region's turn in its page's wait (UIL-D7). */
  presence?: LoadingPresence;
  /**
   * The CSS hold and fade of the ring and its words (L3): unseen and unannounced for the
   * first 200ms of the wait. Default true; `false` for a wait the person just started and
   * can see on its control.
   */
  reveal?: boolean;
  /** Epoch ms of the wait this loader continues (UIL-D6): the hold and the ring's phase run from it. */
  startedAt?: number;
}

const LAYOUT_CLASS: Record<LoadingLayout, string> = {
  // The route outline (theme.css `.route-frame`) or the boot spinner sets a page's height.
  page: 'w-full',
  panel: 'min-h-64 w-full',
  table: 'min-h-52 w-full',
  inline: 'min-h-0 w-auto py-1',
};

interface LoadingStatusProps {
  label: string;
  description?: string;
  layout: LoadingLayout;
  reveal: boolean;
  startedAt?: number;
}

/**
 * The status element: the ring and its words, the one thing a screen reader hears. It reads
 * `startedAt` once, at its own mount, so a region that takes the ring later reads the time
 * the wait has run at that moment, and a wait already past its hold draws at once, in phase.
 */
function LoadingStatus({ label, description, layout, reveal, startedAt }: LoadingStatusProps) {
  const [elapsed] = React.useState(() => (startedAt == null ? null : Math.max(0, Date.now() - startedAt)));
  const continued = elapsed !== null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={label}
      data-loading-status=""
      data-loading-continued={continued ? '' : undefined}
      style={continued ? ({ '--loading-elapsed': `${elapsed}ms` } as React.CSSProperties) : undefined}
      className={cn(
        'relative z-10 flex items-center justify-center',
        layout === 'inline' ? 'gap-2' : 'flex-col gap-3 px-5 py-4',
        // The hold (theme.css `.loading-reveal`) is 200ms from the wait's start.
        reveal && (!continued || elapsed < 200) && 'loading-reveal',
      )}
    >
      <LoadingGlyph size={layout === 'page' ? 'lg' : layout === 'inline' ? 'sm' : 'md'} />
      <div className={cn(layout === 'inline' ? 'space-y-0' : 'space-y-1')}>
        <p className="text-sm font-medium text-foreground">{label}</p>
        {description ? (
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Shared blocking loading state for pages, panels, and empty tables. Data refreshes
 * that already have usable content should keep that content mounted and use
 * `LoadingBar` instead.
 *
 * Round 21 (UIL): two parts. The root is the box and its static frame, drawn at once
 * (`aria-busy`, `data-loading-layout`, `data-loading-presence`; every caller prop lands
 * here). With `presence="ring"` it holds the status element (`role="status"`, the ring and
 * the label), which waits 200ms before it shows; with `presence="frame"` it holds only the
 * geometry and is hidden from assistive technology.
 */
export const LoadingState = React.forwardRef<HTMLDivElement, LoadingStateProps>(
  (
    {
      label,
      description,
      layout = 'panel',
      shape = 'none',
      shapeRows,
      presence = 'ring',
      reveal = true,
      startedAt,
      className,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      aria-busy="true"
      aria-hidden={presence === 'frame' ? 'true' : undefined}
      className={cn(
        'relative isolate flex items-center justify-center overflow-hidden text-center',
        LAYOUT_CLASS[layout],
        layout === 'inline' && 'gap-2 text-left',
        className,
      )}
      data-loading-layout={layout}
      data-loading-presence={presence}
      {...props}
    >
      {shape !== 'none' ? <LoadingShape kind={shape} rows={shapeRows} /> : null}
      {presence === 'ring' ? (
        <LoadingStatus
          label={label}
          description={description}
          layout={layout}
          reveal={reveal}
          startedAt={startedAt}
        />
      ) : null}
    </div>
  ),
);
LoadingState.displayName = 'LoadingState';
