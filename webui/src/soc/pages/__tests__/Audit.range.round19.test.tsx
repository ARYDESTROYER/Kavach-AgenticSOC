/**
 * The Audit log's range, zone, migration, density and Demo line (Round 19 UIX SPEC 5.7):
 * one picker with the quick ranges, the calendar ranges and a Custom range (Audit's own
 * custom range form is gone); a calendar range is resolved in the viewer's zone before it
 * is sent while the URL keeps its token; the Time header menu sets the Appearance zone for
 * every page; an earlier UTC choice made on this page is offered back once; a compact
 * table tightens the rows; and Demo mode speaks through the one Demo line.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

import { zoneLabel } from '@/lib/time';
import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '@/soc/router';
import Audit from '@/soc/pages/Audit';
import { page, rec, rows } from '@/soc/components/audit/__tests__/audit-fixtures';

const LEGACY_KEY = 'soc.audit.timezone';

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

/** The body cells of the audit grid. */
const bodyCells = () => Array.from(screen.getByRole('grid', { name: 'Audit events' }).querySelectorAll('tbody td'));

const lastQuery = () => h.list.mock.calls[h.list.mock.calls.length - 1][0];

/** The start of a UTC day, `days` from today, as an ISO instant. */
function utcDayStart(days: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days)).toISOString();
}

beforeEach(() => {
  h.list.mockReset();
  h.list.mockResolvedValue(page(rows(3)));
  h.patchMisc.mockClear();
  h.misc = { time_zone: 'utc' };
  h.ready = true;
  h.demo = { active: false, confirmed: true, loading: false, status: { mode: 'off', run_id: null } };
  window.localStorage.removeItem(LEGACY_KEY);
});

afterEach(() => {
  cleanup();
  window.location.hash = '';
  window.localStorage.removeItem(LEGACY_KEY);
});

