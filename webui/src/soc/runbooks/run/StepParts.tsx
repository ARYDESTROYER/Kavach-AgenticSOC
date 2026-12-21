/**
 * The pieces a runbook step is made of inside a case (Round 14, SPEC §4.10.3, §4.10.11),
 * shared by the Next step card and the step rows: the Escalate if and Benign if pair, the
 * AI draft, the decision options, the action record form and its record, the approval,
 * the note field and the evidence links.
 *
 * Runbook text (titles, focus lines, options) is Published, trusted operator text; notes,
 * reasons, names, drafts and links are run data. All of it is rendered as plain text nodes
 * (#9); a link only through the https-only helper. A decision steers the runbook only and
 * never changes the verdict or closes the case; an action is done by a person elsewhere
 * and Agentic SOC keeps the record (#3).
 */
import * as React from 'react';
import { ChevronDown, ShieldAlert, ShieldCheck } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Markdown } from '@/soc/components/Markdown';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Textarea } from '@/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import type { RunbookRun, RunbookStep, StepAiDraft, StepState } from '@/lib/types-runbooks';
import {
  KIND_STEP_NOTE,
  ProvenanceChip,
  RUNBOOK_LINK_MAX_CHARS,
  RunbookExternalLink,
  StatusMark,
} from '@/soc/runbooks/shared';

import { actorName, evidenceLinks, numberedSteps, utcTime, type NameOf } from './model';
import { roleWords, type RoleLabels } from './roles';
import { useKeepFocus } from './useKeepFocus';
import type { ActionDraft } from './useStepEditor';
import { ARIA_DISABLED_LOOK } from './ui';

/** The longest note a step keeps (`StepState.note`). */
export const NOTE_MAX_CHARS = 40_000;
/** The longest AI draft a person may confirm as the note (`RUNBOOK_AI_DRAFT_MAX_CHARS`). */
export const DRAFT_MAX_CHARS = 20_000;
/** The longest "where" and "outcome" of a recorded action. */
export const WHERE_MAX_CHARS = 2_000;
export const OUTCOME_MAX_CHARS = 5_000;
/** The longest evidence link a step keeps (`StepEvidence.url`). */
export const EVIDENCE_LINK_MAX_CHARS = RUNBOOK_LINK_MAX_CHARS;

/** A role in a sentence: "a SOC manager", "an incident lead" (`roles.ts`). */
export { roleWords } from './roles';

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

/** Ties one step's note field to the presses whose own write carries its unsaved note. */
export function noteKey(runId: string, stepId: string): string {
  return `${runId}:${stepId}`;
}

/**
 * True when `target` belongs to the note of `key`: its field, its Save note button, or a
 * press that carries it (Mark done, Record action, Record decision of the same step).
 */
export function holdsNote(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof Element)) return false;
  const holder = target.closest('[data-note-for], [data-carries-note]');
  if (!holder) return false;
  return holder.getAttribute('data-note-for') === key || holder.getAttribute('data-carries-note') === key;
}

/**
 * `onMouseDown` for a run button that writes on its own (Run lookup, Draft note, Approve,
 * a status mark): a mouse press leaves focus in a note being written. Otherwise the note
 * would be saved on the way out of its field, and the press would land while that save is
 * in flight (one write at a time per run) and be lost. The note stays in its field and is
 * saved when focus leaves it.
 */
export function keepNoteFocus(event: React.MouseEvent<HTMLElement>): void {
  const active = document.activeElement;
  if (event.button === 0 && active instanceof Element && active.closest('[data-note-for]')) event.preventDefault();
}

/** What `carriesNote` adds to a press that can act. */
export interface CarriesNoteProps {
  'data-carries-note'?: string;
  onMouseDown?: (event: React.MouseEvent<HTMLElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLElement>) => void;
}

