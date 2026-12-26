/**
 * The runbook strip at the top of a case's Runbook tab (Round 14, SPEC §4.10.11): which
 * runbook, which pinned version, how and when it attached, "Why this runbook", "Add runbook"
 * and the More menu (Switch version when a newer one is published, Abandon run, Export as
 * Markdown). Under 640px of pane width it is one line ("Brute force and password spray ·
 * v4", the Why this runbook icon, the menu) so the Next step card starts high on a phone; only
 * the title truncates there, so the pinned version always shows.
 *
 * With it, the progress line: "4 of 11 steps done · 1 not applicable · 5 required open ·
 * 1 waiting". On a wide pane it is the strip's last line, under how the run attached, so
 * the Next step card starts high; on a narrow pane it is its own short line under the
 * one-line strip.
 * Switching versions (any run not abandoned), abandoning (an active run) and exporting
 * never change the case (#3); each is audited by the server (#2).
 */
import * as React from 'react';
import { ArrowUpRight, BookCheck, Download, MoreHorizontal, Plus, Repeat2, XCircle } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import type { RunbookProgress, RunbookRun } from '@/lib/types-runbooks';

import { attachedLine, runStatusWords, runWorkable, type NameOf } from './model';
import { ReasonDialog } from './ReasonDialog';
import { WhyAttachedButton } from './WhyAttached';
import { ARIA_DISABLED_LOOK } from './ui';

/** The most runs a case holds (`409 run_limit` past it). */
export const MAX_RUNS_PER_CASE = 5;

function n(value: number): string {
  return Math.max(0, Math.trunc(value || 0)).toLocaleString();
}

/** "4 of 11 steps done · 1 not applicable · 5 required open · 1 waiting". */
export function ProgressLine({
  progress,
  short = false,
  className,
  id,
}: {
  progress: RunbookProgress;
  short?: boolean;
  className?: string;
  id?: string;
}) {
  const p = progress;
  const parts: React.ReactNode[] = [];
  parts.push(
    <span key="done" className="font-medium text-foreground">
      {short ? `${n(p.done)} of ${n(p.total)} done` : `${n(p.done)} of ${n(p.total)} ${p.total === 1 ? 'step' : 'steps'} done`}
    </span>,
  );
  if (!short && p.not_applicable > 0) parts.push(<span key="na">{n(p.not_applicable)} not applicable</span>);
  if (p.required_open > 0) parts.push(<span key="req">{n(p.required_open)} required open</span>);
  else if (p.total > 0) parts.push(<span key="clear">every required step done</span>);
  if (p.blocked > 0) {
    parts.push(
      <span key="blocked" className="font-medium text-critical-text">
        {n(p.blocked)} blocked
      </span>,
    );
  }
  if (p.waiting > 0) {
    parts.push(
      <span key="waiting" className="font-medium text-warning-text">
        {n(p.waiting)} waiting{short ? '' : ' for approval'}
      </span>,
    );
  }
  return (
    <p id={id} data-runbook-progress-line="" className={cn('flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-muted-foreground', className)}>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <span aria-hidden>·</span> : null}
          {part}
        </React.Fragment>
      ))}
    </p>
  );
}

/**
 * A completed or abandoned run's state on the one-line strip of a narrow pane, without the
 * time it ended (the wide strip and the hover text keep it), so the line never wraps.
 */
export function narrowStatusWords(run: RunbookRun): string {
  if (run.status === 'completed') return 'Completed';
  if (run.status === 'abandoned') return 'Abandoned';
  return 'Active';
}

/** The hint beside Add runbook at the run limit (read by keyboard and screen reader users). */
export const RUN_LIMIT_HINT = `A case holds at most ${MAX_RUNS_PER_CASE} runbooks.`;

