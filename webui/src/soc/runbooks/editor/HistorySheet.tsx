/**
 * The History sheet (Round 14, SPEC §4.10.5, §4.10.12): every version of the runbook with
 * its state and who published it, the reasons a reviewer gave when sending it back to draft
 * (who and when), a step-level comparison between any two versions, and "Restore as draft"
 * (a new draft from that version's text; the live version is untouched). Every version's notes
 * come with the version list, newest first and worded as in the governance strip, so a
 * superseded version's reasons show without reading it; an older server that does not list
 * them falls back to the version documents in hand. People are named as the strip names them
 * ("you" for the signed-in person).
 *
 * Names and text are plain text (#9). Restoring needs `runbooks:manage` and is unavailable in
 * Demo Mode and on a built-in. On a retired runbook it starts a new draft that waits beside the
 * retired version until the runbook is restored. While a draft or a version in review exists
 * the server refuses a restore (nobody's work is overwritten), and while the editor holds
 * unsaved changes the restored draft would replace them, so in both cases Restore is offered
 * disabled with the reason beside it.
 */
import * as React from 'react';
import { History, RotateCcw } from 'lucide-react';

import { getRunbookVersion } from '@/lib/api-runbooks';
import type { RunbookDetail, RunbookReviewNote, RunbookVersionDoc, RunbookVersionListItem } from '@/lib/types-runbooks';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';

import { GovernanceBadge } from '../shared/chips';
import { formatDay } from '../shared/dates';
import { runbookFailure } from '../shared/errors';
import { diffDefinitions, stepChangeLine } from './diff';
import { newestNotesFirst, reviewNoteLine, who } from './GovernanceStrip';

export interface HistorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: RunbookDetail;
  /** The signed-in person, so their own versions and notes read "you". */
  username?: string | null;
  /** Restore is offered (`runbooks:manage`, not Demo, not a built-in). */
  canRestore: boolean;
  /**
   * Why Restore cannot run now, shown beside the disabled buttons: unsaved edits in the
   * editor, or a draft or version in review that the server would refuse to overwrite.
   */
  restoreBlocked?: string | null;
  /** Called with the version to restore; the editor runs the request. */
  onRestore: (version: number) => Promise<void>;
  /** The control that opened the sheet; focus returns to it when the sheet closes. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /**
   * Round 17: the runbook's trials, newest first, one line each ("Trial of v5 · 3 Nov to 1
   * Dec · 112 paired cases · Published by you"); none hides the section.
   */
  trials?: string[];
}

/**
 * Version documents, read once each. A draft keeps its version number across saves, so a
 * document is cached under the runbook's revision as well: after a save the comparison reads
 * the draft again and never shows its text as it was before.
 */
function useVersionDocs(runbookId: string, revision: number) {
  const cache = React.useRef(new Map<string, RunbookVersionDoc>());
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const [error, setError] = React.useState<string | null>(null);
  const key = React.useCallback((version: number) => `${runbookId}:${revision}:${version}`, [runbookId, revision]);
  const load = React.useCallback(
    async (version: number) => {
      if (cache.current.has(key(version))) return;
      try {
        const doc = await getRunbookVersion(runbookId, version);
        cache.current.set(key(version), doc);
        setError(null);
        force();
      } catch (err) {
        setError(runbookFailure(err, 'Could not read that version.').message);
      }
    },
    [runbookId, key],
  );
  const get = React.useCallback((version: number) => cache.current.get(key(version)) ?? null, [key]);
  return { get, load, error };
}

/** The same-text sentence (D5) and what to do about it, under the live version's Restore. */
export const SAME_AS_LIVE_RESTORE_NOTE =
  "This version's text is the live version's, so both investigations would get the same guidance. Edit the draft before starting its trial.";

/** A withdrawn reason, clamped to three lines with "Show all" (plain text, #9). */
function WithdrawnReason({ text }: { text: string }) {
  const [all, setAll] = React.useState(false);
  const id = React.useId();
  const long = text.length > 240 || text.split('\n').length > 3;
  return (
    <span className="block">
      <span id={id} className={all ? 'whitespace-pre-line [overflow-wrap:anywhere]' : 'line-clamp-3 whitespace-pre-line [overflow-wrap:anywhere]'}>
        {text}
      </span>
      {long ? (
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2" aria-expanded={all} aria-controls={id} onClick={() => setAll((v) => !v)}>
          {all ? 'Show less' : 'Show all'}
        </Button>
      ) : null}
    </span>
  );
}

/**
 * Round 19 (SPEC §5.5): what Move back to trial did to a version: withdrawn (with the reason),
 * made live again while another was in trial, or a copy of another version's text.
 */
