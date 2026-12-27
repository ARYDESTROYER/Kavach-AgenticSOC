/**
 * Transcript — the conversation lane (chat revamp SPEC §10.3 scrolling, §10.7
 * highlight, §10.9 accessibility and performance).
 *
 *  - `role="log"` with an explicit `aria-live="off"`: the log role is implicitly
 *    polite, which would read every streamed delta and run-log row on top of the shell
 *    announcer. New content is announced once through the shell announcer (see
 *    `useTurnAnnouncer`), never by a chat-local live region.
 *  - Focus never jumps on new content. A transcript action that sends (follow-up,
 *    Continue, Ask again, Retry) or Jump to latest hands focus to the composer through
 *    `onFocusComposer`, because the control that was activated usually unmounts.
 *  - On send, the new user turn is scrolled to the lane top with a 48 px peek of the
 *    previous turn. While the answer grows the lane follows the latest content only if
 *    the reader is within 72 px of the bottom, and only until the turn's top reaches
 *    the lane top. A fresh exchange gets a min-height of the lane so the anchor works
 *    even before the answer is long.
 *  - "Jump to latest" shows whenever any content is hidden below the fold (more than
 *    8 px, Round 12), never only past the 72 px follow threshold. It sits OUTSIDE the
 *    content: a round pill centred on the lane's bottom edge over a band the lane fades
 *    out (a scroll-edge mask, applied only while the pill shows), so it never covers a
 *    line of text, a chip or a row. The mask spares the scrollbar gutters (the thumb and
 *    arrows stay visible), and a transparent sticky band over the faded strip takes the
 *    pointer, so nothing that cannot be seen there can be clicked or hovered; wheel and
 *    touch scrolling over it still move the lane (it is inside the lane).
 *  - The scroll lane is the containing block of everything inside it (`relative`), so an
 *    absolutely positioned descendant (each turn's sr-only heading, a chart overlay) is
 *    clipped and scrolled by the lane and can never give the chat frame a scroll height
 *    (diagnosis/layout.md (d)).
 *  - Without an anchor (a thread just opened, or after Jump to latest) the lane sticks
 *    to the bottom while a turn runs or late content lands (the lazy answer blocks
 *    replacing their placeholders), until the reader scrolls, points or focuses inside
 *    the lane. Content growth is observed (ResizeObserver), not only transcript
 *    updates, so Jump to latest comes back whenever new content lands below a reader
 *    who scrolled away.
 *  - Reduced motion: no smooth scrolling.
 *  - Off-screen exchanges use `content-visibility: auto` (the latest two never do);
 *    every exchange repeats the lane tracks instead of subgridding (see `lane.ts`).
 *  - A requested message (deep link or search hit) is scrolled to and highlighted for
 *    2 s. A request whose message is not in the restored thread (a stale link) is
 *    reported done and the thread opens at its latest turn; the host first pages older
 *    messages in when the conversation has some (`earlier`). If that read fails, the
 *    host holds the request (not ready) and the lane shows the error and its Retry at
 *    the top instead of the latest turn; Retry resumes the read. A message more than two
 *    screens away is jumped to (a smooth scroll over turns that have not rendered yet
 *    lands short) and re-aligned while the turns above it render at their real height.
 *  - Round 20 (CHATUI D2, D8 (d), 6.5): every row sits in the one centred column
 *    (`CHAT_COL`: the Workspace's 48rem, the embed's 42rem on its start edge), the
 *    question bubble's right edge on the column's end edge; "Jump to latest" is a 32px
 *    pill centred on the column, 12px above the dock, and the lane fades over 40px above
 *    it; a restored conversation stays under the "Restoring conversation" loader
 *    (`revealing`, the host's reveal gate) until it is scrolled to its end and its blocks
 *    chunk has settled, at most 1,000ms, so it appears once, in place.
 *  - Older messages (Round 12, `earlier`): a long conversation opens on its newest
 *    messages with a quiet "Show earlier messages" control above the first turn. A page
 *    loaded there goes ABOVE the reader without moving what they are reading: the first
 *    message on screen is measured before the load and the lane is scrolled by exactly
 *    how far it moved once the page is in. A prepend is never mistaken for another
 *    thread (which would jump to the latest turn).
 */
import * as React from 'react';
import { ArrowDown, ChevronUp, RotateCcw } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { usePrefersReducedMotion } from '@/soc/hooks/usePrefersReducedMotion';
import type { ChatAssistantItem, ChatEngine, ChatTranscriptItem, ChatUserItem } from '../useChatEngine';
import { LoadingGlyph, LoadingState } from '@/design-system/loading';
import type { PageId } from '@/soc/nav';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';
import { CHAT_COL, CONTENT_COL, LANE_EXCHANGE, LANE_GRID, LANE_SUBGRID } from './lane';
import { Message, type MessageEngine, type MessageReportBinding } from './Message';
import { answerRecencies } from './answer-recency';
import { LateContentContext } from './late-content';
import { UserTurn } from './UserTurn';

/** Distance from the bottom that still counts as "following the latest" (SPEC §10.3). */
export const FOLLOW_THRESHOLD_PX = 72;
/**
 * Content hidden below the fold beyond this shows "Jump to latest" (Round 12: a whole
 * follow-up row used to hide under the 72 px follow threshold with no affordance).
 */
export const JUMP_THRESHOLD_PX = 8;
/** How much of the previous turn stays visible above an anchored user turn. */
export const ANCHOR_PEEK_PX = 48;
/** How long a requested message stays highlighted. */
export const HIGHLIGHT_MS = 2000;

