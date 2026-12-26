/**
 * StartLayout: the two views of the start stack and the trust line (Round 20 CHATUI D7,
 * D16, D22, D37, SPEC 5.1, 5.2, 6.4). One controller (`useStartStack`, owned by
 * ChatWorkspace) drives both views wherever they sit.
 *
 * HERO (a new chat with room for it, 5.2), centred on the axis:
 *
 *                         [mark 40]
 *                    Good morning, Priya                         text-4xl
 *  Since 09:12 (UTC): 40 new cases (6 critical) and 1 new campaign.    the line slot
 *   +-- composer (the same 88px composer as in a conversation) --+   (the dock)
 *                Answers can be wrong. Check the evidence.           trust line
 *   [tile 104px][tile 104px]                                         2 x 2, gap 12px
 *   [tile      ][tile      ]
 *      (Investigate) (Hunt) (Posture) (Report) (Learn the app) (All prompts)
 *
 * The head has a FIXED height with its content top-aligned and the line slot reserved
 * for two lines (three below a 45rem conversation, where the server's 160-character
 * catch-up can wrap to three), so nothing that loads later moves the composer: the
 * greeting, one line or two, a hidden card's clause leaving the line. Everything below
 * the composer grows downward.
 *
 * DOCKED (phones, short screens, a transcript header, D22): the Round 13 bottom-anchored
 * stack above the docked composer, start-aligned, with the 32px mark (visually hidden
 * below a 600px lane height, as the greeting is below 480px), the greeting at 24/30, the
 * line at 14px, one column of three tiles below 560px or two by two from 560px, the
 * pills (scrolling sideways under their right-edge fade below 560px), and the trust line
 * 8px under the composer.
 */
import { RotateCcw } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { PROMPTBOOK_RUNNING_REASON } from '../composer/PromptRunner';
import { AssistantMark } from '../message/AssistantMark';
import { CatchUpLine } from '../starters/CatchUpLine';
import { CategoryPills } from '../starters/CategoryPills';
import { greetingLine } from '../starters/greeting';
import { STARTER_CARD_FRAME, STARTER_TILE_HEIGHT, StarterCard } from '../starters/StarterCard';
import { TWO_COLUMNS_FROM, skeletonQuestionLines, starterHideKey, type StartColumns, type StartStack } from '../starters/useStartStack';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

/** §5.2 second line when there is no catch-up line. */
export const CAPABILITY_LINE = 'Ask about cases, logs, metrics or this console.';
/** §3.11 read failure. */
export const STARTERS_LOAD_ERROR = "Couldn't load suggestions.";
/** D16: under the start composer, hero and docked alike. */
export const TRUST_LINE = 'Answers can be wrong. Check the evidence.';

/**
 * The hero's head: 9.5rem (152px: the mark 40, 20, the greeting 36, 8, two 24px lines),
 * 11rem (176px, three lines) below a 45rem conversation. A literal, so Tailwind sees it.
 */
export const HERO_HEAD = 'h-[11rem] @[45rem]:h-[9.5rem]';
/** The hero's line slot: two 24px lines, three below a 45rem conversation. */
export const HERO_LINE_SLOT = 'min-h-[4.5rem] @[45rem]:min-h-12';

const GRID_COLUMNS: Record<StartColumns, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2' };

/**
 * The grid's classes: from two columns every tile is one fixed height (104px), so the
 * rows are too; one column keeps each card's own height (§5.2 phone budget).
 */
export function startGridClass(columns: StartColumns): string {
  return cn('grid gap-3', GRID_COLUMNS[columns]);
}

/**
 * The one-column skeleton's line boxes: the eyebrow, the question's lines at text-base
 * and the reason line at text-xs (each one line tall, `1lh`), so its height follows the
 * type tokens.
 */
function SkeletonLines({ lines }: { lines: number }) {
  return (
    <>
      <span className="block h-[1lh] text-xs" />
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className={cn('block h-[1lh] text-base', index === 0 && 'mt-1')} />
      ))}
      <span className="mt-1 block h-[1lh] text-xs" />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* The head.                                                                   */
/* -------------------------------------------------------------------------- */

export interface StartHeadProps {
  stack: StartStack;
  variant: 'hero' | 'docked';
  className?: string;
}

