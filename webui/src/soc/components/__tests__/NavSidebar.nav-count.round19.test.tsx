/**
 * NavSidebar: the Approvals count (Round 19 UIX SPEC 5.1, sweep 23). The proposals
 * waiting for a decision show beside Approvals, as the AI count shows beside Case
 * Manager: the rail's pill reads "9+" above 9, the drawer and the phone sheet the full
 * number, with hidden text "2 approvals waiting" joined to the item. Nothing shows at 0
 * or before the first read, and nothing is read without `proposals:read`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/ui/tooltip';

import type { InvestigationsActive } from '@/lib/types';

const h = vi.hoisted(() => ({
  counts: vi.fn(),
  investigations: vi.fn(),
  canReadProposals: true,
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    hasPermission: (r: string, a: string) => (r === 'proposals' && a === 'read' ? h.canReadProposals : true),
  }),
}));
vi.mock('../../prefs', () => ({ usePrefs: () => ({ prefs: { misc: {} }, ready: true }) }));
vi.mock('@/lib/api', () => ({ api: { prefs: { putUser: () => Promise.resolve({}) } } }));
vi.mock('@/lib/api-nav', () => ({ fetchNavCounts: h.counts }));
vi.mock('@/lib/api-investigations', () => ({ getActiveInvestigations: h.investigations }));
vi.mock('@/lib/useEventStream', () => ({ subscribeEvents: () => () => undefined }));

import { NavSidebar, approvalsCountText } from '../NavSidebar';
import { navStore } from '../../nav-store';
import { loadRailInteractions } from '../nav-rail-loader';
import { clearNavCounts } from '../../nav-counts/count';
import { resetInvestigationsForTests } from '../../investigations/store';

function renderNav({ collapsed = false, variant = 'rail' as 'rail' | 'sheet' } = {}) {
  window.localStorage.setItem('soc.nav.collapsed', collapsed ? '1' : '0');
  navStore.beginSession();
  return render(
    <TooltipProvider>
      <NavSidebar page="overview" onNavigate={vi.fn()} variant={variant} />
    </TooltipProvider>,
  );
}

const describedText = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') || '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ');

async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  for (let i = 0; i < 30; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

beforeAll(async () => {
  await loadRailInteractions();
});

beforeEach(() => {
  vi.useFakeTimers();
  clearNavCounts();
  resetInvestigationsForTests();
  h.canReadProposals = true;
  h.counts.mockReset();
  h.counts.mockResolvedValue({ approvals: 2 });
  h.investigations.mockReset();
  h.investigations.mockResolvedValue({
    items: [], recent: [], new_runs: 0, slots: { in_use: 0, cap: 3 }, process_local: true,
    generated_at: new Date().toISOString(),
  } satisfies InvestigationsActive);
});

afterEach(() => {
  resetInvestigationsForTests();
  clearNavCounts();
  vi.useRealTimers();
});

describe('NavSidebar: the Approvals count', () => {
  it('shows the count in the drawer and the rail, with hidden text', async () => {
    renderNav();
    await settle();
    const item = screen.getByTestId('nav-approvals');
    expect(screen.getByTestId('nav-count')).toHaveTextContent('2');
    expect(screen.getByTestId('nav-count')).toHaveAttribute('aria-hidden');
    expect(screen.getByTestId('nav-count-rail')).toHaveTextContent('2');
    expect(describedText(item)).toBe('2 approvals waiting');
    // The count is not activity: Approvals gets no working ring.
    expect(item.querySelector('[data-activity]')).toBeNull();
  });

  it('reads "9+" in the rail above 9 and the full number in the drawer', async () => {
    h.counts.mockResolvedValue({ approvals: 12 });
    renderNav({ collapsed: true });
    await settle();
    expect(screen.getByTestId('nav-count-rail')).toHaveTextContent('9+');
    expect(screen.getByTestId('nav-count')).toHaveTextContent('12');
    expect(describedText(screen.getByTestId('nav-approvals'))).toBe('12 approvals waiting');
  });

  it('shows the full number in the phone sheet', async () => {
    h.counts.mockResolvedValue({ approvals: 14 });
    renderNav({ variant: 'sheet' });
    await settle();
    expect(screen.getByTestId('nav-count')).toHaveTextContent('14');
    expect(screen.queryByTestId('nav-count-rail')).toBeNull();
  });

  it('shows nothing at 0', async () => {
    h.counts.mockResolvedValue({ approvals: 0 });
    renderNav();
    await settle();
    expect(screen.queryByTestId('nav-count')).toBeNull();
    expect(screen.getByTestId('nav-approvals')).not.toHaveAttribute('aria-describedby');
  });

  it('shows nothing before the first read (null)', async () => {
    // I57: the read answers only once the case has looked. A read that never answered stayed
    // the poller's one read in flight, which every later case's read then joined.
    let answer!: (body: { approvals: number }) => void;
    h.counts.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderNav();
    await settle();
    expect(screen.queryByTestId('nav-count')).toBeNull();
    await act(async () => {
      answer({ approvals: 0 });
    });
  });

  it('reads nothing without proposals:read', async () => {
    h.canReadProposals = false;
    renderNav();
    await settle();
    expect(h.counts).not.toHaveBeenCalled();
    expect(screen.queryByTestId('nav-count')).toBeNull();
  });

  it('leaves the Case Manager AI count as it was', async () => {
    renderNav();
    await settle();
    expect(screen.queryByTestId('nav-ai-count')).toBeNull();
    expect(screen.getByTestId('nav-case_manager')).not.toHaveAttribute('aria-describedby');
  });

  it('words the count', () => {
    expect(approvalsCountText(0)).toBe('');
    expect(approvalsCountText(1)).toBe('1 approval waiting');
    expect(approvalsCountText(2)).toBe('2 approvals waiting');
    expect(approvalsCountText(1200)).toBe('1,200 approvals waiting');
  });
});
