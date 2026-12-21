/**
 * RunLog: the per-turn record of lookups (chat revamp SPEC §10.3, §10.9; Round 20 CHATUI
 * 6.7, D29, D39).
 *
 * A timeline that hangs from the assistant mark: a 1px line at the mark's centre, its top
 * tinted while the turn runs, and one row per tool call (or one row per parallel batch,
 * steps sharing a `group`) whose 18px status node sits on the line: done a muted check
 * (an sr-only "Done"), running the small arc in primary, and Failed, Timed out, Denied,
 * Skipped or Stopped their icon in the status colour with the word written (status is
 * never colour alone). A row reads the engine label (500), the muted duration and, once
 * settled, "Inspect" at its end; under it the whitelisted parameters as DATA tokens
 * (verdicts, statuses and kinds in the console's words; several sources read "3 sources"
 * with the names in its tooltip, T14), the engine summary, rows / basis / coverage, and
 * the exact query behind an expandable "Query" disclosure rendered as untrusted code.
 *
 * Before any lookup has run the live log says what is happening instead of "No lookups
 * yet." (which read like an empty result): "Reading your question…", then "Choosing
 * lookups…" while the first model call decides.
 *
 * Model steps add no rows of their own (their tokens tick on the process line). The
 * exceptions are the step the turn is waiting on ("Thinking", or "Writing the answer"
 * for the final-only step: a muted row with a 6px dot), a failed model call, which must
 * stay visible, and the quiet Round 12 notes (SPEC D2-D4): "Continued the answer (part
 * 2)", "Earlier messages were summarised to keep going", "Wrapped up after a very long
 * investigation", plus the notes a host adds (`notes`, e.g. "Stopped repeating the same
 * lookup"). A lookup draws progress ONLY when it reports it (`step.progress`, today the
 * exact case and usage aggregates): "Counted 42,000 of 118,402 cases…" and a 2px bar at
 * most 240px wide; a log search draws none (D39).
 *
 * #9: every string here was display-sanitised by `stream-events.ts` and is rendered as
 * a React text node; the query renders through `CodeBlock` (text children only).
 */
import * as React from 'react';
import {
  Check,
  ChevronRight,
  CircleMinus,
  CircleSlash,
  CircleX,
  Clock3,
  Flag,
  ListCollapse,
  Repeat2,
  ScanSearch,
  Square,
  TextCursorInput,
} from 'lucide-react';

import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import type { ChatStep, ChatStepProgress } from '@/lib/types';
import { LoadingGlyph } from '@/design-system';
import { CodeBlock } from '@/soc/components/CodeBlock';
import type { ChatLiveTurn } from '../useChatEngine';
import { sourcesChip } from '../display';
import { ProcessLine } from './ProcessLine';
import {
  BASIS_LABEL,
  STEP_STATUS_LABEL,
  formatDuration,
  lookupsLabel,
  paramKeyLabel,
  paramValue,
  type RunStepStatus,
} from './format';

/** One run-log step, live (`step.start` → `step.end`) or saved (`ChatStep`). */
export interface RunLogStep {
  index: number;
  kind: ChatStep['kind'];
  tool: string | null;
  label: string;
  params: ChatStep['params'];
  group: number | null;
  status: RunStepStatus;
  /** The final step once it ended (summary, coverage, query, duration). */
  result: ChatStep | null;
  /** The latest progress of a long lookup (`step.progress`, Round 12). */
  progress?: ChatStepProgress | null;
}

/** A quiet run-log row (Round 12): what the engine did to keep an answer going. */
export interface RunLogNote {
  key: string;
  text: string;
  kind: RunNoteKind;
}

export type RunNoteKind = 'continued' | 'compacted' | 'wrapped' | 'repeat';

/** The quiet notes' copy (SPEC D2, D4). */
export const NOTE_TEXT = {
  compacted: 'Earlier messages were summarised to keep going',
  wrapped: 'Wrapped up after a very long investigation',
  repeat: 'Stopped repeating the same lookup',
} as const;

const CONTINUED_RE = /^Continued the answer \(part \d{1,4}\)$/;
const SUMMARY_LABEL = 'Summarised earlier messages';

