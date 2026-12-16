/**
 * Placeholder geometry (Round 20 CHATUI D8 (e), SPEC 5.2). Pure, in the chat ROUTE chunk:
 * the height a block's body will take, so the placeholder a message draws while the lazy
 * blocks chunk loads holds the resolved block's box and nothing below it moves when the
 * chunk lands. The renderers read the same constants (the chart's plot height, the table's
 * inline row count), so the two can only change together.
 *
 * Fixed-geometry blocks are derived from their data and the column width: a chart is its
 * control row, its plot and its legend rows (from the series count and the width); a table
 * or case list is its header and min(rows, 10) rows, plus the "View all" row above 10; a
 * KPI group is its tile rows (`kpiGridColumns` steps) times the tile height; a timeline its
 * rows; a heatmap its header and rows. Blocks whose height follows their text (entity,
 * Brief, markdown, ATT&CK, comparison, guide) reserve a typical height and are outside the
 * equality claim; for them the restore reveal and the follow-the-bottom rule apply. M10 in
 * `measure-chat.mjs` measures the equality in a real browser.
 */
import type { AnswerBlock } from './schema';

/** A Cartesian chart's plot (the SVG), in the conversation and in the embed. */
export const CHART_PLOT_H = 200;
export const CHART_PLOT_H_COMPACT = 168;
/** The chart's one control row (Group by, the zoom hint): 28px and 4px under it. */
export const CHART_CONTROLS_H = 32;
/** One legend row, and the gap above the legend. */
export const LEGEND_ROW_H = 20;
export const LEGEND_GAP_H = 6;
/** The width one legend item takes on average (glyph, word, total, the 20px gap). */
export const LEGEND_ITEM_W = 112;
/** A horizontal bar chart's row. */
export const HBAR_ROW_H = 28;
/** The table: its header row, one body row (`py-2.5`, a 13/18 line, a hairline). */
export const TABLE_HEADER_H = 33;
export const TABLE_ROW_H = 39;
/** Rows a table shows inline (TableView's `INLINE_ROWS`). */
export const TABLE_INLINE_ROWS = 10;
/** The "Showing 10 of N rows · View all" row. */
export const TABLE_VIEW_ALL_H = 34;
/** A case list row. */
export const CASE_ROW_H = 56;
/** A KPI strip tile (label, numeral, caption). */
export const KPI_TILE_H = 84;
/** A timeline row. */
export const TIMELINE_ROW_H = 48;
/** A heatmap's header and cell rows. */
export const HEATMAP_HEADER_H = 24;
export const HEATMAP_CELL_H = 24;
/** Records by kind: the 8px bar, the gap, one entry row (desktop), a row each (phone). */
export const KIND_SHARE_DESKTOP_H = 42;
export const KIND_SHARE_ROW_H = 28;
/** A typical text-driven body (entity, Brief, notes): outside the equality claim. */
export const TEXT_BLOCK_H = 160;

/** KPI tile columns by count and width (the Overview's `kpiGridColumns` steps). */
export function kpiColumns(count: number, width: number | null): number {
  const w = width ?? 768;
  const max = w >= 640 ? 4 : w >= 420 ? 2 : 1;
  if (count <= max) return Math.max(1, count);
  if (count === 4 && max >= 2) return max >= 4 ? 4 : 2;
  return max;
}

/** Legend rows for a number of series at a width. */
export function legendRows(series: number, width: number | null): number {
  if (series <= 1) return 0;
  const perRow = Math.max(1, Math.floor((width ?? 768) / LEGEND_ITEM_W));
  return Math.ceil(series / perRow);
}

/** The body height a block's placeholder reserves (the frame's header excluded). */
export function placeholderBodyHeight(block: AnswerBlock, width: number | null, { compact = false } = {}): number {
  switch (block.type) {
    case 'chart': {
      if (block.kind === 'hbar' || block.kind === 'funnel') {
        return Math.min(12, Math.max(1, block.x.values.length)) * HBAR_ROW_H;
      }
      if (block.kind === 'donut') return compact ? 136 : 160;
      if (block.kind === 'sparkline') return 48;
      const rows = legendRows(block.series.length, width);
      const plot = compact ? CHART_PLOT_H_COMPACT : CHART_PLOT_H;
      return CHART_CONTROLS_H + plot + (rows ? LEGEND_GAP_H + rows * LEGEND_ROW_H : 0);
    }
    case 'heatmap':
      return HEATMAP_HEADER_H + Math.max(1, block.y.values.length) * HEATMAP_CELL_H;
    case 'table': {
      const shown = Math.min(TABLE_INLINE_ROWS, Math.max(1, block.rows.length));
      return TABLE_HEADER_H + shown * TABLE_ROW_H + (block.rows.length > TABLE_INLINE_ROWS ? TABLE_VIEW_ALL_H : 0);
    }
    case 'case_list':
      return Math.min(TABLE_INLINE_ROWS, Math.max(1, block.items.length)) * CASE_ROW_H;
    case 'kpi_group': {
      const cols = kpiColumns(block.items.length, width);
      return Math.ceil(Math.max(1, block.items.length) / cols) * KPI_TILE_H;
    }
    case 'timeline':
      return Math.min(TABLE_INLINE_ROWS, Math.max(1, block.events.length)) * TIMELINE_ROW_H;
    case 'markdown':
    case 'callout':
      return 48;
    default:
      return TEXT_BLOCK_H;
  }
}
