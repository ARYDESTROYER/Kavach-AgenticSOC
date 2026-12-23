/**
 * Round 19 SRC (sources SPEC 5.2): one source's page, `#/sources?sourceId=<id>&tab=<tab>`.
 * A header ("All sources", the source mark, the name, Primary, a meta line with the
 * connector, how it ingests, its status and reason, the last event and the last test;
 * "Test now", "Open in Logs" and "More") over seven tabs for a pull source (Overview, Feeds,
 * Fields, Events, Test, Configuration, History) and five for a push source. A tab word the
 * page does not know opens Overview. Tabs keep their state while the page is open; the
 * Configuration draft survives tab switches and is guarded when leaving.
 *
 * A lazy chunk: the Sources route imports it only when a source is opened.
 */
import * as React from 'react';
import { ArrowLeft, ArrowUpRight, MoreHorizontal, Play, Power, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { getEventsRouting } from '@/lib/api-events-routing';
import { getSourceInsights, getSourceTestReport, runSourceTestGroup } from '@/lib/api-sources';
import type { ConnectorManifest, EventsRoutingSummary, SourceHealthRow, SourceInstance } from '@/lib/types';
import type { SourceInsights, SourceTestReport } from '@/lib/types-sources';
import { SourceMark } from '@/design-system/source-mark';
import { StatusDot } from '@/design-system/status-dot';
import { properName } from '@/lib/proper-names';
import { useTimeFormat } from '@/soc/appearance';
import { useCan } from '@/soc/components/Can';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { PageContainer } from '@/soc/components/PageContainer';
import { useUnsavedChanges } from '@/soc/hooks/useDirtyDraft';
import { canBePrimary, primaryConfirmed, PRIMARY_PULL_ONLY } from '@/soc/pages/sources-primary';
import { useNavigateOptional, useNavigationBlocker } from '@/soc/router';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/tabs';

import { applyFix, draftFrom, draftKey, splitIntoFeeds, type SourceDraft } from './draft';
import { ConfigurationTab } from './page/ConfigurationTab';
import { DemoSourceSummary } from './page/DemoSourceSummary';
import { OverviewTab } from './page/OverviewTab';
import { EventsTab, FeedsTab, FieldsTab, HistoryTab } from './page/tabs';
import { fieldHintsFrom } from './sections/hints';
import type { PatternCheckResult } from './sections/FeedsSection';
import {
  isPushSource,
  readLastTest,
  readSourceStatus,
  lastEventMillis,
  SOURCE_TAB_LABELS,
  tabFromWord,
  tabsFor,
  type SourceTab,
} from './status';
import { TestPanel, useTestSession } from './test/TestPanel';
import { takeTestRun } from './test-request';
import { LoadingState } from '@/design-system/loading';

export interface SourcePageProps {
  sourceId: string;
  tab?: string;
  sources: SourceInstance[];
  connectors: ConnectorManifest[];
  health: Record<string, SourceHealthRow>;
  /** Reload the list data (sources and health) after a change. */
  reload: () => Promise<void> | void;
  loading: boolean;
}

const LEAVE = {
  title: 'Leave without saving?',
  description: 'Your changes to this source will be lost.',
  confirmLabel: 'Leave',
  cancelLabel: 'Keep editing',
};

export default function SourcePage({ sourceId, tab, sources, connectors, health, reload, loading }: SourcePageProps) {
  const source = sources.find((s) => s.id === sourceId) ?? null;
  const navigate = useNavigateOptional();
  if (!source) {
    return (
      <PageContainer variant="wide">
        <div className="space-y-4 py-10">
          <Button type="button" variant="ghost" size="sm" onClick={() => navigate('sources')}>
            <ArrowLeft className="size-4" aria-hidden />
            All sources
          </Button>
          {loading ? (
            <LoadingState layout="panel" label="Loading the source" />
          ) : (
            <p className="text-sm text-muted-foreground" role="alert">
              This source does not exist or was removed.
            </p>
          )}
          {!loading ? (
            <Button type="button" variant="outline" onClick={() => navigate('sources')}>
              Back to sources
            </Button>
          ) : null}
        </div>
      </PageContainer>
    );
  }
  const manifest = connectors.find((c) => c.source_type === source.source_type) ?? null;
  return (
    <SourcePageBody
      key={source.id}
      source={source}
      manifest={manifest}
      health={health[source.id]}
      tabWord={tab}
      reload={reload}
    />
  );
}

function SourcePageBody({
  source,
  manifest,
  health,
  tabWord,
  reload,
}: {
  source: SourceInstance;
  manifest: ConnectorManifest | null;
  health?: SourceHealthRow;
  tabWord?: string;
  reload: () => Promise<void> | void;
}) {
  const t = useTimeFormat();
  const navigate = useNavigateOptional();
  const canManage = useCan('sources', 'manage');
  const canReadCases = useCan('cases', 'read');
  const canAudit = useCan('audit', 'view');
  const push = isPushSource(source, health);
  const tab = tabFromWord(tabWord, push);
  const tabs = tabsFor(push);
  const demo = source.demo === true;
  const name = source.display_name || manifest?.display_name || properName(source.source_type);
  const typeLabel = manifest?.display_name || properName(source.source_type);

  // Visited tabs stay mounted (their state is kept while the page is open).
  const [visited, setVisited] = React.useState<Set<SourceTab>>(() => new Set([tab]));
  React.useEffect(() => {
    setVisited((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  }, [tab]);
  const goTab = React.useCallback((next: SourceTab) => navigate('sources', { sourceId: source.id, tab: next }), [navigate, source.id]);

  // Insights and the stored report.
  const [insights, setInsights] = React.useState<SourceInsights | null>(null);
  const [insightsError, setInsightsError] = React.useState(false);
  const [stored, setStored] = React.useState<SourceTestReport | null>(null);
  const [routing, setRouting] = React.useState<EventsRoutingSummary | null>(null);
  const loadInsights = React.useCallback(async () => {
    setInsightsError(false);
    try {
      setInsights(await getSourceInsights(source.id));
    } catch {
      setInsightsError(true);
    }
  }, [source.id]);
  const loadStored = React.useCallback(async () => {
    try {
      setStored(await getSourceTestReport(source.id));
    } catch {
      setStored(null);
    }
  }, [source.id]);
  React.useEffect(() => {
    void loadInsights();
    void loadStored();
    // The badge and the mode-aware help are extras: a viewer without `cases:read`, or a
    // failed read, leaves them out and the page works.
    void getEventsRouting()
      .catch(() => null)
      .then(setRouting);
  }, [loadInsights, loadStored]);

  // The Configuration draft (lives here so tab switches and Test fixes keep it).
  const seed = React.useMemo(() => (manifest ? draftFrom(manifest, source) : null), [manifest, source]);
  const [draft, setDraft] = React.useState<SourceDraft | null>(seed);
  const seedKey = draftKey(seed);
  const lastSeed = React.useRef(seedKey);
  const dirty = Boolean(draft && seed) && draftKey(draft) !== seedKey;
  React.useEffect(() => {
    // A fresh read of the source re-seeds the draft unless someone is editing it.
    if (seedKey !== lastSeed.current) {
      lastSeed.current = seedKey;
      if (!dirty) setDraft(seed);
    }
  }, [seedKey, seed, dirty]);
  useUnsavedChanges(dirty && canManage && !demo);
  useNavigationBlocker(dirty && canManage && !demo, LEAVE);
  const [pendingBack, setPendingBack] = React.useState(false);
  // Where focus goes back when a confirmation is cancelled (both open from code, not a trigger).
  const backRef = React.useRef<HTMLButtonElement>(null);
  const moreRef = React.useRef<HTMLButtonElement>(null);
  const back = () => (dirty && canManage && !demo ? setPendingBack(true) : navigate('sources'));

  // The page's test session (the Test and Fields tabs read the same run).
  const target = React.useMemo(() => ({ kind: 'saved' as const, sourceId: source.id, push }), [source.id, push]);
  const session = useTestSession(target);
  const hints = React.useMemo(() => fieldHintsFrom(session.controller.state.checks), [session.controller.state.checks]);

  const status = readSourceStatus(source, health);
  const lastTest = readLastTest(health);
  const newest = lastEventMillis(health);
  const undeclared = routing?.undeclared.some((u) => u.source_id === source.id) ?? false;
  const pullInterval = insights?.feeds.find((f) => f.interval_s)?.interval_s ?? null;

  const onFix = (fix: Parameters<typeof applyFix>[1]) => {
    if (!draft) return;
    setDraft(applyFix(draft, fix));
    toast.success(`${fix.label}: applied in Configuration. Save to keep it.`);
    goTab('configuration');
  };

  const checkPattern = async (pattern: string): Promise<PatternCheckResult> => {
    try {
      const res = await runSourceTestGroup({ group: 'indices', check: 'C6', source_id: source.id, options: { patterns: [pattern] } });
      const c6 = res.checks.find((c) => c.id === 'C6');
      if (!c6) return { ok: false, sentence: 'The pattern could not be checked.' };
      return { ok: c6.status !== 'fail', sentence: c6.summary };
    } catch (e) {
      return { ok: false, sentence: e instanceof Error ? e.message : 'The pattern could not be checked.' };
    }
  };

  // Header actions.
  const [busy, setBusy] = React.useState(false);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const upsert = async (patch: Partial<SourceInstance>, ok: string) => {
    setBusy(true);
    try {
      const saved = await api.upsertSource({
        id: source.id,
        source_type: source.source_type,
        display_name: source.display_name,
        enabled: patch.enabled ?? source.enabled,
        is_primary: patch.is_primary ?? source.is_primary,
        ingest_mode: source.ingest_mode ?? null,
        config: (source.config as Record<string, unknown>) || {},
      });
      if (patch.is_primary && !primaryConfirmed(saved, source.id)) toast.warning(PRIMARY_PULL_ONLY);
      else toast.success(ok);
      await reload();
    } catch {
      toast.error('Could not change the source');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteSource(source.id);
      toast.success('Source removed');
      navigate('sources');
      await reload();
    } catch {
      toast.error('Could not remove the source');
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };
  const testNow = () => {
    goTab('test');
    void session.controller.run();
  };
  // "Test now" from the list, or a source the Add flow just saved: run once on open.
  React.useEffect(() => {
    const request = takeTestRun(source.id);
    if (!request) return;
    if (request.switchTab) goTab('test');
    void session.controller.run();
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusWord = (
    <StatusDot tone={status.tone} data-testid="source-page-status">
      {status.word}
    </StatusDot>
  );

  return (
    <PageContainer variant="wide">
      <div className="space-y-5 pb-10">
        <header className="space-y-3 pt-2">
          <Button ref={backRef} type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={back}>
            <ArrowLeft className="size-4" aria-hidden />
            All sources
          </Button>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-primary">
                <SourceMark sourceType={source.source_type} decorative className="size-6" />
              </span>
              <div className="min-w-0 space-y-1">
                <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-foreground">
                  <span className="break-words">{name}</span>
                  {source.is_primary ? <Badge size="sm">Primary</Badge> : null}
                  {undeclared ? (
                    <Badge size="sm" variant="warning" title="Its feeds do not say which records are alerts and which are events.">
                      Role not declared
                    </Badge>
                  ) : null}
                </h1>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  <span>{typeLabel}</span>
                  <span>
                    {push ? 'Receives events' : pullInterval ? `Pull every ${pullInterval} s` : 'Pull'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    {statusWord}
                    {status.reason ? <span>{status.reason}</span> : null}
                  </span>
                  <span>Last event {newest ? t.relative(newest) : 'none yet'}</span>
                  <span>
                    {lastTest.at ? `Last test ${t.relative(lastTest.at)}: ${lastTest.word}` : 'Not tested yet'}
                    {lastTest.changed ? ', changed since' : ''}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManage ? (
                <Button type="button" onClick={testNow} disabled={session.controller.state.status === 'running'}>
                  <Play className="size-4" aria-hidden />
                  Test now
                </Button>
              ) : null}
              {source.can_browse ? (
                <Button type="button" variant="outline" onClick={() => navigate('logs', { sourceId: source.id })}>
                  <ArrowUpRight className="size-4" aria-hidden />
                  Open in Logs
                </Button>
              ) : null}
              {canManage && !demo ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button ref={moreRef} type="button" variant="outline" size="icon" aria-label={`More actions for ${name}`} disabled={busy}>
                      <MoreHorizontal className="size-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    {!source.is_primary && manifest && canBePrimary(source, manifest) ? (
                      <DropdownMenuItem onSelect={() => void upsert({ is_primary: true }, `${name} is now the primary source`)}>
                        <Star className="size-4" aria-hidden /> Make primary
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      onSelect={() =>
                        void upsert({ enabled: source.enabled === false }, source.enabled === false ? `${name} turned on` : `${name} turned off`)
                      }
                    >
                      <Power className="size-4" aria-hidden /> {source.enabled === false ? 'Turn on' : 'Turn off'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => setConfirmRemove(true)}
                      className="focus:bg-critical/10 focus:text-critical-text [&:focus>svg]:text-critical-text"
                    >
                      <Trash2 className="size-4" aria-hidden /> Remove source
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>
        </header>

        <Tabs value={tab} onValueChange={(v) => goTab(v as SourceTab)}>
          <TabsList variant="underline" aria-label="Source views">
            {tabs.map((id) => (
              <TabsTrigger key={id} value={id}>
                {SOURCE_TAB_LABELS[id]}
                {id === 'test' && session.controller.state.status === 'running' ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">Testing</span>
                ) : null}
                {id === 'configuration' && dirty ? <span className="ml-1.5 size-1.5 rounded-full bg-primary" aria-label="unsaved changes" /> : null}
              </TabsTrigger>
            ))}
          </TabsList>

          {tabs.map((id) =>
            visited.has(id) ? (
              <TabsContent key={id} value={id} forceMount hidden={id !== tab} className="mt-5 data-[state=inactive]:hidden">
                {id === 'overview' ? (
                  <OverviewTab
                    source={source}
                    health={health}
                    insights={insights}
                    insightsError={insightsError}
                    loading={!insights && !insightsError}
                    push={push}
                    canReadCases={canReadCases}
                    onRetry={() => void loadInsights()}
                    onOpenTab={goTab}
                  />
                ) : id === 'feeds' ? (
                  <FeedsTab
                    source={source}
                    insights={insights}
                    stored={stored}
                    canManage={canManage}
                    onSplit={() => {
                      if (draft) {
                        const suggested = session.controller.state.suggestions?.roles?.[''] ?? null;
                        setDraft(splitIntoFeeds(draft, suggested));
                      }
                      goTab('configuration');
                    }}
                  />
                ) : id === 'fields' ? (
                  <FieldsTab session={session} canManage={canManage} />
                ) : id === 'events' ? (
                  <EventsTab source={source} health={health} onOpenLogs={() => navigate('logs', { sourceId: source.id })} />
                ) : id === 'test' ? (
                  <TestPanel
                    session={session}
                    target={target}
                    name={name}
                    typeLabel={typeLabel}
                    sourceType={source.source_type}
                    canManage={canManage}
                    stored={stored}
                    storedStale={lastTest.changed}
                    feeds={(insights?.feeds ?? []).map((f) => ({ id: f.feed_id, label: f.label || f.pattern }))}
                    onFix={canManage && !demo ? onFix : undefined}
                    onStored={() => {
                      void loadStored();
                      void reload();
                    }}
                  />
                ) : id === 'configuration' ? (
                  demo && (push || !manifest) ? (
                    <DemoSourceSummary source={source} typeLabel={typeLabel} />
                  ) : manifest && draft ? (
                    <ConfigurationTab
                      source={source}
                      manifest={manifest}
                      health={health}
                      draft={draft}
                      setDraft={setDraft}
                      dirty={dirty}
                      onDiscard={() => setDraft(seed)}
                      onSaved={(updated) => {
                        if (updated && manifest) {
                          const fresh = draftFrom(manifest, updated);
                          lastSeed.current = draftKey(fresh);
                          setDraft(fresh);
                        }
                        void reload();
                        void loadInsights();
                      }}
                      onReload={() => {
                        setDraft(seed);
                        void reload();
                      }}
                      canManage={canManage}
                      demo={demo}
                      hints={hints}
                      routingMode={routing?.mode}
                      onCheckPattern={checkPattern}
                      typeLabel={typeLabel}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">This connector is not known to this backend, so its settings cannot be shown.</p>
                  )
                ) : (
                  <HistoryTab source={source} canAudit={canAudit} insights={insights} />
                )}
              </TabsContent>
            ) : null,
          )}
        </Tabs>
      </div>

      <ConfirmDialog
        open={pendingBack}
        onOpenChange={(o) => !o && setPendingBack(false)}
        returnFocusRef={backRef}
        title={LEAVE.title}
        description={LEAVE.description}
        confirmLabel={LEAVE.confirmLabel}
        cancelLabel={LEAVE.cancelLabel}
        onConfirm={() => {
          setPendingBack(false);
          setDraft(seed);
          navigate('sources');
        }}
      />
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={(o) => !o && setConfirmRemove(false)}
        returnFocusRef={moreRef}
        destructive
        busy={busy}
        title="Remove this source?"
        confirmLabel="Remove source"
        onConfirm={() => void remove()}
      >
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{name}</span> will be removed and the agent will stop reading events from it.
          Existing cases are kept; its stored secrets and its last test are discarded. This cannot be undone.
        </p>
      </ConfirmDialog>
    </PageContainer>
  );
}
