/**
 * CaseHeaderMeta: the case header's meta strip (Round 12, CM-2; Round 15, SPEC D8.2;
 * Round 16, SPEC §4.4 WP03, [cmux] §5.3).
 *
 * One 24px line under the title that never wraps. Its items, in priority order: the case
 * number with its copy control, severity, the STATUS while the case is open or the
 * OUTCOME of record once it ended (never both, the same rule as a queue row), the risk
 * (its explanation one hover or click away), the AI verdict (the decision's explanation)
 * with the AI run chip right after it, the owner (its one editable home:
 * quick reassign and "Assign to me"), the SLA while the case is open, and the review chip
 * on a pending auto-close sample.
 *
 * Items hide by container query in reverse priority, so the line stays one line in a
 * narrow pane: the review chip below 44rem, the SLA below 52rem, the AI verdict below
 * 40rem (below 48rem while the AI run chip shows) and the risk below 30rem. The owner control never hides (only its name,
 * below 44rem): it is the owner's editable home and the anchor of the M shortcut. A hidden
 * SLA stays in the inspector's Signal section; the review sentence is the Summary's first
 * block. Tags, the campaign, Ask AI and the Sample mark live in the inspector.
 *
 * On a short line the status words (or the outcome) give way last (WP16): the owner's name
 * truncates first, down to its disk, then the verdict's words, down to the verdict's
 * floor, then the start of a long case number (its end stays whole), and the status words
 * only once all three are at their minimum (`META_SHRINK`). The outcome's `Analyst` tag
 * goes before its words, and its words truncate with an ellipsis, never cut
 * (`META_OUTCOME`). No item that can take focus ever shrinks to nothing: an item that no
 * longer fits hides by container query, so it leaves the tab order and the accessibility
 * tree with its box (XFUI3).
 *
 * While an AI run is under way the AI verdict is dimmed ("Previous verdict. The running
 * investigation replaces it." leads its hover line). The run chip keeps its words, "AI
 * working · 0:42", "AI queued" and then "AI finished" (or "AI stopped"), on every strip of
 * 30rem or wider; below that it shows its mark with the word "AI" (FXB), the items sit
 * closer and the status glyph gives way to the mark, so the status words truncate before
 * the chip does. While the chip is on the strip, lower-priority items make room first
 * (`META_RUN_ROOM`): the verdict's label word, the whole verdict below a 48rem pane, the
 * owner's name below a 56rem pane, and the SLA and the review chip below 64rem. The status
 * words never vanish (`META_SHRINK`).
 *
 * Round 21 (UIG1, SPEC 4.4.4): every fact on the strip is a glyph and words, never a chip:
 * the severity word ("Critical severity"), the outcome's actor glyph and words, the risk
 * figure with its band word ("Risk 21 Low") and the AI verdict's words. Only the review chip
 * stays a chip (it is a button). Every container-query threshold, shrink weight, data
 * attribute and give-way order below is unchanged.
 *
 * The case number is the line's anchor and never hides. A long one (an operator's
 * template, or the internal id of a case without a number) ends in a middle ellipsis on a
 * short line, its last six characters kept whole; its whole value is its hover title and
 * what assistive technology reads (`META_CASE_NUMBER`).
 *
 * SECURITY (#9): every case-derived value (id, owner) renders as a plain text node. #3:
 * the owner edit is the existing collaboration route; nothing here changes status,
 * verdict or disposition.
 */
import * as React from 'react';
import { Check, Circle, ClipboardCheck, Copy, UserRound } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import {
  explainPriority,
  explainSeverity,
  explainSla,
  type AssetRangeReading,
  type SlaReadingWire,
} from '@/lib/explain/builders';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import type { Case, SlaPolicy } from '@/lib/types';

import { Button } from '@/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { severityBand } from '@/soc/components/badges';
import { AiVerdictWord, OutcomeGlyph, OutcomeWord, RiskFigure, outcomeTone } from '@/soc/components/fact-words';
import { SeverityWord } from '@/soc/components/SeverityWord';
import { OwnerMonogram, assignedToLabel } from '@/soc/components/OwnerMonogram';
import { outcomeCellText, type CaseOutcome } from '@/soc/components/outcome';
import { ProvenanceTag } from '@/soc/components/ProvenanceTag';
import { semanticIcon } from '@/soc/components/palette';
import { AiRunChip } from '@/soc/investigations/AiRunChip';
import { useAiRun, useAiRunFinished } from '@/soc/investigations/useAiRun';
import type { PickableUser, TriageChips } from '@/soc/pages/CaseDetail.api';

