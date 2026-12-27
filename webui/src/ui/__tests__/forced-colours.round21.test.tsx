/**
 * Round 21 (SIGNOFF W14, TOUR review TX-14): two shared primitives in forced colours
 * (Windows High Contrast), where every author fill is painted as Canvas.
 *
 * - The Switch: the thumb reads ButtonText and a checked track Highlight, so on and off are
 *   told apart by the thumb's place on either track (the reviewer's classes; the Switch is
 *   not in the entry chunk).
 * - The primary Button: a 1px ButtonText edge, GrayText while disabled, so a primary action
 *   is not plain text. The Button is in the entry chunk, so the edge is a theme.css rule
 *   keyed on a class only the primary variant carries (`active:bg-primary/85`), not
 *   utilities added to the entry's variant string.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buttonVariants } from '../button';
import { Switch } from '../switch';

const themeCss = readFileSync(path.resolve(__dirname, '../../styles/theme.css'), 'utf8');

const HOOK = 'active:bg-primary/85';
const SELECTOR = '.active\\:bg-primary\\/85';

/** The body of the forced colours block that holds `selector` (from its `@media` to its end). */
function forcedBlockFor(selector: string): string {
  const at = themeCss.indexOf(selector);
  expect(at, `${selector} in theme.css`).toBeGreaterThan(-1);
  const start = themeCss.lastIndexOf('@media (forced-colors: active)', at);
  expect(start, 'the rule sits in a forced colours block').toBeGreaterThan(-1);
  // No other block opens between the media query and the rule.
  expect(themeCss.slice(start + 1, at)).not.toMatch(/\n@media|\n@layer/);
  return themeCss.slice(start, themeCss.indexOf('\n}', at));
}

describe('the Switch in forced colours (W14)', () => {
  it('draws the thumb in ButtonText and a checked track in Highlight', () => {
    render(<Switch aria-label="Offer guided tours" defaultChecked />);
    const root = screen.getByRole('switch', { name: 'Offer guided tours' });
    expect(root).toHaveAttribute('data-state', 'checked');
    expect(root.className.split(/\s+/)).toContain('forced-colors:data-[state=checked]:bg-[Highlight]');
    const thumb = root.querySelector('span');
    expect(thumb).not.toBeNull();
    expect(thumb!.className.split(/\s+/)).toContain('forced-colors:bg-[ButtonText]');
  });

  it('keeps the same classes off, where only the thumb moves', () => {
    render(<Switch aria-label="Off switch" />);
    const root = screen.getByRole('switch', { name: 'Off switch' });
    expect(root).toHaveAttribute('data-state', 'unchecked');
    expect(root.querySelector('span')!.className.split(/\s+/)).toContain('forced-colors:bg-[ButtonText]');
  });
});

describe('the primary Button in forced colours (W14)', () => {
  it('keeps a 1px ButtonText edge, GrayText while disabled', () => {
    const block = forcedBlockFor(SELECTOR);
    expect(block).toMatch(/\.active\\:bg-primary\\\/85 \{\s*border: 1px solid ButtonText;\s*\}/);
    expect(block).toMatch(/\.active\\:bg-primary\\\/85:disabled \{\s*border-color: GrayText;\s*\}/);
  });

  it('hangs the edge off a class only the primary variant carries', () => {
    const carries = (variant: NonNullable<Parameters<typeof buttonVariants>[0]>['variant']) =>
      buttonVariants({ variant }).split(/\s+/).includes(HOOK);
    expect(carries('default')).toBe(true);
    for (const variant of ['secondary', 'outline', 'ghost', 'destructive', 'link'] as const) {
      expect(carries(variant), variant).toBe(false);
    }
  });
});
