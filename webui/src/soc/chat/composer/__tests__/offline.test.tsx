/**
 * Offline (Round 20 CHATUI D23, SPEC 5.8; acceptance A24).
 *
 * The browser's `offline` event shows one quiet line above the composer and adds its
 * sentence to the field's description; the placeholder stays the normal one; Send still
 * sends (the request is made and takes the usual failure path); `online` removes the
 * line; nothing is sent by itself. The rest height offline is measured in M6.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));

import { COMPOSER_PLACEHOLDER } from '../Composer';
import { OFFLINE_LINE, OfflineLine } from '../OfflineLine';
import { useOnline } from '../useOnline';
import { Harness, makeSpies, stubServer, type EngineSpies } from './harness';
import { makeContext } from './fixtures';

let spies: EngineSpies;
let online = true;

beforeEach(() => {
  spies = makeSpies();
  stubServer();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
});

afterEach(() => {
  delete (window.navigator as unknown as { onLine?: boolean }).onLine;
  vi.unstubAllGlobals();
});

function goOffline() {
  online = false;
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

function goOnline() {
  online = true;
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
}

/** The dock's own use: the line while the browser says it is offline. */
function DockLine() {
  return useOnline() ? null : <OfflineLine />;
}

describe('offline (A24)', () => {
  it('says so in one line, exactly, and removes it when the connection is back', () => {
    expect(OFFLINE_LINE).toBe('You seem to be offline. Sending may fail until the connection is back.');
    render(<DockLine />);
    expect(screen.queryByTestId('chat-offline-line')).toBeNull();
    goOffline();
    const line = screen.getByTestId('chat-offline-line');
    expect(line).toHaveTextContent(OFFLINE_LINE);
    // Not a live region: the shell announcer stays the chat's only one.
    expect(line).not.toHaveAttribute('aria-live');
    expect(line).not.toHaveAttribute('role');
    goOnline();
    expect(screen.queryByTestId('chat-offline-line')).toBeNull();
  });

  it('adds the sentence to the field\'s description and keeps the normal placeholder', () => {
    render(<Harness spies={spies} context={makeContext()} />);
    const field = screen.getByRole('textbox', { name: 'Message the assistant' });
    expect(field).not.toHaveAccessibleDescription(expect.stringContaining(OFFLINE_LINE));
    goOffline();
    expect(field).toHaveAccessibleDescription(expect.stringContaining(OFFLINE_LINE));
    expect(field).toHaveAttribute('placeholder', COMPOSER_PLACEHOLDER);
    goOnline();
    expect(field).not.toHaveAccessibleDescription(expect.stringContaining(OFFLINE_LINE));
  });

  it('still sends while offline, and never sends anything by itself', async () => {
    const user = userEvent.setup();
    render(<Harness spies={spies} context={makeContext()} />);
    goOffline();
    const field = screen.getByRole('textbox', { name: 'Message the assistant' });
    await user.type(field, 'How many cases are open?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(spies.send).toHaveBeenCalledTimes(1);
    goOnline();
    expect(spies.send).toHaveBeenCalledTimes(1);
  });
});
