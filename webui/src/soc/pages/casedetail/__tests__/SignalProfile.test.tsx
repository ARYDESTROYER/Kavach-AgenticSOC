/**
 * SignalProfile: the inspector's Signal section (risk and its factors behind a
 * disclosure, D8.4). Moved here from the Round 16 Brief's test file in Round 17, with
 * `riskFactorBarColor`, which lives in SignalProfile.tsx: they test the inspector, not the
 * Summary.
 */
import { describe, it, expect } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import { SignalProfile, riskFactorBarColor } from '../SignalProfile';
import type { Case } from '@/lib/types';

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const CASE = {
  case_id: 'c1',
  status: 'open',
  verdict: 'true_positive',
  risk_score: 40,
  confidence: 0.9,
  member_event_keys: ['k1', 'k2', 'k3'],
  entity: { type: 'user', value: 'pnair' },
  risk_breakdown: {
    volume: 40,
    velocity: 10,
    reputation: 0,
    diversity: 0,
    asset_criticality: 0,
    total: 30,
  },
} as unknown as Case;

/** The inspector's Signal profile with its risk factors shown (behind a disclosure, D8.4). */
function renderSignalProfile(c: Case = CASE) {
  const view = render(<SignalProfile c={c} triage={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show risk factors' }));
  return view;
}

describe('the inspector Signal profile', () => {
  it('renders honest, text-equivalent risk visuals from existing case data', () => {
    renderSignalProfile();
    const profile = screen.getByTestId('case-signal-profile');

    const risk = within(profile).getByRole('progressbar', { name: 'Risk score: 40/100' });
    expect(risk).toHaveAttribute('aria-valuenow', '40');
    expect(within(profile).queryByRole('progressbar', { name: /Confidence/ })).toBeNull();

    const volume = within(profile).getByRole('progressbar', {
      name: 'Volume risk factor: 40 out of 100',
    });
    expect(volume).toHaveAttribute('aria-valuenow', '40');
    expect(
      within(profile).getByRole('progressbar', {
        name: 'Velocity risk factor: 10 out of 100',
      }),
    ).toHaveAttribute('aria-valuenow', '10');
    expect(within(profile).getByText('Volume')).toBeInTheDocument();
    expect(within(profile).getByText('Reputation')).toBeInTheDocument();
    expect(within(profile).getAllByText('40').length).toBeGreaterThanOrEqual(1);
    expect(within(profile).queryByText('0\u2013100 each')).toBeNull();

    const factorGrid = within(profile).getByTestId('risk-factor-grid');
    expect(factorGrid).toHaveClass('grid-cols-[max-content_minmax(2.5rem,1fr)_2rem]');
    const factorBars = within(profile).getAllByRole('progressbar', {
      name: /risk factor:/i,
    });
    expect(factorBars).toHaveLength(5);
    for (const factorBar of factorBars) {
      expect(factorBar.parentElement).toBe(factorGrid);
    }

    for (const [label, value] of [
      ['Volume', 40],
      ['Velocity', 10],
      ['Reputation', 0],
      ['Diversity', 0],
      ['Asset criticality', 0],
    ] as const) {
      const trigger = within(profile).getByRole('button', {
        name: `Explain ${label} risk factor, recorded ${value} out of 100`,
      });
      expect(trigger).toHaveClass('whitespace-nowrap');
      expect(trigger).not.toHaveClass('break-words');
    }
  });

  it('explains a factor on hover using the recorded score without inventing provider data', async () => {
    const user = userEvent.setup();
    renderSignalProfile();
    await user.hover(
      screen.getByRole('button', {
        name: 'Explain Reputation risk factor, recorded 0 out of 100',
      }),
    );

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('clamped 0\u2013100 enrichment reputation signal');
    expect(tooltip).toHaveTextContent('deterministic breakdown stores Reputation at 0/100');
    expect(tooltip).toHaveTextContent('no provider-level reputation input is retained');
  });

  it('opens factor help on keyboard focus and names the case data behind the value', async () => {
    const user = userEvent.setup();
    renderSignalProfile({
      ...CASE,
      member_event_keys: undefined,
      member_event_ids: ['event-1', 'event-2'],
    } as unknown as Case);

    // The score's explainer comes first (Round 16 WP11), then the disclosure toggle, then
    // the factors it shows.
    await user.tab();
    expect(screen.getByRole('button', { name: /^40\/100\s?, explain$/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Hide risk factors' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: /Explain Volume risk factor/i })).toHaveFocus();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('log-normalized against a 50-event reference');
    // B13: the case's member count is never paired with the Volume factor; it is its own fact.
    expect(tooltip).toHaveTextContent('stores Volume at 40/100');
    expect(tooltip).toHaveTextContent(
      'The case now holds 2 events; the score was computed from the events in its scoring run.',
    );
    expect(tooltip).not.toHaveTextContent('case records 2 correlated events');
  });
});

describe('riskFactorBarColor (#29: shares the ONE palette scoreBand ladder 74/48/22)', () => {
  it('maps a factor score to the same band cut-points as every risk-coloured element', () => {
    expect(riskFactorBarColor(10)).toBe('bg-low'); // <22
    expect(riskFactorBarColor(25)).toBe('bg-medium'); // >=22
    expect(riskFactorBarColor(50)).toBe('bg-high'); // >=48
    expect(riskFactorBarColor(80)).toBe('bg-critical'); // >=74
  });
});