/**
 * The "Jump to latest" pill zone (Round 13, SPEC-chat T18; Round 20 6.5): the 32 px pill,
 * 12 px below it and 4 px above it, 48 px in all. The lane's bottom padding is this zone WHENEVER the
 * transcript has turns, not only while the pill shows: the last line can always scroll
 * fully clear of the pill, and the pill hiding (at 8 px from the end) never changes the
 * scroll height, so the content never snaps back against the reader's scroll. While the
 * pill shows, the scroll-edge mask hides exactly this zone (no visible text under it).
 */
export const JUMP_ZONE_PX = 48;
/** The lane's bottom padding while the pill shows (= {@link JUMP_ZONE_PX}). Literal for Tailwind. */
export const JUMP_ZONE_PADDING = 'pb-12';

/**
 * The lane's scroll-edge mask while "Jump to latest" shows: the bottom 3rem (the pill
 * zone) is faded out completely and the content comes back over the next 0.5rem, so the
 * pill sits on empty canvas, never on a line of text (Apple scroll-edge effect). It takes
 * the lane's own colour whatever the host's background is.
 *
 * The fade never reaches the scrollbar: two solid strips, each as wide as one scrollbar
 * gutter (`--chat-sbw`, measured on the lane: `scrollbar-gutter: stable both-edges`
 * reserves one on each side), are added over the fade at the left and right edges, so
 * the thumb and the arrows stay fully visible. (A `padding-box` mask clip does not do
 * it: Chromium paints a scroller's padding-box mask under its scrollbar too.) Literal
 * strings so Tailwind's compiler sees them.
 */
export const JUMP_MASK = [
  // Round 20 (6.10): the content comes back over 40px (2.5rem) above the pill zone, so
  // the composer reads as the one floating object without a second shadow.
  '[-webkit-mask-image:linear-gradient(to_top,transparent_0,transparent_3rem,#000_5.5rem),linear-gradient(#000,#000),linear-gradient(#000,#000)]',
  '[mask-image:linear-gradient(to_top,transparent_0,transparent_3rem,#000_5.5rem),linear-gradient(#000,#000),linear-gradient(#000,#000)]',
  '[-webkit-mask-size:100%_100%,var(--chat-sbw,0px)_100%,var(--chat-sbw,0px)_100%]',
  '[mask-size:100%_100%,var(--chat-sbw,0px)_100%,var(--chat-sbw,0px)_100%]',
  '[-webkit-mask-position:0_0,0_0,100%_0]',
  '[mask-position:0_0,0_0,100%_0]',
  '[-webkit-mask-repeat:no-repeat]',
  '[mask-repeat:no-repeat]',
].join(' ');
/** One scrollbar gutter's width on the lane (`--chat-sbw`): both gutters ÷ 2. */
export function scrollbarGutter(el: HTMLElement): number {
  const both = el.offsetWidth - el.clientWidth;
  return Number.isFinite(both) && both > 0 ? both / 2 : 0;
}
/**
 * The pointer guard over the faded band (3rem, the fully transparent pill zone): masking
 * does not affect hit-testing, so without it an invisible link or chart beside the pill
 * would still take clicks and hovers. Sticky inside the lane, so it stays on the lane's
 * bottom edge, never covers the scrollbar, and wheel or touch over it still scrolls.
 */
export const JUMP_BAND_GUARD = 'pointer-events-auto sticky bottom-0 z-10 -mt-12 h-12';
/** Focus scrolled into view clears the masked band (5.5rem: the band and its 40px fade). */
export const JUMP_SCROLL_PADDING = 'scroll-pb-[5.5rem]';

/** The round "Jump to latest" pill (a solid control; only it takes pointer events). */
function jumpButton(onClick: () => void) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="pointer-events-auto h-8 origin-bottom gap-1.5 rounded-full border-border bg-card px-3 text-xs font-medium shadow-menu motion-safe:animate-scale-in [&_svg]:size-3.5"
      onClick={onClick}
    >
      <ArrowDown aria-hidden />
      Jump to latest
    </Button>
  );
}

interface Exchange {
  key: string;
  user: ChatUserItem | null;
  assistant: ChatAssistantItem | null;
}

/** Pair each user turn with the answer that follows it. */
export function groupExchanges(items: readonly ChatTranscriptItem[]): Exchange[] {
  const out: Exchange[] = [];
  for (const item of items) {
    if (item.kind === 'user') {
      out.push({ key: item.key, user: item, assistant: null });
      continue;
    }
    const last = out[out.length - 1];
    if (last && !last.assistant) last.assistant = item;
    else out.push({ key: item.key, user: null, assistant: item });
  }
  return out;
}

/** Joins a clarified question and the option the analyst picked ("Show me the trend → Cases"). */
export const CLARIFY_PICK_JOINER = ' → ';

const optionKey = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * For each exchange, its question as a reader outside the chat needs it ("Add to case"
 * quotes it in the case thread). A clarify pick (`origin: "clarify"`) sends only the
 * option's label ("Cases"), so its question is the question that was clarified plus the
 * pick: "Show me the trend → Cases" (chained when a pick answered a second clarify),
 * or the clarify card's own question plus the pick when the clarified question is not
 * on screen (an older page not loaded). The exchange that offered the pick is the
 * nearest earlier one whose clarify lists it, else the one just before. Any other
 * question, including words the analyst typed after "Something else…" (which cannot be
 * told from a new question), is quoted as asked. `null` for an exchange without a
 * question.
 *
 * Display only: a step question from the run log still quotes the question exactly as
 * it was sent (`question`), because the model and the Demo planner find that answer by
 * matching the quote against the conversation.
 */
