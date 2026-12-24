/**
 * A lead (Round 20, HUNT SPEC 6.3): a row in a report and the body of the lead sheet.
 *
 * Entity (and pair) in plain monospace text, method badges, "New today" or "Seen in {n} earlier
 * reports since {date}", the score with its Explain (the components table), labels, the lead's
 * events, Open in Logs (the entity over the report's window), the AI note when lead triage
 * wrote one, the lead's state, then its actions (`LeadActions`; one overflow menu on a phone).
 *
 * Events: a lead's events are re-read from their source on request ("Show events"), because
 * every re-read is an audited source read (`GET /reports/{run}/rows?lead={key}`, one `ES_QUERY`
 * row per source) and a report holds up to about forty leads. Without `sources:read` the card
 * says how many events on how many sources and that reading them needs the permission. An
 * event opens in the one `EventSheet`. Every value is source data: text nodes only (#9).
 */
import * as React from 'react';
import { ArrowUpRight, FileText } from 'lucide-react';

import { getHuntReportRows } from '@/lib/api-hunts';
import { cn } from '@/lib/cn';
import type { LogEventRef } from '@/lib/api-log-event';
import type { NavOpts } from '@/lib/types';
import type { LogExploreRow } from '@/lib/types-logs';
import type { HuntEntity, HuntEventRef, HuntLead, HuntReportRow, HuntWindow } from '@/lib/types-hunts';
import { andText, conditionText } from '@/lib/query-text';
import { PANEL_PADDING_X } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { useTimeFormat } from '@/soc/appearance';
import { EventPhoneList } from '@/soc/components/logs/EventPhoneList';
import { EventSheet } from '@/soc/components/logs/EventSheet';
import { EventTable } from '@/soc/components/logs/EventTable';
import { useNavigateOptional } from '@/soc/router';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

import { explainLeadScore } from './explain';
import { LeadActions, type LeadPatch } from './LeadActions';
import { EntityPair, Mark, MethodBadges, entityWords } from './parts';
import {
  NATIVE_AGED_OUT,
  NOT_TRIAGED_WORDS,
  NO_SOURCES_READ,
  RING_AGED_OUT,
  leadStateText,
  leadStateTone,
  plural,
  seenText,
} from './text';

/** What a lead card needs of its report. */
export interface LeadContext {
  runId: string;
  window: HuntWindow;
  /** Source names by id. */
  names: Record<string, string>;
  /** Library hunt names by id (method badges). */
  library?: Record<string, string>;
  /** Push sources (their events live in the newest-500 ring). */
  ringSources?: ReadonlySet<string>;
  canReadSources: boolean;
  demo: boolean;
  suppressionDays?: number;
  /** The phone layout (actions in one menu, events as a list). */
  phone: boolean;
  /** Repeat the Demo reason under the actions (the lead sheet; a report has the page's notice). */
  demoReason?: boolean;
}

const ENTITY_KINDS_FOR_LOGS = new Set(['ip', 'user', 'host', 'domain', 'hash', 'url']);

/** The Logs search keyword of an entity kind (a network is an address range), or null. */
function logsKind(entity: HuntEntity | null | undefined): string | null {
  if (!entity?.value || entity.value_truncated) return null;
  const kind = entity.kind === 'network' ? 'ip' : entity.kind;
  return ENTITY_KINDS_FOR_LOGS.has(kind) ? kind : null;
}

/**
 * The Logs explorer on the lead over the report's window: its entity, and for a first-seen pair
 * both halves (`@user:"sgupta" AND @ip:"10.20.1.0/24"`), so the link shows the pair's events
 * rather than every event of the entity that day.
 */
export function leadLogsOpts(lead: Pick<HuntLead, 'entity' | 'pair'>, window: HuntWindow): NavOpts | null {
  const kind = logsKind(lead.entity);
  if (!kind) return null;
  const pairKind = logsKind(lead.pair);
  if (lead.pair && pairKind) {
    const q = andText([conditionText(`@${kind}`, lead.entity.value), conditionText(`@${pairKind}`, lead.pair.value)]);
    if (q) return { q, from: window.from, to: window.to };
  }
  return { logEntity: lead.entity.value, logEntityKind: kind, from: window.from, to: window.to };
}

function refKey(ref: HuntEventRef): string {
  return `${ref.source_id}|${ref.index ?? ''}|${ref.id}`;
}

