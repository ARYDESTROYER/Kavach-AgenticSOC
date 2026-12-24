/**
 * One daily event review report (Round 20, HUNT SPEC 6.2, Reports tab, the right pane).
 *
 * The header on the canvas, the record's own header ("Daily event review of {weekday}
 * {reviewed date} ({zone})", or for a manual run "Manual run, last 24 hours to {time}"), its
 * mark and one-line summary, then when it ran (`ranLine`, the zone once), reads used of the cap
 * (Explain), time, cost when the answer carries it, history days, partial flags and trimming
 * steps as sentences; the download menu (NDJSON, CSV). Then five panels (Round 21 UIG2-D14),
 * each an h3 under the report's h2: Sources reviewed (one row per source), Leads (rows, each
 * with one rule, its footer's, each lead an h4), Methods (method, outcome, ABLE hypothesis in a disclosure,
 * reads, the query per source with Copy and Open in Logs), Random review (strata, allocation
 * Explain, seeds) and Data problems; then the count of suppressed findings.
 *
 * Reading a report writes the viewer's coalesced `hunt.report_viewed` row (the server). Every
 * value read from a log is text (#9).
 */
import * as React from 'react';
import { ArrowUpRight, ChevronRight, Download, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';

import { downloadHuntReport, getHuntReport, huntErrorCode } from '@/lib/api-hunts';
import { cn } from '@/lib/cn';
import { downloadBlob } from '@/lib/download-blob';
import { fmtNumber } from '@/lib/format';
import { recordKindFilterWord } from '@/lib/record-kind';
import type { HuntLead, HuntReport, HuntSlotResult } from '@/lib/types-hunts';
import { Callout, PANEL_PADDING_X, Panel } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { useTimeFormat } from '@/soc/appearance';
import { LoadingState } from '@/design-system/loading';
import { useLoadingTurn } from '@/soc/components/RegionLoadingState';
import { continuesHuntsPageWait } from './page-wait';
import { EmptyState } from '@/soc/components/EmptyState';
import { useNavigateOptional } from '@/soc/router';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { explainAllocation, explainReads } from './explain';
import type { LeadPatch } from './LeadActions';
import { LeadCard, type LeadContext } from './LeadCard';
import { CopyButton, Mark, Meta } from './parts';
import {
  LOAD_ERROR,
  PARTIAL_FLAG_WORDS,
  REPORT_MARK_TONE,
  REPORT_MARK_WORDS,
  SLOT_OUTCOME_TONE,
  SLOT_OUTCOME_WORDS,
  TRIM_WORDS,
  gapsText,
  methodWord,
  plural,
  ranLine,
  reportCounts,
  reportSummaryLine,
  reportTitle,
  skipText,
  slotOutcomeSentence,
  telemetryText,
  type ReportMark,
} from './text';
import type { HuntLeadFrame } from './useHunts';

export interface ReportViewProps {
  runId: string;
  canReadSources: boolean;
  demo: boolean;
  phone: boolean;
  suppressionDays?: number;
  library?: Record<string, string>;
  leadFrame: HuntLeadFrame | null;
  /** A `hunt.run` frame for this run: read the report again. */
  refreshKey?: number;
  /** The lead to bring into view once the report is on screen (`#/hunts?run=..&lead=<key>`). */
  focusLeadKey?: string;
}

function markOf(report: HuntReport): ReportMark {
  return (report.state ?? 'running') as ReportMark;
}

/** Apply a lead change (a write's answer or a `hunt.lead` frame) to the report's leads. */
export function patchLeads(leads: HuntLead[], patch: LeadPatch | HuntLeadFrame): HuntLead[] {
  return leads.map((l) =>
    l.lead_id === patch.lead_id
      ? {
          ...l,
          ...(patch.state ? { state: patch.state } : {}),
          ...('grade' in patch && patch.grade !== undefined ? { grade: patch.grade } : {}),
          ...('case_id' in patch && patch.case_id !== undefined ? { case_id: patch.case_id } : {}),
          ...('case_number' in patch && patch.case_number !== undefined ? { case_number: patch.case_number } : {}),
          ...('suppressed_until' in patch && patch.suppressed_until !== undefined ? { suppressed_until: patch.suppressed_until } : {}),
        }
      : l,
  );
}

/**
 * The report's first load, a region of the Hunts wait (UIL 7.2). Joining the wait the page
 * loader held, it keeps that loader's label, so the hand-over changes nothing on screen; a
 * report opened later reads "Loading the report".
 */
function ReportLoading() {
  const turn = useLoadingTurn('hunts', true);
  return (
    <LoadingState
      ref={turn.ref as React.Ref<HTMLDivElement>}
      presence={turn.presence}
      startedAt={turn.startedAt}
      label={continuesHuntsPageWait(turn.startedAt) ? 'Loading the daily event review' : 'Loading the report'}
      layout="panel"
      shape="panel"
    />
  );
}

export function ReportView({ runId, canReadSources, demo, phone, suppressionDays, library, leadFrame, refreshKey = 0, focusLeadKey }: ReportViewProps) {
  const [report, setReport] = React.useState<HuntReport | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    setError(null);
    getHuntReport(runId, controller.signal).then(
      (r) => {
        if (!controller.signal.aborted) setReport(r);
      },
      (e: unknown) => {
        if (!controller.signal.aborted) {
          setError(e);
          setReport(null);
        }
      },
    );
    return () => controller.abort();
  }, [runId, nonce, refreshKey]);

  const focused = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!report || !focusLeadKey || focused.current === `${runId}:${focusLeadKey}`) return;
    const card = document.querySelector<HTMLElement>(`[data-lead-key="${CSS.escape(focusLeadKey)}"]`);
    if (!card) return;
    focused.current = `${runId}:${focusLeadKey}`;
    card.scrollIntoView({ block: 'start' });
    card.focus();
  }, [report, focusLeadKey, runId]);

  React.useEffect(() => {
    if (!leadFrame) return;
    setReport((r) => (r && r.leads?.some((l) => l.lead_id === leadFrame.lead_id) ? { ...r, leads: patchLeads(r.leads ?? [], leadFrame) } : r));
  }, [leadFrame]);

  if (error) {
    const gone = huntErrorCode(error) === 'hunt_report_not_found';
    return (
      <EmptyState
        state={gone ? 'no-data' : 'error'}
        title={gone ? 'This report is no longer kept' : LOAD_ERROR}
        description={gone ? 'Reports are kept for 90 days.' : undefined}
        action={
          gone ? undefined : (
            <Button type="button" variant="outline" size="sm" onClick={() => setNonce((n) => n + 1)}>
              Try again
            </Button>
          )
        }
      />
    );
  }
  if (!report || report.run_id !== runId) {
    return (
      <div className="min-h-[32rem]" data-testid="hunt-report-loading">
        <ReportLoading />
      </div>
    );
  }
  return (
    <ReportBody
      report={report}
      canReadSources={canReadSources}
      demo={demo}
      phone={phone}
      suppressionDays={suppressionDays}
      library={library}
      onLead={(patch) => setReport((r) => (r ? { ...r, leads: patchLeads(r.leads ?? [], patch) } : r))}
    />
  );
}