/** The quiet note a model step stands for (by its engine label), else null. */
export function quietModelNote(step: Pick<RunLogStep, 'kind' | 'label'>): RunNoteKind | null {
  if (step.kind !== 'model') return null;
  if (CONTINUED_RE.test(step.label)) return 'continued';
  if (step.label === SUMMARY_LABEL) return 'compacted';
  if (step.label === NOTE_TEXT.wrapped) return 'wrapped';
  return null;
}

/** "Counted 42,000 of 118,402 cases…" (or without a total when the store cannot say). */
export function progressLine(progress: ChatStepProgress): string {
  const unit = progress.unit || 'items';
  const done = progress.done.toLocaleString();
  return typeof progress.total === 'number'
    ? `Counted ${done} of ${progress.total.toLocaleString()} ${unit}…`
    : `Counted ${done} ${unit}…`;
}

export function stepsFromLive(live: ChatLiveTurn): RunLogStep[] {
  return live.steps.map((step) => ({
    index: step.index,
    kind: step.kind,
    tool: step.tool,
    label: step.label,
    params: step.params,
    group: step.group ?? null,
    status: step.status,
    result: step.result,
    progress: step.progress ?? null,
  }));
}

export function stepsFromResponse(steps: readonly ChatStep[] | undefined): RunLogStep[] {
  return (steps ?? []).map((step) => ({
    index: step.index,
    kind: step.kind,
    tool: step.tool ?? null,
    label: step.label,
    params: step.params,
    group: step.group ?? null,
    status: step.status,
    result: step,
    progress: step.progress ?? null,
  }));
}

type Row =
  | { kind: 'step'; step: RunLogStep }
  | { kind: 'group'; group: number; steps: RunLogStep[] }
  | { kind: 'note'; note: RunLogNote; step: RunLogStep | null };

/**
 * The rows to draw. Tool steps sharing a `group` collapse into one framed row; a model
 * step is kept only while it runs (the turn is waiting on it), when it failed, or when
 * it is the last step of the turn (the "Wrote the answer" row). A model step that is a
 * Round 12 quiet note (continuation, summary, wrap-up) is a note row.
 */
export function buildRunRows(steps: readonly RunLogStep[]): Row[] {
  const rows: Row[] = [];
  const last = steps[steps.length - 1];
  steps.forEach((step) => {
    const note = quietModelNote(step);
    if (note && step.status !== 'error' && step.status !== 'timeout') {
      const text = note === 'continued' ? step.label : NOTE_TEXT[note];
      rows.push({ kind: 'note', note: { key: `m${step.index}`, text, kind: note }, step });
      return;
    }
    if (step.kind === 'model') {
      const keep = step.status === 'running' || (step.status !== 'ok' && step.status !== 'cancelled') || step === last;
      if (keep) rows.push({ kind: 'step', step });
      return;
    }
    const previous = rows[rows.length - 1];
    if (step.group !== null && previous?.kind === 'group' && previous.group === step.group) {
      previous.steps.push(step);
      return;
    }
    if (step.group !== null && previous?.kind === 'step' && previous.step.kind === 'tool' && previous.step.group === step.group) {
      rows[rows.length - 1] = { kind: 'group', group: step.group, steps: [previous.step, step] };
      return;
    }
    rows.push({ kind: 'step', step });
  });
  return rows;
}

const STATUS_ICON: Record<Exclude<RunStepStatus, 'running' | 'ok'>, { icon: React.ComponentType<{ className?: string }>; tone: string }> = {
  error: { icon: CircleX, tone: 'text-critical-text' },
  timeout: { icon: Clock3, tone: 'text-warning-text' },
  denied: { icon: CircleSlash, tone: 'text-warning-text' },
  skipped: { icon: CircleMinus, tone: 'text-muted-foreground' },
  cancelled: { icon: Square, tone: 'text-muted-foreground' },
};

/**
 * A step's 18px node on the timeline (Round 20 CHATUI 6.7): done a muted check, running
 * the small arc in primary on a primary ring, the other states their icon in the status
 * colour (the word is written beside the label). A 4px background halo breaks the line
 * around the node.
 */
