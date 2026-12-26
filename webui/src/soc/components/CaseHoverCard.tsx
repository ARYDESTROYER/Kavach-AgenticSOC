import * as React from 'react';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@/ui/hover-card';
import type { Case } from '@/lib/types';
import { humanizeToken } from '@/lib/format';
import { cn } from '@/lib/cn';
import { CaseStatus, severityBand } from './badges';
import { AiVerdictWord, ConfidenceFigure, OutcomeWord, RiskFigure } from './fact-words';
import { SeverityWord } from './SeverityWord';
import { canonicalVerdict, caseOutcome } from './outcome';
import { ProvenanceTag, severityProvenance } from './ProvenanceTag';
import { InlineCode } from './CodeBlock';
import { TimeText } from './TimeText';

export interface CaseHoverCardProps {
  /** The case to preview. */
  case: Case;
  /** The trigger element (e.g. the Case ID link / title cell). */
  children: React.ReactNode;
  openDelay?: number;
  closeDelay?: number;
  /**
   * Hold the preview CLOSED and refuse every open transition while true.
   *
   * A consumer that opens a case sheet from this very trigger needs it. Radix's hover card
   * arms its open timer on pointer-enter AND again on focus, overwriting the timer id
   * without clearing the first (`@radix-ui/react-hover-card` `handleOpen`) — so a single
   * click leaks a timer that the following blur never cancels. It fires a moment later and
   * pops the preview OVER the sheet the click just opened, where, as a dismissable layer
   * stacked above it, it swallows the first Escape the operator presses.
   *
   * Defaults to false, which is behaviour-identical to the uncontrolled card this
   * replaced, so a consumer that does not opt in is unaffected.
   */
  forceClosed?: boolean;
  side?: React.ComponentPropsWithoutRef<typeof HoverCardContent>['side'];
  align?: React.ComponentPropsWithoutRef<typeof HoverCardContent>['align'];
  sideOffset?: number;
  collisionPadding?: number;
  className?: string;
}

/**
 * Hover preview of a case — a compact summary card shown when the cursor rests on
 * a case reference (the Cases-table title cell, a Scans card, etc.). All
 * case-derived text is UNTRUSTED and rendered as plain text / InlineCode only.
 */
