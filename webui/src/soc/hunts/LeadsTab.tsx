/**
 * The Leads tab (Round 20, HUNT SPEC 6.2, 6.6): the leads of the last 14 reviewed dates by
 * default (the shared range picker, at most 31 days at once), read from the lead day documents
 * (`GET /api/hunts/leads`), never the reports. Columns: reviewed date, entity, methods, score,
 * New or Seen before, state (Open, Useful, Benign, Not enough information, Promoted to case
 * {n}, Suppressed until {date}) and the review sample mark. Filters: method, state, grade, new.
 *
 * Keyboard (the table is one tab stop, the `EventTable` roving model): Up and Down (or j and k)
 * move between rows, Home and End to the ends, Space selects, Enter opens the lead sheet. The
 * grading keys 1, 2 and 3 (Useful, Benign, Not enough information) work only while focus is in
 * the table (WCAG 2.1.4) and grade the selected rows, or the current one; the result is
 * announced ("Graded 3 leads Useful."). The same grades are buttons in the selection bar.
 *
 * Below the table, the active suppressions with Remove (at the manage floor). On a phone the
 * table is a list of rows that open the sheet.
 */
import * as React from "react";
import { Keyboard } from "lucide-react";
import { toast } from "sonner";

import {
  getHuntReport,
  gradeHuntLead,
  listHuntLeads,
  listHuntSuppressions,
  removeHuntSuppression,
} from "@/lib/api-hunts";
import { cn } from "@/lib/cn";
import { toZonedParts } from "@/lib/time";
import type {
  HuntGrade,
  HuntLead,
  HuntLeadRow,
  HuntLeadState,
  HuntReport,
  HuntSuppression,
} from "@/lib/types-hunts";
import { PANEL_PADDING_X, Panel } from "@/design-system";
import { useTableDensity, useTimeFormat } from "@/soc/appearance";
import { DelayedLoadingState } from "@/soc/components/DelayedLoadingState";
import { EmptyState } from "@/soc/components/EmptyState";
import { LoadError } from "@/soc/components/LoadError";
import {
  TimeRangePicker,
  type TimeRange,
} from "@/soc/components/TimeRangePicker";
import { usePermission } from "@/soc/pages/PageAccess";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/select";
import { SheetDescription, SheetTitle } from "@/ui/sheet";
import { SideSheet, SideSheetContent } from "@/ui/side-sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/ui/table";

import type { LeadPatch } from "./LeadActions";
import { useLeadGrants } from "./LeadActions";
import { LeadBody, type LeadContext } from "./LeadCard";
import {
  EntityPair,
  Mark,
  MethodBadges,
  entityWords,
  writeErrorText,
} from "./parts";
import {
  DEMO_DISABLED_REASON,
  FAMILY_WORDS,
  GRADE_KEYS,
  GRADE_WORDS,
  LEAD_STATE_FILTER_WORDS,
  METHOD_WORDS,
  leadStateText,
  leadStateTone,
  plural,
  reviewDay,
  shortWeekday,
  weekdayDay,
} from "./text";
import type { HuntLeadFrame } from "./useHunts";
import { LoadingGlyph, LoadingState } from '@/design-system/loading';

/** The ranges the Leads tab offers (the server reads at most 31 days at once). */
export const LEAD_RANGES: readonly TimeRange[] = [
  { from: "now-7d", to: "now", label: "Last 7 days" },
  { from: "now-14d", to: "now", label: "Last 14 days" },
  { from: "now-31d", to: "now", label: "Last 31 days" },
];
export const DEFAULT_LEAD_RANGE = LEAD_RANGES[1];
const MAX_DAYS = 31;

