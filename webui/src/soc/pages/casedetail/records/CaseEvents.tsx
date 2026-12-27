/**
 * The raw events behind a case (Round 16 SPEC §4.5 WP14, research data-visibility R2):
 * a compact table read from `GET /api/cases/{id}/events`, a page at a time. Since Round 19
 * (EVT SPEC 5.12) the rows are drawn by the one `EventTable` (time, source, role, level,
 * rule, message, and the "Cited by finding" marker), under a row naming each day, the first
 * one too (the time cells print the clock only), and open the one `EventSheet` with the
 * record the case already holds (no read; "Read again from the source" refetches). The
 * table offers an NDJSON download of the loaded rows and "Open in Logs" with the rows'
 * sources and rules as a query over their time window.
 *
 * `filterEventIds` narrows the table to the events one finding cites ("Cites N events");
 * `onClearFilter` clears it. `filterElsewhere` (Round 20) counts the finding's cited events on
 * another source: they are not among the case's events (the finding's Events chips open
 * them), so they are never reported as unreadable. The envelope says honestly what the server could do: a
 * source that keeps no copy (`push_source_not_retrievable`), a source that could not be
 * read (`source_unavailable`) or events that are gone (`aged_out`). A page can be gone
 * while later pages are not, so the next page stays one click away.
 *
 * Reading raw records needs `sources:read` beside `cases:read` (the route checks both);
 * without it the table says so and asks nothing. Every value is source-controlled
 * UNTRUSTED data: text nodes, `InlineCode` or the JSON tree only, never markup (#9).
 * Nothing here reaches a model (#7) or changes the case (#3).
 */
import * as React from 'react';
import { Download, ExternalLink, X } from 'lucide-react';

import { ApiError } from '@/lib/api';
import { CASE_EVENTS_PAGE, getCaseEvents } from '@/lib/api-case-records';
import { memberRetentionText } from '@/lib/case-members';
import { downloadBlob } from '@/lib/download-blob';
import { errorMessage } from '@/lib/errorMessage';
import type { CaseEventRow, CaseEventsPage, CaseEventsUnavailableReason } from '@/lib/types';

import { andText, filterText } from '@/lib/query-text';
import type { LogExploreRow } from '@/lib/types-logs';

import { LoadingGlyph, LoadingState } from '@/design-system';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

import { useAuth } from '@/soc/auth';
import { EventSheet } from '@/soc/components/logs/EventSheet';
import { EventTable } from '@/soc/components/logs/EventTable';
import { eventRowFromLogRow } from '@/soc/components/logs/event-fields';
import type { EventColumnId, EventColumnWidths } from '@/soc/components/logs/event-columns';
import { pageHash } from '@/soc/router';

export interface CaseEventsProps {
  caseId: string;
  filterEventIds?: string[] | null;
  /** How many of the finding's cited events are on another source (Round 20). */
  filterElsewhere?: number;
  onClearFilter?: () => void;
  /** Injectable for tests. */
  load?: typeof getCaseEvents;
}

/** Why the events could not be shown, in plain words. */
export const UNAVAILABLE_WORDS: Record<CaseEventsUnavailableReason, string> = {
  aged_out: 'These events are no longer in the source. They may have passed its retention.',
  push_source_not_retrievable:
    'This source sends its events to Agentic SOC and keeps no copy to read back, so they cannot be shown again.',
  source_unavailable: 'The source could not be read. It may be turned off, removed or not answering.',
};

/** The separator of a source-qualified event key (`models._CURSOR_KEY_SEPARATOR`). */
const KEY_SEPARATOR = '\u001f';


/** Whether a row is one of the cited ids (a bare id or an index-qualified key). */
function rowMatches(row: CaseEventRow, ids: ReadonlySet<string>): boolean {
  if (ids.has(String(row.id))) return true;
  return Boolean(row.index) && ids.has(`${row.index}${KEY_SEPARATOR}${row.id}`);
}

/** A file-name-safe piece of an id. */
function safeName(value: string): string {
  return value.replace(/[^\w.-]+/g, '_').slice(0, 80) || 'case';
}

/** The most values one part of the Logs query takes from the rows (more leaves it out). */
const LOGS_LINK_VALUES = 20;

/**
 * The Logs view of `rows` (Round 19, EVT SPEC 5.12): their window a minute either side, with
 * `@source:("a" OR "b") AND @rule:(...)` written by the one value-to-text serialiser. Each
 * part is there only when it has 1 to 20 values (more leaves that part out, so the window
 * still opens); a value the serialiser refuses leaves its part out too.
 */