import { AssigneePicker } from './AssigneePicker';
import { caseDisplayId, riskValue, statusWords } from './caseFacts';
import { DecisionExplain } from './explain/DecisionExplain';
import { FactExplain } from './explain/FactExplain';
import { RiskExplain } from './explain/RiskExplain';
import { NO_SLA_EVENT_ACTIVITY, caseSlaReading } from './triageReads';
import { isEventActivity } from '@/lib/case-members';
import { explainNoSla } from '@/lib/explain/events';
import { REVIEW_BAND_TEXT } from './review/review-plan';

const SLA_TONE: Record<string, string> = {
  met: 'text-muted-foreground',
  running: 'text-foreground',
  due_soon: 'text-warning-text',
  breached: 'text-critical-text',
};

/**
 * The container-query classes that hide a meta item in a narrow pane (reverse priority).
 * The owner control has none: it never hides.
 */
export const META_HIDE = {
  risk: 'hidden @[30rem]/case:inline-flex',
  // XFUI3: from 40rem, where the verdict keeps more than its floor beside the longest
  // status words ("Open · awaiting analyst") and severity label of the seeded Demo.
  verdict: 'hidden @[40rem]/case:inline-flex',
  ownerName: 'hidden @[44rem]/case:inline',
  sla: 'hidden @[52rem]/case:inline-flex',
  review: 'hidden @[44rem]/case:inline-flex',
} as const;

/**
 * Who gives way on a short line (WP16), in order: the owner's name (down to its disk), then
 * the verdict's words (the label and the confidence keep their width) down to the
 * verdict's floor, then the start of a long case number (XFUI3, `META_CASE_NUMBER`), and the
 * status words or the outcome last, so they never truncate while any of the others could
 * still give. On a phone-width strip the owner's name and the verdict are already hidden,
 * so there the case number and then the status words are what gives.
 *
 * Every item that holds a control has a floor above zero (XFUI3): the owner's disk, the
 * verdict at 5rem (its glyph, the first letter of its words and its confidence; the
 * shortest verdict is wider) and the case number's floor. Below the width where the verdict no
 * longer fits it hides by container query (`META_HIDE.verdict`, `META_RUN_ROOM.verdict`),
 * so its explain trigger is never a focusable box of no size.
 *
 * Flex shrinking is shared out in proportion to each weight, so each weight is a million
 * times the next: the share of the next item stays far below a pixel until the item before
 * it reaches its minimum and stops shrinking. Every weight is at least 1, because a set of
 * shrinking items whose weights add up to less than 1 takes only that fraction of the
 * shortfall (CSS Flexbox 9.7) and the line would overflow.
 */
export const META_SHRINK = {
  owner: 'min-w-5 shrink-[1000000000000000000]',
  verdict: 'min-w-20 shrink-[1000000000000]',
  verdictChip: 'min-w-0 max-w-full overflow-hidden',
  verdictWords: 'min-w-0 truncate',
  caseNumber: 'shrink-[1000000]',
  // A small floor: the status words truncate, but never vanish from the line.
  status: 'min-w-14 shrink',
  statusWords: 'min-w-0 truncate',
} as const;

/**
 * How a long case number gives way (XFUI3). It is the line's anchor, so it never hides: its
 * start truncates with an ellipsis and its last six characters (the sequence of a template
 * such as "CASE-crowdstrike-2026-000041") stay whole, down to a floor of its first five
 * characters, the ellipsis and the six ("CASE-…000041"). A number of twelve characters or
 * fewer never shrinks, so the default template's numbers ("CASE-000046", and
 * "CASE-1000000" past a million cases) stay whole at every width, as they did before. A
 * number longer than 20 characters takes the room of 20 at most, both ends kept, as the
 * queue shows a long id, so an operator's long template never pushes the verdict down to
 * its floor on a wide pane.
 *
 * The floor and the cap are set on the item in `ch` of its monospace face, plus the copy
 * control and the gap before it, plus 1px so rounding never pushes the ellipsis one
 * character early (which left a blank character before the kept end); every box inside
 * may shrink (`min-w-0`), so the floor is exact. The whole value is the number's hover
 * title and its words for assistive technology (`sr-only`), and the split words on screen
 * are hidden from it.
 */
