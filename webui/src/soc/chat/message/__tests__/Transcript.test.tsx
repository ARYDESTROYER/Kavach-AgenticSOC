/**
 * Transcript — `role="log"` with `aria-live="off"`, exchanges in order, the empty and
 * replace slots, scroll anchoring on send (user turn at the lane top with a 48 px peek),
 * Jump to latest when the reader is away from the bottom (and again after a jump, when
 * new content lands), sticking to the bottom while late content lands after a thread
 * opens, the requested-message highlight for 2 s (and dropping a request whose message
 * is gone), content-visibility on older exchanges without subgrid, focus handed to the
 * composer after a transcript action, and the turn announcer.
 *
 * Round 12 (SPEC D12, diagnosis/layout.md): one lane with two edges (three tracks, the
 * gutters are tracks, no side padding), the user turn spanning the lane so its bubble
 * sits on the right edge, the scroll lane as the containing block of every absolutely
 * positioned descendant (sr-only headings can never scroll the frame), and Jump to
 * latest whenever ANY content is hidden below the fold, outside the content (a pill over
 * a masked band).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AnnouncerProvider } from '@/soc/components/announcer';
import { TooltipProvider } from '@/ui/tooltip';
import type { ChatEngine, ChatTranscriptItem } from '../../useChatEngine';
import { BLOCK_PLACEMENT, CHAT_COL, CONTENT_COL, LANE_GRID, READING_COL, WIDE_COL } from '../lane';
import {
  ANCHOR_PEEK_PX,
  FOLLOW_THRESHOLD_PX,
  HIGHLIGHT_MS,
  JUMP_BAND_GUARD,
  JUMP_MASK,
  JUMP_SCROLL_PADDING,
  JUMP_ZONE_PADDING,
  JUMP_ZONE_PX,
  JUMP_THRESHOLD_PX,
  Transcript,
  groupExchanges,
  questionsInContext,
  scrollbarGutter,
  type TranscriptProps,
} from '../Transcript';
import { announcedLookupBound, progressAnnouncement, useTurnAnnouncer } from '../useTurnAnnouncer';
import { assistantItem, response, runningItem, stubEngine, userItem } from './fixtures';

type TestEngine = Pick<ChatEngine, 'items'> & ReturnType<typeof stubEngine>;

function engineWith(items: ChatTranscriptItem[], busy = false): TestEngine {
  return { ...stubEngine({ busy }), items };
}

function renderTranscript(props: Partial<TranscriptProps> & { engine: TestEngine }) {
  return render(
    <TooltipProvider>
      <Transcript {...props} />
    </TooltipProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // jsdom has no Element.scrollTo; drop the spy one test installs.
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
});

/** Controllable lane geometry (jsdom has no layout); `top` clamps like a browser. */
function laneMetrics(container: HTMLElement, initial = { top: 0, height: 2000, client: 500 }) {
  const lane = container.querySelector('[data-chat-scroll-lane]') as HTMLElement;
  const m = { ...initial };
  Object.defineProperty(lane, 'scrollTop', {
    configurable: true,
    get: () => m.top,
    set: (value: number) => {
      m.top = Math.max(0, Math.min(value, m.height - m.client));
    },
  });
  Object.defineProperty(lane, 'scrollHeight', { configurable: true, get: () => m.height });
  Object.defineProperty(lane, 'clientHeight', { configurable: true, get: () => m.client });
  return { lane, m };
}