/** The lead's events, read on request. */
function LeadEvents({ lead, ctx }: { lead: HuntLead; ctx: LeadContext }) {
  const [rows, setRows] = React.useState<HuntReportRow[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<{ ref: LogEventRef; hint: LogExploreRow | null } | null>(null);
  // "Show the event" is replaced by the events it reads: focus moves to the first event (or the
  // list) so the keyboard and a screen reader keep their place.
  const listRef = React.useRef<HTMLDivElement>(null);
  const focusOnLoad = React.useRef(false);
  React.useEffect(() => {
    if (!rows || !focusOnLoad.current) return;
    focusOnLoad.current = false;
    const host = listRef.current;
    const first = host?.querySelector<HTMLElement>('button, [tabindex="0"]');
    (first ?? host)?.focus();
  }, [rows]);
  const refs = lead.event_refs ?? [];
  const sources = new Set(refs.map((r) => r.source_id));
  const total = lead.event_total ?? refs.length;
  const events = `${lead.event_total_basis === 'at_least' ? 'At least ' : ''}${plural(total, 'event')}`;
  const count = sources.size ? `${events}, ${plural(sources.size, 'source')}` : events;

  if (!ctx.canReadSources) {
    return (
      <div className="space-y-1 text-sm" data-testid="lead-events-locked">
        <p className="text-foreground">{count}</p>
        <p className="text-muted-foreground">{NO_SOURCES_READ}</p>
      </div>
    );
  }
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getHuntReportRows(ctx.runId, { leadKey: lead.lead_key, limit: 5 });
      focusOnLoad.current = true;
      setRows(res.rows ?? []);
    } catch {
      setError('The events could not be read.');
    } finally {
      setLoading(false);
    }
  };
  if (!refs.length) {
    // An aggregate lead (a first-seen pair counted, not kept event by event).
    return (
      <p className="text-sm" data-testid="lead-events-counted">
        <span className="text-foreground">{count}</span>
        <span className="text-muted-foreground">{` counted by the review; Open in Logs shows ${total === 1 && lead.event_total_basis !== 'at_least' ? 'it' : 'them'}.`}</span>
      </p>
    );
  }
  if (!rows) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-foreground">{count}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? 'Reading the events' : showLabel(refs.length, total)}
        </Button>
        {error ? <span className="text-critical-text">{error}</span> : null}
      </div>
    );
  }
  const ok = rows.filter((r) => r.status === 'ok' && r.row) as (HuntReportRow & { row: Record<string, unknown> })[];
  const gone = rows.filter((r) => r.status !== 'ok');
  const explore = ok.map((r) => r.row as unknown as LogExploreRow);
  const openRow = (row: LogExploreRow) => setOpen({ ref: { source_id: row.source_id, index: row.index, id: row.id }, hint: row });
  return (
    <div
      ref={listRef}
      tabIndex={-1}
      aria-label={`Events of the lead on ${entityWords(lead.entity, lead.pair)}`}
      className="space-y-2 focus-visible:outline-none"
      data-testid="lead-events"
    >
      {explore.length ? (
        ctx.phone ? (
          <EventPhoneList rows={explore} caption={`Events of the lead on ${entityWords(lead.entity, lead.pair)}`} onOpenEvent={openRow} />
        ) : (
          <EventTable
            rows={explore}
            caption={`Events of the lead on ${entityWords(lead.entity, lead.pair)}`}
            columns={['time', 'source', 'level', 'host', 'message']}
            leadingDay
            onOpenEvent={openRow}
            getRowKey={(row, i) => `${row.source_id}|${row.index ?? ''}|${row.id}|${i}`}
          />
        )
      ) : null}
      {gone.length ? (
        <ul className="space-y-0.5 text-sm text-muted-foreground">
          {Array.from(new Set(gone.map((g) => g.ref.source_id))).map((sid) => (
            <li key={sid}>{ctx.ringSources?.has(sid) ? RING_AGED_OUT(ctx.names[sid] ?? sid) : NATIVE_AGED_OUT(ctx.names[sid] ?? sid)}</li>
          ))}
        </ul>
      ) : null}
      {(lead.refs_dropped ?? 0) > 0 ? (
        <p className="text-xs text-muted-foreground">{fmtMore(lead.refs_dropped ?? 0)}</p>
      ) : null}
      <EventSheet
        eventRef={open?.ref ?? null}
        hint={open?.hint ?? null}
        onOpenChange={(o) => {
          if (!o) setOpen(null);
        }}
      />
    </div>
  );
}

/** "Show the event", "Show the 2 events", or "Show 3 of them" when the report kept fewer. */
export function showLabel(kept: number, total: number): string {
  const n = Math.min(5, kept);
  if (total > n) return `Show ${n} of them`;
  return n === 1 ? 'Show the event' : `Show the ${n} events`;
}

function fmtMore(n: number): string {
  return `${n} more not kept in the report`;
}

