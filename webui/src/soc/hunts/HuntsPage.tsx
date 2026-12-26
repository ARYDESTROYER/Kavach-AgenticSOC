/**
 * The Hunts page (Round 20, HUNT SPEC 6.1, 6.2, 6.5): the daily event review's reports, leads,
 * schedule and metrics. `#/hunts?tab=reports|leads|schedule|metrics&run=<run_id>&lead=<lead key>`
 * under Workspace, `hunts:read`. A lazy chunk: the registry holds only its import thunk.
 *
 * The title row (Round 16: no header band) carries the state, a dot and words (Round 21
 * UIG2-D28: a state is not a chip), and one primary action:
 *
 *   off, never on   "Off"                                   Set up the review (Schedule)
 *   off             "Off"                                   Turn on (the enable dialog)
 *   on              "On · next run {weekday} {time} ({zone})" Run now
 *   running         "Running · {slot}, {k} of {n}"           Run now, disabled ("A daily event review is running.")
 *   paused          "Paused"                                Turn on again (the enable dialog)
 *   Demo            no state                                none (the page's Demo notice says it)
 *
 * On the Schedule tab the header leaves out its action (UIG2-D27): the tab's save bar holds
 * Run now and Turn on, because turning the review on waits for a saved plan.
 *
 * Every action follows the server's grants and, while role-based access is off, its role floors
 * (`grants.ts`); Turn on also needs `sources:read`, and says so when it is missing. Focus returns
 * to the control that opened the enable dialog.
 *
 * Then the page's banners (Demo, off with reports, paused, the first run, a running review with
 * its progress) and four tabs (Left and Right, Home and End move between them). The `hunts`
 * topic's frames keep the page fresh (`useHuntsData`).
 */
import * as React from 'react';
import { toast } from 'sonner';

import { disableHuntSchedule, getHuntLibrary, huntErrorCode, runHuntNow } from '@/lib/api-hunts';
import type { HuntScheduleState } from '@/lib/types-hunts';
import { Callout, Panel } from '@/design-system';
import type { StatusTone } from '@/design-system/status-dot';
import { LoadingState } from '@/design-system/loading';
import { useLoadingTurn } from '@/soc/components/RegionLoadingState';
import { rememberHuntsPageWait } from './page-wait';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { LoadError } from '@/soc/components/LoadError';
import { PageContainer } from '@/soc/components/PageContainer';
import { PageHeader } from '@/soc/components/PageHeader';
import { TourStart } from '@/soc/tours/TourStart';
import { jobState } from '@/soc/components/system-states';
import { useDemo } from '@/soc/demo';
import { useMediaQuery } from '@/soc/hooks/useMediaQuery';
import { PageAccess } from '@/soc/pages/PageAccess';
import { useNavigateOptional, useRoute } from '@/soc/router';
import { Button } from '@/ui/button';
import { Progress } from '@/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/tabs';

import { EnableDialog } from './EnableDialog';
import { TURN_ON_NEEDS_SOURCES, useHuntGrants } from './grants';
import { LeadsTab } from './LeadsTab';
import { MetricsTab } from './MetricsTab';
import { Mark, ReasonButton, writeErrorText } from './parts';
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
  scheduleZone,
  tabFromWord,
  type HuntTab,
} from './text';
import { useHuntsData } from './useHunts';

/** Below this width the page takes its phone layout (390 px in the spec). */
export const PHONE_QUERY = '(max-width: 767.98px)';

type ChipTone = StatusTone;

/**
 * The tone of a running review: the tone the Jobs page gives a running job (UIG1's
 * `jobState('running')`, info: SIGNOFF S13 keeps a running job on the info tone; UIG2-D28).
 */
export const RUNNING_TONE: ChipTone = jobState('running').tone;