export function CaseHoverCard({
  case: c,
  children,
  openDelay = 280,
  closeDelay = 180,
  forceClosed = false,
  side,
  align = 'start',
  sideOffset,
  collisionPadding,
  className,
}: CaseHoverCardProps) {
  // Make the trigger keyboard-focusable so the preview is reachable on FOCUS, not only
  // on hover (WCAG 1.4.13 / 2.1.1) — Radix HoverCard opens on trigger focus too.
  // Consumers commonly pass a non-focusable <span>/<div>, so default tabIndex=0 unless
  // the child already sets one (e.g. it is itself a button/link).
  const trigger =
    React.isValidElement(children) &&
    (children.props as { tabIndex?: number }).tabIndex === undefined
      ? React.cloneElement(children as React.ReactElement<{ tabIndex?: number }>, { tabIndex: 0 })
      : children;

  // Mirror the Cases-list SEVERITY resolution so the hover preview tells the SAME
  // provenance story (Round-7 #9b/#12): prefer the backend advisory `severity_band`,
  // else derive from the deterministic `risk_score` via the ONE `severityBand` ladder.
  // WHO graded it is carried separately in `severity_source` → the ProvenanceTag flips
  // per case (SIEM-asserted vs code-derived).
  const severityBandValue =
    severityBand(c.severity_band) ??
    severityBand(typeof c.risk_score === 'number' ? c.risk_score : null);

  // Controlled so `forceClosed` can REFUSE an open, including one already in flight on a
  // leaked Radix timer (see the prop's note). With `forceClosed` false this is
  // behaviour-identical to the uncontrolled card: Radix still drives every hover, focus
  // and dismiss transition through `onOpenChange`.
  const [open, setOpen] = React.useState(false);
  // Round 12 (D15): the outcome of record — the analyst's classification once a human
  // classified the case, the attributed AI assessment otherwise.
  const outcome = caseOutcome(c);
  const humanOutcome = outcome.source === 'analyst' || outcome.source === 'analyst_policy' ||
    outcome.source === 'analyst_unrecorded';
  React.useEffect(() => {
    if (forceClosed) setOpen(false);
  }, [forceClosed]);

  // Round 12 (CM-9): a preview must never float ABOVE a case sheet or dialog. Activating
  // the trigger (it usually opens that sheet) closes the card and refuses re-opens for a
  // moment — Radix can leak an open timer on click (see `forceClosed`) — and no open is
  // accepted while a modal dialog that does not contain this trigger is on screen. This
  // covers every consumer, including the ones that do not pass `forceClosed`.
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const suppressUntilRef = React.useRef(0);
  const suppress = React.useCallback(() => {
    suppressUntilRef.current = Date.now() + 1500;
    setOpen(false);
  }, []);
  const blockedByModal = React.useCallback((): boolean => {
    if (typeof document === 'undefined') return false;
    const dialogs = document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');
    for (const dialog of Array.from(dialogs)) {
      if (!triggerRef.current || !dialog.contains(triggerRef.current)) return true;
    }
    return false;
  }, []);

  return (
    <HoverCard
      open={forceClosed ? false : open}
      onOpenChange={(next) => {
        if (forceClosed) return;
        if (next && (Date.now() < suppressUntilRef.current || blockedByModal())) return;
        setOpen(next);
      }}
      openDelay={openDelay}
      closeDelay={closeDelay}
    >
      <HoverCardTrigger
        asChild
        ref={(node: HTMLElement | null) => {
          triggerRef.current = node;
        }}
        onClick={suppress}
        onKeyDown={(event: React.KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') suppress();
        }}
      >
        {trigger}
      </HoverCardTrigger>
      <HoverCardContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn('w-96', className)}
      >
        <div className="flex items-center justify-between gap-2">
          {/* The full display id (the queue row may middle-ellipsise it). */}
          <span className="min-w-0 break-all font-mono text-xs text-muted-foreground">
            {c.case_number || c.case_id}
          </span>
          <CaseStatus status={c.status} size="sm" />
        </div>
        {c.title ? (
          <div className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug">{c.title}</div>
        ) : null}
        {humanOutcome ? (
          <p data-testid="case-hover-outcome" className="mt-1 text-xs font-medium text-foreground">
            {outcome.headline}
          </p>
        ) : null}

        {/* Round 21 (UIG1, SPEC 4.4.2): the facts as glyph and words, 12px apart. The outcome
            of record (a person's, an automatic close, or its review) replaces the old outcome
            and "Auto-closed by AI" chips; an automatic close is still decide()'s call (#3). */}
        <div data-testid="case-hover-facts" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {severityBandValue ? (
            <span className="inline-flex items-center gap-1">
              <SeverityWord severity={severityBandValue} />
              <ProvenanceTag kind={severityProvenance(c.severity_source)} variant="icon" />
            </span>
          ) : null}
          {outcome.source !== 'pending' ? <OutcomeWord outcome={outcome} /> : null}
          {/* The confidence qualifies the verdict, so it rides with it ("AI verdict True
              positive 51%"), as in the case header; alone it never wraps onto a line of its own
              after the risk. Without a verdict it is its own figure. */}
          {c.verdict ? (
            <AiVerdictWord verdict={c.verdict} confidence={c.confidence} labelled={outcome.source !== 'pending'} />
          ) : null}
          {typeof c.risk_score === 'number' ? <RiskFigure score={c.risk_score} /> : null}
          {!canonicalVerdict(c.verdict) && typeof c.confidence === 'number' ? (
            <ConfidenceFigure confidence={c.confidence} suffix=" confidence" className="text-xs" />
          ) : null}
        </div>

        {c.entity?.value ? (
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span>{humanizeToken(c.entity.type)}</span>
            <InlineCode>{c.entity.value}</InlineCode>
          </div>
        ) : null}

        {c.summary ? (
          <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground">{c.summary}</p>
        ) : null}

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-2 text-2xs text-muted-foreground">
          <span className="min-w-0 truncate">{c.source_name ? c.source_name : 'Case'}</span>
          <span className="shrink-0 whitespace-nowrap">
            Updated <TimeText kind="relative" value={c.updated_at || c.created_at} />
          </span>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

export default CaseHoverCard;
