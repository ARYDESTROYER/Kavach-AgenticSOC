/**
 * The Audit log's header (Round 21 UIG2-D7, D8, D2): Export is the one action, Shortcuts is a
 * ghost button with a visible word in the menu slot, the `?` key opens the same dialog, and the
 * scope line says "times in UTC" at offset zero.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
  submit: vi.fn(),
  record: vi.fn(),
  request: vi.fn(),
  demo: { active: false, confirmed: true, loading: false, status: { mode: 'off' as string, run_id: null as string | null } },
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() },
  misc: {} as Record<string, unknown>,
  ready: true,
  patchMisc: vi.fn(async () => true),
}));

vi.mock('@/lib/api-audit', () => ({
  AUDIT_COUNT_CAP: 100_001,
  listAuditPage: h.list,
  countAudit: h.count,
  getAuditRecord: h.record,
  submitAuditExport: h.submit,
}));
vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    body?: unknown;
    constructor(status: number, message: string, body?: unknown) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError,
    request: h.request,
    api: { jobs: { get: vi.fn(), artifact: vi.fn() } },
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
  };
});
vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ authEnabled: false, hasPermission: () => true }),
}));
vi.mock('@/soc/demo', () => ({ useDemo: () => h.demo }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: h.misc }, ready: h.ready, loaded: h.ready, patchMisc: h.patchMisc }),
}));

import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '@/soc/router';
import Audit, { scopeZoneWords } from '@/soc/pages/Audit';
import { page, rows } from '@/soc/components/audit/__tests__/audit-fixtures';

function renderAudit(hash = '#/audit') {
  window.location.hash = hash;
  return render(
    <TooltipProvider>
      <RouterProvider>
        <Audit />
      </RouterProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  h.list.mockReset();
  h.list.mockResolvedValue(page(rows(3)));
  h.misc = { time_zone: 'utc' };
  h.ready = true;
  h.demo = { active: false, confirmed: true, loading: false, status: { mode: 'off', run_id: null } };
});
afterEach(() => {
  window.location.hash = '';
});

describe('the Audit header (UIG2)', () => {
  it('Shortcuts is a labelled menu button', async () => {
    renderAudit();
    await screen.findByText('Settings changed 1');
    const button = screen.getByRole('button', { name: 'Shortcuts' });
    expect(button.closest('[data-page-header-menu]')).not.toBeNull();
    expect(button).toHaveAttribute('aria-keyshortcuts', '?');
    expect(screen.queryByRole('button', { name: 'Keyboard shortcuts' })).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('the ? key still opens the dialog', async () => {
    renderAudit();
    await screen.findByText('Settings changed 1');
    fireEvent.keyDown(document.body, { key: '?' });
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('the scope line says times in UTC at offset zero', async () => {
    renderAudit();
    await screen.findByText('Settings changed 1');
    await waitFor(() => expect(screen.getByTestId('audit-scope-line')).toHaveTextContent('times in UTC'));
    expect(scopeZoneWords('utc', Date.now())).toBe('UTC');
    // A local zone reads its offset, and an offset of zero reads UTC (one spelling).
    expect(scopeZoneWords('local', Date.now())).toMatch(/^(UTC|local time \(UTC[+-]\d+(:\d\d)?\))$/);
  });
});