export function logsHrefFor(rows: readonly CaseEventRow[]): string | null {
  const times = rows.map((row) => Date.parse(row.ts)).filter((ms) => Number.isFinite(ms));
  if (!times.length) return null;
  const pad = 60_000;
  const iso = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
  const distinct = (values: Array<unknown>) =>
    [...new Set(values.filter((v): v is string => typeof v === 'string' && v.trim() !== ''))];
  const sources = distinct(rows.map((row) => row.source_id));
  const rules = distinct(rows.map((row) => row.rule));
  const part = (field: string, values: string[]) =>
    values.length >= 1 && values.length <= LOGS_LINK_VALUES ? filterText(field, values) : null;
  const q = andText([part('@source', sources), part('@rule', rules)]);
  return pageHash('logs', {
    ...(q ? { q } : {}),
    from: iso(Math.min(...times) - pad),
    to: iso(Math.max(...times) + pad),
  });
}

const CASE_EVENT_COLUMNS: readonly EventColumnId[] = ['time', 'source', 'role', 'level', 'rule', 'message'];
/**
 * Round 20 (LOGS): the Kind column needs 100px for "Undeclared", so the Rule column gives up
 * 25px here and the six columns still fit the 1440 layout's events pane (779px) with the
 * message at its minimum. A rule name longer than the cell truncates with its tooltip.
 */
const CASE_EVENT_WIDTHS: EventColumnWidths = { rule: 127 };

interface LoadedEvents {
  rows: CaseEventRow[];
  last: CaseEventsPage;
  /** A page that came back unavailable, with why (the newest such page). */
  unavailable: CaseEventsUnavailableReason | null;
}

/**
 * The filter line: "Showing the 2 events one finding cites. 1 is on another source; open it
 * from the finding's Events." and, for the case's own, how many are not on the loaded pages or
 * could not be read.
 */
export function filterLineText(own: number, elsewhere: number, missing: number, morePages: boolean): string {
  const total = own + elsewhere;
  let text = `Showing the ${total.toLocaleString('en-US')} event${total === 1 ? '' : 's'} one finding cites.`;
  if (elsewhere > 0) {
    const one = elsewhere === 1;
    text += ` ${elsewhere.toLocaleString('en-US')} ${one ? 'is' : 'are'} on another source; open ${one ? 'it' : 'them'} from the finding's Events.`;
  }
  if (missing > 0) {
    text += morePages
      ? ` ${missing.toLocaleString('en-US')} ${missing === 1 ? 'is' : 'are'} not on the loaded pages.`
      : ` ${missing.toLocaleString('en-US')} could not be read from the source.`;
  }
  return text;
}

