/**
 * Health › Background work (HEALTH SPEC 6.5.5, caption "Jobs shared; workers, investigations,
 * chat and notifications by this process"). The workers table needs `automation:read` (list
 * rows below 640 px); a failing worker shows its redacted error (HEALTH-D24) as text only.
 * The daily event review reads "Daily at 06:00 {zone}, next {time}" (HEALTH-D25); a cadence
 * the page does not know reads "Custom schedule" and is never printed raw.
 */
import { SettingRow } from '@/soc/pages/settings/primitives';
import { ListRows } from '@/design-system/list-row';
import { StatusDot, type StatusTone } from '@/design-system/status-dot';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';
import type { BoundTimeFormat } from '@/soc/appearance';
import type { WorkerRow, WorkerState } from '@/lib/types-health';

import { HEALTH_COPY, NOTIFICATION_TYPE_WORDS, PAUSED_REASON_WORDS, WORKER_STATE_WORDS, workerLabel } from '../copy';
import { formatCount, formatDuration } from '../format';
import { pagePerm, scheduleWords, sectionState } from '../health-view';
import { HealthGroup, PageLink, PhoneRow, RowValue } from '../parts';
import { WhenText, type GroupProps } from './shared';

const WORKER_TONES: Record<WorkerState, StatusTone> = {
  running: 'neutral',
  paused: 'neutral',
  off: 'neutral',
  failing: 'critical',
  stopped: 'warning',
  not_started: 'neutral',
};

/** The schedule cell: the cadence's words, then "next {time}" in the viewer's zone. */
export function scheduleText(worker: WorkerRow, t: BoundTimeFormat): string {
  const words = scheduleWords(worker);
  return worker.next_run_at ? `${words}, next ${t.dayTime(worker.next_run_at)}` : words;
}

/** An empty time cell: a continuous loop has no passes to time ("-"); a scheduled worker that has not run reads "Never". */
function neverWord(worker: WorkerRow): string {
  return worker.cadence === 'continuous' ? '-' : 'Never';
}

function WorkerState({ worker }: { worker: WorkerRow }) {
  return <StatusDot tone={WORKER_TONES[worker.state]}>{WORKER_STATE_WORDS[worker.state]}</StatusDot>;
}

/** The muted lines under a worker's name: why it is paused, or its redacted error. */
function WorkerNotes({ worker }: { worker: WorkerRow }) {
  const paused = worker.state === 'paused' && worker.paused_reason ? PAUSED_REASON_WORDS[worker.paused_reason] : null;
  const error = worker.state === 'failing' && worker.error ? worker.error : null;
  return (
    <>
      {paused ? <span className="block text-xs text-muted-foreground">{paused}</span> : null}
      {error ? <span className="mt-0.5 block break-words text-xs text-muted-foreground">{error}</span> : null}
    </>
  );
}

function jobsText(jobs: GroupProps['health']['background']['jobs']): string {
  const any = jobs.running + jobs.queued + jobs.failed_24h + jobs.succeeded_24h + jobs.partial_24h + jobs.cancelled_24h;
  if (any === 0) return 'No jobs in the last 24 hours';
  return `${formatCount(jobs.running)} running · ${formatCount(jobs.queued)} queued · ${formatCount(jobs.failed_24h)} failed in the last 24 hours`;
}

function chatRefusals(chat: GroupProps['health']['background']['chat']): string | null {
  const g = chat.refused_global_15m;
  const p = chat.refused_person_15m;
  if (g === 0 && p === 0) return null;
  const questions = (n: number) => (n === 1 ? '1 question' : `${formatCount(n)} questions`);
  const atLimit = `turned away at the limit of ${formatCount(chat.global_limit)} at once`;
  const perPerson = `because the same person already had ${formatCount(chat.per_user_limit)} running`;
  if (g > 0 && p > 0) return `${questions(g)} ${atLimit}; ${formatCount(p)} ${perPerson}, in the last 15 minutes.`;
  if (g > 0) return `${questions(g)} ${atLimit}, in the last 15 minutes.`;
  return `${questions(p)} turned away ${perPerson}, in the last 15 minutes.`;
}

