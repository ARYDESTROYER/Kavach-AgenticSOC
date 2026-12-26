/**
 * The composer's Escape with a guided tour step shown (Round 21 TOUR SPEC 10, 12.3): the step
 * is non-modal and handles keys on itself only, so with focus in the composer Escape still
 * stops a running answer, and the step stays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const announce = vi.hoisted(() => vi.fn());
vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => announce }));

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Harness, makeSpies, stubServer, type EngineSpies } from './harness';
import { makeContext } from './fixtures';

let spies: EngineSpies;
beforeEach(() => {
  spies = makeSpies();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('Composer: Escape with a tour step shown', () => {
  it('stops the running turn, and leaves the step in place', async () => {
    stubServer();
    const user = userEvent.setup();
    render(<Harness spies={spies} context={makeContext()} busy />);
    const step = document.createElement('div');
    step.setAttribute('role', 'dialog');
    step.setAttribute('data-tour-step', '');
    step.textContent = 'Ask the assistant \u00b7 Step 1 of 5';
    document.body.appendChild(step);
    const textarea = screen.getByRole('textbox', { name: 'Message the assistant' });
    act(() => textarea.focus());
    await user.keyboard('{Escape}');
    expect(spies.stop).toHaveBeenCalledTimes(1);
    expect(step.isConnected).toBe(true);
  });
});