export const CaseEvents: React.FC<CaseEventsProps> = ({
  caseId,
  filterEventIds = null,
  filterElsewhere = 0,
  onClearFilter,
  load = getCaseEvents,
}) => {
  const { hasPermission } = useAuth();
  const canRead = hasPermission('sources', 'read');
  const [data, setData] = React.useState<LoadedEvents | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [reload, setReload] = React.useState(0);
  const [openRow, setOpenRow] = React.useState<CaseEventRow | null>(null);
  const controller = React.useRef<AbortController | null>(null);

  const fetchPage = React.useCallback(
    (cursor: string | null, previous: LoadedEvents | null) => {
      controller.current?.abort();
      const ctl = new AbortController();
      controller.current = ctl;
      setLoading(true);
      setError(null);
      let pending: Promise<CaseEventsPage>;
      try {
        pending = load(caseId, { limit: CASE_EVENTS_PAGE, cursor, signal: ctl.signal });
      } catch (e) {
        pending = Promise.reject(e);
      }
      pending
        .then((page) => {
          if (ctl.signal.aborted) return;
          setData({
            rows: [...(previous?.rows ?? []), ...(page.rows ?? [])],
            last: page,
            unavailable: page.available ? (previous?.unavailable ?? null) : (page.reason ?? 'source_unavailable'),
          });
        })
        .catch((e: unknown) => {
          if (!ctl.signal.aborted) setError(e);
        })
        .finally(() => {
          if (!ctl.signal.aborted) setLoading(false);
        });
    },
    [caseId, load],
  );

  React.useEffect(() => {
    setData(null);
    setOpenRow(null);
    if (!canRead) return undefined;
    fetchPage(null, null);
    return () => controller.current?.abort();
  }, [canRead, fetchPage, reload]);

  const elsewhere = filterEventIds ? Math.max(0, filterElsewhere) : 0;
  const filter = React.useMemo(
    () => (filterEventIds && (filterEventIds.length || elsewhere > 0) ? new Set(filterEventIds.map(String)) : null),
    [filterEventIds, elsewhere],
  );
  const rows = data?.rows ?? [];
  const shown = filter ? rows.filter((row) => rowMatches(row, filter)) : rows;
  const expected = data?.last.expected ?? 0;
  const next = data?.last.next_cursor ?? null;
  const missingCited = filter ? Math.max(0, filter.size - shown.length) : 0;
  const logsHref = logsHrefFor(shown);
  const shownRows = React.useMemo<LogExploreRow[]>(() => shown.map((row) => eventRowFromLogRow(row)), [shown]);
  // EVR's one retention line (`lib/case-members.ts`): "The case keeps its newest 500 of 2,340
  // events." Nothing when the total is absent or not larger than the events kept.
  const memberTotal = data?.last.member_total;
  const retention = typeof memberTotal === 'number' ? memberRetentionText(expected, memberTotal) : null;

  const downloadPage = () => {
    const text = shown.map((row) => JSON.stringify(row)).join('\n');
    downloadBlob(`${safeName(caseId)}-events.ndjson`, new Blob([text ? `${text}\n` : ''], { type: 'application/x-ndjson' }));
  };

  const header = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h3 className="text-sm font-semibold text-foreground">Events</h3>
      {data ? (
        <span className="text-xs tabular-nums text-muted-foreground" data-testid="case-events-count">
          {rows.length === expected && !next
            ? `${expected.toLocaleString('en-US')} event${expected === 1 ? '' : 's'}`
            : `${rows.length.toLocaleString('en-US')} of ${expected.toLocaleString('en-US')} events shown`}
        </span>
      ) : null}
    </div>
  );

  if (!canRead) {
    return (
      <div className="space-y-1.5" data-testid="case-events">
        {header}
        <p className="text-sm text-muted-foreground">You cannot see the raw events. They need permission to read sources.</p>
      </div>
    );
  }

  return (
    <div className="@container/events min-w-0 space-y-2" data-testid="case-events">
      {header}

      {filter ? (
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="case-events-filter">
          <span className="text-foreground">{filterLineText(filter.size, elsewhere, missingCited, Boolean(next))}</span>
          {onClearFilter ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={onClearFilter}>
              <X className="size-3.5" aria-hidden />
              Show all events
            </Button>
          ) : null}
        </div>
      ) : null}

      {!data && loading ? <LoadingState label="Loading the events" layout="inline" /> : null}

      {error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p role="alert" className="text-critical-text">
            {error instanceof ApiError && error.status === 403
              ? 'You cannot read the events of this case.'
              : errorMessage(error, 'The events could not be loaded.')}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      {data && data.unavailable && !rows.length ? (
        <p className="text-sm text-muted-foreground" data-testid="case-events-unavailable" data-reason={data.unavailable}>
          {UNAVAILABLE_WORDS[data.unavailable]}
        </p>
      ) : null}
      {data && !data.unavailable && !rows.length && !next && !error ? (
        <p className="text-sm text-muted-foreground">This case lists no events.</p>
      ) : null}
      {data && data.unavailable && rows.length ? (
        <p className="text-xs text-muted-foreground" data-reason={data.unavailable}>
          {`Some events could not be shown. ${UNAVAILABLE_WORDS[data.unavailable]}`}
        </p>
      ) : null}

      {shown.length ? (
        <>
          <EventTable
            rows={shownRows}
            columns={CASE_EVENT_COLUMNS}
            columnWidths={CASE_EVENT_WIDTHS}
            caption="Events behind this case"
            // A case's events often span days and have no time range around them: every
            // day is labelled, the first one too, and the rows' names carry their day.
            leadingDay
            ruleOrigin="this case"
            onOpenEvent={(_row, index) => setOpenRow(shown[index] ?? null)}
            marker={(_row, index) => {
              const cited = (shown[index]?.in_evidence ?? []).map((i) => i + 1);
              return cited.length ? (
                <Badge variant="outline" size="sm" className="max-w-[10rem] shrink-0 truncate">
                  {`Cited by finding ${cited.join(', ')}`}
                </Badge>
              ) : null;
            }}
            data-testid="case-events-table"
          />
          {retention ? (
            <p className="text-xs text-muted-foreground" data-testid="case-events-retention">
              {retention}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Event values are untrusted source data, shown as plain text and never run.
          </p>
        </>
      ) : null}

      {data ? (
        <div className="flex flex-wrap items-center gap-2">
          {next ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={loading}
              aria-busy={loading || undefined}
              onClick={() => fetchPage(next, data)}
            >
              {loading ? <LoadingGlyph size="xs" /> : null}
              Load more events
            </Button>
          ) : null}
          {shown.length ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={downloadPage}>
              <Download className="size-3.5" aria-hidden />
              Download these events (NDJSON)
            </Button>
          ) : null}
          {logsHref ? (
            <a
              href={logsHref}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              Open in Logs
            </a>
          ) : null}
        </div>
      ) : null}

      <EventSheet
        eventRef={openRow ? { source_id: String(openRow.source_id ?? ''), id: String(openRow.id), index: openRow.index ?? null } : null}
        initial={openRow ? { row: { ...openRow, _raw: undefined } as Record<string, unknown>, raw: openRow._raw ?? {} } : undefined}
        onOpenChange={(open) => (open ? undefined : setOpenRow(null))}
      />
    </div>
  );
};

export default CaseEvents;
