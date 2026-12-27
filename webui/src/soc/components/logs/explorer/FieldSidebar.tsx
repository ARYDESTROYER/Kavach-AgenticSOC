/**
 * Round 19 (EVT SPEC 5.6): the field sidebar. "Selected" (the field columns), "Common
 * fields" (the ECS common list, then each source's own mapped fields, so a Wazuh or custom
 * source is never empty) and "Other fields" (the catalog, 40 at a time). A row shows the
 * field's type glyph, its path (cut from the start, the whole path in the title) and how
 * many of the matching events have it, with its Explain. Opening a row reads its top five
 * values (lane `fields-top`), each with Filter for and Filter out (through
 * `@/lib/query-text`, disabled with the reason when it refuses), then Add as column or
 * Remove column, "Show events that have this field" and how the counts were taken. Rows
 * have fixed heights, so loading never moves them. Field names and values are text (#9).
 */
import * as React from 'react';
import { ChevronRight, MinusCircle, PlusCircle } from 'lucide-react';

import { cn } from '@/lib/cn';
import { REFUSED_VALUE_TEXT, conditionText, type ConditionMode } from '@/lib/query-text';
import { errorMessage } from '@/lib/errorMessage';
import { isDroppedLogsError, logsFields } from '@/lib/api-logs';
import type { LogFieldCatalog, LogFieldStat, LogFieldsResult, LogTotal } from '@/lib/types-logs';

import { ExplainTrigger } from '@/design-system/explain';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Switch } from '@/ui/switch';

import { explainDistinct, explainPresence, explainTopValue, percentText } from './explain';
import { familyGlyph } from './QueryBar';
import { LoadingState } from '@/design-system/loading';
import { useLoadingTurn } from '@/soc/components/RegionLoadingState';

/** Other fields are listed 40 at a time. */
const OTHER_BATCH = 40;

/**
 * The field lists' first load (Round 21, UIL L1): a region of the Logs wait. While the
 * results hold the ring it is a static bar one line tall; when it holds the turn it is the
 * inline ring "Loading the fields".
 */
function FieldsLoading() {
  const turn = useLoadingTurn('logs', true);
  if (turn.presence === 'frame') {
    return (
      <span ref={turn.ref} aria-hidden className="flex h-7 items-center" data-testid="logs-fields-loading">
        <span className="block h-3 w-32 rounded-sm bg-muted/75" />
      </span>
    );
  }
  return (
    <LoadingState
      ref={turn.ref as React.Ref<HTMLDivElement>}
      layout="inline"
      label="Loading the fields"
      startedAt={turn.startedAt}
      data-testid="logs-fields-loading"
    />
  );
}

export interface FieldSidebarProps {
  catalog: LogFieldCatalog | null;
  catalogFailed?: boolean;
  /** Presence of Selected and Common (lane `fields-shown`). */
  shown: LogFieldsResult | null;
  total: LogTotal | null;
  selected: readonly string[];
  /** The run's request base, for the Other fields and Top values reads. */
  base: { q: string; from: string; to: string; now_ms: number } | null;
  onAddColumn: (path: string) => void;
  onRemoveColumn: (path: string) => void;
  onFilter: (field: string, value: string, mode: ConditionMode) => void;
  onExists: (field: string) => void;
  /** Injectable for tests. */
  readFields?: typeof logsFields;
  /**
   * Draw the sidebar's own "Fields" heading (default). False on the wide screen's Fields panel,
   * whose title names it (Round 21 UIG2-D15).
   */
  heading?: boolean;
}

interface CatalogRow {
  path: string;
  family: string;
}

/** A long path cut from the start ("…ent.outcome"), keeping its end readable. */
export function cutFromStart(path: string, max = 30): string {
  return path.length > max ? `…${path.slice(path.length - max + 1)}` : path;
}

