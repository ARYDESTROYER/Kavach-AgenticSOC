/**
 * KpiStrip: the one KPI strip a page may have (Round 14, SPEC §4.9.2, operator choice C7
 * option 1). It is the Overview's strip as a shared primitive: strip tiles on a grouped
 * panel, sentence-case 13px labels, ink numerals (red only for a critical tile that
 * counts something above zero), one muted context line, no icons, and rules that only
 * ever separate two tiles. Two columns below 768px; above that the column count follows
 * the tile count on the strip's own width (`kpiStripColumns`).
 *
 * The children are `KpiTile`s (or a wrapper around one, such as a hover trend card). The
 * strip tells them its density through `KpiStripContext`, so a plain
 * `<KpiTile label value />` inside it becomes a strip tile on the panel inset without
 * repeating `variant`, `density` or `chrome` at every call site; explicit props still win.
 *
 *   <KpiStrip label="Case summary" density="comfortable">
 *     <KpiTile label="Open cases" value={fmtNumber(open)} countTo={open} context="open now" />
 *     <KpiTile label="Critical" value={fmtNumber(critical)} countTo={critical} accent="critical" />
 *   </KpiStrip>
 *
 * Use `comfortable` for the strip that heads a page (fluid numerals that grow with the
 * tile, 24 to 44px) and `compact` for a denser strip (24px numerals). A tile that filters
 * the page below is a toggle (`pressed`); a second split of the same total starts with
 * `breakBefore`. Round 19 (UIF): every numeral in a strip shares one size, the smallest any
 * tile needs, so a long figure never leaves the headline smaller than its neighbours.
 */
import * as React from 'react';

import { Panel } from '@/design-system/panel';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';

import { PHONE_STRIP_HIDE, PHONE_STRIP_TILES, SHOW_ALL_FIGURES, SHOW_FEWER_FIGURES } from './kpi-strip-phone';
import { createKpiStepStore, KpiStripContext, KpiTileGrid, type KpiStripContextValue } from './KpiTile';

export type KpiStripDensity = KpiStripContextValue['density'];

export interface KpiStripProps {
  /** The strip's accessible name (a named group), for example "Case summary". */
  label: string;
  /** `comfortable` heads a page; `compact` is a denser strip. Default `comfortable`. */
  density?: KpiStripDensity;
  /** The tiles: `KpiTile`s, or one wrapper around each. */
  children: React.ReactNode;
  /** Classes for the panel. */
  className?: string;
  /** Classes for the tile grid inside the panel. */
  gridClassName?: string;
  /**
   * Round 21 (UIL L5, UIL-D9): the strip's first load. The group is busy and says "Loading
   * figures" once to a screen reader, silent for its first 200ms like the ring, so a fast
   * load says nothing. Pair it with `KpiTile loading` on each tile.
   */
  loading?: boolean;
  /**
   * Round 21 (UIG2-D11): below 640px a strip of more than four tiles shows its first four and
   * a "Show all figures (n)" button; pressing a hidden tile (a filter toggle) opens the strip.
   * Default true. A status strip that must never hide a failing part passes `false`.
   */
  phoneCollapse?: boolean;
  'data-testid'?: string;
  /** A guided tour anchor (`<area>.<name>`, Round 21 TOUR-D24), set on the strip's panel. */
  'data-tour'?: string;
}

/**
 * The strip: a `Panel` (no title, full bleed) holding a `KpiTileGrid` on the panel
 * surface. It names itself as a group; each tile keeps its own accessible name.
 */
export function KpiStrip({
  label,
  density = 'comfortable',
  children,
  className,
  gridClassName,
  loading = false,
  phoneCollapse = true,
  'data-testid': testId,
  'data-tour': tour,
}: KpiStripProps) {
  const tiles = React.Children.toArray(children).filter(Boolean);
  const collapsible = phoneCollapse && tiles.length > PHONE_STRIP_TILES;
  const [open, setOpen] = React.useState(false);
  const gridId = React.useId();
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  // A pressed tile the collapse would hide (a filter the viewer chose) opens the strip
  // before paint, so the active filter is never out of sight and nothing shifts.
  const pressedHidden = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!collapsible) return;
    const grid = gridRef.current;
    if (!grid) return;
    const hiddenPressed = Array.from(grid.children)
      .slice(PHONE_STRIP_TILES)
      .some((child) => child.matches('[aria-pressed="true"]') || child.querySelector('[aria-pressed="true"]'));
    // Only a change to "a hidden tile is pressed" opens it, so Show fewer figures still closes
    // the strip until the next press.
    if (hiddenPressed && !pressedHidden.current) setOpen(true);
    pressedHidden.current = hiddenPressed;
    // A tile's pressed state changes only when the page renders new children.
  }, [collapsible, children]);
  // Round 19 (UIF): one numeral size per strip. Each tile reports the step it needs to a
  // store the strip owns; a tile shows the largest step (the smallest size) reported for its
  // scale, so the headline never reads smaller than its neighbours.
  const [steps] = React.useState(createKpiStepStore);
  const context = React.useMemo<KpiStripContextValue>(() => ({ density, steps }), [density, steps]);
  const strip = (
    <KpiStripContext.Provider value={context}>
      <Panel
        as="div"
        padding="none"
        role="group"
        aria-label={label}
        aria-busy={loading || undefined}
        data-kpi-strip={density}
        data-testid={testId}
        data-tour={tour}
        className={cn(className)}
      >
        {loading ? (
          <span className="sr-only loading-reveal" role="status" data-loading-status="">
            Loading figures
          </span>
        ) : null}
        <KpiTileGrid
          ref={gridRef}
          id={collapsible ? gridId : undefined}
          count={tiles.length}
          surface="panel"
          className={cn(collapsible && !open && PHONE_STRIP_HIDE, gridClassName)}
        >
          {tiles}
        </KpiTileGrid>
      </Panel>
    </KpiStripContext.Provider>
  );
  if (!collapsible) return strip;
  // The panel grid draws only the rule above and before each cell and hangs the first row's
  // and first column's outside its clip, so the hidden cells leave no stray rule and the four
  // shown form two closed rows.
  return (
    <div data-kpi-strip-wrap="">
      {strip}
      {/* Below 640px only: a normal tab stop after the strip; not remembered. */}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="mt-2 w-full sm:hidden"
        aria-expanded={open}
        aria-controls={gridId}
        data-kpi-strip-more=""
        onClick={() => setOpen((value) => !value)}
      >
        {open ? SHOW_FEWER_FIGURES : SHOW_ALL_FIGURES(tiles.length)}
      </Button>
    </div>
  );
}

export default KpiStrip;
