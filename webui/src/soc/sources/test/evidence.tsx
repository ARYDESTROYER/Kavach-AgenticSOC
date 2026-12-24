/**
 * Round 19 SRC (sources SPEC 4.4, 5.3): what a check saw, drawn from its structured
 * evidence. The server's sentences say what it means; these views show the numbers and
 * names behind them (indices, fields, hosts, hourly volume). Every name and value is
 * untrusted text (#9): rendered as plain text, never as markup, never into a sentence.
 * A check without a dedicated view shows its scalar evidence as a list.
 */
import * as React from 'react';

import { ExplainTrigger } from '@/design-system/explain';
import { BarList } from '@/soc/components/BarList';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { useTimeFormat } from '@/soc/appearance';
import { startOfDay } from '@/lib/time';
import { cn } from '@/lib/cn';
import type { SourceTestCheck } from '@/lib/types-sources';

import { aheadText } from '../status';

import {
  explainAge,
  explainAlertShare,
  explainLag,
  explainNextPoll,
  explainPopulated,
  explainReportingHosts,
  explainScopeShare,
  explainVolume,
} from '../explain';

type Ev = Record<string, unknown>;
const arr = (v: unknown): Ev[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Ev[]) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v));
const n = (v: unknown) => {
  const x = num(v);
  return x == null ? 'not known' : x.toLocaleString('en-GB');
};