export function StartHead({ stack, variant, className }: StartHeadProps) {
  const hero = variant === 'hero';
  const { catchUp, paused, shortLane, onActivate } = stack;
  const line = catchUp ? (
    <CatchUpLine catchUp={catchUp} zone={stack.zone} onSend={onActivate} disabled={paused} align={hero ? 'center' : 'start'} />
  ) : (
    <p
      className={cn(
        'text-muted-foreground',
        hero ? 'text-center text-md leading-6 text-pretty' : 'text-base',
        !hero && stack.reserveCatchUp && 'min-h-[2lh]',
      )}
    >
      {CAPABILITY_LINE}
    </p>
  );
  if (hero) {
    return (
      <div
        ref={stack.setHeadNode}
        className={cn('flex w-full min-w-0 flex-col items-center proportional-nums', HERO_HEAD, className)}
        data-testid="chat-start-head"
        data-variant="hero"
      >
        <AssistantMark size={40} />
        <h3 id={stack.headingId} className="mt-5 text-balance text-center text-4xl text-foreground">
          {greetingLine(stack.name)}
        </h3>
        {/* The slot is reserved: one line or two (three below 45rem) never move the
            composer under it (D8 (b)). */}
        <div className={cn('mt-2 w-full', HERO_LINE_SLOT)} data-testid="chat-start-line">
          {line}
        </div>
      </div>
    );
  }
  return (
    <div ref={stack.setHeadNode} className={cn('w-full min-w-0', className)} data-testid="chat-start-head" data-variant="docked">
      <AssistantMark size={32} className={cn(stack.markHidden && 'sr-only')} />
      <h3
        id={stack.headingId}
        className={cn('text-3xl text-foreground', shortLane ? 'sr-only' : stack.markHidden ? undefined : 'mt-4')}
      >
        {greetingLine(stack.name)}
      </h3>
      <div className={shortLane ? undefined : 'mt-1.5'}>{line}</div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The body.                                                                   */
/* -------------------------------------------------------------------------- */

export interface StartBodyProps {
  stack: StartStack;
  variant: 'hero' | 'docked';
  className?: string;
}

export function StartBody({ stack, variant, className }: StartBodyProps) {
  const hero = variant === 'hero';
  const {
    columns,
    count,
    width,
    visible,
    loading,
    showError,
    waiting,
    retryBusy,
    paused,
    bookRunning,
    skeletonHeights,
    activeIndex,
    onActivate,
  } = stack;
  const fixed = columns > 1;
  return (
    <div ref={stack.setBodyNode} className={cn('w-full min-w-0 proportional-nums', className)} data-testid="chat-start-body" data-variant={variant}>
      {showError ? (
        <div className={cn('mt-5 flex flex-wrap items-center gap-x-3 gap-y-2', hero && 'justify-center')} data-testid="starters-error">
          <p className="text-sm text-muted-foreground">{STARTERS_LOAD_ERROR}</p>
          <Button
            ref={stack.retryButtonRef}
            type="button"
            size="sm"
            variant="outline"
            onClick={stack.onRetry}
            onBlur={stack.onRetryBlur}
            aria-disabled={retryBusy || undefined}
            aria-busy={retryBusy || undefined}
            className={cn(retryBusy && 'cursor-progress opacity-60')}
          >
            <RotateCcw aria-hidden />
            Retry
          </Button>
        </div>
      ) : loading || waiting ? (
        // The grid's box is reserved from the first frame (D8 (c)): unseen while the read
        // usually lands, then static frames at the tiles' height (Round 21, UIL L2) with a
        // region of the chat wait over them, "Loading suggestions" while it holds the ring.
        // `waiting` covers the read that has not started (the conversation list unread):
        // the box is laid out then too, so the docked start does not move when it starts.
        <div className="relative">
          <div
            ref={waiting ? undefined : stack.setSkeletonGrid}
            aria-hidden="true"
            data-testid={waiting ? 'starter-grid-reserve' : 'starter-skeletons'}
            data-skeleton-height={fixed ? 'fixed' : skeletonHeights ? 'measured' : 'estimated'}
            className={cn('mt-5', startGridClass(columns), waiting && 'invisible')}
          >
            {Array.from({ length: count }, (_, index) => (
              <div
                key={index}
                className={cn(STARTER_CARD_FRAME, 'px-4 py-3', fixed && STARTER_TILE_HEIGHT)}
                style={!fixed && skeletonHeights ? { height: skeletonHeights[index] } : undefined}
              >
                {fixed || skeletonHeights ? null : <SkeletonLines lines={skeletonQuestionLines(width, columns, index)} />}
              </div>
            ))}
          </div>
          {waiting ? null : (
            <RegionLoadingState
              page="chat"
              layout="table"
              label="Loading suggestions"
              className="pointer-events-none absolute inset-x-0 bottom-0 top-5 min-h-0"
            />
          )}
        </div>
      ) : visible.length ? (
        <div className="mt-5" data-testid="starter-grid-floor">
          <ul
            ref={stack.setGrid}
            aria-label="Suggested questions"
            data-tour="chat.starters"
            aria-describedby={bookRunning ? stack.reasonId : undefined}
            className={startGridClass(columns)}
          >
            {visible.map((starter, index) => (
              // Round 21 (TOUR S19): on a phone the chat tour's suggestions step rings the first
              // card, since the list is taller than the room the step leaves.
              <li
                key={starterHideKey(starter)}
                className="min-w-0 animate-in fade-in-0 duration-200 ease-spring"
                data-testid="starter-card"
                data-tour="chat.starter"
              >
                <StarterCard
                  ref={stack.cardRef(index)}
                  starter={starter}
                  tabIndex={index === activeIndex ? 0 : -1}
                  disabled={paused}
                  fixed={fixed}
                  onActivate={onActivate}
                  onHide={(chosen) => stack.hide(chosen, index)}
                  onKeyDown={stack.onCardKeyDown(index, starter)}
                  onFocus={() => stack.onCardFocus(index)}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {bookRunning && visible.length > 0 && !showError && !loading ? (
        <p id={stack.reasonId} className={cn('mt-2 text-xs text-muted-foreground', hero && 'text-center')}>
          {PROMPTBOOK_RUNNING_REASON}
        </p>
      ) : null}
      <CategoryPills
        context={stack.context}
        narrow={!hero && width > 0 && width < TWO_COLUMNS_FROM}
        align={hero ? 'center' : 'start'}
        className={hero ? 'mt-3' : 'mt-4'}
      />

      {/* The grid's floor less its height, under the pills (the stack's last box), only
          while cards show: the greeting, the catch-up line and the cards' top hold still,
          and the last card stays above the pills (closing pass). */}
      {stack.spare > 0 && visible.length > 0 && !loading && !showError ? (
        <div aria-hidden="true" data-testid="starter-spare" style={{ height: stack.spare }} />
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The trust line.                                                             */
/* -------------------------------------------------------------------------- */

/** D16: one quiet line 8px under the start composer, hero and docked alike. */
export function TrustLine({ className }: { className?: string }) {
  return (
    <p className={cn('pt-2 text-center text-xs text-muted-foreground', className)} data-testid="chat-trust-line">
      {TRUST_LINE}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/* The docked composition.                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The docked start: head and body in one section labelled by the greeting, laid out but
 * unseen while it waits for its cards (`invisible` keeps its layout, so its width is
 * measured and the grid lands at the right column count), fading in once when shown.
 */
export function DockedStart({ stack, className }: { stack: StartStack; className?: string }) {
  return (
    <section
      aria-labelledby={stack.headingId}
      data-testid="chat-start"
      data-columns={stack.columns}
      data-layout="docked"
      data-waiting={stack.waiting || undefined}
      className={cn(
        // `flow-root`: the narrow pill row's negative block margin (room for its focus rings
        // inside its scroll clip) stays inside the stack, so the stack's edge is the pills'.
        'flow-root w-full proportional-nums',
        stack.waiting ? 'invisible' : stack.waited && 'animate-in fade-in-0 duration-200 ease-spring',
        className,
      )}
    >
      <StartHead stack={stack} variant="docked" />
      <StartBody stack={stack} variant="docked" />
    </section>
  );
}

/** The hero's head and body render outside one section; they still fade in once, together. */
export function heroRevealClass(stack: StartStack): string | false {
  return stack.waiting ? 'invisible' : stack.waited && 'animate-in fade-in-0 duration-200 ease-spring';
}

