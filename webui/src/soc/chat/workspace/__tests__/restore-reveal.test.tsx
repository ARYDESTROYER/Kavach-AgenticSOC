/**
 * The restore reveal and the blocks preload (Round 20 CHATUI D8 (d) and (f); acceptance
 * A9 and A10).
 *
 * A restored conversation stays under the "Restoring conversation" loader until its
 * blocks chunk has settled (and the transcript has scrolled to its end in the same pass),
 * never longer than 1,000ms, so it appears once, in place; a restore failure shows at
 * once. The blocks chunk is requested at idle when the list holds a conversation or a
 * thread restores, and never on a new chat with no history (a phone on a slow link
 * fetches nothing it does not need).
 */
import { act, render, screen, waitFor } from '@testing-library/react';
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
import { REVEAL_CEILING_MS } from '../ChatWorkspace';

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
  blocks.load.mockReset();
  blocks.load.mockReturnValue(new Promise(() => undefined));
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

const reveal = () => screen.queryByTestId('restore-reveal');

describe('the restore reveal (A9)', () => {
  it('keeps a restored conversation under the loader until the blocks chunk settles', async () => {
    let settle!: () => void;
    blocks.load.mockReturnValue(
      new Promise<void>((resolve) => {
        settle = resolve;
      }),
    );
    rows = [OLDER];
    details = { [OLDER.id]: detailOf(OLDER) };
    renderChat();
    const answer = await screen.findByText('Brute force review answer');
    expect(reveal()).not.toBeNull();
    expect(reveal()).toHaveTextContent('Restoring conversation');
    // The transcript is laid out (and scrolled) under the loader, unseen.
    expect(answer.closest('.invisible')).not.toBeNull();
    await act(async () => settle());
    await waitFor(() => expect(reveal()).toBeNull());
    expect(answer.closest('.invisible')).toBeNull();
  });

  it('reveals at the ceiling when the chunk never settles', async () => {
    rows = [OLDER];
    details = { [OLDER.id]: detailOf(OLDER) };
    renderChat();
    await screen.findByText('Brute force review answer');
    expect(reveal()).not.toBeNull();
    const shown = Date.now();
    await waitFor(() => expect(reveal()).toBeNull(), { timeout: REVEAL_CEILING_MS + 800 });
    expect(Date.now() - shown).toBeLessThan(REVEAL_CEILING_MS + 800);
  });

  it('shows a restore failure at once, never under the loader', async () => {
    rows = [OLDER];
    details = {};
    const fetchMock = vi.mocked(globalThis.fetch);
    const scripted = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).split('?')[0] === `/api/chat/conversations/${OLDER.id}`) {
        return json({ detail: 'Conversation storage failed.' }, 500);
      }
      return scripted(input, init);
    });
    renderChat();
    expect(await screen.findByText('Could not restore this conversation')).toBeInTheDocument();
    expect(screen.queryByText('Restoring conversation')).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(reveal()).toBeNull();
  });

  it('never gates a new chat', async () => {
    renderChat();
    await waitFor(() => expect(document.querySelector('[data-chat-conversation]')).toHaveAttribute('data-layout', 'hero'));
    expect(reveal()).toBeNull();
  });
});

describe('the blocks preload (A10)', () => {
  it('is not requested on a new chat with no history', async () => {
    renderChat();
    await waitFor(() => expect(document.querySelector('[data-chat-conversation]')).toHaveAttribute('data-layout', 'hero'));
    // Past the idle fallback (200ms).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(blocks.load).not.toHaveBeenCalled();
  });

  it('is requested at idle when the list holds a conversation', async () => {
    rows = [OLDER];
    details = { [OLDER.id]: detailOf(OLDER) };
    renderChat({ opts: { newChat: true } as NavOpts });
    await waitFor(() => expect(blocks.load).toHaveBeenCalled());
  });
});
