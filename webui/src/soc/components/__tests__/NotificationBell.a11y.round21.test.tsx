/**
 * The top bar Notifications popover with job rows (Round 21 SIGNOFF W22). axe reported
 * `aria-progressbar-name` on each job's progress bar and `heading-order` on the Agent health
 * heading, an h3 that followed the page's h1 because the popover had no heading of its own.
 * Each bar is now named like its job's status, and the popover's title is an h2.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';

const { fetchInboxMock } = vi.hoisted(() => ({ fetchInboxMock: vi.fn() }));

vi.mock('../NotificationBell.api', () => ({
  fetchInbox: fetchInboxMock,
  fetchUnreadCount: vi.fn().mockResolvedValue({ unread: 0 }),
  fetchActiveJobCount: vi.fn().mockResolvedValue(1),
  markAllRead: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/lib/useEventStream', () => ({ useEventStream: vi.fn(() => ({ live: false })) }));

import type { HealthDegradation } from '../health-diagnostics-state';
import { NotificationBell } from '../NotificationBell';

const DEGRADED: HealthDegradation[] = [
  { id: 'auto_close_degraded', label: 'Auto-close rate is outside tolerance', severity: 'warning', detail: '', remediation: '' },
];

const job = (id: string, status: string, done: number, total: number, unit: string) => ({
  id,
  title: `Audit export ${id}`,
  body: 'One file of the audit rows.',
  state: 'read',
  created_at: '2026-12-24T02:00:00Z',
  job_id: `job-${id}`,
  job_status: status,
  progress: { done, total, unit },
  result: null,
});

// The rows' relative time is a lazy chunk: load it once, so opening settles inside act.
beforeAll(async () => {
  await import('../TimeText');
});

beforeEach(() => {
  fetchInboxMock.mockReset().mockResolvedValue({
    items: [job('a', 'running', 3, 6, 'scopes'), job('b', 'succeeded', 120, 120, 'events'), job('c', 'failed', 0, 40, 'events')],
  });
});

async function openOnAPage() {
  render(
    <>
      <h1>Cyber Defence Center</h1>
      <NotificationBell onNavigate={vi.fn()} healthDegradations={DEGRADED} />
    </>,
  );
  const trigger = await screen.findByRole('button', { name: /notifications/i });
  // The rows' relative time is a lazy chunk the open starts: let it land inside act.
  await act(async () => {
    await userEvent.click(trigger);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const popover = await screen.findByRole('dialog', { name: 'Notifications' });
  await within(popover).findAllByRole('progressbar');
  return popover;
}

describe('the Notifications popover with job rows (W22)', () => {
  it('names every job progress bar as its status reads, and keeps the status name', async () => {
    const popover = await openOnAPage();
    const bars = within(popover).getAllByRole('progressbar');
    expect(bars.map((bar) => bar.getAttribute('aria-label'))).toEqual([
      '3 of 6 scopes complete',
      '120 of 120 events complete',
      '0 of 40 events complete',
    ]);
    // The running job's status keeps the name the bell test pins.
    expect(within(popover).getByRole('status', { name: '3 of 6 scopes complete' })).toBeInTheDocument();
  });

  it('titles the popover with an h2, so Agent health is an h3 under it', async () => {
    const popover = await openOnAPage();
    expect(within(popover).getByRole('heading', { level: 2, name: 'Notifications' })).toBeInTheDocument();
    expect(within(popover).getByRole('heading', { level: 3, name: 'Agent health · last 24 hours' })).toBeInTheDocument();
  });

  it('has no heading-order or progress bar name finding behind a page with only an h1', async () => {
    await openOnAPage();
    const results = await axe(document.body, {
      runOnly: { type: 'rule', values: ['heading-order', 'aria-progressbar-name'] },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});
