/**
 * Message: one assistant turn (chat revamp SPEC §10.3; Round 12 SPEC D2 to D4, D9 to D11;
 * Round 20 CHATUI D5, D9, D13, SPEC 6.6).
 *
 * Unboxed, in the conversation's one column, with a hidden `<h3>` "Assistant". In order,
 * in the DOM and on screen:
 *
 *   process line (the 24px mark, what the agent did, the figures; the same node from
 *   the first stream event to the settled answer) → run log (a timeline under the mark,
 *   expanded while the turn runs, collapsed in place when the answer starts) → [failure
 *   or notice callout] → [summarised note] → [contents · Jump to end, long answers] →
 *   [command note] → answer prose (ChatMarkdown, its short first paragraph a lead,
 *   `[D1]` markers jump to Sources) → [clarify card] → answer blocks (LAZY chunk, panel
 *   placeholders while it loads) → [end marker] → action row (Sources, the cost, In report,
 *   Copy, the rating pair, ⋯) and its lines (feedback panel, Sources, saved report,
 *   trimmed hint, memory) → the one list (follow-ups, then the widening rows, latest
 *   turn only) → dialog portals.
 *
 * Every element sits on the column's start edge (D2): text outside a box starts on it, a
 * box spans the column and pads its own text; a wide block may break out to the data lane
 * (D3). The rhythm is an 8px ladder: process line to prose 16, prose to the first block 24,
 * block to block 16, the last block to the action row 16, the action row to the list 24.
 *
 * The running turn is `aria-busy`; its process line carries the live state (Working,
 * waiting, recovering, stopping) and its totals. Restored turns always render collapsed.
 * Chat has no answer limits (Round 12): there is no Continue chip and a limit never earns
 * a "Partial" label (`notice-copy.ts`). The run log shows the engine's quiet notes and
 * opens any lookup in the step inspector (the page's one host, D14; the Case Manager embed
 * keeps a per-turn sheet). A saved Workspace answer can be rated, added to a case
 * (human-confirmed) and shows the report the server saved from it.
 *
 * A reply to a chat command (`/compact`, `response.command`) is not an answer: it renders
 * as one quiet note (CommandNote: the server's sentence and what it cost) with no process
 * line, run log, action row or list.
 *
 * Every string comes normalised from `stream-events.ts` and renders as a text node; the
 * blocks pass through `parseBlocks()` (G9) and load from their own chunk, never
 * statically (`chat-blocks-bundle.test.ts`).
 */
import * as React from 'react';
import { ListCollapse } from 'lucide-react';

import { cn } from '@/lib/cn';
import type { ChatOrigin } from '@/lib/types';
import { useOptionalAuth } from '@/soc/auth';
import { useOptionalPrefs } from '@/soc/prefs';
import { ChatMarkdown } from '../ChatMarkdown';
import { isSafeChatId } from '../chat-api';
import { BlockPlaceholder } from '../blocks/BlockFrame';
import { blockWidth, sharedScope } from '../blocks/layout';
import type { TextMeasure } from '../blocks/placeholder-geometry';
import { legacyTableBlock, parseBlocks, type AnswerBlock } from '../blocks/schema';
import { isUnsavedTurn, type ChatAssistantItem, type ChatEngine } from '../useChatEngine';
import { ActionRow } from './ActionRow';
import { AnswerList } from './AnswerList';
import { AnswerContents, AnswerEnd, LONG_ANSWER_CHARS, TOC_MIN_HEADINGS, useAnswerHeadings } from './AnswerContents';
import { FeedbackButtons, FeedbackPanel, useAnswerFeedbackControls } from './AnswerFeedback';
import { ClarifyCard } from './ClarifyCard';
import { CommandNote } from './CommandNote';
import { useAnswerFeedback } from './feedback';
import { noteFollowUpUsed, useFollowUpLimit } from './follow-up-backoff';
import { BLOCKS_COL, CHAT_COL, LANE_SUBGRID, PROSE_COL } from './lane';
import { MemoryLine, hasMemoryLine } from './MemoryLine';
import { CALLOUT_NOTICE_KINDS, NoticeCallout } from './NoticeCallout';
import { NOTICE_TITLE, noticeView, outcomeWord, type TurnOutcomeWord } from './notice-copy';
import { ProcessLine } from './ProcessLine';
import {
  NOTE_TEXT,
  RunLogList,
  quietModelNote,
  stepsFromLive,
  stepsFromResponse,
  type RunLogNote,
  type RunLogStep,
} from './RunLog';
import { ReportSaveErrorLine, SavedReportLine } from './SavedReportLine';
import { SourcesDisclosure, sourceEntryId } from './SourcesDisclosure';
import { LazyStepInspector, useInspectorHost } from '../workspace/InspectorHost';
import { useCopyLastAnswer } from './useCopyLastAnswer';
import { useZeroResultChips } from './ZeroResultChips';
import { chipsNotInFollowUps } from './zero-suggestions';

