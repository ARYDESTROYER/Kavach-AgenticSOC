/**
 * Round 19 (EVR, SPEC 5.2, 7.3): the Case Manager's Event activity scope: the offer rule
 * and badge, the server query, the row words, the intro by routing mode, the empty queue,
 * live frames that are ignored or counted but never fetched unless loaded, in-place
 * updates, the bulk Reinvestigate limit, and the compact rows the detail never reads
 * member data from.
 */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Case } from '@/lib/types';
import CaseManager from '../CaseManager';

expect.extend(toHaveNoViolations);

const NO_SIGNAL = 'no routing signal: event clusters go to an investigation on a signal, not on volume';

const mocks = vi.hoisted(() => ({
  listCases: vi.fn(),
  getCase: vi.fn(),
  getSettings: vi.fn(),
  apiGet: vi.fn(),
  submitJob: vi.fn(),
  navigate: vi.fn(),
  routeOpts: undefined as Record<string, unknown> | undefined,
  permissions: new Set<string>(),
  streamOnEvent: null as null | ((event: { type: string; data: unknown }) => void),
  detailPreview: null as Case | null,
  routing: { mode: 'signal' as 'signal' | 'volume', changed_on_upgrade: false },
  misc: {} as Record<string, unknown>,
}));

vi.mock('@/soc/investigations/useAiRun', () => ({ useAiRun: () => null }));
vi.mock('@/soc/investigations/aiRunText', () => ({ aiRunAccessibleText: () => null }));
vi.mock('@/soc/investigations/AiRunMark', () => ({ AiRunMark: () => null }));
vi.mock('@/soc/investigations/AiRunCloseNotice', () => ({ AiRunCloseNotice: () => null }));
vi.mock('@/soc/investigations/AiQueueNotice', () => ({ AiQueueNotice: () => null }));
vi.mock('@/soc/chat-activity/case-glyph', () => ({ useCaseChatActivity: () => ({ status: null, text: '' }) }));
vi.mock('../casedetail/explain/RiskExplain', () => ({
  RiskExplain: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/soc/hooks/useMediaQuery', async () => {
  const actual = await vi.importActual<typeof import('@/soc/hooks/useMediaQuery')>('@/soc/hooks/useMediaQuery');
  return { ...actual, useMediaQuery: (query: string) => query === '(min-width: 1280px)' };
});
vi.mock('@/lib/api-reviews', () => ({
  getAutoCloseReviewSummary: async () => ({ enabled: false, pending: 0, disagreed_open: 0, sampled_today: 0, daily_cap: 10 }),
}));
vi.mock('@/soc/prefs', async () => {
  const actual = await vi.importActual<typeof import('@/soc/prefs')>('@/soc/prefs');
  return {
    ...actual,
    useOptionalPrefs: () => ({ ready: true, prefs: { misc: mocks.misc }, patchMisc: vi.fn(async () => undefined) }),
  };
});
vi.mock('@/lib/useEventStream', async () => {
  const actual = await vi.importActual<typeof import('@/lib/useEventStream')>('@/lib/useEventStream');
  return {
    ...actual,
    useEventStream: (topics: string[], opts: { onEvent?: (event: { type: string; data: unknown }) => void } = {}) => {
      if (topics.includes('cases')) mocks.streamOnEvent = opts.onEvent ?? null;
      return { live: false };
    },
  };
});
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      listCases: mocks.listCases,
      getCase: mocks.getCase,
      getSettings: mocks.getSettings,
      get: mocks.apiGet,
      jobs: { ...actual.api.jobs, submit: mocks.submitJob },
    },
  };
});
vi.mock('sonner', () => ({ toast: { loading: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@/soc/auth', () => ({
  useAuth: () => ({
    username: 'analyst.one',
    hasPermission: (resource: string, action: string) => mocks.permissions.has(`${resource}:${action}`),
  }),
}));
vi.mock('@/soc/demo', async () => {
  const actual = await vi.importActual<typeof import('@/soc/demo')>('@/soc/demo');
  return { ...actual, useDemo: () => ({ status: { mode: 'off', active: false, run_id: null }, active: false, loading: false, refresh: async () => ({}) }) };
});
vi.mock('@/soc/router', () => ({
  useRoute: () => ({ page: 'case_manager', opts: mocks.routeOpts, navigate: mocks.navigate }),
  useNavigateOptional: () => mocks.navigate,
}));
vi.mock('@/soc/components/Can', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Can: ({ resource, action, children }: { resource: string; action: string; children: React.ReactNode }) =>
    mocks.permissions.has(`${resource}:${action}`) ? <>{children}</> : null,
}));
vi.mock('../CaseDetail.api', async () => {
  const actual = await vi.importActual<typeof import('../CaseDetail.api')>('../CaseDetail.api');
  return { ...actual, listPickableUsers: vi.fn(async () => []) };
});
vi.mock('../CaseDetail', () => ({
  CaseDetail: ({ caseId, previewCase }: { caseId: string; previewCase?: Case | null }) => {
    mocks.detailPreview = previewCase ?? null;
    return <section data-testid="embedded-case-detail" data-case-id={caseId} />;
  },
}));

