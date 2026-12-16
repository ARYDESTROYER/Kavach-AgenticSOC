/**
 * The conversation lane and its one column (Round 20 CHATUI D2, D3; it replaces the
 * Round 13 left-anchored reading column and its block hang).
 *
 *   gutter │◀────────────── data lane L = min(conversation − 2·gutter, cap) ──────────────▶│ gutter
 *          │              ┌──────────── column C = 48rem, centred ────────────┐          │
 *          │              │ the process line, prose (≤ 40rem from the edge),  │          │
 *          │              │ notices, the action row, follow-ups, the composer │          │
 *          │              │ every block, the question bubble (end edge)       │          │
 *          │              └────────────────────────────────────────────────────┘          │
 *          │ a WIDE block breaks out to the whole data lane only when L ≥ C + 8rem          │
 *
 * ONE edge: every element of a conversation starts on the column's start edge, and the
 * bubble, the composer and every block that does not break out end on its end edge.
 * Text outside a box starts on the edge; a box spans the column and pads its own text.
 * There is no hang and no text inset.
 *
 * The host (ChatWorkspace) sets the variables on the conversation section:
 *   --chat-col 48rem, --chat-align center, --chat-prose 40rem, --chat-block-ms (the
 *   margin that centres a column-wide block in the data lane), and, from the measured
 *   lane width (`wideBreaksOut`), --chat-wide-max / --chat-wide-ms for wide blocks.
 * Without a host (the Case Manager embed, D20) every variable falls back to today's
 * geometry: a 42rem column on the lane's start edge, wide blocks the whole lane, prose
 * the whole column.
 *
 * Three tracks: two side tracks of at least the gutter that share any free space (so the
 * lane is centred once it reaches its cap), and the lane itself, which grows to the cap
 * (the viewer's width preference, `--chat-lane-max`). Exchanges and messages repeat the
 * lane tracks (messages subgrid their exchange), so every row of every turn shares the
 * same edges as the composer below (which uses the same grid).
 */

/** The three tracks (shared by the lane grid and every exchange). */
const LANE_TRACKS =
  'grid-cols-[minmax(var(--chat-gutter,0px),1fr)_minmax(0,var(--chat-lane-max,100%))_minmax(var(--chat-gutter,0px),1fr)]';

/** The lane grid (transcript and composer area). */
export const LANE_GRID = `grid ${LANE_TRACKS}`;

/** A message (or the log): spans its grid and reuses that grid's columns. */
export const LANE_SUBGRID = 'col-span-full grid grid-cols-subgrid';

/**
 * One exchange: spans the lane with its OWN copy of the lane tracks instead of a
 * subgrid. An older exchange gets `content-visibility: auto`, whose layout containment
 * makes a grid an independent formatting context, and CSS Grid 2 then computes
 * `subgrid` to `none`; an independent grid with the same track list over the same width
 * resolves to the same edges, so its children (the user bubble, and the message as a
 * subgrid OF THE EXCHANGE) still line up with the composer.
 */
export const LANE_EXCHANGE = `col-span-full grid ${LANE_TRACKS}`;

/** The whole data lane, edge to edge (wide blocks, the "Show earlier messages" row). */
export const LANE_COL = 'col-start-2 col-end-3 min-w-0';

/**
 * The column (D2): `--chat-col` wide, aligned by `--chat-align`. The Workspace sets
 * 48rem and `center`; the Case Manager embed sets nothing and keeps 42rem on the start
 * edge (D20). Literal, so Tailwind's compiler sees it.
 */
export const CHAT_COL =
  'col-start-2 col-end-3 w-full min-w-0 max-w-[var(--chat-col,42rem)] [justify-self:var(--chat-align,start)]';

/** The Round 13 name of the column, kept for the modules and tests that import it. */
export const READING_COL = CHAT_COL;

/**
 * The Case Manager embed's column, byte for byte as before Round 20 (D20): `CaseChat.tsx`
 * imports it for its chip row and composer, and `CaseChat.width.test.tsx` pins it.
 */
