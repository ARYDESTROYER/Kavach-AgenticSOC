/**
 * SummaryPanel: the case Summary tab (Round 17; redrawn as a visual overview in Round 18).
 *
 * The Situation band leads (D5): the AI's verdict and confidence drawn against the
 * auto-close bar of today's policy with who settled the case, the risk's composition and
 * the SLA clock. Then the AI summary (the model's own reading, G17, the recommended action,
 * the logs it queried and its key findings), the Response strip, the Attack chain, the
 * Activity lanes, the Scope and the Related cases. Every module but the AI summary holds a
 * graphic (`role="img"` with a full-reading name and a hidden list); colour is never alone.
 * A pending review sample and an investigation error are notices above the grid. Every
 * case-derived value renders as text (#9); the Summary never decides (#3).
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import type { ComponentProps, ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { SlaReadingWire } from '@/lib/explain/sla';
import type { Case, CaseRationale, InvestigationView } from '@/lib/types';
import type { RunbookRun } from '@/lib/types-runbooks';

import { getCaseEvents } from '@/lib/api-case-records';

import { REVIEW_BAND_TEXT } from '../../review/review-plan';
import { RECOMMENDED_ACTION_LABEL, aiRunLine } from '../AiSummaryModule';
import { SummaryPanel } from '../SummaryPanel';

expect.extend(toHaveNoViolations);

// The Summary's own events read (D2): answered per test; never called without `canReadEvents`.
vi.mock('@/lib/api-case-records', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-case-records')>()),
  getCaseEvents: vi.fn(),
}));
const getCaseEventsMock = vi.mocked(getCaseEvents);

/** An events page for case c1: pnair's sign-ins on two VPN hosts from two addresses. */
const EVENTS = {
  case_id: 'c1',
  available: true,
  reason: null,
  returned: 3,
  expected: 3,
  truncated: false,
  limit: 50,
  next_cursor: null,
  rows: [
    { id: 'e1', ts: '2026-11-03T08:05:00Z', source_ip: '10.0.0.5', user: 'pnair', host: 'vpn01', severity: 70 },
    { id: 'e2', ts: '2026-11-03T08:06:00Z', source_ip: '10.0.0.5', user: 'pnair', host: 'vpn02', severity: 70 },
    { id: 'e3', ts: '2026-11-03T08:07:00Z', source_ip: '10.0.0.6', user: 'pnair', host: 'vpn01', severity: 40 },
  ],
};

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const INPUTS = {
  event_count: 3,
  span_seconds: 120,
  effective_window_seconds: 120,
  rate_per_minute: 1.5,
  velocity_rule: 'rate',
  rule_values: ['ssh_bruteforce'],
  rule_type_count: 1,
  reputation_input: 0,
  reputation_source: 'not_ip_entity',
  asset_value: 0,
  asset_match: 'none',
  weights: { volume: 0.25, velocity: 0.2, reputation: 0.3, diversity: 0.15, asset_criticality: 0.1 },
  total_weight: 1,
  zero_weight_fallback: false,
  refs: { volume: 50, velocity: 10, diversity: 5 },
  scored_at: '2026-11-03T08:08:00Z',
  inputs_version: 1,
};

const CASE = {
  case_id: 'c1',
  status: 'escalated',
  verdict: 'TRUE_POSITIVE',
  risk_score: 40,
  confidence: 0.9,
  assignee: 'lee',
  recommended_action: 'Reset the affected credentials and monitor for re-use.',
  summary: 'Repeated failed logons from 10.0.0.5. Then a success from a new ASN.',
  rule_ids: ['ssh_bruteforce'],
  source_name: 'IBM QRadar SIEM',
  severity_band: 'high',
  decision_by: 'system',
  mitre: ['T1110'],
  member_event_keys: ['k1', 'k2', 'k3'],
  entity: { type: 'user', value: 'pnair' },
  trigger_reason: { mode: 'every', severity_min: 70, severity_max: 70 },
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  created_at: '2026-11-03T08:08:00Z',
  history: [{ event: 'decision', status: 'needs_human', decision_by: 'system', escalate: true, ts: '2026-11-03T08:09:00Z' }],
  risk_breakdown: { volume: 35.26, velocity: 15, reputation: 0, diversity: 20, asset_criticality: 0, total: 14.8, inputs: INPUTS },
} as unknown as Case;

const RATIONALE = {
  case_id: 'c1',
  reasoning:
    'Five failed logons then a success from a new ASN. The pattern matches credential stuffing. The account has no travel on file. Recommend a reset.',
  decision_rationale: 'No confident close decision; routing to human (fail-safe).',
  tools: [{ tool: 'es_query', query: 'user : "pnair"', summary: '3 event(s) matched; returning 3.' }],
  evidence: [
    { summary: 'Five failed sign-ins from one address. Then a success.', event_ids: ['e1', 'e2'] },
    { summary: 'No match in the threat feeds for the address.', event_ids: [] },
  ],
} as unknown as CaseRationale;

const RUN = {
  run_id: 'run-1',
  status: 'active',
  title: 'Account compromise',
  version: 3,
  attached_at: '2026-11-01T09:00:00Z',
  snapshot: {
    steps: [
      { id: 's1', phase: 'triage', title: 'Confirm the sign-in', kind: 'check', required: true },
      { id: 's2', phase: 'investigate', title: 'Reputation of the sign-in IP', kind: 'lookup', required: true },
      { id: 's3', phase: 'contain', title: 'Reset the password', kind: 'action', required: true },
    ],
  },
  steps: { s1: { status: 'done' } },
} as unknown as RunbookRun;

