/**
 * PanelLink (Round 18, UI/UX item 17): one grammar for a link in a panel's title row.
 *
 * The Overview carried "Detail →" as a ghost button with a tinted hover fill and a typed
 * arrow beside "View all" as a plain text button. A panel link is now always 14px medium
 * primary text, underlined on hover, with a decorative arrow icon and a 24px target, and it
 * is its own entry so the barrel (which rides the entry chunk) never pulls it in.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';

import { DESIGN_SYSTEM_CATALOG, Panel } from '@/design-system';
import { PANEL_LINK_CLASS, PanelLink } from '@/design-system/panel-link';

expect.extend(toHaveNoViolations);

describe('PanelLink', () => {
  it('is a button named by its words, with a decorative arrow icon', () => {
    const onClick = vi.fn();
    render(<PanelLink onClick={onClick}>View all</PanelLink>);
    const link = screen.getByRole('button', { name: 'View all' });
    expect(link).toHaveAttribute('type', 'button');
    expect(link).toHaveAttribute('data-panel-link');
    const arrow = link.querySelector('svg') as SVGElement;
    expect(arrow).toHaveAttribute('aria-hidden', 'true');
    expect(link.textContent).toBe('View all');
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('wears the one grammar: primary ink, underline on hover, no fill, a 24px target, the focus ring', () => {
    render(<PanelLink>Detail</PanelLink>);
    const link = screen.getByRole('button', { name: 'Detail' });
    expect(link).toHaveClass(
      'text-sm',
      'font-medium',
      'text-primary',
      'hover:underline',
      'min-h-6',
      'focus-visible:ring-2',
      'focus-visible:ring-ring',
    );
    expect(link.className).not.toMatch(/(^|\s)hover:bg-/);
    expect(link.className).not.toMatch(/text-primary\/\d/);
    expect(PANEL_LINK_CLASS.split(' ')).toEqual(expect.arrayContaining(['text-primary', 'hover:underline', 'min-h-6']));
  });

  it('sits in a panel title row with no accessibility violations', async () => {
    const { container } = render(
      <Panel title="Latest cases" actions={<PanelLink>View all</PanelLink>}>
        body
      </Panel>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is its own entry, never the barrel, and listed in the catalog', () => {
    const barrel = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(barrel).not.toMatch(/panel-link/);
    const entry = DESIGN_SYSTEM_CATALOG.components.find((c) => c.id === 'navigation.panel-link');
    expect(entry?.module).toBe('@/design-system/panel-link');
    expect(entry?.exportName).toBe('PanelLink');
    const source = readFileSync(path.resolve(__dirname, '../panel-link.tsx'), 'utf8');
    expect(source).not.toMatch(/[\u2013\u2014]/);
  });
});
