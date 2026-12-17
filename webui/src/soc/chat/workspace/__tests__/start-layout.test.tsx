/**
 * The start layouts (Round 20 CHATUI D7, D8, D22, SPEC 5.1 and 5.2; acceptance A4, A5,
 * A7, A8, A25, A38, A40 and A41).
 *
 * The decision itself is pure enough to test through `useStartLayout`; the structure
 * (four children in one order in every layout, the hero's spacer and head above the dock,
 * the trust line and tiles below it, the docked start in the lane, the not-found notice
 * above a docked start) is tested on the real page over a scripted `fetch`, with the
 * composer as a small double. jsdom has no layout: pixels and movement are measured in a
 * real browser by `measure-chat.mjs` (M1, M6).
 */
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/auth', () => {
  const auth = () => ({ username: 'analyst', hasPermission: () => true });
  return { useAuth: auth, useOptionalAuth: auth };
});
vi.mock('@/soc/chat/composer/Composer', async () => {
  const React = await import('react');
  type Engine = import('@/soc/chat/useChatEngine').ChatEngine;
  const Composer = React.forwardRef(function ComposerDouble(
    props: { engine: Engine },
    ref: React.Ref<{ focus: () => void; setText: (text: string) => void; savePrompt: (text: string) => void }>,
  ) {
    const area = React.useRef<HTMLTextAreaElement>(null);
    React.useImperativeHandle(ref, () => ({
      focus: () => area.current?.focus(),
      setText: (text: string) => props.engine.setDraft(text),
      savePrompt: () => undefined,
    }));
    return React.createElement('textarea', {
      ref: area,
      'aria-label': 'Message',
      'data-testid': 'composer',
      value: props.engine.draft,
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => props.engine.setDraft(event.target.value),
    });
  });
  return { Composer };
});
vi.mock('@/soc/chat/composer/BudgetAlert', () => ({ BudgetAlert: () => null }));
vi.mock('@/soc/chat/shortcuts/ShortcutSheet', () => ({ ShortcutSheet: () => null }));

import type { ChatConversation, ChatConversationSummary, NavOpts } from '@/lib/types';
import { AnnouncerProvider } from '@/soc/components/announcer';
import { ConfirmProvider } from '@/soc/components/ConfirmDialog';
import { TooltipProvider } from '@/ui/tooltip';
import { clearChatContextCache } from '@/soc/chat/useChatContext';
import { clearChatStartersCache } from '@/soc/chat/starters/useChatStarters';
import { makeInfo } from '@/soc/chat/starters/__tests__/fixtures';
import Chat from '@/soc/pages/Chat';
import { dockFoot } from '@/soc/chat/workspace/ChatWorkspace';
import {
  HERO_FIT_NARROW_PX,
  HERO_FIT_PX,
  HERO_HYSTERESIS_PX,
  HERO_MIN_WIDTH,
  PENDING_CEILING_MS,
  START_HINT_KEY,
  heroFitHeight,
  heroFits,
  readStartHint,
  useStartLayout,
  writeStartHint,
  type StartLayoutInput,
} from '../useStartLayout';

/* -------------------------------------------------------------------------- */
/* The decision (A4, A8, A40, A41).                                            */
/* -------------------------------------------------------------------------- */

const BASE: StartLayoutInput = {
  caseScoped: false,
  listResolved: true,
  hasTurns: false,
  restoring: false,
  sendPending: false,
  hasHeader: false,
  width: 1015,
  height: 800,
  composerEngaged: false,
  startKey: 1,
};

function decide(initial: Partial<StartLayoutInput> = {}) {
  return renderHook((props: StartLayoutInput) => useStartLayout(props), { initialProps: { ...BASE, ...initial } });
}

