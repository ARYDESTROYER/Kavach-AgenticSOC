/**
 * The Hunts page (Round 20, HUNT SPEC 6.1, 6.2, 6.5): the daily event review's reports, leads,
 * schedule and metrics. `#/hunts?tab=reports|leads|schedule|metrics&run=<run_id>&lead=<lead key>`
 * under Workspace, `hunts:read`. A lazy chunk: the registry holds only its import thunk.
 *
 * The title row (Round 16: no header band) carries the state chip and one primary action:
 *
 *   off, never on   "Off"                                   Set up the review (Schedule)
 *   off             "Off"                                   Turn on (the enable dialog)
 *   on              "On · next run {weekday} {time} ({zone})" Run now
 *   running         "Running · {slot}, {k} of {n}"           Run now, disabled ("A daily event review is running.")
 *   paused          "Paused"                                Turn on again (the enable dialog)
 *   Demo            "Demo"                                  none
 *
 * Then the page's banners (Demo, off with reports, paused, the first run, a running review with
 * its progress) and four tabs (Left and Right, Home and End move between them). The `hunts`
 * topic's frames keep the page fresh (`useHuntsData`).
 */
import * as React from 'react';
import { toast } from 'sonner';

import { disableHuntSchedule, getHuntLibrary, huntErrorCode, runHuntNow } from '@/lib/api-hunts';
import type { HuntScheduleState } from '@/lib/types-hunts';
import { Callout } from '@/design-system';
import { DelayedLoadingState } from '@/soc/components/DelayedLoadingState';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { LoadError } from '@/soc/components/LoadError';
import { PageContainer } from '@/soc/components/PageContainer';
import { PageHeader } from '@/soc/components/PageHeader';
import { useDemo } from '@/soc/demo';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { PageAccess, usePermission } from '@/soc/pages/PageAccess';
import { useNavigateOptional, useRoute } from '@/soc/router';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Progress } from '@/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/tooltip';

import { EnableDialog } from './EnableDialog';
import { LeadsTab } from './LeadsTab';
import { MetricsTab } from './MetricsTab';
import { Mark, writeErrorText } from './parts';
import { ReportsTab } from './ReportsTab';
import { ScheduleTab } from './ScheduleTab';
import {
  DEMO_SENTENCE,
  HUNT_TABS,
  LOAD_ERROR,
  OFF_BANNER,
  PAGE_HELP,
  PAGE_TITLE,
  RUNNING_TOOLTIP,
  SLOT_NAMES,
  STORE_DOWN,
  TAB_LABELS,
  firstRunSentence,
  nextRunShort,
  reviewDay,
  tabFromWord,
  type HuntTab,
} from './text';
import { useHuntsData } from './useHunts';

/** Below this width the page takes its phone layout (390 px in the spec). */
export const PHONE_QUERY = '(max-width: 767.98px)';

type ChipTone = 'success' | 'info' | 'warning' | 'neutral';

/** The state chip and the primary action of the title row (6.2). */
export function headerState(schedule: HuntScheduleState | null, demo: boolean): {
  chip: string;
  tone: ChipTone;
  action: 'setup' | 'turn_on' | 'run_now' | 'turn_on_again' | null;
  running: boolean;
} {
  if (demo) return { chip: 'Demo', tone: 'neutral', action: null, running: false };
  if (!schedule) return { chip: 'Off', tone: 'neutral', action: null, running: false };
  const active = schedule.active_run;
  if (active) {
    const slot = active.slot && active.slot > 0 ? SLOT_NAMES[String(active.slot)] ?? `Method ${active.slot}` : 'Starting';
    const of = active.of ? `, ${active.slot ?? 0} of ${active.of}` : '';
    return { chip: `Running · ${slot}${of}`, tone: 'info', action: 'run_now', running: true };
  }
  if (schedule.state === 'on') {
    const next = schedule.next_fire ? nextRunShort(schedule.next_fire.local, schedule.next_fire.zone) : '';
    return { chip: next ? `On · next run ${next}` : 'On', tone: 'success', action: 'run_now', running: false };
  }
  if (schedule.state === 'paused') return { chip: 'Paused', tone: 'warning', action: 'turn_on_again', running: false };
  return { chip: 'Off', tone: 'neutral', action: schedule.enabled_at ? 'turn_on' : 'setup', running: false };
}

