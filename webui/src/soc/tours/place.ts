/**
 * Card placement (Round 21 TOUR SPEC 5.6.2), pure.
 *
 * `placeCard(target, card, view, side)` puts the desktop card beside the visible part of the
 * target: the step's side first, then the opposite side, then the two others (right then
 * left, or bottom then top). A side fits when the card, 12px from the target, lies inside
 * the viewport less 16px on every edge; on the cross axis the card is centred on the target
 * and shifted to stay 16px inside. When no side fits, the step's side is used and both axes
 * are clamped. A centred step (no target) sits at the horizontal centre of the main
 * region's visible box, 96px below its top.
 *
 * `minTop` is the highest the card may sit: 16px by default, and for a target below the top
 * bar (every page anchor) the bar's height plus 16px, so the card never covers the bar's
 * controls (WCAG 2.4.11); only a step on the bar itself may rise over it.
 */
import type { Side } from './types';

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Placement {
  top: number;
  left: number;
  side: Side;
}

/** The gap between the target and the card. */
export const CARD_GAP = 12;
/** The card keeps this far inside the viewport. */
export const VIEW_MARGIN = 16;
/** A centred step sits this far below the top of the main region's visible box. */
export const CENTRED_OFFSET = 96;

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** The order sides are tried in for a step whose side is `side`. */
export function sideOrder(side: Side): Side[] {
  const others: Side[] = side === 'top' || side === 'bottom' ? ['right', 'left'] : ['bottom', 'top'];
  return [side, OPPOSITE[side], ...others];
}

/** The part of `rect` inside the viewport, or null when none of it is. */
export function visiblePart(rect: Box, view: Size): Box | null {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(view.width, rect.left + rect.width);
  const bottom = Math.min(view.height, rect.top + rect.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

const clamp = (value: number, min: number, max: number) => (max < min ? min : Math.min(Math.max(value, min), max));

function position(target: Box, card: Size, side: Side): { top: number; left: number } {
  const cx = target.left + target.width / 2 - card.width / 2;
  const cy = target.top + target.height / 2 - card.height / 2;
  switch (side) {
    case 'top':
      return { top: target.top - CARD_GAP - card.height, left: cx };
    case 'bottom':
      return { top: target.top + target.height + CARD_GAP, left: cx };
    case 'left':
      return { top: cy, left: target.left - CARD_GAP - card.width };
    default:
      return { top: cy, left: target.left + target.width + CARD_GAP };
  }
}

function fits(pos: { top: number; left: number }, card: Size, view: Size, side: Side, minTop: number): boolean {
  const minX = VIEW_MARGIN;
  const minY = minTop;
  const maxX = view.width - VIEW_MARGIN;
  const maxY = view.height - VIEW_MARGIN;
  if (side === 'top' || side === 'bottom') {
    return pos.top >= minY && pos.top + card.height <= maxY && card.width <= maxX - minX;
  }
  return pos.left >= minX && pos.left + card.width <= maxX && card.height <= maxY - minY;
}

function shiftCross(pos: { top: number; left: number }, card: Size, view: Size, side: Side, minTop: number) {
  if (side === 'top' || side === 'bottom') {
    return { top: pos.top, left: clamp(pos.left, VIEW_MARGIN, view.width - VIEW_MARGIN - card.width) };
  }
  return { left: pos.left, top: clamp(pos.top, minTop, view.height - VIEW_MARGIN - card.height) };
}

/**
 * Where the card goes. `target` is the visible part of the target's rect, or null for a
 * centred step, which then centres on `centre` (the main region's visible box; the viewport
 * when absent).
 */
export function placeCard(
  target: Box | null,
  card: Size,
  view: Size,
  side: Side,
  centre?: Box | null,
  minTop: number = VIEW_MARGIN,
): Placement {
  if (!target) {
    const box = centre ?? { top: 0, left: 0, width: view.width, height: view.height };
    const left = clamp(box.left + (box.width - card.width) / 2, VIEW_MARGIN, view.width - VIEW_MARGIN - card.width);
    const top = clamp(box.top + CENTRED_OFFSET, minTop, view.height - VIEW_MARGIN - card.height);
    return { top, left, side };
  }
  for (const candidate of sideOrder(side)) {
    const pos = position(target, card, candidate);
    if (fits(pos, card, view, candidate, minTop)) return { ...shiftCross(pos, card, view, candidate, minTop), side: candidate };
  }
  const pos = position(target, card, side);
  return {
    top: clamp(pos.top, minTop, view.height - VIEW_MARGIN - card.height),
    left: clamp(pos.left, VIEW_MARGIN, view.width - VIEW_MARGIN - card.width),
    side,
  };
}

/** The spotlight's box: the target grown by 4px, kept 2px inside the viewport. */
export function spotlightBox(target: Box, view: Size): Box | null {
  const grown = { top: target.top - 4, left: target.left - 4, width: target.width + 8, height: target.height + 8 };
  const left = Math.max(2, grown.left);
  const top = Math.max(2, grown.top);
  const right = Math.min(view.width - 2, grown.left + grown.width);
  const bottom = Math.min(view.height - 2, grown.top + grown.height);
  if (right <= left || bottom <= top) return null;
  return { top, left, width: right - left, height: bottom - top };
}

/** The top bar's height: a card for a target below it stays clear of it. */
export const TOP_BAR_HEIGHT = 56;

/** The highest a card may sit for a target whose visible box is `target` (null: centred). */
export function cardMinTop(target: Box | null): number {
  return target && target.top < TOP_BAR_HEIGHT ? VIEW_MARGIN : TOP_BAR_HEIGHT + VIEW_MARGIN;
}

/** How many pixels of `target` lie between `top` and `bottom` (a band of the viewport). */
export function verticalOverlap(target: Box, top: number, bottom: number): number {
  return Math.max(0, Math.min(target.top + target.height, bottom) - Math.max(target.top, top));
}

/**
 * Where the phone sheet docks: at the bottom, unless it would cover the target there and a
 * sheet docked under the top bar clears the target entirely (a docked composer or a control at
 * the foot of the page, which no scroll can lift above the sheet). A target that neither dock
 * clears keeps the bottom dock, so its top, where it starts, stays in view.
 */
export function sheetDock(target: Box | null, sheetHeight: number, view: Size): 'bottom' | 'top' {
  if (!target || sheetHeight <= 0) return 'bottom';
  const below = verticalOverlap(target, view.height - sheetHeight, view.height);
  if (below === 0) return 'bottom';
  const above = verticalOverlap(target, TOP_BAR_HEIGHT, TOP_BAR_HEIGHT + sheetHeight);
  return above === 0 ? 'top' : 'bottom';
}
