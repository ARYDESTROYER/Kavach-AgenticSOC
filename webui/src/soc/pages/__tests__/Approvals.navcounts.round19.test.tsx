/**
 * Approvals and the navigation count (Round 19 UIX SPEC 5.1 and 7.2): a decision asks
 * the shell's Approvals count to refresh at once, for one approve, one reject and a bulk
 * reject; a bulk run where every call failed asks nothing for its decisions. Each list load
 * asks once too, so a proposal drafted elsewhere is counted when the page shows it (CON-9).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const { listProposalsMock, approveMock, rejectMock, refreshMock } = vi.hoisted(() => ({
  listProposalsMock: vi.fn(),
  approveMock: vi.fn(),
  rejectMock: vi.fn(),
  refreshMock: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listProposals: listProposalsMock,
      approveProposal: approveMock,
      rejectProposal: rejectMock,
    },
  };
});

vi.mock('@/soc/nav-counts/count', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/nav-counts/count')>();
  return { ...actual, requestNavCountsRefresh: refreshMock };
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ hasPermission: () => true }),
}));

import { TooltipProvider } from '@/ui/tooltip';
import Approvals from '../Approvals';
import type { Proposal } from '@/lib/types';

const PROPOSALS = [
  { id: 'prop-a', kind: 'memory', status: 'pending', payload: { text: 'Alpha fact' } },
  { id: 'prop-b', kind: 'memory', status: 'pending', payload: { text: 'Bravo fact' } },
] as unknown as Proposal[];

const decided = (id: string, status: string) => ({ ...PROPOSALS.find((p) => p.id === id), status }) as unknown as Proposal;

function renderApprovals() {
  return render(
    <TooltipProvider>
      <Approvals onNavigate={vi.fn()} />
    </TooltipProvider>,
  );
}

/** The list is on screen and its load asked the count to refresh once; start counting again. */
async function loaded() {
  await screen.findByText('Alpha fact');
  await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  refreshMock.mockClear();
}

describe('Approvals refreshes the navigation count (Round 19)', () => {
  beforeEach(() => {
    listProposalsMock.mockReset().mockResolvedValue({ proposals: PROPOSALS });
    approveMock.mockReset().mockImplementation(async (id: string) => decided(id, 'approved'));
    rejectMock.mockReset().mockImplementation(async (id: string) => decided(id, 'rejected'));
    refreshMock.mockReset();
  });

  it('when the list loads, so a proposal drafted elsewhere is counted (CON-9)', async () => {
    renderApprovals();
    await screen.findByText('Alpha fact');
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('after one approve', async () => {
    renderApprovals();
    await loaded();
    expect(refreshMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: /^approve$/i })[0]);
    await waitFor(() => expect(approveMock).toHaveBeenCalledWith('prop-a'));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('after one reject', async () => {
    renderApprovals();
    await loaded();
    fireEvent.click(screen.getAllByRole('button', { name: /^reject$/i })[0]);
    await waitFor(() => expect(rejectMock).toHaveBeenCalledWith('prop-a'));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('once after a successful bulk reject, never for a bulk run that wholly failed', async () => {
    renderApprovals();
    await loaded();
    for (const box of screen.getAllByRole('checkbox', { name: 'Select this proposal for a bulk action' })) fireEvent.click(box);
    fireEvent.click(await screen.findByRole('button', { name: /reject selected/i }));
    await waitFor(() => expect(rejectMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('asks nothing for a bulk run that wholly failed, only once for the list it reloads', async () => {
    rejectMock.mockRejectedValue(new Error('down'));
    renderApprovals();
    await loaded();
    for (const box of screen.getAllByRole('checkbox', { name: 'Select this proposal for a bulk action' })) fireEvent.click(box);
    fireEvent.click(await screen.findByRole('button', { name: /reject selected/i }));
    await waitFor(() => expect(rejectMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: /reject selected/i })).toBeNull());
    // No decision landed, so the decision asks nothing; the page reloads its list after a
    // failure, and that load asks once, as every load does (CON-9).
    await waitFor(() => expect(listProposalsMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });
});
