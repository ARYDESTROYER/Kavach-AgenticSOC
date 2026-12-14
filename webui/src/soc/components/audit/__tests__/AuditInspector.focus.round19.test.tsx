/**
 * The audit inspector on the shared inspector sheet (Round 19 UIX SPEC 5.7, CR-07): from
 * 1280px a non-modal region beside the list (an outside click never closes it, focus moves
 * to the title only for a click, Enter or the modal form, so J and K keep it on the row);
 * below 1280px a modal dialog with focus on the title; Escape closes; the record's time is
 * written in the viewer's zone through `TimeText`.
 */
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: { time_zone: 'utc' } }, ready: true, loaded: true, patchMisc: vi.fn() }),
}));

import { formatEventTime } from '@/lib/time';
import { TooltipProvider } from '@/ui/tooltip';
import { INSPECTOR_MODELESS_QUERY } from '@/ui/side-sheet';
import { RouterProvider } from '@/soc/router';
import { AuditInspector, INSPECTOR_TITLE_ID, type AuditInspectorProps } from '../AuditInspector';
import { rec } from './audit-fixtures';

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
  cleanup();
  window.matchMedia = realMatchMedia;
});

const RECORD = rec({ record_id: 'mem:7', ts: '2026-10-25T15:09:15Z', event_label: 'Settings changed' });

function props(over: Partial<AuditInspectorProps> = {}): AuditInspectorProps {
  return {
    open: true,
    modal: false,
    phone: false,
    record: RECORD,
    loading: false,
    notFound: false,
    failed: false,
    onRetry: vi.fn(),
    position: { index: 0, count: 3 },
    notAppliedBy: null,
    onShowRecord: vi.fn(),
    onFollowRelated: vi.fn(),
    focusTitleOnOpen: false,
    canPrev: false,
    canNext: true,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onClose: vi.fn(),
    onCloseAutoFocus: vi.fn(),
    shareHref: '#/audit?record=mem%3A7',
    relatedOpts: () => null,
    canOpenCase: true,
    canOpenSource: true,
    announce: vi.fn(),
    ...over,
  };
}

function Harness(p: AuditInspectorProps) {
  return (
    <TooltipProvider>
      <RouterProvider>
        <button type="button">A row</button>
        <AuditInspector {...p} />
      </RouterProvider>
    </TooltipProvider>
  );
}

/** Flush the title focus the sheet schedules for the next frame. */
async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));
  });
}

describe('AuditInspector on the inspector sheet (Round 19)', () => {
  it('sits beside the list from 1280px: a labelled region, no modal flag, focus stays on the row', async () => {
    atWidth(true);
    const row = () => screen.getByRole('button', { name: 'A row' });
    const { rerender } = render(<Harness {...props({ open: false })} />);
    row().focus();
    rerender(<Harness {...props()} />);
    const sheet = await waitFor(() => {
      const el = document.querySelector('[data-audit-inspector]');
      if (!el) throw new Error('no inspector');
      return el as HTMLElement;
    });
    expect(sheet.getAttribute('data-audit-inspector')).toBe('region');
    expect(sheet).not.toHaveAttribute('aria-modal');
    expect(sheet).toHaveAttribute('aria-labelledby', INSPECTOR_TITLE_ID);
    await nextFrame();
    expect(row()).toHaveFocus();
  });

  it('never closes on a click outside it when it sits beside the list', async () => {
    atWidth(true);
    const p = props();
    render(<Harness {...p} />);
    await screen.findByText('Settings changed', { selector: `#${INSPECTOR_TITLE_ID}` });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'A row' }));
    fireEvent.mouseDown(screen.getByRole('button', { name: 'A row' }));
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it('moves focus to the title for a click or Enter', async () => {
    atWidth(true);
    render(<Harness {...props({ focusTitleOnOpen: true })} />);
    await screen.findByText('Settings changed', { selector: `#${INSPECTOR_TITLE_ID}` });
    await nextFrame();
    expect(document.getElementById(INSPECTOR_TITLE_ID)).toHaveFocus();
  });

  it('is a modal dialog below 1280px with focus on the title, and Escape closes it', async () => {
    atWidth(false);
    const p = props({ modal: true });
    render(<Harness {...p} />);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.getAttribute('data-audit-inspector')).toBe('modal');
    await nextFrame();
    expect(document.getElementById(INSPECTOR_TITLE_ID)).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("writes the record's time in the viewer's zone", async () => {
    atWidth(true);
    render(<Harness {...props()} />);
    await screen.findByText('Settings changed', { selector: `#${INSPECTOR_TITLE_ID}` });
    const time = document.querySelector('time[data-time-kind="event"]');
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute('datetime', '2026-10-25T15:09:15.000Z');
    expect(time?.textContent).toBe(formatEventTime(RECORD.ts, { zone: 'utc' }));
  });
});

// Keep React in scope for the JSX transform of older tooling.
void React;
