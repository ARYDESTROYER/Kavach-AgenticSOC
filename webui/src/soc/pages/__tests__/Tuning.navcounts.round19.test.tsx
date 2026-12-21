/**
 * Round 19 review fix CON-9: a change Auto-tuning sends to Approvals asks the navigation's
 * Approvals count to read again at once, so the rail matches the Approvals page; a run that
 * sends nothing there asks nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';

const { recsMock, getConfigMock, putConfigMock, applyMock, rollbackMock, refreshMock } = vi.hoisted(() => ({
  refreshMock: vi.fn(),
  recsMock: vi.fn(),
  getConfigMock: vi.fn(),
  putConfigMock: vi.fn(),
  applyMock: vi.fn(),
  rollbackMock: vi.fn(),
}));

vi.mock('@/soc/pages/Tuning.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../Tuning.api')>();
  return {
    ...actual,
    tuningApi: {
      recommendations: recsMock,
      getConfig: getConfigMock,
      putConfig: putConfigMock,
      apply: applyMock,
      rollback: rollbackMock,
    },
  };
});

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ username: 'tester', hasPermission: () => true, authEnabled: false }),
}));

vi.mock('@/soc/hooks/useMediaQuery', () => ({
  useMediaQuery: () => true,
  useIsMobile: () => false,
}));

vi.mock('@/soc/nav-counts/count', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/nav-counts/count')>()),
  requestNavCountsRefresh: refreshMock,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import { TooltipProvider } from '@/ui/tooltip';
import Tuning from '../Tuning';
import type { TuningRecommendationsResponse } from '../Tuning.api';

// Two recommendations for the SAME rule_id plus one unrelated rule.
const RECS: TuningRecommendationsResponse = {
  enabled: true,
  cadence: 'nightly',
  fp_rate_target: 0.3,
  min_samples: 25,
  auto_apply_confirmed: true,
  window_cases: 100,
  rule_noise: [],
  recommendations: [
    {
      rule_id: 'auth-brute', kind: 'correlation_n', before: 3, after: 4,
      feed_key: null, source_id: null, feed_id: null, fp_rate: 0.62, samples: 40,
      auto_apply: true, shadow_blocked: false, reason: 'auto_apply_candidate',
    },
    {
      rule_id: 'auth-brute', kind: 'severity_floor', before: 1, after: 2,
      feed_key: 'src-1:feed-1', source_id: 'src-1', feed_id: 'feed-1', fp_rate: 0.62, samples: 40,
      auto_apply: true, shadow_blocked: false, reason: 'auto_apply_candidate',
    },
    {
      rule_id: 'mail-volume', kind: 'correlation_n', before: 2, after: 3,
      feed_key: null, source_id: null, feed_id: null, fp_rate: 0.58, samples: 32,
      auto_apply: true, shadow_blocked: false, reason: 'auto_apply_candidate',
    },
  ],
  applied: [
    {
      id: 'auth-ledger',
      rule_id: 'auth-brute',
      target: 'correlation_n',
      before: 2,
      after: 3,
      active: true,
      applied_at: '2026-07-30T12:00:00Z',
    },
  ],
};

const CONFIG = {
  config: {
    enabled: true, min_samples: 25, max_n_step: 1, fp_rate_target: 0.3,
    wilson_z: 1.96, ewma_alpha: 0.2, cadence: 'nightly' as const, shadow_eval: true,
    auto_apply_confirmed: true,
  },
};

describe('Tuning and the navigation Approvals count (CON-9)', () => {
  beforeEach(() => {
    recsMock.mockReset().mockResolvedValue(RECS);
    getConfigMock.mockReset().mockResolvedValue(CONFIG);
    applyMock.mockReset();
    refreshMock.mockReset();
  });

  async function processAuthBrute() {
    render(
      <TooltipProvider>
        <Tuning />
      </TooltipProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Inspect rule auth-brute' }));
    fireEvent.click(screen.getByRole('button', { name: 'Process all changes for auth-brute' }));
    await waitFor(() => expect(applyMock).toHaveBeenCalledWith('auth-brute'));
  }

  it('asks the count to read again when a change is sent to Approvals', async () => {
    applyMock.mockResolvedValue({
      ok: true,
      rule_id: 'auth-brute',
      applied: [],
      queued_proposals: [{ id: 'prop-1', kind: 'threshold_tuning', status: 'pending' }],
      shadow_blocked: [],
    });
    await processAuthBrute();
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });

  it('asks nothing when nothing went to Approvals', async () => {
    applyMock.mockResolvedValue({ ok: true, rule_id: 'auth-brute', applied: [], queued_proposals: [], shadow_blocked: [] });
    await processAuthBrute();
    await waitFor(() => expect(recsMock.mock.calls.length).toBeGreaterThan(1));
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
