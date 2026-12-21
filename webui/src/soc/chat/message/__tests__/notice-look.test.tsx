/**
 * The notices' look and roles (Round 20 CHATUI D15, SPEC 6.9, A17): every notice keeps its
 * title, body and actions and takes the design-system Callout's LOOK by class only. A
 * failure takes the error look, a partial or limited answer the warning look, a stopped or
 * unsupported one the neutral look. Every notice is `role="note"` with no `aria-live`, and
 * a restored thread with a failed turn holds no `role="alert"` or `role="status"`.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import type { ChatResponse, TurnNoticeKind } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { Message } from '../Message';
import { NoticeCallout, noticeLook } from '../NoticeCallout';
import { NOTICE_TONE } from '../notice-copy';
import type { ChatAssistantItem } from '../../useChatEngine';
import { assistantItem, response, stubEngine } from './fixtures';

describe('noticeLook (D15)', () => {
  it.each<[TurnNoticeKind, 'error' | 'warning' | 'neutral']>([
    ['provider', 'error'],
    ['breaker', 'error'],
    ['budget', 'error'],
    ['partial', 'warning'],
    ['cap', 'warning'],
    ['denied', 'warning'],
    ['timeout', 'warning'],
    ['limited', 'warning'],
    ['stopped_repeating', 'warning'],
    ['cancelled', 'neutral'],
    ['unsupported', 'neutral'],
  ])('%s takes the %s look', (kind, look) => {
    expect(noticeLook(kind, NOTICE_TONE[kind])).toBe(look);
  });

  it('follows a forced tone: a critical failure is an error, an answered budget a warning', () => {
    expect(noticeLook('partial', 'critical')).toBe('error');
    expect(noticeLook('budget', 'warning')).toBe('warning');
  });
});

describe('NoticeCallout (A17)', () => {
  it('keeps its title, body and actions on the Callout look, as a note without a live region', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onSecondary = vi.fn();
    render(
      <NoticeCallout
        kind="provider"
        tone="critical"
        title="The assistant could not answer"
        message="The model provider failed."
        actionLabel="Retry same request"
        onAction={onAction}
        secondaryLabel="Ask again"
        onSecondary={onSecondary}
      />,
    );
    const note = screen.getByRole('note', { name: 'The assistant could not answer' });
    expect(note).toHaveAttribute('data-notice-look', 'error');
    expect(note).toHaveClass('rounded-lg', 'border', 'px-4', 'py-3', 'border-critical/40', 'bg-critical/10');
    expect(note).not.toHaveAttribute('aria-live');
    expect(note).toHaveTextContent('The model provider failed.');
    await user.click(screen.getByRole('button', { name: 'Retry same request' }));
    await user.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(onSecondary).toHaveBeenCalledOnce();
  });

  it('draws the warning look for a partial answer and the neutral look for a stopped one', () => {
    const { rerender } = render(<NoticeCallout kind="partial" message="Some sources did not answer." />);
    expect(screen.getByRole('note')).toHaveAttribute('data-notice-look', 'warning');
    expect(screen.getByRole('note')).toHaveClass('border-warning/40', 'bg-warning/10');
    rerender(<NoticeCallout kind="cancelled" message="Stopped." />);
    expect(screen.getByRole('note')).toHaveAttribute('data-notice-look', 'neutral');
    expect(screen.getByRole('note')).toHaveClass('border-border', 'bg-muted/60');
  });
});

describe('a restored thread with a failed turn (A17)', () => {
  const ui = (item: ChatAssistantItem) => (
    <TooltipProvider>
      <Message latest headingId="h-a1" engine={stubEngine()} item={item} />
    </TooltipProvider>
  );

  it('announces nothing: notes only, no alert or status', () => {
    const failed = assistantItem({
      restored: true,
      status: 'error',
      response: null,
      failure: { kind: 'error', message: 'The model provider failed.', retryable: true, notice: null } as ChatAssistantItem['failure'],
    });
    render(ui(failed));
    expect(screen.getByRole('note', { name: 'The assistant could not answer' })).toHaveAttribute('data-notice-look', 'error');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.querySelector('[aria-live]:not([aria-live="off"])')).toBeNull();
  });

  it('shows a partial answer’s notice as a warning note above the answer', () => {
    const partial = assistantItem({
      restored: true,
      response: response({ notice: { kind: 'partial', message: 'Some sources did not answer.' } as ChatResponse['notice'] }),
    });
    render(ui(partial));
    const note = screen.getByRole('note', { name: /./ });
    expect(note).toHaveAttribute('data-notice-kind', 'partial');
    expect(note).toHaveAttribute('data-notice-look', 'warning');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
