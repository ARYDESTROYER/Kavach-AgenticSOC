/**
 * The one list an answer ends in (Round 20 CHATUI D9, SPEC 6.6, A16): a group named
 * "Suggested follow-ups" with the visible label "Follow-ups", at most three follow-up rows
 * of at least 44px with a hairline between them, and the widening rows after them, each
 * behind "Widen the search:", appended without moving anything before them.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import { TooltipProvider } from '@/ui/tooltip';
import { AnswerList, FOLLOW_UPS_LABEL, FOLLOW_UPS_NAME, WIDEN_NAME, WIDEN_PREFIX } from '../AnswerList';
import { Message } from '../Message';
import type { ZeroChip } from '../zero-suggestions';
import { assistantItem, response, stubEngine } from './fixtures';

const FOLLOW = ['Which hosts were involved?', 'Compare with last month', 'Show the same for all time', 'A fourth one'];
const WIDEN: ZeroChip[] = [
  { label: 'All time', question: 'Show failed logins for all time' },
  { label: 'Without the source IP filter', question: 'Show failed logins from any address' },
] as ZeroChip[];

const rows = (group: HTMLElement) => within(group).getAllByRole('button');

describe('AnswerList (A16)', () => {
  it('names the group "Suggested follow-ups" and shows the label "Follow-ups"', () => {
    render(<AnswerList followUps={FOLLOW.slice(0, 2)} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    const group = screen.getByRole('group', { name: FOLLOW_UPS_NAME });
    const label = within(group).getByTestId('follow-ups-label');
    expect(label).toHaveTextContent(FOLLOW_UPS_LABEL);
    // The visible label is not read twice: the group's name already says it.
    expect(label).toHaveAttribute('aria-hidden', 'true');
    expect(FOLLOW_UPS_LABEL).toBe('Follow-ups');
    expect(FOLLOW_UPS_NAME).toBe('Suggested follow-ups');
  });

  it('shows at most three follow-up rows, each at least 44px, with a hairline between rows', () => {
    render(<AnswerList followUps={FOLLOW} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    const buttons = rows(screen.getByRole('group', { name: FOLLOW_UPS_NAME }));
    expect(buttons.map((b) => b.textContent)).toEqual(FOLLOW.slice(0, 3));
    for (const [index, button] of buttons.entries()) {
      expect(button).toHaveClass('min-h-11');
      expect(button).toHaveAttribute('data-answer-row', 'follow');
      // The first row has no hairline above it; every other row does.
      if (index === 0) expect(button.className).not.toContain('before:bg-border');
      else expect(button).toHaveClass('before:h-px', 'before:bg-border');
    }
  });

  it('sends the row’s text on a click', async () => {
    const user = userEvent.setup();
    const onFollowUp = vi.fn();
    render(<AnswerList followUps={FOLLOW.slice(0, 2)} onFollowUp={onFollowUp} onWiden={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Compare with last month' }));
    expect(onFollowUp).toHaveBeenCalledWith('Compare with last month');
  });

  it('puts the widening rows after the follow-ups, each behind "Widen the search:"', async () => {
    const user = userEvent.setup();
    const onWiden = vi.fn();
    render(<AnswerList followUps={FOLLOW.slice(0, 2)} widen={WIDEN} onFollowUp={vi.fn()} onWiden={onWiden} />);
    const buttons = rows(screen.getByRole('group', { name: FOLLOW_UPS_NAME }));
    expect(buttons.map((b) => b.getAttribute('data-answer-row'))).toEqual(['follow', 'follow', 'widen', 'widen']);
    expect(buttons[2]).toHaveTextContent(`${WIDEN_PREFIX} All time`);
    expect(buttons[2]).toHaveAttribute('title', 'Show failed logins for all time');
    // A widening row after a follow-up has its hairline too.
    expect(buttons[2]).toHaveClass('before:bg-border');
    await user.click(buttons[3]);
    expect(onWiden).toHaveBeenCalledWith('Show failed logins from any address');
  });

  it('names the group by the widening rows when there are no follow-ups', () => {
    render(<AnswerList followUps={[]} widen={WIDEN} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    const group = screen.getByRole('group', { name: WIDEN_NAME });
    expect(within(group).queryByTestId('follow-ups-label')).toBeNull();
    const [first] = rows(group);
    expect(first.className).not.toContain('before:bg-border');
  });

  it('only appends: the follow-up rows keep their nodes when widening rows arrive', () => {
    const { rerender } = render(<AnswerList followUps={FOLLOW.slice(0, 2)} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    const before = rows(screen.getByRole('group'));
    rerender(<AnswerList followUps={FOLLOW.slice(0, 2)} widen={WIDEN} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    const after = rows(screen.getByRole('group'));
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(4);
  });

  it('renders nothing without rows', () => {
    const { container } = render(<AnswerList followUps={[]} onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('disables every row while a turn runs', () => {
    render(<AnswerList followUps={FOLLOW.slice(0, 1)} widen={WIDEN} disabled onFollowUp={vi.fn()} onWiden={vi.fn()} />);
    expect(rows(screen.getByRole('group')).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});

describe('the one list on a turn (A16)', () => {
  const ui = (latest: boolean) => (
    <TooltipProvider>
      <Message
        latest={latest}
        headingId="h-a1"
        engine={stubEngine()}
        item={assistantItem({ response: response({ follow_ups: FOLLOW.slice(0, 3) }) })}
      />
    </TooltipProvider>
  );

  it('offers follow-ups on the latest turn only', () => {
    const { rerender } = render(ui(true));
    expect(screen.getByRole('group', { name: FOLLOW_UPS_NAME })).toBeInTheDocument();
    rerender(ui(false));
    expect(screen.queryByRole('group', { name: FOLLOW_UPS_NAME })).toBeNull();
  });
});