const NODE =
  'absolute -left-[29px] top-px flex size-[18px] items-center justify-center rounded-full bg-background ring-1 shadow-[0_0_0_4px_hsl(var(--background))] forced-colors:ring-[CanvasText]';

function StepNode({ status }: { status: RunStepStatus }) {
  if (status === 'running') {
    return (
      <span className={cn(NODE, 'ring-primary/45 text-primary')} data-step-node="running" aria-hidden>
        <LoadingGlyph size="sm" className="size-3" />
      </span>
    );
  }
  if (status === 'ok') {
    return (
      <span className={cn(NODE, 'ring-border text-muted-foreground')} data-step-node="ok" aria-hidden>
        <Check className="size-[11px]" />
      </span>
    );
  }
  const { icon: Icon, tone } = STATUS_ICON[status];
  return (
    <span className={cn(NODE, 'ring-border', tone)} data-step-node={status} aria-hidden>
      <Icon className="size-3" />
    </span>
  );
}

/** A quiet 6px dot node (model waits, the engine's notes, the pending line, a batch). */
function DotNode() {
  return (
    <span
      className="absolute -left-[26px] top-1 flex size-3 items-center justify-center rounded-full bg-background"
      data-step-node="dot"
      aria-hidden
    >
      <span className="size-1.5 rounded-full bg-muted-foreground/70 forced-colors:bg-[GrayText]" />
    </span>
  );
}

/** Statuses whose word shows beside the label; Done and Running are the node (sr-only word). */
const SPOKEN_ONLY: ReadonlySet<RunStepStatus> = new Set<RunStepStatus>(['ok', 'running']);

/**
 * The DATA token (Round 20 CHATUI D29): a read-only value in the run log, the name muted
 * and the value in the foreground, no border; mono for untrusted text (an address, a hash).
 */
export const DATA_TOKEN = 'inline-flex h-5 max-w-full min-w-0 items-center gap-1 rounded-sm bg-muted px-1.5 text-2xs forced-colors:border forced-colors:border-[CanvasText]';

function Token({ name, value, mono = false, title }: { name: string; value: string; mono?: boolean; title?: string }) {
  return (
    <span className={DATA_TOKEN} data-token="">
      <span className="shrink-0 text-muted-foreground">{name}</span>
      {/* The whole value is the tooltip: a long one may be cut on a narrow row. */}
      <span className={cn('min-w-0 truncate font-medium text-foreground', mono && 'font-mono')} title={title ?? value}>
        {value}
      </span>
    </span>
  );
}

/**
 * The sources a lookup read (SPEC-chat T14): one source is a plain token ("Source Wazuh");
 * several read "3 sources", a disclosure button whose names show inline when pressed (and
 * in its tooltip for a pointer), so a keyboard or touch reader can see them too.
 */
