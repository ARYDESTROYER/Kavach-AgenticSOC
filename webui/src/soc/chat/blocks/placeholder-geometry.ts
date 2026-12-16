/**
 * Placeholder geometry (Round 20 CHATUI D8 (e), SPEC 5.2). Pure, in the chat ROUTE chunk:
 * the height a block's body will take, so the placeholder a message draws while the lazy
 * blocks chunk loads holds the resolved block's box and nothing below it moves when the
 * chunk lands. The renderers read the same constants (the chart's plot height, the table's
 * inline row count), so the two can only change together; the numbers below are the
 * renderers' own boxes as `measure-chat.mjs` M10 measured them in a browser.
 *
 * Fixed-geometry blocks are derived from their data and the block's width: a chart is its
 * control row (a zoomable line or a chart that can be grouped), its plot and its legend rows
 * (the items laid out as the legend's flex wrap lays them out, their widths measured by the
 * caller's `measure` when it has one); a horizontal bar chart is its bar list (one series,
 * ten rows or fewer) or its drawn rows, axis and legend; a table is its header and
 * min(rows, 10) rows (a row with a severity or verdict badge is 2px taller), the kind view
 * above a table of two kinds or more and the "View all" row above 10; a case list its rows;
 * a KPI group its tile rows at the strip's column steps (`kpiGridColumns`); Records by kind
 * its bar and entries. A cut block adds the "Showing top" note under its body. Blocks whose
 * height follows their text (Brief, markdown, ATT&CK, comparison, guide, timeline, a case
 * list or an event list on a phone) reserve a typical height, and an entity card reserves
 * its parts with one line a fact; they are outside the equality claim, and for them the
 * restore reveal and the follow-the-bottom rule apply.
 */
import { RECORD_KIND_COLUMN, isRecordKindDimension, recordKindOf, recordKindOfCell } from '../record-kind-words';
import { captionStatesCount } from './format';
import type { AnswerBlock, ChartBlock, TableBlock } from './schema';

/** A Cartesian chart's plot (the SVG), in the conversation and in the embed. */
export const CHART_PLOT_H = 200;
export const CHART_PLOT_H_COMPACT = 168;
/** The chart's one control row (Group by, the zoom hint): 28px and 4px under it. */
export const CHART_CONTROLS_H = 32;
/** The y axis title row above the plot. */
export const CHART_Y_LABEL_H = 18;
/** The legend: 6px above it, 24px rows 2px apart, items 8px apart. */
export const LEGEND_GAP_H = 6;
export const LEGEND_ROW_H = 24;
export const LEGEND_ROW_GAP = 2;
export const LEGEND_ITEM_GAP = 8;
/** The legend's own overhang (`-ms-1.5`) widens its line by 6px. */
export const LEGEND_OVERHANG = 6;
/** An estimated width per legend item when only a series count is known. */
export const LEGEND_ITEM_W = 112;
/** The bar list (one series, ten rows or fewer): a row (its label line, 4px, the bar and
 * its value) and the 12px between rows. */
export const BAR_LIST_ROW_H = 38;
export const BAR_LIST_GAP = 12;
/** The drawn horizontal bar chart: a row (one series), its value axis, and the reference
 * line's label row above the rows. `HBarChart` reads these. */
export const HBAR_ROW_H = 26;
export const HBAR_AXIS_H = 18;
export const HBAR_REF_LABEL_H = 14;
/** The note under a cut block ("Showing top 10 of 40"): 6px above a 16px line. */
export const TRUNC_NOTE_H = 22;
/** The entity card (text-driven, outside the claim; 6.9, review X3). Its head (the value
 * chip and the seen line) is the frame's header; the body is ONE profile row: fact rows of
 * 18px 8px apart and the Investigate link 12px under them on the left, the risk gauge and
 * the count tiles on the right; below a 34rem card the right side stacks under a top rule
 * (16px gap, the rule and 8px). Reputation and related cases follow, 16px apart. */
export const ENTITY_FACT_H = 18;
export const ENTITY_FACT_GAP = 8;
export const ENTITY_GAUGE_H = 92;
export const ENTITY_PART_GAP = 12;
export const ENTITY_LINK_H = 28;
/** A count tile (label, numeral, its two-line context slot). */
export const ENTITY_COUNT_TILE_H = 94;
/** The card's parts are 16px apart (`gap-4`). */
const ENTITY_SECTION_GAP = 16;
/** The profile row lays out side by side from a 34rem card. */
const ENTITY_ROW_W = 544;
/** A reputation or related-case section: its 20px heading, then rows. */
const ENTITY_SECTION_HEAD_H = 20;
const ENTITY_REPUTATION_ROW_H = 29;
const ENTITY_RELATED_ROW_H = 20;
/** The table: its header row and one body row (`py-2.5`, a 20px line, a hairline). */
export const TABLE_HEADER_H = 35;
export const TABLE_ROW_H = 41;
/** A row holding a severity or verdict badge (22px tall). */
export const TABLE_BADGE_ROW_H = 43;
/** Rows a table shows inline (TableView's `INLINE_ROWS`). */
export const TABLE_INLINE_ROWS = 10;
/** The "Showing 10 of N rows · View all" row and the 6px above it. */
export const TABLE_VIEW_ALL_H = 34;
/** The kind view over a table of two kinds or more: one row (wide), two lines (narrow). */
export const KIND_VIEW_H = 40;
export const KIND_VIEW_NARROW_H = 64;
/** A case list row and the hairline above it (review X4: rows on the panel, no box of
 * their own, so the first row has no hairline). */