/** The state and the primary action of the title row (6.2). */
export function headerState(schedule: HuntScheduleState | null, demo: boolean): {
  /** The state's words, or null when the header shows no state (Demo: the notice says it). */
  chip: string | null;
  tone: ChipTone;
  action: 'setup' | 'turn_on' | 'run_now' | 'turn_on_again' | null;
  running: boolean;
} {
  // One Demo indicator per page (UIG2-D10): the top bar chip and the page's Demo notice.
  if (demo) return { chip: null, tone: 'neutral', action: null, running: false };
  if (!schedule) return { chip: 'Off', tone: 'neutral', action: null, running: false };
  const active = schedule.active_run;
  if (active) {
    const slot = active.slot && active.slot > 0 ? SLOT_NAMES[String(active.slot)] ?? `Method ${active.slot}` : 'Starting';
    const of = active.of ? `, ${active.slot ?? 0} of ${active.of}` : '';
    return { chip: `Running · ${slot}${of}`, tone: RUNNING_TONE, action: 'run_now', running: true };
  }
  // The healthy default is neutral; colour marks only an exception (UIG1-D2, UIG2-D28).
  if (schedule.state === 'on') {
    const next = schedule.next_fire ? nextRunShort(schedule.next_fire.local, schedule.next_fire.zone) : '';
    return { chip: next ? `On · next run ${next}` : 'On', tone: 'neutral', action: 'run_now', running: false };
  }
  if (schedule.state === 'paused') return { chip: 'Paused', tone: 'warning', action: 'turn_on_again', running: false };
  return { chip: 'Off', tone: 'neutral', action: schedule.enabled_at ? 'turn_on' : 'setup', running: false };
}