describe('heroFits (A4)', () => {
  it('needs 560px of width and 652px of height (676px below a 45rem conversation)', () => {
    expect(HERO_MIN_WIDTH).toBe(560);
    expect(HERO_FIT_PX).toBe(652);
    expect(HERO_FIT_NARROW_PX).toBe(676);
    expect(heroFitHeight(720)).toBe(652);
    expect(heroFitHeight(719)).toBe(676);
    expect(heroFits(720, 652)).toBe(true);
    expect(heroFits(720, 651)).toBe(false);
    expect(heroFits(600, 676)).toBe(true);
    expect(heroFits(600, 675)).toBe(false);
    expect(heroFits(559, 1000)).toBe(false);
    expect(heroFits(0, 0)).toBe(false);
    expect(heroFits(Number.NaN, 800)).toBe(false);
  });

  it('from docked, needs 48px more (hysteresis)', () => {
    expect(HERO_HYSTERESIS_PX).toBe(48);
    expect(heroFits(1000, 699, 'docked')).toBe(false);
    expect(heroFits(1000, 700, 'docked')).toBe(true);
    expect(heroFits(600, 723, 'docked')).toBe(false);
    expect(heroFits(600, 724, 'docked')).toBe(true);
    // From the hero it stays as long as it fits.
    expect(heroFits(1000, 652, 'hero')).toBe(true);
  });
});

describe('useStartLayout (A4)', () => {
  it('is the hero for a new chat with room, docked without', () => {
    expect(decide().result.current.layout).toBe('hero');
    expect(decide({ height: 600 }).result.current.layout).toBe('docked');
    expect(decide({ width: 500 }).result.current.layout).toBe('docked');
  });

  it('is never the hero in case-scoped chat, with turns, a restore, a send intent or a header', () => {
    expect(decide({ caseScoped: true }).result.current.layout).toBe('docked');
    expect(decide({ caseScoped: true, hasTurns: true }).result.current.layout).toBe('conversation');
    expect(decide({ caseScoped: true, listResolved: false }).result.current.layout).toBe('docked');
    expect(decide({ hasTurns: true }).result.current.layout).toBe('conversation');
    expect(decide({ restoring: true }).result.current.layout).toBe('conversation');
    expect(decide({ sendPending: true }).result.current.layout).toBe('conversation');
    expect(decide({ hasHeader: true }).result.current.layout).toBe('docked');
  });
});

describe('the pre-selection frame (A8)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('is pending while the list loads and resolves with the selection', () => {
    const view = decide({ listResolved: false });
    expect(view.result.current.layout).toBe('pending');
    view.rerender({ ...BASE, listResolved: true });
    expect(view.result.current.layout).toBe('hero');
  });

  it('at 1,000ms follows the hint: history restores, anything else is the start', () => {
    const history = decide({ listResolved: false, readHint: () => 'history' });
    act(() => vi.advanceTimersByTime(PENDING_CEILING_MS - 1));
    expect(history.result.current.layout).toBe('pending');
    act(() => vi.advanceTimersByTime(1));
    expect(history.result.current).toEqual({ layout: 'conversation', hintedHistory: true });

    const empty = decide({ listResolved: false, readHint: () => 'empty' });
    act(() => vi.advanceTimersByTime(PENDING_CEILING_MS));
    expect(empty.result.current).toEqual({ layout: 'hero', hintedHistory: false });
  });

  it('reads and writes the per-viewer hint (layout only, guarded)', () => {
    window.localStorage.removeItem(START_HINT_KEY);
    expect(readStartHint()).toBe('empty');
    writeStartHint('history');
    expect(window.localStorage.getItem(START_HINT_KEY)).toBe('history');
    expect(readStartHint()).toBe('history');
    writeStartHint('empty');
    expect(readStartHint()).toBe('empty');
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readStartHint()).toBe('empty');
    getItem.mockRestore();
  });
});

