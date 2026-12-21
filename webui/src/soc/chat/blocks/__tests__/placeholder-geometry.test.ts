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
  BAR_LIST_GAP,
  BAR_LIST_ROW_H,
  CASE_ROW_H,
  CHART_CONTROLS_H,
  CHART_PLOT_H,
  CHART_PLOT_H_COMPACT,
  ENTITY_FACT_GAP,
  ENTITY_FACT_H,
  ENTITY_GAUGE_H,
  ENTITY_COUNT_TILE_H,
  ENTITY_LINK_H,
  ENTITY_PART_GAP,
  HBAR_AXIS_H,
  HBAR_ROW_H,
  HEATMAP_CELL_H,
  HEATMAP_HEADER_H,
  KPI_TILE_H,
  LEGEND_GAP_H,
  LEGEND_ITEM_W,
  LEGEND_ROW_GAP,
  LEGEND_ROW_H,
  TABLE_HEADER_H,
  TABLE_INLINE_ROWS,
  TABLE_ROW_H,
  TABLE_VIEW_ALL_H,
  TIMELINE_ROW_H,
  TRUNC_NOTE_H,
  REPORT_LEAF_CHROME_H,
  REPORT_SECTION_HEAD_H,
  REPORT_SECTION_SUMMARY_H,
  TEXT_BLOCK_H,
  fitsBarList,
  kpiColumns,
  legendHeight,
  legendRows,
  placeholderBodyHeight,
  truncationNoteHeight,
} from '../placeholder-geometry';
import { INLINE_ROWS } from '../renderers/TableView';
import { chartHeight } from '../charts/ChartBlockView';
import type { AnswerBlock } from '../schema';

const series = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `s${i}`, label: `Series ${i}`, values: [1, 2, 3] }));
const chart = (kind: string, n: number, xs = 3) =>
  ({ id: 'c', type: 'chart', kind, unit: 'count', x: { kind: 'category', values: Array.from({ length: xs }, (_, i) => `x${i}`) }, series: series(n) }) as unknown as AnswerBlock;
const table = (rows: number) => ({ id: 't', type: 'table', columns: [{ key: 'a', label: 'A' }], rows: Array.from({ length: rows }, (_, i) => [String(i)]) }) as unknown as AnswerBlock;

describe('chart bodies', () => {
  it('a zoomable line chart is its control row and its plot; a bar chart its plot', () => {
    expect(placeholderBodyHeight(chart('line', 1, 6), 720)).toBe(CHART_CONTROLS_H + CHART_PLOT_H);
    expect(placeholderBodyHeight(chart('line', 1, 6), 720, { compact: true })).toBe(CHART_CONTROLS_H + CHART_PLOT_H_COMPACT);
    // Fewer than four points: no zoom, so no control row.
    expect(placeholderBodyHeight(chart('line', 1, 3), 720)).toBe(CHART_PLOT_H);
    expect(placeholderBodyHeight(chart('bar', 1), 720)).toBe(CHART_PLOT_H);
  });

  it('adds legend rows as the legend wraps its items at the width', () => {
    expect(legendRows(1, 720)).toBe(0);
    // A 720px block leaves 686px: five 112px items and their 8px gaps fit on one row.
    expect(legendRows(5, 720)).toBe(1);
    expect(legendRows(6, 720)).toBe(2);
    expect(LEGEND_ITEM_W).toBe(112);
    const five = chart('bar', 5);
    const rows = legendRows((five as { series: never }).series, 720, 'count');
    expect(placeholderBodyHeight(five, 720)).toBe(CHART_PLOT_H + legendHeight(rows));
    expect(legendHeight(1)).toBe(LEGEND_GAP_H + LEGEND_ROW_H);
    expect(legendHeight(2)).toBe(LEGEND_GAP_H + 2 * LEGEND_ROW_H + LEGEND_ROW_GAP);
    // A narrower column wraps the legend onto more rows.
    expect(legendRows(5, 320)).toBeGreaterThan(legendRows(5, 720));
  });

  it('uses the caller’s text measure for the wrap', () => {
    const series = (chart('bar', 3) as { series: never }).series;
    expect(legendRows(series, 720, 'count', () => 10)).toBe(1);
    expect(legendRows(series, 720, 'count', () => 400)).toBe(3);
  });

  it('a horizontal bar chart is its bar list, or its drawn rows, axis and legend', () => {
    // One series of ten rows or fewer: the bar list (the renderer's own rule).
    const list = chart('hbar', 1, 6);
    expect(fitsBarList(list as never)).toBe(true);
    expect(placeholderBodyHeight(list, 720)).toBe(6 * BAR_LIST_ROW_H + 5 * BAR_LIST_GAP);
    // Twelve rows: the drawn chart, its rows and its value axis.
    expect(placeholderBodyHeight(chart('hbar', 1, 12), 720)).toBe(12 * HBAR_ROW_H + HBAR_AXIS_H);
    // Two series: taller rows (8px a bar and 10px) and the legend under it.
    const two = chart('hbar', 2, 4);
    const rows = legendRows((two as { series: never }).series, 720, 'count');
    expect(placeholderBodyHeight(two, 720)).toBe(4 * Math.max(HBAR_ROW_H, 2 * 8 + 10) + HBAR_AXIS_H + legendHeight(rows));
  });

  it('adds the cut note unless the caption already states the count', () => {
    const cut = { ...(chart('hbar', 1, 6) as object), truncated: true, total: 40 } as unknown as AnswerBlock;
    expect(truncationNoteHeight(cut)).toBe(TRUNC_NOTE_H);
    expect(placeholderBodyHeight(cut, 720)).toBe(6 * BAR_LIST_ROW_H + 5 * BAR_LIST_GAP + TRUNC_NOTE_H);
    const stated = { ...(cut as object), caption: 'Top 6 of 40 · last 24 hours' } as unknown as AnswerBlock;
    expect(truncationNoteHeight(stated)).toBe(0);
    const stored = { ...(chart('bar', 1) as object), downsampled_for_storage: true } as unknown as AnswerBlock;
    expect(truncationNoteHeight(stored)).toBe(TRUNC_NOTE_H);
  });
});