/** A ResizeObserver whose notifications the test delivers. */
function captureResizeObservers() {
  const callbacks: Array<() => void> = [];
  class ManualResizeObserver {
    constructor(callback: () => void) {
      callbacks.push(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ManualResizeObserver);
  return () => act(() => callbacks.forEach((callback) => callback()));
}

function withText(item: ReturnType<typeof runningItem>, text: string) {
  return { ...item, live: { ...item.live!, text } };
}

describe('Transcript', () => {
  it('pairs each user turn with its answer', () => {
    const u1 = userItem('one');
    const a1 = assistantItem();
    const u2 = userItem('two');
    expect(groupExchanges([u1, a1, u2]).map((e) => [e.user?.content ?? null, e.assistant?.key ?? null])).toEqual([
      ['one', a1.key],
      ['two', null],
    ]);
  });

  it('names a clarify pick by the question it answered (what "Add to case" quotes)', () => {
    const clarify = (question: string, options: string[]) =>
      assistantItem({ response: response({ answer: question, clarify: { question, options, allow_custom: true }, steps: [] }) });
    const answer = () => assistantItem();
    const contexts = (items: ChatTranscriptItem[]) => questionsInContext(groupExchanges(items));
    // A pick, a second clarify answered by a pick (chained), "Ask again" of the pick
    // (found by the clarify that offered it), and words typed after a clarify (as asked:
    // they cannot be told from a new question).
    expect(
      contexts([
        userItem('Show me the trend'),
        clarify('Trend of what?', ['Alerts', 'Cases']),
        userItem('Cases', { origin: 'clarify' }),
        clarify('Over which period?', ['This month', 'This year']),
        userItem('This year', { origin: 'clarify' }),
        answer(),
        userItem('This year', { origin: 'clarify' }),
        answer(),
        userItem('How many are open?'),
        clarify('Open alerts or open cases?', ['Alerts', 'Cases']),
        userItem('Both, please'),
        answer(),
      ]),
    ).toEqual([
      'Show me the trend',
      'Show me the trend → Cases',
      'Show me the trend → Cases → This year',
      'Show me the trend → Cases → This year',
      'How many are open?',
      'Both, please',
    ]);
    // The clarified question is not on screen (an older page): the card's question names it.
    expect(contexts([clarify('Trend of what?', ['Alerts', 'Cases']), userItem('Alerts', { origin: 'clarify' }), answer()])).toEqual([
      null,
      'Trend of what? → Alerts',
    ]);
    // A clarify-origin turn with nothing that offered it is quoted as it is.
    expect(contexts([userItem('Alerts', { origin: 'clarify' }), answer()])).toEqual(['Alerts']);
  });

  it('is a log with its implicit live region turned off and renders the user content, never the raw prompt', () => {
    renderTranscript({
      engine: engineWith([userItem('Show failed logins', { prompt: 'Show failed​ logins' }), assistantItem()]),
    });
    const log = screen.getByRole('log', { name: 'Messages' });
    // role=log is implicitly polite; only the shell announcer may speak.
    expect(log).toHaveAttribute('aria-live', 'off');
    expect(screen.getByText('Show failed logins')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'You' })).toBeInTheDocument();
  });

  it('shows the empty slot without turns and the replace slot instead of turns', () => {
    const { rerender } = renderTranscript({ engine: engineWith([]), empty: <p>Start here</p> });
    expect(screen.getByText('Start here')).toBeInTheDocument();
    expect(screen.queryByRole('log')).toBeNull();
    rerender(
      <TooltipProvider>
        <Transcript engine={engineWith([userItem(), assistantItem()])} replace={<p>Restoring</p>} />
      </TooltipProvider>,
    );
    expect(screen.getByText('Restoring')).toBeInTheDocument();
    expect(screen.queryByRole('log')).toBeNull();
  });

  it('defers rendering of older exchanges but never the latest two', () => {
    const items: ChatTranscriptItem[] = [];
    for (let i = 0; i < 4; i += 1) items.push(userItem(`q${i}`), assistantItem());
    const { container } = renderTranscript({ engine: engineWith(items) });
    const exchanges = Array.from(container.querySelectorAll('[data-exchange]'));
    expect(exchanges).toHaveLength(4);
    expect(exchanges[0].className).toContain('[content-visibility:auto]');
    expect(exchanges[3].className).not.toContain('[content-visibility:auto]');
    // The latest two mark themselves, so their block cards lay out at once (Round 20 M1):
    // a card's first frame at its intrinsic size would move what follows it.
    expect(exchanges.map((el) => el.hasAttribute('data-exchange-recent'))).toEqual([false, false, true, true]);
  });

  it('lays out a requested older message, the turn before it and every later turn at once', () => {
    const items: ChatTranscriptItem[] = [];
    for (let i = 0; i < 6; i += 1) items.push(userItem(`q${i}`), assistantItem({ restored: true, messageId: `m${i}` }));
    const { container } = renderTranscript({ engine: engineWith(items), highlight: { messageId: 'm2', nonce: 1 } });
    const exchanges = Array.from(container.querySelectorAll('[data-exchange]'));
    // Deferred turns would render at their real height only as the scroll passed them,
    // moving the requested message under the reader (Round 20 M1 (c)).
    expect(exchanges.map((el) => el.hasAttribute('data-exchange-recent'))).toEqual([false, true, true, true, true, true]);
    expect(exchanges[0].className).toContain('[content-visibility:auto]');
    expect(exchanges[1].className).not.toContain('[content-visibility:auto]');
    // Layout containment turns a subgrid into a plain grid (CSS Grid 2), so every
    // exchange repeats the lane tracks instead of subgridding them.
    const tracks = 'grid-cols-[minmax(var(--chat-gutter,0px),1fr)_minmax(0,var(--chat-lane-max,100%))_minmax(var(--chat-gutter,0px),1fr)]';
    for (const exchange of exchanges) {
      expect(exchange.className).not.toContain('grid-cols-subgrid');
      expect(exchange.className).toContain(tracks);
    }
  });

  it('lays every turn on one lane with two edges (Round 12, SPEC D12)', () => {
    const { container } = renderTranscript({
      engine: engineWith([userItem('Show failed logins'), assistantItem({ response: response({ follow_ups: ['Which hosts?'] }) })]),
    });
    const lane = container.querySelector('[data-chat-scroll-lane]') as HTMLElement;
    const grid = lane.firstElementChild as HTMLElement;
    // The gutters are the grid's side tracks: no side padding on the content grid.
    // The bottom padding of a transcript with turns is the Jump to latest pill zone (T18).
    expect(grid.className).toBe(`${LANE_GRID} gap-y-6 py-6 ${JUMP_ZONE_PADDING}`);
    expect(grid.className).not.toMatch(/\bpx-/);
    // Round 20 (D2): the user turn is a row of the one column, so its right-aligned bubble
    // ends on the column's end edge.
    const userTurn = screen.getByText('Show failed logins').parentElement as HTMLElement;
    expect(userTurn.className).toContain(CHAT_COL);
    expect(userTurn).toHaveClass('justify-end');
    // The column is `--chat-col` wide on `--chat-align` (the Workspace: 48rem, centred; with
    // no host, 42rem on the start edge), and so are the follow-ups.
    expect(READING_COL).toBe(CHAT_COL);
    expect(CHAT_COL).toContain('max-w-[var(--chat-col,42rem)]');
    expect(CHAT_COL).toContain('[justify-self:var(--chat-align,start)]');
    // The Case Manager embed's column keeps its string byte for byte (D20).
    expect(CONTENT_COL).toBe('col-start-2 col-end-3 min-w-0 w-full max-w-[42rem] justify-self-start');
    const followUps = screen.getByRole('group', { name: 'Suggested follow-ups' });
    const row = screen.getByTestId('answer-suggestions');
    expect(row).toContainElement(followUps);
    expect(row.className).toContain(READING_COL);
  });

  it('makes the scroll lane the containing block of its sr-only headings (diagnosis (d))', () => {
    const { container } = renderTranscript({ engine: engineWith([userItem('q'), assistantItem()]) });
    const lane = container.querySelector('[data-chat-scroll-lane]') as HTMLElement;
    expect(lane).toHaveClass('relative', 'overflow-y-auto');
    // Every turn heading is inside the positioned lane, so it is clipped and scrolled by it.
    for (const heading of screen.getAllByRole('heading', { level: 3 })) {
      expect(heading).toHaveClass('sr-only');
      expect(lane.contains(heading)).toBe(true);
    }
  });

  it('centres the compact embed\'s Jump to latest on its one 48rem column', () => {
    const { container } = renderTranscript({ engine: engineWith([userItem('q'), assistantItem({ restored: true })]), compact: true });
    const { lane, m } = laneMetrics(container, { top: 500, height: 1000, client: 500 });
    fireEvent.wheel(lane);
    m.top = 100;
    fireEvent.scroll(lane);
    const bar = screen.getByTestId('jump-to-latest-bar');
    expect(bar).toHaveClass('px-1', '[scrollbar-gutter:stable_both-edges]');
    // The bar clips (for its gutter), so it leaves 6 px above and below the pill: the
    // focus ring (2 px + 2 px offset) and the shadow are never cut off (WCAG 2.4.7).
    expect(bar).toHaveClass('overflow-hidden', 'bottom-0', 'py-1.5');
    expect(bar).not.toHaveClass('bottom-1.5');
    const column = screen.getByRole('button', { name: 'Jump to latest' }).parentElement as HTMLElement;
    expect(column.className).toContain(CONTENT_COL);
    expect(column).toHaveClass('justify-center');
  });

  it('keeps the compact embed on its own 4 px inset and in one 48rem column (no host gutter)', () => {
    const { container } = renderTranscript({ engine: engineWith([userItem('Case question'), assistantItem()]), compact: true });
    const grid = (container.querySelector('[data-chat-scroll-lane]') as HTMLElement).firstElementChild as HTMLElement;
    expect(grid).toHaveClass('px-1', 'py-3');
    // Its composer is a 48rem column too, so the bubble ends where the composer ends.
    const userTurn = screen.getByText('Case question').parentElement as HTMLElement;
    expect(userTurn.className).toContain(CONTENT_COL);
  });

  it('anchors a new turn at the lane top with a 48 px peek of the previous one', () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, writable: true, value: scrollTo });
    const earlier = [userItem('earlier'), assistantItem({ restored: true })];
    const { rerender, container } = renderTranscript({ engine: engineWith(earlier) });
    const user = userItem('new question');
    const running = runningItem();
    // The new exchange sits 600 px into the lane content.
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.exchange === user.key) return DOMRect.fromRect({ x: 0, y: 600, width: 100, height: 50 });
      return original.call(this);
    });
    scrollTo.mockClear();
    rerender(
      <TooltipProvider>
        <Transcript engine={engineWith([...earlier, user, running], true)} />
      </TooltipProvider>,
    );
    expect(container.querySelector(`[data-exchange="${user.key}"]`)).not.toBeNull();
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 600 - ANCHOR_PEEK_PX }));
  });

  it('offers Jump to latest while the reader is away from the bottom', () => {
    const user = userItem('q');
    const running = runningItem();
    const { container, rerender } = renderTranscript({ engine: engineWith([user, running], true) });
    const lane = container.querySelector('[data-chat-scroll-lane]') as HTMLElement;
    Object.defineProperty(lane, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(lane, 'clientHeight', { configurable: true, value: 500 });
    lane.scrollTop = 100;
    fireEvent.scroll(lane);
    rerender(
      <TooltipProvider>
        <Transcript engine={engineWith([user, { ...running, live: { ...running.live!, text: 'more' } }], true)} />
      </TooltipProvider>,
    );
    const jump = screen.getByRole('button', { name: 'Jump to latest' });
    fireEvent.click(jump);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  });

  it('shows Jump to latest whenever content is hidden below the fold, not only past the follow threshold', () => {
    const deliverResize = captureResizeObservers();
    const { container } = renderTranscript({ engine: engineWith([userItem('q'), assistantItem({ restored: true })]) });
    const { lane, m } = laneMetrics(container, { top: 500, height: 1000, client: 500 });
    expect(JUMP_THRESHOLD_PX).toBeLessThan(FOLLOW_THRESHOLD_PX);
    // The reader takes over 40 px above the bottom: still "following" (≤ 72 px), but a
    // follow-up row is hidden, so the pill shows.
    fireEvent.wheel(lane);
    m.top = 460;
    fireEvent.scroll(lane);
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
    // Within 8 px of the bottom nothing meaningful is hidden: no pill.
    m.top = 495;
    fireEvent.scroll(lane);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
    // Growth below a reader who took over brings it back.
    m.height = 1100;
    deliverResize();
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
  });

  it('never offers Jump to latest on an empty transcript (a card above the composer squeezes the starters)', () => {
    const deliverResize = captureResizeObservers();
    const { container } = renderTranscript({ engine: engineWith([]), empty: <div style={{ height: 900 }}>Starters</div> });
    const { lane, m } = laneMetrics(container, { top: 0, height: 900, client: 400 });
    // The lane shrank below the empty state (the values card opened on a phone).
    deliverResize();
    m.top = 0;
    fireEvent.scroll(lane);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
    expect(lane).not.toHaveAttribute('data-jump-mask');
    expect(screen.queryByTestId('jump-band-guard')).toBeNull();
    // No turns: no pill zone either (the start stack keeps its own bottom spacing).
    expect(lane.firstElementChild).not.toHaveClass(JUMP_ZONE_PADDING);
  });

  it('puts Jump to latest outside the content: a centred pill over a masked band', () => {
    const { container } = renderTranscript({ engine: engineWith([userItem('q'), assistantItem({ restored: true })]) });
    const { lane, m } = laneMetrics(container, { top: 500, height: 1000, client: 500 });
    expect(lane.className).not.toContain('mask-image');
    // At the end, with no pill, the pill zone is already the bottom padding (review F12).
    expect(lane.firstElementChild).toHaveClass(JUMP_ZONE_PADDING);
    fireEvent.wheel(lane);
    m.top = 100;
    fireEvent.scroll(lane);
    const bar = screen.getByTestId('jump-to-latest-bar');
    // Centred on the lane's bottom edge, only the button takes pointer events, and no
    // page-coloured gradient is painted over the text any more.
    expect(bar).toHaveClass('pointer-events-none', 'absolute', 'inset-x-0', 'flex', 'justify-center');
    expect(bar.querySelector('[class*="bg-gradient"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toHaveClass('pointer-events-auto', 'rounded-full');
    // The lane fades its bottom band out while the pill shows, so the pill never sits
    // on a line of text.
    expect(lane).toHaveAttribute('data-jump-mask', 'true');
    for (const cls of JUMP_MASK.split(' ')) expect(lane).toHaveClass(cls);
    // It hides exactly the pill zone (28 px pill + 12 px above + 8 px below = 3rem, T18).
    expect(JUMP_ZONE_PX).toBe(48);
    expect(JUMP_MASK).toContain('transparent_3rem');
    // The fade never reaches the scrollbar: two solid strips, one scrollbar gutter wide
    // (`--chat-sbw`, measured on the lane), are added at the left and right edges.
    expect(JUMP_MASK).toContain('[mask-size:100%_100%,var(--chat-sbw,0px)_100%,var(--chat-sbw,0px)_100%]');
    expect(JUMP_MASK).toContain('[mask-position:0_0,0_0,100%_0]');
    expect(JUMP_MASK).toContain('[mask-repeat:no-repeat]');
    expect(JUMP_MASK).toContain('[-webkit-mask-size:100%_100%,var(--chat-sbw,0px)_100%,var(--chat-sbw,0px)_100%]');
    expect(lane.style.getPropertyValue('--chat-sbw')).toBe('0px');
    // Masking does not affect hit-testing: a transparent band inside the lane takes the
    // pointer over the faded strip, so an invisible link there cannot be clicked.
    const guard = screen.getByTestId('jump-band-guard');
    expect(lane.contains(guard)).toBe(true);
    expect(guard).toBe(lane.lastElementChild);
    expect(guard).toHaveAttribute('aria-hidden', 'true');
    for (const cls of JUMP_BAND_GUARD.split(' ')) expect(guard).toHaveClass(cls);
    expect(guard).toHaveClass('pointer-events-auto', 'sticky', 'bottom-0', 'h-12', '-mt-12');
    // The lane's bottom padding is the pill zone, so the last line can always scroll fully
    // clear of the pill (T18).
    const grid = lane.firstElementChild as HTMLElement;
    expect(grid).toHaveClass(JUMP_ZONE_PADDING);
    expect(guard).toBeEmptyDOMElement();
    // A keyboard focus that scrolls into view lands clear of the faded band.
    expect(lane).toHaveClass(JUMP_SCROLL_PADDING);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(lane).not.toHaveAttribute('data-jump-mask');
    expect(lane).not.toHaveClass(JUMP_SCROLL_PADDING);
    expect(screen.queryByTestId('jump-band-guard')).toBeNull();
    // The padding stays when the pill hides (review F12): the scroll height never shrinks
    // under a reader scrolling to the end, so the content never snaps back.
    expect(grid).toHaveClass(JUMP_ZONE_PADDING);
  });

  it('measures one scrollbar gutter for the mask (both gutters are reserved, so half the difference)', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 1112 });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 1092 });
    expect(scrollbarGutter(el)).toBe(10);
    // Overlay scrollbars (no gutter) and jsdom (no layout) give 0: no strips.
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 1112 });
    expect(scrollbarGutter(el)).toBe(0);
    expect(scrollbarGutter(document.createElement('div'))).toBe(0);
  });

  it('keeps model prose blocks (markdown, callout) at the prose measure inside the block column', async () => {
    const blocks = [
      { id: 'md', type: 'markdown', provenance: 'ai', text: 'A model-written paragraph.' },
      { id: 'note', type: 'callout', provenance: 'ai', tone: 'info', text: 'Keep an eye on 203.0.113.0/24.' },
      {
        id: 'tbl',
        type: 'table',
        title: 'Hosts',
        provenance: 'source',
        artifact_kind: 'table',
        allowed_views: ['table'],
        columns: [{ key: 'h', label: 'Host', type: 'text' }],
        rows: [['web-01']],
      },
    ];
    renderTranscript({ engine: engineWith([userItem('q'), assistantItem({ response: response({ blocks } as never) })]) });
    const root = await screen.findByTestId('answer-blocks', {}, { timeout: 15000 });
    const column = root.parentElement as HTMLElement;
    // Round 20 (D2, D3, D6): the block column spans the data lane and places each block:
    // the column's width on its start edge, no hang; a model-written paragraph at the prose
    // measure; a wide block by `--chat-wide-max`.
    // Round 20 D6: the block column is the `blocks` size container the panel padding reads,
    // 24px under the prose (the 8px ladder).
    expect(column.className).toBe(`${WIDE_COL} @container/blocks mt-6`);
    for (const cls of BLOCK_PLACEMENT.split(' ')) expect(column).toHaveClass(cls);
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-block-width=compact][data-block-type=markdown]]:max-w-[var(--chat-prose,38rem)]');
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-block-width=compact]]:max-w-[var(--chat-col,42rem)]');
    expect(BLOCK_PLACEMENT).not.toMatch(/-mx-\[/);
    // The variant's selector (`column > * > [data-block-type=…]`) reaches exactly the
    // prose blocks, and the framed table is not capped.
    const capped = Array.from(column.querySelectorAll(':scope > * > [data-block-type=markdown], :scope > * > [data-block-type=callout]'));
    expect(capped.map((el) => el.getAttribute('data-block-type'))).toEqual(['markdown', 'callout']);
    expect(column.querySelector(':scope > * > [data-block-type=table]')).not.toBeNull();
  });

  it('brings Jump to latest back after a jump when new content lands below the reader', () => {
    const onFocusComposer = vi.fn();
    const user = userItem('q');
    const running = runningItem();
    const { container, rerender } = renderTranscript({ engine: engineWith([user, running], true), onFocusComposer });
    const { lane, m } = laneMetrics(container);
    const update = (text: string) =>
      rerender(
        <TooltipProvider>
          <Transcript engine={engineWith([user, withText(running, text)], true)} onFocusComposer={onFocusComposer} />
        </TooltipProvider>,
      );

    // The reader scrolls away while the turn runs: Jump to latest appears.
    m.top = 100;
    fireEvent.scroll(lane);
    update('a');
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(m.top).toBe(1500);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
    // The button unmounted: focus goes to the composer, not <body>.
    expect(onFocusComposer).toHaveBeenCalledTimes(1);

    // After the jump the lane follows the running turn to the bottom...
    m.height = 2600;
    update('ab');
    expect(m.top).toBe(2100);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();

    // ...until the reader scrolls away again; then the button comes back.
    m.top = 400;
    fireEvent.scroll(lane);
    m.height = 3000;
    update('abc');
    expect(m.top).toBe(400);
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
  });

  it('keeps an opened thread at its latest turn while late content lands, until the reader takes over', () => {
    const deliverResize = captureResizeObservers();
    const { container } = renderTranscript({ engine: engineWith([userItem('q'), assistantItem({ restored: true })]) });
    const { lane, m } = laneMetrics(container, { top: 500, height: 1000, client: 500 });

    // The lazy answer blocks replace their placeholders: the lane re-pins to the bottom.
    m.height = 1400;
    deliverResize();
    expect(m.top).toBe(900);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();

    // The reader takes over and scrolls up: later growth no longer moves the lane, and
    // Jump to latest says there is more below.
    fireEvent.wheel(lane);
    m.top = 200;
    fireEvent.scroll(lane);
    m.height = 1800;
    deliverResize();
    expect(m.top).toBe(200);
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeInTheDocument();
  });

  it('hands focus to the composer after a transcript action that sends', async () => {
    const user = userEvent.setup();
    const onFocusComposer = vi.fn();
    const engine = engineWith([userItem('q'), assistantItem({ response: response({ follow_ups: ['Show the top hosts'] }) })]);
    renderTranscript({ engine, onFocusComposer });
    fireEvent.click(screen.getByRole('button', { name: 'Show the top hosts' }));
    expect(engine.send).toHaveBeenCalledWith('Show the top hosts', { origin: 'follow_up' });
    expect(onFocusComposer).toHaveBeenCalledTimes(1);
    // Nothing sent (busy, blocked): focus is left alone. Ask again lives in ⋯ (T10).
    (engine.askAgain as ReturnType<typeof vi.fn>).mockReturnValueOnce(false);
    await user.click(screen.getByTestId('answer-more-actions'));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Ask again' }));
    expect(engine.askAgain).toHaveBeenCalledTimes(1);
    expect(onFocusComposer).toHaveBeenCalledTimes(1);
  });

  it('drops a requested message that is not in the restored thread and opens at the latest turn', () => {
    const onHighlightDone = vi.fn();
    const items = [userItem('q'), assistantItem({ restored: true, messageId: 'm-present' })];
    const { container, rerender } = renderTranscript({
      engine: engineWith(items),
      highlight: { messageId: 'm-gone', nonce: 1 },
      highlightReady: false,
      onHighlightDone,
    });
    const { m } = laneMetrics(container, { top: 0, height: 1200, client: 500 });
    // Still restoring: keep waiting.
    expect(onHighlightDone).not.toHaveBeenCalled();
    rerender(
      <TooltipProvider>
        <Transcript engine={engineWith(items)} highlight={{ messageId: 'm-gone', nonce: 1 }} highlightReady onHighlightDone={onHighlightDone} />
      </TooltipProvider>,
    );
    expect(onHighlightDone).toHaveBeenCalledTimes(1);
    expect(m.top).toBe(700);
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull();
  });

  it('highlights a requested message for 2 s, then reports it done', () => {
    vi.useFakeTimers();
    const onHighlightDone = vi.fn();
    const answer = assistantItem({ restored: true, messageId: 'm-target' });
    renderTranscript({
      engine: engineWith([userItem('q'), answer]),
      highlight: { messageId: 'm-target', nonce: 1 },
      onHighlightDone,
    });
    expect(document.querySelector('[data-highlighted="true"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_MS);
    });
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull();
    expect(onHighlightDone).toHaveBeenCalledTimes(1);
  });
});