export function questionsInContext(exchanges: readonly Exchange[]): Array<string | null> {
  const out: Array<string | null> = [];
  exchanges.forEach((exchange, index) => {
    const own = exchange.user?.content ?? null;
    if (!own || !own.trim() || exchange.user?.origin !== 'clarify') {
      out.push(own);
      return;
    }
    const pick = optionKey(own);
    let source = -1;
    for (let j = index - 1; j >= 0; j -= 1) {
      const options = exchanges[j].assistant?.response?.clarify?.options ?? [];
      if (options.some((option) => optionKey(option) === pick)) {
        source = j;
        break;
      }
    }
    if (source < 0 && index > 0 && exchanges[index - 1].assistant?.response?.clarify) source = index - 1;
    if (source < 0) {
      out.push(own);
      return;
    }
    const asked = out[source];
    const context = asked && asked.trim() ? asked : (exchanges[source].assistant?.response?.clarify?.question ?? '');
    out.push(context.trim() ? `${context.trim()}${CLARIFY_PICK_JOINER}${own.trim()}` : own);
  });
  return out;
}

export interface TranscriptHighlight {
  messageId: string;
  /** Changes on every request so the same message can be highlighted again. */
  nonce: number;
}

/** Older messages of a long saved conversation (Round 12 paging; Workspace only). */
export interface TranscriptEarlier {
  /** Older messages not on screen yet (0: the conversation is shown from its start). */
  remaining: number;
  loading: boolean;
  /** Why the last load failed (a Retry follows it, unless `errorKind` is `missing`). */
  error: string | null;
  /**
   * `missing` (404: the messages are gone, usually a conversation deleted elsewhere):
   * a Retry would repeat the same read, so the control offers `onReopen` instead.
   */
  errorKind?: 'failed' | 'missing' | null;
  /** Re-read the conversation from the server (fresh cursor, or its "not found" state). */
  onReopen?: () => void;
  /** At least one older page was loaded: the start of the conversation is marked. */
  loadedAny: boolean;
  /** Load the previous page. */
  onLoad: () => void;
}

/** "150 more" for the control (grouped digits). */
export function earlierCountLabel(remaining: number): string {
  return `${Math.max(0, Math.round(remaining)).toLocaleString('en-US')} more`;
}

/**
 * The quiet control above the first turn: "Show earlier messages", its loading state,
 * an error with Retry (or, when the messages are gone, "Reopen conversation"), and once
 * everything is shown, "Start of the conversation". One
 * button element stays mounted through loading (never `disabled`, which would drop its
 * focus); when the last page arrives and it goes away, focus moves to the start marker.
 */
function EarlierMessagesControl({ earlier, onLoad }: { earlier: TranscriptEarlier; onLoad: () => void }) {
  const focusedRef = React.useRef(false);
  const startRef = React.useRef<HTMLParagraphElement>(null);
  const done = earlier.remaining <= 0;
  React.useEffect(() => {
    if (!done || !focusedRef.current) return;
    focusedRef.current = false;
    // Never scroll for it: the reader stays where the last page put them.
    startRef.current?.focus({ preventScroll: true });
  }, [done]);

  if (done) {
    return earlier.loadedAny ? (
      <p
        ref={startRef}
        tabIndex={-1}
        className="py-1 text-center text-xs text-muted-foreground outline-none"
        data-testid="chat-conversation-start"
      >
        Start of the conversation
      </p>
    ) : null;
  }
  const more = earlierCountLabel(earlier.remaining);
  // Gone (404): the same read would fail again. The one button offers to re-read the
  // conversation instead (a fresh cursor, or its "could not restore" state when it was
  // deleted elsewhere), never a Retry. It stays the same element, so focus stays on it.
  const missing = earlier.errorKind === 'missing' && !earlier.loading;
  if (missing && !earlier.onReopen) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 py-1 text-xs text-muted-foreground" data-testid="chat-earlier-messages">
        <span role="alert" className="text-foreground">
          {earlier.error}
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 py-1 text-xs text-muted-foreground" data-testid="chat-earlier-messages">
      {earlier.error ? (
        <span role="alert" className="text-foreground">
          {earlier.error}
        </span>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant={earlier.error ? 'outline' : 'ghost'}
        className="h-7 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
        // "Retry" alone would not say what it retries once the alert has been read.
        aria-label={earlier.error && !earlier.loading && !missing ? 'Retry loading earlier messages' : undefined}
        aria-disabled={earlier.loading || undefined}
        aria-busy={earlier.loading || undefined}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
        }}
        onClick={() => {
          if (earlier.loading) return;
          if (missing) earlier.onReopen?.();
          else onLoad();
        }}
      >
        {/* A waiting button keeps its action label; the glyph takes the icon's place
            (Round 21, UIL L7). */}
        {earlier.loading ? (
          <LoadingGlyph size="xs" />
        ) : earlier.error ? (
          <RotateCcw aria-hidden />
        ) : (
          <ChevronUp aria-hidden />
        )}
        {missing ? 'Reopen conversation' : earlier.error ? 'Retry' : 'Show earlier messages'}
        {/* Full muted foreground: the count is 12 px text and must meet AA (4.5:1) in
            both themes, so it is never dimmed further. */}
        {!earlier.loading && !earlier.error ? <span className="text-muted-foreground">· {more}</span> : null}
      </Button>
    </div>
  );
}

