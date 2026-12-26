/**
 * Round 19 (EVR, SPEC 5.3, 7.3): the waiting card's words for the events routing reasons,
 * "Why is this waiting?" with the recorded decision before today's walk, the six signals,
 * the events share line, and the Event activity tools under the card.
 */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CaseForwarding } from '@/lib/api-case-records';
import type { Case } from '@/lib/types';

import {
  AwaitingReason,
  EVENTS_SHARE_REASON_DAILY,
  EVENTS_SHARE_REASON_MONTHLY,
  ForwardingDetails,
  GATE_WORDS,
  NO_SIGNAL_REASON,
  awaitingWords,
} from '../AwaitingReason';

expect.extend(toHaveNoViolations);

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ username: 'analyst.one', hasPermission: () => true }),
}));
vi.mock('@/soc/router', () => ({ useNavigateOptional: () => vi.fn() }));

const NOW = Date.UTC(2026, 11, 12, 14, 32);

function activityCase(over: Partial<Case> & Record<string, unknown> = {}): Case {
  return {
    case_id: 'evt-1',
    status: 'new',
    origin_role: 'event',
    assignee: '',
    rule_ids: ['web-scan'],
    awaiting_reason: NO_SIGNAL_REASON,
    ...over,
  } as Case;
}

const SIGNALS: CaseForwarding['signals'] = [
  { signal: 'allowlist', state: 'not_fired', sentence: 'no rule is on the auto-forward allowlist', value: null, threshold: null },
  { signal: 'rule', state: 'not_fired', sentence: 'no event matched a detection rule mapped to ATT&CK techniques', value: 0, threshold: 1 },
  { signal: 'severity', state: 'not_fired', sentence: 'the highest event severity is low', value: 0, threshold: null },
  { signal: 'reputation', state: 'off', sentence: 'enrichment is off', value: null, threshold: null },
  { signal: 'anomaly', state: 'learning', sentence: 'the baseline for this hour of the week is still learning (120 of 504 observations)', value: 120, threshold: 504 },
  { signal: 'asset', state: 'not_applicable', sentence: 'the entity has no asset criticality', value: null, threshold: null },
];

function forwarding(over: Partial<CaseForwarding> = {}): CaseForwarding {
  return {
    case_id: 'evt-1',
    gate: 'no_signal',
    forwarded: false,
    dropped: false,
    sentence: 'Registered as a candidate: event clusters go to an investigation on a signal, and none fired.',
    routing_total: 35.7,
    risk_floor: 70,
    routing_gate_applied: false,
    routing_mode: 'signal',
    role_declared: true,
    forwarded_by: null,
    signals: SIGNALS,
    origin_role: 'event',
    events_share: {
      share: 0.6,
      applies: true,
      reached: false,
      reason: 'applies',
      window: 'daily',
      limit_usd: 6,
      spent_usd: 2,
      monthly_limit_usd: null,
    },
    recorded: {
      mode: 'signal',
      gate: 'no_signal',
      forwarded_by: null,
      fired: [],
      signals: [],
      rank: 0,
      role_declared: true,
      decided_at: '2026-12-12T09:15:00Z',
    },
    ...over,
  };
}

// I43: the Event activity tools are a lazy chunk. Load it once before the file, so a case's one
// second wait for them never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/pages/casedetail/records/EventActivityActions');
});

describe('awaitingWords for the events routing reasons', () => {
  it('maps the no-signal reason to the Console words, never the stored text', () => {
    const words = awaitingWords(NO_SIGNAL_REASON);
    expect(words).toMatch(/^No signal sent these events to an investigation\./);
    expect(words).toContain('a known bad address in the reputation cache');
    expect(words).not.toContain('no routing signal:');
  });

  it('words the daily share with the reset time in the viewer zone and UTC', () => {
    expect(awaitingWords(EVENTS_SHARE_REASON_DAILY, { zone: 'utc', now: NOW, decidedAtMs: NOW - 60_000 })).toBe(
      "Waiting for budget room. The day's AI spend reached the share of the budget kept for event clusters, so this starts when there is room again (after 00:00 UTC or when the budget is raised).",
    );
  });

  it('words the 30-day share', () => {
    expect(awaitingWords(EVENTS_SHARE_REASON_MONTHLY, { zone: 'utc', now: NOW })).toMatch(
      /share of the 30-day budget kept for event clusters, so this starts when the 30-day spend falls below the share/,
    );
  });

  it('says a share stop older than a day needs a person', () => {
    expect(awaitingWords(EVENTS_SHARE_REASON_DAILY, { now: NOW, decidedAtMs: NOW - 25 * 3_600_000 })).toBe(
      'The budget stopped this more than a day ago. Investigate to run it.',
    );
  });

  it('keeps the cap words for any other deferral', () => {
    expect(awaitingWords('deferred: per-tick auto-investigation cap reached; drains to investigation on a later poll')).toMatch(
      /^Waiting for a free investigation slot\./,
    );
  });

  it('adds the two gate words', () => {
    expect(GATE_WORDS.no_signal).toBe('No signal fired, so these events did not go to an investigation.');
    expect(GATE_WORDS.events_share).toBe("The day's AI spend reached the share of the budget kept for event clusters.");
  });
});

