/**
 * Sources (Round 19 SRC, sources SPEC 5.1): the systems the agent reads security events
 * from, and the door to each source's page (`#/sources?sourceId=<id>&tab=<tab>`).
 *
 * The list: a plain header ("Sources", the count, Refresh, "Add source"), banners for keys
 * with too much access and keys lost at restart, one KPI strip (Sources enabled, Events in
 * 24 hours, Cases opened, Need attention; each with an Explain), then the "Connected
 * sources" panel: the filter bar and a dense table. Every name opens the source's page
 * (Demo rows too). A row carries its status word and, under Error, Silent or a warning
 * finding, the server's reason in muted text; "Last 24 hours" (an hourly sparkline); "Last
 * test" (Ready, N warnings, N problems, Incomplete or Not tested, with "Changed since").
 * A push source that has received nothing yet reads "Listening", never "Connection failed".
 * Everything lands in one frame: one fixed-height skeleton until the list and the health
 * both answer. Below 768px the table becomes stacked rows (no sideways scroll).
 *
 * "Add source" opens the stepped Add flow (a task sheet, a lazy chunk); the old editor
 * dialog is gone. Security: connector and source text is plain text; secrets are never
 * shown (#10); reasons and findings are server sentences rendered as text (#9). Manage
 * affordances need `sources:manage`.
 *
 * Ruling I41: a row's switch, its Make primary and the bulk Turn on and Turn off send the
 * revision of the source as the list read it. A source someone else changed since is refused
 * (409 `source_changed`): nothing is saved for it, a notice names it and the list reloads. A
 * source someone removed is refused the same way and never created again (ruling I48), and the
 * notice says it was removed. Ruling I50: each save the list makes puts the source it returned in
 * the list before the reload, as a source page's saves do (I31), with the new revisions of any
 * source it demoted from primary (I47), and Make primary reads the row as it is when confirmed.
 * Ruling I56: a row's Make primary waits for that row's own save in flight. The row menu's Make
 * primary is held while the row saves, as its switch is, and a confirmation made while a save of
 * the row is in flight (a bulk action's) waits for it and is built on the source it returned.
 * NP-SRC-P7-V1-1: each save the list makes is built on the row as the viewer's own earlier saves
 * left it (the source a save returned, and the revision a save gave a source it demoted), and a
 * bulk action waits for the list's saves in flight before it saves each row, so a Make primary
 * the viewer saved on a row the bulk action had not reached is not refused as someone's change.
 * Ruling I72: Make primary also waits for a save of the primary source in flight. NP-SRC-P8-W2-1
 * and NP-SRC-P8-V1-1: a bulk action's wait sits right before each save, after a syslog source's
 * port check, and looks again for saves that started while it waited.
 */