function AnnouncerHarness({ engine }: { engine: Pick<ChatEngine, 'items' | 'running'> }) {
  useTurnAnnouncer(engine, 10);
  return null;
}

describe('useTurnAnnouncer', () => {
  it('announces Working, throttled progress and Answer ready through the shell region', () => {
    vi.useFakeTimers();
    const user = userItem('q');
    const running = runningItem({
      steps: [{ index: 1, ordinal: 1, kind: 'tool', tool: 'search_logs', label: 'Searched logs', params: {}, group: null, status: 'ok', result: null, startedAt: 0 }],
    });
    const region = () => document.body.textContent ?? '';
    const { rerender } = render(
      <AnnouncerProvider>
        <AnnouncerHarness engine={{ items: [user, running], running }} />
      </AnnouncerProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(region()).toContain('Working');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(region()).toContain('Searched logs, 1 of up to 10 lookups');
    const done = { ...running, status: 'done' as const, live: null, response: assistantItem().response };
    rerender(
      <AnnouncerProvider>
        <AnnouncerHarness engine={{ items: [user, done], running: null }} />
      </AnnouncerProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(region()).toContain('Answer ready');
  });
});

describe('useTurnAnnouncer lookup limits (Round 12 D1)', () => {
  it('names a lookup limit only in bounded mode, and never a count past it', () => {
    expect(announcedLookupBound({ limits_mode: 'unlimited', bounds: { max_tool_calls: 10 } })).toBeNull();
    expect(announcedLookupBound({ bounds: { max_tool_calls: 10 } })).toBeNull();
    expect(announcedLookupBound(null)).toBeNull();
    expect(announcedLookupBound({ limits_mode: 'bounded', bounds: { max_tool_calls: 10 } })).toBe(10);
    expect(progressAnnouncement('Searched logs', 11, null)).toBe('Searched logs, 11 lookups');
    expect(progressAnnouncement('Searched logs', 1, null)).toBe('Searched logs, 1 lookup');
    expect(progressAnnouncement('Searched logs', 3, 10)).toBe('Searched logs, 3 of up to 10 lookups');
    expect(progressAnnouncement('Searched logs', 11, 10)).toBe('Searched logs, 11 lookups');
  });

  it('says "11 lookups" in unlimited mode, though the backend still reports a bound', () => {
    vi.useFakeTimers();
    const user = userItem('q');
    const steps = Array.from({ length: 11 }, (_, i) => ({
      index: i + 1, ordinal: i + 1, kind: 'tool' as const, tool: 'search_logs', label: 'Searched logs',
      params: {}, group: null, status: 'ok' as const, result: null, startedAt: 0,
    }));
    const running = runningItem({ steps });
    function Unlimited({ engine }: { engine: Pick<ChatEngine, 'items' | 'running'> }) {
      useTurnAnnouncer(engine, announcedLookupBound({ limits_mode: 'unlimited', bounds: { max_tool_calls: 10 } }));
      return null;
    }
    render(
      <AnnouncerProvider>
        <Unlimited engine={{ items: [user, running], running }} />
      </AnnouncerProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(2200);
    });
    const region = document.body.textContent ?? '';
    expect(region).toContain('Searched logs, 11 lookups');
    expect(region).not.toContain('of up to');
  });
});
