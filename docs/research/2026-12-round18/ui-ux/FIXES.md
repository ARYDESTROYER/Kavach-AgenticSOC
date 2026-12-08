# Round 18, package UIX: UI/UX fixes from the sweep

Point-in-time record of the Round 18 UI/UX fixes. Evidence and the item numbers come from
the Round 18 UI/UX sweep (25 items); the scope (items 1, 2, 4, 7, 8, 9, 10, 13, 17, 20 and
25) is the orchestrator's decision for this package. Item 3 is deliberate and stays; items
11 and 18 belong to the Summary package and item 15 to the log querying package.

Each item was confirmed in the code and, where it shows, in the seeded Demo before the
fix; each fix is one focused commit with its tests. Before and after screenshots were taken
from the seeded Demo at 1440 px (and 390 px or 1024 px where the item is about narrow
widths), light and dark.

## Item 1: the keyboard highlight in menus, selects and the command palette

- Problem: the highlighted row (keyboard or pointer) was only the `bg-accent` wash,
  1.27:1 against the popover in light and 1.09:1 in dark. That likely fails WCAG 1.4.11
  focus indicator contrast and is hard to see in both themes, worst in dark (the Cases
  status filter, Take action, the palette). The contrast gate measured the wash only as a
  1.10:1 "separation", never against a WCAG bar.
- Fix: the highlighted row keeps the wash and adds a 2px leading rule in `--ring`. The
  rule is the `.menu-highlight` class in `theme.css`: a border on a zero-width `::before`
  that exists only while Radix marks the row `data-highlighted` or cmdk marks it
  `data-selected="true"`, so keyboard and pointer look the same, forced colours keep it
  (they drop the wash) and a resting row draws nothing. The `menuHighlight` recipe applies
  the class to `DropdownMenu` items (plain, checkbox, radio, the sub-menu trigger, which
  became `relative`), `SelectItem`, `CommandItem` and the `menuItem` recipe. A class
  rather than utilities: the utility version grew the entry chunk by 296 B, 115 B over the
  entry budget; the class costs a few bytes. Measured: 3.72:1 on the wash and 4.74:1 on
  the popover in light, 6.52:1 and 7.14:1 in dark. The contrast gate gained bar 7, "the
  highlighted menu row" (`--ring` on `--accent` and on `--popover`, 3:1, both themes).
- Files: `webui/src/styles/theme.css`, `webui/src/lib/ui-recipes.ts`,
  `webui/src/ui/dropdown-menu.tsx`, `webui/src/ui/select.tsx`, `webui/src/ui/command.tsx`,
  `webui/scripts/gate-contrast.mjs` (and `.d.mts`), `docs/development/ui-standard.md`
  (Accessibility and verification).
- Tests: `webui/src/ui/__tests__/menu-highlight.test.tsx` (new: the CSS rule targets only
  the two highlighted states with a 2px `--ring` border; every menu primitive's row wears
  the class beside the wash), `webui/src/soc/__tests__/design-gates.test.ts` (new block:
  both pairs in both themes at 3:1). Screens: `before-menu-select-*`,
  `after1-menu-select-*`, `after1-menu-dropdown-*` and
  `after1-menu-select-light-forced-1440.png` (forced colours).
