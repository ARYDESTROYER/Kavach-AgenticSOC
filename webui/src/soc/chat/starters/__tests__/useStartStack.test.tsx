/**
 * The lifted start stack (Round 20 CHATUI D7, SPEC 5.1; acceptance A37).
 *
 * One `useStartStack` draws two ways: the hero splits it into a head ABOVE the composer
 * and a body BELOW it, the docked start keeps both together. Either way: Ctrl+Z in the
 * composer undoes text and never a hide (the undo key is bound to the head and the body
 * only); hiding a card removes its clause from the catch-up line and Undo restores both;
 * the card list is named "Suggested questions"; the slots hold in place.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { toastMock } = vi.hoisted(() => ({ toastMock: Object.assign(vi.fn(), { dismiss: vi.fn() }) }));
vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal<typeof import('sonner')>()), toast: toastMock }));

import type { ChatStartersInfo } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { makeContext } from '../../composer/__tests__/fixtures';
import { StartBody, StartHead } from '../../workspace/StartLayout';
import { clearChatStartersCache, type ChatStartersController } from '../useChatStarters';
import { useStartStack } from '../useStartStack';
import { CATCH_UP, json, makeInfo, stubStarterFetch } from './fixtures';

beforeEach(() => {
  clearChatStartersCache();
  toastMock.mockReset();
  toastMock.dismiss.mockReset();
  stubStarterFetch(() => json(makeInfo()));
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'chat-start-body' || this.dataset.testid === 'chat-start-head') return DOMRect.fromRect({ width: 768, height: 300 });
    return original.call(this);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function controller(info: ChatStartersInfo): ChatStartersController {
  return { info, loading: false, error: null, retry: vi.fn(), setHeld: vi.fn() };
}

/** The hero's split: the head, the composer, then the body. */
function Hero({ info }: { info: ChatStartersInfo }) {
  const stack = useStartStack({ context: makeContext(), starters: controller(info), onActivate: vi.fn(), hero: true });
  return (
    <TooltipProvider>
      <StartHead stack={stack} variant="hero" />
      <textarea aria-label="Message" defaultValue="" />
      <StartBody stack={stack} variant="hero" />
    </TooltipProvider>
  );
}

const cards = () =>
  within(screen.getByRole('list', { name: 'Suggested questions' }))
    .getAllByRole('button')
    .filter((b) => b.hasAttribute('data-starter'));

describe('useStartStack in the hero split (A37)', () => {
  it('names the card list "Suggested questions" and shows four tiles two by two', () => {
    render(<Hero info={makeInfo()} />);
    expect(screen.getByRole('list', { name: 'Suggested questions' })).toBeInTheDocument();
    expect(cards()).toHaveLength(4);
    expect(screen.getByTestId('chat-start-body')).toHaveAttribute('data-variant', 'hero');
  });

  it('Ctrl+Z in the composer undoes text, never a hide', async () => {
    const user = userEvent.setup();
    render(<Hero info={makeInfo()} />);
    const before = cards().map((b) => b.dataset.starter);
    act(() => cards()[0].focus());
    await user.keyboard('{Delete}');
    const after = cards().map((b) => b.dataset.starter);
    expect(after).not.toEqual(before);
    const field = screen.getByRole('textbox', { name: 'Message' });
    await user.click(field);
    await user.keyboard('{Control>}z{/Control}');
    expect(cards().map((b) => b.dataset.starter)).toEqual(after);
    // From the body itself, Ctrl+Z brings the card back.
    act(() => cards()[1].focus());
    await user.keyboard('{Control>}z{/Control}');
    expect(cards().map((b) => b.dataset.starter)).toEqual(before);
  });

  it('takes a hidden card\'s clause off the catch-up line in the head, and Undo puts both back', async () => {
    const user = userEvent.setup();
    render(<Hero info={makeInfo({ catch_up: CATCH_UP })} />);
    const LINE = 'Since 09:12 (Europe/London): 5 new cases (2 critical) and Wazuh quiet for 3 hours.';
    expect(screen.getByTestId('catch-up-line')).toHaveTextContent(LINE);
    // The line sits in the head, above the composer.
    expect(within(screen.getByTestId('chat-start-head')).getByTestId('catch-up-line')).toBeInTheDocument();
    const before = cards().map((b) => b.dataset.starter);
    act(() => cards()[1].focus());
    await user.keyboard('{Delete}');
    expect(screen.getByTestId('catch-up-line')).toHaveTextContent('Since 09:12 (Europe/London): Wazuh quiet for 3 hours.');
    act(() => (toastMock.mock.calls[0][1] as { action: { onClick: () => void } }).action.onClick());
    expect(screen.getByTestId('catch-up-line')).toHaveTextContent(LINE);
    expect(cards().map((b) => b.dataset.starter)).toEqual(before);
  });
});