describe('re-deciding (A40)', () => {
  it('never re-decides on a change of height alone', () => {
    const view = decide();
    expect(view.result.current.layout).toBe('hero');
    view.rerender({ ...BASE, height: 500 });
    expect(view.result.current.layout).toBe('hero');
    const docked = decide({ height: 600 });
    docked.rerender({ ...BASE, height: 900 });
    expect(docked.result.current.layout).toBe('docked');
  });

  it('re-decides on a width change only while the composer is idle, with hysteresis', () => {
    const view = decide({ height: 690 });
    expect(view.result.current.layout).toBe('hero');
    // Focused or holding a draft: the layout stays.
    view.rerender({ ...BASE, height: 690, width: 500, composerEngaged: true });
    expect(view.result.current.layout).toBe('hero');
    // Idle: the narrow width re-decides.
    view.rerender({ ...BASE, height: 690, width: 500 });
    expect(view.result.current.layout).toBe('docked');
    // Back to a wide width: 690px is short of 652 + 48 from docked.
    view.rerender({ ...BASE, height: 690, width: 1000 });
    expect(view.result.current.layout).toBe('docked');
    view.rerender({ ...BASE, height: 700, width: 1001 });
    expect(view.result.current.layout).toBe('hero');
  });

  it('re-decides on New chat and on a thread change (a new start key)', () => {
    const view = decide({ height: 600 });
    expect(view.result.current.layout).toBe('docked');
    view.rerender({ ...BASE, height: 900 });
    expect(view.result.current.layout).toBe('docked');
    view.rerender({ ...BASE, height: 900, startKey: 2 });
    expect(view.result.current.layout).toBe('hero');
  });
});

describe('arrivals (A41)', () => {
  it('opens on an empty lane with the dock at the foot, and a failed intent shows the docked start', () => {
    const view = decide({ sendPending: true, heroAllowed: false });
    expect(view.result.current.layout).toBe('conversation');
    // The intent failed (nothing was sent): the docked start, never the hero.
    view.rerender({ ...BASE, heroAllowed: false });
    expect(view.result.current.layout).toBe('docked');
  });

  it('keeps one foot for an arrival with an intent, so neither its landing nor its failure moves the dock (review C6)', () => {
    // The wait, the landed question and the failed intent's docked start share the
    // conversation's foot: the composer never moves before input (M1 (d)), and the dock
    // does not move when the docked start appears (A41).
    expect(dockFoot({ hero: false, startShown: false, afterIntent: true })).toBe('conversation');
    expect(dockFoot({ hero: false, startShown: true, afterIntent: true })).toBe('conversation');
    // Without an intent the docked start keeps its trust line under the composer.
    expect(dockFoot({ hero: false, startShown: true, afterIntent: false })).toBe('start');
    expect(dockFoot({ hero: false, startShown: false, afterIntent: false })).toBe('conversation');
    expect(dockFoot({ hero: true, startShown: true, afterIntent: false })).toBe('hero');
  });
});

/* -------------------------------------------------------------------------- */
/* The page's structure (A5, A7, A25, A38).                                    */
/* -------------------------------------------------------------------------- */

let rows: ChatConversationSummary[] = [];
let details: Record<string, ChatConversation> = {};
let frame = { width: 1280, height: 800 };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const CONTEXT = {
  model: 'gpt-test',
  context_window: 128000,
  max_output_tokens: 4096,
  chars_per_token: 4,
  static_prompt_tokens: 900,
  history_tokens: 0,
  tools: [],
  text_streaming: { available: true },
  bounds: { max_tool_calls: 10, turn_timeout_s: 60, model_step_timeout_s: 30, default_stream_mode: 'steps' },
  starters: [],
};

const OLDER: ChatConversationSummary = {
  id: 'c-older',
  title: 'Brute force review',
  preview: 'answer',
  created_at: '2026-10-07T08:02:00Z',
  updated_at: '2026-10-07T08:02:00Z',
  message_count: 2,
};

function detailOf(row: ChatConversationSummary): ChatConversation {
  return {
    ...row,
    messages: [
      { id: `${row.id}-u`, role: 'user', content: `${row.title} question`, created_at: row.created_at },
      {
        id: `${row.id}-a`,
        role: 'assistant',
        content: `${row.title} answer`,
        created_at: row.updated_at,
        response: { answer: `${row.title} answer`, message_id: `${row.id}-a`, usage: null, steps: [] },
      },
    ],
  };
}

