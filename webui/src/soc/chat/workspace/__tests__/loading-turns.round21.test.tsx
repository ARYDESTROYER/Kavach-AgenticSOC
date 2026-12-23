/**
 * The chat page's loading turns (Round 21, UIL L1 and 7.2; review findings X1 and X9).
 *
 * While the layout is still pending, the conversation is laid out but hidden, so the
 * restoring loader there is a static frame and the history rail keeps the page's one ring.
 * While the layout is pending or the start stack waits unseen for its cards, one visible
 * region over them holds the page's wait, so a phone (whose history is in a sheet) keeps a
 * ring, and the suggestions' frames continue the same wait: a fresh chat reads as one.
 */
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blocks = vi.hoisted(() => ({
  load: vi.fn(),
}));

vi.mock('@/soc/auth', () => {
  const auth = () => ({ username: 'analyst', hasPermission: () => true });
  return { useAuth: auth, useOptionalAuth: auth };
});
vi.mock('@/soc/chat/composer/Composer', async () => {
  const React = await import('react');
  const Composer = React.forwardRef(function ComposerDouble(_props: unknown, ref: React.Ref<{ focus: () => void; setText: () => void; savePrompt: () => void }>) {
    React.useImperativeHandle(ref, () => ({ focus: () => undefined, setText: () => undefined, savePrompt: () => undefined }));
    return React.createElement('textarea', { 'aria-label': 'Message', 'data-testid': 'composer' });
  });
  return { Composer };
});
vi.mock('@/soc/chat/composer/BudgetAlert', () => ({ BudgetAlert: () => null }));
vi.mock('@/soc/chat/shortcuts/ShortcutSheet', () => ({ ShortcutSheet: () => null }));
vi.mock('@/soc/chat/message/Message', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/chat/message/Message')>();
  return { ...actual, loadAnswerBlocks: blocks.load };
});

import type { ChatConversation, ChatConversationSummary, NavOpts } from '@/lib/types';
import { AnnouncerProvider } from '@/soc/components/announcer';
import { ConfirmProvider } from '@/soc/components/ConfirmDialog';
import { TooltipProvider } from '@/ui/tooltip';
import { clearChatContextCache } from '@/soc/chat/useChatContext';
import { clearChatStartersCache } from '@/soc/chat/starters/useChatStarters';
import { makeInfo } from '@/soc/chat/starters/__tests__/fixtures';
import Chat from '@/soc/pages/Chat';
import { markRouteStart, routeStartedAt } from '@/soc/components/PageSkeleton';
import { STARTERS_SKELETON_DELAY_MS } from '@/soc/chat/starters/useStartStack';

let rows: ChatConversationSummary[] = [];
let details: Record<string, ChatConversation> = {};
let frame = { width: 1280, height: 800 };
/** Hold the conversation list (and a thread's detail) open, as on a slow backend. */
let holdList = false;
let holdStarters = false;
/** Release the held list reads with the current rows. */
let releaseList: () => void = () => undefined;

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
  blocks.load.mockReset();
  blocks.load.mockReturnValue(new Promise(() => undefined));
  rows = [];
  details = {};
  frame = { width: 1280, height: 800 };
  holdList = false;
  holdStarters = false;
  releaseList = () => undefined;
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
      if (path === '/api/chat/starters' && holdStarters) return new Promise<Response>(() => undefined);
      if (path === '/api/chat/starters') {
        const surface = params.get('surface');
        return json(surface === 'thread' ? makeInfo({ surface: 'thread', starters: [], catch_up: null }) : makeInfo({ surface: surface === 'case' ? 'case' : 'home' }));
      }
      if (path === '/api/chat/starters/events') return new Response(null, { status: 204 });
      if (holdList && path.startsWith('/api/chat/conversations') && method === 'GET') {
        return new Promise<Response>((resolve) => {
          const previous = releaseList;
          releaseList = () => {
            previous();
            resolve(json({ conversations: rows, total: rows.length, limit: 60 }));
          };
        });
      }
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


const statuses = () => Array.from(document.querySelectorAll('[role="status"][data-loading-status]'));

