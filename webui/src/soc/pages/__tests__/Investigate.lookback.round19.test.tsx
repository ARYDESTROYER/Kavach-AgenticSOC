/**
 * Entity investigation (Round 19 UIX SPEC 5.8): the Lookback is the shared time range
 * control in a group labelled "Lookback" and still sends the range's `from`; Run is
 * disabled only while busy ("Running"), and an empty press says what is missing and
 * moves focus to the field; the result card shows the shared case status and a relative
 * "updated" time.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  investigate: vi.fn(),
  getSettings: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: { ...actual.api, investigate: h.investigate, getSettings: h.getSettings },
  };
});

// The case sheet is unrelated to these behaviours.
vi.mock('@/soc/pages/CaseDetail', () => ({ CaseDetail: () => null }));

import Investigate from '@/soc/pages/Investigate';
import { TooltipProvider } from '@/ui/tooltip';
import type { Case } from '@/lib/types';

const CASE = {
  case_id: 'case-1',
  case_number: 'CASE-000101',
  title: 'Investigation: 10.0.0.5',
  status: 'escalated',
  verdict: 'NEEDS_HUMAN',
  risk_score: 62,
  confidence: 0.7,
  entity: { type: 'ip', value: '10.0.0.5' },
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  updated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
} as unknown as Case;

function renderPage() {
  return render(
    <TooltipProvider>
      <Investigate onNavigate={vi.fn()} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  h.investigate.mockReset();
  h.getSettings.mockReset();
  h.getSettings.mockResolvedValue({ prefs: {} });
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('Investigate lookback and run (Round 19)', () => {
  it('labels the lookback group and offers the three ranges', async () => {
    const user = userEvent.setup();
    renderPage();
    const group = screen.getByRole('group', { name: 'Lookback' });
    const trigger = within(group).getByRole('button', { name: 'Last 24 hours, time range' });
    await user.click(trigger);
    const panel = await screen.findByRole('dialog', { name: 'Time range' });
    expect(within(panel).getByRole('button', { name: /^Last 24 hours/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /^Last 7 days/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /^Last 30 days/ })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /^Yesterday/ })).toBeNull();
    await user.click(within(panel).getByRole('button', { name: /^Last 7 days/ }));
    expect(within(group).getByRole('button', { name: 'Last 7 days, time range' })).toBeInTheDocument();
  });

  it('sends the chosen range as its from token', async () => {
    const user = userEvent.setup();
    h.investigate.mockResolvedValue(CASE);
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Last 24 hours, time range' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Time range' })).getByRole('button', { name: /^Last 30 days/ }));
    await user.type(screen.getByRole('textbox', { name: 'IP to investigate' }), '10.0.0.5');
    await user.click(screen.getByRole('button', { name: 'Run investigation' }));
    await waitFor(() => expect(h.investigate).toHaveBeenCalledWith(expect.objectContaining({ lookback: 'now-30d' })));
  });

  it('keeps Run enabled while idle and moves focus to the empty field it names', async () => {
    const user = userEvent.setup();
    renderPage();
    const run = screen.getByRole('button', { name: 'Run investigation' });
    expect(run).toBeEnabled();
    await user.click(run);
    const field = screen.getByRole('textbox', { name: 'IP to investigate' });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an IP address to investigate.');
    expect(h.investigate).not.toHaveBeenCalled();
  });

  it('reads Running and is disabled only while busy', async () => {
    const user = userEvent.setup();
    let settle: (value: Case) => void = () => {};
    h.investigate.mockReturnValue(new Promise<Case>((resolve) => (settle = resolve)));
    renderPage();
    await user.type(screen.getByRole('textbox', { name: 'IP to investigate' }), '10.0.0.5');
    await user.click(screen.getByRole('button', { name: 'Run investigation' }));
    const busy = await screen.findByRole('button', { name: 'Running' });
    expect(busy).toBeDisabled();
    settle(CASE);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run investigation' })).toBeEnabled());
  });

  it('shows the shared case status and a relative updated time on the result', async () => {
    const user = userEvent.setup();
    h.investigate.mockResolvedValue(CASE);
    renderPage();
    await user.type(screen.getByRole('textbox', { name: 'IP to investigate' }), '10.0.0.5');
    await user.click(screen.getByRole('button', { name: 'Run investigation' }));
    const result = await screen.findByTestId('investigation-result');
    expect(within(result).getByText('Escalated')).toBeInTheDocument();
    const updated = result.querySelector('time[data-time-kind="relative"]');
    expect(updated).not.toBeNull();
    expect(updated?.closest('span')?.textContent).toMatch(/^updated /);
  });
});