function ReportBody({
  report,
  canReadSources,
  demo,
  phone,
  suppressionDays,
  library,
  onLead,
}: {
  report: HuntReport;
  canReadSources: boolean;
  demo: boolean;
  phone: boolean;
  suppressionDays?: number;
  library?: Record<string, string>;
  onLead: (patch: LeadPatch) => void;
}) {
  const t = useTimeFormat();
  const names = React.useMemo(() => Object.fromEntries((report.sources ?? []).map((s) => [s.source_id, s.name || s.source_id])), [report.sources]);
  const rings = React.useMemo(() => new Set((report.sources ?? []).filter((s) => s.mode === 'ring').map((s) => s.source_id)), [report.sources]);
  const slotNames = React.useMemo(() => Object.fromEntries((report.slots ?? []).map((s) => [String(s.slot), s.method])), [report.slots]);
  const mark = markOf(report);
  const ctx: LeadContext = {
    runId: report.run_id,
    window: report.window,
    names,
    library,
    ringSources: rings,
    canReadSources,
    demo,
    suppressionDays,
    phone,
  };
  const leads = report.leads ?? [];
  const cost = !report.cost_withheld && typeof report.cost_usd === 'number' ? report.cost_usd : null;
  const flags = (report.partial_flags ?? []).map((f) => PARTIAL_FLAG_WORDS[f]).filter(Boolean);
  return (
    <article className="space-y-4" aria-labelledby="hunt-report-title" data-testid="hunt-report">
      <header className="space-y-2 pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h2 id="hunt-report-title" className="text-lg font-semibold text-foreground">
              {reportTitle(report, (v) => t.dayTime(v))}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <Mark tone={REPORT_MARK_TONE[mark]} data-testid="hunt-report-mark">
                {REPORT_MARK_WORDS[mark]}
              </Mark>
              {report.kind === 'manual' ? (
                <Badge variant="outline" size="sm">
                  Manual
                </Badge>
              ) : null}
              <span className="text-sm text-muted-foreground" data-testid="hunt-report-summary" data-tour="hunt.summary">
                {reportSummaryLine({ ...report, ...reportCounts(report) }, { gaps: gapsText(report) })}
              </span>
            </div>
          </div>
          <DownloadMenu runId={report.run_id} />
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {/* When it ran, once, with the zone once (UIG2-D6). */}
          <span className="tabular-nums text-foreground" data-testid="hunt-report-ran">
            {ranLine(report, t)}
          </span>
          <Meta label="Reads">
            <ExplainTrigger explanation={explainReads(report.reads, report.plan?.reads_cap, slotNames)}>
              <span>
                {fmtNumber(report.reads?.used ?? 0)}
                {report.plan?.reads_cap ? ` of ${fmtNumber(report.plan.reads_cap)}` : ''}
              </span>
            </ExplainTrigger>
          </Meta>
          {typeof report.seconds === 'number' ? <Meta label="Time">{`${report.seconds.toFixed(1)} s`}</Meta> : null}
          {cost !== null ? <Meta label="Cost">{`$${cost.toFixed(2)}`}</Meta> : null}
          {typeof report.history_days === 'number' ? <Meta label="History">{plural(report.history_days, 'day')}</Meta> : null}
          {/* The review reads only records whose feed declares the Events role (R20-D4). */}
          <span className="text-muted-foreground" data-testid="hunt-report-records">{`Records: ${recordKindFilterWord('event')}`}</span>
        </p>
        {flags.length ? (
          <p className="text-sm text-warning-text" data-testid="hunt-report-flags">
            {`This run is partial: ${flags.join(', ')}.`}
          </p>
        ) : null}
        {(report.trimmed ?? []).map((step) =>
          TRIM_WORDS[step] ? (
            <p key={step} className="text-sm text-muted-foreground">
              {TRIM_WORDS[step]}
            </p>
          ) : null,
        )}
        {report.state === 'failed' ? <Callout intent="error">{reportSummaryLine({ ...report, ...reportCounts(report) })}</Callout> : null}
      </header>

      <ScopeStrip report={report} />

      <Panel title="Leads" level={3} count={leads.length} padding="none" titleId="hunt-report-leads" data-testid="hunt-report-leads">
        {leads.length ? (
          // Leads are rows (UIG2-D14), each an h4 under this h3. Each lead's footer keeps its top
          // rule and the rows draw no divider of their own beside it, so one hairline separates a
          // lead from its footer, never two stacked rules (SIGNOFF W8, review UX-10).
          <div className="border-t border-border/70" data-testid="hunt-report-lead-list">
            {leads.map((lead) => (
              <LeadCard key={lead.lead_id} lead={lead} ctx={ctx} onChanged={onLead} headingLevel={4} />
            ))}
          </div>
        ) : (
          <p className={cn('pb-4 text-sm text-muted-foreground xl:pb-5 3xl:pb-6', PANEL_PADDING_X)}>No leads in this report.</p>
        )}
      </Panel>

      <Slots report={report} names={names} library={library} />
      <RandomReview report={report} names={names} />
      <Telemetry report={report} />
      {(report.suppressed?.count ?? 0) > 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="hunt-report-suppressed">
          {`${plural(report.suppressed?.count ?? 0, 'finding')} ${report.suppressed?.count === 1 ? 'was' : 'were'} hidden by suppressions.`}
        </p>
      ) : null}
    </article>
  );
}

