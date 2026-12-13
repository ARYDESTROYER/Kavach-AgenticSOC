/**
 * Round 19 SRC (sources SPEC 5.7): the Explain of every figure the source surfaces show.
 * Each builder returns a typed `Explanation` for the Round 16 kit; the sentences are the
 * spec's, the inputs the real values. Pure and lazy (only source chunks import it).
 */
import type { Explanation, ExplanationInput } from '@/lib/explain/types';

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? 'not known' : Math.round(n).toLocaleString('en-GB');

interface FigureSpec {
  metric: string;
  title: string;
  display: string;
  value?: number | string | null;
  summary: string;
  formula: string;
  inputs?: [label: string, value: string, source: string][];
  caveats?: string[];
  steps?: { label: string; expression: string; result: string }[];
}

/** One explanation of a computed figure, served or counted by the server. */
export function explainFigure(spec: FigureSpec): Explanation {
  const inputs: ExplanationInput[] = (spec.inputs ?? []).map(([label, value, source], i) => ({
    key: `${spec.metric}-${i}`,
    label,
    value,
    source,
  }));
  return {
    metric: spec.metric,
    title: spec.title,
    value: spec.value ?? spec.display,
    display: spec.display,
    summary: spec.summary,
    formula: spec.formula,
    inputs,
    steps: spec.steps ?? [],
    provenance: 'server_computed',
    caveats: spec.caveats ?? [],
  };
}

export function explainSourcesEnabled(enabled: number, total: number): Explanation {
  return explainFigure({
    metric: 'sources_enabled',
    title: 'Sources enabled',
    display: `${fmt(enabled)} of ${fmt(total)}`,
    summary: 'Sources turned on, of all configured sources.',
    formula: 'enabled sources of all sources',
    inputs: [
      ['Turned on', fmt(enabled), 'GET /api/sources/coverage'],
      ['Configured', fmt(total), 'GET /api/sources/coverage'],
    ],
  });
}

export function explainNeedAttention(total: number, errors: number, silent: number, keys: number): Explanation {
  return explainFigure({
    metric: 'sources_need_attention',
    title: 'Need attention',
    display: fmt(total),
    value: total,
    summary: 'Sources in Error or Silent, or with a key finding.',
    formula: 'sources in Error + sources Silent (a key finding reads Error)',
    inputs: [
      ['In Error', fmt(errors), 'health rows'],
      ['Silent', fmt(silent), 'health rows'],
      ['With a key finding', fmt(keys), 'health rows'],
    ],
  });
}

export function explainEvents24h(total: number | null, held: boolean): Explanation {
  return explainFigure({
    metric: 'source_events_24h',
    title: 'Events in 24 hours',
    display: fmt(total),
    value: total,
    summary: held
      ? 'Events in the Demo copy of this source, by event time. Demo mode never polls it, so nothing is ingested.'
      : "Events Agentic SOC ingested from this source in the last 24 hours, counted when read (durable hourly counters). Events outside your scope filters are not ingested, so the source may hold more.",
    formula: held ? 'events held with an event time in the last 24 hours' : 'sum of the last 24 hourly ingest counters',
    inputs: [['Events', fmt(total), held ? 'the Demo copy' : 'hourly ingest counters']],
  });
}

export function explainSparkline(total: number, held: boolean): Explanation {
  return explainFigure({
    metric: 'source_sparkline',
    title: 'Last 24 hours',
    display: `${fmt(total)} in all`,
    value: total,
    summary: held
      ? 'Events held in the Demo copy per hour over the last 24 hours, by event time.'
      : 'Ingested events per hour over the last 24 hours, from the same counters.',
    formula: '24 hourly counts, oldest first',
    inputs: [['Total', fmt(total), held ? 'the Demo copy' : 'hourly ingest counters']],
  });
}

export function explainCasesOpened(n: number | null, window: string): Explanation {
  return explainFigure({
    metric: 'source_cases_opened',
    title: 'Cases opened',
    display: fmt(n),
    value: n,
    summary: `Cases created from this source's events in the ${window}, exact. Event activity counts too; Case Manager shows it under Events.`,
    formula: `count of cases created in the ${window}`,
    inputs: [['Cases', fmt(n), 'the case store']],
  });
}

export function explainCasesPerDay(days: { day: string; count: number }[], zone: string | null | undefined): Explanation {
  const total = days.reduce((a, d) => a + (Number(d.count) || 0), 0);
  return explainFigure({
    metric: 'source_cases_per_day',
    title: 'Cases opened per day',
    display: fmt(total),
    value: total,
    summary: `Cases created from this source's events on each of the last 7 days (today so far), by day in ${
      zone || 'the SLA zone'
    }. The days add up to Cases opened.`,
    formula: 'cases created on each day; the days summed',
    inputs: days.map((d) => [d.day, fmt(d.count), 'the case store'] as [string, string, string]),
  });
}