export const META_CASE_NUMBER = {
  /** Characters kept whole at the end. */
  tailChars: 6,
  /** Characters of the start the floor keeps room for, the ellipsis included. */
  headFloorChars: 6,
  item: 'font-mono min-w-[calc(12ch+1.375rem+1px)] max-w-[calc(20ch+1.375rem+1px)] shrink-[1000000]',
  head: 'min-w-[6ch] truncate',
  tail: 'shrink-0',
} as const;

/**
 * A case number split for its middle ellipsis: the start that truncates and the end kept
 * whole, or null for a number short enough never to shrink (the floor would not be
 * shorter than the number itself). Splits by character, never inside a surrogate pair.
 */
export function splitCaseNumber(value: string): { head: string; tail: string } | null {
  const chars = Array.from(String(value ?? ''));
  const { tailChars, headFloorChars } = META_CASE_NUMBER;
  if (chars.length <= tailChars + headFloorChars) return null;
  return { head: chars.slice(0, -tailChars).join(''), tail: chars.slice(-tailChars).join('') };
}

/**
 * How the outcome of an ended case gives way (XFUI2), so its words are never cut: the
 * `Analyst` tag goes first (below a 36rem pane, with the long severity
 * label, and below 64rem while the AI run chip shows), and its word stays for assistive
 * technology; then the outcome's words truncate with an ellipsis, last, as the status words
 * do (`META_SHRINK.status` on the item). The item's hover title holds the whole outcome.
 *
 * The pane width is not the only limit: a long case number (an operator's template) leaves
 * the item short on a wide pane too. So the item is one 20px line that wraps: when the tag
 * does not fit beside the words it moves to a second line, which the item clips, and the
 * words keep the line. The tag drops whole, never cut, and its word is still read.
 *
 * Round 21 (UIG1, SPEC 4.4.4): the outcome is `OutcomeWord`, its actor glyph and words with
 * no chip. Its own words span is the truncating block, so `word` only sizes its root to the
 * strip's 20px line (it replaces the chip's `badge` and `wrapped`).
 */
export const META_OUTCOME = {
  item: 'h-5 flex-wrap content-start gap-x-1',
  word: 'h-5 min-w-0 max-w-full',
  tag: 'hidden shrink-0 @[36rem]/case:inline-flex group-has-[[data-meta-item=ai-run]]/meta:hidden @[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
  tagWord:
    'sr-only @[36rem]/case:hidden @[36rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline @[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:hidden',
  /** Below a 30rem pane the outcome is read, not seen (its short word shows instead). */
  phoneRead: 'sr-only min-w-0 max-w-full @[30rem]/case:not-sr-only @[30rem]/case:flex @[30rem]/case:overflow-hidden',
  /** The short word a phone-width strip shows in the outcome's place, in its colour (UIG1). */
  phoneWord: 'inline-flex h-5 shrink-0 items-center gap-1 font-medium @[30rem]/case:hidden',
} as const;

/**
 * The outcome's short word on a phone-width strip (Round 18): a classification's initials
 * ("TP", "FP") or its one word, "Auto-closed", "Reviewed". Never cut; the whole outcome is
 * the outcome's, which assistive technology reads.
 */
export function outcomePhoneWord(outcome: CaseOutcome): string {
  if (outcome.source === 'agent_auto') return 'Auto-closed';
  if (outcome.source === 'review') return 'Reviewed';
  if (outcome.source === 'analyst_policy') return 'Benign';
  if (outcome.source === 'analyst_unrecorded') return 'Not recorded';
  const d = String(outcome.disposition ?? '').toLowerCase();
  if (d === 'true_positive') return 'TP';
  if (d === 'false_positive') return 'FP';
  return outcome.shortLabel;
}