export const CASE_ROW_H = 39;
/** A KPI strip tile (label, numeral); tile rows are 1px apart. */
export const KPI_TILE_H = 102;
/** Records by kind: the 10px bar and 12px gap, one 20px entry row (wide) or a row each. */
export const KIND_SHARE_DESKTOP_H = 42;
export const KIND_SHARE_ROW_H = 20;
export const KIND_SHARE_ROW_GAP = 8;
/**
 * A Brief's body, typical (outside the claim: its prose and its leaves' text can wrap): each
 * section's heading, its summary line when it has one, and each leaf's own placeholder body
 * with the caption and gap a nested leaf draws. A fixed text height for the whole Brief
 * (part 2) was some 2,000 px short of a case brief, so the answer's foot moved off the lane
 * when it landed on a deep link (M1 (c)).
 */
export const REPORT_SECTION_HEAD_H = 44;
export const REPORT_SECTION_SUMMARY_H = 24;
export const REPORT_LEAF_CHROME_H = 56;

/** A typical text-driven body (entity, notes): outside the equality claim. */
export const TEXT_BLOCK_H = 160;
/** A timeline row (text-driven, outside the claim). */
export const TIMELINE_ROW_H = 48;
/** A heatmap's header and cell rows. */
export const HEATMAP_HEADER_H = 24;
export const HEATMAP_CELL_H = 24;

/** The frame's side padding at a block column width (`BLOCK_FRAME` switches at 28rem). */
export function framePadding(width: number | null): number {
  return (width ?? 768) >= 448 ? 20 : 16;
}

/** The body's inner width: the block's width less the frame's side padding. */
export function innerWidth(width: number | null): number {
  const w = width ?? 768;
  return Math.max(0, w - 2 * framePadding(w));
}

/** KPI tile columns by count and width (KpiTile's `kpiGridColumns` steps). */
export function kpiColumns(count: number, width: number | null): number {
  const n = Math.max(1, Math.floor(count));
  // The tiles' grid is 24px wider than the body (`-mx-3`); its container queries in rem.
  const w = innerWidth(width) + 24;
  const at = (rem: number) => w >= rem * 16;
  switch (n) {
    case 1:
      return 1;
    case 2:
      return at(20) ? 2 : 1;
    case 3:
      return at(30) ? 3 : 1;
    case 4:
    case 7:
    case 8:
      return at(40) ? 4 : at(20) ? 2 : 1;
    case 5:
      return at(50) ? 5 : at(30) ? 3 : at(20) ? 2 : 1;
    case 9:
      return at(30) ? 3 : at(20) ? 2 : 1;
    case 10:
      return at(50) ? 5 : at(20) ? 2 : 1;
    default:
      return at(60) ? 6 : at(30) ? 3 : at(20) ? 2 : 1;
  }
}

/** Measures text at 12px medium (the caller's canvas, else an estimate). */
export type TextMeasure = (text: string) => number;

/** About 6.6px a character at 12px Inter medium. */
const estimate: TextMeasure = (text) => text.length * 6.6;

/** The total the legend prints for a series (whole, grouped; a count only; D36). */
function seriesTotal(values: ReadonlyArray<number | null>, unit: string | undefined): string | null {
  if (unit && unit !== 'count') return null;
  let sum = 0;
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) sum += v;
  return Math.round(sum).toLocaleString('en-GB');
}

/**
 * Legend rows at a block width, as the legend's flex wrap lays its items out. Given a
 * count only, each item is LEGEND_ITEM_W wide.
 */