beforeEach(() => {
  rows = [];
  details = {};
  frame = { width: 1280, height: 800 };
  clearChatContextCache();
  clearChatStartersCache();
  window.localStorage.clear();
  window.location.hash = '#/chat';
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'workspace-chat-page') return DOMRect.fromRect(frame);
    return original.call(this);
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const path = url.split('?')[0];
      const params = new URLSearchParams(url.split('?')[1] ?? '');
      if (path === '/api/prefs/user') return json({});
      if (path === '/api/chat/context') return json(CONTEXT);
      if (path === '/api/chat/turns/active') return json([]);
      if (path === '/api/chat/starters') {
        const surface = params.get('surface');
        return json(surface === 'thread' ? makeInfo({ surface: 'thread', starters: [], catch_up: null }) : makeInfo({ surface: surface === 'case' ? 'case' : 'home' }));
      }
      if (path === '/api/chat/starters/events') return new Response(null, { status: 204 });
      if (path === '/api/chat/conversations' && method === 'GET') return json({ conversations: rows, total: rows.length, limit: 60 });
      const detail = /^\/api\/chat\/conversations\/([^/]+)$/.exec(path);
      if (detail && method === 'GET') {
        const found = details[decodeURIComponent(detail[1])];
        return found ? json(found) : json({ detail: 'Conversation not found' }, 404);
      }
      if (/^\/api\/chat\/conversations\/[^/]+\/read$/.test(path)) return new Response(null, { status: 204 });
      if (path === '/api/chat/stream') return new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'Content-Type': 'application/x-ndjson' } });
      throw new Error(`Unhandled request: ${method} ${url}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.location.hash = '';
});

function renderChat(props: { caseId?: string; opts?: NavOpts } = {}) {
  return render(
    <AnnouncerProvider>
      <TooltipProvider>
        <ConfirmProvider>
          <Chat {...props} />
        </ConfirmProvider>
      </TooltipProvider>
    </AnnouncerProvider>,
  );
}

const section = () => document.querySelector<HTMLElement>('[data-chat-conversation]')!;

async function layoutIs(layout: string) {
  await waitFor(() => expect(section()).toHaveAttribute('data-layout', layout));
}

/** The section's children by role: toolbar, region above, dock, region below. */
function regions() {
  const children = Array.from(section().children) as HTMLElement[];
  return {
    children,
    toolbar: children[0],
    above: children[1],
    dock: children[2],
    below: children[3],
  };
}

function expectFourChildren() {
  const { children, toolbar, above, dock, below } = regions();
  expect(children).toHaveLength(4);
  expect(toolbar).toHaveAttribute('data-testid', 'chat-thread-toolbar');
  expect(above).toHaveAttribute('data-region', 'above');
  expect(dock).toHaveAttribute('data-chat-dock');
  expect(below).toHaveAttribute('data-region', 'below');
}

describe('the conversation section (A5)', () => {
  it('hero: the spacer and the head above the dock, the trust line and the tiles below it', async () => {
    renderChat();
    await layoutIs('hero');
    expectFourChildren();
    const { above, dock, below } = regions();
    expect(within(above).getByTestId('chat-hero-spacer')).toBeInTheDocument();
    expect(within(above).getByTestId('chat-start-head')).toHaveAttribute('data-variant', 'hero');
    expect(within(dock).getByTestId('composer')).toBeInTheDocument();
    expect(within(below).getByTestId('chat-trust-line')).toHaveTextContent('Answers can be wrong. Check the evidence.');
    expect(within(below).getByTestId('chat-start-body')).toHaveAttribute('data-variant', 'hero');
    await waitFor(() => expect(within(below).getAllByTestId('starter-card').length).toBeGreaterThan(0));
    // The tiles are one named list in both layouts (A37).
    expect(within(below).getByRole('list', { name: 'Suggested questions' })).toBeInTheDocument();
  });

  it('docked: the lane holds the start above the dock, the trust line sits under it (A25)', async () => {
    frame = { width: 1280, height: 560 };
    renderChat();
    await layoutIs('docked');
    expectFourChildren();
    const { above, below } = regions();
    expect(within(above).getByTestId('chat-start')).toHaveAttribute('data-layout', 'docked');
    expect(within(above).queryByTestId('chat-trust-line')).toBeNull();
    expect(within(below).getByTestId('chat-trust-line').className.split(/\s+/)).toContain('pt-2');
    await waitFor(() => expect(within(above).getByRole('list', { name: 'Suggested questions' })).toBeInTheDocument());
  });

  it('conversation: the transcript above the dock and nothing below, no trust line (A25)', async () => {
    rows = [OLDER];
    details = { [OLDER.id]: detailOf(OLDER) };
    renderChat();
    await layoutIs('conversation');
    await screen.findByText('Brute force review answer');
    expectFourChildren();
    const { below } = regions();
    expect(below.childElementCount).toBe(0);
    expect(screen.queryByTestId('chat-trust-line')).toBeNull();
    expect(screen.queryByTestId('chat-hero-spacer')).toBeNull();
  });

  it('never shows a start layout between a thread\'s detail and the engine taking it (M1 (b))', async () => {
    rows = [OLDER];
    details = { [OLDER.id]: detailOf(OLDER) };
    const seen: string[] = [];
    const observer = new MutationObserver(() => {
      const layout = document.querySelector('[data-chat-conversation]')?.getAttribute('data-layout');
      if (layout && seen[seen.length - 1] !== layout) seen.push(layout);
    });
    observer.observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['data-layout'] });
    renderChat();
    await screen.findByText('Brute force review answer');
    observer.disconnect();
    expect(seen).not.toContain('hero');
    expect(seen).not.toContain('docked');
    expect(seen[seen.length - 1]).toBe('conversation');
  });

  it('keeps the dock the same node in the same place from the hero to a conversation (A6)', async () => {
    renderChat();
    await layoutIs('hero');
    const dock = regions().dock;
    const composer = screen.getByTestId('composer');
    act(() => composer.focus());
    // A starter sends: the transcript takes the region above.
    const card = await screen.findAllByTestId('starter-card');
    act(() => within(card[0]).getAllByRole('button')[0].click());
    await layoutIs('conversation');
    expect(regions().dock).toBe(dock);
    expect(Array.from(section().children).indexOf(dock)).toBe(2);
    expect(within(dock).getByTestId('composer')).toBe(composer);
  });

  it('case-scoped chat is never the hero and has no trust line (A4, A25)', async () => {
    renderChat({ caseId: 'case-0042' });
    await layoutIs('docked');
    expect(screen.queryByTestId('chat-hero-spacer')).toBeNull();
    expect(screen.queryByTestId('chat-trust-line')).toBeNull();
  });
});

describe('Conversation not found (A38)', () => {
  it.each([
    ['desktop', { width: 1280, height: 800 }],
    ['phone', { width: 390, height: 780 }],
  ])('shows the notice with Dismiss above the docked start on a %s, never the hero', async (_size, size) => {
    frame = size;
    renderChat({ opts: { conversationId: 'conversation-gone' } as NavOpts });
    await screen.findByText('Conversation not found');
    await layoutIs('docked');
    const { above } = regions();
    expect(within(above).getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    expect(within(above).getByTestId('chat-start')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-hero-spacer')).toBeNull();
  });
});

describe('the pre-selection frame on the page (A8)', () => {
  it('reads "Chat" with the regions and the dock hidden while the list loads', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.mocked(globalThis.fetch);
    const scripted = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).split('?')[0] === '/api/chat/conversations') await gate;
      return scripted(input, init);
    });
    renderChat();
    expect(section()).toHaveAttribute('data-layout', 'pending');
    expect(screen.getByTestId('thread-title-text')).toHaveTextContent('Chat');
    const { above, dock, below } = regions();
    for (const region of [above, dock]) expect(region.className.split(/\s+/)).toContain('invisible');
    // Nothing is drawn below the dock until the layout is known.
    expect(below.childElementCount).toBe(0);
    await act(async () => release());
    await layoutIs('hero');
    expect(regions().dock.className.split(/\s+/)).not.toContain('invisible');
  });
});

describe('the hero holds its composer still (A7, class contract)', () => {
  it('reserves the head\'s line slot and the tiles\' fixed height', async () => {
    renderChat();
    await layoutIs('hero');
    const line = screen.getByTestId('chat-start-line');
    expect(line.className).toMatch(/min-h-\[4\.5rem\]/);
    expect(line.className).toMatch(/@\[45rem\]:min-h-12/);
    expect(screen.getByTestId('chat-start-head').className).toMatch(/h-\[11rem\]/);
    const cards = await screen.findAllByTestId('starter-card');
    for (const card of cards) expect(card.querySelector('[data-tile="fixed"]')).not.toBeNull();
  });
});