const SLA: SlaReadingWire = {
  clock: 'response',
  start_at: '2026-11-03T08:08:00Z',
  anchor: 'created',
  responded_at: null,
  target_minutes: 120,
  due_at: '2026-11-03T10:08:00Z',
  elapsed_minutes: 3000,
  state: 'breached',
  priority: 'P3',
  priority_source: 'priority_matrix',
  running: true,
  breached: true,
  clocks: {
    response: { target_minutes: 120, start_at: '2026-11-03T08:08:00Z', due_at: '2026-11-03T10:08:00Z', stopped_at: null, stop_source: null, elapsed_minutes: 3000, running: true, state: 'breached' },
    resolution: null,
  },
  computed_by: 'server',
};

const MITRE = {
  techniques: [{ id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] }],
  total: 1,
};

function renderSummary(c: Case = CASE, extra: Partial<ComponentProps<typeof SummaryPanel>> = {}) {
  return render(
    <SummaryPanel
      c={c}
      rationale={RATIONALE}
      onOpenTab={vi.fn()}
      onOpenSection={vi.fn()}
      policy={{ enabled: false, min_confidence: 0.95, max_risk_score: 10 }}
      serverSla={SLA}
      triageMitre={MITRE}
      {...extra}
    />,
  );
}

const run = (state: InvestigationView['state']) =>
  ({ run_id: 'r1', case_id: 'c1', state, phase: 'investigating', trigger: 'manual' }) as unknown as InvestigationView;