export function legendRows(
  series: ChartBlock['series'] | number,
  width: number | null,
  unit?: string,
  measure: TextMeasure = estimate,
): number {
  const line = innerWidth(width) + LEGEND_OVERHANG;
  if (typeof series === 'number') {
    if (series <= 1) return 0;
    const perRow = Math.max(1, Math.floor((line + LEGEND_ITEM_GAP) / (LEGEND_ITEM_W + LEGEND_ITEM_GAP)));
    return Math.ceil(series / perRow);
  }
  if (series.length <= 1) return 0;
  let rows = 1;
  let used = 0;
  for (const s of series) {
    const total = seriesTotal(s.values, unit);
    // 12px padding, a 14px glyph (a swatch and gap take the same), 6px gaps, label, total.
    const item = 12 + 14 + 6 + measure(s.label) + (total ? 6 + measure(total) : 0);
    const next = used ? used + LEGEND_ITEM_GAP + item : item;
    if (used && next > line) {
      rows += 1;
      used = item;
    } else used = next;
  }
  return rows;
}

/** A legend's height for a number of rows. */
export function legendHeight(rows: number): number {
  return rows ? LEGEND_GAP_H + rows * LEGEND_ROW_H + (rows - 1) * LEGEND_ROW_GAP : 0;
}

/** Whether a chart can be grouped by a coarser period (rebin's own rule, without its zone check). */
function canRebin(block: ChartBlock): boolean {
  const bucket = block.x.bucket;
  if (block.x.kind !== 'time' || !bucket || !['1h', '1d', '1M', '1q'].includes(bucket)) return false;
  if (block.x.values.length < 2) return false;
  return (block.allowed_rebin ?? []).some((b) => ['1d', '1w', '1M', '1q', '1y'].includes(b));
}