/**
 * Who makes room for the run chip while it is on the strip (a run under way, or the few
 * seconds of "AI finished" after one), so the chip keeps its words and the status words
 * stay whole. Lower priority gives way first: the verdict's label word at every
 * width, the whole verdict below a 48rem pane (XFUI3: below it, beside the chip and the
 * longest status words, the verdict would be squeezed to its floor; the verdict the run
 * replaces stays in the decision card), the owner's name below a 56rem pane (the monogram, the button's name
 * and the M popover stay), and the SLA and the review chip below 64rem (the SLA stays in
 * the inspector's Signal section, the review sentence in the Summary). Keyed on the chip
 * itself (`group-has-[[data-meta-item=ai-run]]/meta`, CSS `:has`), so these follow it
 * exactly. The strip carries `META_RUN_ROOM.strip`. Each class is written out whole:
 * Tailwind generates only the class names it finds whole in the source, never one put
 * together in a template string.
 */
export const META_RUN_ROOM = {
  strip: 'group/meta',
  verdict:
    'group-has-[[data-meta-item=ai-run]]/meta:hidden @[48rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
  verdictLabel: 'group-has-[[data-meta-item=ai-run]]/meta:hidden',
  ownerName:
    'group-has-[[data-meta-item=ai-run]]/meta:hidden @[56rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline',
  sla: 'group-has-[[data-meta-item=ai-run]]/meta:hidden @[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
  review:
    'group-has-[[data-meta-item=ai-run]]/meta:hidden @[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
} as const;

/** The AI verdict's note while an AI run is under way on the case. */
export const PREVIOUS_VERDICT_NOTE = 'Previous verdict. The running investigation replaces it.';

/**
 * Below this strip width (30rem) the AI run chip keeps its mark with the word "AI" (no
 * clock; never a bare ring, which is the case chat glyph and says nothing under reduced
 * motion), and its name still says the whole state. From 30rem it always keeps its words:
 * "AI working · 0:42", "AI queued", "AI finished" and "AI stopped".
 */
export const META_RING_RUN_PX = 480;

/**
 * The strip's spacing: closer on a phone-width strip while it holds the run chip
 * (`data-meta-item="ai-run"`), running or just finished.
 */
export const META_RUN_GAP =
  'gap-x-2.5 has-[[data-meta-item=ai-run]]:gap-x-1.5 @[30rem]/case:has-[[data-meta-item=ai-run]]:gap-x-2.5';

/**
 * How much of the run chip a strip of `width` px shows: `'ring'` below 30rem (its mark
 * and "AI"), else all of it (`false`, its words kept). `width` null: not measured.
 */
export function runChipFit(width: number | null): false | 'ring' {
  if (width === null || width <= 0) return false;
  return width < META_RING_RUN_PX ? 'ring' : false;
}

/** The width of `ref`'s element while `active` (null where it cannot be measured). */
function useWidth(ref: React.RefObject<HTMLElement | null>, active: boolean): number | null {
  const [width, setWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) {
      setWidth(null);
      return undefined;
    }
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, active]);
  return width;
}

/**
 * Whether the owner's name gives way whole (Round 18, UI/UX item 18): true once the name
 * would show cut (its text wider than its box), so the strip shows the owner's disk alone
 * rather than a cut word. It comes back when the strip has grown by the name's width since
 * it went (a wider pane, the queue folded), and on an owner change. In a layout that does
 * not measure (no boxes) the name always shows.
 */
