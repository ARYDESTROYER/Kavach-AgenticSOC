/**
 * Review X5 (WCAG 2.4.3): after Pin or Delete from a row's menu, keyboard focus follows the
 * change instead of falling to the page. Pinning moves the row to the Pinned group (a new
 * element), so focus goes to the same conversation's row there; deleting removes it, so
 * focus goes to the row after it, else the one before it, else New chat, and the deletion
 * is announced.
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const announce = vi.hoisted(() => vi.fn());
vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => announce }));

import type { ChatConversationSummary } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { HistoryRail } from '../HistoryRail';

function summary(id: string, title: string, daysAgo: number, extra: Partial<ChatConversationSummary> = {}): ChatConversationSummary {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(12, 0, 0, 0);
  const at = date.toISOString();
  return { id, title, preview: title, created_at: at, updated_at: at, message_count: 2, ...extra };
}

const START = [summary('a', 'Shift brief', 0), summary('b', 'Entity log investigation', 0), summary('c', 'Weekly hunt', 4)];

function Rail({ initial = START }: { initial?: ChatConversationSummary[] }) {
  const [rows, setRows] = React.useState(initial);
  return (
    <TooltipProvider>
      <HistoryRail
        conversations={rows}
        activeId="a"
        busy={false}
        loading={false}
        error={null}
        retention={{ limit: 50, truncated: false, total: rows.length, showNote: false }}
        search={{ query: '', setQuery: vi.fn(), results: null, searching: false, error: null, openHit: vi.fn() }}
        onRetry={vi.fn()}
        onNewChat={vi.fn()}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        // The server answers a moment later, as the real update does.
        onTogglePin={(item) => {
          window.setTimeout(() => setRows((list) => list.map((row) => (row.id === item.id ? { ...row, pinned: !row.pinned } : row))), 5);
        }}
        onDelete={(item) => {
          window.setTimeout(() => setRows((list) => list.filter((row) => row.id !== item.id)), 5);
        }}
      />
    </TooltipProvider>
  );
}

async function choose(user: ReturnType<typeof userEvent.setup>, title: string, item: string) {
  const trigger = screen.getByRole('button', { name: `Actions for ${title}` });
  act(() => trigger.focus());
  await user.keyboard('{Enter}');
  const menuItem = await screen.findByRole('menuitem', { name: item });
  act(() => menuItem.focus());
  await user.keyboard('{Enter}');
}

describe('the rail keeps keyboard focus after Pin and Delete (review X5)', () => {
  it('focuses the same conversation in the Pinned group after Pin', async () => {
    const user = userEvent.setup();
    render(<Rail />);
    await choose(user, 'Entity log investigation', 'Pin');
    await waitFor(() => {
      const focused = document.activeElement as HTMLElement;
      expect(focused.dataset.conversationId).toBe('b');
      expect(focused.closest('[role=group]')?.textContent).toMatch(/^Pinned/);
    });
    expect(document.activeElement).not.toBe(document.body);
  });

  it('focuses the next row after Delete and says so', async () => {
    const user = userEvent.setup();
    announce.mockReset();
    render(<Rail />);
    await choose(user, 'Shift brief', 'Delete');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.conversationId).toBe('b'));
    expect(announce).toHaveBeenCalledWith('Conversation deleted');
  });

  it('focuses the row before when the last one goes, and New chat when none is left', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Rail />);
    await choose(user, 'Weekly hunt', 'Delete');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.conversationId).toBe('b'));
    unmount();
    render(<Rail initial={[summary('only', 'Only one', 0)]} />);
    await choose(user, 'Only one', 'Delete');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('rail-new-chat')));
  });
});

describe('New chat on a touch screen (review X13)', () => {
  it('hides the keyboard shortcut text where the pointer is coarse', () => {
    render(<Rail />);
    const shortcut = screen.getByTestId('rail-new-chat-shortcut');
    expect(shortcut).toHaveClass('[@media(pointer:coarse)]:hidden');
    expect(shortcut).toHaveAttribute('aria-hidden', 'true');
  });
});