export interface TranscriptProps {
  engine: Pick<ChatEngine, 'items'> & MessageEngine;
  /** Accessible name of the log. */
  label?: string;
  compact?: boolean;
  /** Rendered in the lane when there is no turn yet (and nothing is restoring). */
  empty?: React.ReactNode;
  /** Rendered above the turns (retention note, unavailable notice, restore state). */
  header?: React.ReactNode;
  /**
   * Older messages of a long saved conversation: "Show earlier messages" above the
   * first turn (Round 12). Loading a page keeps the reader's position.
   */
  earlier?: TranscriptEarlier | null;
  /** Replace the turns entirely (restoring / restore error). */
  replace?: React.ReactNode;
  highlight?: TranscriptHighlight | null;
  /**
   * The highlight's conversation has finished restoring into this transcript: a request
   * whose message is still not rendered is then dropped (default true).
   */
  highlightReady?: boolean;
  onHighlightDone?: () => void;
  /** Move focus to the composer (after a transcript action that sends, or a jump). */
  onFocusComposer?: () => void;
  /** Report state for one assistant message (Workspace only). */
  reportFor?: (item: ChatAssistantItem) => MessageReportBinding | null;
  onSavePrompt?: (item: ChatUserItem) => void;
  /**
   * Round 20 (D8 (d)): a restored conversation is being revealed. The transcript is laid
   * out and scrolled to its end beneath the "Restoring conversation" loader, unseen, so it
   * appears once, in place.
   */
  revealing?: boolean;
  /** The page whose wait the restoring loader joins (`chat`, or `case_manager` in a case). */
  restoringPage?: PageId;
  className?: string;
}

/**
 * The loader a restored conversation stays under until it is revealed (D8 (d)). It is the
 * primary region of its page's wait (Round 21, UIL L1): `chat`, or `case_manager` in a
 * case's chat. While the transcript is laid out but hidden (`hidden`, the pending layout)
 * it is a static frame that never joins the wait, so the ring stays where a reader can see
 * it (the history rail) instead of in a region nobody sees.
 */
export function RestoringLoader({ page = 'chat', hidden = false }: { page?: PageId; hidden?: boolean }) {
  if (hidden) return <LoadingState presence="frame" label="Restoring conversation" layout="panel" />;
  return <RegionLoadingState page={page} primary label="Restoring conversation" layout="panel" />;
}

function scrollToTop(el: HTMLElement, top: number, smooth: boolean) {
  const target = Math.max(0, top);
  if (typeof el.scrollTo === 'function') el.scrollTo({ top: target, behavior: smooth ? 'smooth' : 'auto' });
  else el.scrollTop = target;
}

/** How long the scroll events of one programmatic smooth scroll are treated as ours. */
const AUTO_SCROLL_MS = 1000;

/** `el`'s offset from the top of the scroll container's content. */
function offsetWithin(container: HTMLElement, el: HTMLElement): number {
  return el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
}

function distanceFromBottom(el: HTMLElement): number {
  return el.scrollHeight - el.scrollTop - el.clientHeight;
}