export function useNameGivesWay(
  nameRef: React.RefObject<HTMLElement | null>,
  stripRef: React.RefObject<HTMLElement | null>,
  owner: string,
): boolean {
  const [hidden, setHidden] = React.useState(false);
  const hiddenAt = React.useRef<number | null>(null);
  const natural = React.useRef(0);

  // A shown name that is cut gives way; a hidden one comes back once the strip has grown
  // by the name's width (at most 160px) since it went. Reads the boxes, never renders.
  const measure = React.useCallback(() => {
    const name = nameRef.current;
    const strip = stripRef.current;
    if (!name || !strip) return;
    const at = hiddenAt.current;
    if (at !== null) {
      if (strip.clientWidth >= at + Math.min(natural.current, 160)) {
        hiddenAt.current = null;
        setHidden(false);
      }
      return;
    }
    if (name.clientWidth <= 0) return;
    natural.current = name.scrollWidth;
    if (name.scrollWidth > name.clientWidth + 1) {
      hiddenAt.current = strip.clientWidth;
      setHidden(true);
    }
  }, [nameRef, stripRef]);

  // A new owner starts with its name shown, and is measured again.
  React.useLayoutEffect(() => {
    hiddenAt.current = null;
    setHidden(false);
  }, [owner]);

  // Measure once the name is shown (first paint, a new owner, a name that came back).
  React.useLayoutEffect(() => {
    if (!hidden) measure();
  }, [hidden, owner, measure]);

  // And whenever the strip or the name's box changes size (a narrower pane, the queue
  // folded or unfolded, a chip that came or went beside the name).
  React.useEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    if (nameRef.current) observer.observe(nameRef.current);
    return () => observer.disconnect();
  }, [nameRef, stripRef, measure]);

  return hidden;
}

