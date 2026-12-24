import { describe, expect, it } from 'vitest';

import { CENTRED_OFFSET, cardMinTop, placeCard, sheetDock, sideOrder, spotlightBox, verticalOverlap, visiblePart } from '../place';

const view = { width: 1440, height: 900 };
const card = { width: 360, height: 200 };

describe('placeCard', () => {
  it('places the card on the preferred side, 12px away, centred on the target', () => {
    const target = { top: 300, left: 600, width: 200, height: 40 };
    expect(placeCard(target, card, view, 'bottom')).toEqual({ top: 352, left: 520, side: 'bottom' });
    expect(placeCard(target, card, view, 'right')).toEqual({ top: 220, left: 812, side: 'right' });
  });

  it('flips to the opposite side, then the two others', () => {
    expect(sideOrder('bottom')).toEqual(['bottom', 'top', 'right', 'left']);
    expect(sideOrder('left')).toEqual(['left', 'right', 'bottom', 'top']);
    const nearBottom = { top: 800, left: 600, width: 200, height: 40 };
    expect(placeCard(nearBottom, card, view, 'bottom').side).toBe('top');
    const nearLeft = { top: 400, left: 10, width: 100, height: 40 };
    expect(placeCard(nearLeft, card, view, 'left').side).toBe('right');
    // Neither top nor bottom fits (a tall target), the right does.
    const tall = { top: 100, left: 200, width: 200, height: 700 };
    expect(placeCard(tall, card, view, 'bottom').side).toBe('right');
  });

  it('shifts the cross axis to stay 16px inside the viewport', () => {
    const target = { top: 300, left: 1380, width: 40, height: 40 };
    const placed = placeCard(target, card, view, 'bottom');
    expect(placed.side).toBe('bottom');
    expect(placed.left).toBe(1440 - 16 - 360);
    const atLeft = placeCard({ top: 300, left: 0, width: 20, height: 40 }, card, view, 'top');
    expect(atLeft.left).toBe(16);
  });

  it('clamps both axes on the step side when no side fits', () => {
    const small = { width: 400, height: 300 };
    const placed = placeCard({ top: 0, left: 0, width: 400, height: 300 }, card, small, 'bottom');
    expect(placed.side).toBe('bottom');
    expect(placed.top).toBeGreaterThanOrEqual(16);
    expect(placed.left).toBeGreaterThanOrEqual(16);
  });

  it('places against the visible part of a target partly off screen', () => {
    const rect = { top: -100, left: 300, width: 200, height: 160 };
    const visible = visiblePart(rect, view);
    expect(visible).toEqual({ top: 0, left: 300, width: 200, height: 60 });
    expect(placeCard(visible, card, view, 'bottom').top).toBe(72);
    expect(visiblePart({ top: -200, left: 0, width: 10, height: 50 }, view)).toBeNull();
  });

  it('centres a step with no target in the main region, 96px below its top', () => {
    const main = { top: 56, left: 240, width: 1200, height: 844 };
    expect(placeCard(null, card, view, 'bottom', main)).toEqual({ top: 56 + CENTRED_OFFSET, left: 240 + 420, side: 'bottom' });
  });
});

describe('the top bar and the phone sheet (TX2-3, TX2-1)', () => {
  const view = { width: 1440, height: 900 };
  const card = { width: 360, height: 220 };

  it('keeps a card for a target below the top bar clear of the bar', () => {
    const target = { top: 100, left: 1100, width: 300, height: 40 };
    expect(cardMinTop(target)).toBe(72);
    // Side left, centred on the target, would rise to 10; it stops under the bar.
    expect(placeCard(target, card, view, 'left', null, cardMinTop(target)).top).toBe(72);
    expect(placeCard(target, card, view, 'left').top).toBe(16);
  });

  it('lets a card for a target on the top bar rise over it, and keeps a centred card under it', () => {
    const onBar = { top: 12, left: 600, width: 320, height: 32 };
    expect(cardMinTop(onBar)).toBe(16);
    expect(cardMinTop(null)).toBe(72);
    expect(placeCard(null, card, view, 'bottom', { top: 0, left: 0, width: 1440, height: 900 }, 72).top).toBe(96);
  });

  it('measures how much of a target lies in a band', () => {
    const target = { top: 700, left: 0, width: 390, height: 100 };
    expect(verticalOverlap(target, 600, 844)).toBe(100);
    expect(verticalOverlap(target, 750, 844)).toBe(50);
    expect(verticalOverlap(target, 56, 400)).toBe(0);
  });

  it('docks the sheet under the top bar only when that clears a target the bottom would cover', () => {
    const phone = { width: 390, height: 844 };
    const composer = { top: 718, left: 0, width: 390, height: 86 };
    expect(sheetDock(composer, 240, phone)).toBe('top');
    const title = { top: 80, left: 16, width: 200, height: 32 };
    expect(sheetDock(title, 240, phone)).toBe('bottom');
    // A target as tall as the page: the bottom stays.
    expect(sheetDock({ top: 60, left: 0, width: 390, height: 780 }, 240, phone)).toBe('bottom');
    // A list the top dock would clip less than the bottom: the bottom stays, keeping its top in view.
    expect(sheetDock({ top: 280, left: 0, width: 390, height: 380 }, 300, phone)).toBe('bottom');
    expect(sheetDock(null, 240, phone)).toBe('bottom');
  });
});

describe('spotlightBox', () => {
  it('grows the target by 4px and keeps it 2px inside the viewport', () => {
    expect(spotlightBox({ top: 100, left: 100, width: 50, height: 20 }, view)).toEqual({ top: 96, left: 96, width: 58, height: 28 });
    expect(spotlightBox({ top: 0, left: 0, width: 240, height: 900 }, view)).toEqual({ top: 2, left: 2, width: 242, height: 896 });
  });
});
