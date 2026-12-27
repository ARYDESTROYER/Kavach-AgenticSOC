/**
 * Round 21 (UIG2-D26, SIGNOFF S14): Entity investigation states its case facts in UIG1's words.
 * The result card reads the AI verdict, the risk figure and the confidence figure with the case
 * status; a recent row reads the verdict and the risk figure. No badge remains for a case fact,
 * and the page shows no idle steps panel before a run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const { getSettingsMock, investigateMock } = vi.hoisted(() => ({
  getSettingsMock: vi.fn(),
  investigateMock: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, getSettings: getSettingsMock, investigate: investigateMock } };
});

vi.mock('@/soc/pages/CaseDetail', () => ({ CaseDetail: () => null }));

import { TooltipProvider } from '@/ui/tooltip';
import Investigate from '../Investigate';

const RECENT_KEY = 'tlsoc.investigate.recent';

const CASE = {
  case_id: 'case-7',
  case_number: 'case-0007',
  title: 'Password spray from 10.0.0.5',
  verdict: 'true_positive',
  risk_score: 81,
  confidence: 0.55,
  status: 'open',
  summary: 'Many failed sign-ins then one success.',
};

function renderPage() {
  return render(
    <TooltipProvider>
      <Investigate onNavigate={vi.fn()} />
    </TooltipProvider>,
  );
}

describe('Investigate case facts (UIG2-D26)', () => {
  beforeEach(() => {
    getSettingsMock.mockReset().mockResolvedValue({ prefs: {} });
    investigateMock.mockReset().mockResolvedValue(CASE);
    sessionStorage.clear();
  });
  afterEach(() => sessionStorage.clear());

  it('the result shows the AI verdict, risk and confidence as words, not chips', async () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText('e.g. 10.0.0.5'), { target: { value: '10.0.0.5' } });
    fireEvent.click(screen.getByRole('button', { name: /run investigation/i }));
    const facts = await screen.findByTestId('investigate-facts');
    expect(facts).toHaveClass('items-baseline');
    const verdict = within(facts).getByTestId('case-ai-verdict');
    // labelled={false}: no "AI verdict" label word in the row.
    expect(verdict).not.toHaveTextContent(/AI verdict/);
    expect(within(facts).getByText('81')).toBeInTheDocument();
    expect(facts.querySelector('[data-risk-band]')).not.toBeNull();
    expect(facts.querySelector('[data-confidence="55"]')).toHaveTextContent('55% confidence');
    // No badge recipe (`ui/badge`: a bordered, rounded-sm, leading-tight chip) for a case fact.
    expect(facts.querySelector('.rounded-sm.border.leading-tight')).toBeNull();
    expect(facts.querySelector('[data-case-status]')).not.toBeNull();
  });

  it('a recent row shows the verdict and the risk figure', () => {
    sessionStorage.setItem(
      RECENT_KEY,
      JSON.stringify([{ id: 'r1', entity: { type: 'ip', value: '10.0.0.5' }, lookback: 'now-24h', case: CASE }]),
    );
    renderPage();
    const recent = screen.getByTestId('investigate-recent');
    expect(within(recent).getByTestId('case-ai-verdict')).toBeInTheDocument();
    expect(within(recent).getByText('Risk')).toBeInTheDocument();
    expect(within(recent).getByText('81')).toBeInTheDocument();
    expect(recent.querySelector('.rounded-sm.border.leading-tight')).toBeNull();
  });

  it('no idle steps panel before a run', () => {
    renderPage();
    expect(screen.queryByText('How an investigation works')).toBeNull();
    expect(screen.queryByTestId('investigate-facts')).toBeNull();
  });
});
