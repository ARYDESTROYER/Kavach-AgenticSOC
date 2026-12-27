/**
 * CatchUpLine: "Since 09:12 (UTC): 5 new cases (2 critical), 1 of your cases changed and
 * Wazuh quiet for 3 hours." (SPEC-chat §3.6, §5.2, §5.6).
 *
 * The server words every clause and keeps the whole line within 160 characters; this
 * renders it in that shape, naming the operator zone after a clock label (Round 21 UIG2-D4)
 * and, with that suffix counted, dropping clauses from the end as the server does. It is a
 * `p` whose clauses are inline buttons, each named by its clause text and described by the
 * question it sends (a hidden description, so the paragraph reads once). Clicking a clause sends that question as a starter
 * (`origin: "starter"`). Nothing here is a live region: a refresh is never announced.
 *
 * Two placements: the start screen's second line (`home`), and one quiet line above the
 * composer in an open conversation (`thread`), which adds a Hide button. All text is
 * server text rendered as React text only (#9). The descriptions sit outside the
 * paragraph (hidden), so copying the line copies only what it shows.
 */
import * as React from 'react';
import { X } from 'lucide-react';

import type { ChatCatchUp, ChatStarter } from '@/lib/types';
import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';

/** The server's budget for the whole line, in characters (`CATCHUP_LINE_MAX_CHARS`). */
export const CATCHUP_LINE_MAX_CHARS = 160;

/**
 * " (UTC)" after a label that holds a clock ("10:48", "yesterday 18:40"), naming the operator
 * zone the server wrote it in (Round 21 UIG2-D4); empty for a day label ("12 Oct") or no zone.
 */
export function catchUpZoneSuffix(sinceLabel: string, zone: string | null | undefined): string {
  return zone && /\d\d:\d\d/.test(sinceLabel) ? ` (${zone})` : '';
}

/**
 * The clauses that fit the 160-character budget with the zone suffix counted, dropping from the
 * end as the server does; one clause always stays.
 */
export function clausesWithinBudget<T extends { text: string }>(lead: string, clauses: readonly T[]): T[] {
  let kept = clauses.slice();
  const length = (list: readonly T[]) =>
    lead.length + list.reduce((sum, c, i) => sum + separator(i, list.length).length + c.text.length, 0) + 1;
  while (kept.length > 1 && length(kept) > CATCHUP_LINE_MAX_CHARS) kept = kept.slice(0, -1);
  return kept;
}

export interface CatchUpLineProps {
  catchUp: ChatCatchUp;
  /** The IANA zone the label was written in; named after a clock label (UIG2-D4). */
  zone?: string | null;
  /** Send the clause's question (the host calls `engine.send(prompt, {origin: 'starter'})`). */
  onSend: (starter: ChatStarter) => void;
  /** A turn runs or a thread restores: the clauses are shown but not usable. */
  disabled?: boolean;
  variant?: 'home' | 'thread';
  /** `home` only: the hero centres the line at 15/24 (Round 20 6.2); the docked start keeps 14px. */
  align?: 'start' | 'center';
  /** `thread` only: the Hide button. */
  onHide?: () => void;
  className?: string;
}

/** "a", "a and b", "a, b and c" (the server's own join). */
function separator(index: number, count: number): string {
  if (index === 0) return '';
  return index === count - 1 ? ' and ' : ', ';
}

/**
 * A clause button (Round 20 6.2): foreground at 500 weight, underlined 1px at 55% of the
 * strong border, 4px under the text, so it reads as the thing to press.
 */
export const CATCH_UP_CLAUSE =
  'inline rounded-sm font-medium text-foreground underline decoration-border-strong/55 decoration-1 underline-offset-4 hover:decoration-foreground';

export function CatchUpLine({ catchUp, zone = null, onSend, disabled = false, variant = 'home', align = 'start', onHide, className }: CatchUpLineProps) {
  const baseId = React.useId();
  const lead = `Since ${catchUp.since_label}${catchUpZoneSuffix(catchUp.since_label, zone)}: `;
  const clauses = clausesWithinBudget(lead, catchUp.clauses);
  if (!clauses.length) return null;
  const line = (
    <p
      className={cn(
        // Proportional numerals: the line is prose (tabular ones set hyphens wide).
        variant === 'home'
          ? align === 'center'
            ? 'text-center text-md leading-6 text-pretty text-muted-foreground proportional-nums'
            : 'text-base text-muted-foreground proportional-nums'
          : 'min-w-0 flex-1 text-sm text-muted-foreground proportional-nums',
        variant === 'home' && className,
      )}
      data-testid={variant === 'home' ? 'catch-up-line' : 'thread-catch-up-line'}
    >
      {lead}
      {clauses.map((clause, index) => {
        const describedBy = `${baseId}-c${index}`;
        return (
          <React.Fragment key={clause.starter.key ?? `${clause.starter.id}-${index}`}>
            {separator(index, clauses.length)}
            <button
              type="button"
              aria-disabled={disabled || undefined}
              aria-describedby={describedBy}
              data-starter={clause.starter.id}
              onClick={() => {
                if (!disabled) onSend(clause.starter);
              }}
              className={cn(
                variant === 'home' ? CATCH_UP_CLAUSE : 'inline rounded-sm font-medium text-foreground underline-offset-4 hover:underline',
                'aria-disabled:cursor-not-allowed aria-disabled:no-underline aria-disabled:opacity-60',
                focusRing,
              )}
            >
              {clause.text}
            </button>
          </React.Fragment>
        );
      })}
      .
    </p>
  );
  // The question each clause sends, read as its description (never shown).
  const descriptions = (
    <div hidden>
      {clauses.map((clause, index) => (
        <span key={clause.starter.key ?? `${clause.starter.id}-${index}`} id={`${baseId}-c${index}`}>
          {clause.starter.prompt}
        </span>
      ))}
    </div>
  );
  if (variant === 'home') {
    return (
      <>
        {line}
        {descriptions}
      </>
    );
  }
  return (
    <div className={cn('flex items-start gap-2', className)} data-testid="thread-catch-up">
      {line}
      {descriptions}
      {onHide ? (
        <button
          type="button"
          onClick={onHide}
          aria-label="Hide this summary"
          className={cn(
            '-mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-hover hover:text-foreground',
            focusRing,
          )}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
