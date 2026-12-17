/**
 * The phone scope line (Round 20 CHATUI D35, SPEC 6.11; acceptance A46).
 *
 * On a phone the composer merges its chips, so the toolbar (52px) carries the title over
 * a scope line in the composer's own words ("Read-only", the source scope, the time range,
 * "+ n" for @-scopes). The line is ONE button that opens the composer's scope editor;
 * closing an editor it opened hands focus back to the line. It shows whenever the
 * history is in its Sheet; a desktop toolbar draws none.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));

import { TooltipProvider } from '@/ui/tooltip';
import { openScopeEditor, resetScopeWordsForTests } from '../../composer/ScopeControls';
import { Harness, makeSpies, stubServer } from '../../composer/__tests__/harness';
import { makeContext } from '../../composer/__tests__/fixtures';
import { ScopeLine, scopeLineName, scopeLineWords } from '../ScopeLine';
import { ThreadToolbar, type ThreadToolbarProps } from '../ThreadToolbar';

beforeEach(() => {
  resetScopeWordsForTests();
  stubServer();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('scopeLineWords', () => {
  it('reads like the composer\'s chips, with "+ n" for @-scopes', () => {
    expect(scopeLineWords({ source: 'All sources', time: 'Auto', scopes: 0 })).toEqual(['Read-only', 'All sources', 'Auto']);
    expect(scopeLineWords({ source: 'Wazuh', time: '24h', scopes: 2 })).toEqual(['Read-only', 'Wazuh', '24h', '+ 2']);
    // The visible words come first in the name (label in name).
    expect(scopeLineName({ source: 'All sources', time: 'Auto', scopes: 0 })).toBe('Read-only, All sources, Auto. Change the scope');
  });
});

describe('ScopeLine (A46)', () => {
  it('shows the composer\'s scope words', async () => {
    render(
      <>
        <ScopeLine />
        <Harness spies={makeSpies()} context={makeContext()} />
      </>,
    );
    const chip = await screen.findByRole('button', { name: /^Scope: All sources · Auto/ });
    expect(chip).toHaveTextContent('All sources · Auto');
    const line = screen.getByTestId('chat-scope-line');
    expect(line).toHaveAccessibleName('Read-only, All sources, Auto. Change the scope');
    expect(line).toHaveTextContent('Read-only');
    expect(line).toHaveTextContent('All sources');
    expect(line).toHaveTextContent('Auto');
  });

  it('opens the scope editor and gets focus back when the editor closes', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ScopeLine />
        <Harness spies={makeSpies()} context={makeContext()} />
      </>,
    );
    const line = screen.getByTestId('chat-scope-line');
    await user.click(line);
    const editor = await screen.findByRole('dialog', { name: 'Scope' });
    expect(editor).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Scope' })).toBeNull());
    await waitFor(() => expect(line).toHaveFocus());
  });

  it('opens nothing when no composer listens', () => {
    expect(openScopeEditor(null)).toBe(false);
  });
});

function renderToolbar(overrides: Partial<ThreadToolbarProps> = {}) {
  const props: ThreadToolbarProps = {
    title: 'New chat',
    summary: null,
    railInSheet: false,
    onOpenHistory: vi.fn(),
    onNewChat: vi.fn(),
    wide: false,
    narrow: true,
    report: { count: 0, open: false, onToggle: vi.fn() },
    busy: false,
    onRename: vi.fn(),
    onTogglePin: vi.fn(),
    onExport: vi.fn(),
    onDelete: vi.fn(),
    scopeLine: <ScopeLine />,
    ...overrides,
  };
  return render(
    <TooltipProvider>
      <ThreadToolbar {...props} />
    </TooltipProvider>,
  );
}

describe('the phone toolbar (A46, A26)', () => {
  it('is 52px with the title over the scope line while the history is in its Sheet', () => {
    renderToolbar({ railInSheet: true });
    const toolbar = screen.getByTestId('chat-thread-toolbar');
    expect(toolbar.className.split(/\s+/)).toContain('h-[52px]');
    const line = within(toolbar).getByTestId('chat-scope-line');
    const title = within(toolbar).getByTestId('thread-title-text');
    // The title first, the line under it.
    expect(title.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws no scope line on a desktop toolbar (48px)', () => {
    act(() => {
      renderToolbar({ railInSheet: false, wide: true, narrow: false });
    });
    const toolbar = screen.getByTestId('chat-thread-toolbar');
    expect(toolbar.className.split(/\s+/)).toContain('h-12');
    expect(within(toolbar).queryByTestId('chat-scope-line')).toBeNull();
  });
});