export const CONTENT_COL = 'col-start-2 col-end-3 min-w-0 w-full max-w-[42rem] justify-self-start';

/** The Workspace column in rem and px (D2). */
export const COLUMN_MEASURE = '48rem';
export const COLUMN_PX = 768;
/** The Workspace prose measure from the column edge (D2), in rem and px. */
export const PROSE_MEASURE = '40rem';
export const PROSE_PX = 640;
/** The embed's column when no host sets `--chat-col` (D20). */
export const EMBED_COLUMN_PX = 672;

/**
 * Answer prose (and model-written `markdown` blocks) at the prose measure, from the
 * column's start edge. Without a host it fills its column (the embed, D20).
 */
export const PROSE_COL = 'max-w-[var(--chat-prose,100%)]';

/**
 * The block column (D2, D3, D6): the whole data lane, and each block of the lazy
 * AnswerBlocks list (`[&>*>*]`) placed in it. A block that is not WIDE (and the shared
 * scope line) is the column's width, on the column's start edge (`--chat-block-ms`
 * centres it in the lane where the column is centred). A WIDE block takes
 * `--chat-wide-max` from `--chat-wide-ms`: the whole data lane where the lane is at least
 * the column plus 8rem (`wideBreaksOut`), else the column, like any other block. A
 * model-written `markdown` block is prose: the prose measure from the column edge. No
 * block hangs into the gutter. Without a host: compact blocks 42rem on the start edge,
 * wide blocks the whole lane (the embed's geometry, D20).
 *
 * Selectors are written so no two of them tie on a property: every max-width rule
 * matches a different attribute value, the markdown rule adds a second attribute (so it
 * outranks the compact rule it refines), and the wide margin rule outranks the general
 * one by its attribute. Literals, so Tailwind's compiler sees them.
 */
export const BLOCK_PLACEMENT = [
  '[&>*>*]:[margin-inline-start:var(--chat-block-ms,0px)]',
  '[&>*>*[data-block-width=compact]]:max-w-[var(--chat-col,42rem)]',
  '[&>*>*[data-scope-line]]:max-w-[var(--chat-col,42rem)]',
  '[&>*>*[data-block-width=compact][data-block-type=markdown]]:max-w-[var(--chat-prose,38rem)]',
  '[&>*>*[data-block-width=wide]]:max-w-[var(--chat-wide-max,100%)]',
  '[&>*>*[data-block-width=wide]]:[margin-inline-start:var(--chat-wide-ms,var(--chat-block-ms,0px))]',
].join(' ');

/** The block column: the data lane, its blocks placed by {@link BLOCK_PLACEMENT}. */
export const BLOCKS_COL = `col-start-2 col-end-3 w-full min-w-0 ${BLOCK_PLACEMENT}`;

/** The Round 13 name of the block column, kept for the tests that import it. */
export const WIDE_COL = BLOCKS_COL;

/** The lane gutter (the host sets it as `--chat-gutter`). */
export const LANE_GUTTER = 'clamp(1rem, 2.5cqi, 2.5rem)';

/** A wide block leaves the column only from a lane this much wider than it (8rem, D3). */
export const BREAKOUT_EXTRA_PX = 128;

/** The lane gutter for a conversation width (`clamp(1rem, 2.5cqi, 2.5rem)`). */
export function laneGutterPx(conversation: number): number {
  return Math.min(40, Math.max(16, conversation * 0.025));
}

/* -------------------------------------------------------------------------- */
/* The per-viewer width preference.                                            */
/* -------------------------------------------------------------------------- */

export type ChatLaneWidth = 'comfortable' | 'wide' | 'full';

export const LANE_WIDTHS: readonly ChatLaneWidth[] = ['comfortable', 'wide', 'full'];

/**
 * Full width is the default (Round 12 final review, operator ask 1: the chat uses the
 * whole screen when the side menus are collapsed; amends D12's "Wide (default)"). Only a
 * viewer who never chose gets it: a stored Comfortable or Wide choice is kept.
 */
