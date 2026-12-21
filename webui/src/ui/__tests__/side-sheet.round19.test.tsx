/**
 * Sheet widths and the two side sheet kinds (Round 19 UIF, sweep finding 8).
 *
 * `ui/sheet` keeps every existing size and gains the named `record` (560px) and `wide`
 * (736px) widths. `SideSheet kind="inspector"` is a non-modal labelled region from 1280px
 * (no scrim, an outside click or Escape in a field beside it never closes it) and modal
 * below; `kind="task"` is always modal.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../sheet';
import { INSPECTOR_MODELESS_QUERY, SHEET_KIND_WIDTH, SideSheet, SideSheetContent } from '../side-sheet';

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

const tokens = (el: Element) => el.className.split(/\s+/);

describe('sheet widths', () => {
  it.each([
    ['sm', 'max-w-sm'],
    ['default', 'max-w-md'],
    ['record', 'max-w-[35rem]'],
    ['lg', 'max-w-2xl'],
    ['wide', 'max-w-[46rem]'],
    ['xl', 'max-w-[56rem]'],
    ['full', 'max-w-full'],
  ] as const)('a %s side sheet is %s wide', (size, cls) => {
    render(
      <Sheet defaultOpen>
        <SheetContent size={size}>
          <SheetTitle>Width</SheetTitle>
          <SheetDescription>Body</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    expect(tokens(screen.getByRole('dialog'))).toEqual(expect.arrayContaining(['w-full', cls]));
  });

  it('bounds a bottom sheet by height, never width', () => {
    render(
      <Sheet defaultOpen>
        <SheetContent side="bottom" size="xl">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Body</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    const dialog = tokens(screen.getByRole('dialog'));
    expect(dialog).toContain('max-h-[80dvh]');
    expect(dialog.some((t) => t.startsWith('max-w-'))).toBe(false);
  });

  it('lets a consumer cap a full sheet (the leading edge then keeps its radius)', () => {
    render(
      <Sheet defaultOpen>
        <SheetContent size="full" className="max-w-[min(98vw,1400px)]">
          <SheetTitle>Capped</SheetTitle>
          <SheetDescription>Body</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    const dialog = tokens(screen.getByRole('dialog'));
    expect(dialog).toContain('max-w-[min(98vw,1400px)]');
    expect(dialog).not.toContain('sm:rounded-none');
  });
});

function Inspector({ onOpenChange = vi.fn(), kind = 'inspector' as const }: { onOpenChange?: () => void; kind?: 'inspector' | 'task' }) {
  return (
    <>
      <input aria-label="Search the list" />
      <button type="button">Another row</button>
      <SideSheet kind={kind} open onOpenChange={onOpenChange}>
        <SideSheetContent aria-describedby={undefined}>
          <SheetTitle>Audit record</SheetTitle>
          <p>Body</p>
        </SideSheetContent>
      </SideSheet>
    </>
  );
}

describe('SideSheet kind="inspector"', () => {
  it('sits beside the list from 1280px: a named region, no scrim, record width', () => {
    atWidth(true);
    render(<Inspector />);
    const region = screen.getByRole('region', { name: 'Audit record' });
    expect(region).toHaveAttribute('data-sheet-kind', 'inspector');
    expect(region).toHaveAttribute('data-sheet-modal', 'false');
    expect(tokens(region)).toContain('max-w-[35rem]');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('[data-state="open"].fixed.inset-0')).toBeNull();
    expect(SHEET_KIND_WIDTH.inspector).toBe('record');
  });

  it('stays open on an outside click and on Escape in a field beside it', () => {
    atWidth(true);
    const onOpenChange = vi.fn();
    render(<Inspector onOpenChange={onOpenChange} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Another row' }));
    fireEvent.focus(screen.getByRole('button', { name: 'Another row' }));
    const field = screen.getByRole('textbox', { name: 'Search the list' });
    field.focus();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
    // Escape from elsewhere still closes it.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('is modal below 1280px (no room beside the list)', () => {
    atWidth(false);
    render(<Inspector />);
    const dialog = screen.getByRole('dialog', { name: 'Audit record' });
    expect(dialog).toHaveAttribute('data-sheet-modal', 'true');
    expect(screen.queryByRole('region', { name: 'Audit record' })).toBeNull();
  });
});

describe('SideSheet kind="task"', () => {
  it('is always modal, at the default task width', () => {
    atWidth(true);
    render(<Inspector kind="task" />);
    const dialog = screen.getByRole('dialog', { name: 'Audit record' });
    expect(dialog).toHaveAttribute('data-sheet-kind', 'task');
    expect(dialog).toHaveAttribute('data-sheet-modal', 'true');
    expect(tokens(dialog)).toContain('max-w-md');
  });

  it('takes a named width', () => {
    atWidth(true);
    render(
      <SideSheet kind="task" open>
        <SideSheetContent width="lg" aria-describedby={undefined}>
          <SheetTitle>Edit source</SheetTitle>
        </SideSheetContent>
      </SideSheet>,
    );
    expect(tokens(screen.getByRole('dialog', { name: 'Edit source' }))).toContain('max-w-2xl');
  });
});

/** A list whose rows open the sheet (no Radix trigger), as a record reader is opened. */
function RowList({ kind, onClose }: { kind: 'inspector' | 'task'; onClose?: (event: Event) => void }) {
  const [record, setRecord] = React.useState<string | null>(null);
  return (
    <>
      {['Row 1', 'Row 2'].map((row) => (
        <button key={row} type="button" onClick={() => setRecord(row)}>
          {row}
        </button>
      ))}
      <SideSheet kind={kind} open={record !== null} onOpenChange={(next) => (next ? undefined : setRecord(null))}>
        <SideSheetContent aria-describedby={undefined} onCloseAutoFocus={onClose}>
          <SheetTitle>{record ?? 'Record'}</SheetTitle>
          <button type="button" onClick={() => setRecord(null)}>
            Done
          </button>
        </SideSheetContent>
      </SideSheet>
    </>
  );
}