describe('the chat page\'s loading turns (UIL)', () => {
  it('while the layout is pending, the hidden restoring loader is a frame and the rail holds the ring', async () => {
    holdList = true;
    markRouteStart('chat', { conversationId: OLDER.id });
    renderChat({ opts: { conversationId: OLDER.id } as NavOpts });
    await act(async () => {
      await Promise.resolve();
    });
    // The conversation's area is laid out but hidden; its restoring loader is a frame there.
    const hidden = document.querySelector('[data-region="above"].invisible');
    expect(hidden).not.toBeNull();
    const restoring = hidden!.querySelector('[data-loading-layout]');
    expect(restoring).toHaveAttribute('data-loading-presence', 'frame');
    expect(restoring).toHaveAttribute('aria-hidden', 'true');
    expect(within(hidden as HTMLElement).queryByRole('status')).toBeNull();
    // One ring a view, where a reader can see it.
    expect(statuses()).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Loading conversations' })).toBeInTheDocument();
  });

  it('on a phone, where the history is in a sheet, the unseen layout keeps a visible ring on the page\'s clock', async () => {
    frame = { width: 390, height: 844 };
    holdStarters = true;
    holdList = true;
    rows = [];
    markRouteStart('chat', { phone: true });
    renderChat({ opts: { newChat: true } as NavOpts });
    const unseen = await screen.findByTestId('chat-unseen-loading');
    // Visible over the unseen layout (`visible` inside the hidden region): the one ring, in
    // the route fallback's words.
    expect(unseen).toHaveClass('visible');
    expect(unseen.closest('[data-region="above"]')).not.toBeNull();
    expect(statuses()).toHaveLength(1);
    expect(within(unseen).getByRole('status', { name: 'Loading chat' })).toHaveAttribute('data-loading-continued', '');
    await act(async () => {
      releaseList();
      await new Promise((r) => setTimeout(r, 0));
    });
    // The start stack waits unseen for its cards: the same region names what it waits for.
    expect(within(screen.getByTestId('chat-unseen-loading')).getByRole('status', { name: 'Loading suggestions' })).toBeInTheDocument();
    expect(statuses()).toHaveLength(1);
    await act(async () => {
      await new Promise((r) => setTimeout(r, STARTERS_SKELETON_DELAY_MS + 50));
    });
    // The frames show and their region continues the same wait: no gap, no second hold.
    await screen.findByTestId('starter-skeletons', {}, { timeout: 2000 });
    expect(screen.queryByTestId('chat-unseen-loading')).toBeNull();
    const suggestions = screen.getByRole('status', { name: 'Loading suggestions' });
    expect(suggestions).toHaveAttribute('data-loading-continued', '');
    expect(statuses()).toHaveLength(1);
  });

  it('beside a loading rail the ring stays on the rail, then moves to the suggestions on the same wait', async () => {
    holdStarters = true;
    holdList = true;
    rows = [];
    markRouteStart('chat', { newChat: true });
    const start = routeStartedAt('chat');
    renderChat({ opts: { newChat: true } as NavOpts });
    // The rail reads the list and holds the page's wait meanwhile: the one ring.
    expect(await screen.findByRole('status', { name: 'Loading conversations' })).toBeInTheDocument();
    expect(statuses()).toHaveLength(1);
    expect(screen.getByTestId('chat-unseen-loading')).toHaveAttribute('data-loading-presence', 'frame');
    await act(async () => {
      releaseList();
      await new Promise((r) => setTimeout(r, STARTERS_SKELETON_DELAY_MS + 50));
    });
    await screen.findByTestId('starter-skeletons', {}, { timeout: 2000 });
    expect(screen.queryByTestId('chat-unseen-loading')).toBeNull();
    const suggestions = screen.getByRole('status', { name: 'Loading suggestions' });
    // The same wait the page opened: no second hold.
    expect(start).toBeTypeOf('number');
    expect(suggestions).toHaveAttribute('data-loading-continued', '');
    // The ring moved from the rail to the suggestions: still one.
    expect(statuses()).toHaveLength(1);
  });
});