export const DEFAULT_LANE_WIDTH: ChatLaneWidth = 'full';

/**
 * The data lane's cap per preference (`--chat-lane-max`, D3): Comfortable is the column
 * itself, Wide 72rem, Full width the whole conversation. Text never follows it.
 */
export const LANE_MAX: Record<ChatLaneWidth, string> = {
  comfortable: '48rem',
  wide: '72rem',
  full: '100%',
};

/** The caps in px (Full width: no cap). */
export const LANE_MAX_PX: Record<ChatLaneWidth, number> = {
  comfortable: 768,
  wide: 1152,
  full: Number.POSITIVE_INFINITY,
};

/** Menu labels and one-line descriptions (sentence case). */
export const LANE_WIDTH_LABEL: Record<ChatLaneWidth, string> = {
  comfortable: 'Comfortable',
  wide: 'Wide',
  full: 'Full width',
};

/** One line each in the View group: the choice says how wide data may grow (D3). */
export const LANE_WIDTH_HINT: Record<ChatLaneWidth, string> = {
  comfortable: 'Charts and tables stay in the column',
  wide: 'Charts and tables wider, centred',
  full: 'Charts and tables fill the space (default)',
};

/** From this lane width a choice can change anything: the column plus 8rem (56rem). */
export const LANE_CHOICE_FROM_PX = COLUMN_PX + BREAKOUT_EXTRA_PX;

/** The data lane for a conversation width and a preference (gutters taken off, capped). */
export function lanePx(conversation: number, width: ChatLaneWidth = DEFAULT_LANE_WIDTH): number {
  const free = Math.max(0, conversation - 2 * laneGutterPx(conversation));
  return Math.min(free, LANE_MAX_PX[width]);
}

/**
 * Whether a wide block leaves the column (D3, G9): only where the lane is at least the
 * column plus 8rem, so a block either shares the column's edges or stands out by at
 * least 4rem a side.
 */
export function wideBreaksOut(lane: number, column: number = COLUMN_PX): boolean {
  return lane >= column + BREAKOUT_EXTRA_PX;
}

/**
 * Whether a width choice changes anything at a conversation width: only when the
 * uncapped lane (the conversation less its two gutters) is at least the column plus 8rem
 * (56rem, 896 px), where a wide block can break out. Narrower (a phone, a docked rail at
 * 1440 with the navigation open), the three choices give the same page, so the thread
 * menu leaves its View group out.
 */
export function laneWidthChoiceMatters(conversation: number): boolean {
  return lanePx(conversation, 'full') >= LANE_CHOICE_FROM_PX;
}

export function isLaneWidth(value: unknown): value is ChatLaneWidth {
  return value === 'comfortable' || value === 'wide' || value === 'full';
}

/**
 * The CSS variables a host sets on the conversation zone (an `@container`): the lane's
 * gutter and cap, the column, its alignment, the prose measure, the block placement and,
 * when the measured conversation width is known, whether a wide block breaks out.
 */
export function laneVars(width: ChatLaneWidth, conversation?: number): Record<string, string> {
  const vars: Record<string, string> = {
    '--chat-gutter': LANE_GUTTER,
    '--chat-lane-max': LANE_MAX[width],
    '--chat-col': COLUMN_MEASURE,
    '--chat-align': 'center',
    '--chat-prose': PROSE_MEASURE,
    // Percentages resolve on the block itself, against the data lane it sits in.
    '--chat-block-ms': `max(0px, calc((100% - ${COLUMN_MEASURE}) / 2))`,
  };
  const breaksOut = conversation !== undefined && conversation > 0 && wideBreaksOut(lanePx(conversation, width));
  vars['--chat-wide-max'] = breaksOut ? '100%' : COLUMN_MEASURE;
  vars['--chat-wide-ms'] = breaksOut ? '0px' : `max(0px, calc((100% - ${COLUMN_MEASURE}) / 2))`;
  return vars;
}