/** The reviewed dates a picked range covers, at most 31 days (`clamped` when it was cut). */
export function leadsWindow(
  range: TimeRange,
  zone: "local" | "utc",
  now = Date.now(),
): { from: string; to: string; clamped: boolean } {
  const day = (ms: number) => toZonedParts(ms, zone).date;
  const rel = /^now-(\d{1,4})d$/.exec(range.from);
  let toMs = now;
  let fromMs: number;
  if (rel) {
    fromMs = now - (Number(rel[1]) - 1) * 86_400_000;
  } else {
    const a = Date.parse(range.from);
    const b = Date.parse(range.to);
    fromMs = Number.isFinite(a) ? a : now - 13 * 86_400_000;
    toMs = Number.isFinite(b) ? b - 1 : now;
  }
  let clamped = false;
  if (toMs - fromMs > (MAX_DAYS - 1) * 86_400_000) {
    fromMs = toMs - (MAX_DAYS - 1) * 86_400_000;
    clamped = true;
  }
  return { from: day(fromMs), to: day(toMs), clamped };
}

type NewFilter = "all" | "new" | "seen";
const ALL = "__all__";

export interface LeadsTabProps {
  demo: boolean;
  phone: boolean;
  /**
   * The zone the reviewed dates are in (the newest report's, else the schedule's), named in
   * the Reviewed column's head and above the phone list, as the Reports tab names it (CX-12).
   */
  zone: string;
  canReadSources: boolean;
  suppressionDays?: number;
  library?: Record<string, string>;
  leadFrame: HuntLeadFrame | null;
  /** `lead=` of the address: the lead key whose sheet opens once the rows load. */
  leadKey?: string;
  /** `run=` of the address: picks that run's lead when the key is on several days. */
  runId?: string;
  /** The open sheet's lead (its run and key), or null when it closes: the page writes the address. */
  onOpenLead?: (lead: { runId: string; leadKey: string } | null) => void;
}

/** A lead id is `{run_id}.{lead_key}`. */
export function leadKeyOf(leadId: string): string {
  return leadId.slice(leadId.lastIndexOf(".") + 1);
}

function patchRow(
  row: HuntLeadRow,
  patch: LeadPatch | HuntLeadFrame,
): HuntLeadRow {
  if (row.lead_id !== patch.lead_id) return row;
  return {
    ...row,
    ...(patch.state ? { state: patch.state } : {}),
    ...(patch.grade !== undefined ? { grade: patch.grade } : {}),
    ...(patch.case_id !== undefined ? { case_id: patch.case_id } : {}),
    ...("case_number" in patch && patch.case_number !== undefined
      ? { case_number: patch.case_number }
      : {}),
    ...("suppressed_until" in patch && patch.suppressed_until !== undefined
      ? { suppressed_until: patch.suppressed_until }
      : {}),
  };
}