describe('Audit range (Round 19)', () => {
  it('resolves a calendar range in the viewer zone before it is sent, and keeps the token', async () => {
    renderAudit('#/audit?scope=people&from=now-1d%2Fd&to=now%2Fd');
    await screen.findByText('Settings changed 1');
    expect(lastQuery()).toMatchObject({ from: utcDayStart(-1), to: utcDayStart(0) });
    expect(screen.getByRole('button', { name: 'Yesterday, time range' })).toBeInTheDocument();
    expect(screen.getByTestId('audit-scope-line')).toHaveTextContent('yesterday · times in UTC');
    expect(window.location.hash).toContain('from=now-1d%2Fd');
  });

  it('sends a quick range as written', async () => {
    renderAudit('#/audit?scope=people&from=now-24h');
    await screen.findByText('Settings changed 1');
    expect(lastQuery()).toMatchObject({ from: 'now-24h' });
    expect(lastQuery().to).toBeUndefined();
  });

  it('offers the quick ranges, the calendar ranges and Custom in one picker, with no second Custom button', async () => {
    const user = userEvent.setup();
    renderAudit();
    await screen.findByText('Settings changed 1');
    expect(screen.queryByRole('button', { name: /^Custom$/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /, time range$/ }));
    const panel = await screen.findByRole('dialog', { name: 'Time range' });
    expect(within(panel).getByRole('button', { name: 'Last 90 days' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Yesterday' })).toBeInTheDocument();
    expect(within(panel).getByRole('form', { name: 'Custom range' })).toBeInTheDocument();
    expect(within(panel).getByTestId('custom-range-zone')).toHaveTextContent('UTC');
    await user.click(within(panel).getByRole('button', { name: 'Yesterday' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ from: utcDayStart(-1), to: utcDayStart(0) }));
    expect(window.location.hash).toContain('from=now-1d%2Fd');
  });
});

describe('Audit zone (Round 19)', () => {
  it('sets the Appearance zone from the Time menu and says it applies to every page', async () => {
    const user = userEvent.setup();
    renderAudit();
    await screen.findByText('Settings changed 1');
    await user.click(screen.getByRole('button', { name: /^Time \(UTC\), newest first/ }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByTestId('audit-zone-scope')).toHaveTextContent('Applies to every page.');
    await user.click(within(menu).getByRole('menuitemradio', { name: `Local time (${zoneLabel('local')})` }));
    expect(h.patchMisc).toHaveBeenCalledWith({ time_zone: 'local' });
  });

  it('names the local offset in the scope line', async () => {
    h.misc = { time_zone: 'local' };
    renderAudit();
    await screen.findByText('Settings changed 1');
    // Round 21 UIG2-D2: a local zone at offset zero reads "times in UTC" (one spelling).
    const label = zoneLabel('local');
    expect(screen.getByTestId('audit-scope-line')).toHaveTextContent(label === 'UTC' ? 'times in UTC' : `times in local time (${label})`);
  });

  it('offers an earlier UTC choice back once and applies it everywhere', async () => {
    const user = userEvent.setup();
    h.misc = {};
    window.localStorage.setItem(LEGACY_KEY, 'utc');
    renderAudit();
    const note = await screen.findByTestId('audit-zone-migration');
    expect(note).toHaveTextContent('Audit times now follow your Appearance time zone');
    expect(note).toHaveTextContent('You chose UTC on this page before.');
    await user.click(within(note).getByRole('button', { name: 'Use UTC everywhere' }));
    expect(h.patchMisc).toHaveBeenCalledWith({ time_zone: 'utc' });
    expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(screen.queryByTestId('audit-zone-migration')).toBeNull();
    // The answered Callout is gone, so focus moves to the Time column's menu, never the body.
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-audit-time-header'));
  });

  it('keeps local time when asked and does not ask again', async () => {
    const user = userEvent.setup();
    h.misc = {};
    window.localStorage.setItem(LEGACY_KEY, 'utc');
    renderAudit();
    const note = await screen.findByTestId('audit-zone-migration');
    await user.click(within(note).getByRole('button', { name: 'Keep local time' }));
    expect(h.patchMisc).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(screen.queryByTestId('audit-zone-migration')).toBeNull();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-audit-time-header'));
  });

  it('deletes the old key silently when it read local or a zone is already stored', async () => {
    h.misc = {};
    window.localStorage.setItem(LEGACY_KEY, 'local');
    renderAudit();
    await screen.findByText('Settings changed 1');
    await waitFor(() => expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(screen.queryByTestId('audit-zone-migration')).toBeNull();
    cleanup();

    h.misc = { time_zone: 'utc' };
    window.localStorage.setItem(LEGACY_KEY, 'utc');
    renderAudit();
    await screen.findByText('Settings changed 1');
    await waitFor(() => expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(screen.queryByTestId('audit-zone-migration')).toBeNull();
  });

  it('waits for the preferences before it decides', async () => {
    h.misc = {};
    h.ready = false;
    window.localStorage.setItem(LEGACY_KEY, 'utc');
    renderAudit();
    await screen.findByText('Settings changed 1');
    expect(screen.queryByTestId('audit-zone-migration')).toBeNull();
    expect(window.localStorage.getItem(LEGACY_KEY)).toBe('utc');
  });
});

describe('Audit density and Demo (Round 19)', () => {
  it('tightens the body cells for a compact table', async () => {
    h.misc = { time_zone: 'utc', table_density: 'compact' };
    renderAudit();
    await screen.findByText('Settings changed 1');
    const cells = bodyCells();
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) expect(cell.className).toContain('py-1');
  });

  it('keeps the default padding otherwise', async () => {
    renderAudit();
    await screen.findByText('Settings changed 1');
    const cells = bodyCells();
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) expect(cell.className).not.toContain('py-1');
  });

  it('says what Demo mode changes on the one Demo line', async () => {
    h.demo = { active: true, confirmed: true, loading: false, status: { mode: 'seeded', run_id: 'r1' } };
    h.list.mockResolvedValue(page([rec({ record_id: 'demo:mem:1', demo: true, event_label: 'Verdict' })]));
    renderAudit();
    const note = await screen.findByTestId('audit-demo-note');
    expect(note).toHaveAttribute('data-demo-notice');
    expect(note).toHaveTextContent('Demo mode: Agent activity is demo data; sign-ins and settings changes are real.');
  });
});