export function explainCaseVerdicts(byVerdict: { label: string; value: number }[], total: number | null): Explanation {
  const sum = byVerdict.reduce((a, v) => a + (Number(v.value) || 0), 0);
  return explainFigure({
    metric: 'source_case_verdicts',
    title: 'Cases by AI verdict',
    display: fmt(sum),
    value: sum,
    summary:
      "The AI verdict of each case opened from this source in the same 7 days; a case with no verdict yet reads Unverdicted. The verdicts add up to Cases opened.",
    formula: 'cases in the 7 days, grouped by verdict',
    inputs: [
      ...byVerdict.map((v) => [v.label, fmt(v.value), 'the case store'] as [string, string, string]),
      ['Cases opened', fmt(total), 'the case store'],
    ],
  });
}

export function explainOpenCases(open: number | null, eventActivity: number | null | undefined): Explanation {
  const split = eventActivity != null;
  return explainFigure({
    metric: 'source_open_cases',
    title: 'Open cases',
    display: fmt(split && open != null ? open - (eventActivity ?? 0) : open),
    value: open,
    summary: split
      ? 'Cases from this source not closed now, without event activity waiting in Case Manager.'
      : 'Cases from this source not closed now, including event activity waiting in Case Manager.',
    formula: split ? 'open cases minus event activity waiting' : 'open cases',
    inputs: [
      ['Open', fmt(open), 'the case store'],
      ...(split ? ([['Event activity waiting', fmt(eventActivity), 'the case store']] as [string, string, string][]) : []),
    ],
  });
}

export function explainLastTest(word: string, counts: Partial<Record<string, number>>): Explanation {
  const c = (k: string) => fmt(Number(counts[k] ?? 0));
  return explainFigure({
    metric: 'source_last_test',
    title: 'Last test',
    display: word,
    summary:
      'The worst result of the last stored test: a failure is a problem, a warning a warning, a group not run makes it incomplete.',
    formula: 'any failure: problems; else a group missing: incomplete; else any warning: warnings; else ready',
    inputs: [
      ['Passed', c('pass'), 'the stored test'],
      ['Warnings', c('warn'), 'the stored test'],
      ['Failed', c('fail'), 'the stored test'],
      ['Not permitted', c('not_permitted'), 'the stored test'],
      ['Skipped', c('skipped'), 'the stored test'],
    ],
  });
}

export function explainEventsPerMinute(n: number | null | undefined): Explanation {
  return explainFigure({
    metric: 'source_events_per_minute',
    title: 'Events a minute now',
    display: n == null ? 'not known' : (Math.round(n * 10) / 10).toLocaleString('en-GB'),
    value: n ?? null,
    summary:
      'The average over the last few polls (pull) or deliveries (push). A bursty source can read 0 between bursts.',
    formula: 'events in the last few polls / their minutes',
  });
}

export function explainNewestEvent(display: string): Explanation {
  return explainFigure({
    metric: 'source_newest_event',
    title: 'Newest event',
    display,
    summary:
      'The newest event time Agentic SOC has read from this source, or the arrival time for a push source.',
    formula: 'max(event time) read so far',
  });
}

export function explainUsualBand(low: number | null, mid: number | null, high: number | null): Explanation {
  return explainFigure({
    metric: 'source_usual_band',
    title: 'Usual range',
    display: low == null ? 'not shown' : `${fmt(low)} to ${fmt(high)}`,
    summary: 'The middle half of the same hour on the previous 7 days. Shown when at least 4 of those days have data.',
    formula: 'p25 to p75 (nearest rank) of the same hour on the previous 7 days',
    inputs: [
      ['Lower quartile', fmt(low), 'hourly ingest counters'],
      ['Median', fmt(mid), 'hourly ingest counters'],
      ['Upper quartile', fmt(high), 'hourly ingest counters'],
    ],
  });
}

export function explainPolls(success: number, partial: number, failure: number, atLeast: boolean): Explanation {
  return explainFigure({
    metric: 'source_polls',
    title: 'Polls, last 24 hours',
    display: `${fmt(success + partial + failure)}`,
    value: success + partial + failure,
    summary: 'One row per poll in the audit log over the last 24 hours. Partial means a feed failed while others were read.',
    formula: 'succeeded + partial + failed',
    inputs: [
      ['Succeeded', fmt(success), 'audit log poll rows'],
      ['Partial', fmt(partial), 'audit log poll rows'],
      ['Failed', fmt(failure), 'audit log poll rows'],
    ],
    caveats: atLeast ? ['At least: the read stopped at 3,000 rows.'] : [],
  });
}