const TERMINAL = new Set(['closed', 'resolved']);
const OPEN = new Set(['new', 'open', 'needs_human', 'investigating', 'escalated', 'on_hold']);

function isActivity(c: Case): boolean {
  const reason = String((c as { awaiting_reason?: string }).awaiting_reason ?? '');
  return (
    OPEN.has(String(c.status)) &&
    c.origin_role === 'event' &&
    c.verdict == null &&
    c.decision_by == null &&
    !String(c.assignee ?? '').trim() &&
    Boolean(reason) &&
    !reason.startsWith('deferred:')
  );
}

/** A stand-in for `GET /api/cases` that honours `activity`, `compact` and the member sort. */
function serve(dataset: Case[]) {
  return async (query: Record<string, unknown> = {}) => {
    let rows = [...dataset];
    if (query.status_group === 'active') rows = rows.filter((c) => !TERMINAL.has(String(c.status)));
    if (query.activity === 'only') rows = rows.filter(isActivity);
    if (query.activity === 'exclude') rows = rows.filter((c) => !isActivity(c));
    if (query.sort_field === 'member_count') {
      rows.sort((a, b) => (b.member_count ?? 0) - (a.member_count ?? 0));
    } else {
      rows.sort((a, b) => (String(a.updated_at) < String(b.updated_at) ? 1 : -1));
    }
    const offset = Number(query.offset || 0);
    const limit = Number(query.limit || 50);
    let page = rows.slice(offset, offset + limit);
    if (query.compact === 'true') {
      page = page.map(({ member_event_ids: _i, member_event_keys: _k, member_event_millis: _m, ...rest }) => rest as Case);
    }
    return {
      cases: page,
      total: rows.length,
      ...(query.activity ? { activity_applied: query.activity, events_routing: mocks.routing } : {}),
      ...(query.compact === 'true' ? { compact_applied: true } : {}),
    };
  };
}

function eventCase(i: number, members = 10 + i): Case {
  return {
    case_id: `evt-${String(i).padStart(3, '0')}`,
    case_number: `CASE-${7000 + i}`,
    title: `Event cluster ${i}`,
    status: 'new',
    origin_role: 'event',
    assignee: '',
    member_count: members,
    member_event_ids: Array.from({ length: Math.min(members, 3) }, (_, k) => `id-${i}-${k}`),
    member_event_keys: Array.from({ length: Math.min(members, 3) }, (_, k) => `key-${i}-${k}`),
    awaiting_reason: NO_SIGNAL,
    severity_band: 'low',
    risk_score: 20,
    updated_at: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(),
  } as Case;
}

const ALERT_CASE: Case = {
  case_id: 'case-alert',
  case_number: 'CASE-0001',
  title: 'Suspicious sign-in',
  status: 'needs_human',
  verdict: 'NEEDS_HUMAN',
  origin_role: 'alert',
  severity_band: 'high',
  risk_score: 70,
  updated_at: '2026-12-10T10:00:00Z',
};

const BUSY = eventCase(1, 312);
const QUIET = eventCase(2, 5);

let dataset: Case[] = [];

