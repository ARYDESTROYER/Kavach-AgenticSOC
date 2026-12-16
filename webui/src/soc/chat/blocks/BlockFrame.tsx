/**
 * BlockFrame: the panel frame every framed answer block shares (Round 20 CHATUI D6,
 * SPEC 5.2, 6.9). It lives in the chat ROUTE chunk, so the placeholders a message draws
 * while the lazy blocks chunk loads are the real frame, with the block's own title and
 * caption, and a resolved card lands on its placeholder's box.
 *
 *  - A framed block is a `.surface-panel` (14px corners, tinted, no border, no shadow; the
 *    Console's Panel recipe), padded 20px at the sides and below (16px below a 28rem block
 *    column, a phone), its title row a 14px semibold title, a 12px caption 2px under it and
 *    the one control at rest, ⋯.
 *  - A `report` block (a Brief) is a document padded 24px (16px on a phone) with a 20/26
 *    title.
 *  - The frame publishes its side padding as `--frame-px`, so a table can bleed to the
 *    panel's edges (`FRAME_BLEED`) and a sideways scroll reaches them; a Brief's leaves
 *    inherit the Brief's padding.
 *
 * The block column (`Message`) is the `blocks` size container the phone padding reads.
 */
import { cn } from '@/lib/cn';
import { compactTimeStyle, formatUtc, formatUtcCompact } from './format';
import { CAPTION_SEPARATOR, ownCaptionParts, type SharedScope } from './layout';
import type { AnswerBlock } from './schema';
import { placeholderBodyHeight, type TextMeasure } from './placeholder-geometry';

/** The title each block type falls back to (the card's accessible name too). */
export const TYPE_TITLE: Record<AnswerBlock['type'], string> = {
  markdown: 'Note',
  kpi_group: 'Key figures',
  chart: 'Chart',
  heatmap: 'Heatmap',
  table: 'Table',
  case_list: 'Cases',
  timeline: 'Timeline',
  entity: 'Indicator',
  mitre: 'ATT&CK techniques',
  query: 'Query',
  callout: 'Note',
  citations: 'Sources',
  guide: 'How to',
  report: 'Brief',
};

/** A framed block: the panel, 20px sides and foot (16px on a phone), 16px top. */
export const BLOCK_FRAME =
  'surface-panel rounded-xl pt-4 [--frame-px:1rem] px-[var(--frame-px)] pb-4 @[28rem]/blocks:[--frame-px:1.25rem] @[28rem]/blocks:pb-5';

/** A Brief: a document padded 24px (16px on a phone), 20px above its title. */
export const BRIEF_FRAME =
  'surface-panel rounded-xl pt-5 [--frame-px:1rem] px-[var(--frame-px)] pb-4 @[28rem]/blocks:[--frame-px:1.5rem] @[28rem]/blocks:pb-6';

/** A table bleeds to its frame's edges, so a sideways scroll reaches them (6.9). */
export const FRAME_BLEED = '-mx-[var(--frame-px,0px)] px-[var(--frame-px,0px)]';

/** The title: 14/20 semibold (a Brief 20/26). */
export const FRAME_TITLE = 'text-base font-semibold text-foreground proportional-nums';
export const BRIEF_TITLE = 'text-2xl font-semibold text-foreground proportional-nums';
/** The caption: 12/16, muted, 2px under the title. */
export const FRAME_CAPTION = 'mt-0.5 break-words text-xs text-muted-foreground proportional-nums';
/** The header row and its gap to the body. */
export const FRAME_HEADER = 'mb-3 flex items-start gap-2';

/** The placeholder's title (the card's own text, without the entity's mono span). */
export function frameTitle(block: AnswerBlock): string {
  if (block.type === 'report') return block.title;
  if (block.title) return block.title;
  if (block.type === 'entity') return `${TYPE_TITLE.entity}: ${block.entity.value}`;
  return TYPE_TITLE[block.type];
}