export function EvidenceTable({ head, rows, caption }: { head: string[]; rows: React.ReactNode[][]; caption: string }) {
  if (!rows.length) return null;
  return (
    <div className="relative max-w-full overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-max text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-2.5 py-1.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border/70">
              {r.map((cell, j) => (
                <td key={j} className="max-w-[22rem] break-words px-2.5 py-1.5 align-top text-foreground">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A name in mono, plain text. */
export const Mono = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn('break-all font-mono text-xs', className)}>{children}</span>
);

export function PopulatedBar({ pct, field }: { pct: number | null; field: string }) {
  if (pct == null) return <span className="text-muted-foreground">not known</span>;
  return (
    <ExplainTrigger explanation={explainPopulated(field, pct)}>
      <span className="inline-flex items-center gap-2">
        <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className="absolute inset-y-0 left-0 rounded-full bg-chart-1" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        </span>
        <span className="tabular-nums">{pct}%</span>
      </span>
    </ExplainTrigger>
  );
}

function C6View({ ev }: { ev: Ev }) {
  const t = useTimeFormat();
  return (
    <div className="space-y-3">
      {arr(ev.feeds).map((feed, i) => (
        <div key={i} className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            Pattern <Mono>{text(feed.pattern)}</Mono>
            {num(feed.more) ? `, ${n(feed.more)} more indices not listed` : ''}
          </p>
          <EvidenceTable
            caption={`Indices matching ${text(feed.pattern)}`}
            head={['Index', 'State', 'Events', 'Newest']}
            rows={arr(feed.indices).slice(0, 50).map((idx) => [
              <Mono key="n">{text(idx.name)}</Mono>,
              text(idx.state) + (idx.data_stream ? `, data stream ${text(idx.data_stream)}` : ''),
              <span key="e" className="tabular-nums">{n(idx.events)}</span>,
              idx.newest ? t.dayTime(text(idx.newest)) : 'none',
            ])}
          />
        </div>
      ))}
    </div>
  );
}

function C7View({ ev }: { ev: Ev }) {
  const total = num(ev.indices_total);
  return (
    <EvidenceTable
      caption="Date fields in the matched indices"
      head={['Date field', 'Types', 'Indices']}
      rows={arr(ev.date_fields).map((f) => [
        <Mono key="p">{text(f.path)}</Mono>,
        Array.isArray(f.types) ? f.types.map(text).join(', ') : text(f.types),
        <span key="i" className="tabular-nums">
          {n(f.indices_with)} of {total == null ? 'not known' : total.toLocaleString('en-GB')}
        </span>,
      ])}
    />
  );
}

const FAMILY_ORDER = ['keyword', 'text', 'ip', 'number', 'date', 'other'];

export function C11View({ ev }: { ev: Ev }) {
  const by = (ev.by_family && typeof ev.by_family === 'object' ? ev.by_family : {}) as Record<string, number>;
  const rank = (family: string) => {
    const i = FAMILY_ORDER.indexOf(family);
    return i < 0 ? 99 : i;
  };
  const items = Object.entries(by)
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([label, value]) => ({ label, value: Number(value) || 0 }));
  const conflicts = arr(ev.conflicts);
  return (
    <div className="space-y-3">
      <BarList items={items} format={(v) => v.toLocaleString('en-GB')} percentOf="total" />
      {conflicts.length ? (
        <EvidenceTable
          caption="Fields with conflicting types"
          head={['Field', 'Types']}
          rows={conflicts.slice(0, 50).map((c) => [
            <Mono key="p">{text(c.path ?? c.field)}</Mono>,
            Array.isArray(c.types) ? c.types.map(text).join(', ') : text(c.types),
          ])}
        />
      ) : null}
    </div>
  );
}

export function C12View({ ev }: { ev: Ev }) {
  const kinds = (ev.kinds && typeof ev.kinds === 'object' ? ev.kinds : {}) as Record<string, unknown>;
  const rows: React.ReactNode[][] = [];
  for (const [kind, fields] of Object.entries(kinds)) {
    for (const f of arr(fields)) {
      rows.push([
        kind,
        <Mono key="p">{text(f.path)}</Mono>,
        text(f.family) || 'not mapped',
        f.searchable ? 'Yes' : <span key="s" className="text-muted-foreground">{f.skip_reason ? `No: ${text(f.skip_reason)}` : 'No'}</span>,
        <PopulatedBar key="b" pct={num(f.populated_pct)} field={text(f.path)} />,
      ]);
    }
  }
  return (
    <EvidenceTable caption="Entity search coverage" head={['Kind', 'Field', 'Type', 'Searchable', 'Populated']} rows={rows} />
  );
}

const MAPPING_WORD: Record<string, string> = {
  time_field: 'Time',
  source_ip_field: 'Source IP',
  user_field: 'User',
  host_field: 'Host',
  rule_field: 'Rule',
  rule_name_field: 'Rule name',
  severity_field: 'Severity',
  message_field: 'Message',
};

export function C13View({ ev }: { ev: Ev }) {
  return (
    <div className="space-y-3">
      {arr(ev.feeds).map((feed, i) => (
        <EvidenceTable
          key={i}
          caption={`Mapping coverage of feed ${text(feed.feed_id) || 'All data'}`}
          head={['Mapping', 'Field', 'Type', 'Populated', 'Top values']}
          rows={arr(feed.fields).map((f) => [
            MAPPING_WORD[text(f.mapping)] ?? text(f.mapping),
            <Mono key="p">{text(f.path)}</Mono>,
            f.exists ? text(f.family) : <span key="m" className="text-critical-text">not in this data</span>,
            <PopulatedBar key="b" pct={num(f.populated_pct)} field={text(f.path)} />,
            <span key="t" className="text-muted-foreground">
              {arr(f.top)
                .slice(0, 5)
                .map((v) => `${text(v.value)} (${n(v.count)})`)
                .join(', ') || 'none'}
            </span>,
          ])}
        />
      ))}
    </div>
  );
}

function C8View({ ev }: { ev: Ev }) {
  const t = useTimeFormat();
  return (
    <EvidenceTable
      caption="Newest and oldest event per feed"
      head={['Feed', 'Newest', 'Oldest', 'Age']}
      rows={arr(ev.feeds).map((f) => {
        const age = num(f.age_seconds);
        const ageText = age == null ? 'not known' : age < 120 ? `${Math.round(age)} s` : age < 7200 ? `${Math.round(age / 60)} min` : `${Math.round(age / 3600)} h`;
        return [
          text(f.feed_id) || 'All data',
          f.newest ? t.dayTime(text(f.newest)) : 'none',
          f.oldest ? t.dayTime(text(f.oldest)) : 'none',
          <ExplainTrigger key="a" explanation={explainAge(ageText)}>
            <span className="tabular-nums">{ageText}</span>
          </ExplainTrigger>,
        ];
      })}
    />
  );
}

function C9View({ ev }: { ev: Ev }) {
  if (num(ev.samples) == null) return null;
  return (
    <ExplainTrigger explanation={explainLag(num(ev.p50_s), num(ev.p95_s), num(ev.max_s), num(ev.samples))}>
      <span className="text-xs tabular-nums text-foreground">
        p50 {n(ev.p50_s)} s, p95 {n(ev.p95_s)} s, slowest {n(ev.max_s)} s, {n(ev.samples)} events
      </span>
    </ExplainTrigger>
  );
}

/** C10: the last 7 days summed per day in the viewer's zone, and the last 24 hours. */
export function C10View({ ev }: { ev: Ev }) {
  const t = useTimeFormat();
  const hourly = Array.isArray(ev.hourly) ? (ev.hourly as unknown[]).map((v) => Number(v) || 0) : [];
  const peak = (ev.peak && typeof ev.peak === 'object' ? ev.peak : {}) as Ev;
  const now = Date.now();
  const firstHour = now - hourly.length * 3600_000;
  const days = new Map<number, number>();
  hourly.forEach((count, i) => {
    const day = startOfDay(firstHour + i * 3600_000, t.zone);
    days.set(day, (days.get(day) ?? 0) + count);
  });
  const dayItems = Array.from(days.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-7)
    .map(([day, value]) => ({ label: t.day(day, { year: 'auto' }), value }));
  const total24 = num(ev.total_24h) ?? hourly.slice(-24).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-2">
      <ExplainTrigger
        explanation={explainVolume(total24, total24 / 24, num(peak.count), num(ev.drain_per_hour_pit), num(ev.drain_per_hour_offset))}
      >
        <span className="text-xs tabular-nums text-foreground">
          {n(total24)} in the last 24 hours, {n(ev.total_7d)} in 7 days, {n(ev.quiet_hours)} quiet hours
        </span>
      </ExplainTrigger>
      <p className="text-xs text-muted-foreground">Events per day ({t.label()})</p>
      <BarList items={dayItems} format={(v) => v.toLocaleString('en-GB')} />
    </div>
  );
}

/** A feed role as a word (SRC-X17): the stored enum never reaches the table. */
export function roleWord(role: unknown): string {
  const r = text(role).toLowerCase();
  if (r === 'alerts' || r === 'alert') return 'Alerts';
  if (r === 'events' || r === 'event') return 'Events';
  if (r === 'ignore') return 'Ignore';
  if (r === 'legacy' || !r) return 'Not declared';
  return text(role);
}

function C14View({ ev }: { ev: Ev }) {
  return (
    <EvidenceTable
      caption="Alert share per feed"
      head={['Feed', 'Role', 'Documents', 'Alert share', 'Suggested']}
      rows={arr(ev.feeds).map((f) => {
        const kinds = (f.kinds && typeof f.kinds === 'object' ? f.kinds : {}) as Record<string, number>;
        const total = num(f.total) ?? 0;
        const alerts = (Number(kinds.alert) || 0) + (Number(kinds.signal) || 0);
        const pct = total ? Math.round((alerts / total) * 100) : null;
        return [
          text(f.feed_id) || 'All data',
          roleWord(f.role),
          <span key="t" className="tabular-nums">{n(f.total)}</span>,
          <ExplainTrigger key="s" explanation={explainAlertShare(pct)}>
            <span className="tabular-nums">{pct == null ? 'not known' : `${pct}%`}</span>
          </ExplainTrigger>,
          f.suggested_role ? roleWord(f.suggested_role) : 'None',
        ];
      })}
    />
  );
}

function C15View({ ev }: { ev: Ev }) {
  return (
    <EvidenceTable
      caption="Scope filters per feed"
      head={['Feed', 'Passing', 'Filters']}
      rows={arr(ev.feeds).map((f) => [
        text(f.feed_id) || 'All data',
        <ExplainTrigger key="p" explanation={explainScopeShare(num(f.passing), num(f.total))}>
          <span className="tabular-nums">
            {n(f.passing)} of {n(f.total)}
          </span>
        </ExplainTrigger>,
        arr(f.filters)
          .map((x) => `${text(x.kind)}: ${text(x.detail)}`)
          .join('; ') || 'none',
      ])}
    />
  );
}

export function C22View({ ev }: { ev: Ev }) {
  const quiet = Array.isArray(ev.quiet) ? (ev.quiet as unknown[]).map(text) : [];
  const fresh = Array.isArray(ev.new_24h) ? (ev.new_24h as unknown[]).map(text) : [];
  // A check that did not run has no counts to show; its summary says why.
  if (num(ev.hosts_24h) == null && num(ev.hosts_7d) == null && !fresh.length && !quiet.length) return null;
  return (
    <div className="space-y-2 text-xs">
      <ExplainTrigger
        explanation={explainReportingHosts(num(ev.hosts_24h), num(ev.hosts_7d), num(ev.new_count) ?? fresh.length, Boolean(ev.at_least))}
      >
        <span className="tabular-nums text-foreground">
          {ev.at_least ? 'At least ' : ''}
          {n(ev.hosts_24h)} hosts in 24 hours, {n(ev.hosts_7d)} in 7 days, field <Mono>{text(ev.field)}</Mono>
        </span>
      </ExplainTrigger>
      {fresh.length ? (
        <p className="text-muted-foreground">
          New: <Mono className="text-foreground">{fresh.join(', ')}</Mono>
        </p>
      ) : null}
      {quiet.length ? (
        <p className="text-muted-foreground">
          Quiet: <Mono className="text-foreground">{quiet.join(', ')}</Mono>
        </p>
      ) : null}
    </div>
  );
}

/** The fields C23 breaks a feed down by, each drawn with its name when present (SRC-X10). */
const C23_FIELDS: [key: string, field: string][] = [
  ['dataset', 'event.dataset'],
  ['module', 'event.module'],
  ['category', 'event.category'],
  ['product', 'observer.product'],
];

export function C23View({ ev }: { ev: Ev }) {
  return (
    <div className="space-y-3">
      {arr(ev.feeds).map((f, i) => {
        const present = C23_FIELDS.filter(([key]) => arr(f[key]).length > 0);
        return (
          <div key={i} className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {text(f.feed_id) || 'All data'}: {n(f.total)} events
            </p>
            {present.length ? (
              present.map(([key, field]) => (
                <div key={key} className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    By <Mono className="text-foreground">{field}</Mono>
                  </p>
                  <BarList
                    items={arr(f[key]).map((d) => ({ label: text(d.value), value: Number(d.count) || 0 }))}
                    format={(v) => v.toLocaleString('en-GB')}
                    percentOf="total"
                    showPercent
                  />
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">No event.dataset, event.module, event.category or observer.product values.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function C16View({ ev }: { ev: Ev }) {
  const t = useTimeFormat();
  return (
    <div className="space-y-2">
      {arr(ev.feeds).map((f, i) => (
        <div key={i} className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {text(f.feed_id) || 'All data'}:{' '}
            <ExplainTrigger explanation={explainNextPoll(num(f.count), Boolean(f.at_least))}>
              <span className="tabular-nums text-foreground">
                {f.at_least ? 'at least ' : ''}
                {n(f.count)} events
              </span>
            </ExplainTrigger>
            {num(f.cursor_millis) ? `, read position ${t.eventTime(num(f.cursor_millis))}` : ', not polled yet'}
            {num(f.cursor_ahead_seconds) ? `, ${aheadText(num(f.cursor_ahead_seconds))} in the future` : ''}
          </p>
          {f.body ? <RequestBody body={f.body} caption="Query" /> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * Round 21 (FIX-X1): C24 Future-dated events, one row per feed: how many of the events polling
 * reads from it are dated more than a minute ahead of the test's time, so held until their
 * time, and the latest (integration ruling I3: the server counts what polling holds back, each
 * index once, with "at least" when more than 100 indices hold such events). A feed reads by its
 * name on the page when the host passes the feeds, else by its id (plain text). A stored check
 * (no evidence) draws nothing; a pass (none ahead) draws its caption only. When the server
 * counted none but could not count every index, the count reads "none counted, some may be
 * held", never a flat 0 (integration verifier V-INGEST-1).
 */
function C24View({ ev, feeds = [] }: { ev: Ev; feeds?: readonly { id: string; label: string }[] }) {
  const t = useTimeFormat();
  // A stored report keeps no evidence: say nothing rather than "not known".
  if (ev.future_total == null && !Array.isArray(ev.feeds)) return null;
  // Feeds by the names the page shows them under, else their id (SRC2 X12).
  const feedName = (id: string) => feeds.find((f) => f.id === id)?.label || id;
  // A count the server could not finish is a lower bound; none counted is not none held.
  const held = (count: unknown, atLeast: unknown) => {
    if (!atLeast) return n(count);
    return Number(count) ? `at least ${n(count)}` : 'none counted, some may be held';
  };
  // Nothing ahead: the caption says so, without a table of zeros.
  if (!Number(ev.future_total) && !ev.at_least) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="c24-evidence">
        Events held back until their time: <span className="tabular-nums text-foreground">0</span>
      </p>
    );
  }
  const rows = arr(ev.feeds).map((f) => [
    feedName(text(f.feed_id)) || 'All data',
    <span key="n" className="tabular-nums">
      {held(f.future, f.at_least)}
    </span>,
    f.latest ? t.dayTime(text(f.latest)) : 'none',
  ]);
  return (
    <div className="space-y-1.5" data-testid="c24-evidence">
      <p className="text-xs text-muted-foreground">
        Events held back until their time:{' '}
        <span className="tabular-nums text-foreground">{held(ev.future_total, ev.at_least)}</span>
      </p>
      <EvidenceTable caption="Events polling holds back until their time, per feed" head={['Feed', 'Events', 'Latest']} rows={rows} />
    </div>
  );
}

function C21View({ ev }: { ev: Ev }) {
  return (
    <EvidenceTable
      caption="Calls of this run and how long each took"
      head={['Call', 'Time']}
      rows={arr(ev.calls).map((c) => [
        text(c.label),
        <span key="t" className={cn('tabular-nums', c.timed_out ? 'text-critical-text' : '')}>
          {c.timed_out ? 'did not answer' : `${n(c.ms)} ms`}
        </span>,
      ])}
    />
  );
}

/** A request or query body in mono, scrolling in its own focusable box, with Copy. */
export function RequestBody({ body, caption = 'Request' }: { body: unknown; caption?: string }) {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  return <CodeBlock value={textBody} caption={caption} copyable maxHeightClassName="max-h-56" />;
}

/**
 * Words for the evidence keys a person reads (SRC-X17). A flag reads as a sentence when it
 * is set and is left out when it is not; an unknown key is shown in words, never raw.
 */
const EVIDENCE_LABELS: Record<string, string> = {
  scheme: 'Scheme',
  host: 'Host',
  port: 'Port',
  endpoint: 'Address',
  addresses: 'Resolves to',
  error_kind: 'Error kind',
  flavour: 'Server',
  connect_ms: 'Connect time (ms)',
  samples: 'Events measured',
  mode: 'Authentication',
  events: 'Events parsed',
  events_24h: 'Events in 24 hours',
  auth_failures: 'Refused requests',
  path: 'Address',
  future_total: 'Events held back until their time',
};
const EVIDENCE_FLAGS: Record<string, string> = {
  port_defaulted: 'No port was given, so the default port is used.',
  inherited: "It uses the deployment's Elasticsearch address.",
  tls_ignored: 'The CA certificate is not used on an http address.',
  d9: 'This key has more access than Agentic SOC allows.',
  partial_run: 'The earlier groups of this run were not seen by the server.',
};
// `slack_seconds` is the minute C24's sentence already names.
const HIDDEN_KEYS = new Set(['last_event_millis', 'view', 'slack_seconds']);

function evidenceLabel(key: string): string {
  const known = EVIDENCE_LABELS[key];
  if (known) return known;
  const words = key.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

function GenericView({ ev }: { ev: Ev }) {
  const flags = Object.entries(ev)
    .filter(([k, v]) => v === true && EVIDENCE_FLAGS[k])
    .map(([k]) => EVIDENCE_FLAGS[k]);
  const rows = Object.entries(ev)
    .filter(([k, v]) => !HIDDEN_KEYS.has(k) && typeof v !== 'boolean')
    .filter(([, v]) => v == null || ['string', 'number'].includes(typeof v) || (Array.isArray(v) && v.every((x) => typeof x !== 'object')))
    .filter(([, v]) => !(Array.isArray(v) && v.length === 0) && v != null && v !== '')
    .slice(0, 20)
    .map(([k, v]) => [evidenceLabel(k), Array.isArray(v) ? v.map(text).join(', ') : text(v)]);
  if (!rows.length && !flags.length) return null;
  if (!rows.length) {
    return (
      <ul className="space-y-0.5 text-xs text-muted-foreground">
        {flags.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="space-y-1.5">
      <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-words text-foreground">{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      {flags.length ? (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The evidence of one check (C18's samples open in the lazy sample viewer instead). */
export function CheckEvidence({ check, feeds }: { check: SourceTestCheck; feeds?: readonly { id: string; label: string }[] }) {
  const ev = check.evidence ?? {};
  switch (check.id) {
    case 'C6':
      return <C6View ev={ev} />;
    case 'C7':
      return <C7View ev={ev} />;
    case 'C8':
      return <C8View ev={ev} />;
    case 'C9':
      return <C9View ev={ev} />;
    case 'C10':
      return <C10View ev={ev} />;
    case 'C11':
      return <C11View ev={ev} />;
    case 'C12':
      return <C12View ev={ev} />;
    case 'C13':
      return <C13View ev={ev} />;
    case 'C14':
      return <C14View ev={ev} />;
    case 'C15':
      return <C15View ev={ev} />;
    case 'C16':
      return <C16View ev={ev} />;
    case 'C24':
      return <C24View ev={ev} feeds={feeds} />;
    case 'C18':
      return null;
    case 'C21':
      return <C21View ev={ev} />;
    case 'C22':
      return <C22View ev={ev} />;
    case 'C23':
      return <C23View ev={ev} />;
    default:
      return <GenericView ev={ev} />;
  }
}
