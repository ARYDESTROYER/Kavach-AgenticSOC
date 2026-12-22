/**
 * The Health section of Settings (Round 20, HEALTH SPEC 6): whether this deployment is healthy
 * and the figures behind it. One read (`GET /api/health/runtime`), polled every 15 s while
 * the tab is visible.
 *
 * Under the shell's title row: the toolbar row (the Checked line; Hour or Day, Copy
 * diagnostics and Refresh), the Demo notice in Demo mode, the status panel, the subsystem
 * strip, then the eight groups in one column, paired in two from 75rem of section width.
 * A withheld group is not drawn; one line after the last group names what the viewer's
 * role does not see. A verdict change is announced once, politely (HEALTH-D22).
 *
 * Lazy: the Settings chunk carries only the wrapper (`pages/settings/health.tsx`), and the
 * eight groups are a second chunk (`HealthGroups`, SPEC 9.4) this section starts loading
 * when it mounts, in parallel with the first read. The figures show once both have
 * arrived, so the page never fills in two steps.
 */
import * as React from 'react';

import { usePermission } from '@/soc/pages/PageAccess';
import { useTimeFormat } from '@/soc/appearance';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';
import { EmptyState } from '@/soc/components/EmptyState';
import { Button } from '@/ui/button';
import type { HealthSectionId } from '@/lib/types-health';

import { HEALTH_COPY, RESTRICTION_WORDS } from './copy';
import type { TrendWindowName } from './HealthTrend';
import { HealthToolbar } from './HealthToolbar';
import { SECTION_ORDER } from './health-view';
import { focusGroup, prefersReducedMotion } from './parts';
import { StatusPanel } from './StatusPanel';
import { SubsystemStrip } from './SubsystemStrip';
import { useRuntimeHealth } from './useRuntimeHealth';
import type { GroupProps } from './groups/shared';

type GroupsComponent = React.ComponentType<GroupProps>;

/** The groups chunk, kept once loaded (a later visit renders at once). */
let loadedGroups: GroupsComponent | null = null;

/** Load the groups chunk; `null` when it could not load (the page says so). */
function loadGroups(): Promise<GroupsComponent | null> {
  return import('./HealthGroups').then(
    (m) => {
      loadedGroups = m.default;
      return m.default;
    },
    () => null,
  );
}

/** The groups chunk: `undefined` while it loads, `null` if it failed. */
function useGroups(): GroupsComponent | null | undefined {
  const [groups, setGroups] = React.useState<GroupsComponent | null | undefined>(() => loadedGroups ?? undefined);
  React.useEffect(() => {
    if (groups !== undefined) return;
    let live = true;
    void loadGroups().then((g) => {
      if (live) setGroups(() => g);
    });
    return () => {
      live = false;
    };
  }, [groups]);
  return groups;
}

/** Where the trend window choice is kept (a per-viewer convenience; Hour when unreadable). */
export const TREND_WINDOW_KEY = 'soc.health.trend-window';

function readWindow(): TrendWindowName {
  try {
    return window.localStorage.getItem(TREND_WINDOW_KEY) === 'day' ? 'day' : 'hour';
  } catch {
    return 'hour';
  }
}

function writeWindow(value: TrendWindowName): void {
  try {
    window.localStorage.setItem(TREND_WINDOW_KEY, value);
  } catch {
    /* storage refused: the choice lasts this visit */
  }
}

/** The Health group a deep link names (`#/settings?s=health&a=health-store`), if any. */
function anchorSection(): HealthSectionId | null {
  try {
    const m = /[?&]a=health-([a-z]+)/.exec(window.location.hash || '');
    const id = m?.[1] as HealthSectionId | undefined;
    return id && SECTION_ORDER.includes(id) ? id : null;
  } catch {
    return null;
  }
}

/** The page's first-load box: the content replaces it without a jump (HEALTH SPEC 6.8). */
export function HealthLoadingBox() {
  return (
    <div className="min-h-[36rem]" data-testid="health-loading">
      <RegionLoadingState
        page="settings"
        label={HEALTH_COPY.checking}
        description={HEALTH_COPY.checkingDescription}
        layout="panel"
        shape="panel"
      />
    </div>
  );
}

/**
 * Whether the shell reports a planned, supervised update (the backend restarts on purpose):
 * the shell marks its main element while it reconnects. Read at render; the page renders
 * again on every read, and a read is what fails while the backend restarts.
 */