function isNum(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** The bar list applies (BLOCKS.md: one series, ten rows or fewer, no axis needed). */
export function fitsBarList(block: ChartBlock): boolean {
  return (
    block.series.length === 1 &&
    block.x.values.length <= 10 &&
    !block.drill &&
    !block.reference &&
    block.series[0].values.every((v) => isNum(v) && v >= 0)
  );
}

/** The number a block shows of its items (BlockCard's `shownCount`, for the cut note). */
function shownItems(block: AnswerBlock): number {
  switch (block.type) {
    case 'chart':
      return block.x.values.length;
    case 'heatmap':
      return block.y.values.length;
    case 'table':
      return block.rows.length;
    case 'case_list':
    case 'kpi_group':
    case 'citations':
      return block.items.length;
    case 'timeline':
      return block.events.length;
    case 'mitre':
      return block.techniques.length;
    case 'report':
      return block.sections.length;
    default:
      return 0;
  }
}

/**
 * The note under the body ("Showing top 10 of 40", "Downsampled for saved history"),
 * drawn unless the caption already states the count, as BlockCard draws it.
 */
export function truncationNoteHeight(block: AnswerBlock): number {
  const b = block as AnswerBlock & { truncated?: boolean; total?: number | null; downsampled_for_storage?: boolean };
  const cut = Boolean(b.truncated) && !captionStatesCount(b.caption, b.truncated ? shownItems(block) : 0, b.total ?? null);
  return cut || b.downsampled_for_storage ? TRUNC_NOTE_H : 0;
}

/** A horizontal bar chart's body: the bar list, or the drawn rows, axis and legend. */
function hbarHeight(block: ChartBlock, width: number | null, measure: TextMeasure | undefined): number {
  const n = Math.max(1, block.x.values.length);
  if (fitsBarList(block)) return n * BAR_LIST_ROW_H + (n - 1) * BAR_LIST_GAP;
  const m = Math.max(1, block.series.length);
  const rowH = m > 1 ? Math.max(HBAR_ROW_H, m * 8 + 10) : HBAR_ROW_H;
  const padTop = block.reference?.axis === 'y' ? HBAR_REF_LABEL_H : 0;
  return padTop + n * rowH + HBAR_AXIS_H + legendHeight(legendRows(block.series, width, block.unit, measure));
}

/** A typical entity card from its parts (its fact values can wrap: outside the claim). */
function entityHeight(block: Extract<AnswerBlock, { type: 'entity' }>, width: number | null): number {
  const facts = block.facts.filter((f) => f.label.trim().toLowerCase() !== 'kind').length;
  const factsH = facts ? facts * ENTITY_FACT_H + (facts - 1) * ENTITY_FACT_GAP : 0;
  const left = factsH + (factsH ? ENTITY_PART_GAP : 0) + ENTITY_LINK_H;
  const risk = typeof block.risk === 'number';
  const counts = block.counts?.length ?? 0;
  const right = Math.max(risk ? ENTITY_GAUGE_H : 0, counts ? ENTITY_COUNT_TILE_H : 0);
  const profile =
    innerWidth(width) >= ENTITY_ROW_W ? Math.max(left, right) : left + (right ? ENTITY_SECTION_GAP + 1 + 8 + right : 0);
  const parts = [profile];
  const reputation = block.reputation?.length ?? 0;
  if (reputation) parts.push(ENTITY_SECTION_HEAD_H + reputation * ENTITY_REPUTATION_ROW_H);
  const related = block.related_cases?.length ?? 0;
  if (related) parts.push(ENTITY_SECTION_HEAD_H + related * ENTITY_RELATED_ROW_H + (related - 1) * 4);
  return parts.reduce((a, h) => a + h, 0) + (parts.length - 1) * ENTITY_SECTION_GAP;
}

/** Records by kind (D33): LOGS's dimension, one series and only kind words. */
function isKindShare(block: ChartBlock): boolean {
  return (
    block.x.kind === 'category' &&
    isRecordKindDimension(block.x.label) &&
    block.series.length === 1 &&
    block.x.values.length > 0 &&
    block.x.values.every((v) => recordKindOf(v) !== null)
  );
}

/** The kinds a table's Kind column holds, read through the one adapter (review C2). */
function tableKinds(block: TableBlock): number {
  const at = block.columns.findIndex((c) => c.key === RECORD_KIND_COLUMN);
  if (at < 0) return 0;
  const kinds = new Set<string>();
  for (const row of block.rows) {
    const kind = recordKindOfCell(row[at]);
    if (kind) kinds.add(kind);
  }
  return kinds.size;
}

/** The body height a block's placeholder reserves (the frame's header excluded). */
export function placeholderBodyHeight(
  block: AnswerBlock,
  width: number | null,
  opts: { compact?: boolean; measure?: TextMeasure } = {},
): number {
  return bodyHeight(block, width, opts) + truncationNoteHeight(block);
}

function bodyHeight(
  block: AnswerBlock,
  width: number | null,
  { compact = false, measure }: { compact?: boolean; measure?: TextMeasure },
): number {
  switch (block.type) {
    case 'chart': {
      if (isKindShare(block)) {
        const n = new Set(block.x.values.map((v) => recordKindOf(v))).size;
        return innerWidth(width) >= 480 ? KIND_SHARE_DESKTOP_H : 22 + n * KIND_SHARE_ROW_H + (n - 1) * KIND_SHARE_ROW_GAP;
      }
      if (block.kind === 'hbar') return hbarHeight(block, width, measure);
      if (block.kind === 'funnel') return Math.min(12, Math.max(1, block.x.values.length)) * 28;
      if (block.kind === 'donut') return compact ? 136 : 160;
      if (block.kind === 'sparkline') return 48;
      const zoomable = (block.kind === 'line' || block.kind === 'area') && block.x.values.length >= 4;
      const controls = zoomable || canRebin(block) ? CHART_CONTROLS_H : 0;
      const yLabel = block.y_label ? CHART_Y_LABEL_H : 0;
      const plot = compact ? CHART_PLOT_H_COMPACT : CHART_PLOT_H;
      return controls + yLabel + plot + legendHeight(legendRows(block.series, width, block.unit, measure));
    }
    case 'heatmap':
      return HEATMAP_HEADER_H + Math.max(1, block.y.values.length) * HEATMAP_CELL_H;
    case 'table': {
      const shown = Math.min(TABLE_INLINE_ROWS, Math.max(1, block.rows.length));
      const badge = block.columns.some((c) => c.type === 'severity' || c.type === 'verdict');
      const kinds = tableKinds(block) >= 2 ? (innerWidth(width) >= 480 ? KIND_VIEW_H : KIND_VIEW_NARROW_H) : 0;
      return (
        kinds +
        TABLE_HEADER_H +
        shown * (badge ? TABLE_BADGE_ROW_H : TABLE_ROW_H) +
        (block.rows.length > TABLE_INLINE_ROWS ? TABLE_VIEW_ALL_H : 0)
      );
    }
    case 'case_list':
      return Math.min(TABLE_INLINE_ROWS, Math.max(1, block.items.length)) * CASE_ROW_H - 1;
    case 'kpi_group': {
      const cols = kpiColumns(block.items.length, width);
      const rows = Math.ceil(Math.max(1, block.items.length) / cols);
      return rows * KPI_TILE_H + (rows - 1);
    }
    case 'timeline':
      return Math.min(TABLE_INLINE_ROWS, Math.max(1, block.events.length)) * TIMELINE_ROW_H;
    case 'entity':
      return entityHeight(block, width);
    case 'report': {
      const leafWidth = innerWidth(width);
      const sections = block.sections.map(
        (section) =>
          REPORT_SECTION_HEAD_H +
          (section.summary ? REPORT_SECTION_SUMMARY_H : 0) +
          section.blocks.reduce((h, leaf) => h + bodyHeight(leaf, leafWidth, { compact, measure }) + REPORT_LEAF_CHROME_H, 0),
      );
      return Math.max(TEXT_BLOCK_H, sections.reduce((a, h) => a + h, 0));
    }
    case 'markdown':
    case 'callout':
      return 48;
    default:
      return TEXT_BLOCK_H;
  }
}
