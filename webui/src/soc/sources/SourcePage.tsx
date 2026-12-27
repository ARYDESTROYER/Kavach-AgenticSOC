/**
 * Round 19 SRC (sources SPEC 5.2): one source's page, `#/sources?sourceId=<id>&tab=<tab>`,
 * over seven tabs for a pull source (Overview, Feeds, Fields, Events, Test, Configuration,
 * History) and five for a push source. A tab word the page does not know opens Overview. Tabs
 * keep their state while the page is open; the Configuration draft survives tab switches and
 * is guarded when leaving.
 *
 * Round 21 (SRC-D28, SPEC 6.6): the header is the page header (UIG2 H1 to H6): "All sources"
 * as the back link, the name as the title, the status as a dot with its word beside it, one
 * primary action (Test now for a manager, else Open in Logs) and one "More actions" menu with
 * the rest. The icon chip, the meta line and the title badges are gone: those facts live in
 * the Overview's About panel. Until UIG2's `menu` slot merges, the menu sits after the
 * primary in `actions`.
 *
 * A lazy chunk: the Sources route imports it only when a source is opened.
 */
import * as React from 'react';
import { ArrowLeft, ArrowUpRight, MoreHorizontal, Play, Power, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { getEventsRouting } from '@/lib/api-events-routing';
import { getSourceInsights, getSourceTestReport, runSourceTestGroup, sourceRefusal, type SourceSaveRequest } from '@/lib/api-sources';
import type { ConnectorManifest, EventsRoutingSummary, SourceHealthRow, SourceInstance, SourceRevision } from '@/lib/types';
import type { SourceInsights, SourceTestReport } from '@/lib/types-sources';
import { StatusDot } from '@/design-system/status-dot';
import { properName } from '@/lib/proper-names';
import { useCan } from '@/soc/components/Can';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { PageContainer } from '@/soc/components/PageContainer';
import { PageHeader } from '@/soc/components/PageHeader';
import { useUnsavedChanges } from '@/soc/hooks/useDirtyDraft';
import { canBePrimary, primaryConfirmed, PRIMARY_PULL_ONLY } from '@/soc/pages/sources-primary';
import { useNavigateOptional, useNavigationBlocker } from '@/soc/router';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/tabs';

import { applyFix, draftFrom, draftKey, enableConflict, splitIntoFeeds, type SourceDraft } from './draft';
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
  SOURCE_TAB_LABELS,
  tabFromWord,
  tabsFor,
  type SourceTab,
} from './status';
import { TestPanel, useTestSession } from './test/TestPanel';
import { takeTestRun } from './test-request';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

export interface SourcePageProps {
  sourceId: string;
  tab?: string;
  sources: SourceInstance[];
  connectors: ConnectorManifest[];
  health: Record<string, SourceHealthRow>;
  /** Reload the list data (sources and health) after a change. */
  reload: () => Promise<void> | void;
  /**
   * Ruling I31: puts the source a save returned in the list the page and the Sources list read,
   * before the reload, so the saved reading survives the page being opened again in that window.
   * Ruling I47: with the sources the save demoted from primary and their new revisions
   * (`demoted` in the save's answer), so their next save is not refused as someone else's change.
   */
  onSourceSaved?: (saved: SourceInstance, demoted?: readonly SourceRevision[]) => void;
  loading: boolean;
}

const LEAVE = {
  title: 'Leave without saving?',
  description: 'Your changes to this source will be lost.',
  confirmLabel: 'Leave',
  cancelLabel: 'Keep editing',
};

export default function SourcePage({ sourceId, tab, sources, connectors, health, reload, onSourceSaved, loading }: SourcePageProps) {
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
            // Continues the route's wait (and the Sources route's fallback before it), so the
            // ring keeps its phase instead of starting a new 200 ms hold (EXP-2).
            <RegionLoadingState page="sources" layout="panel" label="Loading the source" />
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
      patchList={onSourceSaved}
      sources={sources}
    />
  );
}

/** A save the page has made: the source it returned and the readings of the source it replaced. */
interface SavedReading {
  updated: SourceInstance;
  /** The list objects and revisions (`updated_at`) this save, and any save before it in the window, replaced. */
  older: { objects: SourceInstance[]; revisions: string[] };
}