/** The AI note lead triage wrote (fenced plain text), or why the lead was not triaged. */
function AiNote({ lead, ctx, headingLevel }: { lead: HuntLead; ctx: LeadContext; headingLevel: 4 | 5 }) {
  const note = lead.ai_note;
  const [open, setOpen] = React.useState<LogEventRef | null>(null);
  const Heading = headingLevel === 4 ? 'h4' : 'h5';
  if (!note) return null;
  if (note.status === 'not_triaged') {
    return (
      <p className="text-sm text-muted-foreground" data-testid="lead-ai-note">
        {NOT_TRIAGED_WORDS[note.not_triaged_reason ?? 'failed'] ?? NOT_TRIAGED_WORDS.failed}
      </p>
    );
  }
  return (
    // A start rule, not a box (Round 21 UIG2): the note reads as a quote of the lead.
    <section aria-label="AI note" className="space-y-1.5 border-l-2 border-border pl-3" data-testid="lead-ai-note">
      <Heading className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <FileText className="size-3.5" aria-hidden />
        AI note
        <Badge variant="outline" size="sm" className="font-normal">
          AI
        </Badge>
      </Heading>
      <p className="whitespace-pre-wrap break-words text-sm text-foreground">{note.text ?? ''}</p>
      {note.text_truncated ? <p className="text-xs text-muted-foreground">The full note is in the audit log.</p> : null}
      {(note.event_refs ?? []).length ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Cites</span>
          {(note.event_refs ?? []).map((ref, i) => (
            <Button
              key={refKey(ref)}
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 text-xs"
              disabled={!ctx.canReadSources}
              onClick={() => setOpen({ source_id: ref.source_id, index: ref.index, id: ref.id })}
            >
              Event {i + 1}
            </Button>
          ))}
        </div>
      ) : null}
      {typeof note.reads === 'number' ? (
        <p className="text-xs text-muted-foreground">
          {plural(note.reads, 'read')}
          {typeof note.cost_usd === 'number' ? `, $${note.cost_usd.toFixed(4)}` : ''}
        </p>
      ) : null}
      <EventSheet eventRef={open} onOpenChange={(o) => (!o ? setOpen(null) : undefined)} />
    </section>
  );
}

/** The content of a lead, shared by the card and the sheet. */
export function LeadBody({ lead, ctx, onChanged, headingLevel = 3 }: { lead: HuntLead; ctx: LeadContext; onChanged?: (patch: LeadPatch) => void; headingLevel?: 3 | 4 }) {
  const t = useTimeFormat();
  const navigate = useNavigateOptional();
  const explanation = explainLeadScore(lead.score, lead.entity.value);
  const logs = leadLogsOpts(lead, ctx.window);
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const day = (v: string) => t.day(v);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Heading className="min-w-0 text-base font-medium">
          <EntityPair entity={lead.entity} pair={lead.pair} />
        </Heading>
        <span className="inline-flex shrink-0 items-baseline gap-1 text-sm">
          <span className="text-muted-foreground">Score</span>
          <ExplainTrigger explanation={explanation}>
            <span className="font-medium tabular-nums text-foreground" data-testid="lead-score">
              {lead.score?.total ?? 0}
            </span>
          </ExplainTrigger>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <MethodBadges methods={lead.methods} library={ctx.library} />
        <span className={cn(lead.new || !lead.earlier_reports ? 'text-foreground' : 'text-muted-foreground')}>{seenText(lead)}</span>
        {lead.review_sample ? (
          <Badge variant="secondary" size="sm" title="Part of the graded sample that lead precision is measured from">
            Review sample
          </Badge>
        ) : null}
        {(lead.labels ?? []).map((label) => (
          <Badge key={label} variant="outline" size="sm" className="font-normal">
            {label}
          </Badge>
        ))}
      </div>
      <LeadEvents lead={lead} ctx={ctx} />
      {logs ? (
        <Button type="button" variant="link" size="sm" className="h-auto gap-1 px-0" onClick={() => navigate('logs', logs)}>
          <ArrowUpRight className="size-3.5" aria-hidden />
          Open in Logs
        </Button>
      ) : null}
      <AiNote lead={lead} ctx={ctx} headingLevel={headingLevel === 3 ? 4 : 5} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3" data-testid="lead-footer">
        <Mark tone={leadStateTone(lead.state, lead.grade)} data-testid="lead-state">
          {leadStateText(lead, day)}
        </Mark>
        <LeadActions
          lead={lead}
          demo={ctx.demo}
          suppressionDays={ctx.suppressionDays}
          onChanged={onChanged}
          compact={ctx.phone}
          demoReason={ctx.demoReason ?? false}
        />
      </div>
    </div>
  );
}

/**
 * A lead in a report (reading order: the lead, then its actions): a row on the report's Leads
 * panel (Round 21 UIG2-D14), on the panel inset with no border, radius or fill. Its footer's top
 * rule is the one hairline a row shows; the list draws no divider beside it (SIGNOFF W8).
 * `headingLevel` is the lead's heading (4 under the panel's h3).
 */
export function LeadCard({
  lead,
  ctx,
  onChanged,
  headingLevel = 3,
}: {
  lead: HuntLead;
  ctx: LeadContext;
  onChanged?: (patch: LeadPatch) => void;
  headingLevel?: 3 | 4;
}) {
  return (
    <article
      tabIndex={-1}
      className={cn('py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', PANEL_PADDING_X)}
      aria-label={`Lead on ${entityWords(lead.entity, lead.pair)}`}
      data-testid="lead-card"
      data-lead-key={lead.lead_key}
    >
      <LeadBody lead={lead} ctx={ctx} onChanged={onChanged} headingLevel={headingLevel} />
    </article>
  );
}