export interface RunbookStripProps {
  run: RunbookRun;
  /** Every run on the case (for the run limit). */
  runCount: number;
  newerVersion: number | null;
  narrow: boolean;
  /** The run's progress: on a wide pane it is the strip's last line. */
  progress?: RunbookProgress | null;
  canRun: boolean;
  /** False when no new runbook can start (runbooks are turned off); defaults to `canRun`. */
  canAdd?: boolean;
  nameOf?: NameOf;
  /**
   * Open Start runbook. From the narrow strip's menu it names the menu button, the stand-in
   * for the menu item that opened it, so Esc can bring focus back there (SPEC §3.3).
   */
  onAdd: (returnFocusTo?: HTMLElement | null) => void;
  onSwitchVersion: (version: number) => Promise<boolean>;
  onAbandon: (reason: string) => Promise<boolean>;
  /** The Abandon dialog closed: forget its refusal, so opening it again starts clean. */
  onAbandonClosed?: () => void;
  onExport: () => void;
  /** Open this runbook in the library (#/runbooks?id=...). */
  libraryHref?: string | null;
  /** Round 21 (R21-RBS): the current title of another runbook on the case (Why this runbook). */
  titleOf?: (id: string) => string | null;
  abandonError?: string | null;
  now?: Date;
}

export function RunbookStrip({
  run,
  runCount,
  newerVersion,
  narrow,
  progress = null,
  canRun,
  canAdd = canRun,
  nameOf,
  onAdd,
  onSwitchVersion,
  onAbandon,
  onAbandonClosed,
  onExport,
  libraryHref = null,
  titleOf,
  abandonError = null,
  now = new Date(),
}: RunbookStripProps) {
  const [abandonOpen, setAbandonOpen] = React.useState(false);
  const [switchOpen, setSwitchOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLButtonElement | null>(null);
  // A dialog opened from the menu takes focus itself: the menu must not hand focus back to
  // its button as it closes, which would pull it out of the dialog's field for a moment
  // (read out as the button, and a blur of the field the dialog had just focused). Every
  // menu item that opens a dialog (Add runbook, Switch version, Abandon run) says so.
  const dialogFromMenu = React.useRef(false);
  const openFromMenu = (open: (value: boolean) => void) => () => {
    dialogFromMenu.current = true;
    open(true);
  };
  const active = run.status === 'active';
  // A completed run can still move to a newer version (the server allows it); only an
  // active run can be abandoned.
  const workable = runWorkable(run);
  const atLimit = runCount >= MAX_RUNS_PER_CASE;
  // Round 21 (R21-RBS 8.4): "Wrong runbook? Start another runbook." opens Start runbook for a
  // holder of `runbooks:run` while another runbook can still start; focus returns to the Why
  // button when the dialog closes.
  const startAnother = canRun && canAdd && !atLimit ? (returnTo: HTMLElement | null) => onAdd(returnTo) : undefined;
  const titleId = React.useId();
  const limitId = React.useId();

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={menuRef} variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Runbook actions">
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-60"
        onCloseAutoFocus={(event) => {
          if (!dialogFromMenu.current) return;
          dialogFromMenu.current = false;
          event.preventDefault();
        }}
      >
        <DropdownMenuLabel>Runbook</DropdownMenuLabel>
        {narrow && canRun && canAdd ? (
          <DropdownMenuItem
            disabled={atLimit}
            onSelect={() => {
              dialogFromMenu.current = true;
              onAdd(menuRef.current);
            }}
          >
            <Plus className="h-4 w-4" />
            Add runbook
          </DropdownMenuItem>
        ) : null}
        {newerVersion && canRun && workable ? (
          <DropdownMenuItem onSelect={openFromMenu(setSwitchOpen)}>
            <Repeat2 className="h-4 w-4" />
            Switch to version {n(newerVersion)}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={onExport}>
          <Download className="h-4 w-4" />
          Export as Markdown
        </DropdownMenuItem>
        {libraryHref ? (
          <DropdownMenuItem asChild>
            <a href={libraryHref}>
              <ArrowUpRight className="h-4 w-4" />
              Open in the Runbooks library
            </a>
          </DropdownMenuItem>
        ) : null}
        {canRun && active ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={openFromMenu(setAbandonOpen)}>
              <XCircle className="h-4 w-4" />
              Abandon run
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const versionText = `Version ${n(run.version)}`;
  const status = run.status === 'active' ? null : runStatusWords(run, now);

  return (
    <section aria-labelledby={titleId} data-runbook-strip="" data-narrow={narrow ? 'true' : undefined} className="space-y-2">
      {narrow ? (
        <div className="flex items-center gap-1">
          <BookCheck className="size-4 shrink-0 text-primary" aria-hidden />
          {/* Only the title truncates: the pinned version (and a completed or abandoned
              run's state) always stays readable, since a touch screen cannot reach a tooltip. */}
          <h2
            id={titleId}
            tabIndex={-1}
            data-runbook-title=""
            className="ml-1 flex min-w-0 flex-1 items-baseline rounded-sm text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span data-runbook-title-text="" className="min-w-0 truncate" title={run.title}>
              {run.title}
            </span>
            {/* The leading space is kept (whitespace-pre), so the heading reads "Title · v4". */}
            <span data-runbook-version="" className="shrink-0 whitespace-pre font-normal tabular-nums text-muted-foreground">
              {` · v${n(run.version)}`}
            </span>
            {status ? (
              <span data-runbook-state="" className="shrink-0 whitespace-pre font-normal text-muted-foreground" title={status}>
                {` · ${narrowStatusWords(run)}`}
              </span>
            ) : null}
          </h2>
          <WhyAttachedButton
            iconOnly
            run={run}
            newerVersion={newerVersion}
            nameOf={nameOf}
            titleOf={titleOf}
            now={now}
            onStartAnother={startAnother}
          />
          {menu}
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary" aria-hidden>
            <BookCheck className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2
                id={titleId}
                tabIndex={-1}
                data-runbook-title=""
                className="min-w-0 rounded-sm text-md font-semibold text-foreground [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {run.title}
              </h2>
              <span className="rounded-sm border border-border px-1.5 py-0.5 text-xs font-medium tabular-nums leading-none text-muted-foreground">
                {versionText}
              </span>
              {status ? <span className="text-xs font-medium text-muted-foreground">{status}</span> : null}
              {newerVersion && workable ? (
                <span className="text-xs text-muted-foreground">A newer version exists (v{n(newerVersion)})</span>
              ) : null}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
              <span>{attachedLine(run, nameOf, now)}</span>
              <WhyAttachedButton
                run={run}
                newerVersion={newerVersion}
                nameOf={nameOf}
                titleOf={titleOf}
                now={now}
                onStartAnother={startAnother}
              />
            </div>
            {progress ? <ProgressLine progress={progress} className="mt-0.5" /> : null}
            {run.status === 'abandoned' && run.abandoned_reason ? (
              <p className="mt-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Abandoned: </span>
                {run.abandoned_reason}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canRun && canAdd ? (
              <Button
                variant="outline"
                size="sm"
                className={cn('h-8', ARIA_DISABLED_LOOK)}
                onClick={atLimit ? undefined : () => onAdd()}
                aria-disabled={atLimit || undefined}
                aria-describedby={atLimit ? limitId : undefined}
              >
                <Plus aria-hidden />
                Add runbook
              </Button>
            ) : null}
            {menu}
          </div>
          {canRun && canAdd && atLimit ? (
            <p id={limitId} className="basis-full text-right text-xs text-muted-foreground">
              {RUN_LIMIT_HINT}
            </p>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={switchOpen}
        onOpenChange={setSwitchOpen}
        title={`Switch this run to version ${n(newerVersion ?? 0)}?`}
        description={
          <>
            Steps that are in both versions keep their status, notes and evidence. Steps that are new start as To do,
            and steps the new version removed are dropped. The case does not change, and the switch is recorded in the
            audit log.
          </>
        }
        confirmLabel={`Switch to version ${n(newerVersion ?? 0)}`}
        // Opened from a menu item that is gone by now: back to the menu button.
        returnFocusRef={menuRef}
        onConfirm={() => {
          if (newerVersion) void onSwitchVersion(newerVersion);
        }}
      />
      <ReasonDialog
        open={abandonOpen}
        onOpenChange={(open) => {
          setAbandonOpen(open);
          if (!open) onAbandonClosed?.();
        }}
        title="Abandon this runbook?"
        description="The run stays on the case, read only, and its steps keep what was recorded. Abandoning never changes the case."
        label="Why are you abandoning it?"
        placeholder="For example: the wrong runbook for this case"
        submitLabel="Abandon run"
        destructive
        error={abandonError}
        onSubmit={onAbandon}
        returnFocusTo={() => menuRef.current}
      />
    </section>
  );
}