/** Copy the case's display id; confirms in place and via a toast. */
const CopyId: React.FC<{ value: string }> = ({ value }) => {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-5 w-5 shrink-0 text-muted-foreground hover:text-foreground"
          aria-label={copied ? 'Case ID copied' : 'Copy case ID'}
          onClick={() =>
            void copyText(value).then((ok) => {
              if (!ok) {
                toast.error('Could not copy the case ID.');
                return;
              }
              setCopied(true);
              toast.success('Case ID copied.');
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-success-text" aria-hidden />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{copied ? 'Copied' : 'Copy case ID'}</TooltipContent>
    </Tooltip>
  );
};

export interface CaseHeaderMetaProps {
  c: Case;
  outcome: CaseOutcome;
  users: PickableUser[];
  currentUser?: string | null;
  canAssign: boolean;
  slaPolicy?: SlaPolicy | null;
  /** The server's SLA reading (the triage read), used when the settings cannot be read. */
  serverSla?: SlaReadingWire | null;
  /** The triage chips, for the severity and priority explanations. */
  triage?: TriageChips | null;
  /** Today's internal network range that holds the entity (`settings:read` only). */
  assetRange?: AssetRangeReading | null;
  /** The authoritative case after an owner edit (queue + detail sync). */
  onCaseChange: (next: Case) => void;
  /** Controlled owner popover (the M shortcut opens it). */
  ownerOpen: boolean;
  onOwnerOpenChange: (open: boolean) => void;
  /**
   * A pending auto-close review sample: the review chip shows, and opens the review (the
   * same as Start review). Omitted: no review chip.
   */
  onStartReview?: (opener: HTMLElement) => void;
}

export const CaseHeaderMeta: React.FC<CaseHeaderMetaProps> = ({
  c,
  outcome,
  users,
  currentUser,
  canAssign,
  slaPolicy,
  serverSla = null,
  triage = null,
  assetRange = null,
  onCaseChange,
  ownerOpen,
  onOwnerOpenChange,
  onStartReview,
}) => {
  const displayId = caseDisplayId(c);
  const caseNumber = splitCaseNumber(displayId);
  const severity = severityBand(c.severity_band) ?? severityBand(c.risk_score);
  const status = String(c.status || '').toLowerCase();
  // A status with no glyph of its own (the live `open` of every Event activity case, a value
  // the Console does not know) draws the neutral circle, as `CaseStatus` does: glyph plus
  // words, always (CON-10).
  const StatusGlyph = status ? (semanticIcon(status === 'reopened' ? 'investigating' : status) ?? Circle) : undefined;
  const owner = (c.assignee || '').trim();
  const risk = riskValue(c.risk_score);
  // Once the case ended, its outcome of record replaces the status (never both).
  const showOutcome = outcome.terminal && outcome.source !== 'pending';
  // A person's classification carries the `Analyst` tag beside its words.
  const classified = outcome.source === 'analyst' || outcome.source === 'analyst_policy';
  const sla = outcome.terminal ? null : caseSlaReading(c, slaPolicy, serverSla);
  // Round 19 (EVR, C11): Event activity has no SLA until someone picks it up.
  const noSla = !outcome.terminal && sla === null && isEventActivity(c);
  // The SLA's priority is the matrix lookup the triage read explains only when the two
  // name the same level (a case can carry a stored level of its own).
  const priorityExplanation = explainPriority(triage);
  const priorityMatches =
    sla !== null &&
    priorityExplanation !== null &&
    String(priorityExplanation.value ?? '').trim().toUpperCase() === sla.priority;
  const [assigningSelf, setAssigningSelf] = React.useState(false);
  const ownerTitleId = React.useId();
  // An AI run under way: the verdict on screen is the one it replaces, and the run chip
  // takes room on the line, so lower-priority items make room first (META_RUN_ROOM).
  const run = useAiRun(c.case_id);
  const aiRunning = run !== null && run.state !== 'finished';
  // The chip also shows for a few seconds after a run this console saw ends ("AI
  // finished"), so the strip is measured then too and the finished chip fits the same way.
  const ended = useAiRunFinished(c.case_id);
  const stripRef = React.useRef<HTMLDivElement | null>(null);
  const runFit = runChipFit(useWidth(stripRef, aiRunning || Boolean(ended?.shown)));
  // Round 18 (UI/UX item 18): the owner's name never shows as a cut word ("Unassi...").
  const ownerNameRef = React.useRef<HTMLSpanElement | null>(null);
  const ownerNameHidden = useNameGivesWay(ownerNameRef, stripRef, owner);

  const assignToMe = React.useCallback(async () => {
    if (!currentUser) return;
    setAssigningSelf(true);
    try {
      onCaseChange(await api.caseAssign(c.case_id, currentUser));
      onOwnerOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not assign the case.');
    } finally {
      setAssigningSelf(false);
    }
  }, [c.case_id, currentUser, onCaseChange, onOwnerOpenChange]);

  return (
    <div
      ref={stripRef}
      data-testid="case-detail-meta"
      data-tour="cm.meta"
      className={cn(
        'flex h-6 min-w-0 flex-nowrap items-center overflow-x-auto whitespace-nowrap text-xs text-muted-foreground',
        // A phone-width strip that holds the run chip (a run under way, or the few seconds
        // of "AI finished" after one) spaces its items closer, so the status words keep
        // their room beside it. Keyed on the chip itself, so the spacing follows it exactly.
        META_RUN_GAP,
        // The `:has` group the items that make room for the run chip key on.
        META_RUN_ROOM.strip,
        // Never a visible scrollbar: in a very narrow pane the line scrolls sideways.
        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
      )}
    >
      {caseNumber ? (
        // A long number: its start ends in an ellipsis on a short line, its end stays whole,
        // and its whole value is the hover title and what assistive technology reads.
        <span className={cn('inline-flex items-center gap-0.5', META_CASE_NUMBER.item)} data-meta-item="case-number">
          <span data-testid="case-detail-id" title={displayId} className="flex min-w-0 font-mono text-foreground/80">
            <span aria-hidden className="flex min-w-0">
              <span className={META_CASE_NUMBER.head}>{caseNumber.head}</span>
              <span className={META_CASE_NUMBER.tail}>{caseNumber.tail}</span>
            </span>
            <span className="sr-only">{displayId}</span>
          </span>
          <CopyId value={displayId} />
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-0.5" data-meta-item="case-number">
          <span data-testid="case-detail-id" className="font-mono text-foreground/80">
            {displayId}
          </span>
          <CopyId value={displayId} />
        </span>
      )}

      {severity ? (
        // A wrapper that never shrinks: the explain trigger inside may, and its words
        // would then run under the status words on a short line.
        <span className="inline-flex shrink-0">
          <FactExplain explanation={explainSeverity(triage)}>
            {/* "High severity"; in a phone-width pane the word alone ("High"), so the
                owner control keeps its place on the line. Round 21 (UIG1): the severity
                word with the status item's 14px glyph, no chip. */}
            <span className="inline-flex shrink-0 items-center" data-meta-item="severity">
              <SeverityWord
                severity={severity}
                suffix="severity"
                className="hidden h-5 shrink-0 @[36rem]/case:inline-flex [&_svg]:size-3.5"
              />
              <span className="inline-flex items-center @[36rem]/case:hidden">
                <SeverityWord severity={severity} className="h-5 shrink-0 [&_svg]:size-3.5" />
                <span className="sr-only"> severity</span>
              </span>
            </span>
          </FactExplain>
        </span>
      ) : null}

      {/* The status or outcome gives way last: on a short line the owner's name and then
          the verdict's words go first (META_SHRINK). */}
      {showOutcome ? (
        <span
          className={cn('inline-flex items-center overflow-hidden', META_OUTCOME.item, META_SHRINK.status)}
          data-meta-item="outcome"
          title={outcomeCellText(outcome)?.full}
        >
          {/* Round 18 (phone header): below a 30rem pane the outcome's words would be cut
              ("True posit..."), so its actor glyph and a short word show instead ("TP",
              "Auto-closed"), and the whole outcome stays for assistive technology. */}
          <span
            aria-hidden
            className={cn(META_OUTCOME.phoneWord, outcomeTone(outcome))}
            data-testid="case-outcome-short"
          >
            <OutcomeGlyph outcome={outcome} className="size-3" />
            {outcomePhoneWord(outcome)}
          </span>
          <span className={META_OUTCOME.phoneRead}>
            <OutcomeWord outcome={outcome} showProvenance={false} className={META_OUTCOME.word} />
          </span>
          {classified ? (
            <>
              <ProvenanceTag kind="analyst" className={META_OUTCOME.tag} />
              <span className={META_OUTCOME.tagWord}>Analyst</span>
            </>
          ) : null}
        </span>
      ) : (
        <span
          data-testid="case-detail-status"
          data-meta-item="status"
          className={cn('inline-flex items-center gap-1 font-medium text-foreground', META_SHRINK.status)}
        >
          {/* Beside a run chip on a phone-width strip the chip's ring is the glyph. */}
          {StatusGlyph ? (
            <StatusGlyph
              className={cn('size-3.5 shrink-0 text-muted-foreground', aiRunning && 'hidden @[30rem]/case:block')}
              aria-hidden
            />
          ) : null}
          <span className={META_SHRINK.statusWords}>{statusWords(c.status)}</span>
        </span>
      )}

      {risk !== null ? (
        <span className={cn('shrink-0 items-center', META_HIDE.risk)} data-meta-item="risk">
          <RiskExplain caseId={c.case_id} score={c.risk_score} breakdown={c.risk_breakdown} assetRange={assetRange}>
            {/* Round 21 (UIG1-D5): "Risk 21 Low", the figure and its band word, by the one
                rounding rule the explanation uses. Below a 44rem pane the band word hides
                (UIG1-D13): at a risk of 100 "Risk 100 Critical" cut the status words at 30rem,
                where the chip it replaced did not. The figure and its explanation stay. */}
            <RiskFigure
              data-testid="case-detail-risk"
              score={risk}
              bandClassName="hidden @[44rem]/case:inline"
            />
          </RiskExplain>
        </span>
      ) : null}

      {c.verdict ? (
        <span
          className={cn('items-center', META_SHRINK.verdict, META_HIDE.verdict, META_RUN_ROOM.verdict)}
          data-meta-item="verdict"
          data-previous-verdict={aiRunning ? '' : undefined}
        >
          {/* While an AI run is under way the verdict is the one it replaces: dimmed, its
              label word dropped, and the hover line says so first. */}
          <DecisionExplain caseRecord={c} note={aiRunning ? PREVIOUS_VERDICT_NOTE : null}>
            {aiRunning ? <span className="sr-only">Previous verdict: </span> : null}
            <AiVerdictWord
              verdict={c.verdict}
              confidence={c.confidence}
              previous={aiRunning}
              className={cn('h-5', META_SHRINK.verdictChip)}
              labelClassName={aiRunning ? 'hidden' : cn('hidden @[48rem]/case:inline', META_RUN_ROOM.verdictLabel)}
              wordsClassName={META_SHRINK.verdictWords}
            />
          </DecisionExplain>
        </span>
      ) : null}
      {/* The AI working on this case right now (WP09), and "AI finished" (or "AI stopped")
          for a few seconds after; renders nothing otherwise. It keeps its words from a
          30rem strip, its mark and "AI" below that (its name still says the whole state). */}
      <AiRunChip caseId={c.case_id} compact={runFit === 'ring'} />

      <Popover open={ownerOpen} onOpenChange={onOwnerOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="case-detail-owner"
            data-meta-item="owner"
            aria-keyshortcuts="M"
            aria-label={owner ? `${assignedToLabel(owner)}. Change owner` : 'Unassigned. Choose an owner'}
            title={ownerNameHidden ? owner || 'Unassigned' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-sm text-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              META_SHRINK.owner,
            )}
          >
            {owner ? (
              /* The button's label already names the owner: the disk is decorative here. */
              <OwnerMonogram name={owner} decorative />
            ) : (
              <UserRound className="size-3.5 text-muted-foreground" aria-hidden />
            )}
            <span
              ref={ownerNameRef}
              data-testid="case-detail-owner-name"
              data-name-hidden={ownerNameHidden ? '' : undefined}
              className={cn(
                'min-w-0 max-w-[10rem] truncate',
                META_HIDE.ownerName,
                META_RUN_ROOM.ownerName,
                // Short of room, the name goes whole and the disk stays (its name is the
                // button's accessible name and its hover title).
                ownerNameHidden && '!hidden',
                !owner && 'text-muted-foreground',
              )}
            >
              {owner || 'Unassigned'}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-3" aria-labelledby={ownerTitleId}>
          <p id={ownerTitleId} className="text-sm font-semibold text-foreground">
            Owner
          </p>
          <AssigneePicker
            c={c}
            users={users}
            canWrite={canAssign}
            onAssigned={(next) => {
              onCaseChange(next);
              onOwnerOpenChange(false);
            }}
          />
          {canAssign && currentUser && owner.toLowerCase() !== currentUser.toLowerCase() ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              disabled={assigningSelf}
              onClick={() => void assignToMe()}
            >
              Assign to me
            </Button>
          ) : null}
          {!canAssign ? (
            <p className="text-xs text-muted-foreground">You can view the owner but not change it.</p>
          ) : null}
        </PopoverContent>
      </Popover>

      {sla ? (
        <span
          className={cn('shrink-0 items-center gap-1 font-medium', META_HIDE.sla, META_RUN_ROOM.sla, SLA_TONE[sla.state])}
          data-meta-item="sla"
          data-testid="case-detail-sla"
          data-sla-state={sla.state}
        >
          {/* The priority opens the matrix lookup when it is the matrix's level; one the
              case carries itself is explained by the SLA reading (its source line). */}
          {priorityMatches ? (
            <FactExplain explanation={priorityExplanation}>
              <span data-testid="case-detail-sla-priority">{sla.priority}</span>
            </FactExplain>
          ) : (
            <span data-testid="case-detail-sla-priority">{sla.priority}</span>
          )}
          <span aria-hidden>·</span>
          <FactExplain explanation={explainSla(sla.wire)}>
            <span data-testid="case-detail-sla-text">{sla.text}</span>
          </FactExplain>
        </span>
      ) : noSla ? (
        <span
          className={cn('shrink-0 items-center gap-1 font-medium text-muted-foreground', META_HIDE.sla, META_RUN_ROOM.sla)}
          data-meta-item="sla"
          data-testid="case-detail-sla"
          data-sla-state="not_tracked"
        >
          <FactExplain explanation={explainNoSla()}>
            <span data-testid="case-detail-sla-text">{NO_SLA_EVENT_ACTIVITY}</span>
          </FactExplain>
        </span>
      ) : null}

      {onStartReview ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid="case-review-chip"
              data-meta-item="review"
              onClick={(event) => onStartReview(event.currentTarget)}
              className={cn(
                'h-5 shrink-0 items-center gap-1 rounded-sm bg-primary/10 px-1.5 font-medium text-primary hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                META_HIDE.review,
                META_RUN_ROOM.review,
              )}
            >
              <ClipboardCheck className="size-3.5" aria-hidden />
              Review waiting
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-xs">
            {REVIEW_BAND_TEXT}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
};

export default CaseHeaderMeta;