/** The lazy blocks chunk (the Workspace preloads it at idle, Round 20 D8 (f)). */
export const loadAnswerBlocks = () => import('../blocks/AnswerBlocks');
const AnswerBlocks = React.lazy(loadAnswerBlocks);

/** What a locally stopped turn says (the server's saved version may differ). */
export const LOCAL_STOP_MESSAGE = 'Stopped. The saved version appears after refresh.';

/**
 * The engine actions a message needs (a subset, so tests can stub it), plus the saved
 * conversation it belongs to (Workspace): feedback, the step inspector's stored results
 * and the zero-result chips read the answer by `(conversationId, messageId)`.
 */
export type MessageEngine = Pick<ChatEngine, 'busy' | 'retry' | 'askAgain' | 'continueAnswer' | 'send'> & {
  conversationId?: string | null;
};

/** The conversation report as one message sees it (Workspace only). */
export interface MessageReportBinding {
  /** Block ids of THIS message already in the report ("In report ✓"). */
  blocks: ReadonlySet<string>;
  /** The whole answer is in the report as a section. */
  answerInReport: boolean;
  /** Adding is possible (the report is not full). Removing is always possible. */
  canAdd: boolean;
  /** Why adding is off (e.g. "Report is full (40 items)"); shown as the tooltip. */
  disabledReason?: string | null;
  /**
   * Toggle a block / the whole answer. The binding decides add vs remove and refuses an
   * add to a full report with its reason, so the controls never need to unmount.
   */
  onToggleBlock: (blockId: string) => void;
  onToggleAnswer: () => void;
}

export interface MessageProps {
  item: ChatAssistantItem;
  /** The newest turn: actions always visible; follow-ups, clarify and chips offered. */
  latest: boolean;
  engine: MessageEngine;
  headingId: string;
  compact?: boolean;
  /** Stop abandoned the stream locally (the saved copy appears after a refresh). */
  stoppedLocally?: boolean;
  report?: MessageReportBinding | null;
  /**
   * The question this answer replied to, exactly as sent (display text): a step question
   * from the run log quotes it, so the model and the Demo planner can find this answer.
   */
  question?: string | null;
  /**
   * The same question as a reader outside the chat needs it (`questionsInContext`): for
   * an answer to a clarify pick, the clarified question plus the pick ("Show me the trend
   * → Cases"). "Add to case" quotes it; without it, `question` is quoted.
   */
  questionInContext?: string | null;
  /**
   * Which of several answers to the same question this is, newest first (`answerRecencies`;
   * 0 = the only one): a step question then names "your second most recent answer to …".
   */
  questionRecency?: number;
  /** A requested message (deep link / search hit): its answer is ringed for 2 s. */
  highlighted?: boolean;
  className?: string;
}

/** Tools that read the product, not the SOC's data (D9: "Product help" only without data). */
const PRODUCT_TOOLS = new Set(['app_help', 'app_status']);

/** Blocks plus the legacy `table` when no table block carries those rows (SPEC §3.2). */
function answerBlocks(response: ChatAssistantItem['response']): AnswerBlock[] {
  if (!response) return [];
  const { blocks } = parseBlocks(response.blocks ?? []);
  if (response.table && !blocks.some((block) => block.type === 'table')) {
    const legacy = legacyTableBlock(response.table);
    if (legacy) return [...blocks, legacy];
  }
  return blocks;
}