function DownloadMenu({ runId }: { runId: string }) {
  const [busy, setBusy] = React.useState(false);
  const save = async (format: 'csv' | 'ndjson') => {
    setBusy(true);
    try {
      const { blob, filename } = await downloadHuntReport(runId, format);
      // The console's one way to save a Blob (it revokes the object URL itself).
      if (!downloadBlob(filename, blob)) throw new Error('download');
    } catch {
      toast.error('The report could not be downloaded.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label="More actions for this report" disabled={busy}>
          <MoreHorizontal className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => void save('ndjson')}>
          <Download className="size-4" aria-hidden /> Download NDJSON
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void save('csv')}>
          <Download className="size-4" aria-hidden /> Download CSV
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ScopeStrip({ report }: { report: HuntReport }) {
  const sources = report.sources ?? [];
  if (!sources.length) return null;
  return (
    <Panel title="Sources reviewed" level={3} count={sources.length} padding="none" data-testid="hunt-report-scope">
      <ul className="divide-y divide-border/70 border-t border-border/70">
        {sources.map((s) => (
          <li key={s.source_id} className={cn('min-w-0 py-2.5 text-sm', PANEL_PADDING_X)}>
            <div className="flex flex-wrap items-center gap-2">
              <Mark tone={s.read ? 'success' : 'neutral'}>{s.name || s.source_id}</Mark>
              {s.read ? <span className="text-xs text-muted-foreground">{s.mode === 'ring' ? 'Newest 500 events' : 'Read'}</span> : null}
            </div>
            {(s.feeds ?? []).length ? (
              <p className="mt-0.5 text-xs text-muted-foreground">Feeds: {(s.feeds ?? []).map((f) => f.label || f.feed_id).join(', ')}</p>
            ) : null}
            {!s.read && s.skipped_reason ? <p className="mt-0.5 text-xs text-muted-foreground">{skipText(s)}</p> : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Hypothesis({ slot }: { slot: HuntSlotResult }) {
  const h = slot.hypothesis;
  if (!h || !(h.actor || h.behavior || h.location || h.evidence)) return null;
  return (
    <details className="group text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
        Hypothesis
      </summary>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 pl-5">
        {h.actor ? (<><dt className="text-muted-foreground">Actor</dt><dd>{h.actor}</dd></>) : null}
        {h.behavior ? (<><dt className="text-muted-foreground">Behaviour</dt><dd>{h.behavior}</dd></>) : null}
        {h.location ? (<><dt className="text-muted-foreground">Location</dt><dd>{h.location}</dd></>) : null}
        {h.evidence ? (<><dt className="text-muted-foreground">Evidence</dt><dd>{h.evidence}</dd></>) : null}
      </dl>
    </details>
  );
}

/** A slot's line when its request has no single line in the Logs language. */
export const QUERY_LINES: Record<number, string> = {
  1: 'Watchlist and case indicators in every role field',
};

function Slots({ report, names, library }: { report: HuntReport; names: Record<string, string>; library?: Record<string, string> }) {
  const navigate = useNavigateOptional();
  const slots = report.slots ?? [];
  if (!slots.length) return null;
  return (
    <Panel title="Methods" level={3} padding="none" titleId="hunt-report-slots" data-testid="hunt-report-methods">
      <ol className="divide-y divide-border/70 border-t border-border/70">
        {slots.map((slot) => {
          const outcome = slot.outcome ?? 'not_run';
          const queries = (report.queries ?? []).filter((q) => q.slot === slot.slot);
          return (
            <li key={slot.slot} className={cn('space-y-2 py-4', PANEL_PADDING_X)} data-testid="hunt-slot">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {slot.hunt_id ? (library?.[slot.hunt_id] ?? slot.method) : slot.method || methodWord(String(slot.slot))}
                </span>
                <span className="flex flex-wrap items-center gap-3 text-sm">
                  <Mark tone={SLOT_OUTCOME_TONE[outcome]}>{SLOT_OUTCOME_WORDS[outcome]}</Mark>
                  <span className="text-muted-foreground">{plural(slot.reads ?? 0, 'read')}</span>
                  <span className="text-muted-foreground">{plural(slot.leads ?? 0, 'lead')}</span>
                </span>
              </div>
              <p className="text-sm text-foreground">{slotOutcomeSentence(slot, names)}</p>
              <Hypothesis slot={slot} />
              {queries.map((q) => {
                const grammar = q.grammar && q.grammar.includes(':') ? q.grammar : null;
                // The line shown: the query in the Logs language, else what the request looks for
                // (the indicator sweep's request has no single Logs line).
                const line = q.grammar || QUERY_LINES[q.slot] || null;
                return (
                  <div key={`${q.slot}-${q.source_id}`} className="space-y-1 rounded-md bg-muted/40 p-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">Query on {names[q.source_id] ?? q.source_id}</span>
                      <span className="flex flex-wrap items-center gap-1">
                        {q.truncated ? <span className="text-xs text-muted-foreground">Shortened, the full request is in the audit log.</span> : null}
                        {q.text ? (
                          <CopyButton
                            text={q.text}
                            label={`Copy the request on ${names[q.source_id] ?? q.source_id}`}
                            idleText="Copy the request"
                          />
                        ) : null}
                        {grammar ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1 px-2 text-xs"
                            onClick={() => navigate('logs', { q: grammar, from: report.window.from, to: report.window.to })}
                          >
                            <ArrowUpRight className="size-3.5" aria-hidden />
                            Open in Logs
                          </Button>
                        ) : null}
                      </span>
                    </div>
                    {line ? (
                      <p className={cn('break-words text-xs text-foreground', q.grammar ? 'font-mono' : null)} data-testid="hunt-query-line">
                        {line}
                      </p>
                    ) : null}
                    {q.text ? (
                      <details>
                        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Show the request</summary>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground">{q.text}</pre>
                      </details>
                    ) : null}
                    {(q.reads ?? 1) > 1 ? (
                      <p className="text-xs text-muted-foreground">
                        {`This slot made ${q.reads} reads on ${names[q.source_id] ?? q.source_id}; this is the first. Every read's query is in the audit log.`}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function RandomReview({ report, names }: { report: HuntReport; names: Record<string, string> }) {
  const review = report.random_review;
  if (!review) return null;
  const strata = Object.entries(review.strata ?? {});
  return (
    <Panel
      title="Random review"
      level={3}
      titleId="hunt-report-random"
      className="space-y-4"
      data-testid="hunt-report-random"
      aside={
        <span className="text-sm">
          <span className="text-muted-foreground">Sampled </span>
          <ExplainTrigger explanation={explainAllocation(review, names)}>
            <span className="tabular-nums text-foreground">{`${fmtNumber(review.n_actual ?? 0)} of ${fmtNumber(review.n_target ?? 0)}`}</span>
          </ExplainTrigger>
        </span>
      }
    >
      {strata.map(([sid, rows]) => (
        <div key={sid} className="space-y-1">
          <p className="text-sm text-muted-foreground">
            {names[sid] ?? sid}
            {review.seeds?.[sid] !== undefined ? `, seed ${review.seeds[sid]}` : ''}
          </p>
          {/* The table bleeds to the panel edge; the source line keeps the panel inset. */}
          <div className="-mx-4 xl:-mx-5 3xl:-mx-6">
            <Table className="text-sm" scrollLabel={`Random review strata on ${names[sid] ?? sid}`}>
              <TableHeader>
                <TableRow>
                  <TableHead>Feed</TableHead>
                  <TableHead>Dataset</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead className="text-right">Events</TableHead>
                  <TableHead className="text-right">Sampled</TableHead>
                  <TableHead>Fields filled</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s, i) => (
                  <TableRow key={`${s.feed}-${s.dataset}-${s.outcome}-${i}`}>
                    <TableCell className="whitespace-nowrap">{s.feed || 'other'}</TableCell>
                    <TableCell className="font-mono text-xs">{s.dataset || 'none'}</TableCell>
                    <TableCell>{s.outcome || 'any'}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s.count_basis === 'at_least' ? 'at least ' : ''}
                      {fmtNumber(s.count ?? 0)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtNumber(s.sampled ?? 0)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {s.fill ? Object.entries(s.fill).map(([f, v]) => `${f} ${Math.round(v * 100)}%`).join(', ') : 'Under 10 sampled'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ))}
    </Panel>
  );
}

function Telemetry({ report }: { report: HuntReport }) {
  const items = report.telemetry ?? [];
  return (
    <Panel title="Data problems" level={3} titleId="hunt-report-telemetry" data-testid="hunt-report-telemetry">
      {items.length ? (
        <ul className={cn('space-y-1 text-sm')}>
          {items.map((f, i) => (
            <li key={`${f.kind}-${f.source_id}-${i}`}>{telemetryText(f)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">The telemetry check found no problem in the sampled events.</p>
      )}
    </Panel>
  );
}
