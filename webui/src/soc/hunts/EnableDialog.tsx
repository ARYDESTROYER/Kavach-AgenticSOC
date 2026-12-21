/**
 * Turning the daily event review on (Round 20, HUNT SPEC 6.4, R20-D3: one click after a
 * passing source test). The dialog says what will happen in plain words (when it runs, which
 * sources, about how many reads and the most, that it never closes a case or sends a log value
 * outside, that the person becomes its owner and that reads are audited as made for them, and
 * when the first review runs), then each source's readiness ("Tested {date}: Ready", or why
 * not with a link to its Test tab), the fields each method reads, the time-limit sentence when
 * the plan may reach it, and "Run once now (optional)", since turning it on never looks back.
 *
 * The confirm button "Turn on" is one click; the request helper asks for a fresh sign-in first
 * when the session needs one (`reauth_required`), and with sign-in off there is none. The
 * button stays disabled, with the reason, while a source is not ready or the plan does not fit.
 */
import * as React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { toast } from 'sonner';

import { enableHuntSchedule, runHuntNow } from '@/lib/api-hunts';
import { firstFire } from '@/lib/hunt-zone';
import type { HuntScheduleState } from '@/lib/types-hunts';
import { useTimeFormat } from '@/soc/appearance';
import { useNavigateOptional } from '@/soc/router';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';

import { useHuntGrants } from './grants';
import { Mark, writeErrorText } from './parts';
import { joinWords, plural, scheduleZone, weekdayDay } from './text';

/** The fields each method reads (HUNT SPEC 4.12.5b). */
export const METHOD_FIELDS: readonly { method: string; fields: string }[] = [
  { method: 'Indicator sweep', fields: 'every address, user, host, domain, hash and URL field, for the watchlist and the outside indicators of recent true-positive cases' },
  { method: 'First-seen pairs', fields: 'user.name with source.ip on sign-ins, and user.name with host.name' },
  { method: 'Rare values', fields: 'one field a day, in turn: process.name, dns.question.name, url.domain, user_agent.original, event.action' },
  { method: 'Random review', fields: 'a seeded sample of the day, scored on process.name, dns.question.name, user_agent.original, user.name, host.name and source.ip' },
  { method: 'Library hunts', fields: 'the fields each hunt names (Schedule, Library)' },
];

export interface EnableDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule: HuntScheduleState;
  onEnabled: (next: HuntScheduleState) => void;
  /** Where focus returns when the dialog closes: the control that opened it. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** Where focus returns when that control is gone (Turn on became Turn off). */
  fallbackFocusRef?: React.RefObject<HTMLElement | null>;
}

/** The enable dialog's description (6.4), for the dialog and its test. */
export function enableSentence(schedule: HuntScheduleState, now: number = Date.now()): string {
  const plan = schedule.plan ?? {};
  const time = plan.schedule?.local_time ?? '06:00';
  const zone = scheduleZone(schedule);
  const names = (schedule.readiness ?? []).map((r) => r.name || r.source_id);
  const reads = schedule.plan_reads?.needed ?? 0;
  const cap = schedule.plan_reads?.cap ?? plan.max_reads_per_run ?? 60;
  const first = firstFire(time, zone, plan.schedule?.days ?? ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], now);
  const firstText = first ? ` The first review runs ${weekdayDay(first.fireDate)} at ${time} (${zone}).` : '';
  const what = names.length
    ? `on ${joinWords(names)}: about ${plural(reads, 'read')}, at most ${cap}.`
    : `on the sources you choose, at most ${cap} reads a run.`;
  return (
    `Every day at ${time} (${zone}) this reads the previous day's event logs ${what} ` +
    `It never closes a case or sends a log value outside. ` +
    `You become its owner, and reads are audited as made for you.${firstText}`
  );
}