describe('the entity card (text-driven, outside the claim)', () => {
  const entity = (facts: number, extra: object = {}) =>
    ({
      id: 'e',
      type: 'entity',
      entity: { kind: 'host', value: 'srv-web03' },
      facts: Array.from({ length: facts }, (_, i) => ({ label: `Fact ${i}`, value: 'v' })),
      reputation: [],
      counts: [],
      related_cases: [],
      ...extra,
    }) as unknown as AnswerBlock;

  it('reserves one profile row: facts and Investigate beside the gauge and the counts (6.9, review X3)', () => {
    // The head (value chip, seen line) is the frame's header, not the body.
    const facts7 = 7 * ENTITY_FACT_H + 6 * ENTITY_FACT_GAP;
    const left = facts7 + ENTITY_PART_GAP + ENTITY_LINK_H;
    // The Demo's case entity at 1440 x 900: seven facts and a risk, side by side.
    const demo = entity(7, { first_seen: '2026-12-16T13:28:19Z', last_seen: '2026-12-16T13:28:19Z', risk: 28 });
    expect(placeholderBodyHeight(demo, 776)).toBe(Math.max(left, ENTITY_GAUGE_H));
    // A narrow card stacks the right side under a top rule (16px, the rule, 8px).
    expect(placeholderBodyHeight(demo, 340)).toBe(left + 16 + 1 + 8 + ENTITY_GAUGE_H);
    // The entity answer: two facts beside two count tiles.
    const counts = entity(2, { counts: [{ key: 'a', label: 'Records', value: 12 }, { key: 'b', label: 'Sources answered', value: 6 }] });
    expect(placeholderBodyHeight(counts, 776)).toBe(
      Math.max(2 * ENTITY_FACT_H + ENTITY_FACT_GAP + ENTITY_PART_GAP + ENTITY_LINK_H, ENTITY_COUNT_TILE_H),
    );
    // A "Kind" fact repeats the token and is not listed.
    expect(placeholderBodyHeight(entity(2, { facts: [{ label: 'Kind', value: 'host' }, { label: 'Case', value: 'x' }] }), 776)).toBe(
      ENTITY_FACT_H + ENTITY_PART_GAP + ENTITY_LINK_H,
    );
  });
});

describe('table, list, KPI, timeline and heatmap bodies', () => {
  it('a table is its header and min(rows, 10) rows, plus the View all row above 10', () => {
    expect(placeholderBodyHeight(table(3), 720)).toBe(TABLE_HEADER_H + 3 * TABLE_ROW_H);
    expect(placeholderBodyHeight(table(10), 720)).toBe(TABLE_HEADER_H + 10 * TABLE_ROW_H);
    expect(placeholderBodyHeight(table(42), 720)).toBe(TABLE_HEADER_H + TABLE_INLINE_ROWS * TABLE_ROW_H + TABLE_VIEW_ALL_H);
  });

  it('a case list is its rows on the panel, hairlines between them (review X4)', () => {
    const list = { id: 'l', type: 'case_list', items: Array.from({ length: 4 }, () => ({})) } as unknown as AnswerBlock;
    expect(placeholderBodyHeight(list, 720)).toBe(4 * CASE_ROW_H - 1);
  });

  it('a KPI group is its tile rows by the strip’s column steps', () => {
    const kpis = (n: number) => ({ id: 'k', type: 'kpi_group', items: Array.from({ length: n }, () => ({})) }) as unknown as AnswerBlock;
    // The strip's steps over the body's width plus its 24px overhang (`kpiGridColumns`).
    expect(kpiColumns(4, 720)).toBe(4);
    expect(kpiColumns(4, 500)).toBe(2);
    expect(kpiColumns(3, 360)).toBe(1);
    expect(kpiColumns(5, 720)).toBe(3);
    expect(placeholderBodyHeight(kpis(4), 720)).toBe(KPI_TILE_H);
    expect(placeholderBodyHeight(kpis(4), 500)).toBe(2 * KPI_TILE_H + 1);
    expect(placeholderBodyHeight(kpis(5), 720)).toBe(2 * KPI_TILE_H + 1);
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

describe('a Brief placeholder (typical, outside the claim)', () => {
  it('reserves its sections and each leaf\'s own body, not one fixed text height (M1 (c))', async () => {
    const { galleryBlock } = await import('../__fixtures__/gallery');
    const brief = galleryBlock('shift-brief') as Extract<AnswerBlock, { type: 'report' }>;
    const width = 768;
    const leafWidth = width - 2 * 20;
    const expected = brief.sections.reduce(
      (h, section) =>
        h +
        REPORT_SECTION_HEAD_H +
        (section.summary ? REPORT_SECTION_SUMMARY_H : 0) +
        section.blocks.reduce((sum, leaf) => sum + placeholderBodyHeight(leaf, leafWidth) - truncationNoteHeight(leaf) + REPORT_LEAF_CHROME_H, 0),
      0,
    );
    const body = placeholderBodyHeight(brief, width) - truncationNoteHeight(brief);
    expect(body).toBe(Math.max(TEXT_BLOCK_H, expected));
    // A Brief of several sections is far taller than the fixed text body part 2 reserved.
    expect(brief.sections.length).toBeGreaterThan(2);
    expect(body).toBeGreaterThan(TEXT_BLOCK_H * 3);
  });
});