beforeEach(() => {
  window.localStorage.clear();
  mocks.navigate.mockReset();
  mocks.routeOpts = undefined;
  mocks.permissions = new Set(['cases:write', 'cases:assign', 'cases:close', 'cases:reinvestigate']);
  mocks.routing = { mode: 'signal', changed_on_upgrade: false };
  mocks.misc = {};
  mocks.detailPreview = null;
  dataset = [ALERT_CASE, BUSY, QUIET];
  mocks.listCases.mockReset().mockImplementation((query: Record<string, unknown>) => serve(dataset)(query));
  mocks.getCase.mockReset().mockImplementation(async (id: string) => {
    const item = dataset.find((c) => c.case_id === id);
    if (!item) throw new Error('Case not found');
    return item;
  });
  mocks.getSettings.mockReset().mockResolvedValue({ prefs: { auto_investigate_risk_floor: 70 } });
  mocks.apiGet.mockReset().mockRejectedValue(new Error('no budget'));
  mocks.submitJob.mockReset();
});

async function openEventActivity() {
  const user = userEvent.setup();
  const radio = await screen.findByRole('radio', { name: /^Event activity/ });
  await user.click(radio);
  await screen.findByRole('heading', { level: 2, name: 'Event activity' });
  return user;
}

describe('the Event activity scope', () => {
  it('is offered with its count and reads Active without it', async () => {
    render(<CaseManager />);
    expect(await screen.findByText('Suspicious sign-in')).toBeInTheDocument();
    // Active leaves Event activity out, and every queue read is compact.
    expect(screen.queryByText('Event cluster 1')).not.toBeInTheDocument();
    const reads = mocks.listCases.mock.calls.map(([q]) => q as Record<string, unknown>);
    expect(reads.some((q) => q.activity === 'exclude' && q.compact === 'true' && q.status_group === 'active')).toBe(true);
    expect(reads.some((q) => q.activity === 'only' && q.limit === 1 && q.compact === 'true')).toBe(true);
    const radio = await screen.findByRole('radio', { name: 'Event activity, 2 not investigated' });
    expect(within(radio).getByTestId('case-queue-events-badge')).toHaveTextContent('2');
  });

  it('words a share-held event cluster in Active short beside a clock, the full words in its title (X14)', async () => {
    const held = {
      ...eventCase(3, 9),
      title: 'Held event cluster',
      awaiting_reason: 'deferred: event investigations reached their share of the daily AI budget',
    } as Case;
    dataset = [ALERT_CASE, held];
    render(<CaseManager />);
    const title = await screen.findByText('Held event cluster');
    const row = title.closest('[data-testid="case-queue-row"]') as HTMLElement;
    const words = within(row).getByTestId('case-queue-status-words');
    expect(words).toHaveAttribute('title', 'Waiting for budget room');
    expect(words).toHaveTextContent('Budget wait');
    expect(within(row).getByTestId('case-queue-waiting-glyph')).toBeInTheDocument();
    // The accessible name keeps the whole words.
    const names = Array.from(row.querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label') ?? '');
    expect(names.some((name) => name.includes('Waiting for budget room'))).toBe(true);
  });

  it('is not offered while nothing waits there', async () => {
    dataset = [ALERT_CASE];
    render(<CaseManager />);
    expect(await screen.findByText('Suspicious sign-in')).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.listCases).toHaveBeenCalledWith(expect.objectContaining({ activity: 'only', limit: 1 })),
    );
    expect(screen.queryByRole('radio', { name: /^Event activity/ })).not.toBeInTheDocument();
  });

  it('caps the badge at 99+ and keeps the exact count in the name', async () => {
    dataset = [ALERT_CASE, ...Array.from({ length: 120 }, (_, i) => eventCase(i + 10))];
    render(<CaseManager />);
    const radio = await screen.findByRole('radio', { name: 'Event activity, 120 not investigated' });
    expect(within(radio).getByTestId('case-queue-events-badge')).toHaveTextContent('99+');
  });

  it('lists only Event activity, most events first, with its row words and an explained scope line', async () => {
    render(<CaseManager />);
    await openEventActivity();
    await waitFor(() =>
      expect(mocks.listCases).toHaveBeenCalledWith(
        expect.objectContaining({ activity: 'only', sort_field: 'member_count', sort_order: 'desc', compact: 'true', offset: 0 }),
      ),
    );
    const rows = await screen.findAllByTestId('case-queue-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Event cluster 1');
    const words = within(rows[0]).getByTestId('case-queue-status-words');
    expect(words).toHaveTextContent('Event activity · 312 events');
    expect(words).toHaveAttribute('title', 'Event activity · 312 events');
    // The count always shows; the word joins it from a 26rem queue.
    expect(within(words).getByText('312 events').className).not.toMatch(/\bhidden\b/);
    expect(within(words).getByText('Event activity')).toHaveClass('hidden', '@[26rem]/queue:inline');
    expect(within(rows[0]).getByTestId('case-queue-event-activity-glyph')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('button', { name: /Event activity, 312 events/ })).toBeInTheDocument();
    expect(screen.queryByText('Suspicious sign-in')).not.toBeInTheDocument();
    expect(screen.getByTestId('case-queue-scope')).toHaveTextContent('2 event clusters · 2 loaded');
    // The sort menu offers Most events and Latest only.
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Most events, sort and view options/ }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitemradio', { name: 'Most events' })).toBeChecked();
    expect(within(menu).getByRole('menuitemradio', { name: 'Latest' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitemradio', { name: 'Highest risk' })).not.toBeInTheDocument();
  });

  it('opens from the in-memory queueScope key', async () => {
    mocks.routeOpts = { queueScope: 'events' };
    render(<CaseManager />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Event activity' })).toBeInTheDocument();
    expect(await screen.findByText('Event cluster 1')).toBeInTheDocument();
  });

  it('says what the scope holds, by routing mode', async () => {
    render(<CaseManager />);
    await openEventActivity();
    const intro = await screen.findByTestId('event-activity-intro');
    expect(intro).toHaveTextContent('Correlated event clusters that no signal sent to an investigation.');
    expect(intro).toHaveTextContent('none of it counts toward Active or the SLA');
    expect(intro).not.toHaveTextContent('Since version 0.2.1');
  });

  it('says the routing score floor in volume mode, and the upgrade with a settings link for a manager', async () => {
    mocks.routing = { mode: 'volume', changed_on_upgrade: true };
    mocks.permissions.add('settings:read');
    mocks.permissions.add('settings:manage');
    render(<CaseManager />);
    const user = await openEventActivity();
    const intro = await screen.findByTestId('event-activity-intro');
    await waitFor(() =>
      expect(intro).toHaveTextContent('Correlated event clusters whose routing score is below the floor of 70.'),
    );
    expect(intro).toHaveTextContent('Since version 0.2.1 event clusters go to an investigation on a signal, not on volume.');
    // X17: a case held under signal routing keeps its no-signal reason after the change.
    expect(intro).toHaveTextContent('Cases held before a routing change keep their reason until new events arrive.');
    await user.click(within(intro).getByRole('button', { name: 'Event routing settings' }));
    expect(mocks.navigate).toHaveBeenCalledWith('settings', { section: 'advanced', anchor: 'advanced-event-routing' });
  });

  it('shows its own empty queue', async () => {
    mocks.routeOpts = { queueScope: 'events' };
    dataset = [ALERT_CASE];
    render(<CaseManager />);
    expect(await screen.findByText('No event activity')).toBeInTheDocument();
    expect(
      screen.getByText('Event clusters that no signal sent to an investigation show here. None are waiting.'),
    ).toBeInTheDocument();
  });

  it('hands the detail a compact row, so member data comes from the case read', async () => {
    mocks.routeOpts = { queueScope: 'events' };
    render(<CaseManager />);
    const user = userEvent.setup();
    const row = (await screen.findAllByTestId('case-queue-row'))[0];
    await user.click(within(row).getByRole('button', { name: /Event cluster 1/ }));
    await screen.findByTestId('embedded-case-detail');
    expect(mocks.detailPreview?.case_id).toBe(BUSY.case_id);
    expect(mocks.detailPreview?.member_event_ids).toBeUndefined();
    expect(mocks.detailPreview?.member_event_keys).toBeUndefined();
    expect(mocks.detailPreview?.member_count).toBe(312);
  });
});

describe('live frames', () => {
  function frame(data: Record<string, unknown>) {
    act(() => {
      mocks.streamOnEvent?.({ type: 'case.changed', data });
    });
  }

  it('Active never fetches an Event activity case it has not loaded', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<CaseManager />);
      expect(await screen.findByText('Suspicious sign-in')).toBeInTheDocument();
      mocks.getCase.mockClear();
      frame({ case_id: 'evt-new', status: 'new', created: true, activity: true });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(mocks.getCase).not.toHaveBeenCalled();
      expect(screen.queryByTestId('case-queue-show-new')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Event activity counts a new one toward Show without reading it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mocks.routeOpts = { queueScope: 'events' };
      render(<CaseManager />);
      expect(await screen.findByText('Event cluster 1')).toBeInTheDocument();
      mocks.getCase.mockClear();
      frame({ case_id: 'evt-new', status: 'new', created: true, activity: true });
      expect(await screen.findByTestId('case-queue-show-new')).toHaveTextContent('1 new case · Show');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(mocks.getCase).not.toHaveBeenCalledWith('evt-new');
    } finally {
      vi.useRealTimers();
    }
  });

  it('updates a loaded row in place without moving it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mocks.routeOpts = { queueScope: 'events' };
      render(<CaseManager />);
      expect(await screen.findByText('Event cluster 1')).toBeInTheDocument();
      const callsBefore = mocks.listCases.mock.calls.filter(([q]) => (q as { limit?: number }).limit !== 1).length;
      // The quiet cluster grows past the busy one: it stays second until Show or Refresh.
      dataset = dataset.map((c) => (c.case_id === QUIET.case_id ? { ...c, member_count: 900 } : c));
      frame({ case_id: QUIET.case_id, status: 'new', activity: true });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      await waitFor(() => expect(mocks.getCase).toHaveBeenCalledWith(QUIET.case_id));
      const rows = screen.getAllByTestId('case-queue-row');
      expect(rows[1]).toHaveTextContent('Event activity · 900 events');
      expect(rows[0]).toHaveTextContent('Event cluster 1');
      const callsAfter = mocks.listCases.mock.calls.filter(([q]) => (q as { limit?: number }).limit !== 1).length;
      expect(callsAfter).toBe(callsBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('bulk work in Event activity', () => {
  it('limits Reinvestigate to 25 event clusters at a time', async () => {
    dataset = [ALERT_CASE, ...Array.from({ length: 30 }, (_, i) => eventCase(i + 10))];
    mocks.routeOpts = { queueScope: 'events' };
    render(<CaseManager />);
    await screen.findByText('Event cluster 10');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible cases' }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more bulk actions for/i }));
    const menu = await screen.findByRole('menu');
    const item = within(menu).getByTestId('bulk-reinvestigate-limited');
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('Investigate up to 25 event clusters at a time.');
  });

  it('states the share in the Reinvestigate confirm', async () => {
    mocks.routeOpts = { queueScope: 'events' };
    render(<CaseManager />);
    await screen.findByText('Event cluster 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible cases' }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /more bulk actions for/i }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Reinvestigate' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByTestId('event-share-confirm-line')).toHaveTextContent(
      'Investigations of event clusters stop once the AI spend reaches the share of the budget kept for them',
    );
  });
});

describe('density', () => {
  it('follows the Appearance table density until the queue has its own choice', async () => {
    mocks.misc = { table_density: 'compact' };
    render(<CaseManager />);
    const row = (await screen.findAllByTestId('case-queue-row'))[0];
    // Compact is one line: no second meta line.
    expect(within(row).queryByTestId('case-queue-meta')).not.toBeInTheDocument();
  });

  it('keeps the two-line rows by default', async () => {
    render(<CaseManager />);
    const row = (await screen.findAllByTestId('case-queue-row'))[0];
    expect(within(row).getByTestId('case-queue-meta')).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('has no axe violations in the Event activity scope', async () => {
    mocks.routeOpts = { queueScope: 'events' };
    const { container } = render(<CaseManager />);
    await screen.findByText('Event cluster 1');
    await screen.findByTestId('event-activity-intro');
    // Side by side, the queue opens its first case on arrival, one render after the rows show.
    // Wait for it inside the async wrapper, so that render never lands outside act while axe
    // runs (it re-renders the view menu's trigger, whose anchor update then warned), and axe
    // reads the settled page (V-FLAKE-1).
    await waitFor(() => expect(screen.getByTestId('embedded-case-detail')).toHaveAttribute('data-case-id', BUSY.case_id));
    expect(await axe(container)).toHaveNoViolations();
  });
});