const BASIS_WORDS: Record<string, string> = {
  exact: 'Counted exactly.',
  sample: 'Estimated from a random sample.',
  partial: 'A source did not finish in time, so these counts are part of the data.',
  ring: 'Counted over the events held in memory.',
};

export function FieldSidebar({
  catalog,
  catalogFailed = false,
  shown,
  total,
  selected,
  base,
  onAddColumn,
  onRemoveColumn,
  onFilter,
  onExists,
  readFields = logsFields,
  heading = true,
}: FieldSidebarProps) {
  const [find, setFind] = React.useState('');
  const [hideEmpty, setHideEmpty] = React.useState(true);
  const [otherCount, setOtherCount] = React.useState(OTHER_BATCH);
  // Each Other field's presence and the run it was counted for: a new run keeps the last
  // counts on screen until its own land, so a refinement never empties and refills the list.
  const [otherStats, setOtherStats] = React.useState<Record<string, { base: string; stat: LogFieldStat }>>({});
  const [open, setOpen] = React.useState<string | null>(null);
  const [top, setTop] = React.useState<{ path: string; stat: LogFieldStat | null; error: string | null } | null>(null);

  const families = React.useMemo(() => {
    const out = new Map<string, string>();
    for (const f of catalog?.fields ?? []) {
      const path = String((f as { path?: unknown }).path ?? '');
      if (path) out.set(path, String((f as { family?: unknown }).family ?? 'other'));
    }
    return out;
  }, [catalog]);
  const shownStats = React.useMemo(() => {
    const out: Record<string, LogFieldStat> = {};
    for (const stat of shown?.fields ?? []) out[stat.path] = stat;
    return out;
  }, [shown]);
  const common = React.useMemo(() => (catalog?.common ?? []).filter((p) => !selected.includes(p)), [catalog, selected]);
  const needle = find.trim().toLowerCase();
  const other = React.useMemo<CatalogRow[]>(() => {
    const skip = new Set([...selected, ...common]);
    return [...families.entries()]
      .filter(([path]) => !skip.has(path) && (!needle || path.toLowerCase().includes(needle)))
      .map(([path, family]) => ({ path, family }));
  }, [families, selected, common, needle]);
  const otherShown = other.slice(0, otherCount);
  const otherKey = otherShown.map((r) => r.path).join('\u0000');

  // A new run resets what was read for it.
  const baseKey = base ? `${base.q}\u0000${base.from}\u0000${base.to}\u0000${base.now_ms}` : '';
  React.useEffect(() => {
    setTop(null);
  }, [baseKey]);

  // Presence of the Other fields shown (lane `fields-other`), per batch.
  React.useEffect(() => {
    if (!base || !otherKey) return undefined;
    const paths = otherKey.split('\u0000').filter((p) => otherStats[p]?.base !== baseKey).slice(0, 40);
    if (!paths.length) return undefined;
    const controller = new AbortController();
    readFields({ ...base, lane: 'fields-other', paths, top: [] }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setOtherStats((prev) => {
          const next = { ...prev };
          for (const stat of res.fields ?? []) next[stat.path] = { base: baseKey, stat };
          return next;
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
    // `otherStats` is read to skip paths already counted; it is not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey, otherKey, readFields]);

  // Top values on open (lane `fields-top`).
  React.useEffect(() => {
    if (!base || !open) return undefined;
    const controller = new AbortController();
    setTop({ path: open, stat: null, error: null });
    readFields({ ...base, lane: 'fields-top', paths: [open], top: [open] }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTop({ path: open, stat: (res.fields ?? []).find((f) => f.path === open) ?? null, error: null });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        setTop({ path: open, stat: null, error: errorMessage(error, 'The top values could not be read.') });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey, open, readFields]);

  const statOf = (path: string): LogFieldStat | undefined => shownStats[path] ?? otherStats[path]?.stat;
  // Nothing matched: every field is empty in these events.
  const noEvents = Boolean(total && total.relation !== 'gte' && (total.count ?? 0) === 0);
  // `pending`: a field whose presence is not counted yet. A Common field keeps its row
  // while it is counted (the short list most events share, so the list does not jump when
  // the counts land); an Other field waits and its section says it is counting.
  const visible = (path: string, pending: 'show' | 'wait' = 'wait') => {
    if (needle && !path.toLowerCase().includes(needle)) return false;
    if (!hideEmpty || selected.includes(path)) return true;
    if (noEvents) return false;
    const stat = statOf(path);
    if (stat === undefined) return pending === 'show';
    return (stat.present ?? 0) > 0;
  };
  const counting = (paths: readonly string[]) =>
    hideEmpty && !noEvents && Boolean(base) && paths.some((p) => (!needle || p.toLowerCase().includes(needle)) && !statOf(p) && !selected.includes(p));

  const row = (path: string) => {
    const stat = statOf(path);
    const family = families.get(path) ?? stat?.family ?? 'other';
    const glyph = familyGlyph(family);
    const isOpen = open === path;
    const isSelected = selected.includes(path);
    const present = stat?.present ?? 0;
    const whole = total?.count ?? 0;
    const pct = stat ? percentText(present, whole) : '';
    return (
      <li key={path} className="min-w-0" data-field-path={path}>
        {/* One fixed-height row: the type, the path (cut from the start) and the share on
            one line, the presence bar under it, so loading never moves a row. */}
        <div className="relative flex h-9 min-w-0 items-center gap-1.5 rounded-sm px-1 pb-1 hover:bg-hover">
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setOpen(isOpen ? null : path)}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className={cn('size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} aria-hidden />
            <span className="inline-flex w-5 shrink-0 justify-center font-mono text-2xs text-muted-foreground" title={glyph.word}>
              {glyph.glyph}
              <span className="sr-only">{`, ${glyph.word}`}</span>
            </span>
            <span className="min-w-0 truncate font-mono text-xs text-foreground" title={path}>
              {cutFromStart(path, 24)}
            </span>
          </button>
          {stat ? (
            <ExplainTrigger explanation={explainPresence(stat, total)} className="shrink-0 whitespace-nowrap text-right text-2xs tabular-nums text-muted-foreground">
              <span data-field-share="">{pct}</span>
            </ExplainTrigger>
          ) : null}
          <span className="absolute bottom-0.5 left-7 right-1 h-0.5 overflow-hidden rounded-full bg-border/60" aria-hidden>
            <span
              className="block h-full bg-chart-1 motion-safe:transition-[width]"
              style={{ width: stat && whole ? `${Math.min(100, (present / whole) * 100)}%` : '0%' }}
            />
          </span>
        </div>
        {isOpen ? (
          <div className="ml-6 space-y-1.5 border-l border-border py-1.5 pl-2 text-xs" data-testid="field-top-values">
            {top?.path === path && top.stat === null && !top.error ? <p className="h-5 text-muted-foreground">Reading the top values</p> : null}
            {top?.path === path && top.error ? <p className="text-critical-text">{top.error}</p> : null}
            {top?.path === path && top.stat ? (
              <>
                <ul className="space-y-0.5" aria-label={`Top values of ${path}`}>
                  {(top.stat.top ?? []).map((item, i) => {
                    const value = String((item as { value?: unknown }).value ?? '');
                    const count = Number((item as { count?: unknown }).count ?? 0);
                    const forText = conditionText(path, value, 'for');
                    return (
                      <li key={`${value}-${i}`} className="group flex h-6 min-w-0 items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate font-mono" title={value}>
                          {value}
                        </span>
                        <ExplainTrigger explanation={explainTopValue(top.stat as LogFieldStat, value, count)} className="shrink-0 tabular-nums text-muted-foreground">
                          {`${count.toLocaleString('en-US')} · ${percentText(count, top.stat?.present ?? 0)}`}
                        </ExplainTrigger>
                        <button
                          type="button"
                          aria-label={`Filter for ${value}`}
                          title={forText ? `Filter for ${value}` : REFUSED_VALUE_TEXT}
                          disabled={!forText}
                          onClick={() => onFilter(path, value, 'for')}
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                        >
                          <PlusCircle className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label={`Filter out ${value}`}
                          title={forText ? `Filter out ${value}` : REFUSED_VALUE_TEXT}
                          disabled={!forText}
                          onClick={() => onFilter(path, value, 'out')}
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                        >
                          <MinusCircle className="size-3.5" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                  {!(top.stat.top ?? []).length ? <li className="text-muted-foreground">No values to list.</li> : null}
                </ul>
                {typeof top.stat.distinct === 'number' ? (
                  <p className="text-muted-foreground">
                    <ExplainTrigger explanation={explainDistinct(top.stat)}>{`About ${top.stat.distinct.toLocaleString('en-US')} different values`}</ExplainTrigger>
                  </p>
                ) : null}
                <p className="text-muted-foreground">{BASIS_WORDS[top.stat.basis ?? 'exact'] ?? ''}</p>
              </>
            ) : null}
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => (isSelected ? onRemoveColumn(path) : onAddColumn(path))}
              >
                {isSelected ? 'Remove column' : 'Add as column'}
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onExists(path)}>
                Show events that have this field
              </Button>
            </div>
          </div>
        ) : null}
      </li>
    );
  };

  const selectedRows = selected.filter((p) => visible(p));
  const commonRows = common.filter((p) => visible(p, 'show'));
  const otherRows = otherShown.map((r) => r.path).filter((p) => visible(p));

  return (
    <nav aria-label="Fields" className="flex min-h-0 min-w-0 flex-col gap-2" data-testid="logs-field-sidebar">
      {heading ? <h2 className="text-sm font-medium text-foreground">Fields</h2> : null}
      <Input
        type="search"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Find a field"
        aria-label="Find a field"
        className="h-8 text-sm"
      />
      <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        Hide empty fields
        <Switch checked={hideEmpty} onCheckedChange={setHideEmpty} aria-label="Hide empty fields" />
      </label>
      {catalogFailed ? <p className="text-xs text-muted-foreground">Field names could not be loaded.</p> : null}
      {selectedRows.length ? (
        <section aria-label="Selected">
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">Selected</h3>
          <ul className="space-y-0.5">{selectedRows.map(row)}</ul>
        </section>
      ) : null}
      {noEvents && hideEmpty ? (
        <p className="text-xs text-muted-foreground" data-testid="logs-fields-none">
          No event matches, so every field is empty. Turn off Hide empty fields to list them.
        </p>
      ) : null}
      {/* Until the field names land, the lists wait as one line: a list drawn empty and then
          filled would push Other fields far down in the same frame as the first answer. */}
      {!catalog && !catalogFailed ? (
        <FieldsLoading />
      ) : (
        <>
          <section aria-label="Common fields">
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Common fields</h3>
            <ul className="space-y-0.5">{commonRows.map(row)}</ul>
            {!commonRows.length && !(noEvents && hideEmpty) ? (
              <p className="text-xs text-muted-foreground">No common field matches.</p>
            ) : null}
          </section>
          <section aria-label="Other fields">
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Other fields</h3>
            <ul className="space-y-0.5">{otherRows.map(row)}</ul>
            {counting(otherShown.map((r) => r.path)) ? (
              <p className="text-xs text-muted-foreground" data-testid="logs-fields-counting">
                Counting the fields
              </p>
            ) : null}
            {other.length > otherCount && !(noEvents && hideEmpty) ? (
              <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => setOtherCount((n) => n + OTHER_BATCH)}>
                Show 40 more
              </Button>
            ) : null}
          </section>
        </>
      )}
    </nav>
  );
}

export default FieldSidebar;