describe('ForwardingDetails', () => {
  it('shows the recorded decision first, then today', () => {
    render(<ForwardingDetails data={forwarding()} zone="utc" />);
    const recorded = screen.getByTestId('awaiting-recorded');
    expect(recorded).toHaveTextContent('At the time (12 Dec 2026, 09:15 UTC)');
    expect(recorded).toHaveTextContent(GATE_WORDS.no_signal);
    const today = screen.getByTestId('awaiting-today');
    expect(today).toHaveTextContent("With today's settings");
    expect(recorded.compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names the fired signals as recorded', () => {
    render(
      <ForwardingDetails
        data={forwarding({ gate: 'forwarded', recorded: { ...forwarding().recorded!, gate: 'signal', fired: ['asset', 'severity'] } })}
        zone="utc"
      />,
    );
    expect(screen.getByTestId('awaiting-recorded')).toHaveTextContent(
      'Signals that fired: High or critical event, Critical asset.',
    );
  });

  it('lists the six signals with a state word each and the server sentence as text', () => {
    render(<ForwardingDetails data={forwarding()} zone="utc" />);
    const list = screen.getByTestId('awaiting-signals');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('data-signal'))).toEqual([
      'allowlist',
      'rule',
      'severity',
      'reputation',
      'anomaly',
      'asset',
    ]);
    expect(items[4]).toHaveTextContent('Baseline anomaly (Learning): the baseline');
    expect(items[4]).toHaveTextContent('120 of 504 observations');
    // X6: the signal's name and its sentence are separated.
    expect(items[0]).toHaveTextContent('Allowlisted rule (Did not fire): no rule is on the auto-forward allowlist');
  });

  it('says each thing once: no repeated gate line or server sentence beside the list (X6)', () => {
    render(<ForwardingDetails data={forwarding()} zone="utc" />);
    const forwardingBox = screen.getByTestId('awaiting-forwarding');
    expect(within(forwardingBox).getAllByText(GATE_WORDS.no_signal)).toHaveLength(1);
    expect(forwardingBox).not.toHaveTextContent('Registered as a candidate');
    // Volume mode keeps the server sentence (no list carries it).
    render(
      <ForwardingDetails
        data={forwarding({ routing_mode: 'volume', signals: [], gate: 'risk_floor', sentence: 'Registered below the floor.', recorded: null })}
        zone="utc"
      />,
    );
    expect(screen.getByText('Registered below the floor.')).toBeInTheDocument();
  });

  it('says a held forward was held, never that it was sent (X1)', () => {
    const held = { ...forwarding().recorded!, gate: 'signal', forwarded_by: 'severity', fired: ['severity'], held: 'share' as const };
    const { rerender } = render(<ForwardingDetails data={forwarding({ gate: 'forwarded', recorded: held })} zone="utc" />);
    const line = screen.getByTestId('awaiting-recorded-gate');
    expect(line).toHaveTextContent(
      'A signal fired (High or critical event), but the investigation was held: event investigations had reached their share of the AI budget.',
    );
    expect(screen.getByTestId('awaiting-recorded')).not.toHaveTextContent('Sent to an investigation');
    // The per-poll cap.
    rerender(<ForwardingDetails data={forwarding({ gate: 'forwarded', recorded: { ...held, held: 'cap' } })} zone="utc" />);
    expect(screen.getByTestId('awaiting-recorded-gate')).toHaveTextContent(
      'but the investigation was held: the limit on automatic investigations per poll was reached.',
    );
    // A record written before `held`: the stored deferral tells.
    rerender(
      <ForwardingDetails
        data={forwarding({ gate: 'forwarded', recorded: { ...held, held: undefined } })}
        zone="utc"
        awaitingReason={EVENTS_SHARE_REASON_DAILY}
      />,
    );
    expect(screen.getByTestId('awaiting-recorded-gate')).toHaveTextContent('held: event investigations had reached');
  });

  it('names a push source and draws the recorded signal states (X18)', () => {
    render(
      <ForwardingDetails
        data={forwarding({
          gate: 'unknown',
          unknown_reason: 'push_source',
          sentence: "This case's events came from a push source, which cannot be read back.",
          signals: [],
          events_share: null,
          routing_total: null,
          risk_floor: null,
          recorded: {
            ...forwarding().recorded!,
            signals: [
              { signal: 'anomaly', state: 'learning', value: 0, threshold: 504 },
              { signal: 'reputation', state: 'off', value: null, threshold: null },
            ],
          },
        })}
        zone="utc"
      />,
    );
    const box = screen.getByTestId('awaiting-forwarding');
    expect(box).toHaveTextContent("Push sources cannot be read back, so today's walk is not available.");
    expect(box).not.toHaveTextContent('no longer');
    expect(within(box).queryAllByText(/push source, which cannot be read back/)).toHaveLength(0);
    const list = screen.getByTestId('awaiting-recorded-signals');
    expect(list).toHaveTextContent('Baseline anomaly: Learning');
    expect(list).toHaveTextContent('Known bad address: Off');
  });

  it('keeps the routing line out of signal mode and in volume mode', () => {
    const { rerender } = render(<ForwardingDetails data={forwarding()} zone="utc" />);
    expect(screen.queryByTestId('awaiting-routing')).not.toBeInTheDocument();
    rerender(<ForwardingDetails data={forwarding({ routing_mode: 'volume', signals: [], gate: 'risk_floor' })} zone="utc" />);
    expect(screen.getByTestId('awaiting-routing')).toHaveTextContent('Routing score 35.7 against a floor of 70');
  });

  it('states the events share for an event cluster', () => {
    render(<ForwardingDetails data={forwarding()} zone="utc" />);
    expect(screen.getByTestId('awaiting-share')).toHaveTextContent(
      "Event investigations can start until today's AI spend reaches $6.00 (60% of $10.00).",
    );
  });

  it('renders a hostile sentence as text', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const { container } = render(
      <ForwardingDetails data={forwarding({ signals: [{ ...SIGNALS[0], sentence: hostile }] })} zone="utc" />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(hostile, { exact: false })).toBeInTheDocument();
  });

  it('reads today alone for a case routed before 0.2.1', () => {
    render(<ForwardingDetails data={forwarding({ recorded: null })} zone="utc" />);
    expect(screen.queryByTestId('awaiting-recorded')).not.toBeInTheDocument();
    expect(screen.getByText("This reading uses today's settings.")).toBeInTheDocument();
  });
});