function openFrom(name: string) {
  const row = screen.getByRole('button', { name });
  act(() => row.focus());
  fireEvent.click(row);
  return row;
}

describe('SideSheet focus return (UIF-D3, WCAG 2.4.3)', () => {
  it.each([
    ['inspector', true],
    ['inspector', false],
    ['task', true],
    ['task', false],
  ] as const)('a %s sheet (wide: %s) opened from a row hands focus back to that row on Escape', async (kind, wide) => {
    atWidth(wide);
    render(<RowList kind={kind} />);
    const row = openFrom('Row 1');
    const sheet = await screen.findByText('Done');
    await waitFor(() => expect(sheet.closest('[data-sheet-kind]')?.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Done')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('beside the list, returns focus to the row that last swapped the record', async () => {
    atWidth(true);
    render(<RowList kind="inspector" />);
    openFrom('Row 1');
    await screen.findByText('Done');
    const second = openFrom('Row 2');
    expect(screen.getByRole('region', { name: 'Row 2' })).toBeInTheDocument();
    // Back into the sheet, then close it from its own button.
    const done = screen.getByRole('button', { name: 'Done' });
    act(() => done.focus());
    expect(document.activeElement).toBe(done);
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByText('Done')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(second));
  });

  it('leaves focus to a caller that returns it itself', async () => {
    atWidth(false);
    const elsewhere = document.createElement('button');
    elsewhere.textContent = 'Elsewhere';
    document.body.appendChild(elsewhere);
    try {
      render(
        <RowList
          kind="task"
          onClose={(event) => {
            event.preventDefault();
            elsewhere.focus();
          }}
        />,
      );
      openFrom('Row 1');
      await screen.findByText('Done');
      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByText('Done')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(elsewhere));
    } finally {
      elsewhere.remove();
    }
  });
});