function plannedUpdateNow(): boolean {
  return typeof document !== 'undefined' && Boolean(document.getElementById('socMain')?.hasAttribute('data-updating'));
}

export default function HealthSection() {
  const t = useTimeFormat();
  const hasPermission = usePermission();
  const [trendWindow, setTrendWindow] = React.useState<TrendWindowName>(readWindow);
  const state = useRuntimeHealth({ window: trendWindow });
  const Groups = useGroups();
  const plannedUpdate = plannedUpdateNow();
  // The figures show once the read and the groups chunk have both arrived.
  const data = Groups === undefined ? null : state.data;

  // A deep link to a group scrolls there and moves focus once the figures are on screen.
  const anchoredRef = React.useRef(false);
  React.useEffect(() => {
    if (!data || anchoredRef.current) return;
    anchoredRef.current = true;
    const section = anchorSection();
    if (section) window.requestAnimationFrame(() => focusGroup(section, prefersReducedMotion()));
  }, [data]);

  // A "Try again" on the error page leaves the page once its read succeeds: a keyboard user
  // who pressed it continues from Refresh, never from the top of the page.
  const retriedRef = React.useRef(false);
  const sectionRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!data || !retriedRef.current) return;
    retriedRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) {
      sectionRef.current?.querySelector<HTMLButtonElement>('[data-health-refresh]')?.focus();
    }
  }, [data]);

  const onWindowChange = (next: TrendWindowName) => {
    setTrendWindow(next);
    writeWindow(next);
  };

  const toolbar = (
    <HealthToolbar
      checkedAt={data?.summary.generated_at ?? null}
      refreshFailed={state.refreshFailed}
      plannedUpdate={plannedUpdate}
      refreshing={state.manualRefreshing}
      onRefresh={state.refresh}
      window={trendWindow}
      onWindowChange={onWindowChange}
      loading={!data}
    />
  );

  const live = (
    <p role="status" aria-live="polite" className="sr-only" data-testid="health-announcement">
      {state.announcement}
    </p>
  );

  if (!data) {
    return (
      <div className="space-y-3" data-testid="health-section" ref={sectionRef}>
        {toolbar}
        {state.error && !state.data ? (
          <div className="min-h-[36rem]">
            <EmptyState
              state="error"
              title={HEALTH_COPY.readFailedTitle}
              description={
                plannedUpdate
                  ? HEALTH_COPY.plannedUpdate
                  : state.unavailable
                    ? HEALTH_COPY.readFailedUnavailable
                    : HEALTH_COPY.readFailedNetwork
              }
              action={
                // Busy stays focusable: disabling the focused button would drop the keyboard.
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-disabled={state.manualRefreshing || undefined}
                  aria-busy={state.manualRefreshing || undefined}
                  onClick={() => {
                    if (state.manualRefreshing) return;
                    retriedRef.current = true;
                    state.refresh();
                  }}
                >
                  {HEALTH_COPY.tryAgain}
                </Button>
              }
            />
          </div>
        ) : (
          <HealthLoadingBox />
        )}
        {live}
      </div>
    );
  }

  const groupProps: GroupProps = {
    health: data,
    t,
    can: hasPermission,
    trends: { window: trendWindow, history: data.history, hourHistory: state.hourHistory },
  };
  const restricted = data.restricted;

  return (
    <div className="space-y-10" data-testid="health-section" ref={sectionRef}>
      <div className="space-y-3">
        {toolbar}
        {data.demo_active ? <DemoNotice data-testid="health-demo">{HEALTH_COPY.demoNotice}</DemoNotice> : null}
        <StatusPanel
          health={data}
          t={t}
          can={hasPermission}
          restartAt={state.restartAt}
          secondProcess={state.secondProcess}
        />
      </div>
      <SubsystemStrip health={data} t={t} />
      {Groups ? (
        <Groups {...groupProps} />
      ) : (
        <EmptyState state="error" title={HEALTH_COPY.groupsFailedTitle} description={HEALTH_COPY.groupsFailedBody} />
      )}
      {restricted.length ? (
        <p className="text-sm text-muted-foreground" data-testid="health-restricted">
          {HEALTH_COPY.hiddenForRole}: {restricted.map((r) => RESTRICTION_WORDS[r]).join(', ')}.
        </p>
      ) : null}
      {live}
    </div>
  );
}
