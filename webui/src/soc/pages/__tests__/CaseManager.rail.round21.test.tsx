/**
 * Round 21 (UIG1-D9, SPEC 4.4.6): the Case Manager queue's left rail marks an open Critical or
 * High case that nobody has responded to yet. The bar is never the only channel: the row's
 * accessible name says "awaiting a first response" and the severity word's title says nobody
 * has responded. The rule itself is pinned in `casedetail/__tests__/queue-rail.test.ts`; this
 * suite pins what the queue draws from it, including the live update that removes the rail.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';

import type { Case } from '@/lib/types';
import CaseManager, { CASE_MANAGER_HELP } from '../CaseManager';

const mocks = vi.hoisted(() => ({
  listCases: vi.fn(),
  getCase: vi.fn(),
  navigate: vi.fn(),
  reviewSummary: vi.fn(),
  getRunbookProgress: vi.fn(),
  streamOnEvent: null as null | ((event: { type: string; data: unknown }) => void),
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
vi.mock('@/lib/api-reviews', () => ({ getAutoCloseReviewSummary: mocks.reviewSummary }));
vi.mock('@/lib/api-runbooks', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-runbooks')>('@/lib/api-runbooks');
  return { ...actual, getRunbookProgress: mocks.getRunbookProgress };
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
  return { ...actual, api: { ...actual.api, listCases: mocks.listCases, getCase: mocks.getCase } };
});
vi.mock('sonner', () => ({ toast: { loading: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@/soc/auth', () => ({ useAuth: () => ({ username: 'analyst.one', hasPermission: () => false }) }));
vi.mock('@/soc/demo', async () => {
  const actual = await vi.importActual<typeof import('@/soc/demo')>('@/soc/demo');
  return {
    ...actual,
    useDemo: () => ({
      status: { mode: 'off', active: false, run_id: null },
      active: false,
      loading: false,
      refresh: async () => ({ mode: 'off', active: false, run_id: null }),
    }),
  };
});
vi.mock('@/soc/router', () => ({
  useRoute: () => ({ page: 'case_manager', opts: undefined, navigate: mocks.navigate }),
  useNavigateOptional: () => mocks.navigate,
}));
vi.mock('@/soc/components/Can', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Can: () => null,
}));
vi.mock('../CaseDetail.api', async () => {
  const actual = await vi.importActual<typeof import('../CaseDetail.api')>('../CaseDetail.api');
  return { ...actual, listPickableUsers: vi.fn(async () => []) };
});
vi.mock('../CaseDetail', () => ({
  CaseDetail: ({ caseId }: { caseId: string }) => <section data-testid="embedded-case-detail" data-case-id={caseId} />,
}));

const UNANSWERED: Case = {
  case_id: 'case-unanswered',
  case_number: 'CASE-2026-0201',
  title: 'Credential stuffing from one address',
  status: 'open',
  severity_band: 'critical',
  risk_score: 21,
  updated_at: '2026-07-20T10:20:00Z',
};

const ANSWERED_HIGH: Case = {
  case_id: 'case-answered',
  case_number: 'CASE-2026-0202',
  title: 'Admin login from a new country',
  status: 'investigating',
  severity_band: 'high',
  risk_score: 70,
  updated_at: '2026-07-20T10:10:00Z',
  acknowledged_at: '2026-07-20T10:05:00Z',
  status_history: [{ to_status: 'investigating', by: 'asha', at: '2026-07-20T10:05:00Z' }],
} as Case;

const OPEN_MEDIUM: Case = {
  case_id: 'case-medium',
  case_number: 'CASE-2026-0203',
  title: 'Port scan from a lab host',
  status: 'open',
  severity_band: 'medium',
  risk_score: 45,
  updated_at: '2026-07-20T10:00:00Z',
};

let dataset: Case[] = [];

function serve() {
  return async () => ({ cases: [...dataset], total: dataset.length });
}

function rowOf(caseId: string): HTMLElement {
  return document.querySelector(`[data-case-id="${caseId}"][data-testid="case-queue-row"]`) as HTMLElement;
}

describe('the Case Manager queue rail (UIG1-D9)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    dataset = [UNANSWERED, ANSWERED_HIGH, OPEN_MEDIUM];
    mocks.streamOnEvent = null;
    mocks.navigate.mockReset();
    mocks.reviewSummary
      .mockReset()
      .mockResolvedValue({ enabled: false, pending: 0, disagreed_open: 0, sampled_today: 0, daily_cap: 10 });
    mocks.getRunbookProgress.mockReset().mockResolvedValue({});
    mocks.listCases.mockReset().mockImplementation(serve());
    mocks.getCase.mockReset().mockImplementation(async (id: string) => dataset.find((c) => c.case_id === id));
  });

  it('the rail shows on the unanswered Critical row; its name says awaiting a first response and its severity title says nobody has responded', async () => {
    render(<CaseManager />);
    await screen.findByText('Credential stuffing from one address');
    const row = rowOf(UNANSWERED.case_id);
    const rail = within(row).getByTestId('case-queue-severity-rail');
    expect(rail).toHaveAttribute('data-rail', 'critical');
    expect(rail).toHaveAttribute('aria-hidden');
    expect(rail).toHaveClass('pointer-events-none', 'absolute', 'inset-y-0', 'left-0', 'w-[3px]', 'bg-critical');
    const name = within(row).getByRole('button', { name: /awaiting a first response/ }).getAttribute('aria-label') ?? '';
    expect(name).toMatch(/Critical severity, awaiting a first response, risk 21/);
    expect(within(row).getByTestId('case-queue-severity')).toHaveAttribute(
      'title',
      'Severity derived from the risk score. Nobody has responded to this case yet.',
    );

    // A High case a person acknowledged and a Medium case draw no rail, and their names and
    // titles say nothing of a first response.
    for (const other of [ANSWERED_HIGH, OPEN_MEDIUM]) {
      const r = rowOf(other.case_id);
      expect(within(r).queryByTestId('case-queue-severity-rail')).toBeNull();
      expect(r.innerHTML).not.toMatch(/awaiting a first response/);
      expect(within(r).getByTestId('case-queue-severity')).toHaveAttribute('title', 'Severity derived from the risk score');
    }
  });

  it('acknowledging the open case removes its rail when the row updates', async () => {
    render(<CaseManager />);
    await screen.findByText('Credential stuffing from one address');
    expect(within(rowOf(UNANSWERED.case_id)).getByTestId('case-queue-severity-rail')).toBeInTheDocument();

    dataset = dataset.map((c) =>
      c.case_id === UNANSWERED.case_id
        ? ({
            ...c,
            status: 'investigating',
            acknowledged_at: '2026-07-20T10:30:00Z',
            updated_at: '2026-07-20T10:30:00Z',
            status_history: [{ to_status: 'investigating', by: 'analyst.one', at: '2026-07-20T10:30:00Z' }],
          } as Case)
        : c,
    );
    act(() => {
      mocks.streamOnEvent?.({ type: 'case.changed', data: { case_id: UNANSWERED.case_id, status: 'investigating' } });
    });
    await waitFor(() => expect(within(rowOf(UNANSWERED.case_id)).queryByTestId('case-queue-severity-rail')).toBeNull(), {
      timeout: 3000,
    });
    expect(rowOf(UNANSWERED.case_id).innerHTML).not.toMatch(/awaiting a first response/);
  });

  it('the rail draws in CanvasText in forced colours', async () => {
    dataset = [UNANSWERED, { ...ANSWERED_HIGH, case_id: 'case-high-open', acknowledged_at: null, status: 'open', status_history: [] } as Case];
    render(<CaseManager />);
    await screen.findByText('Credential stuffing from one address');
    const critical = within(rowOf(UNANSWERED.case_id)).getByTestId('case-queue-severity-rail');
    expect(critical).toHaveClass('forced-colors:bg-[CanvasText]');
    const high = within(rowOf('case-high-open')).getByTestId('case-queue-severity-rail');
    expect(high).toHaveAttribute('data-rail', 'high');
    expect(high).toHaveClass('bg-high', 'forced-colors:bg-[CanvasText]');
  });

  // Integration review EXP-4: forced colours drop the open row's tint and paint its primary
  // edge as Canvas, so the edge there is Highlight and 4px wide; the severity rail keeps
  // CanvasText, so the two never read as one mark.
  it('the open row keeps its edge in forced colours, in Highlight', async () => {
    render(<CaseManager />);
    await screen.findByTestId('embedded-case-detail');
    const open = document.querySelector('[data-testid="case-queue-row"][data-row-state="open"]') as HTMLElement;
    expect(open, 'an open row').not.toBeNull();
    const edge = within(open).getByTestId('case-queue-open-rail');
    expect(edge).toHaveClass('right-0', 'w-0.5', 'bg-primary', 'forced-colors:w-1', 'forced-colors:bg-[Highlight]');
    expect(edge).toHaveAttribute('aria-hidden');
    for (const row of document.querySelectorAll<HTMLElement>('[data-testid="case-queue-row"]:not([data-row-state="open"])')) {
      expect(within(row).queryByTestId('case-queue-open-rail')).toBeNull();
    }
  });

  it('the queue footer counts the rows with the bar, beside a swatch of it, and follows them live', async () => {
    dataset = [UNANSWERED, { ...ANSWERED_HIGH, case_id: 'case-high-open', acknowledged_at: null, status: 'open', status_history: [] } as Case, OPEN_MEDIUM];
    render(<CaseManager />);
    await screen.findByText('Credential stuffing from one address');
    const count = await screen.findByTestId('case-queue-rail-count');
    // It counts exactly the rows that draw the bar, so it works as the bar's legend.
    expect(document.querySelectorAll('[data-testid="case-queue-severity-rail"]')).toHaveLength(2);
    expect(count).toHaveTextContent('2 awaiting response');
    expect(count).toHaveAttribute(
      'title',
      "2 open Critical or High cases nobody has responded to yet, marked by the bar at the row's left edge",
    );
    expect(screen.getByTestId('case-queue-scope')).toHaveTextContent('3 active · 3 loaded · 2 awaiting response');
    const swatch = within(count).getByTestId('case-queue-rail-swatch');
    expect(swatch).toHaveAttribute('aria-hidden');
    expect(swatch).toHaveClass('w-[3px]', 'bg-critical', 'forced-colors:bg-[CanvasText]');

    // A person responds to both: the count leaves the footer with the bars.
    dataset = dataset.map((c) =>
      c.case_id === OPEN_MEDIUM.case_id
        ? c
        : ({
            ...c,
            status: 'investigating',
            acknowledged_at: '2026-07-20T10:30:00Z',
            updated_at: '2026-07-20T10:30:00Z',
            status_history: [{ to_status: 'investigating', by: 'analyst.one', at: '2026-07-20T10:30:00Z' }],
          } as Case),
    );
    act(() => {
      mocks.streamOnEvent?.({ type: 'case.changed', data: { case_id: UNANSWERED.case_id, status: 'investigating' } });
      mocks.streamOnEvent?.({ type: 'case.changed', data: { case_id: 'case-high-open', status: 'investigating' } });
    });
    await waitFor(() => expect(screen.queryByTestId('case-queue-rail-count')).toBeNull(), { timeout: 3000 });
    expect(document.querySelectorAll('[data-testid="case-queue-severity-rail"]')).toHaveLength(0);
  });

  it('the page help explains the rail', () => {
    expect(CASE_MANAGER_HELP).toContain(
      "A coloured bar at a row's left edge marks a Critical or High case that nobody has responded to yet.",
    );
  });
});