function SourcesToken({ names, id }: { names: readonly string[]; id: string }) {
  const [open, setOpen] = React.useState(false);
  const chip = sourcesChip(names);
  if (names.length <= 1 || chip.title === chip.text) return <Token name="Source" value={chip.text} />;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        title={chip.title}
        className={cn(DATA_TOKEN, 'shrink-0 font-medium text-foreground hover:bg-hover', focusRing)}
        data-testid="run-log-sources"
      >
        {chip.text}
        <ChevronRight className={cn('size-3 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
      </button>
      <span id={id} hidden={!open} className="min-w-0 break-words text-2xs text-foreground" data-testid="run-log-source-names">
        {chip.title}
      </span>
    </>
  );
}

/** The exact query behind a lookup, collapsed by default (untrusted code). */
function QueryDisclosure({ query, id }: { query: string; id: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mt-2">
      <button
        type="button"
        className={cn('inline-flex items-center gap-1 rounded-sm text-2xs text-muted-foreground hover:text-foreground', focusRing)}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronRight className={cn('size-3 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
        Query
      </button>
      <div id={id} hidden={!open} className="mt-1">
        {open ? <CodeBlock value={query} caption="Query as run · untrusted text" wrap maxHeightClassName="max-h-48" /> : null}
      </div>
    </div>
  );
}

function scopeLine(result: ChatStep | null): string {
  if (!result) return '';
  if (result.coverage) return result.coverage;
  const parts: string[] = [];
  if (typeof result.rows === 'number') parts.push(`${result.rows.toLocaleString()} ${result.rows === 1 ? 'row' : 'rows'}`);
  if (result.basis) parts.push(BASIS_LABEL[result.basis]);
  return parts.join(' · ');
}

/** The inspector opener of one settled lookup ("Inspect step 2: Counted cases"). */
function InspectButton({ step, onInspect }: { step: RunLogStep; onInspect: (step: RunLogStep, opener: HTMLElement) => void }) {
  return (
    <button
      type="button"
      onClick={(event) => onInspect(step, event.currentTarget)}
      aria-label={`Inspect step ${step.index}: ${step.label}`}
      title="Inspect this lookup"
      className={cn('-my-0.5 inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-hover hover:text-foreground', focusRing)}
      data-testid="run-log-inspect"
    >
      <ScanSearch className="size-[13px]" aria-hidden />
      Inspect
    </button>
  );
}

/** One parameter token of a step: plain, or untrusted text (mono). */
export type StepParamChip =
  | { key: string; untrusted: true; value: string }
  | { key: string; untrusted: false; value: ChatStep['params'][string] };

/**
 * A step's parameter tokens in ONE order that holds while it runs and after it ends (Round
 * 13 polish): the order the step started with (`step.params`), then keys only its result
 * names, then untrusted-only keys. Most tools put an input in both maps: a key shown as
 * untrusted text (mono) is shown once, never also as a plain token (it read as if applied
 * twice). Before, an ended step listed its plain chips first and its untrusted ones last,
 * so "Indicator 203.0.113.77 · Kind IP" turned into "Kind IP · Indicator 203.0.113.77".
 */
export function stepParamChips(step: Pick<RunLogStep, 'params' | 'result'>): StepParamChip[] {
  const result = step.result;
  const untrusted = result?.untrusted_params ?? {};
  const plain = result?.params ?? step.params ?? {};
  const has = (map: object, key: string) => Object.prototype.hasOwnProperty.call(map, key);
  const order: string[] = [];
  for (const key of [...Object.keys(step.params ?? {}), ...Object.keys(plain), ...Object.keys(untrusted)]) {
    if (!order.includes(key)) order.push(key);
  }
  const chips: StepParamChip[] = [];
  for (const key of order) {
    if (has(untrusted, key)) chips.push({ key, value: untrusted[key], untrusted: true });
    else if (has(plain, key)) chips.push({ key, value: plain[key], untrusted: false });
  }
  return chips;
}

/**
 * A progress line's bar: 2px, primary, at most 240px wide (D39). Drawn only when the step
 * sends a total: a count whose total is unknown keeps its words and draws no track, which
 * would read as 0% done (review C5).
 */
function ProgressBar({ progress }: { progress: ChatStepProgress }) {
  const total = typeof progress.total === 'number' && progress.total > 0 ? progress.total : null;
  if (total === null) return null;
  const share = Math.max(0, Math.min(1, progress.done / total));
  return (
    <span className="mt-1.5 block h-0.5 w-full max-w-60 overflow-hidden rounded-full bg-muted" aria-hidden data-testid="run-log-progress-bar">
      <span className="block h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
    </span>
  );
}

interface StepRowProps {
  step: RunLogStep;
  idPrefix: string;
  onInspect?: ((step: RunLogStep, opener: HTMLElement) => void) | null;
}

function StepRow({ step, idPrefix, onInspect = null }: StepRowProps) {
  const result = step.result;
  const summary = result?.summary ?? '';
  const scope = scopeLine(result);
  // One order while running and once ended; an untrusted key shown once, as mono text.
  const paramChips = stepParamChips(step);
  const sources = result?.sources ?? [];
  const sourceInParams = paramChips.some(({ key }) => key === 'source' || key === 'sources' || key === 'source_id');
  const sourceChip = !sourceInParams && sources.length ? sources : null;
  const duration = result && step.status !== 'running' ? formatDuration(result.duration_ms) : null;
  // D39: progress only where the step reports it (the exact case and usage aggregates);
  // a log search never draws one.
  const progress = step.status === 'running' && step.progress ? step.progress : null;
  const inspectable = !!onInspect && step.kind === 'tool' && step.status !== 'running' && !!result;
  const word = STEP_STATUS_LABEL[step.status];
  const chips = paramChips.length || sourceChip;
  // A model wait ("Thinking", "Writing the answer") is a quiet row with a dot node.
  const modelWait = step.kind === 'model' && (step.status === 'running' || step.status === 'ok');
  return (
    <div className="relative min-w-0" data-step-status={step.status}>
      {modelWait ? <DotNode /> : <StepNode status={step.status} />}
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className={cn('text-sm', modelWait ? 'text-muted-foreground' : 'font-medium text-foreground')}>{step.label}</span>
        {SPOKEN_ONLY.has(step.status) ? (
          <span className="sr-only">{word}</span>
        ) : (
          <span className="text-xs font-medium text-foreground" data-testid="run-log-status">
            {word}
          </span>
        )}
        {duration ? (
          <span className="text-xs tabular-nums text-muted-foreground" data-testid="run-log-duration">
            {duration}
          </span>
        ) : null}
        {inspectable && onInspect ? (
          <span className="ml-auto self-center">
            <InspectButton step={step} onInspect={onInspect} />
          </span>
        ) : null}
      </div>
      {chips ? (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1" data-testid="run-log-chips">
          {paramChips.map((chip) =>
            chip.untrusted ? (
              <Token key={`u-${chip.key}`} name={paramKeyLabel(chip.key)} value={chip.value} mono />
            ) : (
              <Token key={chip.key} name={paramKeyLabel(chip.key)} value={paramValue(chip.value, chip.key)} />
            ),
          )}
          {sourceChip ? <SourcesToken names={sourceChip} id={`${idPrefix}-s${step.index}-sources`} /> : null}
        </div>
      ) : null}
      {progress ? (
        <div className="mt-2" data-testid="run-log-progress">
          <p className="text-xs tabular-nums text-muted-foreground">{progressLine(progress)}</p>
          <ProgressBar progress={progress} />
        </div>
      ) : null}
      {summary || scope ? (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {summary}
          {summary && scope ? ' · ' : ''}
          {scope}
        </p>
      ) : null}
      {result?.query ? <QueryDisclosure query={result.query} id={`${idPrefix}-q${step.index}`} /> : null}
    </div>
  );
}

const NOTE_ICON: Record<RunNoteKind, React.ComponentType<{ className?: string }>> = {
  continued: TextCursorInput,
  compacted: ListCollapse,
  wrapped: Flag,
  repeat: Repeat2,
};

/** One quiet note row: a muted line, no status word (it describes the engine, not data). */
function NoteRow({ note, step }: { note: RunLogNote; step: RunLogStep | null }) {
  const Icon = NOTE_ICON[note.kind];
  const running = step?.status === 'running';
  const duration = step?.result && !running ? formatDuration(step.result.duration_ms) : null;
  return (
    <div className="relative flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" data-run-note={note.kind}>
      <DotNode />
      {running ? <LoadingGlyph size="sm" className="size-3.5" aria-hidden /> : <Icon className="size-3.5 shrink-0" aria-hidden />}
      <span className="min-w-0">{note.text}</span>
      {duration ? <span className="ml-auto shrink-0 text-2xs tabular-nums">{duration}</span> : null}
    </div>
  );
}

export interface RunLogListProps {
  steps: readonly RunLogStep[];
  /** DOM id (the disclosure's `aria-controls` target). */
  id: string;
  hidden?: boolean;
  /** Quiet notes the host adds after the steps (e.g. "Stopped repeating the same lookup"). */
  notes?: readonly RunLogNote[];
  /** Open the step inspector for a settled lookup (Round 12, P1-1). */
  onInspect?: ((step: RunLogStep, opener: HTMLElement) => void) | null;
  /** The turn is running: the line's top carries the live tint. */
  live?: boolean;
  className?: string;
}

/** The live log before any lookup ran (T20): what the assistant is doing, never "No lookups yet." */
export const PENDING_TEXT = {
  reading: 'Reading your question…',
  choosing: 'Choosing lookups…',
} as const;

/** The engine's label of a model call that is still deciding what to look up. */
const THINKING_LABEL = 'Thinking';

/**
 * What the live log says while no lookup has run yet, or null once it has one to show:
 * "Reading your question…" before the first model call, "Choosing lookups…" while that
 * call decides. A model step that writes the answer straight away keeps its own row.
 */
export function pendingLine(steps: readonly RunLogStep[], notes: readonly RunLogNote[] = []): string | null {
  if (notes.length || steps.some((step) => step.kind === 'tool')) return null;
  if (!steps.length) return PENDING_TEXT.reading;
  const last = steps[steps.length - 1];
  if (steps.every((step) => step.kind === 'model' && quietModelNote(step) === null) && last.status === 'running' && last.label === THINKING_LABEL) {
    return PENDING_TEXT.choosing;
  }
  return null;
}

/**
 * The timeline under the mark (Round 20 CHATUI 6.7): a 1px line at the mark's centre,
 * starting 4px under it, its top tinted while the turn runs; each step a row whose node
 * sits on the line, 16px apart. The host owns the disclosure that shows or hides it.
 */
const TIMELINE =
  'relative mt-4 grid gap-4 pl-8 before:absolute before:-top-3 before:bottom-1.5 before:left-[11.5px] before:w-px before:bg-border forced-colors:before:bg-[GrayText]';
const TIMELINE_LIVE = 'before:bg-gradient-to-b before:from-primary/50 before:to-border before:to-75%';

/** The rows themselves; the host owns the disclosure that shows or hides them. */
export function RunLogList({ steps, id, hidden = false, notes = [], onInspect = null, live = false, className }: RunLogListProps) {
  const rows = React.useMemo(() => buildRunRows(steps), [steps]);
  const pending = pendingLine(steps, notes);
  const empty = pending !== null || (!rows.length && !notes.length);
  return (
    <div id={id} hidden={hidden} className={className}>
      {!empty ? (
        <ol className={cn(TIMELINE, live && TIMELINE_LIVE)} aria-label="Lookups" data-run-log-live={live || undefined}>
          {rows.map((row) =>
            row.kind === 'step' ? (
              <li key={`s${row.step.index}`} className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-150">
                <StepRow step={row.step} idPrefix={id} onInspect={onInspect} />
              </li>
            ) : row.kind === 'note' ? (
              <li key={row.note.key}>
                <NoteRow note={row.note} step={row.step} />
              </li>
            ) : (
              <li key={`g${row.group}-${row.steps[0].index}`} className="relative">
                <DotNode />
                <p className="text-xs text-muted-foreground">In parallel · {lookupsLabel(row.steps.length)}</p>
                <ol className="mt-3 grid gap-4">
                  {row.steps.map((step) => (
                    <li key={`s${step.index}`}>
                      <StepRow step={step} idPrefix={id} onInspect={onInspect} />
                    </li>
                  ))}
                </ol>
              </li>
            ),
          )}
          {notes.map((note) => (
            <li key={note.key}>
              <NoteRow note={note} step={null} />
            </li>
          ))}
        </ol>
      ) : (
        <ol className={cn(TIMELINE, live && TIMELINE_LIVE)} aria-label="Lookups">
          <li className="relative text-sm text-muted-foreground" data-testid="run-log-pending">
            <DotNode />
            {pending ?? PENDING_TEXT.reading}
          </li>
        </ol>
      )}
    </div>
  );
}

export interface RunLogHeaderProps {
  live: ChatLiveTurn;
  open: boolean;
  onToggle: () => void;
  /** The list's DOM id. */
  controls: string;
}

/**
 * The live header as its own element (kept for the callers and contract tests that render
 * it alone). Since Round 20 (CHATUI D5) it IS the process line's running form: the mark,
 * the state, the lookup count and the running totals, words unchanged.
 */
export function RunLogHeader({ live, open, onToggle, controls }: RunLogHeaderProps) {
  return <ProcessLine live={live} steps={stepsFromLive(live)} log={{ open, onToggle, controls }} />;
}
