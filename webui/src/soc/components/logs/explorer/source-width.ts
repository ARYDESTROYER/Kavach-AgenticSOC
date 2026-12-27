/**
 * The Logs table's Source column width (Round 21 UIG2-D16): wide enough for the longest short
 * name of the searched sources, between 132 and 224 px, when the room the other visible columns
 * and the Message minimum leave holds that width; else 132, since a wider column that still cuts
 * the name only takes room from Message. Pure, no React: the explorer measures the names in the
 * font a rendered cell uses, so a viewer's root font size and text zoom are followed.
 *
 * Names are measured as text (a canvas `measureText`), never parsed or inserted as markup (#9).
 */

export const SOURCE_COL_MIN = 132;
export const SOURCE_COL_MAX = 224;
/** Cell padding (24), mark (16) and gap (6) around the name. */
export const SOURCE_CELL_CHROME = 46;

/**
 * The Source column's width: the widest name among `names` measured by `measure` plus the cell
 * chrome, between 132 and 224 px, when `available` (the region width less the other visible
 * columns and the Message minimum) holds it; otherwise 132, so it never takes room it cannot use
 * to show the name whole, and when the other columns already overflow the region it stays at 132.
 * `available` null (not measured yet) leaves only the 132 to 224 bounds.
 */
export function sourceColumnWidth(
  names: readonly string[],
  available: number | null,
  measure: (text: string) => number,
): number {
  let widest = 0;
  for (const name of names) {
    const w = measure(name);
    if (Number.isFinite(w) && w > widest) widest = w;
  }
  const wanted = Math.min(SOURCE_COL_MAX, Math.max(SOURCE_COL_MIN, Math.ceil(widest + SOURCE_CELL_CHROME)));
  if (available === null || !Number.isFinite(available)) return wanted;
  return wanted <= Math.floor(available) ? wanted : SOURCE_COL_MIN;
}

let context: CanvasRenderingContext2D | null | undefined;

/**
 * The text width of `text` in `font` (a CSS font shorthand read from a rendered cell), from one
 * cached canvas context; `null` where no canvas exists or the context measures 0 (a test
 * environment, a browser that refuses the canvas).
 */
export function measureCellText(text: string, font: string): number | null {
  if (context === undefined) {
    try {
      context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  if (!context) return null;
  try {
    context.font = font;
    const width = context.measureText(text).width;
    return Number.isFinite(width) && width > 0 ? width : null;
  } catch {
    return null;
  }
}

/** The fallback where `measureCellText` returns null: 6.6 px a character at a 12 px font, scaled by the font size. */
export function estimateCellText(text: string, fontSizePx: number): number {
  const size = Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx : 12;
  return text.length * 6.6 * (size / 12);
}
