/**
 * AnswerList: the one list an answer ends in (Round 20 CHATUI D9, SPEC 6.6).
 *
 *   Follow-ups
 *     ↳ Which of today's 40 cases are still open, and who has them?            →
 *     ───────────────────────────────────────────────────────────────────────────
 *     ↳ Compare this with the previous 7 days
 *     ⊖ Widen the search: Without the source IP filter
 *
 * Up to three follow-up rows (the latest answer only; the back-off and the viewer's switch
 * are the host's, `follow-up-backoff.ts`), then the zero-result suggestions as rows with
 * the `ZoomOut` glyph and the muted prefix "Widen the search:". The widening rows still
 * show when the viewer turned follow-ups off, and they only APPEND: they arrive after the
 * answer, so nothing before them moves. A row is a button spanning the column, at least
 * 44px tall, its glyph and text on the column edge; only its hover wash reaches 8px past
 * the column on each side. A 1px hairline, inset to the column, divides the rows and hides
 * on either side of a hovered row. A follow-up sends its text with `origin: "follow_up"`,
 * so model-suggested wording never counts as user-authored (SPEC §4.8.2); a row never
 * touches the composer draft.
 */
import { ArrowRight, CornerDownRight, ZoomOut } from 'lucide-react';

import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import type { ZeroChip } from './zero-suggestions';

/** The visible label over the follow-up rows. */
export const FOLLOW_UPS_LABEL = 'Follow-ups';
/** The group's accessible name (kept from Round 13). */
export const FOLLOW_UPS_NAME = 'Suggested follow-ups';
/** The prefix of every widening row (kept words, now a row prefix). */
export const WIDEN_PREFIX = 'Widen the search:';
/** The group's name when only widening rows show (follow-ups off or none). */
export const WIDEN_NAME = 'Ways to widen the search';

const ROW = cn(
  'group/row relative -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-start gap-3 rounded-md px-2 py-3 text-left text-base text-foreground proportional-nums',
  'transition-colors duration-ui hover:bg-hover disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none',
  focusRing,
);
/** The hairline above every row but the first, hidden beside a hovered or focused row. */
const DIVIDER =
  'before:pointer-events-none before:absolute before:inset-x-2 before:top-0 before:h-px before:bg-border hover:before:opacity-0 focus-visible:before:opacity-0 [li:hover+li>&]:before:opacity-0 [li:has(>:focus-visible)+li>&]:before:opacity-0';

function Row({
  first,
  kind,
  label,
  title,
  disabled,
  onClick,
}: {
  first: boolean;
  kind: 'follow' | 'widen';
  label: string;
  title?: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const Glyph = kind === 'widen' ? ZoomOut : CornerDownRight;
  return (
    <li>
      <button type="button" className={cn(ROW, !first && DIVIDER)} disabled={disabled} onClick={onClick} title={title} data-answer-row={kind}>
        <Glyph className="mt-[3px] size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 break-words">
          {kind === 'widen' ? <span className="text-muted-foreground">{WIDEN_PREFIX} </span> : null}
          {label}
        </span>
        <ArrowRight
          className="mt-[3px] size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity duration-ui group-hover/row:opacity-100 group-focus-visible/row:opacity-100 motion-reduce:transition-none"
          aria-hidden
        />
      </button>
    </li>
  );
}

export interface AnswerListProps {
  /** The follow-ups to offer (the host's back-off limit already applied, at most 3). */
  followUps: readonly string[];
  /** The zero-result suggestions (after the follow-ups, append only). */
  widen?: readonly ZeroChip[];
  disabled?: boolean;
  onFollowUp: (text: string) => void;
  onWiden: (question: string) => void;
  className?: string;
}

export function AnswerList({ followUps, widen = [], disabled = false, onFollowUp, onWiden, className }: AnswerListProps) {
  const shown = followUps.slice(0, 3);
  if (!shown.length && !widen.length) return null;
  return (
    <div role="group" aria-label={shown.length ? FOLLOW_UPS_NAME : WIDEN_NAME} className={className} data-testid="answer-suggestions">
      {shown.length ? (
        <p className="mb-1 text-xs font-medium text-muted-foreground" aria-hidden data-testid="follow-ups-label">
          {FOLLOW_UPS_LABEL}
        </p>
      ) : null}
      <ul className="flex flex-col">
        {shown.map((text, index) => (
          <Row key={`f${index}-${text}`} first={index === 0} kind="follow" label={text} disabled={disabled} onClick={() => onFollowUp(text)} />
        ))}
        {widen.map((chip, index) => (
          <Row
            key={`w-${chip.question}`}
            first={shown.length === 0 && index === 0}
            kind="widen"
            label={chip.label}
            title={chip.question}
            disabled={disabled}
            onClick={() => onWiden(chip.question)}
          />
        ))}
      </ul>
    </div>
  );
}
