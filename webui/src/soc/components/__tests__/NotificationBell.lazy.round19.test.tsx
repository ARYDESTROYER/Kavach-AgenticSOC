/**
 * NotificationBell: the row times load from a lazy chunk (Round 19 UIX). The bell lives
 * in the shell, outside the routed page's error boundary, so a time chunk that cannot
 * load (a stale tab after a redeploy) must leave the dropdown usable, never throw.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { fetchInboxMock } = vi.hoisted(() => ({ fetchInboxMock: vi.fn() }));

vi.mock('../NotificationBell.api', () => ({
  fetchInbox: fetchInboxMock,
  fetchUnreadCount: vi.fn().mockResolvedValue({ unread: 1 }),
  fetchActiveJobCount: vi.fn().mockResolvedValue(0),
  markAllRead: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/lib/useEventStream', () => ({ useEventStream: () => ({ live: false }) }));

// The chunk fails as a stale tab sees it: the import itself rejects.
vi.mock('../TimeText', () => {
  throw new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/TimeText-x.js');
});

import { NotificationBell } from '../NotificationBell';

describe('NotificationBell with a time chunk that cannot load', () => {
  it('still renders the dropdown rows and their actions', async () => {
    fetchInboxMock.mockResolvedValue({
      items: [
        { id: 'n1', title: 'Case escalated', body: 'risk 82', severity: 'high', state: 'unread', created_at: '2026-06-30T10:00:00Z' },
      ],
    });
    const user = userEvent.setup();
    render(<NotificationBell onNavigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('Case escalated')).toBeInTheDocument();
    expect(screen.getByText('risk 82')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /view all/i })).toBeInTheDocument();
  });
});
