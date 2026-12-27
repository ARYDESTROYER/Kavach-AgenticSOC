/**
 * Compare methods (Round 21, R21-RBS SPEC 8.3, 9.4 and 12.4): the summary table and the
 * differences, a close call cell, the estimate only with `cost:view` (the server leaves it
 * out), the honesty and Demo lines from the server, the phone list, the loading ring's label,
 * an error with Try again, and no axe violation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const h = vi.hoisted(() => ({ compareRunbookSelection: vi.fn() }));
vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  compareRunbookSelection: h.compareRunbookSelection,
}));

import { ApiError } from '@/lib/api';
import { CompareMethodsBody, CompareMethodsSheet } from '../CompareMethodsSheet';
import { COMPARISON } from './fixtures';

beforeEach(() => {
  h.compareRunbookSelection.mockReset().mockResolvedValue(COMPARISON);
});

describe('CompareMethodsSheet', () => {
  it('shows what each method would choose and where they differ', async () => {
    render(<CompareMethodsSheet open onOpenChange={vi.fn()} draft={{ mode: 'scored' }} />);
    const sheet = screen.getByRole('dialog', { name: 'Compare methods' });
    expect(sheet).toHaveTextContent('Changes nothing.');
    await screen.findByText('Last 30 days, 120 cases, as they stood before their verdict.');
    const summary = screen.getAllByRole('table')[0];
    expect(within(summary).getByText('What each method would choose')).toBeInTheDocument();
    expect(within(summary).getByRole('columnheader', { name: 'Same as Rules' })).toBeInTheDocument();
    const rules = summary.querySelector('[data-compare-method="rules"]') as HTMLElement;
    expect(rules).toHaveTextContent('Rules (in use)');
    const ai = summary.querySelector('[data-compare-method="ai_shortlist"]') as HTMLElement;
    expect(ai).toHaveTextContent('18 close calls would ask the AI, about $0.01');
    expect(ai).toHaveTextContent('Not available in this release');
    const diff = screen.getAllByRole('table')[1];
    expect(within(diff).getByRole('link', { name: 'Case CASE-000007' })).toBeInTheDocument();
    expect(within(diff).getByText('Close call')).toBeInTheDocument();
    expect(within(diff).getByText('Account takeover, for people only')).toBeInTheDocument();
    expect(within(diff).getByText('LP QRadar: SSH brute force')).toBeInTheDocument();
    expect(h.compareRunbookSelection).toHaveBeenCalledWith({ settings: { runbooks: { selection: { mode: 'scored' } } } }, expect.anything());
    expect(sheet.textContent).not.toMatch(/[\u2013\u2014]|playbook/i);
  });

  it('shows the close calls without dollars when the server withholds the cost', async () => {
    h.compareRunbookSelection.mockResolvedValue({
      ...COMPARISON,
      methods: COMPARISON.methods.map((m) => (m.method === 'ai_shortlist' ? { ...m, estimated_cost_usd: null } : m)),
    });
    render(<CompareMethodsBody draft={{}} active />);
    const row = (await screen.findAllByText(/18 close calls would ask the AI/))[0];
    expect(row.textContent).toBe('18 close calls would ask the AI');
  });

  it('shows the honesty and Demo lines the server sends', async () => {
    const note =
      "Demo mode: compared on the built-in runbooks as they ship, without the Demo's own rule mapping, so Rules shows what a new deployment would get.";
    h.compareRunbookSelection.mockResolvedValue({ ...COMPARISON, note, truncated: true });
    render(<CompareMethodsBody draft={{}} active />);
    expect(await screen.findByText(note)).toBeInTheDocument();
    expect(screen.getByText('Showing the first 50.')).toBeInTheDocument();
  });

  it('carries a stacked list for phones with the same figures', async () => {
    render(<CompareMethodsBody draft={{}} active />);
    await screen.findAllByText('What each method would choose');
    const list = document.querySelector('[data-compare-summary-list]') as HTMLElement;
    expect(list).toHaveClass('sm:hidden');
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(document.querySelector('[data-compare-differences-list]')).not.toBeNull();
  });

  it('names the wait while it loads', () => {
    h.compareRunbookSelection.mockReturnValue(new Promise(() => undefined));
    render(<CompareMethodsBody draft={{}} active />);
    expect(screen.getByRole('status')).toHaveTextContent('Comparing methods');
  });

  it("shows the server's sentence with Try again, and tries again", async () => {
    const user = userEvent.setup();
    h.compareRunbookSelection.mockRejectedValueOnce(
      new ApiError(429, 'Comparing is busy. Try again in a moment.', {
        detail: { code: 'runbook_compare_busy', message: 'Comparing is busy. Try again in a moment.' },
      }),
    );
    render(<CompareMethodsBody draft={{}} active />);
    expect(await screen.findByText('Comparing is busy. Try again in a moment.')).toHaveAttribute('role', 'alert');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(h.compareRunbookSelection).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/120 cases/)).toBeInTheDocument();
  });

  it('says when no case is there to compare on', async () => {
    h.compareRunbookSelection.mockResolvedValue({ ...COMPARISON, considered: 0, differences: [] });
    render(<CompareMethodsBody draft={{}} active />);
    expect(await screen.findByText('No case in the last 30 days to compare on.')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { baseElement } = render(<CompareMethodsSheet open onOpenChange={vi.fn()} draft={{}} />);
    await screen.findByText(/120 cases/);
    expect(await axe(baseElement)).toHaveNoViolations();
  });
});