import * as React from 'react';
import { ArrowUpRight, Blocks, Check, Database, KeyRound, Link2, MoreHorizontal, Pencil, Play, Plug, Plus, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import type { NavOpts } from '@/soc/nav-types';
import { useNavigateOptional, useRoute } from '@/soc/router';
import { api } from '@/lib/api';
import type { ConnectorManifest, SourceCoverage, SourceHealthRow, SourceInstance, SourceRevision } from '@/lib/types';
import { fmtNumber, DASH } from '@/lib/format';
import { properName } from '@/lib/proper-names';
import { cn } from '@/lib/cn';
import { ExplainTrigger } from '@/design-system/explain';
import { ListRow, ListRows, Panel, StatusDot } from '@/design-system';
import { useTimeFormat } from '@/soc/appearance';
import { PageHeader } from '@/soc/components/PageHeader';
import { TourStart } from '@/soc/tours/TourStart';
import { PageContainer } from '@/soc/components/PageContainer';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';
import { FilterBar, type FilterChip } from '@/soc/components/FilterBar';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import { RefreshButton } from '@/soc/components/RefreshButton';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { EmptyState } from '@/soc/components/EmptyState';
import { LoadError } from '@/soc/components/LoadError';
import { headingOf, useReturnFocus } from '@/soc/hooks/useReturnFocus';
import { useIsMobile } from '@/soc/hooks/useMediaQuery';
import { Can, useCan } from '@/soc/components/Can';
import { DataTable, type DataTableColumn, type SortState, type ColumnState } from '@/soc/components/DataTable';
import { ColumnsMenu, type ColumnMenuItem } from '@/soc/components/ColumnsMenu';
import { usePrefs } from '@/soc/prefs';
import { useDemo } from '@/soc/demo';
import { Button } from '@/ui/button';
import { Badge } from '@/ui/badge';
import { Switch } from '@/ui/switch';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
// Before the status and explain helpers: their shared chunk keeps its name (SRC SPEC 12).
import { SourceOrPresetMark } from '@/soc/sources/PresetMark';
import { PageAccess } from './PageAccess';
import { canBePrimary, DEMO_MANAGED_REASON, PRIMARY_PULL_ONLY, primaryConfirmed } from './sources-primary';
import {
  explainCasesOpened,
  explainEvents24h,
  explainLastTest,
  explainNeedAttention,
  explainSourcesEnabled,
} from '@/soc/sources/explain';
import { Sparkline, sparklineTotal } from '@/soc/sources/Sparkline';
import { explainSparkline } from '@/soc/sources/explain';
import {
  keyBanners,
  lastEventMillis,
  needsAttention,
  readLastTest,
  readSourceStatus,
  STATUS_ORDER,
  type LastTestReading,
} from '@/soc/sources/status';
import { requestTestRun } from '@/soc/sources/test-request';
import { getEventsRouting } from '@/lib/api-events-routing';
import type { SourceSaveRequest } from '@/lib/api-sources';

const SourcePage = React.lazy(() => import('@/soc/sources/SourcePage'));
const AddSourceFlow = React.lazy(() => import('@/soc/sources/add/AddSourceFlow'));
// Round 21 (SRC-D14): the catalogue read only, where Add source is not offered (its own chunk).
const BrowseConnectors = React.lazy(() => import('@/soc/sources/browse/BrowseConnectors'));

/* --------------------------------------------------------------- helpers --- */

const SOURCES_TABLE_ID = 'sources';
const FIT_COLUMN = 'w-px whitespace-nowrap';
const SOURCES_DEFAULT_HIDDEN = ['id', 'created_at', 'protocol'] as const;
const ANY = '__any__';
const PAGE_HELP = 'Connect and manage the systems the agent reads security events from. Open a source for its figures, its test and its settings.';

type SourceSortId = 'name' | 'type' | 'status' | 'last_event' | 'protocol' | 'created_at' | 'volume';

interface SourceFilters {
  search: string;
  enabled: 'any' | 'enabled' | 'disabled';
  kind: 'any' | 'push' | 'pull';
  type: string;
}

const EMPTY_FILTERS: SourceFilters = { search: '', enabled: 'any', kind: 'any', type: ANY };

function sourceLabel(s: SourceInstance, meta?: ConnectorManifest): string {
  return s.display_name || meta?.display_name || properName(s.source_type);
}

function sourceProtocol(s: SourceInstance): string {
  const v = s.config?.protocol;
  return (typeof v === 'string' && v.trim()) || properName(s.ingest_mode);
}

/**
 * Ruling I41: what a bulk action says of the sources it left alone because they changed after
 * the list loaded, or (ruling I48) because someone removed them.
 */
function changedInBulk(changed: readonly SourceInstance[], removed = false): string {
  const first = sourceLabel(changed[0]);
  const verb = removed ? (changed.length === 1 ? 'was removed' : 'were removed') : 'changed';
  return changed.length === 1
    ? `${first} ${verb} after the list loaded, so nothing was saved for it.`
    : `${first} and ${changed.length - 1} more ${verb} after the list loaded, so nothing was saved for them.`;
}

/**
 * Ruling I51: the refusal check and its sentences (`./sources-refusal`), loaded on the refusal
 * path only, as the setup wizard loads them. A chunk that cannot load reads as a failure.
 */
const refusalModule = () => import('./sources-refusal').catch(() => null);

const LAST_TEST_TONE: Record<LastTestReading['kind'], string> = {
  ready: 'text-muted-foreground',
  warnings: 'text-warning-text',
  problems: 'text-critical-text',
  incomplete: 'text-muted-foreground',
  none: 'text-muted-foreground',
};

export interface SourcesProps {
  onNavigate?: (page: string, opts?: NavOpts) => void;
}

/** Every read this page makes needs `sources:read`; without it the page shows one refusal. */
export default function Sources(props: SourcesProps) {
  return (
    <PageAccess resource="sources" action="read" title="Sources" message="You do not have access to log sources.">
      <SourcesRoute {...props} />
    </PageAccess>
  );
}

/** A saved source put in the list before its reload lands, and the revisions it replaced. */
interface PatchedSource {
  source: SourceInstance;
  replaced: Set<string>;
}

/** The list with each patched source in place, and no other source still marked primary. */
function withPatched(list: SourceInstance[], kept: SourceInstance[]): SourceInstance[] {
  if (!kept.length) return list;
  const byId = new Map(kept.map((s) => [s.id, s]));
  const primary = kept.some((s) => s.is_primary);
  return list.map((s) => byId.get(s.id) ?? (primary && s.is_primary ? { ...s, is_primary: false } : s));
}

/** The list data, loaded once for the list and the source page alike. */
function useSourcesData() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [connectors, setConnectors] = React.useState<ConnectorManifest[]>([]);
  const [sources, setSources] = React.useState<SourceInstance[]>([]);
  // Ruling I31: a source a save returned is put in the list at once, before the save's list
  // reload lands, so a source page opened again in that window (or after the reload failed)
  // and this list read the saved source. A read that lands still showing a revision a save
  // replaced (one that started before the save) keeps the saved source in its place; any
  // other revision (the saved one, or someone else's newer change) is read as it is.
  const patched = React.useRef(new Map<string, PatchedSource>());
  const [health, setHealth] = React.useState<Record<string, SourceHealthRow>>({});
  const [coverage, setCoverage] = React.useState<SourceCoverage | null>(null);
  const [undeclared, setUndeclared] = React.useState<Set<string>>(() => new Set());
  const [routingMode, setRoutingMode] = React.useState<string | null>(null);
  // `quiet` refreshes in place (after Add a source closes): no loading state and no error
  // banner, so an empty page never flickers; a failed refresh keeps what is shown.
  const load = React.useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet === true;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const [conns, src, healthRes, coverageRes, routing] = await Promise.all([
        api.listConnectors(),
        api.listSources(),
        typeof api.sourcesHealth === 'function'
          ? api.sourcesHealth().catch(() => ({ sources: [] as SourceHealthRow[] }))
          : Promise.resolve({ sources: [] as SourceHealthRow[] }),
        typeof api.sourcesCoverage === 'function' ? api.sourcesCoverage().catch(() => null) : Promise.resolve(null),
        // The "Role not declared" badge is an extra: a viewer without `cases:read`, or a
        // failed read, lists every source without it.
        getEventsRouting().catch(() => null),
      ]);
      const map: Record<string, SourceHealthRow> = {};
      for (const row of healthRes.sources) map[row.source_id] = row;
      const kept: SourceInstance[] = [];
      for (const [id, entry] of patched.current) {
        const listed = src.sources.find((s) => s.id === id);
        if (listed?.updated_at && entry.replaced.has(listed.updated_at)) kept.push(entry.source);
        else patched.current.delete(id);
      }
      // One frame: everything the list shows lands together.
      setConnectors(conns.connectors);
      setSources(withPatched(src.sources, kept));
      setHealth(map);
      setCoverage(coverageRes);
      setUndeclared(new Set((routing?.undeclared ?? []).map((u) => u.source_id)));
      setRoutingMode(routing?.mode ?? null);
    } catch (e) {
      if (!quiet) setError(e);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);
  /** Puts the source a save returned in the list (keeping the list's `can_browse`, which a save
   * answer does not carry and a save never changes), before the reload that follows the save.
   * Ruling I47: each source the save demoted from primary (`demoted`, from the save's answer) is
   * put in the list too, no longer primary and with the revision the demotion gave it, so the
   * next save of it is built on that revision and is not refused as someone else's change. */
  const patchSource = React.useCallback((saved: SourceInstance, demoted: readonly SourceRevision[] = []) => {
    setSources((prev) => {
      const kept: SourceInstance[] = [];
      const keep = (id: string, make: (listed: SourceInstance) => SourceInstance) => {
        const listed = prev.find((s) => s.id === id);
        if (!listed) return;
        const next = make(listed);
        const replaced = new Set(patched.current.get(id)?.replaced ?? []);
        if (listed.updated_at && listed.updated_at !== next.updated_at) replaced.add(listed.updated_at);
        patched.current.set(id, { source: next, replaced });
        kept.push(next);
      };
      keep(saved.id, (listed) =>
        saved.can_browse === undefined && listed.can_browse !== undefined ? { ...saved, can_browse: listed.can_browse } : saved,
      );
      for (const d of demoted) {
        if (d.id !== saved.id) keep(d.id, (listed) => ({ ...listed, is_primary: false, updated_at: d.updated_at }));
      }
      return kept.length ? withPatched(prev, kept) : prev;
    });
  }, []);
  return { loading, error, connectors, sources, setSources, health, coverage, undeclared, routingMode, load, patchSource };
}

/**
 * While a source page's chunk loads: the page's own outline (the All sources row's height, then
 * one panel) with the ring that continues the route's wait, so the route outline, this frame
 * and the page's own "Loading the source" read as one wait with one ring (integration review
 * EXP-2; UIL L1, L3). It never draws an empty area.
 */
function SourcePageFallback() {
  return (
    <PageContainer variant="wide">
      <div className="space-y-4 py-10" data-source-page-fallback="">
        <div className="h-8" aria-hidden="true" />
        <RegionLoadingState page="sources" layout="panel" label="Loading the source" />
      </div>
    </PageContainer>
  );
}

function SourcesRoute(props: SourcesProps) {
  const route = useRouteOptional();
  const data = useSourcesData();
  const sourceId = route?.page === 'sources' ? route.opts?.sourceId : undefined;
  if (sourceId) {
    return (
      <React.Suspense fallback={<SourcePageFallback />}>
        <SourcePage
          sourceId={sourceId}
          tab={route?.opts?.tab}
          sources={data.sources}
          connectors={data.connectors}
          health={data.health}
          reload={data.load}
          onSourceSaved={data.patchSource}
          loading={data.loading && data.sources.length === 0}
        />
      </React.Suspense>
    );
  }
  return <SourcesList {...props} data={data} />;
}

