/**
 * Round 19 (EVR, SPEC 5): the explanations behind the events routing figures: the Event
 * activity count, the member retention line, "No SLA", the routing signals, the events
 * share, the noise flow's Event activity lane and the Event routing panel.
 *
 * Every explanation is plain text over numbers and configuration words (#9): never a rule,
 * an entity value or any other log-derived text. Lazy only (imported by route chunks).
 */
import { sharePercent } from '../events-share';
import { count } from './rounding';
import type { Explanation, ExplanationInput, ExplanationProvenance } from './types';

interface TextExplanationInput {
  metric: string;
  title: string;
  value: number | string | null;
  display: string;
  summary: string;
  formula?: string;
  inputs?: ExplanationInput[];
  caveats?: string[];
  provenance?: ExplanationProvenance;
  provenanceNote?: string;
}

/** An explanation whose substance is its sentences (no arithmetic to show). */
export function textExplanation(input: TextExplanationInput): Explanation {
  return {
    metric: input.metric,
    title: input.title,
    value: input.value,
    display: input.display,
    summary: input.summary,
    formula: input.formula ?? '',
    inputs: input.inputs ?? [],
    steps: [],
    provenance: input.provenance ?? 'server_computed',
    ...(input.provenanceNote ? { provenanceNote: input.provenanceNote } : {}),
    caveats: input.caveats ?? [],
  };
}

/** The Event activity scope line: "{n} event clusters · {loaded} loaded" (SPEC 5.2). */
export function explainEventActivityCount(input: {
  total: number;
  loaded: number;
  mode: 'signal' | 'volume' | null;
  display: string;
}): Explanation {
  const who =
    input.mode === 'volume'
      ? 'Open cases built from event records whose routing score is below the floor, that nobody has picked up.'
      : 'Open cases built from event records that no signal sent to an investigation and that nobody has picked up.';
  return textExplanation({
    metric: 'event_activity_open',
    title: 'Event activity',
    value: input.total,
    display: input.display,
    summary: `${who} They are not in Active, the SLA or backlog figures. The server counts every case, not one page.`,
    formula: 'count(open cases where origin is event, no verdict, no decision, no assignee and a hold reason)',
    inputs: [
      { key: 'total', label: 'Event activity cases', value: count(input.total), source: 'GET /api/cases?activity=only' },
      { key: 'loaded', label: 'Loaded in this queue', value: count(input.loaded), source: 'this page' },
    ],
    caveats: [
      'A case leaves Event activity for Active once it has a verdict, an assignee or a person\'s decision, and its SLA starts then.',
      'A cluster a signal sent that waits for budget room or a free slot stays in Active.',
      'Cases held before a routing change keep their reason until new events arrive.',
    ],
  });
}

/** The member retention line (SPEC 5.3, Summary Scope). */
export function explainMemberRetention(input: { retained: number; total: number; push: boolean }): Explanation {
  const caveats = [
    'An event older than the newest dropped one is not counted again.',
    'A case stored before version 0.2.1 counts only the references it kept.',
  ];
  if (input.push) {
    caveats.push('Push sources keep their newest 500 events in memory, so older events of this case cannot be shown.');
  }
  return textExplanation({
    metric: 'member_retention',
    title: 'Events this case keeps',
    value: input.total,
    display: `${count(input.retained)} of ${count(input.total)}`,
    summary:
      'A busy case keeps references to its newest 1,000 events and their times. Older references are dropped as new ones arrive and are still counted. An event older than the newest dropped one is not counted again.',
    formula: 'retained = min(1,000, attached); total = every distinct event attached',
    inputs: [
      { key: 'retained', label: 'References kept', value: count(input.retained), source: 'case member list' },
      { key: 'total', label: 'Events attached', value: count(input.total), source: 'case member_count' },
    ],
    caveats,
    provenance: 'recorded',
  });
}

/** "No SLA: event activity" (SPEC 5.3, C11). */
export function explainNoSla(): Explanation {
  return textExplanation({
    metric: 'sla_not_tracked',
    title: 'No SLA',
    value: null,
    display: 'No SLA: event activity',
    summary:
      'Event activity has no SLA. When someone assigns, acknowledges or investigates it, its clocks start from that moment.',
    caveats: ['Event activity is left out of the SLA, aging and backlog figures.'],
  });
}

/** The routing signals list in "Why is this waiting?" (SPEC 5.3). */
export function explainRoutingSignals(fired: number): Explanation {
  return textExplanation({
    metric: 'routing_signals',
    title: 'Signals',
    value: fired,
    display: `${fired} of 6 fired`,
    summary:
      'Each signal is checked with today\'s settings and readings. The baseline and the reputation cache are read, never asked of a provider. The reputation signal starts empty and fills as investigations enrich addresses; the anomaly signal needs about four weeks of history for each hour of the week.',
    caveats: ['Event clusters go to an investigation when any signal fires; volume alone never starts one.'],
  });
}

