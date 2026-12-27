/**
 * PageBodyFrame: a page body that still waits after its header has drawn (Round 21, UIL
 * L2, L4, UIL-D15). Lazy callers only.
 *
 * It draws the page's own outline under the header, at once: the KPI strip from the page's
 * exported tile labels (the same constant the loaded strip draws), then the panel frames in
 * reading order. The body is one region of the page's wait (`useLoadingTurn`): its first
 * panel holds the ring while the body holds the turn, the other panels are static frames.
 * A page that uses it never shows a page-level ring inside the page.
 */
import * as React from 'react';

import { LoadingState } from '@/design-system/loading';
import { Panel, PANEL_GAP } from '@/design-system/panel';
import { cn } from '@/lib/cn';

import type { PageId } from '../nav';
import { KpiStrip } from './KpiStrip';
import { KpiTile } from './KpiTile';
import { useLoadingTurn } from './RegionLoadingState';
import { useStripDensity, type StripDensity } from './strip-density';

export type PageBodyPanel = 'rows' | 'chart' | 'list';

export interface PageBodyFrameProps {
  /** The page whose wait the body joins. */
  page: PageId;
  /** The ring's words, "Loading {noun}" (L5). */
  label: string;
  /**
   * The KPI strip's tile labels: the page's exported constant, the same the loaded strip
   * draws; absent: no strip.
   */
  tiles?: readonly string[];
  /** The strip's accessible name, as the loaded page names it. Default "Figures". */
  stripLabel?: string;
  /** Panel frames in reading order; the first carries the ring. Default ['rows']. */
  panels?: readonly PageBodyPanel[];
  /** Two panels a row (from `twoColumnFrom`). Default 1. */
  columns?: 1 | 2;
  /** Where a two-column body splits, as the loaded page does: `xl` (1280px, default) or `lg`. */
  twoColumnFrom?: 'lg' | 'xl';
  /** The strip's density; default the page strip rule (`useStripDensity`). */
  stripDensity?: StripDensity;
  /** The first panel spans the whole row in a two-column body (a full-width lead panel). */
  leadFullWidth?: boolean;
  /** Rows in a 'rows' or 'list' frame (default 6, clamped 1 to 20). */
  rows?: number;
  'data-testid'?: string;
}

/** A frame's height for its kind and row count (UIL 6.6). */
function frameHeight(kind: PageBodyPanel, rows: number): string {
  if (kind === 'chart') return '18rem';
  if (kind === 'list') return `${rows * 3.25}rem`;
  return `${2.25 + rows * 2.5}rem`;
}

export function PageBodyFrame({
  page,
  label,
  tiles,
  stripLabel = 'Figures',
  panels = ['rows'],
  columns = 1,
  twoColumnFrom = 'xl',
  stripDensity,
  leadFullWidth = false,
  rows = 6,
  'data-testid': testId,
}: PageBodyFrameProps) {
  const turn = useLoadingTurn(page, true, { primary: true });
  const pageDensity = useStripDensity();
  const count = Math.min(Math.max(Math.round(rows), 1), 20);
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} aria-busy="true" data-page-body-frame="" data-testid={testId}>
      {tiles && tiles.length ? (
        <KpiStrip label={stripLabel} density={stripDensity ?? pageDensity} loading>
          {tiles.map((tile) => (
            <KpiTile key={tile} label={tile} loading />
          ))}
        </KpiStrip>
      ) : null}
      <div
        className={cn(
          'grid min-w-0 grid-cols-1',
          PANEL_GAP,
          columns === 2 && (twoColumnFrom === 'lg' ? 'lg:grid-cols-2' : 'xl:grid-cols-2'),
        )}
      >
        {panels.map((kind, index) => {
          const first = index === 0;
          const table = kind !== 'chart';
          return (
            <Panel
              key={index}
              as="div"
              padding="none"
              className={cn(first && leadFullWidth && columns === 2 && (twoColumnFrom === 'lg' ? 'lg:col-span-2' : 'xl:col-span-2'))}
            >
              <LoadingState
                ref={first ? (turn.ref as React.Ref<HTMLDivElement>) : undefined}
                label={label}
                layout={table ? 'table' : 'panel'}
                shape={table ? 'rows' : 'panel'}
                shapeRows={table ? count : undefined}
                presence={first ? turn.presence : 'frame'}
                startedAt={first ? turn.startedAt : undefined}
                style={{ height: frameHeight(kind, count) }}
                className="min-h-0"
              />
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

export default PageBodyFrame;