export function Transcript({
  engine,
  label = 'Messages',
  compact = false,
  empty,
  header,
  earlier = null,
  replace,
  highlight = null,
  highlightReady = true,
  onHighlightDone,
  onFocusComposer,
  reportFor,
  onSavePrompt,
  revealing = false,
  restoringPage = 'chat',
  className,
}: TranscriptProps) {
  const reduceMotion = usePrefersReducedMotion();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  /** The reader is within 72 px of the bottom (only the reader's own scrolls change it). */
  const followRef = React.useRef(true);
  /** Keep the bottom in view while late content lands, until the reader takes over. */
  const settleRef = React.useRef(true);
  const anchorKeyRef = React.useRef<string | null>(null);
  const runningKeyRef = React.useRef<string | null>(null);
  /** A programmatic smooth scroll in flight: its intermediate scroll events are ours. */
  const autoScrollRef = React.useRef<{ top: number; until: number } | null>(null);
  const [laneHeight, setLaneHeight] = React.useState(0);
  const [showJump, setShowJump] = React.useState(false);
  const [highlighted, setHighlighted] = React.useState<string | null>(null);
  const threadKeyRef = React.useRef<string | null>(null);
  /**
   * The first message in view when older messages were asked for: its id and its top
   * relative to the lane's top edge. Kept (and re-measured on scroll) until the page
   * goes in above it, then used to put it back where it was.
   */
  const earlierAnchorRef = React.useRef<{ messageId: string; top: number } | null>(null);
  const handledNonceRef = React.useRef<number | null>(null);
  const highlightTimerRef = React.useRef<number | null>(null);
  /** A requested message's re-alignment pass (see the highlight effect). */
  const alignTimerRef = React.useRef<number | null>(null);
  const highlightRef = React.useRef(highlight);
  highlightRef.current = highlight;
  const onHighlightDoneRef = React.useRef(onHighlightDone);
  onHighlightDoneRef.current = onHighlightDone;
  const focusComposerRef = React.useRef(onFocusComposer);
  focusComposerRef.current = onFocusComposer;
  const baseId = React.useId().replace(/[^A-Za-z0-9_-]/g, '');

  const items = engine.items;
  // A stable action object, so memoised messages skip live updates of other turns. An
  // action that sends hands focus to the composer: the activated control (a follow-up
  // chip, Continue, a replaced failed turn) usually unmounts (SPEC §10.9).
  const { busy, retry, askAgain, continueAnswer, send } = engine;
  // The saved conversation (Workspace): answer feedback, the step inspector and the
  // zero-result chips read an answer by its conversation and message ids (Round 12).
  const conversationId = engine.conversationId ?? null;
  const messageEngine = React.useMemo<MessageEngine>(() => {
    const thenFocus =
      <A extends unknown[]>(action: (...args: A) => boolean) =>
      (...args: A): boolean => {
        const sent = action(...args);
        if (sent) focusComposerRef.current?.();
        return sent;
      };
    return {
      busy,
      retry: thenFocus(retry),
      askAgain: thenFocus(askAgain),
      continueAnswer: thenFocus(continueAnswer),
      send: thenFocus(send),
      conversationId,
    };
  }, [busy, retry, askAgain, continueAnswer, send, conversationId]);
  const exchanges = React.useMemo(() => groupExchanges(items), [items]);
  // Each answer's question as a reader outside the chat needs it (a clarify pick names
  // the question it answered): "Add to case" quotes it.
  const contextQuestions = React.useMemo(() => questionsInContext(exchanges), [exchanges]);
  // Which of several answers to the same question each one is (newest first), so a step
  // question from the run log names the right answer (Round 12 P1-1). A failed turn left
  // no answer to name, so it is not counted.
  const recencies = React.useMemo(
    () =>
      answerRecencies(
        exchanges.map((exchange) =>
          exchange.assistant && exchange.assistant.status !== 'error' ? (exchange.user?.content ?? null) : null,
        ),
      ),
    [exchanges],
  );
  const running = items.find((item): item is ChatAssistantItem => item.kind === 'assistant' && item.status === 'running');
  const latestAssistantKey = [...items].reverse().find((item) => item.kind === 'assistant')?.key ?? null;

  // A locally stopped turn: the engine marks its prompt failed and gives no message id.
  const stoppedLocally = React.useMemo(() => {
    const out = new Set<string>();
    exchanges.forEach(({ user, assistant }) => {
      if (user?.failed && assistant?.status === 'done' && assistant.response?.notice?.kind === 'cancelled' && !assistant.messageId) {
        out.add(assistant.key);
      }
    });
    return out;
  }, [exchanges]);

  // The anchored exchange is one sent in this session (never a restored one).
  const anchoredKey = React.useMemo(() => {
    const last = exchanges[exchanges.length - 1];
    if (!last?.user || last.assistant?.restored) return null;
    return last.key;
  }, [exchanges]);

  const exchangeElement = React.useCallback((key: string): HTMLElement | null => {
    const el = scrollRef.current;
    if (!el) return null;
    for (const node of Array.from(el.querySelectorAll<HTMLElement>('[data-exchange]'))) {
      if (node.dataset.exchange === key) return node;
    }
    return null;
  }, []);

  const scrollLane = React.useCallback((top: number, smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    // Where the browser will actually land (it clamps to the scrollable range).
    const landing = Math.min(Math.max(0, top), Math.max(0, el.scrollHeight - el.clientHeight));
    // Only a real animated scroll emits intermediate events (none when nothing moves).
    const animated = smooth && typeof el.scrollTo === 'function' && Math.abs(el.scrollTop - landing) > 2;
    autoScrollRef.current = animated ? { top: landing, until: Date.now() + AUTO_SCROLL_MS } : null;
    scrollToTop(el, top, animated);
  }, []);

  /**
   * Bring the lane in line with its content after anything grew or shrank: follow the
   * anchored turn (or the bottom, when sticking), else offer Jump to latest whenever
   * any content sits below the fold.
   */
  const reconcile = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.clientHeight;
    const anchor = anchorKeyRef.current ? exchangeElement(anchorKeyRef.current) : null;
    if (anchor) {
      if (followRef.current) {
        // Follow only until the anchored turn's top reaches the lane top.
        const target = Math.min(bottom, offsetWithin(el, anchor));
        if (target > el.scrollTop + 1) scrollLane(target, false);
        setShowJump(bottom - Math.max(target, el.scrollTop) > JUMP_THRESHOLD_PX);
      } else {
        setShowJump(distanceFromBottom(el) > JUMP_THRESHOLD_PX);
      }
      return;
    }
    const sticky = followRef.current && (runningKeyRef.current !== null || settleRef.current);
    if (sticky) {
      if (bottom - el.scrollTop > 1) scrollLane(bottom, false);
      setShowJump(false);
    } else {
      setShowJump(distanceFromBottom(el) > JUMP_THRESHOLD_PX);
    }
  }, [exchangeElement, scrollLane]);
  const reconcileRef = React.useRef(reconcile);
  reconcileRef.current = reconcile;
  /** Late blocks landed (`late-content.ts`): follow in the same commit, before the frame. */
  const lateLanded = React.useCallback(() => reconcileRef.current(), []);

  // The lane's height (anchor spacer) and the content's growth (lazy blocks, disclosures,
  // a composer that grew) both re-run the follow rule.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const measure = () => {
      setLaneHeight(el.clientHeight);
      // The scrollbar gutters the Jump to latest mask keeps opaque (JUMP_MASK).
      el.style.setProperty('--chat-sbw', `${scrollbarGutter(el)}px`);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const laneObserver = new ResizeObserver(() => {
      measure();
      reconcileRef.current();
    });
    laneObserver.observe(el);
    const content = contentRef.current;
    const contentObserver = new ResizeObserver(() => reconcileRef.current());
    if (content) contentObserver.observe(content);
    return () => {
      laneObserver.disconnect();
      contentObserver.disconnect();
    };
  }, []);

  /** Measure the first message in view (see `earlierAnchorRef`). */
  const captureEarlierAnchor = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const laneTop = el.getBoundingClientRect().top;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]'));
    const node = nodes.find((candidate) => candidate.getBoundingClientRect().bottom > laneTop) ?? nodes[0];
    const messageId = node?.dataset.messageId;
    earlierAnchorRef.current = messageId ? { messageId, top: node.getBoundingClientRect().top - laneTop } : null;
  }, []);

  /** Older messages went in above: scroll by exactly how far the anchored message moved. */
  const keepEarlierAnchor = React.useCallback((el: HTMLElement) => {
    const anchor = earlierAnchorRef.current;
    earlierAnchorRef.current = null;
    if (!anchor) return;
    const node = Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]')).find(
      (candidate) => candidate.dataset.messageId === anchor.messageId,
    );
    if (!node) return;
    const delta = node.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) < 1) return;
    autoScrollRef.current = null;
    el.scrollTop += delta;
  }, []);

  const onScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The reader moved while an older page loads: it goes in above what they see now.
    if (earlierAnchorRef.current) captureEarlierAnchor();
    const auto = autoScrollRef.current;
    if (auto) {
      // Our own smooth scroll is still travelling: not the reader moving away.
      if (Math.abs(el.scrollTop - auto.top) > 2 && Date.now() < auto.until) return;
      autoScrollRef.current = null;
    }
    const distance = distanceFromBottom(el);
    followRef.current = distance <= FOLLOW_THRESHOLD_PX;
    setShowJump(distance > JUMP_THRESHOLD_PX);
  }, [captureEarlierAnchor]);

  // The reader takes over (wheel, touch, a click or focus inside the lane): no more
  // sticking to late content, and a smooth scroll they interrupted is no longer ours.
  // Passive native listeners: they only observe, and never delay scrolling.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const takeOver = () => {
      settleRef.current = false;
      autoScrollRef.current = null;
      if (alignTimerRef.current !== null) {
        window.clearTimeout(alignTimerRef.current);
        alignTimerRef.current = null;
      }
    };
    const events = ['wheel', 'touchstart', 'pointerdown', 'focusin'] as const;
    events.forEach((type) => el.addEventListener(type, takeOver, { passive: true }));
    return () => events.forEach((type) => el.removeEventListener(type, takeOver));
  }, []);

  // Scroll behaviour on every transcript change.
  const firstKey = items[0]?.key ?? null;
  React.useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const runningKey = running?.key ?? null;
    const started = runningKey !== null && runningKey !== runningKeyRef.current;
    runningKeyRef.current = runningKey;
    const previousFirst = threadKeyRef.current;
    // Older messages went in above the old first item (Round 12 paging): the same
    // thread, so keep the reader's place instead of opening at the latest turn.
    const prepended =
      firstKey !== previousFirst &&
      previousFirst !== null &&
      items.some((item, index) => index > 0 && item.key === previousFirst);
    const threadChanged = firstKey !== previousFirst && !prepended;
    threadKeyRef.current = firstKey;
    if (prepended) keepEarlierAnchor(el);

    if (started && anchoredKey) {
      // A new turn: put its user message at the lane top with a peek of the previous turn.
      anchorKeyRef.current = anchoredKey;
      settleRef.current = false;
      followRef.current = true;
      setShowJump(false);
      const node = exchangeElement(anchoredKey);
      if (node) scrollLane(offsetWithin(el, node) - ANCHOR_PEEK_PX, !reduceMotion);
      return;
    }
    if (threadChanged) {
      // Another transcript (a thread opened, New chat): open at its latest turn and keep
      // it there while the lazy blocks land, unless a requested message is about to be
      // scrolled to.
      anchorKeyRef.current = null;
      followRef.current = true;
      settleRef.current = !highlightRef.current;
      setShowJump(false);
      if (firstKey && !highlightRef.current) scrollLane(el.scrollHeight, false);
      return;
    }
    reconcile();
    // `items` changes identity on every live update (steps, usage, text).
  }, [items, firstKey, running, anchoredKey, exchangeElement, reduceMotion, reconcile, scrollLane, keepEarlierAnchor]);

  // A load that ended without a page (an error) leaves no anchor behind.
  const earlierLoading = earlier?.loading === true;
  React.useEffect(() => {
    if (!earlierLoading) earlierAnchorRef.current = null;
  }, [earlierLoading]);

  const onLoadEarlier = earlier?.onLoad;
  const loadEarlier = React.useCallback(() => {
    if (!onLoadEarlier) return;
    captureEarlierAnchor();
    onLoadEarlier();
  }, [captureEarlierAnchor, onLoadEarlier]);

  // A requested message: scroll to it once it is rendered, highlight it for 2 s. The
  // timer lives in a ref so later live updates cannot cancel the un-highlight. Once the
  // thread is ready without that message, the request is dropped (else a stale one
  // would keep every later thread from opening at its latest turn).
  React.useEffect(() => {
    if (!highlight || handledNonceRef.current === highlight.nonce) return;
    const el = scrollRef.current;
    if (!el) return;
    const node = Array.from(el.querySelectorAll<HTMLElement>('[data-message-id]')).find(
      (candidate) => candidate.dataset.messageId === highlight.messageId,
    );
    if (!node) {
      if (!highlightReady || replace) return;
      handledNonceRef.current = highlight.nonce;
      followRef.current = true;
      settleRef.current = true;
      scrollLane(el.scrollHeight, false);
      onHighlightDoneRef.current?.();
      return;
    }
    handledNonceRef.current = highlight.nonce;
    settleRef.current = false;
    const exchange = node.closest<HTMLElement>('[data-exchange]') ?? node;
    const wanted = () =>
      Math.min(Math.max(0, offsetWithin(el, exchange) - ANCHOR_PEEK_PX), Math.max(0, el.scrollHeight - el.clientHeight));
    // A message far away (an older one just paged in, Round 12) is jumped to: a smooth
    // scroll over turns that have not rendered yet (content-visibility) lands short.
    const far = Math.abs(wanted() - el.scrollTop) > el.clientHeight * 2;
    scrollLane(wanted(), !reduceMotion && !far);
    // The turns it passes render at their real height as they come into view, which
    // moves it: re-align until it holds (a few passes at most; the reader taking over
    // cancels it).
    if (alignTimerRef.current !== null) window.clearTimeout(alignTimerRef.current);
    let passes = 0;
    const realign = () => {
      alignTimerRef.current = null;
      if (!exchange.isConnected || passes >= 8) return;
      const target = wanted();
      if (Math.abs(target - el.scrollTop) <= 2) return;
      passes += 1;
      scrollLane(target, false);
      alignTimerRef.current = window.setTimeout(realign, 80);
    };
    alignTimerRef.current = window.setTimeout(realign, far || reduceMotion ? 60 : AUTO_SCROLL_MS);
    setHighlighted(highlight.messageId);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlighted(null);
      onHighlightDoneRef.current?.();
    }, HIGHLIGHT_MS);
  }, [highlight, highlightReady, items, reduceMotion, replace, scrollLane]);

  // A requested older message whose read-back failed: the host holds the request back
  // (never "not found, go to the latest turn"), so bring the error and its Retry into
  // view at the top of the lane, where the read resumes from.
  const earlierError = earlier?.error ?? null;
  React.useEffect(() => {
    const el = scrollRef.current;
    const pending = highlightRef.current;
    if (!earlierError || !el || !pending || highlightReady || handledNonceRef.current === pending.nonce) return;
    settleRef.current = false;
    followRef.current = false;
    autoScrollRef.current = null;
    scrollLane(0, false);
  }, [earlierError, highlightReady, scrollLane]);

  React.useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      if (alignTimerRef.current !== null) window.clearTimeout(alignTimerRef.current);
    },
    [],
  );

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = true;
    settleRef.current = true;
    anchorKeyRef.current = null;
    setShowJump(false);
    scrollLane(el.scrollHeight, !reduceMotion);
    // The button unmounts: keep focus somewhere useful.
    focusComposerRef.current?.();
  };

  const hasTurns = exchanges.length > 0;
  // Round 13 (SPEC-chat §5.2, D6): the Workspace start stack is anchored to the bottom of
  // the lane, directly above the docked composer (the compact case chat keeps its top).
  const emptyStart = !compact && !hasTurns && !replace && !!empty;
  // "Jump to latest" points at the latest turn: an empty transcript (the new-chat
  // starters, squeezed by a card above the composer on a phone) has none to jump to.
  const jumpShown = showJump && hasTurns && !replace;
  const lastIndex = exchanges.length - 1;
  // A requested message (a deep link): its exchange, the one before it (the peek) and every
  // later one lay out at once, so the first scroll to it lands where it stays; deferred
  // turns rendering at their real height as they came into view re-aligned it several
  // times (M1 (c), a layout shift of up to 0.48 on a slow load). The range is kept by
  // exchange key for the rest of the thread: deferring those turns again when the request
  // ends would drop them to the 320 px estimate (a turn laid out without the deferral has
  // no remembered size) and move everything the reader sees.
  const targetIndex = highlight
    ? exchanges.findIndex(
        (exchange) => exchange.user?.messageId === highlight.messageId || exchange.assistant?.messageId === highlight.messageId,
      )
    : -1;
  const eagerKeyRef = React.useRef<{ thread: string | null; key: string } | null>(null);
  const threadKey = exchanges[0]?.key ?? null;
  if (eagerKeyRef.current && eagerKeyRef.current.thread !== threadKey && !exchanges.some((e) => e.key === eagerKeyRef.current?.key)) {
    eagerKeyRef.current = null;
  }
  if (targetIndex >= 0) {
    const key = exchanges[Math.max(0, targetIndex - 1)].key;
    const held = eagerKeyRef.current ? exchanges.findIndex((e) => e.key === eagerKeyRef.current?.key) : -1;
    if (held < 0 || Math.max(0, targetIndex - 1) < held) eagerKeyRef.current = { thread: threadKey, key };
  }
  const heldFrom = eagerKeyRef.current ? exchanges.findIndex((e) => e.key === eagerKeyRef.current?.key) : -1;
  const eagerFrom = heldFrom >= 0 ? Math.min(lastIndex - 1, heldFrom) : lastIndex - 1;
  // The pill zone is the bottom padding of any transcript with turns (T18), so the
  // padding never changes as the pill shows and hides.
  const zonePadded = hasTurns && !replace;
  // Lane height minus the peek and the lane's bottom padding (the pill zone, else py-3 /
  // py-6): exactly enough room to scroll a fresh user turn to 48 px below the lane top.
  const bottomPad = zonePadded ? JUMP_ZONE_PX : compact ? 12 : 24;
  const minAnchorHeight = laneHeight > ANCHOR_PEEK_PX * 2 ? laneHeight - ANCHOR_PEEK_PX - bottomPad : undefined;

  return (
    <LateContentContext.Provider value={lateLanded}>
    <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className={cn(
          // `relative`: the lane is the containing block of every absolutely positioned
          // descendant, so none can escape its clip and scroll the frame.
          'relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable_both-edges]',
          // While the pill shows, keyboard focus is scrolled clear of the faded band
          // (scroll-padding is honoured when focus scrolls into view: WCAG 2.4.11, C43).
          jumpShown && cn(JUMP_MASK, JUMP_SCROLL_PADDING),
        )}
        data-chat-scroll-lane="true"
        data-jump-mask={jumpShown || undefined}
      >
        {/* No side padding: the gutters are the lane grid's own side tracks (lane.ts). The
            compact embed has no host gutter, so it keeps its 4 px inset. */}
        <div
          ref={contentRef}
          className={cn(
            LANE_GRID,
            // Revealed in one class change, no transition (D8 (d)).
            revealing && 'invisible',
            compact ? 'gap-y-4 px-1 py-3' : 'gap-y-6 py-6',
            // The bottom padding is the pill zone whether or not the pill shows (T18).
            zonePadded && JUMP_ZONE_PADDING,
            // The new-chat start stack (Round 13, SPEC-chat §5.2): the grid fills the
            // lane's height and the stack sits at its bottom, 24 px above the composer
            // frame (20 px here plus the composer area's 4 px top inset).
            emptyStart && 'min-h-full pb-5',
          )}
        >
          {header ? <div className={cn(compact ? CONTENT_COL : CHAT_COL, 'space-y-2')}>{header}</div> : null}
          {!replace && hasTurns && earlier && (earlier.remaining > 0 || earlier.loadedAny) ? (
            <div className={compact ? CONTENT_COL : CHAT_COL}>
              <EarlierMessagesControl earlier={earlier} onLoad={loadEarlier} />
            </div>
          ) : null}
          {replace ? (
            <div className={compact ? CONTENT_COL : CHAT_COL}>{replace}</div>
          ) : hasTurns ? (
            <div
              role="log"
              aria-label={label}
              // Explicitly off: the log role's implicit "polite" would read every delta.
              aria-live="off"
              // While an answer is being written (SPEC D13); the shell announcer speaks
              // "Answer ready" once it settles.
              aria-busy={engine.busy || undefined}
              className={cn(LANE_SUBGRID, compact ? 'gap-y-4' : 'gap-y-8')}
            >
              {exchanges.map((exchange, index) => {
                const recent = index >= eagerFrom;
                const anchored = exchange.key === anchoredKey && index === lastIndex;
                return (
                  <div
                    key={exchange.key}
                    data-exchange={exchange.key}
                    // The latest two exchanges lay their cards out at once (BlockCard): a
                    // card's first frame at its intrinsic size would move what follows it.
                    data-exchange-recent={recent || undefined}
                    className={cn(
                      LANE_EXCHANGE,
                      'content-start gap-y-3',
                      !recent && '[contain-intrinsic-size:auto_320px] [content-visibility:auto]',
                    )}
                    style={anchored && minAnchorHeight ? { minHeight: minAnchorHeight } : undefined}
                  >
                    {exchange.user ? (
                      // The column (D2): the bubble ends on the column's end edge. The compact
                      // embed keeps everything (its composer too) in one 42rem reading column.
                      <UserTurn
                        className={compact ? CONTENT_COL : CHAT_COL}
                        item={exchange.user}
                        headingId={`${baseId}-u${index}`}
                        compact={compact}
                        onSavePrompt={onSavePrompt}
                        highlighted={!!highlighted && exchange.user.messageId === highlighted}
                      />
                    ) : null}
                    {exchange.assistant ? (
                      <Message
                        item={exchange.assistant}
                        latest={exchange.assistant.key === latestAssistantKey}
                        engine={messageEngine}
                        headingId={`${baseId}-a${index}`}
                        compact={compact}
                        stoppedLocally={stoppedLocally.has(exchange.assistant.key)}
                        report={reportFor ? reportFor(exchange.assistant) : null}
                        question={exchange.user?.content ?? null}
                        questionInContext={contextQuestions[index] ?? null}
                        questionRecency={recencies[index] ?? 0}
                        highlighted={!!highlighted && exchange.assistant.messageId === highlighted}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={cn(compact ? CONTENT_COL : CHAT_COL, emptyStart && 'self-end')} data-chat-empty="">
              {empty}
            </div>
          )}
        </div>
        {jumpShown ? <div aria-hidden="true" className={JUMP_BAND_GUARD} data-testid="jump-band-guard" /> : null}
      </div>
      {revealing ? (
        // The same loader in the same place as while the thread was read (the restore's
        // `replace`), over the unseen transcript.
        <div className="pointer-events-none absolute inset-x-0 top-0 [scrollbar-gutter:stable_both-edges]" data-testid="restore-reveal">
          <div className={cn(LANE_GRID, compact ? 'px-1 py-3' : 'py-6')}>
            <div className={compact ? CONTENT_COL : CHAT_COL}>
              <RestoringLoader page={restoringPage} />
            </div>
          </div>
        </div>
      ) : null}
      {jumpShown ? (
        // Outside the content: a round pill centred on the lane's bottom edge, over the
        // band the lane's scroll-edge mask has faded out (JUMP_MASK), so it never covers
        // text. A solid control (not a material: it floats over a faded band, and menus,
        // popovers and controls are opaque). Only the button takes pointer events.
        // The compact embed centres it on its one 42rem reading column (the same grid, inset and
        // scrollbar gutter as the content), the workspace on its centred lane. The compact
        // bar clips (its gutter needs an overflow box), so it keeps 6 px above and below
        // the pill for the focus ring (2 px + 2 px offset) and the shadow.
        <div
          className={cn(
            'pointer-events-none absolute inset-x-0',
            compact ? 'bottom-0 overflow-hidden px-1 py-1.5 [scrollbar-gutter:stable_both-edges]' : 'bottom-3 flex justify-center',
          )}
          data-testid="jump-to-latest-bar"
        >
          {/* Centred on the column: the embed's 42rem one on its start edge; the
              Workspace's column is centred, so the lane's centre is the column's. */}
          {compact ? (
            <div className={LANE_GRID}>
              <div className={cn(CONTENT_COL, 'flex justify-center')}>{jumpButton(jumpToLatest)}</div>
            </div>
          ) : (
            jumpButton(jumpToLatest)
          )}
        </div>
      ) : null}
    </div>
    </LateContentContext.Provider>
  );
}