/** The Budget card's events share figure (SPEC 5.5). */
export function explainEventsShare(input: { share: number; sentence: string }): Explanation {
  const display = sharePercent(input.share);
  return textExplanation({
    metric: 'events_share',
    title: 'Event share of the AI budget',
    value: input.share,
    display,
    summary: `${input.sentence} A run already started finishes, so spend can pass the share by the runs in progress. Chat is outside the budget.`,
    formula: 'event investigations stop when AI spend (chat excluded) >= share x ceiling',
    inputs: [{ key: 'share', label: 'Share', value: display, source: 'budget.events_share' }],
    caveats: [
      'Alert spend counts toward the share; investigations of alerts keep the rest of the budget.',
      'Investigate or Reinvestigate on one case is never stopped by the share; a bulk Reinvestigate of Event activity is.',
    ],
  });
}

/** One figure of the noise flow's Event activity lane (SPEC 5.6). */
export function explainEventLaneFigure(input: {
  key: 'records' | 'clusters' | 'event_activity_open' | 'forwarded_on_signal';
  value: number;
}): Explanation {
  const text: Record<typeof input.key, { title: string; summary: string; source: string }> = {
    records: {
      title: 'Records from event feeds',
      summary: 'Records ingested from feeds declared as Events in this window, counted by the noise counters per hour.',
      source: 'noise counters events_ingested',
    },
    clusters: {
      title: 'Event clusters',
      summary: 'Clusters correlated from those records whose members all came from event feeds.',
      source: 'noise counters events_clustered',
    },
    event_activity_open: {
      title: 'Open Event activity',
      summary: 'Open cases built from event records that no signal sent to an investigation and nobody picked up, counted by the server now.',
      source: 'case store',
    },
    forwarded_on_signal: {
      title: 'Sent on a signal',
      summary: 'Event clusters a routing signal sent to an investigation, counted once per routing decision, never once per re-evaluation.',
      source: 'noise counters routing',
    },
  };
  const t = text[input.key];
  return textExplanation({
    metric: `event_lane_${input.key}`,
    title: t.title,
    value: input.value,
    display: count(input.value),
    summary: t.summary,
    inputs: [{ key: input.key, label: t.title, value: count(input.value), source: t.source }],
    caveats: ['Hours before the upgrade to 0.2.1 carry no split, so they are not counted here.'],
  });
}

/** The Alert reduction's stated basis (SPEC 5.6). */
export function alertReductionBasisText(basis: 'alert_feeds' | 'all_records', from: string | null): string {
  return basis === 'alert_feeds'
    ? `Counts records from every feed except those declared as Events, and the cases they opened${
        from ? `, from ${from}` : ''
      }. Event feeds are counted in Event activity.`
    : 'Counts every record ingested; no Events feed sent records in this window.';
}

/** One figure of the Event routing panel (SPEC 5.7). */
export function explainRoutingFigure(input: {
  key: 'forwarded' | 'no_signal' | 'deferred_share' | 'deferred_cap';
  value: number;
  days: number;
}): Explanation {
  const text: Record<typeof input.key, { title: string; summary: string; counter: string }> = {
    forwarded: {
      title: 'Sent on a signal',
      summary: 'Event clusters a routing signal sent to an investigation, under the highest-ranked signal that fired.',
      counter: 'routing.by_signal',
    },
    no_signal: {
      title: 'New event activity',
      summary: 'Event clusters no signal sent to an investigation, registered as Event activity.',
      counter: 'routing.no_signal',
    },
    deferred_share: {
      title: 'Stopped by the events share',
      summary: 'Event clusters a signal sent that waited because event investigations reached their share of the AI budget.',
      counter: 'routing.deferred_share',
    },
    deferred_cap: {
      title: 'Deferred by the per-poll cap',
      summary: 'Event clusters a signal sent that waited because the per-poll cap on automatic investigations was reached.',
      counter: 'routing.deferred_cap',
    },
  };
  const t = text[input.key];
  return textExplanation({
    metric: `routing_${input.key}`,
    title: t.title,
    value: input.value,
    display: count(input.value),
    summary: `${t.summary} Counted once per routing decision; a re-evaluation is never counted twice.`,
    inputs: [
      { key: input.key, label: t.title, value: count(input.value), source: `noise counters ${t.counter}` },
      { key: 'days', label: 'Days in the window', value: count(input.days), source: 'routing_by_day' },
    ],
    caveats: [
      'Hours before the upgrade to 0.2.1 carry no routing counters.',
      ...(input.key === 'forwarded'
        ? [
            'A cluster the events share or the per-poll cap held, and a later drain sent, is counted where it was held, not here.',
          ]
        : []),
    ],
  });
}