export function EnableDialog({ open, onOpenChange, schedule, onEnabled, returnFocusRef, fallbackFocusRef }: EnableDialogProps) {
  const t = useTimeFormat();
  const grants = useHuntGrants();
  const can = grants.can;
  const navigate = useNavigateOptional();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [tested, setTested] = React.useState<Record<string, string>>({});
  const readiness = schedule.readiness ?? [];
  const reads = schedule.plan_reads;

  React.useEffect(() => {
    if (!open) return undefined;
    setError(null);
    if (!can('sources', 'read')) return undefined;
    let live = true;
    // Loaded on opening: the Sources client stays out of the Hunts page's first load.
    void import('@/lib/api-sources')
      .then(({ getSourceTestReport }) =>
        Promise.all(
          readiness.map((r) =>
            getSourceTestReport(r.source_id)
              .then((rep) => [r.source_id, rep?.finished_at ?? ''] as const)
              .catch(() => [r.source_id, ''] as const),
          ),
        ),
      )
      .then(
        (pairs) => {
          if (live) setTested(Object.fromEntries(pairs.filter(([, at]) => at)));
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
    // Read once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const blocked =
    !readiness.length
      ? 'Choose at least one source that holds event logs.'
      : readiness.some((r) => !r.ready)
        ? 'Test each source first.'
        : reads && reads.fits === false
          ? 'The plan needs more reads than the review allows per run.'
          : null;

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await enableHuntSchedule(schedule.state_revision ?? 0, schedule.plan_revision ?? 0);
      onEnabled(next);
      onOpenChange(false);
      toast.success('The daily event review is on.');
    } catch (e) {
      setError(writeErrorText(e, 'The review could not be turned on.'));
    } finally {
      setBusy(false);
    }
  };
  const runOnce = async () => {
    setBusy(true);
    setError(null);
    try {
      await runHuntNow();
      toast.success('A review of the last 24 hours started.');
    } catch (e) {
      setError(writeErrorText(e, 'The run could not start.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!busy ? onOpenChange(o) : undefined)}>
      <DialogContent
        className="max-w-xl"
        data-testid="hunt-enable-dialog"
        onCloseAutoFocus={(event) => {
          const opener = returnFocusRef?.current;
          const target = opener?.isConnected ? opener : fallbackFocusRef?.current;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Turn on the daily event review?</DialogTitle>
          <DialogDescription data-testid="hunt-enable-sentence">{enableSentence(schedule)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <section aria-label="Sources" className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Sources</h3>
            {readiness.length ? (
              <ul className="space-y-1.5">
                {readiness.map((r) => (
                  <li key={r.source_id} className="space-y-0.5" data-testid="hunt-enable-source">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{r.name || r.source_id}</span>
                      {r.ready ? (
                        <Mark tone="success">{tested[r.source_id] ? `Tested ${t.day(tested[r.source_id])}: Ready` : 'Ready'}</Mark>
                      ) : (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto gap-1 px-0"
                          onClick={() => {
                            onOpenChange(false);
                            navigate('sources', { sourceId: r.source_id, tab: 'test' });
                          }}
                        >
                          Test this source first
                          <ArrowUpRight className="size-3.5" aria-hidden />
                        </Button>
                      )}
                    </div>
                    {(r.reasons ?? []).map((reason) => (
                      <p key={reason} className="text-xs text-muted-foreground">
                        {reason}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No source is chosen. Choose the sources on the Schedule tab.</p>
            )}
          </section>
          <section aria-label="What each method reads" className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground">What each method reads</h3>
            <dl className="space-y-1">
              {METHOD_FIELDS.map((m) => (
                <div key={m.method}>
                  <dt className="inline font-medium text-foreground">{m.method}: </dt>
                  <dd className="inline text-muted-foreground">{m.fields}</dd>
                </div>
              ))}
            </dl>
          </section>
          {reads?.may_hit_time_limit ? (
            <p className="text-warning-text">{`The run may stop at its ${schedule.plan?.max_minutes_per_run ?? 30} minute limit before every read is made.`}</p>
          ) : null}
          {error ? (
            <p role="alert" className="text-critical-text">
              {error}
            </p>
          ) : null}
          {blocked ? <p className="text-muted-foreground" data-testid="hunt-enable-blocked">{blocked}</p> : null}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {grants.run && grants.readSources ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void runOnce()}
              disabled={busy || !readiness.length}
              title={!readiness.length ? 'Choose at least one source that holds event logs.' : undefined}
            >
              Run once now (optional)
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void turnOn()} disabled={busy || Boolean(blocked)} title={blocked ?? undefined}>
              Turn on
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
