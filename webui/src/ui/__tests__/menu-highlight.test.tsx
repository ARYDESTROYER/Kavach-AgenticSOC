/**
 * Round 18 (UI/UX item 1): the highlighted row of a menu, a select list and the command
 * palette carries a 3:1 leading rule beside the `bg-accent` wash.
 *
 * The wash alone measures 1.27:1 against the popover in light and 1.09:1 in dark, which
 * likely fails WCAG 1.4.11 focus indicator contrast. jsdom cannot paint a `::before`, so
 * this pins what draws it: every row wears `.menu-highlight` (and is `relative`), and the
 * one rule in `theme.css` gives that class a `::before` with a 2px `--ring` border only
 * while the row is highlighted (`data-highlighted` for Radix, `data-selected="true"` for
 * cmdk). The colour pair itself is measured by the contrast gate (`design-gates.test.ts`,
 * "the highlighted menu row").
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import { menuHighlight, menuItem } from '@/lib/ui-recipes';
import { Command, CommandItem, CommandList } from '../command';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

const tokens = (el: Element) => el.className.split(/\s+/).filter(Boolean);

/** The row wears the rule's class beside the wash, and positions its `::before`. */
function expectRule(el: Element) {
  const cls = tokens(el);
  expect(cls).toContain('relative');
  expect(cls).toContain(menuHighlight);
  // The wash stays: the rule supplements it, it does not replace it.
  expect(cls.some((c) => /:bg-accent$/.test(c))).toBe(true);
}

/** Every CSS rule in theme.css whose selector names `.menu-highlight`. */
function highlightRules(): { selector: string; body: string }[] {
  const css = fs.readFileSync(path.resolve(__dirname, '../../styles/theme.css'), 'utf8');
  const out: { selector: string; body: string }[] = [];
  const re = /([^{}]*)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css))) {
    const selector = match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (selector.includes('.menu-highlight')) out.push({ selector, body: match[2] });
  }
  return out;
}

describe('the .menu-highlight rule in theme.css', () => {
  it('draws a 2px --ring border on the highlighted row only, for Radix and for cmdk', () => {
    expect(menuHighlight).toBe('menu-highlight');
    const rules = highlightRules();
    expect(rules).toHaveLength(1);
    const [{ selector, body }] = rules;
    // Only the highlighted states: a resting row has no `::before` at all, so nothing
    // shows on it, forced colours included.
    expect(selector.split(/\s*,\s*/)).toEqual([
      '.menu-highlight[data-highlighted]::before',
      ".menu-highlight[data-selected='true']::before",
    ]);
    expect(body).toMatch(/border-left:\s*2px solid hsl\(var\(--ring\)\)/);
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/content:\s*''/);
  });

  it('is part of the shared menuItem recipe', () => {
    expect(menuItem.split(/\s+/)).toContain(menuHighlight);
    expect(menuItem.split(/\s+/)).toContain('relative');
  });
});

describe('the highlighted row carries the rule on every menu primitive', () => {
  it('DropdownMenu items, checkbox and radio items, and the sub-menu trigger', () => {
    const { getByText } = render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Plain item</DropdownMenuItem>
          <DropdownMenuCheckboxItem checked>Checkbox item</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="a">
            <DropdownMenuRadioItem value="a">Radio item</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Nested</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    for (const label of ['Plain item', 'Checkbox item', 'Radio item', 'More']) {
      const row = getByText(label).closest('[role^="menuitem"]') as HTMLElement;
      expect(row, label).not.toBeNull();
      expectRule(row);
    }
  });

  it('SelectItem', () => {
    const { getAllByRole } = render(
      <Select defaultOpen>
        <SelectTrigger>
          <SelectValue placeholder="pick" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Alpha</SelectItem>
        </SelectContent>
      </Select>,
    );
    expectRule(getAllByRole('option')[0]);
  });

  it('CommandItem (the palette marks its selection with data-selected="true")', () => {
    const { getByText } = render(
      <Command>
        <CommandList>
          <CommandItem>Jump to Cases</CommandItem>
          <CommandItem>Jump to Logs</CommandItem>
        </CommandList>
      </Command>,
    );
    const first = getByText('Jump to Cases').closest('[cmdk-item]') as HTMLElement;
    expectRule(first);
    // cmdk selects the first row, which is the row the rule marks.
    expect(first).toHaveAttribute('data-selected', 'true');
  });
});