function useRouteOptional() {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useRoute();
  } catch {
    return null;
  }
}

function SourcesList({ onNavigate, data }: SourcesProps & { data: ReturnType<typeof useSourcesData> }) {
  const canManage = useCan('sources', 'manage');
  const { tableColumns, updateTableColumns } = usePrefs();
  const { active: demoActive } = useDemo();
  const routerNavigate = useNavigateOptional();
  const navigate = (onNavigate ?? routerNavigate) as (page: string, opts?: NavOpts) => void;
  const t = useTimeFormat();
  const mobile = useIsMobile();
  const { loading, error, connectors, sources, setSources, health, coverage, undeclared, routingMode, load, patchSource } = data;

  const [adding, setAdding] = React.useState(false);
  const [browsing, setBrowsing] = React.useState(false);
  // Mounted from the first open on, so the sheet closes with its animation and hands focus back.
  const [browseMounted, setBrowseMounted] = React.useState(false);
  // Ruling I79: the rows the list's row actions are saving, one entry for each action and row it
  // holds, so an action that settles turns back on only the rows it held: a row stays disabled
  // while any action still holds it (NP-SRC-P8-V2-1).
  const [busy, setBusy] = React.useState<readonly string[]>([]);
  /** Holds the rows until the returned release is called (a second call does nothing). */
  const hold = (ids: readonly string[]) => {
    if (!ids.length) return () => undefined;
    let held = true;
    setBusy((prev) => [...prev, ...ids]);
    return () => {
      if (!held) return;
      held = false;
      setBusy((prev) => {
        const next = [...prev];
        for (const id of ids) {
          const at = next.indexOf(id);
          if (at >= 0) next.splice(at, 1);
        }
        return next;
      });
    };
  };
  // Ruling I56: each row's save in flight, settling on the source the next save is built on.
  const inFlight = React.useRef(new Map<string, Promise<SourceInstance>>());
  // Ruling I72: the saves in flight that leave their source primary (a save of the primary source,
  // or a Make primary), which a Make primary on another row waits for, as it demotes that source.
  const primaryInFlight = React.useRef(new Set<Promise<SourceInstance>>());
  // NP-SRC-P7-V1-1: what the viewer's own saves left, by the revision each one replaced.
  const ownSaves = React.useRef(new Map<string, SourceInstance>());
  const revisionKey = (s: SourceInstance) => `${s.id} ${s.updated_at}`;
  /** The row as the viewer's own saves left it: a row read before them is built on what they stored. */
  const latest = (row: SourceInstance): SourceInstance => {
    let s = row;
    for (let next = ownSaves.current.get(revisionKey(s)); next && next.updated_at !== s.updated_at; next = ownSaves.current.get(revisionKey(s))) s = next;
    return s;
  };
  const [pendingDelete, setPendingDelete] = React.useState<SourceInstance | null>(null);
  const [pendingPrimary, setPendingPrimary] = React.useState<SourceInstance | null>(null);
  const [pendingBulkRemove, setPendingBulkRemove] = React.useState(false);
  const deleteOpener = useReturnFocus();
  const primaryOpener = useReturnFocus();
  const bulkRemoveOpener = useReturnFocus();
  const clearSelectionFocus = useReturnFocus();
  const listRef = React.useRef<HTMLElement>(null);
  const rowActionsFallback = React.useMemo(
    () => ({
      peers: () => listRef.current?.querySelectorAll('[data-source-row-actions]') ?? [],
      empty: () => headingOf(listRef.current),
    }),
    [],
  );

  const [filters, setFilters] = React.useState<SourceFilters>(EMPTY_FILTERS);
  const [sort, setSort] = React.useState<SortState>({ id: 'status', dir: 'asc' });
  const [selected, setSelected] = React.useState<string[]>([]);
  const [pageSize, setPageSize] = React.useState(25);
  const [page, setPage] = React.useState(1);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const demoManaged = demoActive || sources.some((source) => source.demo === true);
  React.useEffect(() => {
    if (demoManaged) setAdding(false);
  }, [demoManaged]);

  const open = (s: SourceInstance, tab?: string) => navigate('sources', { sourceId: s.id, ...(tab ? { tab } : {}) });

  const upsert = async (row: SourceInstance, patch: { enabled?: boolean; is_primary?: boolean }) => {
    const s = latest(row);
    const body: SourceSaveRequest = {
      id: s.id,
      source_type: s.source_type,
      display_name: s.display_name,
      enabled: patch.enabled ?? s.enabled,
      is_primary: patch.is_primary ?? s.is_primary,
      ingest_mode: s.ingest_mode ?? null,
      config: (s.config as Record<string, unknown>) || {},
      // Ruling I41 (as VSRC3-1 on the source page): the save is built on the source as the list
      // read it, so it sends that revision; a change someone else saved since is refused (409
      // `source_changed`) instead of written over.
      ...(s.updated_at ? { expected_updated_at: s.updated_at } : {}),
    };
    const request = api.upsertSource(body);
    // Ruling I56: what this save leaves to build on, the source it stored or, when nothing was
    // saved, the source as the list read it.
    const settled = request.then((saved) => saved.sources?.find((x) => x.id === s.id) ?? s, () => s);
    inFlight.current.set(s.id, settled);
    if (body.is_primary) primaryInFlight.current.add(settled);
    try {
      const saved = await request;
      // Ruling I50 (as I31 on the source page): the list holds the source this save returned, and
      // the sources it demoted (I47), before its reload lands, so the next save of either is built
      // on the revision this one stored instead of being refused as someone else's change.
      const updated = saved.sources?.find((x) => x.id === s.id);
      if (updated) {
        if (s.updated_at) ownSaves.current.set(revisionKey(s), updated);
        for (const d of saved.demoted ?? []) {
          const listedRow = d.id === s.id ? undefined : sources.find((x) => x.id === d.id);
          const was = listedRow && latest(listedRow);
          if (was?.updated_at) ownSaves.current.set(revisionKey(was), { ...was, is_primary: false, updated_at: d.updated_at });
        }
        patchSource(updated, saved.demoted);
      }
      return saved;
    } finally {
      if (inFlight.current.get(s.id) === settled) inFlight.current.delete(s.id);
      primaryInFlight.current.delete(settled);
    }
  };

  /** The sentence for a save refused as `source_changed` (changed or removed), else `null`. */
  const refusalSentence = async (error: unknown, refused: string): Promise<string | null> => {
    const m = await refusalModule();
    const kind = m?.listRefusal(error) ?? null;
    return m && kind ? m.listRefusalSentence(refused, kind) : null;
  };

  const setPrimary = async (row: SourceInstance) => {
    if (row.demo) return;
    // Ruling I79: the row is held until this settles, and the primary source it demotes (the row
    // the list reads as primary when it is confirmed) until its save settles, so neither row's
    // switch nor Make primary is sent on the list's reading while it runs. Once the save lands,
    // the list holds the demoted source at the revision the demotion gave it (I47), so a save of
    // it from then on is built on that revision and accepted.
    const release = hold([row.id]);
    const demotes = sources.find((x) => x.is_primary && x.id !== row.id && !x.demo);
    const demoted = [hold(demotes ? [demotes.id] : [])];
    // Ruling I56: a save of this row still in flight lands first, and Make primary is built on
    // the source it returned, so neither of the viewer's two saves is refused. Ruling I72: so does
    // every save in flight that leaves a source primary (the primary source's switch or bulk save,
    // or another Make primary), which this one demotes. Each is awaited itself, so Make primary is
    // sent as the last one lands, before a bulk action saves its next row (which then waits for
    // it). A save that fails settles too, on the source as the list read it, and keeps its notice.
    let s = row;
    for (;;) {
      const own = inFlight.current.get(row.id);
      const next = own ?? primaryInFlight.current.values().next().value;
      if (!next) break;
      const settled = await next;
      if (next === own) s = settled;
      // Ruling I79: a save it waited for that left another source primary (another Make
      // primary still saving when this was confirmed) names the source this one now demotes.
      else if (settled.is_primary && settled.id !== row.id && !settled.demo) demoted.push(hold([settled.id]));
    }
    const releaseDemoted = () => demoted.forEach((r) => r());
    try {
      const saved = await upsert(s, { is_primary: true }).finally(releaseDemoted);
      if (primaryConfirmed(saved, s.id)) toast.success(`${sourceLabel(s)} is now the primary source`);
      else toast.warning(PRIMARY_PULL_ONLY);
      await load();
    } catch (error) {
      const said = await refusalSentence(error, `${sourceLabel(s)} was not made the primary source`);
      if (said) {
        // Nothing was saved: the list reads their change.
        toast.error(said);
        await load();
      } else toast.error('Could not change the primary source');
    } finally {
      releaseDemoted();
      release();
      setPendingPrimary(null);
    }
  };

  const remove = async (s: SourceInstance) => {
    if (s.demo) return;
    const release = hold([s.id]);
    try {
      await api.deleteSource(s.id);
      toast.success('Source removed');
      deleteOpener.expectRemoval();
      await load();
    } catch {
      toast.error('Could not remove the source');
    } finally {
      release();
      setPendingDelete(null);
    }
  };

  // SRC-D6: turning a syslog source on is a save, so a port another enabled source listens on
  // is refused here too (the server does not check). Loaded on use, outside the list's chunk.
  const portConflict = async (s: SourceInstance, others: readonly SourceInstance[]) => {
    if (s.source_type !== 'syslog') return null;
    const { enableConflict } = await import('@/soc/sources/draft');
    return enableConflict(s, connectors.find((c) => c.source_type === s.source_type), others);
  };

  const toggleEnabled = async (s: SourceInstance, next: boolean) => {
    if (s.demo) return;
    const conflict = next ? await portConflict(s, sources) : null;
    if (conflict) {
      toast.error(`${sourceLabel(s)} was not turned on. ${conflict.sentence}`);
      return;
    }
    const release = hold([s.id]);
    setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: next } : x)));
    try {
      await upsert(s, { enabled: next });
      toast.success(`${sourceLabel(s)} ${next ? 'turned on' : 'turned off'}`);
      await load();
    } catch (error) {
      setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: s.enabled } : x)));
      const said = await refusalSentence(error, `${sourceLabel(s)} was not ${next ? 'turned on' : 'turned off'}`);
      if (said) {
        // Nothing was saved: the list reads their change.
        toast.error(said);
        await load();
      } else toast.error('Could not update the source');
    } finally {
      release();
    }
  };

  const connectorFor = React.useCallback(
    (s: SourceInstance) => connectors.find((c) => c.source_type === s.source_type),
    [connectors],
  );
  const typeLabel = React.useCallback((s: SourceInstance) => connectorFor(s)?.display_name || properName(s.source_type), [connectorFor]);

  const typeOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sources) map.set(s.source_type, typeLabel(s));
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [sources, typeLabel]);

  const filtered = React.useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return sources.filter((s) => {
      if (filters.enabled === 'enabled' && s.enabled === false) return false;
      if (filters.enabled === 'disabled' && s.enabled !== false) return false;
      if (filters.type !== ANY && s.source_type !== filters.type) return false;
      if (filters.kind !== 'any') {
        const kind = health[s.id]?.kind ?? (s.ingest_mode === 'pull' ? 'pull' : 'push');
        if (kind !== filters.kind) return false;
      }
      if (q) {
        const hay = [s.display_name, s.source_type, s.id, typeLabel(s)].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sources, filters, health, typeLabel]);

  const filteredSorted = React.useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    const cmp = (a: SourceInstance, b: SourceInstance): number => {
      switch (sort.id as SourceSortId) {
        case 'name':
          return sourceLabel(a, connectorFor(a)).localeCompare(sourceLabel(b, connectorFor(b)));
        case 'type':
          return typeLabel(a).localeCompare(typeLabel(b));
        case 'status':
          return (
            STATUS_ORDER[readSourceStatus(a, health[a.id]).kind] - STATUS_ORDER[readSourceStatus(b, health[b.id]).kind] ||
            sourceLabel(a).localeCompare(sourceLabel(b))
          );
        case 'protocol':
          return sourceProtocol(a).localeCompare(sourceProtocol(b));
        case 'created_at':
          return (a.created_at || '').localeCompare(b.created_at || '');
        case 'volume':
          return (health[a.id]?.events_24h ?? 0) - (health[b.id]?.events_24h ?? 0);
        case 'last_event':
        default:
          return lastEventMillis(health[a.id]) - lastEventMillis(health[b.id]);
      }
    };
    return [...filtered].sort((a, b) => cmp(a, b) * dir);
  }, [filtered, sort, connectorFor, typeLabel, health]);

  React.useEffect(() => setPage(1), [filters, pageSize]);
  const pageCount = Math.max(1, Math.ceil(filteredSorted.length / pageSize));
  React.useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  const pageRows = React.useMemo(() => filteredSorted.slice((page - 1) * pageSize, page * pageSize), [filteredSorted, page, pageSize]);

  React.useEffect(() => {
    setSelected((sel) => {
      if (!sel.length) return sel;
      const visible = new Set(filteredSorted.filter((s) => canManage && !s.demo).map((s) => s.id));
      const next = sel.filter((id) => visible.has(id));
      return next.length === sel.length ? sel : next;
    });
  }, [canManage, filteredSorted]);
  const selectedSources = React.useMemo(() => {
    const set = new Set(selected);
    return filteredSorted.filter((s) => !s.demo && set.has(s.id));
  }, [selected, filteredSorted]);

  // ----- KPI strip and banners -------------------------------------------- //
  const rows = Object.values(health);
  const banners = keyBanners(rows.filter((r) => sources.some((s) => s.id === r.source_id)));
  const stats = React.useMemo(() => {
    const enabled = sources.filter((s) => s.enabled !== false);
    let errors = 0;
    let silent = 0;
    let keys = 0;
    for (const s of sources) {
      const kind = readSourceStatus(s, health[s.id]).kind;
      if (kind === 'error') errors += 1;
      if (kind === 'silent') silent += 1;
      if ((health[s.id]?.findings ?? []).some((f) => f.code === 'key_too_powerful' || f.code === 'credential_lost')) keys += 1;
    }
    const attention = sources.filter((s) => needsAttention(s, health[s.id])).length;
    const events24 =
      coverage?.events_24h ?? enabled.reduce((a, s) => a + (health[s.id]?.events_24h ?? 0), 0);
    const perMin = coverage?.events_per_min ?? enabled.reduce((a, s) => a + (health[s.id]?.events_per_min ?? 0), 0);
    return {
      total: coverage?.sources_total ?? sources.length,
      enabled: coverage?.sources_enabled ?? enabled.length,
      events24,
      perMin,
      cases: coverage?.cases_opened_24h ?? coverage?.alerts_triaged_24h ?? null,
      attention,
      errors,
      silent,
      keys,
    };
  }, [sources, health, coverage]);
  const held = rows.some((r) => r.volume_unit === 'held');

  const activeFilters =
    (filters.search.trim() ? 1 : 0) + (filters.enabled !== 'any' ? 1 : 0) + (filters.kind !== 'any' ? 1 : 0) + (filters.type !== ANY ? 1 : 0);
  const setFilter = <K extends keyof SourceFilters>(key: K, value: SourceFilters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const clearFilters = () => setFilters(EMPTY_FILTERS);

  const bulkSetEnabled = async (next: boolean) => {
    const targets = selectedSources;
    if (!targets.length || bulkBusy) return;
    setBulkBusy(true);
    let ok = 0;
    let failed = 0;
    // The sources as they will be: each one turned on here counts for the next (SRC-D6).
    let pool: SourceInstance[] = sources.slice();
    const refused: string[] = [];
    // Ruling I41: sources someone else changed after the list loaded (nothing saved for them),
    // counted apart from the port conflicts and the failures; ruling I48: and those removed.
    const changed: SourceInstance[] = [];
    const gone: SourceInstance[] = [];
    for (const target of targets) {
      const conflict = next ? await portConflict(latest(target), pool) : null;
      if (conflict) {
        refused.push(`${sourceLabel(latest(target))} was not turned on. ${conflict.sentence}`);
        continue;
      }
      // NP-SRC-P7-V1-1: the list's saves in flight land first (a Make primary of a row this
      // action has not reached), and the row is built on what the viewer's own saves left.
      // NP-SRC-P8-W2-1: a save that starts while it waits is waited for too (a Make primary that
      // waited for the same save, ruling I72, is sent as that save lands, before this resumes).
      // NP-SRC-P8-V1-1: the wait comes after the syslog port check, so a Make primary confirmed
      // during that check is waited for as well; nothing starts between the wait and the save.
      for (let waiting = [...inFlight.current.values()]; waiting.length; waiting = [...inFlight.current.values()]) {
        await Promise.all(waiting);
      }
      const s = latest(target);
      try {
        await upsert(s, { enabled: next });
        ok += 1;
        pool = pool.map((x) => (x.id === s.id ? { ...x, enabled: next } : x));
      } catch (error) {
        const kind = (await refusalModule())?.listRefusal(error) ?? null;
        if (kind === 'removed') gone.push(s);
        else if (kind) changed.push(s);
        else failed += 1;
      }
    }
    const verb = next ? 'turned on' : 'turned off';
    if (refused.length || changed.length || gone.length) {
      const said = [`${ok} ${verb}, ${refused.length + changed.length + gone.length + failed} not.`];
      if (changed.length) said.push(changedInBulk(changed));
      if (gone.length) said.push(changedInBulk(gone, true));
      if (refused.length) said.push(refused[0]);
      if (failed) said.push(`${failed} failed.`);
      toast.warning(said.join(' '));
    } else if (failed) toast.warning(`${ok} updated, ${failed} failed`);
    else toast.success(`${ok} source${ok === 1 ? '' : 's'} ${verb}`);
    setSelected([]);
    await load();
    setBulkBusy(false);
  };
  const bulkRemove = async () => {
    const targets = selectedSources;
    if (!targets.length) return;
    setBulkBusy(true);
    let ok = 0;
    let failed = 0;
    for (const s of targets) {
      try {
        await api.deleteSource(s.id);
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    if (failed) toast.warning(`${ok} removed, ${failed} failed`);
    else toast.success(`${ok} source${ok === 1 ? '' : 's'} removed`);
    bulkRemoveOpener.expectRemoval();
    setSelected([]);
    setPendingBulkRemove(false);
    await load();
    setBulkBusy(false);
  };

  const storedColumnState = tableColumns(SOURCES_TABLE_ID);
  const effectiveColumnState: ColumnState = storedColumnState ?? { hidden: [...SOURCES_DEFAULT_HIDDEN] };
  const handleColumnState = React.useCallback((next: ColumnState) => void updateTableColumns(SOURCES_TABLE_ID, next), [updateTableColumns]);

  const statusCell = (s: SourceInstance) => {
    const st = readSourceStatus(s, health[s.id]);
    return (
      <div className={cn('min-w-0', st.reason ? 'w-52 whitespace-normal' : 'whitespace-nowrap')}>
        <StatusDot tone={st.tone} data-testid={`source-status-${s.id}`}>
          {st.word}
        </StatusDot>
        {st.reason ? <p className="mt-0.5 line-clamp-2 whitespace-normal text-xs text-muted-foreground">{st.reason}</p> : null}
      </div>
    );
  };
  const lastTestCell = (s: SourceInstance) => {
    const lt = readLastTest(health[s.id]);
    return (
      <div className="w-28 whitespace-nowrap" data-testid={`source-last-test-${s.id}`} data-tour="src.last-test">
        {lt.kind === 'none' ? (
          <span className="text-sm text-muted-foreground">Not tested</span>
        ) : (
          <>
            <ExplainTrigger explanation={explainLastTest(lt.word, (health[s.id]?.last_test?.counts ?? {}) as Record<string, number>)}>
              <span className={cn('text-sm', LAST_TEST_TONE[lt.kind])}>{lt.word}</span>
            </ExplainTrigger>
            <p className="text-xs text-muted-foreground">
              {lt.at ? t.relative(lt.at) : ''}
              {lt.changed ? ', changed since' : ''}
            </p>
          </>
        )}
      </div>
    );
  };
  const lastEventCell = (s: SourceInstance) => {
    const ms = lastEventMillis(health[s.id]);
    if (!ms) return <span className="text-muted-foreground">{DASH}</span>;
    const age = Date.now() - ms;
    const tone = age > 24 * 3600_000 ? 'text-critical-text' : age > 3600_000 ? 'text-warning-text' : 'text-muted-foreground';
    return (
      <span className={cn('whitespace-nowrap text-sm', tone)} title={t.dayTime(ms)}>
        {t.relative(ms)}
      </span>
    );
  };
  const sparkCell = (s: SourceInstance) => {
    const values = health[s.id]?.volume_24h;
    if (!values || !values.length) return <span className="text-muted-foreground">{DASH}</span>;
    return (
      <ExplainTrigger explanation={explainSparkline(sparklineTotal(values), health[s.id]?.volume_unit === 'held')}>
        <Sparkline values={values} />
      </ExplainTrigger>
    );
  };
  const rowMenu = (s: SourceInstance) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground hover:text-foreground"
          aria-label={`Actions for ${sourceLabel(s, connectorFor(s))}`}
          data-source-row-actions=""
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => open(s)}>
          <ArrowUpRight className="size-4" aria-hidden /> Open
        </DropdownMenuItem>
        {canManage ? (
          <DropdownMenuItem
            onSelect={() => {
              requestTestRun(s.id, true);
              open(s, 'test');
            }}
          >
            <Play className="size-4" aria-hidden /> Test now
          </DropdownMenuItem>
        ) : null}
        {s.can_browse ? (
          <DropdownMenuItem onSelect={() => navigate('logs', { sourceId: s.id })}>
            <Database className="size-4" aria-hidden /> Open in Logs
          </DropdownMenuItem>
        ) : null}
        {canManage && !s.demo ? (
          <>
            <DropdownMenuSeparator />
            {!s.is_primary && canBePrimary(s, connectorFor(s)) ? (
              <DropdownMenuItem
                // Ruling I56: held while the row saves, as its switch is (I79: while any action holds it).
                disabled={busy.includes(s.id)}
                onSelect={() => {
                  primaryOpener.remember();
                  setPendingPrimary(s);
                }}
              >
                <Star className="size-4" aria-hidden /> Make primary
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => open(s, 'configuration')}>
              <Pencil className="size-4" aria-hidden /> Edit configuration
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                deleteOpener.remember(undefined, rowActionsFallback);
                setPendingDelete(s);
              }}
              className="focus:bg-critical/10 focus:text-critical-text [&:focus>svg]:text-critical-text"
            >
              <Trash2 className="size-4" aria-hidden /> Remove
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const nameCell = (s: SourceInstance) => {
    const name = sourceLabel(s, connectorFor(s));
    return (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={`#/sources?sourceId=${encodeURIComponent(s.id)}`}
            data-tour="src.source-link"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              open(s);
            }}
            className="max-w-[28rem] truncate rounded-sm text-sm font-semibold text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {name}
          </a>
          {s.is_primary ? <Badge size="sm">Primary</Badge> : null}
          {undeclared.has(s.id) ? (
            <Badge size="sm" variant="warning" title="Its feeds do not say which records are alerts and which are events.">
              Role not declared
            </Badge>
          ) : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">{s.id}</p>
      </div>
    );
  };

  const columns: DataTableColumn<SourceInstance>[] = [
    { id: 'id', header: 'ID', menuLabel: 'ID', kind: 'id', className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: (s) => <span className="font-mono text-xs text-muted-foreground">{s.id}</span> },
    { id: 'name', header: 'Name', sortable: true, lockVisible: true, className: 'w-full', headerClassName: 'w-full', text: (s) => sourceLabel(s, connectorFor(s)), cell: nameCell },
    {
      id: 'type',
      header: 'Type',
      sortable: true,
      className: FIT_COLUMN,
      headerClassName: FIT_COLUMN,
      text: (s) => typeLabel(s),
      cell: (s) => (
        <span className="inline-flex max-w-[10rem] items-center gap-2">
          <SourceOrPresetMark source={s} manifests={connectors} className="size-4 text-muted-foreground" />
          <span className="truncate text-sm text-foreground" title={typeLabel(s)}>
            {typeLabel(s)}
          </span>
        </span>
      ),
    },
    { id: 'status', header: 'Status', sortable: true, className: 'w-px', headerClassName: FIT_COLUMN, text: (s) => readSourceStatus(s, health[s.id]).word, cell: statusCell },
    {
      id: 'enabled',
      header: 'Enabled',
      className: FIT_COLUMN,
      headerClassName: FIT_COLUMN,
      text: (s) => (s.enabled !== false ? 'Enabled' : 'Disabled'),
      cell: (s) => (
        <Switch
          checked={s.enabled !== false}
          disabled={!canManage || busy.includes(s.id) || s.demo}
          onCheckedChange={(next) => void toggleEnabled(s, next)}
          aria-label={s.demo ? `${DEMO_MANAGED_REASON}: ${sourceLabel(s, connectorFor(s))}` : `${sourceLabel(s, connectorFor(s))} turned on`}
        />
      ),
    },
    { id: 'last_event', header: 'Last event', sortable: true, kind: 'time', className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: lastEventCell },
    { id: 'volume', header: 'Last 24 hours', sortable: true, className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: sparkCell },
    { id: 'last_test', header: 'Last test', className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: lastTestCell },
    { id: 'protocol', header: 'Protocol', sortable: true, className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: (s) => <span className="text-sm">{sourceProtocol(s)}</span> },
    { id: 'created_at', header: 'Created', sortable: true, kind: 'time', className: FIT_COLUMN, headerClassName: FIT_COLUMN, cell: (s) => <span className="whitespace-nowrap text-sm text-muted-foreground">{s.created_at ? t.dayTime(s.created_at) : DASH}</span> },
    { id: 'actions', header: 'Actions', align: 'right', className: FIT_COLUMN, headerClassName: FIT_COLUMN, lockVisible: true, cell: (s) => <div className="flex justify-end">{rowMenu(s)}</div> },
  ];
  const columnMenuItems: ColumnMenuItem[] = columns.map((c) => ({
    id: c.id,
    label: c.menuLabel ?? (typeof c.header === 'string' ? c.header : c.id),
    lockVisible: c.lockVisible,
  }));

  const firstRun = !loading && !error && sources.length === 0;
  const singlePage = filteredSorted.length <= pageSize;
  const typeName = (value: string) => typeOptions.find((x) => x.value === value)?.label ?? properName(value);
  const chips: FilterChip[] = [
    ...(filters.enabled !== 'any' ? [{ id: 'enabled', label: `Enabled: ${filters.enabled === 'enabled' ? 'Yes' : 'No'}`, onRemove: () => setFilter('enabled', 'any') }] : []),
    ...(filters.kind !== 'any' ? [{ id: 'kind', label: `Kind: ${filters.kind === 'pull' ? 'Pull' : 'Push'}`, onRemove: () => setFilter('kind', 'any') }] : []),
    ...(filters.type !== ANY ? [{ id: 'type', label: `Type: ${typeName(filters.type)}`, onRemove: () => setFilter('type', ANY) }] : []),
  ];
  const addSourceButton = (
    <Button onClick={() => setAdding(true)} data-tour="src.add">
      <Plus className="mr-1.5 size-4" aria-hidden /> Add source
    </Button>
  );
  // Round 21 (SRC-D14): wherever Add source is not offered, the catalogue can still be read.
  const offerBrowse = demoManaged || !canManage;
  const browseButton = (
    <Button
      variant="outline"
      data-tour="src.browse"
      onClick={() => {
        setBrowseMounted(true);
        setBrowsing(true);
      }}
    >
      <Blocks className="mr-1.5 size-4" aria-hidden /> Browse connectors
    </Button>
  );
  const firstLoad = loading && sources.length === 0;

  return (
    <PageContainer variant="wide">
      <PageHeader
        title="Sources"
        help={PAGE_HELP}
        helpFooter={<TourStart tour="sources" variant="help-tip" />}
        controls={
          !firstRun && !error ? (
            <>
              <span className="text-sm tabular-nums text-muted-foreground" data-testid="sources-total">
                {firstLoad ? 'Loading sources' : `${fmtNumber(sources.length)} ${sources.length === 1 ? 'source' : 'sources'}`}
              </span>
              <RefreshButton onClick={() => void load()} refreshing={loading} label="Refresh sources" display="icon" />
            </>
          ) : undefined
        }
        actions={firstRun ? null : offerBrowse ? browseButton : addSourceButton}
      />
      {demoManaged ? (
        <DemoNotice data-testid="sources-demo-fixed" data-tour="src.demo-note">
          These sources are managed for you. Browse connectors to see what Agentic SOC can connect.
        </DemoNotice>
      ) : null}

      {error ? <LoadError error={error} title="Could not load sources" onRetry={() => void load()} /> : null}

      {!error && !firstRun && (banners.tooPowerful.length || banners.lost.length) ? (
        <div className="space-y-2" data-testid="sources-key-banners">
          {banners.tooPowerful.length ? (
            <Alert variant="destructive">
              <KeyRound className="size-4" aria-hidden />
              <AlertTitle>
                {banners.tooPowerful.length === 1 ? '1 source uses' : `${banners.tooPowerful.length} sources use`} a key with more access than Agentic SOC
                allows. They keep polling; replace the key.
              </AlertTitle>
              <AlertDescription className="flex flex-wrap gap-2">
                {banners.tooPowerful.map((r) => (
                  <Button key={r.source_id} size="sm" variant="outline" onClick={() => navigate('sources', { sourceId: r.source_id, tab: 'configuration' })}>
                    Open {r.source_name || r.source_id}
                  </Button>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}
          {banners.lost.length ? (
            <Alert variant="warning">
              <KeyRound className="size-4" aria-hidden />
              <AlertTitle>
                {banners.lost.length === 1 ? '1 source lost its key' : `${banners.lost.length} sources lost their keys`} when the backend restarted. Enter
                {banners.lost.length === 1 ? ' it' : ' them'} again.
              </AlertTitle>
              <AlertDescription className="flex flex-wrap gap-2">
                {banners.lost.map((r) => (
                  <Button key={r.source_id} size="sm" variant="outline" onClick={() => navigate('sources', { sourceId: r.source_id, tab: 'configuration' })}>
                    Open {r.source_name || r.source_id}
                  </Button>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
      ) : null}

      {!error && !firstRun ? (
        <KpiStrip label="Ingest coverage" density="compact" data-testid="coverage-banner" data-tour="src.figures">
          <KpiTile
            testId="coverage-sources"
            label="Sources enabled"
            value={firstLoad ? '' : `${fmtNumber(stats.enabled)} of ${fmtNumber(stats.total)}`}
            context={firstLoad ? '' : stats.enabled === stats.total ? 'all enabled' : `${fmtNumber(stats.total - stats.enabled)} turned off`}
            explain={(n) => <ExplainTrigger explanation={explainSourcesEnabled(stats.enabled, stats.total)}>{n}</ExplainTrigger>}
          />
          <KpiTile
            testId="coverage-events"
            label="Events in 24 hours"
            value={firstLoad ? '' : fmtNumber(stats.events24)}
            context={firstLoad ? '' : `${fmtNumber(Math.round(stats.perMin))} a minute now`}
            explain={(n) => <ExplainTrigger explanation={explainEvents24h(stats.events24, held)}>{n}</ExplainTrigger>}
          />
          <KpiTile
            testId="coverage-alerts"
            label="Cases opened"
            value={firstLoad ? '' : stats.cases == null ? DASH : fmtNumber(stats.cases)}
            context="last 24 hours"
            explain={(n) => <ExplainTrigger explanation={explainCasesOpened(stats.cases, 'last 24 hours')}>{n}</ExplainTrigger>}
          />
          <KpiTile
            testId="coverage-silent"
            label="Need attention"
            value={firstLoad ? '' : fmtNumber(stats.attention)}
            accent={stats.attention > 0 ? 'critical' : undefined}
            context={firstLoad ? '' : stats.attention ? `${fmtNumber(stats.errors)} with errors, ${fmtNumber(stats.silent)} silent` : 'all reporting'}
            explain={(n) => <ExplainTrigger explanation={explainNeedAttention(stats.attention, stats.errors, stats.silent, stats.keys)}>{n}</ExplainTrigger>}
          />
        </KpiStrip>
      ) : null}

      {error ? null : firstRun ? (
        <Panel as="div" ref={listRef} data-tour="src.first-run">
          <EmptyState
            icon={Plug}
            title="Connect your first source"
            description="The agent triages security events from the systems you connect: a SIEM or log store, or a receiver that events are sent to (webhook, syslog, a queue, an object store). Choose a connector and the steps walk you through it, testing everything before you save."
            action={
              <Can
                resource="sources"
                action="manage"
                fallback={
                  <div className="flex flex-col items-center gap-3">
                    <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Link2 className="h-3.5 w-3.5" aria-hidden />
                      Ask a SOC administrator to connect a source.
                    </p>
                    {browseButton}
                  </div>
                }
              >
                {demoManaged ? browseButton : addSourceButton}
              </Can>
            }
          />
        </Panel>
      ) : (
        <Panel
          ref={listRef}
          title="Connected sources"
          padding="none"
          count={activeFilters > 0 ? `${fmtNumber(filteredSorted.length)} of ${fmtNumber(sources.length)} shown` : undefined}
          actions={mobile ? undefined : <ColumnsMenu columns={columnMenuItems} state={effectiveColumnState} onChange={handleColumnState} />}
          data-testid="sources-panel"
          data-tour="src.list"
        >
          <div className="px-4 pb-3 xl:px-5 3xl:px-6">
            <FilterBar
              aria-label="Source filters"
              search={{ value: filters.search, onChange: (value) => setFilter('search', value), label: 'Search sources', placeholder: 'Search name, type or ID' }}
              filters={[
                {
                  id: 'enabled',
                  label: 'Enabled',
                  active: filters.enabled !== 'any',
                  control: ({ placement }) => (
                    <Select value={filters.enabled} onValueChange={(v) => setFilter('enabled', v as SourceFilters['enabled'])}>
                      <SelectTrigger aria-label="Enabled" className={placement === 'bar' ? 'h-8 w-36' : 'h-9 w-full'}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Any state</SelectItem>
                        <SelectItem value="enabled">Enabled</SelectItem>
                        <SelectItem value="disabled">Disabled</SelectItem>
                      </SelectContent>
                    </Select>
                  ),
                },
                {
                  id: 'kind',
                  label: 'Kind',
                  active: filters.kind !== 'any',
                  control: ({ placement }) => (
                    <Select value={filters.kind} onValueChange={(v) => setFilter('kind', v as SourceFilters['kind'])}>
                      <SelectTrigger aria-label="Kind" className={placement === 'bar' ? 'h-8 w-32' : 'h-9 w-full'}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Any kind</SelectItem>
                        <SelectItem value="pull">Pull</SelectItem>
                        <SelectItem value="push">Push</SelectItem>
                      </SelectContent>
                    </Select>
                  ),
                },
                {
                  id: 'type',
                  label: 'Type',
                  active: filters.type !== ANY,
                  control: ({ placement }) => (
                    <Select value={filters.type} onValueChange={(v) => setFilter('type', v)}>
                      <SelectTrigger aria-label="Type" className={placement === 'bar' ? 'h-8 w-40' : 'h-9 w-full'}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ANY}>All types</SelectItem>
                        {typeOptions.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ),
                },
              ]}
              chips={chips}
              activeCount={activeFilters}
              onClearAll={activeFilters > 0 ? clearFilters : undefined}
            />
          </div>

          {selectedSources.length > 0 ? (
            <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 border-t border-border/70 px-4 py-2 xl:px-5 3xl:px-6">
              <span role="status" aria-live="polite" className="text-sm font-medium text-foreground">
                {selectedSources.length} selected
              </span>
              <Can resource="sources" action="manage">
                <Button variant="outline" size="sm" onClick={() => void bulkSetEnabled(true)} disabled={bulkBusy}>
                  <Check className="mr-1.5 size-4" aria-hidden /> Turn on
                </Button>
                <Button variant="outline" size="sm" onClick={() => void bulkSetEnabled(false)} disabled={bulkBusy}>
                  <X className="mr-1.5 size-4" aria-hidden /> Turn off
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="hover:text-critical-text focus-visible:text-critical-text"
                  onClick={(event) => {
                    bulkRemoveOpener.remember(event.currentTarget, { empty: () => headingOf(listRef.current) });
                    setPendingBulkRemove(true);
                  }}
                  disabled={bulkBusy}
                >
                  <Trash2 className="mr-1.5 size-4" aria-hidden /> Remove
                </Button>
              </Can>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={(event) => {
                  clearSelectionFocus.remember(event.currentTarget, { empty: () => headingOf(listRef.current) });
                  clearSelectionFocus.expectRemoval();
                  setSelected([]);
                }}
                disabled={bulkBusy}
              >
                Clear selection
              </Button>
            </div>
          ) : null}

          {mobile ? (
            firstLoad ? (
              <div className="h-72" aria-busy="true" />
            ) : filteredSorted.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">No sources match these filters.</p>
            ) : (
              <ListRows aria-label="Sources" data-testid="sources-rows">
                {filteredSorted.map((s) => {
                  const st = readSourceStatus(s, health[s.id]);
                  const lt = readLastTest(health[s.id]);
                  const ms = lastEventMillis(health[s.id]);
                  return (
                    <ListRow
                      key={s.id}
                      data-tour="src.source-link"
                      leading={<SourceOrPresetMark source={s} manifests={connectors} className="size-5 text-muted-foreground" />}
                      title={sourceLabel(s, connectorFor(s))}
                      onOpen={() => open(s)}
                      openLabel={`Open ${sourceLabel(s, connectorFor(s))}`}
                      status={
                        <StatusDot tone={st.tone} data-testid={`source-status-${s.id}`}>
                          {st.word}
                        </StatusDot>
                      }
                      description={[typeLabel(s), ms ? t.relative(ms) : 'no events yet', lt.kind === 'none' ? 'not tested' : `test ${lt.word.toLowerCase()}`].join(', ')}
                      actions={rowMenu(s)}
                    />
                  );
                })}
              </ListRows>
            )
          ) : (
            <DataTable<SourceInstance>
              ariaLabel="Sources"
              surface="panel"
              columns={columns}
              columnState={effectiveColumnState}
              rows={singlePage ? filteredSorted : pageRows}
              getRowId={(s) => s.id}
              sort={sort}
              onSortChange={setSort}
              page={singlePage ? undefined : page}
              pageSize={singlePage ? undefined : pageSize}
              total={singlePage ? undefined : filteredSorted.length}
              onPageChange={singlePage ? undefined : setPage}
              onPageSizeChange={singlePage ? undefined : setPageSize}
              pageSizeOptions={[10, 25, 50, 100]}
              selectable={canManage}
              selected={selected}
              onSelectedChange={setSelected}
              isRowSelectable={(s) => !s.demo}
              getRowSelectionDisabledReason={(s) => (s.demo ? DEMO_MANAGED_REASON : undefined)}
              loading={firstLoad}
              loadingRows={6}
              loadingPage="sources"
              loadingPrimary
              density="compact"
              empty={
                <EmptyState
                  compact
                  state="no-results"
                  icon={Database}
                  title="No sources match these filters"
                  description="Clear the search or the filters to see every source."
                  action={
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      <X className="mr-1.5 size-4" aria-hidden />
                      Clear filters
                    </Button>
                  }
                />
              }
            />
          )}
        </Panel>
      )}

      {browseMounted ? (
        <React.Suspense fallback={null}>
          <BrowseConnectors
            open={browsing}
            onOpenChange={setBrowsing}
            connectors={connectors}
            reason={demoManaged ? 'demo' : 'permission'}
            canPreview={canManage}
            loading={loading}
            simulatedTypes={sources.filter((s) => s.demo === true).map((s) => s.source_type)}
          />
        </React.Suspense>
      ) : null}

      {adding ? (
        <React.Suspense fallback={null}>
          <AddSourceFlow
            open={adding}
            onOpenChange={(next) => {
              setAdding(next);
              // A push source is saved before Check delivery; closing there keeps the list current.
              if (!next) void load({ quiet: true });
            }}
            connectors={connectors}
            existingIds={sources.map((s) => s.id)}
            defaultPrimary={sources.length === 0}
            sources={sources}
            routingMode={routingMode}
            onSaved={(id, response) => {
              setAdding(false);
              requestTestRun(id, false);
              // Ruling I47: a new primary source demoted the old one; until the reload lands the
              // list holds that source's new revision, so a save of it in the window is accepted.
              const added = response.sources?.find((x) => x.id === id);
              if (added && response.demoted?.length) patchSource(added, response.demoted);
              void load().then(() => navigate('sources', { sourceId: id }));
            }}
          />
        </React.Suspense>
      ) : null}

      <ConfirmDialog
        open={!!pendingPrimary}
        onOpenChange={(o) => !o && setPendingPrimary(null)}
        returnFocusRef={primaryOpener.ref}
        // Ruling I50: the row as the list holds it now (a save of it since the dialog opened has
        // put its new revision there), not the dialog's snapshot.
        onConfirm={() => pendingPrimary && void setPrimary(sources.find((x) => x.id === pendingPrimary.id) ?? pendingPrimary)}
        title="Make this the primary source?"
        description="Chat and Logs read the primary source first."
        confirmLabel="Make primary"
      />
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        returnFocusRef={deleteOpener.ref}
        onConfirm={() => pendingDelete && void remove(pendingDelete)}
        destructive
        title="Remove this source?"
        confirmLabel="Remove source"
      >
        {pendingDelete ? (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{sourceLabel(pendingDelete)}</span> will be removed and the agent will stop reading events from
            it. Existing cases are kept; its stored secrets and its last test are discarded. This cannot be undone.
          </p>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={pendingBulkRemove}
        onOpenChange={(o) => !o && setPendingBulkRemove(false)}
        returnFocusRef={bulkRemoveOpener.ref}
        onConfirm={() => void bulkRemove()}
        destructive
        title={`Remove ${selectedSources.length} source${selectedSources.length === 1 ? '' : 's'}?`}
        confirmLabel="Remove sources"
      >
        <p className="text-sm text-muted-foreground">
          The agent will stop reading events from {selectedSources.length === 1 ? 'it' : 'them'}. Existing cases are kept; stored secrets are discarded.
          This cannot be undone.
        </p>
      </ConfirmDialog>
    </PageContainer>
  );
}