function VersionEvents({ v, username, versions }: { v: RunbookVersionListItem; username: string | null; versions: RunbookVersionListItem[] }) {
  const lines: React.ReactNode[] = [];
  if (v.withdrawn_at) {
    lines.push(
      <li key="withdrawn" data-version-withdrawn="">
        <span className="font-medium text-foreground">
          {`Moved back to trial ${formatDay(v.withdrawn_at)} by ${who(v.withdrawn_by, username)}${v.withdrawn_reason ? ':' : ''}`}
        </span>
        {v.withdrawn_reason ? <WithdrawnReason text={v.withdrawn_reason} /> : null}
      </li>,
    );
  }
  if (v.reinstated_at) {
    const copy = versions.find((other) => other.copied_from != null && other.version > v.version);
    lines.push(
      <li key="reinstated" data-version-reinstated="">
        {`Live again ${formatDay(v.reinstated_at)}, by ${who(v.reinstated_by, username)}${copy ? `, while v${copy.version.toLocaleString()} was in trial` : ''}`}
      </li>,
    );
  }
  if (v.copied_from != null) {
    lines.push(
      <li key="copied" data-version-copied="">
        {`Copy of v${v.copied_from.toLocaleString()}'s text`}
      </li>,
    );
  }
  if (!lines.length) return null;
  return <ul className="basis-full space-y-1 text-sm text-muted-foreground">{lines}</ul>;
}

