/**
 * Case Manager's guided tour entry points (Round 21 TOUR SPEC 5.8 item 4, 12.3): the page help
 * tip's footer, the view menu item after Keyboard shortcuts, and the empty pane's link while the
 * triage tour is not taken. Each shows only for a viewer who can take the tour and starts the
 * triage tour. The case keys with a step shown are pinned in `CaseDetail.tour-keys.test.tsx`.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Case } from '@/lib/types';
import CaseManager from '../CaseManager';
import { seenMirrorKey } from '../../tours/storage';

const mocks = vi.hoisted(() => ({
  listCases: vi.fn(),
  getCase: vi.fn(),
  navigate: vi.fn(),
  reviewSummary: vi.fn(),
  getRunbookProgress: vi.fn(),
  streamOnEvent: null as null | ((event: { type: string; data: unknown }) => void),
  grants: new Set<string>(['cases:read']),
  startTour: vi.fn(),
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
vi.mock('@/soc/auth', () => {
  const auth = () => ({ username: 'analyst.one', hasPermission: (r: string, a: string) => mocks.grants.has(`${r}:${a}`) });
  return { useAuth: auth, useOptionalAuth: auth };
});
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: mocks.startTour,
}));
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

const ROW: Case = {
  case_id: 'case-tour',
  case_number: 'CASE-2026-0301',
  title: 'Password spraying against the VPN',
  status: 'open',
  severity_band: 'high',
  risk_score: 72,
  updated_at: '2026-07-20T10:20:00Z',
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.grants = new Set(['cases:read']);
  mocks.navigate.mockReset();
  mocks.startTour.mockReset().mockResolvedValue(true);
  mocks.reviewSummary
    .mockReset()
    .mockResolvedValue({ enabled: false, pending: 0, disagreed_open: 0, sampled_today: 0, daily_cap: 10 });
  mocks.getRunbookProgress.mockReset().mockResolvedValue({});
  mocks.listCases.mockReset().mockImplementation(async () => ({ cases: [ROW], total: 1 }));
  mocks.getCase.mockReset().mockImplementation(async () => ROW);
});

describe('Case Manager and the triage tour', () => {
  it('the help tip ends with Take the triage tour', async () => {
    render(<CaseManager />);
    await screen.findByText(ROW.title as string);
    fireEvent.click(screen.getByRole('button', { name: 'About Case Manager' }));
    const take = await screen.findByRole('button', { name: 'Take the triage tour' });
    fireEvent.click(take);
    expect(mocks.startTour).toHaveBeenCalledWith('case-manager', { invoker: take, resume: false });
  });

  it('the view menu offers it after Keyboard shortcuts', async () => {
    const user = userEvent.setup();
    render(<CaseManager />);
    await screen.findByText(ROW.title as string);
    await user.click(screen.getByRole('button', { name: /sort and view options/ }));
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent?.trim());
    const shortcuts = items.findIndex((text) => text?.startsWith('Keyboard shortcuts'));
    expect(shortcuts).toBeGreaterThanOrEqual(0);
    expect(items[shortcuts + 1]).toBe('Take the triage tour');
    await user.click(screen.getByRole('menuitem', { name: 'Take the triage tour' }));
    expect(mocks.startTour).toHaveBeenCalledWith('case-manager', expect.objectContaining({ resume: false }));
  });

  it('the empty pane links to the tour until it is taken', async () => {
    // No case to open on arrival: the pane stays empty.
    mocks.listCases.mockImplementation(async () => ({ cases: [], total: 0 }));
    const { unmount } = render(<CaseManager />);
    const empty = await screen.findByTestId('case-manager-empty-pane');
    const take = await within(empty).findByRole('button', { name: 'Take the triage tour' });
    fireEvent.click(take);
    expect(mocks.startTour).toHaveBeenCalledWith('case-manager', { invoker: take, resume: false });
    unmount();
    window.localStorage.setItem(seenMirrorKey('analyst.one'), JSON.stringify(['case-manager.1']));
    render(<CaseManager />);
    const again = await screen.findByTestId('case-manager-empty-pane');
    expect(within(again).queryByRole('button', { name: 'Take the triage tour' })).toBeNull();
  });

  it('offers nothing to a viewer who cannot read cases', async () => {
    mocks.grants = new Set();
    render(<CaseManager />);
    await screen.findByText(ROW.title as string);
    expect(screen.queryByText('Take the triage tour')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About Case Manager' }));
    expect(screen.queryByRole('button', { name: 'Take the triage tour' })).toBeNull();
    expect(within(document.body).queryByText('Take the triage tour')).toBeNull();
  });
});