describe('SummaryPanel: the visual case Summary (Round 18)', () => {
  it('reads its modules in one order inside the first block: the Situation band first (D5)', () => {
    renderSummary(CASE, {
      runbookRun: RUN,
      onOpenRunbook: vi.fn(),
      triageRelated: [{ case_id: 'c2', case_number: 'CASE-2', title: 'Earlier sign-ins', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] }],
    });
    const first = screen.getByTestId('case-tab-first');
    const modules = Array.from(first.querySelectorAll('[data-summary-module]'));
    expect(modules.map((m) => m.getAttribute('data-summary-module'))).toEqual([
      'situation',
      'ai-summary',
      'response',
      'attack-chain',
      'activity',
      'scope',
      'related',
    ]);
    // The band is a region named "Situation"; every other module is named by its h3.
    expect(modules[0]).toHaveAccessibleName('Situation');
    expect(modules.slice(1).map((m) => m.querySelector('h3')?.textContent)).toEqual([
      'AI summary',
      'Response',
      'Attack chain',
      'Activity',
      'Scope',
      'Related cases',
    ]);
    for (const m of modules.slice(1)) expect(m).toHaveAttribute('aria-labelledby', m.querySelector('h3')?.id);
  });

  it('draws a graphic with a full-reading name in every module but the AI summary (A1)', () => {
    renderSummary(CASE, {
      runbookRun: RUN,
      onOpenRunbook: vi.fn(),
      triageRelated: [{ case_id: 'c2', case_number: 'CASE-2', title: 't', verdict: 'FALSE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] }],
    });
    for (const m of document.querySelectorAll('[data-summary-module]')) {
      const id = m.getAttribute('data-summary-module');
      // A data graphic is marked as one; a provenance tag's icon never counts.
      const graphics = Array.from(m.querySelectorAll('[data-summary-graphic]'));
      if (id === 'ai-summary') {
        expect(graphics).toHaveLength(0);
        continue;
      }
      expect(graphics.length, `${id} has a graphic`).toBeGreaterThan(0);
      for (const g of graphics) {
        expect(g).toHaveAttribute('role', 'img');
        expect(g.hasAttribute('data-provenance')).toBe(false);
        expect((g.getAttribute('aria-label') ?? '').length, `${id} names its graphic`).toBeGreaterThan(10);
      }
    }
  });

  it('draws the instruments behind the header chips: verdict and confidence against the bar, risk parts, SLA (D1)', () => {
    renderSummary();
    const band = screen.getByTestId('summary-situation');
    expect(within(band).getByTestId('summary-verdict-word')).toHaveTextContent('True positive');
    expect(within(band).getByTestId('summary-confidence')).toHaveTextContent('90%');
    // True-positive auto-close is off today: the track is hatched and has no bar.
    const meter = within(band).getByTestId('summary-gate-meter');
    expect(meter).toHaveAttribute('role', 'img');
    expect(meter).toHaveAttribute('data-gate', 'off');
    // Only the part past the confidence is hatched; the confidence itself is solid.
    const hatch = within(band).getByTestId('summary-gate-hatch');
    expect(hatch.style.backgroundImage).toContain('repeating-linear-gradient');
    expect(hatch.style.left).toBe('90%');
    expect(meter.style.backgroundImage).toBe('');
    expect(within(band).queryByTestId('summary-gate-bar')).toBeNull();
    // One caption line; the whole sentence is its title and the decision explainer's.
    const caption = within(band).getByTestId('summary-gate-caption');
    expect(caption).toHaveTextContent("Auto-close off for true positives · today's policy");
    expect(caption).toHaveAttribute('title', "True-positive auto-close is off in today's policy. A person decides.");
    // The decision line is the code's record in words, never the AI's (#3).
    expect(within(band).getByTestId('decision-line')).toHaveTextContent(/^Sent to an analyst by the case policy$/);
    // Risk: the stored score and five parts that add up to it.
    expect(within(band).getByTestId('summary-risk-score')).toHaveTextContent('40');
    const legend = within(band).getByTestId('summary-risk-legend');
    expect(Array.from(legend.querySelectorAll('[data-legend-factor]')).map((li) => li.getAttribute('data-legend-factor'))).toEqual([
      'volume',
      'velocity',
      'diversity',
      'reputation',
      'asset_criticality',
    ]);
    expect(within(band).getByTestId('summary-risk-bar')).toHaveAccessibleName(/^Risk 40 out of 100, medium: volume 8\.8, velocity 3, diversity 3, reputation 0, asset criticality 0\.$/);
    // SLA: the header's phrase, and the clock's bar past its target, broken past four times.
    expect(within(band).getByTestId('summary-sla-headline')).toHaveTextContent(/^Response overdue by/);
    const response = within(band).getByTestId('summary-sla-response');
    expect(response).toHaveAttribute('data-sla-row-state', 'breached');
    // Past its target the row's label names the target; the tick carries no label that
    // could hang into the next row.
    expect(response).toHaveTextContent(/^Response · 2h target/);
    expect(within(band).getByTestId('summary-sla-response-target')).toBeEmptyDOMElement();
  });

  it('marks the bar and the ceiling of today\'s policy, and states the combined result', () => {
    renderSummary({ ...CASE, verdict: 'FALSE_POSITIVE', confidence: 0.6, risk_score: 22 } as unknown as Case, {
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    });
    expect(screen.getByTestId('summary-gate-bar')).toHaveTextContent('bar 85%');
    expect(screen.getByTestId('summary-risk-ceiling')).toHaveTextContent('ceiling 30');
    expect(screen.getByTestId('summary-gate-meter')).toHaveAttribute('data-gate-result', 'held');
    expect(screen.getByTestId('summary-gate-caption')).toHaveTextContent("Below bar 85% · today's policy");
    expect(screen.getByTestId('summary-gate-caption')).toHaveAttribute(
      'title',
      "Held for a person by today's policy: confidence 60% is below the 85% bar; risk 22 is at or below the 30 ceiling.",
    );
    // The reading sits in the decision explainer, which reads the recorded gate.
    expect(screen.getByTestId('summary-gate-caption').closest('[data-explain-trigger]')).not.toBeNull();
  });

  it("leads a person's close with the person, the code's routing muted under it, and the agreement", () => {
    const c = {
      ...CASE,
      status: 'resolved',
      decision_by: 'analyst',
      disposition: 'true_positive',
      history: [
        { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:09:00Z', rationale: 'No confident close decision; routing to human (fail-safe).' },
        { event: 'analyst_action', action: 'set_disposition', analyst: 'asha.iyer', disposition: 'true_positive', ts: '2026-11-03T10:00:00Z' },
        { event: 'analyst_action', action: 'resolve', analyst: 'asha.iyer', ts: '2026-11-03T10:00:00Z' },
      ],
      status_history: [{ from_status: 'escalated', to_status: 'resolved', at: '2026-11-03T10:00:00Z', by: 'asha.iyer' }],
    } as unknown as Case;
    renderSummary(c, { onOpenDecisionRecord: vi.fn() });
    expect(screen.getByTestId('summary-decision')).toHaveAttribute('data-decided-by', 'analyst');
    // One row: the person, then the agreement as a mark; what the code did before is the
    // record's (and the line's title), never a second paragraph.
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^Resolved by asha\.iyer$/);
    expect(screen.getByTestId('decision-line').getAttribute('title')).toMatch(/Before that: /);
    expect(screen.queryByTestId('decision-secondary')).toBeNull();
    expect(screen.getByTestId('decision-agreement')).toHaveTextContent('agrees with AI');
    // Once a person has decided, "a person decides" is never said.
    expect(screen.getByTestId('summary-situation')).not.toHaveTextContent('A person decides');
  });

  it('opens the Decision record from "View record", naming the automation applied', () => {
    const onOpenDecisionRecord = vi.fn();
    renderSummary({ ...CASE, automation_actions: [{ action: 'tag', detail: 'tag=vpn', rule_id: 'r1' }] } as unknown as Case, {
      onOpenDecisionRecord,
    });
    const view = screen.getByTestId('summary-view-record');
    expect(view).toHaveTextContent('View record · 1 automation');
    expect(view).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(view);
    expect(onOpenDecisionRecord).toHaveBeenCalledWith(view);
  });

  it('never says the AI closed a case: an automatic close is the case policy\'s (#3)', () => {
    renderSummary(
      {
        ...CASE,
        verdict: 'FALSE_POSITIVE',
        status: 'closed',
        decision_by: 'agent',
        history: [{ event: 'decision', status: 'closed', decision_by: 'agent', ts: '2026-11-03T08:09:00Z' }],
      } as unknown as Case,
      {
        policy: { enabled: true, min_confidence: 0.85, max_risk_score: 60 },
        rationale: {
          case_id: 'c1',
          reasoning: 'A known scanner.',
          decision_rationale: 'FALSE_POSITIVE auto-closed: confidence 0.90 >= 0.85 and risk 40.0 <= 60.0; objection window 1440m.',
        } as unknown as CaseRationale,
      },
    );
    const band = screen.getByTestId('summary-situation');
    expect(within(band).getByTestId('decision-line')).toHaveTextContent(/^Closed automatically by the case policy$/);
    expect(band).not.toHaveTextContent(/closed by the AI|AI closed/i);
  });

  it('says a close at the opening in one line, with the recorded time, never a padded minute', () => {
    renderSummary(
      {
        ...CASE,
        verdict: 'FALSE_POSITIVE',
        status: 'closed',
        decision_by: 'agent',
        created_at: '2026-11-03T08:08:00Z',
        status_history: [{ from_status: 'new', to_status: 'closed', at: '2026-11-03T08:08:00Z', by: 'agent' }],
        history: [{ event: 'decision', status: 'closed', decision_by: 'agent', ts: '2026-11-03T08:08:00Z' }],
      } as unknown as Case,
      { policy: { enabled: true, min_confidence: 0.85, max_risk_score: 60 } },
    );
    const clock = screen.getByTestId('summary-case-clock');
    expect(clock).toHaveAttribute('data-clock-form', 'instant');
    expect(screen.getByTestId('summary-clock-headline')).toHaveTextContent('Closed at opening');
    expect(clock).toHaveTextContent('Opened and closed automatically by the case policy at 08:08 UTC');
    expect(clock).not.toHaveTextContent('08:09');
    // The combined marker says both rows; they are not listed again under it.
    expect(screen.queryByTestId('summary-clock-legend')).toBeNull();
    expect(within(clock).getByTestId('summary-clock-graphic')).toHaveAccessibleName(/Case opened; Closed automatically by the case policy\.$/);
  });

  it('leads the AI summary with the model reading in at most three sentences, never the code text (G17)', () => {
    renderSummary();
    const ai = screen.getByTestId('summary-ai-summary');
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent(
      /^Five failed logons then a success from a new ASN\. The pattern matches credential stuffing\. The account has no travel on file\.$/,
    );
    expect(ai).not.toHaveTextContent('Recommend a reset');
    expect(ai).not.toHaveTextContent('routing to human');
    expect(screen.getByTestId('summary-ai-text')).toHaveClass('text-base', 'font-medium');
    // The recommendation is one pill while the case is open.
    // It wraps (two lines at most), never cut to one.
    const recommended = screen.getByTestId('summary-recommended');
    expect(recommended).toHaveTextContent(`${RECOMMENDED_ACTION_LABEL}: ${CASE.recommended_action}`);
    expect(recommended.querySelector('.truncate')).toBeNull();
    expect(recommended.querySelector('.line-clamp-2')).not.toBeNull();
    // The logs the AI queried, in a code fence, with the count it matched.
    const logs = screen.getByTestId('summary-logs-queried');
    expect(logs).toHaveTextContent('Logs queried');
    expect(logs.querySelector('code')).toHaveTextContent('user : "pnair"');
    expect(logs).toHaveTextContent('3 events matched');
  });

  it('lists the key findings with Found or Clear in words, and opens Evidence on a finding\'s events', () => {
    const onShowEvents = vi.fn();
    renderSummary(CASE, { onShowEvents });
    const findings = screen.getByTestId('summary-findings');
    const items = within(findings).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAttribute('data-finding', 'found');
    expect(items[0]).toHaveTextContent('FoundFive failed sign-ins from one address.');
    expect(items[1]).toHaveAttribute('data-finding', 'clear');
    expect(items[1]).toHaveTextContent('Clear');
    fireEvent.click(within(items[0]).getByRole('button', { name: '2 cited events, show them on Evidence' }));
    expect(onShowEvents).toHaveBeenCalledWith(['e1', 'e2']);
  });

  it('falls back to the summary the investigation wrote, and never to the decision text', () => {
    renderSummary(CASE, { rationale: { case_id: 'c1', reasoning: '', decision_rationale: 'CODE TEXT' } as unknown as CaseRationale });
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent('Repeated failed logons from 10.0.0.5. Then a success from a new ASN.');
    expect(screen.getByTestId('summary-ai-summary')).not.toHaveTextContent('CODE TEXT');
  });

  it('shows the recommendation once when it says what the summary says', () => {
    renderSummary({ ...CASE, recommended_action: 'Five failed logons then a success from a new ASN' } as unknown as Case, {
      rationale: { case_id: 'c1', reasoning: 'Five failed logons then a success from a new ASN.' } as unknown as CaseRationale,
    });
    expect(screen.queryByTestId('summary-recommended')).toBeNull();
  });

  it('says a case the AI has not assessed so: untagged, "Awaiting AI", no meter', () => {
    const pending = { ...CASE, verdict: undefined, decision_by: undefined, history: [], summary: 'Candidate awaiting analysis: queued for the investigator.' } as unknown as Case;
    const { unmount } = renderSummary(pending, { rationale: null });
    const ai = screen.getByTestId('summary-ai-summary');
    expect(within(ai).getByRole('heading', { level: 3 })).toHaveTextContent(/^Summary$/);
    expect(ai.querySelector('[data-provenance]')).toBeNull();
    expect(ai).toHaveTextContent('The AI has not assessed this case yet.');
    expect(ai).toHaveTextContent('Candidate awaiting analysis');
    expect(screen.getByTestId('summary-verdict-word')).toHaveTextContent('Awaiting AI');
    expect(screen.queryByTestId('summary-gate-meter')).toBeNull();
    expect(screen.getByTestId('decision-line')).toHaveTextContent(/^No decision yet$/);
    expect(screen.queryByTestId('summary-view-record')).toBeNull();
    unmount();
    renderSummary({ ...pending, status: 'closed' } as unknown as Case, { rationale: null });
    expect(screen.getByTestId('summary-ai-summary')).toHaveTextContent('The AI did not assess this case.');
  });

  it('shows no recommendation and no next step on a case that ended, and still the runbook strip', () => {
    renderSummary({ ...CASE, status: 'closed', decision_by: 'analyst' } as unknown as Case, { runbookRun: RUN, onOpenRunbook: vi.fn() });
    expect(screen.queryByTestId('summary-recommended')).toBeNull();
    expect(screen.queryByTestId('summary-next-step')).toBeNull();
    expect(screen.getByTestId('summary-response-strip')).toBeInTheDocument();
  });

  it('says a queued or running AI run in the queue words, and that the reading is from the last run', () => {
    const { rerender } = renderSummary(CASE, { aiRun: run('running') });
    expect(screen.getByTestId('summary-ai-run')).toHaveTextContent('AI investigation running. This summary is from the last completed run.');
    rerender(
      <TooltipProvider>
        <SummaryPanel c={CASE} rationale={RATIONALE} aiRun={run('queued')} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('summary-ai-run')).toHaveTextContent(/^AI investigation waiting\./);
    expect(screen.getByTestId('summary-ai-run')).not.toHaveAttribute('aria-live');
    expect(aiRunLine(run('running'), false)).toBe('AI investigation running. Its reading appears here when it completes.');
    expect(aiRunLine(run('finished'), true)).toBeNull();
    expect(aiRunLine(null, true)).toBeNull();
  });

  it('starts with the review note on a pending auto-close sample', () => {
    renderSummary(CASE, { reviewPending: true });
    const note = screen.getByTestId('summary-review-note');
    expect(note).toHaveTextContent(REVIEW_BAND_TEXT);
    expect(note).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('case-tab-first').firstElementChild).toBe(note);
  });

  it('shows an investigation error as a destructive alert above the grid', () => {
    renderSummary({ ...CASE, error: 'The model timed out.' } as unknown as Case);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Investigation error');
    expect(alert).toHaveTextContent('The model timed out.');
    expect(Boolean(alert.compareDocumentPosition(screen.getByTestId('summary-grid')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it('links each module to the tab or section that holds the whole of it', () => {
    const onOpenTab = vi.fn();
    const onOpenSection = vi.fn();
    const onOpenRunbook = vi.fn();
    renderSummary(CASE, {
      onOpenTab,
      onOpenSection,
      runbookRun: RUN,
      onOpenRunbook,
      triageRelated: [{ case_id: 'c2', case_number: 'CASE-2', title: 't', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] }],
    });
    fireEvent.click(screen.getByTestId('summary-link-investigation'));
    fireEvent.click(screen.getByTestId('summary-link-activity'));
    expect(onOpenTab.mock.calls.map(([tab]) => tab)).toEqual(['investigation', 'collab']);
    fireEvent.click(screen.getByTestId('summary-link-threat'));
    fireEvent.click(screen.getByTestId('summary-link-entities'));
    fireEvent.click(screen.getByTestId('summary-link-related'));
    expect(onOpenSection.mock.calls).toEqual([
      ['evidence', 'threat-context'],
      ['evidence', 'entities'],
      ['evidence', 'related-cases'],
    ]);
    fireEvent.click(screen.getByTestId('summary-link-response'));
    fireEvent.click(screen.getByTestId('summary-open-step'));
    expect(onOpenRunbook.mock.calls).toEqual([[null], ['s2']]);
    // Every title-row link is the Console's one panel link (SEAM-4): primary words, an
    // arrow that is decorative, never the muted ink of an in-body link.
    for (const id of ['summary-link-investigation', 'summary-link-activity', 'summary-link-related']) {
      const link = screen.getByTestId(id);
      expect(link).toHaveAttribute('data-panel-link');
      expect(link).toHaveClass('text-primary');
      expect(link).not.toHaveClass('text-muted-foreground');
    }
    expect(screen.getByTestId('summary-link-investigation')).toHaveAttribute('aria-keyshortcuts', 'Alt+3');
    expect(screen.getByTestId('summary-link-response')).toHaveAttribute('aria-keyshortcuts', 'Alt+4');
    expect(screen.getByTestId('summary-link-activity')).toHaveAttribute('aria-keyshortcuts', 'Alt+5');
  });

  it('opens a related case and the campaign', () => {
    const onOpenCase = vi.fn();
    const onOpenCampaign = vi.fn();
    renderSummary(CASE, {
      onOpenCase,
      onOpenCampaign,
      triageRelated: [{ case_id: 'c2', case_number: 'CASE-000002', title: 'Earlier', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity', 'same_rule'] }],
      campaign: { id: 'cmp', name: 'Spray wave', status: 'open', case_ids: ['c1', 'c2'], case_count: 2, entities: [], mitre: [], severity_rollup: null, first_seen: null, last_seen: null, created_at: '' },
    });
    const related = screen.getByTestId('summary-related');
    expect(within(related).getByTestId('summary-related-mix')).toHaveAccessibleName('1 related case: 1 true positive.');
    expect(related).toHaveTextContent('Same user · same rule · Closed');
    fireEvent.click(within(related).getByRole('button', { name: 'CASE-000002' }));
    expect(onOpenCase).toHaveBeenCalledWith('c2');
    // The campaign is one named chip (never an empty control).
    const chip = screen.getByTestId('summary-campaign');
    expect(chip).toHaveAccessibleName('Part of campaign: Spray wave, 2 cases. Open campaigns.');
    fireEvent.click(chip);
    expect(onOpenCampaign).toHaveBeenCalledTimes(1);
    // A handful of related cases draws one dot each, never a long bar.
    expect(within(related).getByTestId('summary-related-mix')).toHaveAttribute('data-mix', 'dots');
  });

  it('renders hostile values as text, never markup (#9)', () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const { container } = renderSummary(
      {
        ...CASE,
        summary: hostile,
        recommended_action: `Do ${hostile}`,
        entity: { type: 'user', value: hostile },
        trigger_reason: { sentence: `Trigger ${hostile}` },
        rule_ids: [hostile],
        error: hostile,
        history: [{ event: 'analyst_action', action: 'acknowledge', analyst: hostile, ts: '2026-11-03T08:10:00Z' }],
      } as unknown as Case,
      {
        rationale: { case_id: 'c1', reasoning: `Reading ${hostile}`, evidence: [{ summary: `Finding ${hostile}` }], tools: [{ tool: 'es_query', query: hostile }] } as unknown as CaseRationale,
        triageRelated: [{ case_id: 'c2', case_number: hostile, title: hostile, verdict: null, status: null, created_at: null, relationship: [] }],
      },
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('summary-ai-text')).toHaveTextContent(`Reading ${hostile}`);
    expect(screen.getByTestId('summary-findings')).toHaveTextContent(`Finding ${hostile}`);
    expect(screen.getByTestId('summary-logs-queried')).toHaveTextContent(hostile);
    expect(screen.getByTestId('summary-scope')).toHaveTextContent(hostile);
    expect(screen.getByTestId('summary-clock-legend')).toHaveTextContent(hostile);
    expect(screen.getByTestId('summary-related')).toHaveTextContent(hostile);
  });

  it('offers "All related" only when Evidence has related cases to list (LIVE-1)', () => {
    // With only a campaign there is no related case on Evidence to open: the campaign has
    // its own link, and "All related" would land on nothing.
    renderSummary(CASE, {
      onOpenSection: vi.fn(),
      onOpenCampaign: vi.fn(),
      campaign: { id: 'cmp', name: 'Spray wave', status: 'open', case_ids: ['c1', 'c2'], case_count: 2, entities: [], mitre: [], severity_rollup: null, first_seen: null, last_seen: null, created_at: '' },
    });
    expect(screen.getByTestId('summary-related')).toBeInTheDocument();
    expect(screen.queryByTestId('summary-link-related')).toBeNull();
  });

  it('names a campaign without a name from what ties it together', () => {
    renderSummary(CASE, {
      onOpenCampaign: vi.fn(),
      campaign: { id: 'campaign-fe2d', name: '', status: 'open', case_ids: ['c1', 'c2'], case_count: 2, entities: [{ entity_type: 'user', value: 'vpatel' }], mitre: ['T1566', 'T1078'], severity_rollup: null, first_seen: null, last_seen: null, created_at: '' },
    });
    const chip = screen.getByTestId('summary-campaign');
    expect(chip).toHaveTextContent('Campaign of 2 cases: user vpatel, T1566 and T1078');
    expect(chip).toHaveAccessibleName(/^Part of campaign: Campaign of 2 cases: user vpatel, T1566 and T1078/);
  });

  it('marks findings by the verdict: never an alarm on a benign case, one finding under the reading', () => {
    const fp = { ...CASE, verdict: 'FALSE_POSITIVE' } as unknown as Case;
    renderSummary(fp, {
      rationale: { ...RATIONALE, evidence: [{ summary: 'Scanner activity on 203.0.113.72.', event_ids: [] }] } as unknown as CaseRationale,
    });
    const findings = screen.getByTestId('summary-findings');
    expect(findings).toHaveAttribute('data-findings-layout', 'inline');
    const item = within(findings).getByRole('listitem');
    expect(item).toHaveAttribute('data-finding-tone', 'finding');
    expect(item).toHaveTextContent(/^FindingScanner activity/);
    expect(item.querySelector('.text-high-text')).toBeNull();
  });

  it('labels every module in sentence case, without tracked capitals or cards', () => {
    const { container } = renderSummary();
    expect(container.querySelectorAll('.uppercase, .tracking-tight, .tracking-wide')).toHaveLength(0);
    expect(container.querySelector('.rounded-xl.border')).toBeNull();
  });

  it('has no automated accessibility violations, in the light and the dark theme', async () => {
    getCaseEventsMock.mockResolvedValue(EVENTS as never);
    for (const theme of ['light', 'dark']) {
      document.documentElement.setAttribute('data-theme', theme);
      const { container, unmount } = renderSummary(CASE, {
        runbookRun: RUN,
        onOpenRunbook: vi.fn(),
        reviewPending: true,
        onOpenDecisionRecord: vi.fn(),
        onOpenBuildStory: vi.fn(),
        onShowEvents: vi.fn(),
        triageMitre: {
          techniques: [
            { id: 'T1078', name: 'Valid Accounts', tactics: ['Stealth', 'Persistence', 'Privilege Escalation', 'Initial Access'] },
          ],
          total: 3,
        },
        triageRelated: [{ case_id: 'c2', case_number: 'CASE-2', title: 't', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['same_entity'] }],
        aiRun: run('running'),
        // The events read, so the Scope's flow (with its Copy and Ask AI buttons) and the
        // detection ticks are measured too (A11Y-1: the flow was an image around buttons).
        canReadEvents: true,
      });
      await screen.findByTestId('summary-scope-flow');
      // The detection lane's ticks are drawn from the read as well.
      expect(screen.getByTestId('summary-detection-lane')).toHaveAttribute('data-lane-source', 'events');
      expect(await axe(container)).toHaveNoViolations();
      unmount();
    }
    document.documentElement.removeAttribute('data-theme');
  });

  it('draws the Scope flow as a group whose buttons a screen reader reaches, the connector the image (A11Y-1)', async () => {
    getCaseEventsMock.mockResolvedValue(EVENTS as never);
    renderSummary({ ...CASE, entity: { type: 'ip', value: '10.0.0.5' } } as unknown as Case, { canReadEvents: true });
    const flow = await screen.findByTestId('summary-scope-flow');
    expect(flow).toHaveAttribute('role', 'group');
    expect(flow).toHaveAccessibleName('Who touched what');
    expect(flow).not.toHaveAttribute('data-summary-graphic');
    // No image holds a button: every button in the flow is outside any role="img".
    for (const button of within(flow).getAllByRole('button')) expect(button.closest('[role="img"]')).toBeNull();
    const connector = within(flow).getByTestId('summary-scope-connector');
    expect(connector).toHaveAttribute('role', 'img');
    expect(connector).toHaveAttribute('data-summary-graphic');
    // The connector's name is the whole reading, with each node's role and scope.
    expect(connector).toHaveAccessibleName(
      'Who touched what, over the events read: 10.0.0.5 (primary source IP, internal) to vpn01 (host, internal), 1 event; 10.0.0.5 (primary source IP, internal) to vpn02 (host, internal), 1 event; 10.0.0.6 (source IP, internal) to vpn01 (host, internal), 1 event.',
    );
    // Each Copy button names its value (A11Y-6): two hosts never share a name.
    expect(within(flow).getByRole('button', { name: 'Copy host vpn01' })).toBeInTheDocument();
    expect(within(flow).getByRole('button', { name: 'Copy host vpn02' })).toBeInTheDocument();
    expect(within(flow).getByRole('button', { name: 'Copy source IP 10.0.0.5' })).toBeInTheDocument();
  });

  it('keeps the Scope when the flow holds every value the events name (no other rows)', async () => {
    // Only a source address and a destination: both go into the flow, so no row is left.
    getCaseEventsMock.mockResolvedValue({
      ...EVENTS,
      returned: 2,
      expected: 2,
      rows: [
        { id: 'e1', ts: '2026-11-03T08:05:00Z', source_ip: '10.0.0.5', severity: 70, _raw: { destination: { ip: '203.0.113.9' } } },
        { id: 'e2', ts: '2026-11-03T08:06:00Z', source_ip: '10.0.0.5', severity: 70, _raw: { destination: { ip: '203.0.113.9' } } },
      ],
    } as never);
    renderSummary({ ...CASE, entity: { type: 'ip', value: '10.0.0.5' } } as unknown as Case, { canReadEvents: true });
    const flow = await screen.findByTestId('summary-scope-flow');
    expect(screen.getByTestId('summary-scope')).toContainElement(flow);
    expect(screen.queryByTestId('summary-scope-rows')).toBeNull();
    expect(within(flow).getByRole('button', { name: 'Copy source IP 10.0.0.5' })).toBeInTheDocument();
    expect(within(flow).getByRole('button', { name: 'Copy destination 203.0.113.9' })).toBeInTheDocument();
  });

  it('ends the risk fill exactly at the score: each part at the sum of the parts before it (SUM-R1)', () => {
    const fp = {
      ...CASE,
      verdict: 'FALSE_POSITIVE',
      risk_score: 29.1,
      risk_breakdown: { volume: 45.6, velocity: 73.5, reputation: 0, diversity: 20, asset_criticality: 0, inputs: INPUTS },
    } as unknown as Case;
    renderSummary(fp, { policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 } });
    const bar = screen.getByTestId('summary-risk-bar');
    // Laid out by offsets, never by flow with gaps that push the fill past the score.
    expect(bar.className).not.toMatch(/\bgap-/);
    const parts = Array.from(bar.querySelectorAll<HTMLElement>('[data-factor]'));
    expect(parts.map((p) => p.getAttribute('data-factor'))).toEqual(['velocity', 'volume', 'diversity']);
    let edge = 0;
    for (const part of parts) {
      expect(parseFloat(part.style.left)).toBeCloseTo(edge, 6);
      edge = parseFloat(part.style.left) + parseFloat(part.style.width);
    }
    expect(edge).toBeCloseTo(29.1, 6);
    expect(edge).toBeLessThan(30);
    expect(screen.getByTestId('summary-risk-ceiling').style.left).toBe('calc(30% - 1px)');
    // The separator is painted inside a part, never beside it.
    expect(parts[1]).toHaveAttribute('data-summary-sep');
    expect(parts[0]).not.toHaveAttribute('data-summary-sep');
  });

  it('lists the stored factors of a case scored before the weights were recorded (SUM-R5)', () => {
    const legacy = { ...CASE, risk_breakdown: { volume: 58, velocity: 9, reputation: 100, diversity: 20, asset_criticality: 0 } } as unknown as Case;
    renderSummary(legacy);
    const unrecorded = screen.getByTestId('summary-risk-unrecorded');
    expect(unrecorded).toHaveTextContent('The weights in force were not recorded, so the parts cannot be drawn.');
    expect(unrecorded).not.toHaveTextContent('factors were not recorded');
    const stored = within(unrecorded).getByTestId('summary-risk-stored');
    expect(stored).toHaveAccessibleName('Stored risk factors, 0 to 100');
    expect(Array.from(stored.querySelectorAll('[data-stored-factor]')).map((li) => li.getAttribute('data-stored-factor'))).toEqual([
      'volume',
      'velocity',
      'reputation',
      'diversity',
      'asset_criticality',
    ]);
    expect(stored.querySelector('[data-stored-factor="volume"]')).toHaveTextContent(/^Volume58/);
    expect(stored.querySelector('[data-stored-factor="reputation"]')).toHaveTextContent(/^Reputation100/);
    // Each stored value explains itself (the number rule).
    for (const li of stored.querySelectorAll('[data-stored-factor]')) expect(li.querySelector('[data-explain-trigger]')).not.toBeNull();
    expect(screen.getByTestId('summary-risk-bar')).toHaveAccessibleName(/weights in force were not recorded.*stored factors, 0 to 100: volume 58/);
  });

  it('counts a linked case it did not read as "not read" and lists at most five (SUM-R4)', () => {
    const onOpenSection = vi.fn();
    const linked = Array.from({ length: 8 }, (_, i) => `l${i}`);
    renderSummary({ ...CASE, related_case_ids: linked } as unknown as Case, {
      onOpenSection,
      triageRelated: linked.slice(0, 2).map((id) => ({ case_id: id, case_number: id.toUpperCase(), title: 't', verdict: 'TRUE_POSITIVE', status: 'closed', created_at: null, relationship: ['correlated' as const] })),
    });
    const related = screen.getByTestId('summary-related');
    expect(within(related).getByTestId('summary-related-mix')).toHaveAccessibleName(
      '8 related cases: 2 true positive, 6 not read. 5 listed; 3 more on Evidence.',
    );
    expect(related).not.toHaveTextContent('not assessed');
    expect(within(related).getByTestId('summary-related-rows').children).toHaveLength(5);
    const more = within(related).getByTestId('summary-related-more');
    expect(more).toHaveTextContent('+3 more in Related cases');
    fireEvent.click(more);
    expect(onOpenSection).toHaveBeenCalledWith('evidence', 'related-cases');
    // "Not read" draws as an outline, never as the hatched "not assessed".
    const notRead = related.querySelector('[data-mix-key="NOT_READ"]') as HTMLElement;
    expect(notRead.className).toContain('border-dashed');
    expect(notRead.style.backgroundImage).toBe('');
  });

  it('draws each event tick in full ink, says when it shows only the first page read (SUM-R2, A11Y-3)', async () => {
    getCaseEventsMock.mockResolvedValue({ ...EVENTS, expected: 12, truncated: true, next_cursor: '3' } as never);
    renderSummary({ ...CASE, severity_band: 'medium', member_event_keys: Array.from({ length: 12 }, (_, i) => `k${i}`) } as unknown as Case, {
      canReadEvents: true,
    });
    const lane = await screen.findByTestId('summary-detection-lane');
    await within(lane).findAllByText((_, el) => el?.getAttribute('data-tick') === '' && el.tagName === 'SPAN');
    expect(within(lane).getByTestId('summary-detection-sample')).toHaveTextContent('· first 3 shown');
    expect(lane).toHaveTextContent(/^Detection window12 events · first 3 shown/);
    const ticks = Array.from(lane.querySelectorAll<HTMLElement>('[data-tick]'));
    expect(ticks).toHaveLength(3);
    for (const tick of ticks) {
      // Height carries the source severity; the ink is never faded (3:1 on the panel).
      expect(tick.style.opacity).toBe('');
      // The light medium fill is under 3:1 on the panel: medium ticks take its text step.
      expect(tick).toHaveClass('bg-medium-text');
      expect(tick).toHaveAttribute('data-summary-fill', '');
    }
    expect(ticks.map((t) => t.style.height)).toEqual(['46px', '46px', '32px']);
  });

  it('marks every drawn part so forced colours keep it (A11Y-2)', () => {
    const fp = { ...CASE, verdict: 'FALSE_POSITIVE', confidence: 0.6 } as unknown as Case;
    renderSummary(fp, {
      policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
      runbookRun: { ...RUN, steps: { s1: { status: 'done' }, s2: { status: 'not_applicable' } } } as unknown as RunbookRun,
    });
    const meter = screen.getByTestId('summary-gate-meter');
    expect(meter.querySelectorAll('[data-summary-fill="accent"]')).toHaveLength(2);
    expect(meter.className).toContain('forced-colors:outline');
    expect(screen.getByTestId('summary-gate-bar')).toHaveAttribute('data-summary-fill', '');
    for (const part of screen.getByTestId('summary-risk-bar').querySelectorAll('[data-factor]')) expect(part).toHaveAttribute('data-summary-fill');
    // The legend's swatch of each part that counted is kept too; a zero part is an outline.
    for (const li of screen.getByTestId('summary-risk-legend').querySelectorAll('[data-legend-factor]')) {
      const swatch = li.querySelector('[aria-hidden]') as HTMLElement;
      const zero = swatch.className.includes('bg-transparent');
      expect(swatch.hasAttribute('data-summary-fill'), li.getAttribute('data-legend-factor') ?? '').toBe(!zero);
    }
    const strip = screen.getByTestId('summary-response-strip');
    expect(strip.querySelector('[data-step-state="done"]')).toHaveAttribute('data-summary-fill', '');
    expect(strip.querySelector('[data-step-state="not_applicable"]')).toHaveAttribute('data-summary-hatch', '');
    // The SLA clock's fill and its overrun hatch.
    const sla = screen.getByTestId('summary-sla-response');
    expect(sla.querySelector('[data-summary-fill]')).not.toBeNull();
    expect(sla.querySelector('[data-summary-hatch="critical"]')).not.toBeNull();
  });
});
