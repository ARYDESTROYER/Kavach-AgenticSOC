/**
 * Start tiles (Round 20 CHATUI D10, D37, SPEC 6.4; acceptance A49 and A29).
 *
 * The eyebrow is the `STARTER_ICONS` glyph and the starter's label, hidden from assistive
 * technology (the question names the card); from two columns every tile is one fixed
 * height (104px, `h-[6.5rem]`) whatever its eyebrow, reason or dot, with the question in
 * two lines and the whole question and reason in its tooltip. `daily_review` maps to
 * Binoculars; an unknown id gets the neutral glyph.
 */
import { render, screen } from '@testing-library/react';
import { Binoculars, MessageSquareText } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import type { ChatStarter } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { STARTER_TILE_HEIGHT, StarterCard } from '../StarterCard';
import { STARTER_ICONS, starterIcon } from '../starter-icons';
import { CONTINUE, NEEDS_HUMAN, TRIAGE } from './fixtures';

function renderCard(starter: ChatStarter, fixed: boolean, onHide?: () => void) {
  return render(
    <TooltipProvider>
      <StarterCard starter={starter} tabIndex={0} fixed={fixed} onActivate={vi.fn()} onHide={onHide} />
    </TooltipProvider>,
  );
}

describe('starter icons (A29)', () => {
  it('maps daily_review to Binoculars and an unknown id to the neutral glyph', () => {
    expect(STARTER_ICONS.daily_review).toBe(Binoculars);
    expect(starterIcon('daily_review')).toBe(Binoculars);
    expect(starterIcon('no_such_family')).toBe(MessageSquareText);
    expect(starterIcon('__proto__')).toBe(MessageSquareText);
  });
});

describe('the tile eyebrow (A49)', () => {
  it('shows the glyph and the label, hidden from assistive technology', () => {
    renderCard(NEEDS_HUMAN, true);
    const eyebrow = screen.getByTestId('starter-eyebrow');
    expect(eyebrow).toHaveAttribute('aria-hidden', 'true');
    expect(eyebrow).toHaveTextContent(NEEDS_HUMAN.label);
    expect(eyebrow.querySelector('svg')).not.toBeNull();
  });

  it('names the tile by the whole question, never the eyebrow', () => {
    renderCard(NEEDS_HUMAN, true);
    const card = screen.getByRole('button', { name: NEEDS_HUMAN.prompt });
    expect(card).toHaveAccessibleName(NEEDS_HUMAN.prompt);
    expect(card).toHaveAccessibleDescription(NEEDS_HUMAN.reason ?? '');
  });

  it.each([NEEDS_HUMAN, CONTINUE, TRIAGE])('from two columns, $id is one fixed height with the question in two lines', (starter) => {
    renderCard(starter, true, vi.fn());
    const card = screen.getByRole('button', { name: starter.prompt });
    expect(card).toHaveAttribute('data-tile', 'fixed');
    expect(card.className.split(/\s+/)).toContain(STARTER_TILE_HEIGHT);
    expect(STARTER_TILE_HEIGHT).toBe('h-[6.5rem]');
    expect(document.getElementById(card.getAttribute('aria-labelledby') ?? '')?.className).toContain('line-clamp-2');
  });

  it('one column keeps each tile\'s own height with no clamp', () => {
    renderCard(NEEDS_HUMAN, false);
    const card = screen.getByRole('button', { name: NEEDS_HUMAN.prompt });
    expect(card).toHaveAttribute('data-tile', 'natural');
    expect(card.className.split(/\s+/)).not.toContain(STARTER_TILE_HEIGHT);
    expect(document.getElementById(card.getAttribute('aria-labelledby') ?? '')?.className).not.toContain('line-clamp-2');
  });

  it('draws the panel frame', () => {
    renderCard(NEEDS_HUMAN, true);
    const card = screen.getByRole('button', { name: NEEDS_HUMAN.prompt });
    expect(card.className.split(/\s+/)).toEqual(expect.arrayContaining(['surface-panel', 'rounded-xl']));
  });
});