export function HistorySheet({
  open,
  onOpenChange,
  detail,
  username = null,
  canRestore,
  restoreBlocked = null,
  onRestore,
  returnFocusRef,
  trials = [],
}: HistorySheetProps) {
  const versions = [...detail.versions].sort((a, b) => b.version - a.version);
  const newest = versions[0]?.version ?? null;
  // Round 17: the version in review that is in a running trial reads In trial, not
  // "Waiting for review" (the library still stores it as in review).
  const runningTrial = detail.trial && detail.trial.phase !== 'ended' ? detail.trial : null;
  const trialOf = (v: { version: number; state: string }) =>
    !!runningTrial && v.state === 'in_review' && runningTrial.version === v.version;
  const live = detail.summary.live_version;
  const [from, setFrom] = React.useState<number | null>(null);
  const [to, setTo] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState<number | null>(null);
  const { get, load, error } = useVersionDocs(detail.summary.id, detail.revision);
  const blockedId = React.useId();
  const working = detail.draft ?? detail.in_review ?? null;
  const retired = detail.summary.retired;
  const workingWords = working
    ? `Version ${working.version.toLocaleString()} is still ${working.state === 'in_review' ? 'in review' : 'a draft'}.`
    : '';
  const blocked =
    restoreBlocked ??
    (!working
      ? null
      : retired
        ? // Publishing waits until the runbook is restored, so that is the way named.
          `${workingWords} Discard it, or restore the runbook and publish it, first.`
        : `${workingWords} Discard or publish it first.`);

  React.useEffect(() => {
    if (!open) return;
    const right = newest;
    const left = live != null && live !== newest ? live : versions[1]?.version ?? null;
    setTo(right);
    setFrom(left);
    // Only when the sheet opens or the version list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, newest, live, versions.length]);

  React.useEffect(() => {
    if (!open) return;
    if (from != null) void load(from);
    if (to != null) void load(to);
  }, [open, from, to, load]);

  const left = from != null ? get(from) : null;
  const right = to != null ? get(to) : null;
  // A version's review notes, newest first: from the version list, else (an older server)
  // from whichever document of it is in hand.
  const inHand = [detail.draft, detail.in_review, detail.live, detail.retired].filter(
    (doc): doc is RunbookVersionDoc => !!doc,
  );
  const notesOf = (item: RunbookVersionListItem): RunbookReviewNote[] =>
    newestNotesFirst(
      item.review_notes ?? (inHand.find((doc) => doc.version === item.version) ?? get(item.version))?.review_notes ?? [],
    );
  const diff = left && right ? diffDefinitions(left.definition, right.definition) : null;

  const restore = async (version: number) => {
    setBusy(version);
    try {
      await onRestore(version);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        size="lg"
        className="overflow-y-auto"
        data-history-sheet=""
        onCloseAutoFocus={
          returnFocusRef
            ? (event) => {
                const target = returnFocusRef.current;
                if (target) {
                  event.preventDefault();
                  target.focus();
                }
              }
            : undefined
        }
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <History className="size-4" aria-hidden />
            History
          </SheetTitle>
          <SheetDescription>
            {`Every version of ${detail.summary.title}. Restoring a version makes a new draft from its text; `}
            {detail.live
              ? 'the live version does not change until a new one is published.'
              : retired
                ? 'the runbook stays retired until someone with permission to publish restores it.'
                : 'nothing is live until a version is published.'}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-6 p-6">
          <section aria-label="Versions" className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Versions</h3>
            {canRestore && blocked ? (
              <p id={blockedId} className="text-sm text-muted-foreground" data-restore-blocked="">
                {blocked}
              </p>
            ) : null}
            <ol className="divide-y divide-border/70 rounded-lg border border-border">
              {versions.map((v) => (
                <li key={v.version} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5" data-version={v.version}>
                  <span className="font-medium tabular-nums text-foreground">v{v.version.toLocaleString()}</span>
                  <GovernanceBadge state={trialOf(v) ? 'trial' : v.state} />
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {v.published_by
                      ? `Published by ${who(v.published_by, username)}${v.published_at ? ` on ${formatDay(v.published_at)}` : ''}`
                      : v.state === 'draft'
                        ? 'Not published'
                        : trialOf(v)
                          ? `In trial${runningTrial?.started_at ? ` since ${formatDay(runningTrial.started_at)}` : ''}`
                          : v.state === 'in_review'
                            ? 'Waiting for review'
                            : ''}
                  </span>
                  {canRestore && v.state !== 'draft' ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8"
                      disabled={busy !== null || !!blocked}
                      aria-describedby={blocked ? blockedId : undefined}
                      onClick={() => void restore(v.version)}
                    >
                      <RotateCcw aria-hidden />
                      {`Restore v${v.version.toLocaleString()} as draft`}
                    </Button>
                  ) : null}
                  <VersionEvents v={v} username={username} versions={versions} />
                  {canRestore && v.state === 'published' && v.version === live && !blocked ? (
                    <p className="basis-full text-xs text-muted-foreground" data-restore-same-as-live="">
                      {SAME_AS_LIVE_RESTORE_NOTE}
                    </p>
                  ) : null}
                  {notesOf(v).length ? (
                    <ul
                      className="basis-full space-y-1.5 border-l-2 border-border pl-3"
                      aria-label={`Review notes on v${v.version.toLocaleString()}`}
                      data-version-notes=""
                    >
                      {notesOf(v).map((note, index) => (
                        <li key={`${note.at}-${index}`} className="text-sm">
                          <span className="font-medium text-foreground">{`${reviewNoteLine(note, username)}: `}</span>
                          <span className="whitespace-pre-line text-foreground [overflow-wrap:anywhere]">{note.text}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>

          {trials.length ? (
            <section aria-label="Trials" className="space-y-2" data-history-trials="">
              <h3 className="text-sm font-semibold text-foreground">Trials</h3>
              <ol className="divide-y divide-border/70 rounded-lg border border-border">
                {trials.map((line) => (
                  <li key={line} className="px-3 py-2.5 text-sm text-foreground [overflow-wrap:anywhere]">
                    {line}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {versions.length > 1 ? (
            <section aria-label="Compare versions" className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Compare</h3>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Select value={from != null ? String(from) : ''} onValueChange={(v) => setFrom(Number(v))}>
                  <SelectTrigger aria-label="Earlier version" className="h-8 w-28">
                    <SelectValue placeholder="Version" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.version} value={String(v.version)}>
                        {`v${v.version.toLocaleString()}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-muted-foreground">to</span>
                <Select value={to != null ? String(to) : ''} onValueChange={(v) => setTo(Number(v))}>
                  <SelectTrigger aria-label="Later version" className="h-8 w-28">
                    <SelectValue placeholder="Version" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.version} value={String(v.version)}>
                        {`v${v.version.toLocaleString()}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {error ? (
                <p role="alert" className="text-sm text-critical-text">
                  {error}
                </p>
              ) : null}
              {left && right ? (
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p>{`v${left.version.toLocaleString()} written by ${who(left.author, username)}${left.published_by ? `, published by ${who(left.published_by, username)}` : ''}.`}</p>
                  <p>{`v${right.version.toLocaleString()} written by ${who(right.author, username)}${right.published_by ? `, published by ${who(right.published_by, username)}` : ''}.`}</p>
                </div>
              ) : null}
              {diff ? (
                diff.same ? (
                  <p className="text-sm text-muted-foreground">These two versions hold the same runbook.</p>
                ) : (
                  <div className="space-y-3" data-version-diff="">
                    {diff.steps.length ? (
                      <div className="space-y-1">
                        <h4 className="text-sm font-medium text-foreground">Steps</h4>
                        <ul className="space-y-1">
                          {diff.steps.map((change, i) => (
                            <li key={`${change.id}-${change.kind}-${i}`} className="text-sm text-foreground [overflow-wrap:anywhere]" data-step-change={change.kind}>
                              {stepChangeLine(change)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {diff.header.length ? (
                      <div className="space-y-1">
                        <h4 className="text-sm font-medium text-foreground">Runbook fields</h4>
                        <dl className="space-y-2">
                          {diff.header.map((change) => (
                            <div key={change.field} className="text-sm">
                              <dt className="font-medium text-foreground">{change.label}</dt>
                              <dd className="text-muted-foreground [overflow-wrap:anywhere]">
                                <span className="line-through decoration-muted-foreground/60">{change.before}</span>
                                <span aria-hidden> → </span>
                                <span className="sr-only"> changed to </span>
                                <span className="text-foreground">{change.after}</span>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                  </div>
                )
              ) : from != null && to != null && !error ? (
                <p className="text-sm text-muted-foreground">Reading both versions.</p>
              ) : null}
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