/**
 * Props for a press whose own write carries the step's unsaved note (Mark done, Record
 * action, Record decision), only while it can act; a press that cannot act is an ordinary
 * button, so leaving the note for it saves the note.
 *
 * A mouse press keeps focus where it is when that is a note being written (any step's
 * field or Save note) or this press itself. Safari and Firefox on macOS never focus a
 * clicked button: without this the field would lose focus to nothing on mousedown, start a
 * save of its own, and the click would land while that save is in flight and be refused.
 * This step's note goes in the press's own write; another step's note stays in its field
 * and is saved when focus leaves it. Leaving the press for anything but this step's note
 * saves the note, as leaving the field does (`onLeave`).
 */
export function carriesNote(key: string, actionable: boolean, onLeave: () => void): CarriesNoteProps {
  if (!actionable) return {};
  return {
    'data-carries-note': key,
    onMouseDown: (event) => {
      if (event.button === 0 && holdsNote(document.activeElement, key)) event.preventDefault();
      else keepNoteFocus(event);
    },
    onBlur: (event) => {
      if (!holdsNote(event.relatedTarget, key)) onLeave();
    },
  };
}

/** "Escalate if" and "Benign if", side by side from 34rem of the run's width. */
export function Implications({ step, className }: { step: RunbookStep; className?: string }) {
  if (!step.escalate_if && !step.benign_if) return null;
  return (
    <div className={cn('grid gap-2 @[34rem]/run:grid-cols-2', className)}>
      {step.escalate_if ? (
        <div className="flex gap-2 rounded-md border border-border/80 px-3 py-2">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-high-text" aria-hidden />
          <p className="text-sm text-foreground">
            <span className="font-medium">Escalate if </span>
            <span className="text-secondary-foreground">{lowerFirst(step.escalate_if)}</span>
          </p>
        </div>
      ) : null}
      {step.benign_if ? (
        <div className="flex gap-2 rounded-md border border-border/80 px-3 py-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden />
          <p className="text-sm text-foreground">
            <span className="font-medium">Benign if </span>
            <span className="text-secondary-foreground">{lowerFirst(step.benign_if)}</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** "Focus: which fields to look at". */
export function FocusLine({ step, className }: { step: RunbookStep; className?: string }) {
  if (!step.focus) return null;
  return (
    <p className={cn('text-sm text-muted-foreground', className)}>
      <span className="font-medium text-secondary-foreground">Focus </span>
      {step.focus}
    </p>
  );
}

/** RE&CT and D3FEND references of a step, when it names them. */
export function FrameworkRefs({ step }: { step: RunbookStep }) {
  if (!step.react && !step.d3fend) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {step.react ? <>RE&amp;CT {step.react}</> : null}
      {step.react && step.d3fend ? ' · ' : null}
      {step.d3fend ? <>D3FEND {step.d3fend}</> : null}
    </p>
  );
}

/**
 * True while `el`, clamped to a few lines, hides some of its text. Measured again when the
 * element resizes (a narrower pane wraps the text onto more lines) and when the text
 * changes. A zero-sized element (a hidden tab) measures as not clipped until it is laid
 * out. While `clamped` is off (the text is expanded) the last answer is kept.
 */
function useClipped(el: HTMLElement | null, clamped: boolean, text: string): boolean {
  const [clipped, setClipped] = React.useState(false);
  React.useLayoutEffect(() => {
    if (!el || !clamped) return undefined;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, clamped, text]);
  return clipped;
}

/** The toggles of long runbook text in a run (Round 17: fields hold ten times as much). */
export const INSTRUCTIONS_SHOW_ALL = 'Show all instructions';
export const INSTRUCTIONS_SHOW_LESS = 'Show fewer instructions';
export const FOCUS_SHOW_MORE = 'Show more';
export const FOCUS_SHOW_LESS = 'Show less';

/**
 * Long text clamped to a few lines, with a disclosure that opens it (Round 17). The caller
 * puts `ref` and `id` on the clamped element and its collapsed class on it while `open` is
 * false; `toggle` is the button, shown only when the clamp hides some of the text (and kept
 * once the reader has reached it, so it never leaves from under focus). The whole text stays
 * in the DOM, so a screen reader reads all of it; the button says whether it is open
 * (`aria-expanded`) and names what it opens (`aria-controls`). New text starts closed.
 */
export function useClampToggle(text: string, showLabel: string, hideLabel: string) {
  const [el, setEl] = React.useState<HTMLElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [reachedFor, setReachedFor] = React.useState<string | null>(null);
  const id = React.useId();
  const [shownFor, setShownFor] = React.useState(text);
  if (shownFor !== text) {
    setShownFor(text);
    setOpen(false);
  }
  const clipped = useClipped(el, !open, text);
  const showToggle = clipped || open || reachedFor === text;
  const toggle = showToggle ? (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={id}
      onFocus={() => setReachedFor(text)}
      onClick={() => {
        setReachedFor(text);
        setOpen((value) => !value);
      }}
      className="-mx-1 inline-flex min-h-6 items-center gap-1 rounded-sm px-1 text-xs font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-clamp-toggle=""
    >
      <ChevronDown className={cn('size-3.5 transition-transform duration-fast', open && 'rotate-180')} aria-hidden />
      {open ? hideLabel : showLabel}
    </button>
  ) : null;
  return { ref: setEl, id, open, toggle };
}

/**
 * A step's instructions in a run, clamped to about twelve lines with "Show all
 * instructions" when they run longer (Round 17: up to 20,000 characters).
 */
export function StepInstructions({ text }: { text: string }) {
  const clamp = useClampToggle(text, INSTRUCTIONS_SHOW_ALL, INSTRUCTIONS_SHOW_LESS);
  return (
    <div className="space-y-1" data-step-instructions="">
      <div
        ref={clamp.ref}
        id={clamp.id}
        className={cn('text-sm text-foreground', !clamp.open && 'max-h-60 overflow-hidden')}
        data-clamp-body="instructions"
      >
        <Markdown text={text} className="space-y-1" />
      </div>
      {clamp.toggle}
    </div>
  );
}

/**
 * The focus line clamped to three lines with "Show more" (the Next step card keeps one
 * height however long the line is; Round 17: up to 3,000 characters).
 */
export function ClampedFocusLine({ step, className }: { step: RunbookStep; className?: string }) {
  const clamp = useClampToggle(step.focus ?? '', FOCUS_SHOW_MORE, FOCUS_SHOW_LESS);
  if (!step.focus) return null;
  return (
    <div className={cn('space-y-0.5', className)} data-clamped-focus="">
      <p
        ref={clamp.ref}
        id={clamp.id}
        className={cn('text-sm text-muted-foreground [overflow-wrap:anywhere]', !clamp.open && 'line-clamp-3')}
        data-clamp-body="focus"
      >
        <span className="font-medium text-secondary-foreground">Focus </span>
        {step.focus}
      </p>
      {clamp.toggle}
    </div>
  );
}

/** The toggle of the draft preview: "Show the whole draft" and "Show less". */
export const DRAFT_SHOW_ALL = 'Show the whole draft';
export const DRAFT_SHOW_LESS = 'Show less';
/** The disclosure of a confirmed draft's original text. */
export const CONFIRMED_DRAFT_SHOW = 'Show the AI draft';
export const CONFIRMED_DRAFT_HIDE = 'Hide the AI draft';

/**
 * "Started from an AI draft (gpt-5.6-luna, 11:37 UTC).": the one line a step keeps once a
 * person confirmed the AI's draft as its note, naming the model and when it drafted.
 */
export function confirmedDraftLine(draft: Pick<StepAiDraft, 'model' | 'created_at'>, now: Date = new Date()): string {
  const bits = [String(draft.model ?? '').trim(), draft.created_at ? utcTime(draft.created_at, now) : ''].filter(Boolean);
  return bits.length ? `Started from an AI draft (${bits.join(', ')}).` : 'Started from an AI draft.';
}

/**
 * A confirmed AI draft: the step's note is now the person's, so the draft is no longer
 * offered, but the record keeps where the note started. One line names the model and the
 * time, and "Show the AI draft" opens the draft as the model wrote it, as plain text (#9).
 */
function ConfirmedAiDraft({ draft }: { draft: StepAiDraft }) {
  const [open, setOpen] = React.useState(false);
  const textId = React.useId();
  return (
    <div className="space-y-1" data-ai-draft-confirmed="">
      <p className="text-xs text-muted-foreground">{confirmedDraftLine(draft)}</p>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={textId}
        onClick={() => setOpen((value) => !value)}
        className="-mx-1 inline-flex min-h-6 items-center gap-1 rounded-sm px-1 text-xs font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn('size-3.5 transition-transform duration-fast', open && 'rotate-180')} aria-hidden />
        {open ? CONFIRMED_DRAFT_HIDE : CONFIRMED_DRAFT_SHOW}
      </button>
      <p
        id={textId}
        hidden={!open}
        data-ai-draft-original=""
        className="whitespace-pre-wrap rounded-md bg-muted/40 px-3 py-2 text-sm text-foreground [overflow-wrap:anywhere]"
      >
        {draft.text}
      </p>
    </div>
  );
}

/**
 * The AI's draft note: labelled, and not part of the case until a person confirms it.
 *
 * `preview` (the Next step card while the draft is read, not edited) shows the draft's
 * first four lines, with "Show the whole draft" when it runs longer, so the card keeps one
 * height however long the draft is (a model may write up to 2,000 characters). The whole
 * text stays in the DOM, so a screen reader reads all of it. An opened step row passes no
 * `preview` and shows the whole draft. `labelId` names the label line, so the card's
 * Confirm button can be described by it. `expanded` and `onExpandedChange` let the card
 * keep "Show the whole draft" open while the box moves (Edit note, then Cancel edit).
 *
 * The toggle never leaves from under keyboard focus (WCAG 2.4.3). Once the reader reaches
 * it (focus or a press), it stays for that draft text even when the text comes to fit in
 * four lines (a wider pane, a phone turned to landscape), so "Show less" keeps its focus.
 * When it does go while focused (a teammate's shorter draft arrives), focus moves to the
 * draft, not the page body.
 *
 * Once a person confirmed the draft as the step's note, the box keeps where the note
 * started instead: one line with the model and the time, and "Show the AI draft".
 */
export function AiDraftBox({
  state,
  editing,
  text,
  onText,
  large = false,
  fieldId,
  preview = false,
  labelId,
  expanded: expandedProp,
  onExpandedChange,
}: {
  state: StepState;
  editing: boolean;
  text: string;
  onText: (value: string) => void;
  large?: boolean;
  fieldId: string;
  preview?: boolean;
  labelId?: string;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const draft = state.ai_draft;
  const [ownExpanded, setOwnExpanded] = React.useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const setExpanded = onExpandedChange ?? setOwnExpanded;
  const [textEl, setTextEl] = React.useState<HTMLParagraphElement | null>(null);
  const textId = React.useId();
  const showPreview = preview && !editing;
  const clipped = useClipped(textEl, showPreview && !expanded, draft?.text ?? '');
  // The draft text the reader has reached the toggle for: it stays while that text shows.
  const [reachedFor, setReachedFor] = React.useState<string | null>(null);
  const pendingText = draft && !draft.confirmed ? draft.text : null;
  const showToggle = showPreview && pendingText !== null && (clipped || expanded || reachedFor === pendingText);
  const sectionRef = React.useRef<HTMLElement | null>(null);
  const keepFocus = useKeepFocus(showToggle, () => sectionRef.current?.focus());
  if (!draft) return null;
  if (draft.confirmed) return <ConfirmedAiDraft draft={draft} />;
  const reached = () => setReachedFor(draft.text);
  return (
    <section
      ref={sectionRef}
      aria-label="AI draft note"
      data-ai-draft=""
      // Only the card's preview has a toggle that can go away; focus it held lands here.
      tabIndex={preview ? -1 : undefined}
      {...(preview ? keepFocus : {})}
      className="rounded-md border border-primary/25 bg-primary/[0.05] px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p id={labelId} className="text-xs leading-[1.125rem] text-muted-foreground">
        {/* Reads as one sentence: "AI draft · not part of the case until you confirm it". */}
        <ProvenanceChip kind="ai" className="mr-1 align-middle">
          AI draft
        </ProvenanceChip>{' '}
        · not part of the case until you confirm it
      </p>
      {editing ? (
        <div className="mt-1.5 space-y-1">
          <Label htmlFor={fieldId} className="sr-only">
            Edit the draft note
          </Label>
          <Textarea
            id={fieldId}
            rows={4}
            value={text}
            maxLength={DRAFT_MAX_CHARS}
            onChange={(event) => onText(event.target.value)}
            className="text-sm"
          />
        </div>
      ) : (
        <>
          <p
            ref={setTextEl}
            id={textId}
            data-ai-draft-text=""
            data-clamped={showPreview && !expanded ? 'true' : undefined}
            className={cn(
              'mt-1.5 whitespace-pre-wrap text-foreground',
              large ? 'text-md' : 'text-sm',
              // Four lines on the card; the class is written out so Tailwind keeps it.
              showPreview && !expanded && 'line-clamp-4',
            )}
          >
            {draft.text}
          </p>
          {showToggle ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={textId}
              onFocus={reached}
              onClick={() => {
                reached();
                setExpanded(!expanded);
              }}
              className="-mx-1 mt-1 inline-flex min-h-6 items-center gap-1 rounded-sm px-1 text-xs font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown className={cn('size-3.5 transition-transform duration-fast', expanded && 'rotate-180')} aria-hidden />
              {expanded ? DRAFT_SHOW_LESS : DRAFT_SHOW_ALL}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

/** The options of a Decision step, the Record decision button and its hint. */
export function DecisionPicker({
  run,
  step,
  value,
  onChange,
  onRecord,
  onLeaveNote,
  busy,
  disabled,
}: {
  run: RunbookRun;
  step: RunbookStep;
  value: string;
  onChange: (optionId: string) => void;
  onRecord: () => void;
  /** Focus left Record decision for something other than the step's note (`carriesNote`). */
  onLeaveNote: () => void;
  busy: boolean;
  disabled: boolean;
}) {
  const hintId = React.useId();
  const canRecord = Boolean(value) && !busy && !disabled;
  const numbers = React.useMemo(() => new Map(numberedSteps(run).map((s) => [s.step.id, s] as const)), [run]);
  const effect = (marks: string[]): string => {
    const later = marks
      .map((id) => numbers.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => s.number)
      .sort((a, b) => a - b);
    if (!later.length) return 'Continue with the next steps.';
    const list = later.length === 1 ? `step ${later[0]}` : `steps ${later.slice(0, -1).join(', ')} and ${later[later.length - 1]}`;
    return `Marks ${list} Not applicable if still to do. A recorded action stays as it is.`;
  };
  return (
    <div className="space-y-2" data-decision-picker="">
      {/* Picking an option writes nothing, so a save in flight never disables the choice. */}
      <RadioGroup value={value} onValueChange={onChange} aria-label={step.title} className="gap-1.5">
        {step.options.map((option) => {
          const id = `decision-${run.run_id}-${step.id}-${option.id}`;
          return (
            <label
              key={option.id}
              htmlFor={id}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 transition-colors',
                value === option.id ? 'border-primary bg-primary/[0.06]' : 'border-border hover:bg-muted/60',
              )}
            >
              <RadioGroupItem id={id} value={option.id} className="mt-0.5" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{option.label}</span>
                <span className="block text-xs text-muted-foreground">{effect(option.marks_not_applicable)}</span>
              </span>
            </label>
          );
        })}
      </RadioGroup>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="space-y-1">
          <Button
            size="sm"
            className={ARIA_DISABLED_LOOK}
            onClick={canRecord ? onRecord : undefined}
            aria-disabled={!canRecord || undefined}
            aria-busy={busy || undefined}
            aria-describedby={value ? undefined : hintId}
            {...carriesNote(noteKey(run.run_id, step.id), canRecord, onLeaveNote)}
          >
            Record decision
          </Button>
          {value ? null : (
            <p id={hintId} className="text-xs text-muted-foreground">
              Pick an option to record the decision.
            </p>
          )}
        </div>
        <p className="min-w-0 flex-1 pt-1.5 text-xs text-muted-foreground">{KIND_STEP_NOTE.decision}</p>
      </div>
    </div>
  );
}

/** Where and how an Action or Record step was done, entered by the person who did it. */
export function ActionRecordForm({
  step,
  draft,
  onChange,
  disabled,
  idBase,
  roleLabels,
}: {
  step: RunbookStep;
  draft: ActionDraft;
  onChange: (patch: Partial<ActionDraft>) => void;
  disabled: boolean;
  idBase: string;
  /** The run's roles by their labels (`CaseRunbooks.role_labels`), for the approval line. */
  roleLabels?: RoleLabels;
}) {
  const role = step.approval_role ? roleWords(step.approval_role, roleLabels) : null;
  return (
    <div className="space-y-2" data-action-form="">
      <div className="grid gap-2 @[34rem]/run:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${idBase}-where`} className="text-xs">
            Where (system or ticket)
          </Label>
          <Input
            id={`${idBase}-where`}
            value={draft.where}
            maxLength={WHERE_MAX_CHARS}
            disabled={disabled}
            placeholder="For example Okta, change CHG-4830"
            className="h-8 text-sm"
            onChange={(event) => onChange({ where: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idBase}-outcome`} className="text-xs">
            Outcome
          </Label>
          <Input
            id={`${idBase}-outcome`}
            value={draft.outcome}
            maxLength={OUTCOME_MAX_CHARS}
            disabled={disabled}
            placeholder="What changed"
            className="h-8 text-sm"
            onChange={(event) => onChange({ outcome: event.target.value })}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idBase}-when`} className="text-xs">
          When it was done (optional, your time zone)
        </Label>
        <Input
          id={`${idBase}-when`}
          type="datetime-local"
          value={draft.performedAt}
          disabled={disabled}
          className="h-8 w-auto text-sm"
          onChange={(event) => onChange({ performedAt: event.target.value })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {KIND_STEP_NOTE[step.kind === 'record' ? 'record' : 'action']}
        {role ? ` After you record it, a different ${role.noun} may need to approve it.` : ''}
      </p>
    </div>
  );
}

/** The approval's outcome line, which takes focus when the Approve button it replaces goes. */
const APPROVAL_OUTCOME_CLASS =
  'w-fit max-w-full rounded-sm text-xs text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card';

/**
 * The recorded action, and its approval when one is needed. The role is named by its label
 * ("Waiting for approval from a SOC manager"). Once the approval is decided its outcome
 * line ("Approved by Asha Rao at 14:31 UTC.") can take focus (`data-approval-outcome`), so
 * focus on Approve, which goes with the decision, lands on the step's new state.
 */
export function ActionRecordView({
  step,
  state,
  nameOf,
  currentUser,
  canApprove,
  busy,
  onApprove,
  onReject,
  roleLabels,
  now = new Date(),
}: {
  step: RunbookStep;
  state: StepState;
  nameOf?: NameOf;
  currentUser: string | null;
  canApprove: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  /** The run's roles by their labels (`CaseRunbooks.role_labels`). */
  roleLabels?: RoleLabels;
  now?: Date;
}) {
  const record = state.action_record;
  const hintId = React.useId();
  if (!record) return null;
  const recorder = actorName(record.performed_by, nameOf);
  const approval = state.approval;
  const role = roleWords(approval?.required_role ?? step.approval_role, roleLabels);
  const isRecorder = Boolean(currentUser && record.performed_by === currentUser);
  return (
    <div className="space-y-2">
      <dl className="grid gap-x-4 gap-y-1.5 rounded-md bg-muted/50 px-3 py-2 text-sm @[34rem]/run:grid-cols-[8rem_minmax(0,1fr)]">
        <dt className="text-xs text-muted-foreground">Recorded by</dt>
        <dd className="text-foreground">
          {recorder} at {utcTime(record.performed_at, now)}
        </dd>
        {record.where ? (
          <>
            <dt className="text-xs text-muted-foreground">Where</dt>
            <dd className="text-foreground [overflow-wrap:anywhere]">{record.where}</dd>
          </>
        ) : null}
        {record.outcome ? (
          <>
            <dt className="text-xs text-muted-foreground">Outcome</dt>
            <dd className="whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">{record.outcome}</dd>
          </>
        ) : null}
      </dl>
      {approval?.status === 'pending' ? (
        <div
          data-approval="pending"
          className="flex flex-wrap items-start gap-x-2 gap-y-2 rounded-md border border-warning/40 bg-warning/[0.08] px-3 py-2"
        >
          <StatusMark status="waiting" size="sm" className="mt-0.5" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            Waiting for approval from {role.withArticle}
            <span className="block text-xs text-muted-foreground">
              {recorder} recorded this action, so a different {role.noun} approves it.
            </span>
          </p>
          <div className="space-y-1 text-right">
            <div className="flex flex-wrap justify-end gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className={ARIA_DISABLED_LOOK}
                onMouseDown={keepNoteFocus}
                onClick={isRecorder || !canApprove || busy ? undefined : onApprove}
                aria-disabled={isRecorder || !canApprove || busy || undefined}
                aria-busy={busy || undefined}
                aria-describedby={isRecorder || !canApprove ? hintId : undefined}
              >
                Approve
              </Button>
              {canApprove && !isRecorder ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className={ARIA_DISABLED_LOOK}
                  onMouseDown={keepNoteFocus}
                  onClick={busy ? undefined : onReject}
                  aria-disabled={busy || undefined}
                >
                  Reject
                </Button>
              ) : null}
            </div>
            {isRecorder || !canApprove ? (
              <p id={hintId} className="max-w-[16rem] text-xs text-muted-foreground">
                {isRecorder
                  ? `Only ${role.withArticle} other than ${recorder} can approve.`
                  : `Only ${role.withArticle} can approve this step.`}
              </p>
            ) : null}
          </div>
        </div>
      ) : approval?.status === 'approved' ? (
        <p tabIndex={-1} data-approval-outcome="approved" className={APPROVAL_OUTCOME_CLASS}>
          Approved by {actorName(approval.by, nameOf)}
          {approval.at ? ` at ${utcTime(approval.at, now)}` : ''}.
        </p>
      ) : approval?.status === 'rejected' ? (
        <p tabIndex={-1} data-approval-outcome="rejected" className={APPROVAL_OUTCOME_CLASS}>
          Rejected by {actorName(approval.by, nameOf)}
          {approval.at ? ` at ${utcTime(approval.at, now)}` : ''}
          {approval.reason ? `: ${approval.reason}` : '.'}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">{KIND_STEP_NOTE[step.kind === 'record' ? 'record' : 'action']}</p>
    </div>
  );
}

/**
 * "Your note", saved when focus leaves the note (the field and its Save note button) and
 * with Save note. Leaving it for a press of the same step whose own write carries the note
 * (`carriesNote`: Mark done, Record action, Record decision) saves nothing on the way, so
 * the note and the step change go in one write and the press is never refused by a save
 * still in flight; leaving that press for anything else saves the note then.
 *
 * Save note stays where it is while it holds focus, reading "Saved" once the note is
 * saved, so a keyboard or screen reader user is never dropped to the page when it would
 * otherwise disappear (SPEC §3.3). The field itself is never disabled by a write in
 * flight, so it never loses focus under the person typing in it.
 */
export function NoteField({
  id,
  noteKey: key,
  step,
  value,
  onChange,
  onSave,
  onLeave,
  dirty,
  busy,
  writing,
}: {
  id: string;
  /** `noteKey(run id, step id)`: the presses that carry this note name the same key. */
  noteKey: string;
  step: RunbookStep;
  value: string;
  onChange: (value: string) => void;
  /** Save note was pressed. */
  onSave: () => void;
  /** Focus left the note for something that does not carry it: save it if it changed. */
  onLeave: () => void;
  dirty: boolean;
  /** A write of this step is in flight (it carries the note, or is the note's own save). */
  busy: boolean;
  /** Any write to the run is in flight (one at a time): Save note waits for it. */
  writing: boolean;
}) {
  const helpId = `${id}-help`;
  const [saveFocused, setSaveFocused] = React.useState(false);
  const needed = step.evidence === 'note' ? ' (needed before Done)' : step.evidence === 'note_or_attachment' ? ' (or a link, needed before Done)' : '';
  // Focus moving between the field and Save note stays within the note.
  const leave = (event: React.FocusEvent<HTMLElement>) => {
    if (!holdsNote(event.relatedTarget, key)) onLeave();
  };
  return (
    <div className="space-y-1.5" data-note-for={key}>
      <Label htmlFor={id} className="text-xs font-medium text-foreground">
        Your note{needed}
      </Label>
      <Textarea
        id={id}
        rows={2}
        value={value}
        maxLength={NOTE_MAX_CHARS}
        placeholder="What did you find?"
        aria-describedby={helpId}
        className="text-sm"
        onChange={(event) => onChange(event.target.value)}
        onBlur={leave}
      />
      <div className="flex flex-wrap items-center gap-2">
        <p id={helpId} className="text-xs text-muted-foreground">
          {dirty ? 'Not saved yet. It is saved when you leave the field.' : 'Saved with the step, in plain text.'}
        </p>
        {dirty || saveFocused ? (
          <Button
            size="sm"
            variant="ghost"
            className={cn('h-7 px-2 text-xs', ARIA_DISABLED_LOOK)}
            onClick={!dirty || writing ? undefined : onSave}
            aria-busy={busy || undefined}
            aria-disabled={!dirty || writing || undefined}
            onFocus={() => setSaveFocused(true)}
            onBlur={(event) => {
              setSaveFocused(false);
              leave(event);
            }}
          >
            {dirty ? 'Save note' : 'Saved'}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** A saved note shown read only (a finished step, or a viewer who cannot update it). */
export function SavedNote({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="rounded-md bg-muted/50 px-3 py-2">
      <p className="text-xs text-muted-foreground">Note</p>
      <p className="whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]">{text}</p>
    </div>
  );
}

/** Links and ticket references a person attached to the step. */
export function EvidenceLinks({ state }: { state: StepState }) {
  const links = evidenceLinks(state);
  if (!links.length) return null;
  return (
    <ul className="space-y-1 text-sm" aria-label="Evidence links">
      {links.map((item, i) => (
        <li key={i} className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-xs text-muted-foreground">{item.kind === 'ticket' ? 'Ticket' : 'Link'}</span>
          {item.url ? (
            <RunbookExternalLink href={item.url}>{item.label || item.url}</RunbookExternalLink>
          ) : (
            <span className="[overflow-wrap:anywhere]">{item.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** "Add a link or ticket" for a step that accepts one as evidence. */
export function AddEvidenceLink({
  idBase,
  disabled,
  busy,
  onAdd,
}: {
  idBase: string;
  disabled: boolean;
  busy: boolean;
  onAdd: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = React.useState('');
  const id = `${idBase}-link`;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim() || busy) return;
        void onAdd(value).then((ok) => {
          if (ok) setValue('');
        });
      }}
    >
      <div className="min-w-[12rem] flex-1 space-y-1">
        <Label htmlFor={id} className="text-xs">
          Add a link or ticket reference
        </Label>
        <Input
          id={id}
          value={value}
          maxLength={EVIDENCE_LINK_MAX_CHARS}
          disabled={disabled}
          placeholder="https://… or INC-1234"
          className="h-8 text-sm"
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <Button
        type="submit"
        size="sm"
        variant="outline"
        className={ARIA_DISABLED_LOOK}
        aria-disabled={!value.trim() || busy || disabled || undefined}
        aria-busy={busy || undefined}
      >
        Add
      </Button>
    </form>
  );
}