/** The fallback reason when a binding refuses adds without saying why. */
const REPORT_REFUSED = 'The report cannot take more items';

/**
 * The placeholders while the blocks chunk loads (Round 20 D8 (e)): the real panel frame
 * with each block's own title and caption, and a body box of the height the block will
 * take (`placeholder-geometry.ts`), in the column it will take. Motionless; the measured
 * column width decides legend rows and KPI columns before the first paint.
 */
/**
 * Text measurement for the placeholders' legend wrap: a canvas at the legend's own type
 * (12px medium in the page's font), or nothing where there is no canvas (tests).
 */
function useLegendMeasure(ref: React.RefObject<HTMLElement>): TextMeasure | undefined {
  const [measure, setMeasure] = React.useState<TextMeasure | undefined>(undefined);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof document === 'undefined') return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = document.createElement('canvas').getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    ctx.font = `500 12px ${getComputedStyle(el).fontFamily || 'sans-serif'}`;
    const context = ctx;
    setMeasure(() => (text: string) => context.measureText(text).width);
  }, [ref]);
  return measure;
}

function BlocksPlaceholder({ blocks, compact }: { blocks: readonly AnswerBlock[]; compact: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.clientWidth > 0) setWidth(Math.min(el.clientWidth, 768));
  }, []);
  const measure = useLegendMeasure(ref);
  // The answer's one scope line, as AnswerBlocks draws it, so each card's caption (and the
  // first card's place) is the one the resolved blocks will show.
  const scope = React.useMemo(() => (compact ? null : sharedScope(blocks)), [blocks, compact]);
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-4" aria-hidden data-testid="blocks-loading">
      {blocks.map((block, index) => (
        <React.Fragment key={`${index}-${block.id}`}>
          {scope && index === scope.members[0] ? (
            <p className="-mb-2 text-xs text-muted-foreground proportional-nums" data-scope-line="">
              {scope.line}
            </p>
          ) : null}
          <div className="min-w-0" data-block-type={block.type} data-block-width={blockWidth(block)}>
            <BlockPlaceholder
              block={block}
              width={width}
              compact={compact}
              scope={scope && scope.members.includes(index) ? scope : null}
              measure={measure}
            />
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

/** The per-answer storage hint (SPEC A22): a restored answer compacted to fit storage. */
export const ANSWER_TRIMMED_HINT = 'Trimmed to fit storage';

function MessageView({
  item,
  latest,
  engine,
  headingId,
  compact = false,
  stoppedLocally = false,
  report = null,
  question = null,
  questionInContext = null,
  questionRecency = 0,
  highlighted = false,
  className,
}: MessageProps) {
  const rawId = React.useId();
  const domId = `msg${rawId.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const logId = `${domId}-log`;
  const sourcesId = `${domId}-sources`;
  const feedbackId = `${domId}-feedback`;
  const running = item.status === 'running';
  const live = item.live;
  const response = item.response;
  // Optional: a host without an auth provider (a standalone embed) offers no case write.
  const auth = useOptionalAuth();
  const canComment = auth ? auth.hasPermission('cases', 'comment') : false;

  // The log is open while a fresh turn runs, collapses once answer text starts or the
  // turn settles, and is reopened in place from the process line. Restored turns: closed.
  // Once the analyst toggles it, their choice wins for the rest of the turn (A14); a new
  // run of the turn (Retry) starts over.
  //
  // Derived while rendering, never set from an effect: the frame that first draws the
  // answer text (or the settled answer) is the frame the log closes in, so the text never
  // paints below an open log and then jumps up (M1 (d), a layout shift of about 0.09).
  const hasLiveText = !!live?.text;
  const autoOpen = running && !item.restored && !hasLiveText;
  const [userLog, setUserLog] = React.useState<boolean | null>(null);
  const [runSeen, setRunSeen] = React.useState(running);
  if (runSeen !== running) {
    setRunSeen(running);
    // A new run of the turn (Retry) starts over; the analyst's choice holds until then.
    if (running) setUserLog(null);
  }
  const logOpen = userLog ?? autoOpen;
  const toggleLog = React.useCallback(() => {
    setUserLog((choice) => !(choice ?? autoOpen));
  }, [autoOpen]);

  const [sourcesOpen, setSourcesOpen] = React.useState(false);
  const [focusSource, setFocusSource] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (focusSource === null || !sourcesOpen) return;
    const entry = document.getElementById(sourceEntryId(domId, focusSource));
    entry?.focus();
    setFocusSource(null);
  }, [domId, focusSource, sourcesOpen]);

  const steps = React.useMemo(
    () => (running && live ? stepsFromLive(live) : stepsFromResponse(response?.steps)),
    [running, live, response?.steps],
  );
  const blocks = React.useMemo(() => answerBlocks(response), [response]);
  const citations = React.useMemo(() => response?.citations ?? [], [response?.citations]);
  const consoleLinks = response?.console_links ?? [];
  const citationIds = React.useMemo(() => new Set(citations.map((citation) => citation.id)), [citations]);
  const onCitation = React.useCallback(
    (id: string) => {
      const index = citations.findIndex((citation) => citation.id === id);
      if (index < 0) return;
      setSourcesOpen(true);
      setFocusSource(index);
    },
    [citations],
  );
  const queryForStep = React.useCallback(
    (step: number) => response?.steps?.find((entry) => entry.index === step)?.query ?? null,
    [response?.steps],
  );
  // A markdown block (and a Brief's section text) is prose at the answer's sizes, with no lead.
  const renderMarkdown = React.useCallback(
    (text: string) => <ChatMarkdown text={text} headingBase={4} variant={compact ? 'default' : 'answer'} />,
    [compact],
  );

  const notice = response?.notice ?? null;
  const unsaved = response ? isUnsavedTurn(response) : false;
  const answer = running ? (live?.text ?? '') : (response?.answer ?? '');
  // A D1 turn's answer IS its notice message: say it once, in the callout. A clarify
  // answer that is only its question says it once, in the card.
  const clarifyQuestion = !running ? (response?.clarify?.question ?? null) : null;
  // A reply to a chat command (`/compact`): a quiet note, not an answer (CommandNote
  // shows its text).
  const command = !running && !!response?.command;
  const showAnswer =
    !command &&
    !!answer &&
    !(notice && answer.trim() === notice.message.trim()) &&
    !(clarifyQuestion && answer.trim() === clarifyQuestion.trim());
  const calloutNotice = notice && CALLOUT_NOTICE_KINDS.has(notice.kind) ? notice : null;
  const calloutView = calloutNotice
    ? noticeView(calloutNotice, { answered: showAnswer && !unsaved, hasConsoleLink: consoleLinks.length > 0 })
    : null;
  // D4: a summary of earlier messages is a quiet line, never a callout (a command's
  // note says it itself).
  const compacted = !running && !command && (notice?.kind === 'compacted' || response?.compacted === true);
  // The deterministic $0 Help Center answer (§5.4.1: no model call, usage.calls = 0)
  // did answer: its notice explains why AI was unavailable, but the turn is not
  // "Failed". A billed product answer keeps every outcome word (Stopped, Failed).
  const helpFallback =
    response?.answer_kind === 'product_help' &&
    response.usage?.calls === 0 &&
    (notice?.kind === 'budget' || notice?.kind === 'provider' || notice?.kind === 'breaker');
  const clarify = !running ? (response?.clarify ?? null) : null;
  // The clarify card itself says "Needs input" (the meta row does not repeat it).
  const needsInput = !!clarify && latest;
  const outcome: TurnOutcomeWord | null = notice && !helpFallback ? outcomeWord(notice, { answered: !unsaved }) : null;
  // D9: "Product help" only for a product answer that read no SOC data.
  const readData = steps.some((step) => step.kind === 'tool' && !!step.tool && !PRODUCT_TOOLS.has(step.tool));
  const productHelp = response?.answer_kind === 'product_help' && !readData;

  const persistedMessageId = isSafeChatId(item.messageId) ? item.messageId : null;
  const conversationId = isSafeChatId(engine.conversationId) ? engine.conversationId : null;
  // A saved Workspace answer: rated, inspected and added to a case by its ids.
  // Never a command's note: it is not rated, inspected or added anywhere.
  const savedAnswer = !compact && !command && !!conversationId && !!persistedMessageId && !!response && !unsaved;
  const blocksMessageId = persistedMessageId ?? item.key;
  const busy = engine.busy;

  // Round 12 quiet run-log notes the steps do not carry themselves.
  const notes = React.useMemo<RunLogNote[]>(() => {
    const out: RunLogNote[] = [];
    if (compacted && !steps.some((step) => quietModelNote(step) === 'compacted')) {
      out.push({ key: 'n-compacted', text: NOTE_TEXT.compacted, kind: 'compacted' });
    }
    if (notice?.kind === 'stopped_repeating') out.push({ key: 'n-repeat', text: NOTE_TEXT.repeat, kind: 'repeat' });
    return out;
  }, [compacted, notice?.kind, steps]);
  const hasLog =
    !command && (steps.some((step) => step.kind === 'tool' || quietModelNote(step) !== null) || notes.length > 0);

  // The step inspector (P1-1): any settled lookup of the run log.
  // The last inspected step stays mounted while the sheet closes (its exit animation).
  const [inspected, setInspected] = React.useState<RunLogStep | null>(null);
  const [inspectOpen, setInspectOpen] = React.useState(false);
  const inspectOpener = React.useRef<HTMLElement | null>(null);
  const ask = React.useCallback(
    (text: string, origin: ChatOrigin) => engine.send(text, { origin }),
    [engine],
  );
  // Round 20 (D14): the Workspace's one inspector host swaps the record in its one sheet;
  // without a host (the Case Manager embed) the turn keeps its own modal sheet.
  const inspectorHost = useInspectorHost();
  const inspectConversation = savedAnswer ? conversationId : null;
  const inspectMessage = savedAnswer ? persistedMessageId : null;
  const onInspect = React.useCallback(
    (step: RunLogStep, opener: HTMLElement) => {
      if (inspectorHost) {
        inspectorHost.open(
          {
            step,
            conversationId: inspectConversation,
            messageId: inspectMessage,
            onAsk: (text, origin) => ask(text, origin),
            question,
            questionRecency,
          },
          opener,
        );
        return;
      }
      inspectOpener.current = opener;
      setInspected(step);
      setInspectOpen(true);
    },
    [ask, inspectConversation, inspectMessage, inspectorHost, question, questionRecency],
  );

  // Feedback (P1-4): the stored rating of a saved Workspace answer.
  const feedbackValue = useAnswerFeedback(savedAnswer ? conversationId : null, savedAnswer ? persistedMessageId : null);
  const feedback = useAnswerFeedbackControls(conversationId ?? '', persistedMessageId ?? '', feedbackValue);

  // Add to case (P1-9): human-confirmed, `cases:comment`, Workspace answers only.
  const [addCaseOpen, setAddCaseOpenState] = React.useState(false);
  // Mounted from the first open on, so the dialog can animate out and return focus.
  const [addCaseMounted, setAddCaseMounted] = React.useState(false);
  const setAddCaseOpen = React.useCallback((open: boolean) => {
    if (open) setAddCaseMounted(true);
    setAddCaseOpenState(open);
  }, []);
  const addCaseRef = React.useRef<HTMLButtonElement>(null);
  // Focus returns to whatever opened the dialog (the icon, or the narrow row's ⋯ menu).
  const addCaseOpener = React.useRef<HTMLElement | null>(null);
  const openAddToCase = React.useCallback(
    (opener: HTMLElement | null) => {
      addCaseOpener.current = opener;
      setAddCaseOpen(true);
    },
    [setAddCaseOpen],
  );
  const canAddToCase = savedAnswer && canComment && !!response?.answer?.trim();

  // Suggested follow-ups (Round 13, SPEC-chat §4.2): the latest answer only, unless the
  // viewer turned them off (`UserPrefs.misc.chat_suggest_follow_ups`), and only the first
  // after five answers in a row whose chips went unused (the client back-off).
  const prefsCtx = useOptionalPrefs();
  const followUpsOn = !prefsCtx || prefsCtx.prefs.misc?.chat_suggest_follow_ups !== false;
  const followUps = React.useMemo(() => response?.follow_ups ?? [], [response?.follow_ups]);
  const showFollowUps = !running && latest && followUpsOn && followUps.length > 0;
  const followLimit = useFollowUpLimit(item.key, !item.restored, showFollowUps);
  const shownFollowUps = React.useMemo(
    () => (showFollowUps ? followUps.slice(0, followLimit) : []),
    [followLimit, followUps, showFollowUps],
  );
  // Zero-result chips (D10): the latest saved answer's lookups that matched nothing. They
  // arrive after the answer, so they render LAST in the suggestions row and only append:
  // a follow-up already on screen is never removed for them (a chip asking the same is
  // left out instead). They stay when follow-ups are off (honest search widening).
  const allChips = useZeroResultChips(conversationId, persistedMessageId, response?.steps, latest && !running && savedAnswer);
  const chips = React.useMemo(() => chipsNotInFollowUps(allChips, shownFollowUps), [allChips, shownFollowUps]);

  // Long answers (P1-6): contents, Jump to end, and Ctrl/⌘+Shift+C on the latest one.
  const answerRef = React.useRef<HTMLDivElement>(null);
  const endRef = React.useRef<HTMLParagraphElement>(null);
  const headings = useAnswerHeadings(answerRef, showAnswer ? answer : '', !running);
  const longAnswer = !running && showAnswer && (headings.length >= TOC_MIN_HEADINGS || answer.length >= LONG_ANSWER_CHARS);
  useCopyLastAnswer(latest && !running && !command && response?.answer ? response.answer : null);

  const reportBinding = report && persistedMessageId && !command ? report : null;
  const sourceCount = citations.length + consoleLinks.length;
  const suggestions = shownFollowUps.length > 0 || (!running && latest && chips.length > 0);
  const failed = item.status === 'error';
  // The process line leads every turn but a command's note (H9): the same node from the
  // first stream event to the settled answer (D5).
  const showProcess = !command && ((running && !!live) || !!response || failed);
  // The 8px ladder (6.1): 16px from the process line to what follows (8px in the embed).
  const gap = compact ? 'mt-2' : 'mt-4';

  return (
    <article
      className={cn(LANE_SUBGRID, 'gap-y-0', 'group/turn', className)}
      aria-labelledby={headingId}
      aria-busy={running || undefined}
      data-message-id={persistedMessageId ?? undefined}
      data-turn-status={item.status}
      data-needs-input={needsInput || undefined}
      data-highlighted={highlighted || undefined}
    >
      <h3 id={headingId} className="sr-only">
        Assistant
      </h3>

      {showProcess ? (
        <div className={CHAT_COL}>
          <ProcessLine
            live={running ? live : null}
            steps={steps}
            usage={response?.usage ?? null}
            outcome={running ? null : outcome}
            productHelp={!running && productHelp}
            failed={failed}
            log={hasLog || running ? { open: logOpen, onToggle: toggleLog, controls: logId } : null}
          />
          {hasLog || running ? (
            <RunLogList steps={steps} id={logId} hidden={!logOpen} notes={notes} onInspect={running ? null : onInspect} live={running} />
          ) : null}
        </div>
      ) : null}

      {item.status === 'error' && item.failure ? (
        <NoticeCallout
          className={cn(CHAT_COL, gap)}
          kind={item.failure.notice?.kind ?? 'provider'}
          tone="critical"
          title={item.failure.kind === 'connection_lost' ? 'Connection lost' : 'The assistant could not answer'}
          message={item.failure.message}
          actionLabel={item.failure.retryable ? 'Retry same request' : undefined}
          onAction={item.failure.retryable ? () => engine.retry(item.key) : undefined}
          secondaryLabel={item.failure.retryable ? undefined : 'Ask again'}
          onSecondary={item.failure.retryable ? undefined : () => engine.askAgain(item.key)}
          actionDisabled={busy}
        />
      ) : null}

      {calloutNotice && calloutView ? (
        <NoticeCallout
          className={cn(CHAT_COL, gap)}
          kind={calloutNotice.kind}
          tone={calloutView.tone}
          title={stoppedLocally ? undefined : calloutView.title}
          message={stoppedLocally ? LOCAL_STOP_MESSAGE : calloutNotice.message}
          body={stoppedLocally ? LOCAL_STOP_MESSAGE : calloutView.body}
          actionLabel={calloutNotice.retryable ? 'Retry' : undefined}
          onAction={calloutNotice.retryable ? () => engine.retry(item.key) : undefined}
          actionDisabled={busy}
        />
      ) : null}

      {compacted ? (
        <p
          role="note"
          className={cn(CHAT_COL, compact ? 'mt-1.5' : 'mt-2', 'inline-flex items-center gap-1.5 text-xs text-muted-foreground')}
          data-testid="answer-compacted"
        >
          <ListCollapse className="size-3.5 shrink-0" aria-hidden />
          {NOTICE_TITLE.compacted}
        </p>
      ) : null}

      {longAnswer ? (
        <AnswerContents
          className={cn(CHAT_COL, gap)}
          headings={headings}
          answerRef={answerRef}
          showJump={longAnswer}
          endRef={endRef}
        />
      ) : null}

      {command && response ? <CommandNote className={CHAT_COL} response={response} /> : null}

      {showAnswer ? (
        <div
          ref={answerRef}
          className={cn(CHAT_COL, gap, highlighted && 'rounded-sm ring-2 ring-primary/60 ring-offset-4 ring-offset-background')}
        >
          <ChatMarkdown
            text={answer}
            headingBase={3}
            citationIds={running ? null : citationIds}
            onCitation={running ? null : onCitation}
            // The first short paragraph is the answer's lead (D31); while it streams it
            // may switch to the body size once, never back.
            variant={compact ? 'default' : 'answer'}
            lead={compact ? 'compact' : 'workspace'}
            streaming={running}
            // Prose keeps its own measure from the column's START edge (D2): on the inner
            // box, since the column itself is centred and a capped column would centre too.
            className={compact ? 'text-sm' : PROSE_COL}
          />
        </div>
      ) : null}

      {clarify ? (
        <ClarifyCard
          className={cn(CHAT_COL, gap)}
          clarify={clarify}
          active={latest}
          disabled={busy}
          onPick={(text, own) => ask(text, own ? 'user' : 'clarify')}
        />
      ) : null}

      {!running && blocks.length ? (
        <div className={cn(compact ? CHAT_COL : BLOCKS_COL, '@container/blocks', compact ? 'mt-3' : 'mt-6')}>
          <React.Suspense fallback={<BlocksPlaceholder blocks={blocks} compact={compact} />}>
            <AnswerBlocks
              blocks={blocks}
              messageId={blocksMessageId}
              // The saved answer a drill leaves ("Back to answer" reopens this conversation
              // at this message); a Case Manager answer goes back to its case instead.
              answerLocation={!compact && conversationId ? { conversationId, messageId: persistedMessageId } : null}
              domId={domId}
              compact={compact}
              // One scope line for the captions several cards repeat (T8).
              shareCaptions={!compact}
              inReport={report?.blocks}
              // Visibility never follows `canAdd` or a pending request: a block already in
              // a full report must stay removable, and the clicked toggle must keep focus.
              canAddToReport={!!report && !!persistedMessageId}
              onAddToReport={report && persistedMessageId ? report.onToggleBlock : undefined}
              addDisabledReason={report && !report.canAdd ? (report.disabledReason ?? REPORT_REFUSED) : null}
              renderMarkdown={renderMarkdown}
              queryForStep={queryForStep}
            />
          </React.Suspense>
        </div>
      ) : null}

      {longAnswer ? <AnswerEnd ref={endRef} className={CHAT_COL} /> : null}

      {!running && response && !command ? (
        // The action row belongs to the answer and sits in the column, whatever its blocks'
        // widths (Round 20 D2: one edge; a block has its own ⋯).
        <div className={cn(CHAT_COL, compact ? 'mt-2' : 'mt-4', 'space-y-2')}>
          <ActionRow
            response={response}
            steps={steps}
            sources={sourceCount > 0 ? { open: sourcesOpen, onToggle: () => setSourcesOpen((open) => !open), controls: sourcesId, count: sourceCount } : null}
            copy={response.answer || null}
            copyShortcut={latest}
            rating={savedAnswer ? <FeedbackButtons state={feedback} panelId={feedbackId} /> : null}
            report={reportBinding}
            onAddToCase={canAddToCase ? openAddToCase : null}
            onAskAgain={unsaved ? null : () => engine.askAgain(item.key)}
            busy={busy}
            actionsAlwaysVisible={latest}
          />
          {savedAnswer && feedback.panelOpen ? <FeedbackPanel state={feedback} id={feedbackId} /> : null}
          {sourceCount > 0 ? (
            <SourcesDisclosure
              id={sourcesId}
              domId={domId}
              citations={citations}
              consoleLinks={consoleLinks}
              hidden={!sourcesOpen}
            />
          ) : null}
          {!compact && response.saved_report ? <SavedReportLine report={response.saved_report} /> : null}
          {!compact && !response.saved_report && response.saved_report_error ? (
            <ReportSaveErrorLine
              error={response.saved_report_error}
              conversationId={conversationId}
              messageId={persistedMessageId}
            />
          ) : null}
          {item.restored && response.truncated === true ? (
            // A saved answer whose snapshot was compacted to fit storage (SPEC A22):
            // one quiet line under its own action row, never a thread-level warning.
            <p className="text-2xs text-muted-foreground" data-testid="answer-trimmed-hint">
              {ANSWER_TRIMMED_HINT}
            </p>
          ) : null}
          {hasMemoryLine(response) ? (
            <MemoryLine response={response} onRetrySave={() => engine.retry(item.key)} retryDisabled={busy} />
          ) : null}
        </div>
      ) : null}

      {suggestions ? (
        // The answer ends in ONE list (D9): the follow-ups, then the widening rows.
        <AnswerList
          className={cn(CHAT_COL, compact ? 'mt-3' : 'mt-6')}
          followUps={shownFollowUps}
          widen={!running && latest ? chips : []}
          disabled={busy}
          onFollowUp={(text) => {
            noteFollowUpUsed();
            engine.send(text, { origin: 'follow_up' });
          }}
          onWiden={(text) => ask(text, 'follow_up')}
        />
      ) : null}

      {inspected && !inspectorHost ? (
        <React.Suspense fallback={null}>
          <LazyStepInspector
            step={inspected}
            open={inspectOpen}
            conversationId={savedAnswer ? conversationId : null}
            messageId={savedAnswer ? persistedMessageId : null}
            onOpenChange={setInspectOpen}
            returnFocus={() => inspectOpener.current}
            onAsk={(text, origin) => ask(text, origin)}
            busy={busy}
            question={question}
            questionRecency={questionRecency}
          />
        </React.Suspense>
      ) : null}

      {canAddToCase && addCaseMounted && response ? (
        <React.Suspense fallback={null}>
          <AddToCaseDialog
            open={addCaseOpen}
            onOpenChange={setAddCaseOpen}
            question={questionInContext ?? question}
            answer={response.answer}
            at={item.at}
            citations={citations}
            returnFocus={() => addCaseOpener.current ?? addCaseRef.current}
          />
        </React.Suspense>
      ) : null}
    </article>
  );
}

/**
 * "Add to case" loads on its first use, never with the page: the dialog and its snapshot
 * builder are about 9 kB the Chat route keeps for others (SPEC 9.4 M9, Round 20).
 */
const AddToCaseDialog = React.lazy(() => import('./AddToCaseDialog').then((m) => ({ default: m.AddToCaseDialog })));

/** Memoised: a settled turn re-renders only when its own props change. */
export const Message = React.memo(MessageView);
