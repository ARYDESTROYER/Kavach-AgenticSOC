/**
 * Round 19 UIF: the neutral disabled primary `Button` (sweep finding 20). A disabled primary
 * on an idle form is neutral at full opacity, never a faded blue that stays the loudest thing
 * on the page, and never the look of an ENABLED variant (UIF-D1: `secondary` and `muted` are
 * one fill in both console themes, so a muted fill read as an enabled secondary button).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Button, buttonVariants } from '../button';

const tokens = (el: Element | string) => (typeof el === 'string' ? el : el.className).split(/\s+/).filter(Boolean);

/** The classes a variant applies at rest (no state prefix). */
const restClasses = (variant: NonNullable<Parameters<typeof buttonVariants>[0]>['variant']) =>
  tokens(buttonVariants({ variant })).filter((c) => !c.includes(':'));

/** The classes the disabled primary applies when disabled, prefix removed. */
const disabledPrimary = () =>
  tokens(buttonVariants({ variant: 'default' }))
    .filter((c) => c.startsWith('disabled:'))
    .map((c) => c.slice('disabled:'.length));

/** The value a `--token` has in each console theme block of theme.css (light, then dark). */
function themeTokens(): Array<Record<string, string>> {
  const css = readFileSync(path.resolve(__dirname, '../../styles/theme.css'), 'utf8');
  const blocks: Array<Record<string, string>> = [];
  // The two console theme blocks are the first `:root {` and the first `.dark {` in the base layer.
  for (const opener of [/\n {2}:root \{/, /\n {2}\.dark \{/]) {
    const start = css.search(opener);
    expect(start, `theme block ${opener}`).toBeGreaterThan(-1);
    const body = css.slice(start, css.indexOf('\n  }', start));
    const map: Record<string, string> = {};
    for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) map[m[1]] = m[2].trim();
    blocks.push(map);
  }
  return blocks;
}

describe('Button disabled', () => {
  it('turns the primary neutral at full opacity when disabled: no fill, muted text, the hairline edge', () => {
    render(<Button disabled>Save memory</Button>);
    const button = tokens(screen.getByRole('button', { name: 'Save memory' }));
    expect(button).toEqual(
      expect.arrayContaining([
        'disabled:bg-transparent',
        'disabled:text-muted-foreground',
        'disabled:ring-1',
        'disabled:ring-inset',
        'disabled:ring-border',
        'disabled:opacity-100',
      ]),
    );
    expect(button).not.toContain('disabled:opacity-50');
    expect(button).not.toContain('disabled:bg-muted');
    // Enabled, it is still the primary.
    expect(button).toEqual(expect.arrayContaining(['bg-primary', 'text-primary-foreground']));
  });

  it('never looks like an enabled variant (fill, text and edge differ from each)', () => {
    const disabled = disabledPrimary();
    const fill = disabled.find((c) => c.startsWith('bg-'));
    const text = disabled.find((c) => c.startsWith('text-'));
    const edge = disabled.find((c) => c.startsWith('ring-') && c !== 'ring-1' && c !== 'ring-inset');
    expect([fill, text, edge]).toEqual(['bg-transparent', 'text-muted-foreground', 'ring-border']);
    for (const variant of ['secondary', 'outline', 'ghost', 'destructive'] as const) {
      const rest = restClasses(variant);
      const restFill = rest.find((c) => c.startsWith('bg-')) ?? 'bg-transparent';
      const restText = rest.find((c) => c.startsWith('text-') && !/^text-(xs|sm|base)$/.test(c));
      const restEdge = rest.includes('border') ? rest.find((c) => c.startsWith('border-')) : undefined;
      const same = restFill === fill && restText === text && (restEdge ? `ring-${restEdge.slice(7)}` : undefined) === edge;
      expect(same, `${variant} at rest matches the disabled primary`).toBe(false);
    }
  });

  it('differs from the enabled secondary in both console themes, token by token', () => {
    // The fill was the bug: `--muted` and `--secondary` are one value in light and dark.
    for (const [index, theme] of themeTokens().entries()) {
      const label = index === 0 ? 'light' : 'dark';
      expect(theme.muted, `${label} --muted`).toBe(theme.secondary);
      // The disabled primary paints no fill, so it shows the surface under it, never the
      // secondary fill, and it draws an edge the secondary does not have.
      expect(theme.border, `${label} --border`).toBeTruthy();
      expect(theme.border, `${label} --border is not the secondary fill`).not.toBe(theme.secondary);
    }
    expect(restClasses('secondary')).toContain('bg-secondary');
    expect(restClasses('secondary').some((c) => /^ring-(\d|inset$|border$)/.test(c) || c === 'border')).toBe(false);
  });

  it('keeps the half-opacity disabled state on every other variant', () => {
    for (const variant of ['outline', 'secondary', 'ghost', 'destructive', 'link'] as const) {
      const cls = buttonVariants({ variant });
      expect(cls).toContain('disabled:opacity-50');
      expect(cls).not.toContain('disabled:bg-transparent');
    }
  });
});