function HuntsView() {
  const route = useRoute();
  const opts = route.page === 'hunts' ? route.opts : undefined;
  const tab = tabFromWord(opts?.tab);
  const navigate = useNavigateOptional();
  const can = usePermission();
  const demo = useDemo().active;
  const phone = useMediaQuery(PHONE_QUERY);
  const data = useHuntsData();
  const { schedule, reports } = data;
  const [enableOpen, setEnableOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const actionRef = React.useRef<HTMLButtonElement>(null);
  const [library, setLibrary] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    const controller = new AbortController();
    getHuntLibrary(controller.signal).then(
      (r) => {
        if (!controller.signal.aborted) setLibrary(Object.fromEntries((r.items ?? []).map((h) => [h.id, h.name])));
      },
      () => undefined,
    );
    return () => controller.abort();
  }, []);

  const state = headerState(schedule, demo);
  const canManage = can('hunts', 'manage');
  const canRun = can('hunts', 'run') && can('sources', 'read');
  const canReadSources = can('sources', 'read');

  const goTab = (next: HuntTab) => navigate('hunts', { ...(next === 'reports' ? {} : { tab: next }), ...(opts?.run ? { run: opts.run } : {}) });

  const runNow = async () => {
    setBusy(true);
    try {
      await runHuntNow();
      toast.success('A review of the last 24 hours started.');
      data.reload();
    } catch (e) {
      toast.error(writeErrorText(e, 'The run could not start.'));
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    if (!schedule) return;
    setBusy(true);
    try {
      data.setSchedule(await disableHuntSchedule(schedule.state_revision ?? 0));
      toast.success('The daily event review is off.');
    } catch (e) {
      toast.error(writeErrorText(e, 'The review could not be turned off.'));
    } finally {
      setBusy(false);
    }
  };

  let primary: React.ReactNode = null;
  if (state.action === 'setup' && canManage) {
    primary = (
      <Button ref={actionRef} type="button" onClick={() => goTab('schedule')}>
        Set up the review
      </Button>
    );
  } else if ((state.action === 'turn_on' || state.action === 'turn_on_again') && canManage) {
    primary = (
      <Button ref={actionRef} type="button" onClick={() => setEnableOpen(true)}>
        {state.action === 'turn_on' ? 'Turn on' : 'Turn on again'}
      </Button>
    );
  } else if (state.action === 'run_now' && canRun) {
    // While a review runs the button stays focusable (aria-disabled), so its reason, in the
    // shared tooltip, is reachable by keyboard too.
    const button = (
      <Button
        ref={actionRef}
        type="button"
        onClick={() => (state.running ? undefined : void runNow())}
        disabled={busy}
        aria-disabled={state.running || undefined}
        aria-describedby={state.running ? 'hunt-running-tip' : undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        Run now
      </Button>
    );
    primary = state.running ? (
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent id="hunt-running-tip">{RUNNING_TOOLTIP}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    ) : (
      button
    );
  }

  const header = (
    <PageHeader
      title={PAGE_TITLE}
      help={PAGE_HELP}
      controls={
        schedule || demo ? (
          <Badge variant="outline" className="gap-1.5 font-normal" data-testid="hunt-state-chip">
            <Mark tone={state.tone} className="text-xs">
              {state.chip}
            </Mark>
          </Badge>
        ) : null
      }
      actions={primary}
    />
  );

  const storeDown = huntErrorCode(data.scheduleError) === 'hunt_store_unavailable' || huntErrorCode(data.reportsError) === 'hunt_store_unavailable';
  let body: React.ReactNode;
  if (storeDown) {
    body = (
      <Callout intent="error" title={LOAD_ERROR} data-testid="hunts-store-down">
        {STORE_DOWN}
      </Callout>
    );
  } else if (data.scheduleError && !schedule) {
    body = <LoadError error={data.scheduleError} title={LOAD_ERROR} fallback={writeErrorText(data.scheduleError, 'Try again.')} retryLabel="Try again" onRetry={data.reload} />;
  } else if (!schedule || !reports) {
    body = (
      <div className="min-h-[32rem]" data-testid="hunts-loading">
        <DelayedLoadingState label="Loading the daily event review" layout="panel" shape="panel" />
      </div>
    );
  } else {
    const active = schedule.active_run;
    body = (
      <>
        <Banners schedule={schedule} hasReports={reports.length > 0} demo={demo} />
        {active ? (
          <div className="space-y-1.5 rounded-md border border-border bg-card px-4 py-3" data-testid="hunt-running">
            <p className="text-sm text-foreground">
              {`Reviewing ${reviewDay(active.reviewed_date)} (${schedule.plan?.schedule?.timezone ?? 'UTC'}): ${active.slot && active.slot > 0 ? SLOT_NAMES[String(active.slot)] ?? `method ${active.slot}` : 'starting'}, step ${active.slot ?? 0} of ${active.of ?? 7}.`}
            </p>
            <Progress value={active.of ? Math.round(((active.slot ?? 0) / active.of) * 100) : 0} aria-label="Progress of the daily event review" />
          </div>
        ) : null}
        <Tabs value={tab} onValueChange={(v) => goTab(v as HuntTab)}>
          <TabsList variant="underline" aria-label="Hunts views">
            {HUNT_TABS.map((id) => (
              <TabsTrigger key={id} value={id}>
                {TAB_LABELS[id]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="reports" className="mt-5">
            {tab === 'reports' ? (
              <ReportsTab
                schedule={schedule}
                reports={reports}
                runId={opts?.run}
                leadKey={opts?.lead}
                canReadSources={canReadSources}
                canManage={canManage}
                demo={demo}
                phone={phone}
                library={library}
                leadFrame={data.leadFrame}
                runFrame={data.runFrame}
              />
            ) : null}
          </TabsContent>
          <TabsContent value="leads" className="mt-5">
            {tab === 'leads' ? (
              <LeadsTab
                demo={demo}
                phone={phone}
                canReadSources={canReadSources}
                suppressionDays={schedule.plan?.suppression_default_days}
                library={library}
                leadFrame={data.leadFrame}
              />
            ) : null}
          </TabsContent>
          <TabsContent value="schedule" className="mt-5">
            {tab === 'schedule' ? (
              <ScheduleTab
                schedule={schedule}
                demo={demo}
                busy={busy}
                onSaved={data.setSchedule}
                onReload={data.reload}
                onTurnOn={() => setEnableOpen(true)}
                onTurnOff={() => void turnOff()}
                onRunNow={() => void runNow()}
              />
            ) : null}
          </TabsContent>
          <TabsContent value="metrics" className="mt-5">
            {tab === 'metrics' ? <MetricsTab reports={reports} library={library} /> : null}
          </TabsContent>
        </Tabs>
        <EnableDialog open={enableOpen} onOpenChange={setEnableOpen} schedule={schedule} onEnabled={data.setSchedule} returnFocusRef={actionRef} />
      </>
    );
  }

  return (
    <PageContainer variant="wide">
      <div className="space-y-4 pb-10">
        {header}
        {demo ? <DemoNotice data-testid="hunts-demo-note">{DEMO_SENTENCE}</DemoNotice> : null}
        {body}
      </div>
    </PageContainer>
  );
}

/** The page's banners (6.5): off with reports, paused, and the first run after turning on. */
function Banners({ schedule, hasReports, demo }: { schedule: HuntScheduleState; hasReports: boolean; demo: boolean }) {
  if (demo) return null;
  if (schedule.state === 'paused') {
    return (
      <Callout intent="warning" title="The daily event review is paused" data-testid="hunts-paused">
        {schedule.paused_sentence ?? 'Turn it on again to become its owner.'}
      </Callout>
    );
  }
  if (schedule.state === 'off' && hasReports) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="hunts-off-banner">
        {OFF_BANNER}
      </p>
    );
  }
  if (schedule.state === 'on' && !schedule.last_attempt && schedule.next_fire) {
    return (
      <p className="text-sm text-foreground" data-testid="hunts-first-run">
        {firstRunSentence(schedule.next_fire.local, schedule.next_fire.zone, schedule.next_fire.reviewed_date)}
      </p>
    );
  }
  return null;
}

export default function HuntsPage() {
  return (
    <PageAccess resource="hunts" action="read" title={PAGE_TITLE} message="You do not have access to the daily event review.">
      <HuntsView />
    </PageAccess>
  );
}