/**
 * An entity's first and last seen line (6.9: the caption under its value), in the compact
 * UTC form of a table's times: "First seen 15 Dec 02:23 UTC · last seen 15 Dec 05:25 UTC".
 */
export function entitySeenLine(block: Extract<AnswerBlock, { type: 'entity' }>): string | null {
  const first = block.first_seen ?? null;
  const last = block.last_seen ?? null;
  if (!first && !last) return null;
  const style = compactTimeStyle([first, last]);
  const at = (value: string) => (style ? `${formatUtcCompact(value, style)} UTC` : formatUtc(value));
  if (first && last) return `First seen ${at(first)} · last seen ${at(last)}`;
  return first ? `First seen ${at(first)}` : `Last seen ${at(last as string)}`;
}

/**
 * The caption a card SHOWS (BlockCard's rule): its own caption parts once the answer's
 * scope line states the shared ones, then its "as of" unless the scope line says it.
 */
export function shownCaption(block: AnswerBlock, scope: SharedScope | null): string | null {
  const asOf = block.as_of ? `as of ${formatUtc(block.as_of)}` : null;
  const parts = scope
    ? [...ownCaptionParts(block.caption, scope), ...(asOf && asOf !== scope.asOf ? [asOf] : [])]
    : [...(block.caption ? [block.caption] : []), ...(asOf ? [asOf] : [])];
  return parts.length ? parts.join(CAPTION_SEPARATOR) : null;
}

/** Bare blocks carry no frame (prose and notes). */
export function isBareBlock(block: AnswerBlock): boolean {
  return block.type === 'markdown' || block.type === 'callout';
}

/**
 * One block's placeholder while the blocks chunk loads: the real frame, the block's own
 * title and caption (so their wrapping is real), and a body box of the height the block
 * will take (`placeholderBodyHeight`). Motionless and hidden from assistive technology.
 */
export function BlockPlaceholder({
  block,
  width,
  compact = false,
  scope = null,
  measure,
}: {
  block: AnswerBlock;
  width: number | null;
  compact?: boolean;
  /** The answer's scope line when this block is one of its members (the caption shortens). */
  scope?: SharedScope | null;
  /** Text measurement for the legend's wrap (a canvas in the browser). */
  measure?: TextMeasure;
}) {
  const bare = isBareBlock(block);
  const height = placeholderBodyHeight(block, width, { compact, measure });
  const entity = block.type === 'entity' ? block : null;
  const ownCaption = block.type === 'report' ? block.caption ?? null : shownCaption(block, scope);
  // An entity card heads with its value and its seen line (6.9): the placeholder too.
  const seen = entity ? entitySeenLine(entity) : null;
  const caption = entity ? [seen, ownCaption].filter(Boolean).join(CAPTION_SEPARATOR) || null : ownCaption;
  if (bare) {
    return <div className="rounded-md bg-muted/40" style={{ height }} data-block-type={block.type} data-placeholder="" />;
  }
  const brief = block.type === 'report';
  return (
    <div className={brief ? BRIEF_FRAME : BLOCK_FRAME} data-block-type={block.type} data-placeholder="">
      <div className={FRAME_HEADER}>
        <div className="min-w-0 flex-1">
          {entity ? (
            <p className="inline-flex min-h-7 max-w-full items-center break-all rounded-md bg-background px-2.5 py-0.5 font-mono text-base text-foreground">
              {entity.entity.value}
            </p>
          ) : (
            <p className={cn(brief ? BRIEF_TITLE : FRAME_TITLE, 'w-fit max-w-full truncate')}>{frameTitle(block)}</p>
          )}
          {caption ? <p className={cn(FRAME_CAPTION, entity && 'mt-1 tabular-nums')}>{caption}</p> : null}
        </div>
        <span className="-me-2 -mt-1 size-7 shrink-0" />
      </div>
      <div className="rounded-md bg-muted/40" style={{ height }} data-placeholder-body="" />
    </div>
  );
}
