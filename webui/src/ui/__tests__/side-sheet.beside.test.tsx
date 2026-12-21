/**
 * SideSheet `beside` (Round 20 CHATUI D14, SPEC 5.7): a host that knows its own geometry
 * decides whether an inspector sits beside its content. Given true the sheet is non-modal
 * at any viewport; given false it is modal at any viewport; omitted, the viewport rule of
 * Round 19 holds (pinned unchanged in `side-sheet.round19.test.tsx`). A task sheet is
 * always modal and ignores the prop.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SheetTitle } from '../sheet';
import { INSPECTOR_MODELESS_QUERY, SideSheet, SideSheetContent } from '../side-sheet';

const realMatchMedia = window.matchMedia;

function atWidth(wide: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === INSPECTOR_MODELESS_QUERY ? wide : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = realMatchMedia;
});

function Sheet({ kind, beside }: { kind: 'inspector' | 'task'; beside?: boolean }) {
  return (
    <SideSheet kind={kind} beside={beside} open>
      <SideSheetContent aria-describedby={undefined}>
        <SheetTitle>Step 2</SheetTitle>
      </SideSheetContent>
    </SideSheet>
  );
}

describe('SideSheet beside (CHATUI D14)', () => {
  it.each([true, false])('given beside, an inspector is non-modal whatever the viewport (wide viewport: %s)', (wide) => {
    atWidth(wide);
    render(<Sheet kind="inspector" beside />);
    const region = screen.getByRole('region', { name: 'Step 2' });
    expect(region).toHaveAttribute('data-sheet-modal', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([true, false])('given beside false, an inspector is modal whatever the viewport (wide viewport: %s)', (wide) => {
    atWidth(wide);
    render(<Sheet kind="inspector" beside={false} />);
    expect(screen.getByRole('dialog', { name: 'Step 2' })).toHaveAttribute('data-sheet-modal', 'true');
    expect(screen.queryByRole('region', { name: 'Step 2' })).toBeNull();
  });

  it.each([
    [true, 'false'],
    [false, 'true'],
  ] as const)('omitted, the viewport rule holds (wide viewport: %s, modal %s)', (wide, modal) => {
    atWidth(wide);
    render(<Sheet kind="inspector" />);
    const sheet = document.querySelector('[data-sheet-kind="inspector"]');
    expect(sheet).toHaveAttribute('data-sheet-modal', modal);
  });

  it('a task sheet ignores beside and stays modal', () => {
    atWidth(true);
    render(<Sheet kind="task" beside />);
    const dialog = screen.getByRole('dialog', { name: 'Step 2' });
    expect(dialog).toHaveAttribute('data-sheet-kind', 'task');
    expect(dialog).toHaveAttribute('data-sheet-modal', 'true');
  });
});