export function BackgroundGroup({ health, t, can }: GroupProps) {
  const bg = health.background;
  const workers = bg.workers;
  const jobsPerm = pagePerm('batchjobs');
  const canJobs = !jobsPerm || can(jobsPerm.resource, jobsPerm.action);
  const casePerm = pagePerm('case_manager');
  const canCases = !casePerm || can(casePerm.resource, casePerm.action);
  const inv = bg.investigations;
  const notif = bg.notifications;
  const refusals = chatRefusals(bg.chat);

  return (
    <HealthGroup section="background" state={sectionState(health, 'background')} health={health}>
      {workers === null ? (
        <SettingRow variant="block">
          <p className="text-sm text-muted-foreground">{HEALTH_COPY.workersNeedAccess}</p>
        </SettingRow>
      ) : workers.length === 0 ? (
        <SettingRow variant="block">
          <p className="text-sm text-muted-foreground">{HEALTH_COPY.noWorkers}</p>
        </SettingRow>
      ) : (
        <SettingRow variant="block" bleed>
          <div className="hidden sm:block">
            <Table>
              <TableCaption className="sr-only">Background workers</TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className="xl:pl-5">Worker</TableHead>
                  <TableHead scope="col">State</TableHead>
                  <TableHead scope="col">Schedule</TableHead>
                  <TableHead scope="col">Last success</TableHead>
                  <TableHead scope="col" className="xl:pr-5">Last attempt</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {workers.map((w) => (
                  <TableRow key={w.id} className="hover:bg-transparent" data-worker={w.id}>
                    <TableCell className="max-w-[16rem] align-top xl:pl-5">
                      <span className="block font-medium">{workerLabel(w.id)}</span>
                      <WorkerNotes worker={w} />
                    </TableCell>
                    <TableCell className="align-top">
                      <WorkerState worker={w} />
                    </TableCell>
                    <TableCell className="max-w-[14rem] align-top text-muted-foreground">{scheduleText(w, t)}</TableCell>
                    <TableCell className="align-top tabular-nums text-muted-foreground">
                      <WhenText value={w.last_success_at} never={neverWord(w)} />
                    </TableCell>
                    <TableCell className="align-top tabular-nums text-muted-foreground xl:pr-5">
                      <WhenText value={w.last_attempt_at} never={neverWord(w)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListRows aria-label="Background workers" className="sm:hidden">
            {workers.map((w) => (
              <PhoneRow key={w.id} title={workerLabel(w.id)} status={<WorkerState worker={w} />}>
                <p>
                  {scheduleText(w, t)}
                  {w.last_success_at || w.cadence !== 'continuous' ? (
                    <>
                      {' · last success '}
                      <WhenText value={w.last_success_at} never="never" />
                    </>
                  ) : null}
                </p>
                <WorkerNotes worker={w} />
              </PhoneRow>
            ))}
          </ListRows>
        </SettingRow>
      )}
      <SettingRow
        variant="status"
        label="Jobs"
        help="Exports, resets and other durable work."
        status={
          bg.jobs.readable ? <RowValue>{jobsText(bg.jobs)}</RowValue> : <RowValue tone="critical">Could not be read</RowValue>
        }
        action={canJobs ? <PageLink href="#/batchjobs">Jobs</PageLink> : undefined}
      />
      {inv ? (
        <SettingRow
          variant="status"
          label="Investigations"
          help="AI runs queued and running in this process."
          status={
            <RowValue>
              {formatCount(inv.running)} running · {formatCount(inv.queued)} queued · {formatCount(inv.slots_in_use)} of{' '}
              {formatCount(inv.slots_cap)} slots
              {inv.oldest_queued_seconds !== null ? ` · the oldest has waited ${formatDuration(inv.oldest_queued_seconds)}` : ''}
            </RowValue>
          }
          action={canCases ? <PageLink href="#/case_manager">Case Manager</PageLink> : undefined}
        />
      ) : null}
      <SettingRow
        variant="status"
        label="Chat"
        help="Answers being written now, and questions turned away at a limit."
        status={
          <RowValue second={refusals}>
            {bg.chat.turns_running === 1 ? '1 answer' : `${formatCount(bg.chat.turns_running)} answers`} being written · limit{' '}
            {formatCount(bg.chat.global_limit)} at once, {formatCount(bg.chat.per_user_limit)} per person
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Notifications"
        help="Messages sent to the configured channels in the last hour."
        status={
          <RowValue tone={notif.sent >= 2 && notif.failed * 2 >= notif.sent ? 'warning' : 'neutral'}>
            {notif.channels_enabled === 0 && notif.sent === 0
              ? 'No channels set up'
              : notif.sent === 0
                ? 'No notifications sent in the last hour'
                : `${formatCount(notif.sent)} sent · ${formatCount(notif.failed)} failed in the last hour${
                    notif.by_type.length
                      ? ` · ${notif.by_type.map((n) => `${NOTIFICATION_TYPE_WORDS[n.type]} ${formatCount(n.sent)}`).join(', ')}`
                      : ''
                  }`}
          </RowValue>
        }
        action={
          can('settings', 'manage') ? <PageLink href="#/settings?s=notifications">Alerting &amp; notifications</PageLink> : undefined
        }
      />
    </HealthGroup>
  );
}
