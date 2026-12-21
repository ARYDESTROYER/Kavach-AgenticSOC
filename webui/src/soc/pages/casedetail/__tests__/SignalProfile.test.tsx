/**
 * SignalProfile: the inspector's Signal section (D8.4), a digest beside the tabs. Round 18
 * (D3): the factor disclosure is gone, because the Summary's Situation band draws the five
 * weighted factors; the factor words (`caseRiskFactors`) live here and the band's legend
 * explains each part with them. `riskFactorBarColor` lives in SignalProfile.tsx too.
 */
import { describe, it, expect } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import { SignalProfile, caseRiskFactors, riskFactorBarColor } from '../SignalProfile';
import { SituationBand } from '../summary/SituationBand';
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

describe('the inspector Signal profile', () => {
  it('renders an honest, text-equivalent risk meter and no factor disclosure (D3)', () => {
    render(<SignalProfile c={CASE} triage={null} />);
    const profile = screen.getByTestId('case-signal-profile');
    const risk = within(profile).getByRole('progressbar', { name: 'Risk score: 40/100' });
    expect(risk).toHaveAttribute('aria-valuenow', '40');
    expect(within(profile).queryByRole('progressbar', { name: /Confidence/ })).toBeNull();
    expect(within(profile).queryByRole('button', { name: /risk factors/i })).toBeNull();
    expect(within(profile).queryByTestId('risk-factor-grid')).toBeNull();
    expect(within(profile).getByTestId('signal-event-count')).toHaveTextContent('The case holds 3 events.');
  });

  it('keeps the factor words the Summary explains, never inventing provider data', () => {
    const reputation = caseRiskFactors(CASE, null).find((f) => f.key === 'reputation');
    expect(reputation?.definition).toContain('enrichment reputation signal');
    expect(reputation?.caseReason).toContain('deterministic breakdown stores Reputation at 0/100');
    expect(reputation?.caseReason).toContain('no provider-level reputation input is retained');
  });

  it('names the case data behind a factor, and never pairs the member count with Volume (B13)', () => {
    const volume = caseRiskFactors({ ...CASE, member_event_keys: undefined, member_event_ids: ['event-1', 'event-2'] } as unknown as Case, null).find(
      (f) => f.key === 'volume',
    );
    expect(volume?.definition).toContain('log-normalized against a 50-event reference');
    expect(volume?.caseReason).toContain('stores Volume at 40/100');
    expect(volume?.caseReason).toContain('The case now holds 2 events; the score was computed from the events in its scoring run.');
    expect(volume?.caseReason).not.toContain('case records 2 correlated events');
  });

  it('the Summary legend explains a part with those words: factor x weight over the weights', () => {
    const scored = {
      ...CASE,
      risk_breakdown: {
        ...CASE.risk_breakdown,
        inputs: {
          event_count: 3,
          span_seconds: 60,
          effective_window_seconds: 60,
          rate_per_minute: 3,
          velocity_rule: 'rate',
          rule_values: [],
          rule_type_count: 1,
          reputation_input: 0,
          reputation_source: 'not_ip_entity',
          asset_value: 0,
          asset_match: 'none',
          weights: { volume: 0.25, velocity: 0.2, reputation: 0.3, diversity: 0.15, asset_criticality: 0.1 },
          total_weight: 1,
          zero_weight_fallback: false,
          refs: { volume: 50, velocity: 10, diversity: 5 },
          scored_at: '2026-11-03T08:08:00Z',
          inputs_version: 1,
        },
      },
    } as unknown as Case;
    render(<SituationBand c={scored} rationale={null} />);
    const legend = screen.getByTestId('summary-risk-legend');
    const volume = legend.querySelector('[data-legend-factor="volume"] button') as HTMLElement;
    fireEvent.click(volume);
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveTextContent('Volume: factor 40 x weight 0.25 / 1 = 10 of the score.');
    expect(panel).toHaveTextContent('log-normalized against a 50-event reference');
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
