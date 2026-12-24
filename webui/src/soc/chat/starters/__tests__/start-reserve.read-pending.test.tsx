/**
 * The start stack is laid out while the conversation list is unread (Round 21 INT browser
 * pass; UIL 7.2 `readPending`). On a phone the docked start is bottom anchored above the
 * composer, so a grid box that arrives only when the cards' read starts lifts the greeting
 * by the whole grid (the measured first-load shift of 0.24 at 390 by 844). While the read
 * waits for the list, the body already holds the unseen reserve and the capability line its
 * two lines, so starting the read moves nothing.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatStartersInfo } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { makeContext } from '../../composer/__tests__/fixtures';
import { CAPABILITY_LINE, StartBody, StartHead } from '../../workspace/StartLayout';
import { clearChatStartersCache, type ChatStartersController } from '../useChatStarters';
import { useStartStack } from '../useStartStack';

beforeEach(() => {
  clearChatStartersCache();
  const original = HTMLElement.prototype.getBoundingClientRect;
  // A phone's lane: one column of three cards.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'chat-start-body' || this.dataset.testid === 'chat-start-head') return DOMRect.fromRect({ width: 358, height: 300 });
    return original.call(this);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function controller(info: ChatStartersInfo | null, loading: boolean): ChatStartersController {
  return { info, loading, error: null, retry: vi.fn(), setHeld: vi.fn() };
}

function Docked({ readPending, loading }: { readPending: boolean; loading: boolean }) {
  const stack = useStartStack({ context: makeContext(), starters: controller(null, loading), onActivate: vi.fn(), readPending });
  return (
    <TooltipProvider>
      <section>
        <StartHead stack={stack} variant="docked" />
        <StartBody stack={stack} variant="docked" />
      </section>
    </TooltipProvider>
  );
}

describe('the docked start while the conversation list is unread', () => {
  it('holds the unseen grid reserve and the two-line capability line before the read starts', () => {
    const view = render(<Docked readPending loading={false} />);
    const reserve = screen.getByTestId('starter-grid-reserve');
    expect(reserve).toHaveClass('invisible');
    expect(reserve.children).toHaveLength(3);
    expect(screen.getByText(CAPABILITY_LINE)).toHaveClass('min-h-[2lh]');
    // The read starts once the list is read: the same box, still unseen, so nothing moves.
    view.rerender(<Docked readPending={false} loading />);
    expect(screen.getByTestId('starter-grid-reserve')).toBe(reserve);
    expect(screen.getByText(CAPABILITY_LINE)).toHaveClass('min-h-[2lh]');
  });
});