/** Whether the list still shows a source a save replaced (its reload has not landed, or failed). */
function listedIsOlder(listed: SourceInstance, reading: SavedReading): boolean {
  if (listed.id !== reading.updated.id) return false;
  if (reading.older.objects.includes(listed)) return true;
  const revision = listed.updated_at;
  return Boolean(revision) && revision !== reading.updated.updated_at && reading.older.revisions.includes(revision as string);
}

/**
 * Ruling I19: the source the page reads. The page reads its list of sources again after a save,
 * so until that read lands (or when it fails, or when a slower earlier read lands after it) the
 * list still shows the source the save replaced. Straight after a save the page reads the source
 * the save returned instead, so "Unsaved changes", the leave guard and the draft's seed (with the
 * revision the next save sends as `expected_updated_at`, ruling I30) read it and a second save in
 * that window is not refused as a conflict. Once the list shows any other source (the saved one, or a newer change someone else
 * made) the list is read again. `saved` takes what a save returned (`null` when the response did
 * not carry the source, which leaves the list to be read).
 */
export function useSavedSource(listed: SourceInstance): { source: SourceInstance; saved: (updated: SourceInstance | null) => void } {
  const [reading, setReading] = React.useState<SavedReading | null>(null);
  const active = reading != null && listedIsOlder(listed, reading);
  const source = active && reading ? reading.updated : listed;
  const saved = (updated: SourceInstance | null) => {
    if (!updated || updated.id !== listed.id) {
      setReading(null);
      return;
    }
    const before = active && reading ? reading.older : { objects: [], revisions: [] };
    const revisions = [listed.updated_at, source.updated_at].filter((r): r is string => typeof r === 'string' && r !== '');
    // A save answers without the `can_browse` the list's read computes from the source's type,
    // which a save never changes: the list's value is kept, so Open in Logs stays.
    const read = updated.can_browse === undefined && listed.can_browse !== undefined ? { ...updated, can_browse: listed.can_browse } : updated;
    setReading({ updated: read, older: { objects: [...before.objects, listed, source], revisions: [...before.revisions, ...revisions] } });
  };
  return { source, saved };
}