export function explainReportingHosts(h24: number | null, h7: number | null, newCount: number | null, atLeast: boolean): Explanation {
  return explainFigure({
    metric: 'source_reporting_hosts',
    title: 'Reporting hosts',
    display: fmt(h24),
    value: h24,
    summary:
      'Distinct host field values in the last 24 hours and 7 days; new means first seen in the last 24 hours within the 7 days; quiet means seen in the 7 days but not the last 24 hours. At least when more than 500 hosts exist.',
    formula: 'distinct host values (24 hours, 7 days)',
    inputs: [
      ['Last 24 hours', fmt(h24), 'the last test'],
      ['Last 7 days', fmt(h7), 'the last test'],
      ['New', fmt(newCount), 'the last test'],
    ],
    caveats: atLeast ? ['At least: more than 500 hosts exist.'] : [],
  });
}

export function explainPopulated(field: string, pct: number | null): Explanation {
  return explainFigure({
    metric: 'source_populated_pct',
    title: 'Populated',
    display: pct == null ? 'not known' : `${pct}%`,
    value: pct,
    summary: 'Events in the window with a value in this field, divided by all events in the window.',
    formula: 'events with a value / all events in the window',
    inputs: [['Field', field, 'the test']],
  });
}

export function explainAge(display: string): Explanation {
  return explainFigure({
    metric: 'source_event_age',
    title: 'Age',
    display,
    summary: 'Now minus the newest event time in the pattern.',
    formula: 'now - max(event time)',
  });
}

export function explainFeedLag(display: string): Explanation {
  return explainFigure({
    metric: 'source_feed_lag',
    title: 'Behind',
    display,
    summary: "Now minus the feed's cursor time: how far the poller has read.",
    formula: 'now - cursor time',
  });
}

export function explainLag(p50: number | null, p95: number | null, max: number | null, samples: number | null): Explanation {
  return explainFigure({
    metric: 'source_ingest_lag',
    title: 'Ingestion lag',
    display: p95 == null ? 'not measured' : `${fmt(p95)} s (p95)`,
    value: p95,
    summary:
      'Event ingested time minus event time for the newest 200 events of the last 15 minutes; half were faster than p50, 95 in 100 faster than p95.',
    formula: 'event.ingested - event time, nearest rank',
    inputs: [
      ['p50', `${fmt(p50)} s`, 'the test'],
      ['p95', `${fmt(p95)} s`, 'the test'],
      ['Slowest', `${fmt(max)} s`, 'the test'],
      ['Events measured', fmt(samples), 'the test'],
    ],
  });
}

export function explainVolume(total24: number, perHour: number, peak: number | null, drainPit: number | null, drainOffset: number | null): Explanation {
  return explainFigure({
    metric: 'source_volume',
    title: 'Volume',
    display: `${fmt(perHour)} an hour`,
    value: perHour,
    summary:
      'Events in each hour of the last 24 from an hourly histogram; per hour is the total divided by 24. Drain per hour: batch size times 64 pages a poll, times polls an hour at this interval. Without a point in time it is 10,000 events a poll.',
    formula: 'total in 24 hours / 24',
    inputs: [
      ['Total, 24 hours', fmt(total24), 'the test'],
      ['Busiest hour', fmt(peak), 'the test'],
      ['Drain per hour (point in time)', fmt(drainPit), 'the test'],
      ['Drain per hour (without)', fmt(drainOffset), 'the test'],
    ],
  });
}

export function explainAlertShare(pct: number | null): Explanation {
  return explainFigure({
    metric: 'source_alert_share',
    title: 'Alert share',
    display: pct == null ? 'not known' : `${pct}%`,
    value: pct,
    summary: 'Documents with event.kind alert or signal, divided by all documents in the window.',
    formula: '(alert + signal) / all documents in the window',
  });
}

export function explainScopeShare(passing: number | null, total: number | null): Explanation {
  return explainFigure({
    metric: 'source_scope_share',
    title: 'Scope filter share',
    display: `${fmt(passing)} of ${fmt(total)}`,
    value: passing,
    summary:
      'Events that pass the severity threshold, the rule lists and the live suppressions, divided by all events in the window.',
    formula: 'passing / all events in the window',
  });
}

export function explainNextPoll(count: number | null, atLeast: boolean): Explanation {
  return explainFigure({
    metric: 'source_next_poll',
    title: 'Next poll',
    display: atLeast ? `at least ${fmt(count)}` : fmt(count),
    value: count,
    summary: "Events the next poll's query matches now, counted up to 10,000.",
    formula: 'count(next poll query)',
  });
}

export function explainDeliveries(events24: number | null, authFailures: number | null): Explanation {
  return explainFigure({
    metric: 'source_deliveries',
    title: 'Deliveries',
    display: fmt(events24),
    value: events24,
    summary:
      'Requests refused for bad credentials since the backend started; events received in the last 24 hours from the counters.',
    formula: 'events received in 24 hours; refused requests since start',
    inputs: [
      ['Events, 24 hours', fmt(events24), 'hourly ingest counters'],
      ['Refused for bad credentials', fmt(authFailures), 'since the backend started'],
    ],
  });
}