describe('AwaitingReason on an Event activity case', () => {
  it('opens "Why is this waiting?" and shows the tools', async () => {
    const load = vi.fn(async () => forwarding());
    const { container } = render(<AwaitingReason caseRecord={activityCase()} load={load} />);
    expect(screen.getByText(/^No signal sent these events/)).toBeInTheDocument();
    expect(await screen.findByTestId('event-activity-actions')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Why is this waiting?' }));
    await waitFor(() => expect(screen.getByTestId('awaiting-recorded')).toBeInTheDocument());
    expect(load).toHaveBeenCalledWith('evt-1', expect.anything());
    expect(await axe(container)).toHaveNoViolations();
  });

  it('passes a module case to the tools, which do not offer the allowlist (DEMO-2)', async () => {
    render(<AwaitingReason caseRecord={activityCase({ rule_ids: ['endpoint'] })} ruleIsModule />);
    expect(await screen.findByTestId('event-activity-module-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
  });

  it('passes a pending triage read to the tools, which wait for it (leftover L4)', async () => {
    render(<AwaitingReason caseRecord={activityCase()} ruleKindPending />);
    expect(await screen.findByRole('button', { name: /Send this rule/ })).toBeDisabled();
  });

  it('shows no tools for a share-deferred cluster (it is in Active)', async () => {
    render(<AwaitingReason caseRecord={activityCase({ awaiting_reason: EVENTS_SHARE_REASON_DAILY })} />);
    expect(screen.getByText(/^Waiting for budget room\./)).toBeInTheDocument();
    // X14: the sentence says "Waiting" itself, so no "Waiting:" label is added before it.
    expect(screen.getByTestId('awaiting-words')).not.toHaveTextContent('Waiting: Waiting');
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('event-activity-actions')).not.toBeInTheDocument();
  });
});
