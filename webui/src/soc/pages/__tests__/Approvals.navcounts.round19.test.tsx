/**
 * Approvals and the navigation count (Round 19 UIX SPEC 5.1 and 7.2): a decision asks
 * the shell's Approvals count to refresh at once, for one approve, one reject and a bulk
 * reject; a bulk run where every call failed asks for nothing.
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

describe('Approvals refreshes the navigation count (Round 19)', () => {
  beforeEach(() => {
    listProposalsMock.mockReset().mockResolvedValue({ proposals: PROPOSALS });
    approveMock.mockReset().mockImplementation(async (id: string) => decided(id, 'approved'));
    rejectMock.mockReset().mockImplementation(async (id: string) => decided(id, 'rejected'));
    refreshMock.mockReset();
  });

  it('after one approve', async () => {
    renderApprovals();
    await screen.findByText('Alpha fact');
    expect(refreshMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: /^approve$/i })[0]);
    await waitFor(() => expect(approveMock).toHaveBeenCalledWith('prop-a'));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('after one reject', async () => {
    renderApprovals();
    await screen.findByText('Alpha fact');
    fireEvent.click(screen.getAllByRole('button', { name: /^reject$/i })[0]);
    await waitFor(() => expect(rejectMock).toHaveBeenCalledWith('prop-a'));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('once after a successful bulk reject, never for a bulk run that wholly failed', async () => {
    renderApprovals();
    await screen.findByText('Alpha fact');
    for (const box of screen.getAllByRole('checkbox', { name: 'Select this proposal for a bulk action' })) fireEvent.click(box);
    fireEvent.click(await screen.findByRole('button', { name: /reject selected/i }));
    await waitFor(() => expect(rejectMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('asks for nothing when every bulk call failed', async () => {
    rejectMock.mockRejectedValue(new Error('down'));
    renderApprovals();
    await screen.findByText('Alpha fact');
    for (const box of screen.getAllByRole('checkbox', { name: 'Select this proposal for a bulk action' })) fireEvent.click(box);
    fireEvent.click(await screen.findByRole('button', { name: /reject selected/i }));
    await waitFor(() => expect(rejectMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: /reject selected/i })).toBeNull());
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
