/**
 * Placeholder geometry (Round 20 CHATUI D8 (e), SPEC 5.2, A18): pure tests of the body
 * height a placeholder reserves, derived from the block's data and the column width with
 * the renderers' own constants. M10 in `measure-chat.mjs` measures the equality in a real
 * browser; these tests pin the derivation and that the renderers read the same constants.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  CASE_ROW_H,
  CHART_CONTROLS_H,
  CHART_PLOT_H,
  CHART_PLOT_H_COMPACT,
  HBAR_ROW_H,
  HEATMAP_CELL_H,
  HEATMAP_HEADER_H,
  KPI_TILE_H,
  LEGEND_GAP_H,
  LEGEND_ITEM_W,
  LEGEND_ROW_H,
  TABLE_HEADER_H,
  TABLE_INLINE_ROWS,
  TABLE_ROW_H,
  TABLE_VIEW_ALL_H,
  TIMELINE_ROW_H,
  kpiColumns,
  legendRows,
  placeholderBodyHeight,
} from '../placeholder-geometry';
import { INLINE_ROWS } from '../renderers/TableView';
import { chartHeight } from '../charts/ChartBlockView';
import type { AnswerBlock } from '../schema';

const series = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `s${i}`, label: `Series ${i}`, values: [1, 2, 3] }));
const chart = (kind: string, n: number, xs = 3) =>
  ({ id: 'c', type: 'chart', kind, unit: 'count', x: { kind: 'category', values: Array.from({ length: xs }, (_, i) => `x${i}`) }, series: series(n) }) as unknown as AnswerBlock;
const table = (rows: number) => ({ id: 't', type: 'table', columns: [{ key: 'a', label: 'A' }], rows: Array.from({ length: rows }, (_, i) => [String(i)]) }) as unknown as AnswerBlock;

describe('chart bodies', () => {
  it('a single-series chart is its control row and its plot', () => {
    expect(placeholderBodyHeight(chart('line', 1), 720)).toBe(CHART_CONTROLS_H + CHART_PLOT_H);
    expect(placeholderBodyHeight(chart('line', 1), 720, { compact: true })).toBe(CHART_CONTROLS_H + CHART_PLOT_H_COMPACT);
  });

  it('adds legend rows by the series count and the width', () => {
    expect(legendRows(1, 720)).toBe(0);
    const perRow = Math.floor(720 / LEGEND_ITEM_W);
    expect(legendRows(perRow, 720)).toBe(1);
    expect(legendRows(perRow + 1, 720)).toBe(2);
    expect(placeholderBodyHeight(chart('bar', 5), 720)).toBe(CHART_CONTROLS_H + CHART_PLOT_H + LEGEND_GAP_H + legendRows(5, 720) * LEGEND_ROW_H);
    // A narrower column wraps the legend onto more rows.
    expect(legendRows(5, 320)).toBeGreaterThan(legendRows(5, 720));
  });

  it('a horizontal bar chart is its rows', () => {
    expect(placeholderBodyHeight(chart('hbar', 1, 6), 720)).toBe(6 * HBAR_ROW_H);
  });
});

describe('table, list, KPI, timeline and heatmap bodies', () => {
  it('a table is its header and min(rows, 10) rows, plus the View all row above 10', () => {
    expect(placeholderBodyHeight(table(3), 720)).toBe(TABLE_HEADER_H + 3 * TABLE_ROW_H);
    expect(placeholderBodyHeight(table(10), 720)).toBe(TABLE_HEADER_H + 10 * TABLE_ROW_H);
    expect(placeholderBodyHeight(table(42), 720)).toBe(TABLE_HEADER_H + TABLE_INLINE_ROWS * TABLE_ROW_H + TABLE_VIEW_ALL_H);
  });

  it('a case list is its rows', () => {
    const list = { id: 'l', type: 'case_list', items: Array.from({ length: 4 }, () => ({})) } as unknown as AnswerBlock;
    expect(placeholderBodyHeight(list, 720)).toBe(4 * CASE_ROW_H);
  });

  it('a KPI group is its tile rows by the strip’s column steps', () => {
    const kpis = (n: number) => ({ id: 'k', type: 'kpi_group', items: Array.from({ length: n }, () => ({})) }) as unknown as AnswerBlock;
    expect(kpiColumns(4, 720)).toBe(4);
    expect(kpiColumns(4, 500)).toBe(2);
    expect(kpiColumns(3, 360)).toBe(1);
    expect(placeholderBodyHeight(kpis(4), 720)).toBe(KPI_TILE_H);
    expect(placeholderBodyHeight(kpis(4), 500)).toBe(2 * KPI_TILE_H);
    expect(placeholderBodyHeight(kpis(5), 720)).toBe(2 * KPI_TILE_H);
  });

  it('a timeline and a heatmap are their rows', () => {
    const timeline = { id: 'tl', type: 'timeline', events: Array.from({ length: 3 }, () => ({})) } as unknown as AnswerBlock;
    expect(placeholderBodyHeight(timeline, 720)).toBe(3 * TIMELINE_ROW_H);
    const heatmap = { id: 'h', type: 'heatmap', y: { values: ['a', 'b'] } } as unknown as AnswerBlock;
    expect(placeholderBodyHeight(heatmap, 720)).toBe(HEATMAP_HEADER_H + 2 * HEATMAP_CELL_H);
  });

  it('never reserves a zero or negative height', () => {
    expect(placeholderBodyHeight(table(0), 720)).toBeGreaterThan(0);
    expect(placeholderBodyHeight(chart('line', 0), null)).toBeGreaterThan(0);
  });
});

describe('the renderers read the same constants', () => {
  it('the table shows TABLE_INLINE_ROWS inline and the chart plots at CHART_PLOT_H', () => {
    expect(INLINE_ROWS).toBe(TABLE_INLINE_ROWS);
    expect(chartHeight(false, false)).toBe(CHART_PLOT_H);
    expect(chartHeight(true, false)).toBe(CHART_PLOT_H_COMPACT);
  });

  it('imports them from placeholder-geometry rather than restating numbers', () => {
    const dir = path.resolve(__dirname, '..');
    const table = readFileSync(path.join(dir, 'renderers/TableView.tsx'), 'utf8');
    const view = readFileSync(path.join(dir, 'charts/ChartBlockView.tsx'), 'utf8');
    expect(table).toMatch(/import \{[^}]*TABLE_INLINE_ROWS[^}]*\} from '\.\.\/placeholder-geometry'/);
    expect(view).toMatch(/import \{[^}]*CHART_PLOT_H[^}]*\} from '\.\.\/placeholder-geometry'/);
  });
});