function SourcePageBody({
  source: listed,
  manifest,
  health,
  tabWord,
  reload,
  patchList,
  sources,
}: {
  source: SourceInstance;
  manifest: ConnectorManifest | null;
  health?: SourceHealthRow;
  tabWord?: string;
  reload: () => Promise<void> | void;
  patchList?: (saved: SourceInstance, demoted?: readonly SourceRevision[]) => void;
  sources: SourceInstance[];
}) {
  // Ruling I19: straight after a save, the source the save returned until the list reload lands.
  const { source, saved: rememberSaved } = useSavedSource(listed);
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
  const revision = source.updated_at ?? null;
  // Where the draft started: the seed it was last reset from (a draft that still reads it is
  // unedited) and the revision of that source, which a Configuration save sends as
  // `expected_updated_at` (ruling I30), so a change someone else saved while the draft was
  // edited is refused as a conflict instead of written over.
  const base = React.useRef<{ key: string; revision: string | null }>({ key: seedKey, revision });
  const dirty = Boolean(draft && seed) && draftKey(draft) !== seedKey;
  // A fresh read of the source re-seeds the draft unless someone has edited it since the last
  // seed (VSRC1-2). The draft is compared with that previous seed, not the new one, so an
  // unedited draft follows the list, its revision too: after a header save, someone else's
  // change, or a conflict's Reload, the fields read the source the header reads and a later
  // save never writes the old values back. An edited draft keeps its edits and the revision it
  // started from, until it reads as the fresh source does (nothing of theirs left to write
  // over). A layout effect, so "Unsaved changes" never flashes in between.
  React.useLayoutEffect(() => {
    const was = base.current;
    if (seedKey === was.key && revision === was.revision) return;
    const current = draftKey(draft);
    if (current === was.key || current === seedKey) {
      base.current = { key: seedKey, revision };
      if (current !== seedKey) setDraft(seed);
    } else {
      base.current = { key: seedKey, revision: was.revision };
    }
  }, [seedKey, seed, revision, draft]);
  /** The draft starts again from the source the page reads (Discard, Reload, Leave). */
  const reseed = () => {
    base.current = { key: seedKey, revision };
    setDraft(seed);
  };
  useUnsavedChanges(dirty && canManage && !demo);
  useNavigationBlocker(dirty && canManage && !demo, LEAVE);
  // The page header's back link stays on this route (`#/sources`), which the router's guard
  // does not ask about (only a page change), so the page asks itself before following it.
  // Capturing the click keeps PageHeader unchanged; a modified click (new tab) is left alone.
  const [pendingBack, setPendingBack] = React.useState(false);
  const backRef = React.useRef<HTMLElement | null>(null);
  const guardBack = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!(dirty && canManage && !demo)) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.('a');
    if (!(link instanceof HTMLAnchorElement) || link.getAttribute('href') !== '#/sources') return;
    event.preventDefault();
    event.stopPropagation();
    backRef.current = link;
    setPendingBack(true);
  };
  // Where focus goes back when the remove confirmation is cancelled (it opens from a menu item).
  const moreRef = React.useRef<HTMLButtonElement>(null);

  // The page's test session (the Test and Fields tabs read the same run).
  const target = React.useMemo(() => ({ kind: 'saved' as const, sourceId: source.id, push }), [source.id, push]);
  const session = useTestSession(target);
  const hints = React.useMemo(() => fieldHintsFrom(session.controller.state.checks), [session.controller.state.checks]);

  const status = readSourceStatus(source, health);
  const lastTest = readLastTest(health);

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
  /** `refused` begins the sentence a refusal shows ("Prod ES was not turned off"). */
  const upsert = async (patch: Partial<SourceInstance>, ok: string, refused: string) => {
    setBusy(true);
    try {
      const body: SourceSaveRequest = {
        id: source.id,
        source_type: source.source_type,
        display_name: source.display_name,
        enabled: patch.enabled ?? source.enabled,
        is_primary: patch.is_primary ?? source.is_primary,
        ingest_mode: source.ingest_mode ?? null,
        config: (source.config as Record<string, unknown>) || {},
        // VSRC3-1 (ruling I30): the save is built on the source the page reads, so it sends that
        // revision; a change someone else saved that the page has not read yet is refused
        // (409 `source_changed`) instead of written over.
        ...(source.updated_at ? { expected_updated_at: source.updated_at } : {}),
      };
      const saved = await api.upsertSource(body);
      if (patch.is_primary && !primaryConfirmed(saved, source.id)) toast.warning(PRIMARY_PULL_ONLY);
      else toast.success(ok);
      // Ruling I19 for the header's saves too (VSRC1-1): the page reads the source this save
      // returned until the list reload lands. An unedited draft takes the saved source; an
      // edited one keeps its edits and takes what this action saved (Turned on, Primary
      // source), so a later save never undoes it. Ruling I30: the draft's revision moves to the
      // one this save returned only when the save was built on the source the draft started
      // from; after someone else's change the draft keeps its older revision, so its save is
      // still refused as a conflict.
      const updated = saved.sources?.find((s) => s.id === source.id) ?? null;
      rememberSaved(updated);
      // Ruling I31: the list holds the saved source before its reload lands, and (I47) the
      // sources this save demoted, with the revisions it gave them.
      if (updated) patchList?.(updated, saved.demoted);
      if (updated && manifest) {
        const fresh = draftFrom(manifest, updated);
        const was = base.current;
        const builtOn = (source.updated_at ?? null) === was.revision;
        base.current = { key: draftKey(fresh), revision: builtOn ? (updated.updated_at ?? null) : was.revision };
        setDraft((current) =>
          !current || draftKey(current) === was.key ? fresh : { ...current, enabled: fresh.enabled, isPrimary: fresh.isPrimary },
        );
      }
      await reload();
    } catch (error) {
      const r = sourceRefusal(error);
      if (r?.code !== 'source_changed') {
        toast.error('Could not change the source');
        return;
      }
      // Nothing was saved. The page reads the list again: an unedited draft follows their
      // change (VSRC1-2), an edited one keeps its edits and the revision it started from, so its
      // save shows the conflict alert. Ruling I48: a source someone removed is never created
      // again, and once the list has read that it is gone the page says so.
      toast.error(
        r.removed
          ? `${refused}. Someone removed this source after you opened it, so nothing was saved.`
          : `${refused}. Someone changed this source after you opened it, so nothing was saved. Their change is loading now; check it and try again.`,
      );
      try {
        await reload();
      } catch {
        // The list shows its own load error.
      }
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

  const canBrowse = Boolean(source.can_browse);
  const openLogs = () => navigate('logs', { sourceId: source.id });
  // SRC-D28: one primary action; the rest in one menu, shown only when it holds something.
  const menuItems: React.ReactNode[] = [];
  if (canManage && canBrowse) {
    menuItems.push(
      <DropdownMenuItem key="logs" onSelect={openLogs}>
        <ArrowUpRight className="size-4" aria-hidden /> Open in Logs
      </DropdownMenuItem>,
    );
  }
  if (canManage && !demo) {
    if (!source.is_primary && manifest && canBePrimary(source, manifest)) {
      menuItems.push(
        <DropdownMenuItem
          key="primary"
          onSelect={() => void upsert({ is_primary: true }, `${name} is now the primary source`, `${name} was not made the primary source`)}
        >
          <Star className="size-4" aria-hidden /> Make primary
        </DropdownMenuItem>,
      );
    }
    menuItems.push(
      <DropdownMenuItem
        key="power"
        onSelect={() => {
          // SRC-D6: turning a syslog source on is a save; a taken port is refused before it.
          const conflict = source.enabled === false ? enableConflict(source, manifest, sources) : null;
          if (conflict) {
            toast.error(`${name} was not turned on. ${conflict.sentence}`);
            return;
          }
          const on = source.enabled === false;
          void upsert({ enabled: on }, on ? `${name} turned on` : `${name} turned off`, on ? `${name} was not turned on` : `${name} was not turned off`);
        }}
      >
        <Power className="size-4" aria-hidden /> {source.enabled === false ? 'Turn on' : 'Turn off'}
      </DropdownMenuItem>,
      <DropdownMenuSeparator key="sep" />,
      <DropdownMenuItem
        key="remove"
        onSelect={() => setConfirmRemove(true)}
        className="focus:bg-critical/10 focus:text-critical-text [&:focus>svg]:text-critical-text"
      >
        <Trash2 className="size-4" aria-hidden /> Remove source
      </DropdownMenuItem>,
    );
  }
  const primary = canManage ? (
    <Button type="button" onClick={testNow} disabled={session.controller.state.status === 'running'}>
      <Play className="size-4" aria-hidden />
      Test now
    </Button>
  ) : canBrowse ? (
    <Button type="button" variant="outline" onClick={openLogs}>
      <ArrowUpRight className="size-4" aria-hidden />
      Open in Logs
    </Button>
  ) : null;
  // UIG2 H3: one secondary action is a ghost button with its word; two or more are the menu.
  // In Demo mode the menu would hold Open in Logs alone.
  const onlyLogs = menuItems.length === 1 && canManage && canBrowse;
  const actions =
    primary || menuItems.length ? (
      <div className="flex flex-wrap items-center gap-2" data-testid="source-page-actions">
        {primary}
        {onlyLogs ? (
          <Button type="button" variant="ghost" onClick={openLogs}>
            <ArrowUpRight className="size-4" aria-hidden />
            Open in Logs
          </Button>
        ) : menuItems.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={moreRef} type="button" variant="outline" size="icon" aria-label={`More actions for ${name}`} disabled={busy}>
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {menuItems}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    ) : undefined;

  return (
    <PageContainer variant="wide">
      <div className="space-y-5 pb-10">
        {/* `contents`: the wrapper only listens; the header lays out as it would alone. */}
        <div className="contents" onClickCapture={guardBack}>
          <PageHeader
            back={{ label: 'All sources', href: '#/sources' }}
            title={name}
            controls={
              <StatusDot tone={status.tone} data-testid="source-page-status">
                {status.word}
              </StatusDot>
            }
            actions={actions}
            data-testid="source-page-header"
          />
        </div>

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
                    manifest={manifest}
                    typeLabel={typeLabel}
                    canManage={canManage && !demo}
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
                    stickyBelow="shell"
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
                      expectedRevision={() => base.current.revision}
                      onDiscard={reseed}
                      onSaved={(updated, demoted) => {
                        rememberSaved(updated);
                        if (updated) patchList?.(updated, demoted);
                        if (updated && manifest) {
                          const fresh = draftFrom(manifest, updated);
                          base.current = { key: draftKey(fresh), revision: updated.updated_at ?? null };
                          setDraft(fresh);
                        }
                        void reload();
                        void loadInsights();
                      }}
                      onReload={() => {
                        // The conflict's Reload: the draft starts again from the source the page
                        // reads now, and again from the fresh one once the list reload lands.
                        reseed();
                        void reload();
                      }}
                      canManage={canManage}
                      demo={demo}
                      hints={hints}
                      routingMode={routing?.mode}
                      onCheckPattern={checkPattern}
                      typeLabel={typeLabel}
                      sources={sources}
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
          reseed();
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
