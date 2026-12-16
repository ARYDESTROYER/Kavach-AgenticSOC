/**
 * StarterCard: one start tile on the new-chat start screen (SPEC-chat §5.2, §5.6; Round 20
 * CHATUI D7, D37, 6.4).
 *
 * A `button` on the Console's panel surface (`.surface-panel`, 14px corners, tinted, no
 * border and no shadow; hover `bg-hover`, pressed `bg-accent`, both the panel's own, and
 * the shared focus ring), a column of three lines with 4px between: the family EYEBROW
 * (the family icon at 14px and the family name the server sends as `ChatStarter.label`,
 * muted and `aria-hidden`: the question names the card), the QUESTION (for a `send` card
 * exactly what will be sent; a long id or hash breaks where its line ends,
 * `softBreakLongTokens` with `fit`), and at the foot the muted REASON after a decorative
 * urgency dot (critical or attention; the words carry the meaning).
 *
 * From two columns (`fixed`) every tile is one fixed height, 104px, whatever its eyebrow,
 * reason or dot: the question is clamped to two lines and the reason to one, visually only
 * (the question span holds the whole text, so the accessible name is complete), and the
 * tooltip shows the whole question and reason. One column (a phone) keeps each tile's own
 * height with no clamp. Under `prefers-contrast: more` the tile gains a strong border
 * (the panel's own rule) and forced colours a `CanvasText` edge.
 *
 * The Hide button (24px, "Hide for a day") sits in the top-right corner, shown on hover
 * and while the card has KEYBOARD focus (opacity, never `visibility`), always on a touch
 * screen, and is out of the tab order: keyboard users press Delete or Backspace on the
 * card (the grid handles it), and Ctrl+Z (⌘Z) brings the card back while Undo is
 * offered. A paused card has no Hide button and declares no keys.
 *
 * Every string is server text rendered as React text only (#9): no HTML, no Markdown,
 * no link built from a value.
 */
import * as React from 'react';
import { X } from 'lucide-react';

import type { ChatStarter } from '@/lib/types';
import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';
import { ariaKeyShortcuts } from '../shortcuts/shortcut-list';
import { softBreakLongTokens } from './soft-breaks';
import { starterIcon } from './starter-icons';

/** The Hide button's tooltip and accessible name stem (§5.5). */
export const HIDE_FOR_A_DAY = 'Hide for a day';

/**
 * A hideable card's `aria-keyshortcuts`, from the shortcut sheet's own entries:
 * "Delete Backspace Control+Z Meta+Z".
 */
export const STARTER_CARD_KEYSHORTCUTS = ariaKeyShortcuts('hide-suggestion', 'undo-hide-suggestion');

/** The tile's resting look (shared with the skeleton so both keep one surface). */
export const STARTER_CARD_FRAME = 'surface-panel rounded-xl';

/** From two columns every tile is this one height (104px, Round 20 6.4). */
export const STARTER_TILE_HEIGHT = 'h-[6.5rem]';

export interface StarterCardProps {
  starter: ChatStarter;
  /** Roving tab stop: 0 for the one card in the tab order, -1 for the rest. */
  tabIndex: 0 | -1;
  /** A turn runs, a thread restores or a promptbook runs: shown but not usable. */
  disabled?: boolean;
  /** From two columns: one fixed height, the question in two lines, a tooltip. */
  fixed?: boolean;
  onActivate: (starter: ChatStarter) => void;
  /** Hide this card for a day; omitted: no Hide button. */
  onHide?: (starter: ChatStarter) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  onFocus?: () => void;
}

export const StarterCard = React.forwardRef<HTMLButtonElement, StarterCardProps>(function StarterCard(
  { starter, tabIndex, disabled = false, fixed = false, onActivate, onHide, onKeyDown, onFocus },
  ref,
) {
  const baseId = React.useId();
  const questionId = `${baseId}-q`;
  const reasonId = `${baseId}-r`;
  const Icon = starterIcon(starter.id);
  const reason = starter.reason || starter.description || '';
  const urgency = starter.urgency ?? 'none';
  const family = (starter.label ?? '').trim();
  const hideable = !!onHide && !disabled;

  const card = (
    <button
      ref={ref}
      type="button"
      tabIndex={tabIndex}
      aria-labelledby={questionId}
      aria-describedby={reason ? reasonId : undefined}
      aria-disabled={disabled || undefined}
      // Delete or Backspace on the card hides it for a day, Ctrl+Z (⌘Z) undoes that
      // (the start stack handles the keys).
      aria-keyshortcuts={hideable ? STARTER_CARD_KEYSHORTCUTS : undefined}
      data-starter={starter.id}
      data-starter-key={starter.key ?? undefined}
      data-tile={fixed ? 'fixed' : 'natural'}
      onClick={() => {
        if (!disabled) onActivate(starter);
      }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      className={cn(
        'flex h-full w-full flex-col items-stretch gap-1 px-4 py-3 text-left transition-colors duration-ui',
        STARTER_CARD_FRAME,
        fixed && STARTER_TILE_HEIGHT,
        'hover:bg-hover active:bg-accent',
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-[hsl(var(--panel))]',
        'forced-colors:border forced-colors:border-[CanvasText]',
        focusRing,
      )}
    >
      {/* The family: decorative here, the question names the card (D37). */}
      <span aria-hidden="true" className={cn('flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground', hideable && 'pr-6')} data-testid="starter-eyebrow">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {family ? <span className={cn('min-w-0', fixed ? 'truncate' : 'break-words')}>{family}</span> : null}
      </span>
      {/* Proportional numerals: the question and reason are prose (tabular ones set hyphens wide). */}
      <span
        id={questionId}
        className={cn(
          'block break-words text-base font-medium text-foreground proportional-nums text-pretty',
          fixed && 'line-clamp-2',
        )}
      >
        {softBreakLongTokens(starter.prompt, { fit: true })}
      </span>
      {reason ? (
        <span id={reasonId} className="mt-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground proportional-nums">
          {urgency !== 'none' ? (
            <span
              aria-hidden="true"
              data-urgency={urgency}
              className={cn('size-1.5 shrink-0 rounded-full', urgency === 'critical' ? 'bg-critical' : 'bg-warning')}
            />
          ) : null}
          <span className={cn('min-w-0', fixed ? 'truncate' : 'break-words')}>{softBreakLongTokens(reason, { fit: true })}</span>
        </span>
      ) : null}
    </button>
  );

  return (
    <div className="group relative h-full">
      {fixed ? (
        <Tooltip>
          <TooltipTrigger asChild>{card}</TooltipTrigger>
          {/* The whole question and reason, which the fixed tile may clamp. */}
          <TooltipContent side="bottom" className="max-w-sm break-words">
            <span className="block">{starter.prompt}</span>
            {reason ? <span className="mt-0.5 block text-muted-foreground">{reason}</span> : null}
          </TooltipContent>
        </Tooltip>
      ) : (
        card
      )}
      {hideable ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`${HIDE_FOR_A_DAY}: ${starter.prompt}`}
              onClick={() => onHide?.(starter)}
              className={cn(
                'absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground',
                'opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100 group-has-[:focus-visible]:opacity-100',
                'focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
                focusRing,
              )}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{HIDE_FOR_A_DAY}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
});