export function LeadsTab({
  demo,
  phone,
  zone,
  canReadSources,
  suppressionDays,
  library,
  leadFrame,
  leadKey,
  runId,
  onOpenLead,
}: LeadsTabProps) {
  const t = useTimeFormat();
  const density = useTableDensity();
  const grants = useLeadGrants();
  const [range, setRange] = React.useState<TimeRange>(DEFAULT_LEAD_RANGE);
  const window = React.useMemo(
    () => leadsWindow(range, t.zone),
    [range, t.zone],
  );
  const [stateFilter, setStateFilter] = React.useState<
    HuntLeadState | typeof ALL
  >(ALL);
  const [methodFilter, setMethodFilter] = React.useState<string>(ALL);
  const [gradeFilter, setGradeFilter] = React.useState<HuntGrade | typeof ALL>(
    ALL,
  );
  const [newFilter, setNewFilter] = React.useState<NewFilter>("all");
  const [rows, setRows] = React.useState<HuntLeadRow[] | null>(null);
  const [next, setNext] = React.useState<string | null>(null);
  const [more, setMore] = React.useState(0);
  const [error, setError] = React.useState<unknown>(null);
  const [nonce, setNonce] = React.useState(0);
  const [loadingMore, setLoadingMore] = React.useState(false);
  // The Suppressions panel waits for the first leads answer (Round 21, UIG2 11.3), then stays
  // through every later read: a filter change empties `rows` while it reads again.
  const [leadsSettled, setLeadsSettled] = React.useState(false);
  if (!leadsSettled && (rows || error)) setLeadsSettled(true);

  React.useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError(null);
    listHuntLeads(
      {
        from: window.from,
        to: window.to,
        state: stateFilter === ALL ? undefined : stateFilter,
        limit: 200,
      },
      controller.signal,
    ).then(
      (page) => {
        if (controller.signal.aborted) return;
        setRows(page.items ?? []);
        setNext(page.next ?? null);
        setMore(page.more_in_reports ?? 0);
      },
      (e: unknown) => {
        if (!controller.signal.aborted) setError(e);
      },
    );
    return () => controller.abort();
  }, [window.from, window.to, stateFilter, nonce]);

  React.useEffect(() => {
    if (leadFrame)
      setRows((r) => (r ? r.map((row) => patchRow(row, leadFrame)) : r));
  }, [leadFrame]);

  const loadMore = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const page = await listHuntLeads({
        from: window.from,
        to: window.to,
        state: stateFilter === ALL ? undefined : stateFilter,
        limit: 200,
        cursor: next,
      });
      setRows((r) => [...(r ?? []), ...(page.items ?? [])]);
      setNext(page.next ?? null);
    } catch {
      toast.error("More leads could not be read.");
    } finally {
      setLoadingMore(false);
    }
  };

  const methods = React.useMemo(
    () =>
      Array.from(new Set((rows ?? []).flatMap((r) => r.methods ?? []))).sort(),
    [rows],
  );
  const shown = React.useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (methodFilter === ALL || (r.methods ?? []).includes(methodFilter)) &&
          (gradeFilter === ALL || r.grade === gradeFilter) &&
          (newFilter === "all" || (newFilter === "new" ? r.new : !r.new)),
      ),
    [rows, methodFilter, gradeFilter, newFilter],
  );

  // The sheet: a row's full lead, read from its report (kept per run).
  const reportCache = React.useRef(new Map<string, HuntReport>());
  const [openId, setOpenIdState] = React.useState<string | null>(null);
  // Opening and closing a sheet writes `lead=` (and its `run=`) to the address, so a link opens
  // the same lead; a key from the address opens its sheet once the rows hold it.
  const setOpenId = React.useCallback(
    (id: string | null) => {
      setOpenIdState(id);
      const row = id ? (rows ?? []).find((r) => r.lead_id === id) : null;
      onOpenLead?.(row ? { runId: row.run_id, leadKey: leadKeyOf(row.lead_id) } : null);
    },
    [rows, onOpenLead],
  );
  const openedFromAddress = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!leadKey || !rows || openedFromAddress.current === `${runId ?? ""}|${leadKey}`) return;
    const match =
      (runId ? rows.find((r) => r.lead_id === `${runId}.${leadKey}`) : undefined) ??
      rows.find((r) => leadKeyOf(r.lead_id) === leadKey);
    if (!match) return;
    openedFromAddress.current = `${runId ?? ""}|${leadKey}`;
    setOpenIdState(match.lead_id);
  }, [leadKey, runId, rows]);
  const openRow =
    shown.find((r) => r.lead_id === openId) ??
    (rows ?? []).find((r) => r.lead_id === openId) ??
    null;

  const onLead = (patch: LeadPatch) =>
    setRows((r) => (r ? r.map((row) => patchRow(row, patch)) : r));

  const controls = (
    <div
      className="flex flex-wrap items-center gap-2"
      data-testid="hunt-leads-filters"
    >
      <TimeRangePicker
        chrome="command"
        presets={LEAD_RANGES}
        custom="days"
        value={range}
        onChange={setRange}
      />
      <FilterSelect
        label="State"
        value={stateFilter}
        onChange={(v) => setStateFilter(v as HuntLeadState | typeof ALL)}
        options={[
          [ALL, "Any state"],
          ...(Object.entries(LEAD_STATE_FILTER_WORDS) as [string, string][]),
        ]}
      />
      <FilterSelect
        label="Grade"
        value={gradeFilter}
        onChange={(v) => setGradeFilter(v as HuntGrade | typeof ALL)}
        options={[
          [ALL, "Any grade"],
          ...(Object.entries(GRADE_WORDS) as [string, string][]),
        ]}
      />
      <FilterSelect
        label="Method"
        value={methodFilter}
        onChange={setMethodFilter}
        options={[
          [ALL, "Any method"],
          ...methods.map(
            (m) =>
              [m, METHOD_WORDS[m] ?? library?.[m] ?? m] as [string, string],
          ),
        ]}
      />
      <FilterSelect
        label="New"
        value={newFilter}
        onChange={(v) => setNewFilter(v as NewFilter)}
        options={[
          ["all", "New or seen before"],
          ["new", "New"],
          ["seen", "Seen before"],
        ]}
      />
    </div>
  );

  let body: React.ReactNode;
  if (error) {
    body = (
      <LoadError
        error={error}
        title="The leads could not be loaded."
        fallback={writeErrorText(error, "Try again.")}
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  } else if (!rows) {
    body = (
      <div className="min-h-[18rem]">
        <DelayedLoadingState
          label="Loading the leads"
          layout="panel"
          shape="panel"
        />
      </div>
    );
  } else if (!shown.length) {
    body = (
      <EmptyState
        state={rows.length ? "no-results" : "no-data"}
        title={
          rows.length
            ? "No lead matches these filters"
            : "No leads in these days"
        }
        description={
          rows.length
            ? undefined
            : "Leads appear here after the review has run."
        }
      />
    );
  } else if (phone) {
    body = (
      // A panel (Round 21 UIG2-D14); the rows' dates are reviewed dates in the review's zone,
      // named once in its caption (CX-12).
      <Panel
        title="Leads"
        count={shown.length}
        padding="none"
        caption={<span data-testid="hunt-leads-zone">{`reviewed dates in ${zone}`}</span>}
      >
        <ul
          className="divide-y divide-border/70 border-t border-border/70"
          aria-label="Leads"
          data-testid="hunt-leads-phone"
        >
          {shown.map((row) => (
            <li key={row.lead_id}>
              <button
                type="button"
                className={cn(
                  "flex w-full min-w-0 flex-col gap-1 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  PANEL_PADDING_X,
                )}
                onClick={() => setOpenId(row.lead_id)}
                aria-label={`Open the lead on ${entityWords(row.entity, row.pair)}`}
              >
                <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{`${shortWeekday(row.reviewed_date)} ${reviewDay(row.reviewed_date)}`}</span>
                  <span className="tabular-nums">
                    Score {row.score_total ?? 0}
                  </span>
                </span>
                <EntityPair entity={row.entity} pair={row.pair} />
                <span className="flex flex-wrap items-center gap-2">
                  <MethodBadges methods={row.methods} library={library} />
                  <Mark
                    tone={leadStateTone(row.state, row.grade)}
                    className="text-xs"
                  >
                    {leadStateText(row, (v) => t.day(v))}
                  </Mark>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>
    );
  } else {
    body = (
      <LeadsTable
        rows={shown}
        zone={zone}
        density={density}
        demo={demo}
        canGrade={grants.grade}
        library={library}
        day={(v) => t.day(v)}
        onOpen={(row) => setOpenId(row.lead_id)}
        onGraded={(ids, grade, updated) =>
          setRows((r) =>
            r
              ? r.map((row) =>
                  ids.includes(row.lead_id)
                    ? (updated[row.lead_id] ?? {
                        ...row,
                        grade,
                        state: "graded",
                      })
                    : row,
                )
              : r,
          )
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {controls}
      {window.clamped ? (
        <p className="text-sm text-muted-foreground">
          The Leads tab reads at most 31 days at once; it shows the last 31 of
          the range.
        </p>
      ) : null}
      {body}
      {rows && more > 0 ? (
        <p
          className="text-sm text-muted-foreground"
          data-testid="hunt-leads-more"
        >
          {`${plural(more, "more lead")} in these days' reports.`}
        </p>
      ) : null}
      {next ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadMore()}
          disabled={loadingMore}
          aria-busy={loadingMore || undefined}
        >
          {loadingMore ? <LoadingGlyph size="xs" /> : null}
          Load more
        </Button>
      ) : null}
      {/* Below the leads once they have first settled (Round 21, UIG2 11.3): drawn under the
          loading frame, the panel was pushed down when the taller table arrived, a 0.08
          first-load shift. */}
      {leadsSettled ? <Suppressions demo={demo} canManage={grants.suppress} /> : null}
      <LeadSheet
        row={openRow}
        cache={reportCache.current}
        demo={demo}
        phone={phone}
        canReadSources={canReadSources}
        suppressionDays={suppressionDays}
        library={library}
        onChanged={onLead}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className="h-8 w-auto min-w-[9rem] text-sm"
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/* --------------------------------------------------------------- the table -- */

interface LeadsTableProps {
  rows: HuntLeadRow[];
  /** The zone the reviewed dates are in, named in the Reviewed column's head. */
  zone: string;
  density: "default" | "compact";
  demo: boolean;
  canGrade: boolean;
  library?: Record<string, string>;
  day: (v: string) => string;
  onOpen: (row: HuntLeadRow) => void;
  onGraded: (
    ids: string[],
    grade: HuntGrade,
    updated: Record<string, HuntLeadRow>,
  ) => void;
}

/** "Graded 3 leads Useful." */
export function gradedAnnouncement(n: number, grade: HuntGrade): string {
  return `Graded ${plural(n, "lead")} ${GRADE_WORDS[grade]}.`;
}

export function LeadsTable({
  rows,
  zone,
  density,
  demo,
  canGrade,
  library,
  day,
  onOpen,
  onGraded,
}: LeadsTableProps) {
  const [active, setActive] = React.useState(0);
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [announce, setAnnounce] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const rowRefs = React.useRef<(HTMLTableRowElement | null)[]>([]);
  const activeIndex = Math.min(active, Math.max(0, rows.length - 1));
  const gradingOn = canGrade && !demo;

  React.useEffect(() => {
    // Rows that left (a filter) leave the selection.
    setSelected((prev) => {
      const ids = new Set(rows.map((r) => r.lead_id));
      const kept = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return kept.size === prev.size ? prev : kept;
    });
  }, [rows]);

  const focusRow = (i: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, i));
    setActive(n);
    rowRefs.current[n]?.focus();
  };
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const grade = async (g: HuntGrade, targets: HuntLeadRow[]) => {
    if (!gradingOn || !targets.length || busy) return;
    setBusy(true);
    const ids: string[] = [];
    const updated: Record<string, HuntLeadRow> = {};
    let failed: unknown = null;
    for (const row of targets) {
      try {
        updated[row.lead_id] = await gradeHuntLead(row.lead_id, g);
        ids.push(row.lead_id);
      } catch (e) {
        failed = e;
      }
    }
    setBusy(false);
    if (ids.length) {
      onGraded(ids, g, updated);
      setAnnounce(gradedAnnouncement(ids.length, g));
    }
    if (failed)
      toast.error(writeErrorText(failed, "Some grades could not be saved."));
  };

  const targets = () => {
    const sel = rows.filter((r) => selected.has(r.lead_id));
    return sel.length ? sel : rows[activeIndex] ? [rows[activeIndex]] : [];
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const row = rows[activeIndex];
    switch (e.key) {
      case "ArrowDown":
      case "j":
        e.preventDefault();
        focusRow(activeIndex + 1);
        return;
      case "ArrowUp":
      case "k":
        e.preventDefault();
        focusRow(activeIndex - 1);
        return;
      case "Home":
        e.preventDefault();
        focusRow(0);
        return;
      case "End":
        e.preventDefault();
        focusRow(rows.length - 1);
        return;
      case " ":
        if (row && (e.target as HTMLElement).tagName === "TR") {
          e.preventDefault();
          toggle(row.lead_id);
        }
        return;
      case "Enter":
        if (row && (e.target as HTMLElement).tagName === "TR") {
          e.preventDefault();
          onOpen(row);
        }
        return;
      default:
        if (GRADE_KEYS[e.key] && gradingOn) {
          e.preventDefault();
          void grade(GRADE_KEYS[e.key], targets());
        } else if (GRADE_KEYS[e.key] && canGrade && demo) {
          // In Demo mode a grade key says why nothing changed, as the disabled buttons do.
          e.preventDefault();
          setAnnounce(DEMO_DISABLED_REASON);
        }
    }
  };

  const allSelected =
    rows.length > 0 && rows.every((r) => selected.has(r.lead_id));
  const rowHeight = density === "compact" ? "h-9" : "h-11";
  // The title row of the Leads panel (Round 21 UIG2-D14): the selection controls only while
  // something is selected, then Shortcuts. Every control is 32px tall, so selecting a lead
  // shifts nothing below it; the panel counts the rows, so no "{n} leads" repeats it.
  const titleActions = (
    <>
      {selected.size ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="hunt-leads-selection">
          <span className="font-medium">{`${selected.size} selected`}</span>
          {canGrade
            ? (Object.keys(GRADE_WORDS) as HuntGrade[]).map((g) => (
                <Button
                  key={g}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!gradingOn || busy}
                  onClick={() =>
                    void grade(
                      g,
                      rows.filter((r) => selected.has(r.lead_id)),
                    )
                  }
                >
                  {GRADE_WORDS[g]}
                </Button>
              ))
            : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </Button>
        </div>
      ) : null}
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" size="sm" variant="ghost" className="gap-1.5" data-testid="hunt-leads-shortcuts">
            <Keyboard aria-hidden />
            Shortcuts
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 text-sm" aria-label="Shortcuts">
          <ul className="space-y-1" data-testid="hunt-leads-keys">
            <li>Up and Down, or j and k: move between leads</li>
            <li>Space: select a lead</li>
            <li>Enter: open the lead</li>
            {canGrade ? (
              <li>
                1, 2, 3 in the table: grade Useful, Benign, Not enough
                information
              </li>
            ) : null}
          </ul>
        </PopoverContent>
      </Popover>
    </>
  );
  return (
    <div className="space-y-2">
      <Panel title="Leads" count={rows.length} padding="none" actions={titleActions} data-testid="hunt-leads-panel">
        <Table
          className="table-fixed text-sm"
          aria-label="Leads"
          aria-rowcount={rows.length + 1}
        >
          <colgroup>
            <col className="w-10" />
            {/* Wide enough for "Reviewed (UTC)" on one line; a longer zone wraps (CX-12). */}
            <col className="w-[8.5rem]" />
            <col />
            <col className="w-[11rem]" />
            <col className="w-16" />
            <col className="w-[7.5rem]" />
            <col className="w-[13rem]" />
            {/* Wide enough for the Sample badge inside the cell's padding (Round 21 UIG2). */}
            <col className="w-24" data-col="sample" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead>
                <Checkbox
                  aria-label="Select every lead shown"
                  checked={allSelected}
                  onCheckedChange={(v) =>
                    setSelected(
                      v === true
                        ? new Set(rows.map((r) => r.lead_id))
                        : new Set(),
                    )
                  }
                />
              </TableHead>
              {/* The reviewed dates are calendar days in the review's zone (CX-12). */}
              <TableHead className="leading-4 [overflow-wrap:anywhere]">{`Reviewed (${zone})`}</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead>Methods</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead>New</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Sample</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody onKeyDown={onKeyDown} data-testid="hunt-leads-table">
            {rows.map((row, i) => {
              const isActive = i === activeIndex;
              const isSelected = selected.has(row.lead_id);
              return (
                <TableRow
                  key={row.lead_id}
                  ref={(el) => {
                    rowRefs.current[i] = el;
                  }}
                  tabIndex={isActive ? 0 : -1}
                  aria-rowindex={i + 2}
                  aria-selected={isSelected}
                  aria-label={`${entityWords(row.entity, row.pair)}, ${reviewDay(row.reviewed_date)}, score ${row.score_total ?? 0}, ${leadStateText(row, day)}`}
                  data-state={isSelected ? "selected" : undefined}
                  data-testid="hunt-lead-row"
                  onFocus={() => setActive(i)}
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest(
                        'button,[role="checkbox"]',
                      )
                    )
                      return;
                    setActive(i);
                    onOpen(row);
                  }}
                  className={cn(
                    rowHeight,
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isSelected && "bg-muted/60",
                  )}
                >
                  <TableCell>
                    <Checkbox
                      tabIndex={-1}
                      aria-label={`Select the lead on ${entityWords(row.entity, row.pair)}`}
                      checked={isSelected}
                      onCheckedChange={() => toggle(row.lead_id)}
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{`${shortWeekday(row.reviewed_date)} ${reviewDay(row.reviewed_date).replace(/ \d{4}$/, "")}`}</TableCell>
                  <TableCell className="truncate">
                    <EntityPair entity={row.entity} pair={row.pair} />
                  </TableCell>
                  <TableCell className="overflow-hidden">
                    <MethodBadges methods={row.methods} library={library} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.score_total ?? 0}
                  </TableCell>
                  <TableCell>{row.new ? "New" : "Seen before"}</TableCell>
                  <TableCell className="truncate">
                    <Mark tone={leadStateTone(row.state, row.grade)}>
                      {leadStateText(row, day)}
                    </Mark>
                  </TableCell>
                  <TableCell>
                    {row.review_sample ? (
                      <Badge variant="secondary" size="sm">
                        Sample
                      </Badge>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Panel>
      <p className="sr-only" aria-live="polite" data-testid="hunt-leads-live">
        {announce}
      </p>
    </div>
  );
}

/* --------------------------------------------------------------- the sheet -- */

function LeadSheet({
  row,
  cache,
  demo,
  phone,
  canReadSources,
  suppressionDays,
  library,
  onChanged,
  onClose,
}: {
  row: HuntLeadRow | null;
  cache: Map<string, HuntReport>;
  demo: boolean;
  phone: boolean;
  canReadSources: boolean;
  suppressionDays?: number;
  library?: Record<string, string>;
  onChanged: (patch: LeadPatch) => void;
  onClose: () => void;
}) {
  const [report, setReport] = React.useState<HuntReport | null>(null);
  const [error, setError] = React.useState(false);
  const runId = row?.run_id;
  React.useEffect(() => {
    if (!runId) return undefined;
    const hit = cache.get(runId);
    if (hit) {
      setReport(hit);
      return undefined;
    }
    const controller = new AbortController();
    setReport(null);
    setError(false);
    getHuntReport(runId, controller.signal).then(
      (r) => {
        if (controller.signal.aborted) return;
        cache.set(runId, r);
        setReport(r);
      },
      () => {
        if (!controller.signal.aborted) setError(true);
      },
    );
    return () => controller.abort();
  }, [runId, cache]);

  const lead: HuntLead | null = React.useMemo(() => {
    if (!row || !report) return null;
    const found = (report.leads ?? []).find((l) => l.lead_id === row.lead_id);
    if (!found) return null;
    // The row is the lead's current state (grades and promotions after the report).
    return {
      ...found,
      state: row.state,
      grade: row.grade,
      case_id: row.case_id,
      case_number: row.case_number,
      suppressed_until: row.suppressed_until,
    };
  }, [row, report]);

  const ctx: LeadContext | null = report
    ? {
        runId: report.run_id,
        window: report.window,
        names: Object.fromEntries(
          (report.sources ?? []).map((s) => [
            s.source_id,
            s.name || s.source_id,
          ]),
        ),
        library,
        ringSources: new Set(
          (report.sources ?? [])
            .filter((s) => s.mode === "ring")
            .map((s) => s.source_id),
        ),
        canReadSources,
        demo,
        suppressionDays,
        phone,
        demoReason: true,
      }
    : null;

  return (
    <SideSheet
      kind="task"
      open={Boolean(row)}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
    >
      <SideSheetContent
        width="lg"
        className="gap-0 overflow-y-auto p-0"
        data-testid="hunt-lead-sheet"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="min-w-0 space-y-1 pr-10">
            <SheetTitle className="break-words text-lg">
              {row ? `Lead on ${entityWords(row.entity, row.pair)}` : "Lead"}
            </SheetTitle>
            <SheetDescription>
              {row
                ? `From the review of ${weekdayDay(row.reviewed_date)}${report?.zone ? ` (${report.zone})` : ""}.`
                : ""}
            </SheetDescription>
          </div>
          <div>
            {error ? (
              <EmptyState
                state="error"
                title="This lead's report could not be read."
                compact
              />
            ) : !lead || !ctx ? (
              report ? (
                <EmptyState
                  state="no-data"
                  title="This lead is no longer kept"
                  description="Leads are kept with their report for 90 days."
                  compact
                />
              ) : (
                <DelayedLoadingState
                  label="Loading the lead"
                  layout="panel"
                  shape="panel"
                />
              )
            ) : (
              <LeadBody
                lead={lead}
                ctx={ctx}
                headingLevel={3}
                onChanged={(patch) => {
                  onChanged(patch);
                  cache.delete(ctx.runId);
                }}
              />
            )}
          </div>
        </div>
      </SideSheetContent>
    </SideSheet>
  );
}

/* ------------------------------------------------------------ suppressions -- */

function Suppressions({
  demo,
  canManage,
}: {
  demo: boolean;
  canManage: boolean;
}) {
  const t = useTimeFormat();
  const can = usePermission();
  const [items, setItems] = React.useState<HuntSuppression[] | null>(null);
  const [limit, setLimit] = React.useState(500);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    if (!can("hunts", "read")) return undefined;
    const controller = new AbortController();
    listHuntSuppressions(controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setItems(page.items ?? []);
        setLimit(page.limit ?? 500);
      },
      () => {
        if (!controller.signal.aborted) setItems([]);
      },
    );
    return () => controller.abort();
  }, [nonce, can]);
  const remove = async (id: string) => {
    setBusy(id);
    try {
      await removeHuntSuppression(id);
      setNonce((n) => n + 1);
      toast.success("The suppression was removed. The lead reads open again.");
    } catch (e) {
      toast.error(writeErrorText(e, "The suppression could not be removed."));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      title="Suppressions"
      count={items?.length ?? undefined}
      caption={`at most ${limit}`}
      padding="none"
      data-testid="hunt-suppressions"
    >
      {!items ? (
        <LoadingState layout="inline" label="Loading the suppressions" className="px-4 pb-4" />
      ) : !items.length ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">
          No lead is hidden. Mark benign on a lead hides it from later reports
          for a while.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
            >
              <span className="min-w-0 space-y-0.5">
                <span className="block break-all font-mono text-foreground">
                  {s.label || s.lead_key}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {`${FAMILY_WORDS[s.method] ?? s.method}, until ${t.day(s.expires_at)}${s.created_by ? `, by ${s.created_by}` : ""}${s.reason ? `: ${s.reason}` : ""}`}
                </span>
              </span>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={demo || busy !== null}
                  onClick={() => void remove(s.id)}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
