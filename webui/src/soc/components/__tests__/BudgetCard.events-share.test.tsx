/**
 * Round 19 (EVR, SPEC 5.5, 7.3): the events share on the Budget card: the field, and one
 * sentence for every state, amounts only when the server sent them.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import { dailyResetText, eventsShareSentence, nextUtcMidnight, sharePercent } from '@/lib/events-share';
import type { EventsShareStatus } from '@/lib/types';

vi.mock('@/soc/pages/Models.api', () => ({
  modelsApi: { getBudget: vi.fn(), budgetStatus: vi.fn(), putBudget: vi.fn() },
}));

import { BudgetCard } from '../BudgetCard';
import { EVENTS_SHARE_HELP, sharePct } from '../BudgetEventsShare';
import { modelsApi } from '@/soc/pages/Models.api';

expect.extend(toHaveNoViolations);

const NOW = Date.UTC(2026, 11, 12, 14, 40);

function share(over: Partial<EventsShareStatus> = {}): EventsShareStatus {
  return {
    share: 0.6,
    applies: true,
    reached: false,
    reason: 'applies',
    window: 'daily',
    limit_usd: 6,
    monthly_limit_usd: null,
    reached_at: null,
    ...over,
  };
}

const sentence = (s: EventsShareStatus, over: { dailyCap?: number | null; monthlyCap?: number | null } = {}) =>
  eventsShareSentence({ share: s, dailyCap: 10, monthlyCap: null, zone: 'utc', now: NOW, ...over });

describe('the events share sentence, by state', () => {
  it('room (daily)', () => {
    expect(sentence(share())).toBe("Event investigations can start until today's AI spend reaches $6.00 (60% of $10.00).");
  });

  it('reached (daily) with the time and the reset', () => {
    expect(sentence(share({ reached: true, reached_at: '2026-12-12T14:32:00Z' }))).toBe(
      "Event investigations stopped at 14:32 UTC at 60% of today's budget ($6.00). New ones wait until 00:00 UTC or a higher budget.",
    );
  });

  it('reached (monthly)', () => {
    expect(sentence(share({ reached: true, window: 'monthly', limit_usd: 120, monthly_limit_usd: 120 }))).toBe(
      'Event investigations stopped at 60% of the 30-day budget ($120.00). They start again as older spend leaves the 30-day window, or with a higher budget.',
    );
  });

  it('warn mode adds that the share still stops them', () => {
    expect(sentence(share({ reason: 'warn_mode' }))).toBe(
      "Event investigations can start until today's AI spend reaches $6.00 (60% of $10.00). The budget only warns, but this share still stops event investigations.",
    );
  });

  it('budget off, share off and no ceiling', () => {
    expect(sentence(share({ reason: 'off', applies: false }))).toBe('The budget is off, so the event share does not apply.');
    expect(sentence(share({ reason: 'share_off', applies: false, share: 1 }))).toBe(
      'Event investigations can use the whole budget.',
    );
    expect(sentence(share({ reason: 'no_ceiling', applies: false }))).toBe(
      'No daily or 30-day ceiling is set, so the event share does not apply.',
    );
  });

  it('drops the amounts without cost:view', () => {
    expect(sentence(share({ reached: true, limit_usd: null }), { dailyCap: null })).toBe(
      "Event investigations stopped at 60% of today's budget. New ones wait until 00:00 UTC or a higher budget.",
    );
    expect(sentence(share({ limit_usd: null }), { dailyCap: null })).toBe(
      "Event investigations can start until today's AI spend reaches 60% of the daily budget.",
    );
  });

  it('prints the reset in the viewer zone with UTC beside it', () => {
    expect(nextUtcMidnight(NOW)).toBe(Date.UTC(2026, 11, 13));
    expect(dailyResetText('utc', NOW)).toBe('00:00 UTC');
    expect(dailyResetText('local', NOW)).toMatch(/^\d\d:\d\d UTC[+-]?[\d:]* ?(\(00:00 UTC\))?$/);
    // A local zone at offset 0 reads one time, never "00:00 UTC (00:00 UTC)" (Round 21
    // UIG2-D2: an offset of zero prints "UTC" for every viewer).
    if (new Date(nextUtcMidnight(NOW)).getTimezoneOffset() === 0) {
      expect(dailyResetText('local', NOW)).toBe('00:00 UTC');
    }
    expect(sharePercent(0.65)).toBe('65%');
    expect(sharePct(undefined)).toBe(60);
  });
});

describe('BudgetCard events share', () => {
  beforeEach(() => {
    (modelsApi.getBudget as Mock).mockResolvedValue({
      budget: { enabled: true, daily_usd: 10, monthly_usd: null, soft_warn_pct: 0.8, on_exceed: 'block', events_share: 0.6 },
    });
    (modelsApi.budgetStatus as Mock).mockResolvedValue({
      enabled: true,
      on_exceed: 'block',
      soft_warn_pct: 0.8,
      currency: 'USD',
      daily: { spent: 6.4, cap: 10, fraction: 0.64, band: 'ok' },
      monthly: { spent: 12, cap: null, fraction: null, band: 'ok' },
      events_share: share({ reached: true, reached_at: '2026-12-12T14:32:00Z' }),
    });
    (modelsApi.putBudget as Mock).mockImplementation(async (budget) => ({ ok: true, budget }));
  });

  it('edits the share as a percentage and saves it as a fraction', async () => {
    render(<BudgetCard />);
    const field = (await screen.findByLabelText('Stop event investigations at')) as HTMLInputElement;
    expect(field.value).toBe('60');
    expect(screen.getByText(EVENTS_SHARE_HELP)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '45' } });
    fireEvent.blur(field);
    fireEvent.click(screen.getByRole('button', { name: /save budget/i }));
    await waitFor(() => expect(modelsApi.putBudget).toHaveBeenCalledWith(expect.objectContaining({ events_share: 0.45 })));
  });

  it('says the share stopped event investigations, with a link to event routing', async () => {
    const { container } = render(<BudgetCard />);
    const line = await screen.findByTestId('budget-events-share');
    expect(line).toHaveTextContent(/Event investigations stopped at \d\d:\d\d UTC[+-]?[\d:]* at 60% of today's budget \(\$6\.00\)\./);
    expect(screen.getByRole('button', { name: 'See event routing' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows nothing extra against a server without the share', async () => {
    (modelsApi.budgetStatus as Mock).mockResolvedValue({
      enabled: true,
      on_exceed: 'block',
      soft_warn_pct: 0.8,
      currency: 'USD',
      daily: { spent: 1, cap: 10, fraction: 0.1, band: 'ok' },
      monthly: { spent: 1, cap: null, fraction: null, band: 'ok' },
    });
    render(<BudgetCard />);
    await screen.findByText('Today');
    expect(screen.queryByTestId('budget-events-share')).not.toBeInTheDocument();
  });
});