function HuntsView() {
  const route = useRoute();
  const opts = route.page === 'hunts' ? route.opts : undefined;
  const tab = tabFromWord(opts?.tab);
  const navigate = useNavigateOptional();
  const grants = useHuntGrants();
  const demo = useDemo().active;
  const phone = useMediaQuery(PHONE_QUERY);
  const data = useHuntsData();
  const { schedule, reports } = data;
  const [enableOpen, setEnableOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const actionRef = React.useRef<HTMLButtonElement>(null);
  // Where focus returns when the enable dialog closes: the control that opened it (the title
  // row's action or the Schedule tab's Turn on), else the title row's action.
  const openerRef = React.useRef<HTMLElement | null>(null);
  const openEnable = React.useCallback(() => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : actionRef.current;
    setEnableOpen(true);
  }, []);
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
  // The server's grants with its role floors while role-based access is off (`grants.ts`).
  const canManage = grants.manage;
  const canRun = grants.run && grants.readSources;
  const canReadSources = grants.readSources;
  // Turning the review on needs `sources:read` beside `hunts:manage` (the enable route).
  const turnOnBlocked = canReadSources ? null : TURN_ON_NEEDS_SOURCES;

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

  // "Set up the review" moves focus to the Schedule tab's trigger once the tab is shown, so a
  // keyboard lands where the next step is (the header's own button leaves the page there).
  const focusScheduleTab = React.useRef(false);
  React.useEffect(() => {
    if (!focusScheduleTab.current || tab !== 'schedule') return;
    focusScheduleTab.current = false;
    document.querySelector<HTMLElement>('[data-hunt-tab="schedule"]')?.focus();
  }, [tab]);

  let primary: React.ReactNode = null;
  // Never on, on any tab but Schedule: "Set up the review" opens the Schedule tab. On the
  // Schedule tab the header holds no action (UIG2-D27): its save bar has Run now and Turn on.
  const action = tab === 'schedule' ? null : state.action;
  if (action === 'setup' && canManage) {
    primary = (
      <Button
        ref={actionRef}
        type="button"
        onClick={() => {
          focusScheduleTab.current = true;
          goTab('schedule');
        }}
      >
        Set up the review
      </Button>
    );
  } else if ((action === 'turn_on' || action === 'turn_on_again') && canManage) {
    primary = (
      <ReasonButton
        buttonRef={actionRef}
        reason={turnOnBlocked}
        tipId="hunt-turn-on-tip"
        onClick={openEnable}
        data-testid="hunt-header-turn-on"
      >
        {action === 'turn_on' ? 'Turn on' : 'Turn on again'}
      </ReasonButton>
    );
  } else if (action === 'run_now' && canRun) {
    // While a review runs the button stays focusable (aria-disabled), so its reason, in the
    // shared tooltip, is reachable by keyboard too.
    primary = (
      <ReasonButton
        buttonRef={actionRef}
        reason={state.running ? RUNNING_TOOLTIP : null}
        tipId="hunt-running-tip"
        onClick={() => void runNow()}
        disabled={busy}
      >
        Run now
      </ReasonButton>
    );
  }

  const header = (
    <PageHeader
      title={PAGE_TITLE}
      help={PAGE_HELP}
      helpFooter={<TourStart tour="hunts" variant="help-tip" />}
      controls={
        schedule && state.chip ? (
          <Mark tone={state.tone} className="text-sm" data-testid="hunt-state-chip">
            {state.chip}
          </Mark>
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
        <HuntsPageLoading />
      </div>
    );
  } else {
    const active = schedule.active_run;
    body = (
      <>
        <Banners schedule={schedule} hasReports={reports.length > 0} demo={demo} />
        {active ? (
          <Panel as="div" className="space-y-1.5" data-testid="hunt-running">
            <p className="text-sm text-foreground">
              {`Reviewing ${reviewDay(active.reviewed_date)} (${scheduleZone(schedule)}): ${active.slot && active.slot > 0 ? SLOT_NAMES[String(active.slot)] ?? `method ${active.slot}` : 'starting'}, step ${active.slot ?? 0} of ${active.of ?? 7}.`}
            </p>
            <Progress value={active.of ? Math.round(((active.slot ?? 0) / active.of) * 100) : 0} aria-label="Progress of the daily event review" />
          </Panel>
        ) : null}
        <Tabs value={tab} onValueChange={(v) => goTab(v as HuntTab)}>
          <TabsList variant="underline" aria-label="Hunts views" data-tour="hunt.tabs">
            {HUNT_TABS.map((id) => (
              <TabsTrigger key={id} value={id} data-hunt-tab={id}>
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
                zone={reports[0]?.zone ?? scheduleZone(schedule)}
                canReadSources={canReadSources}
                suppressionDays={schedule.plan?.suppression_default_days}
                library={library}
                leadFrame={data.leadFrame}
                leadKey={opts?.lead}
                runId={opts?.run}
                onOpenLead={(lead) =>
                  navigate('hunts', lead ? { tab: 'leads', run: lead.runId, lead: lead.leadKey } : { tab: 'leads' })
                }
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
                onTurnOn={openEnable}
                turnOnBlocked={turnOnBlocked}
                onTurnOff={() => void turnOff()}
                onRunNow={() => void runNow()}
              />
            ) : null}
          </TabsContent>
          <TabsContent value="metrics" className="mt-5">
            {tab === 'metrics' ? <MetricsTab reports={reports} library={library} phone={phone} /> : null}
          </TabsContent>
        </Tabs>
        <EnableDialog open={enableOpen} onOpenChange={setEnableOpen} schedule={schedule} onEnabled={data.setSchedule} returnFocusRef={openerRef} fallbackFocusRef={actionRef} />
      </>
    );
  }

  return (
    <PageContainer variant="wide">
      <div className="space-y-4 pb-10">
        {header}
        {demo ? <DemoNotice data-testid="hunts-demo-note" data-tour="hunt.demo-note">{DEMO_SENTENCE}</DemoNotice> : null}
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

/** The page's first load: a region of the Hunts wait under the header and tabs (UIL 7.2). */
function HuntsPageLoading() {
  const turn = useLoadingTurn('hunts', true);
  rememberHuntsPageWait(turn.startedAt);
  return (
    <LoadingState
      ref={turn.ref as React.Ref<HTMLDivElement>}
      presence={turn.presence}
      startedAt={turn.startedAt}
      label="Loading the daily event review"
      layout="panel"
      shape="panel"
    />
  );
}

export default function HuntsPage() {
  return (
    <PageAccess resource="hunts" action="read" title={PAGE_TITLE} message="You do not have access to the daily event review.">
      <HuntsView />
    </PageAccess>
  );
}
