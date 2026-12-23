/**
 * Round 21 (UIG1, SPEC 4.4.10): the Overview's Latest cases column reads the status with
 * CaseStatus (glyph and the queue's words) and an ended case's outcome with its actor glyph
 * and words, in a column of at most 7.75rem (UIG1-D17). An ended case whose outcome is
 * pending (an older record with no decider) keeps its muted short label. The harness is the
 * data inventory's (overview.inventory.test.tsx), with five cases.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

const { fetchPostureMock } = vi.hoisted(() => ({ fetchPostureMock: vi.fn() }));
vi.mock('../Metrics.posture.api', async () => {
  const actual = await vi.importActual<typeof import('../Metrics.posture.api')>(
    '../Metrics.posture.api',
  );
  return { ...actual, fetchPosture: fetchPostureMock };
});

const { listCasesMock, getMetricsMock, usageMock, noiseMock, coverageMock, trendsMock } =
  vi.hoisted(() => ({
    listCasesMock: vi.fn(),
    getMetricsMock: vi.fn(),
    usageMock: vi.fn(),
    noiseMock: vi.fn(),
    coverageMock: vi.fn(),
    trendsMock: vi.fn(),
  }));

// The Deeper analytics choice is mirrored to the viewer's server prefs (Round 12). Null
// (no provider) unless a test hands the page hydrated prefs.
const { useOptionalPrefsMock, putUserMock } = vi.hoisted(() => ({
  useOptionalPrefsMock: vi.fn((): unknown => null),
  putUserMock: vi.fn(),
}));
vi.mock('@/soc/prefs', async () => ({
  ...(await vi.importActual<typeof import('@/soc/prefs')>('@/soc/prefs')),
  useOptionalPrefs: useOptionalPrefsMock,
}));

vi.mock('@/lib/api', async () => ({
  // ApiError is real: LoadError's message helper narrows on it.
  ApiError: (await vi.importActual<typeof import('@/lib/api')>('@/lib/api')).ApiError,
  api: {
    listCases: listCasesMock,
    getMetrics: getMetricsMock,
    usageSummary: usageMock,
    noiseReduction: noiseMock,
    sourcesCoverage: coverageMock,
    metricsTrends: trendsMock,
    prefs: { putUser: putUserMock },
  },
}));

// The empty state's demo action reads the auth context; this spec pins its presence only.
vi.mock('@/soc/components/StartDemoButton', () => ({
  StartDemoButton: () => <button type="button">Start demo</button>,
}));

import Overview from '../Overview';
import type { PostureResponse } from '../Metrics.posture.api';
import type { Case, Metrics, MetricsTrends, NoiseReduction, SourceCoverage } from '@/lib/types';

const NOW = Date.now();
const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60_000).toISOString();

const CASES: Case[] = [
  {
    case_id: 'c-open', case_number: 'CASE-1001', status: 'open', risk_score: 88,
    severity_band: 'critical', title: 'Impossible travel', detection_source: 'rule', source_name: 'Edge firewall',
    created_at: iso(30), updated_at: iso(5), entity: { type: 'ip', value: '10.0.0.1' },
  },
  {
    case_id: 'c-human', case_number: 'CASE-1002', status: 'needs_human', risk_score: 65,
    severity_band: 'high', title: 'Brute force', detection_source: 'rule', source_name: 'Edge firewall',
    created_at: iso(40), updated_at: iso(10), entity: { type: 'host', value: 'web-01' },
  },
  {
    // An analyst classified it a false positive: the outcome of record is a person's.
    case_id: 'c-fp', case_number: 'CASE-1003', status: 'closed', risk_score: 20,
    severity_band: 'low', title: 'Benign admin login', detection_source: 'anomaly', source_name: 'Directory audit',
    verdict: 'FALSE_POSITIVE', decision_by: 'analyst', disposition: 'false_positive',
    history: [{ event: 'analyst_action', action: 'set_disposition', classified_disposition: 'false_positive', analyst: 'alice', ts: iso(15) }],
    created_at: iso(50), updated_at: iso(15), entity: { type: 'user', value: 'alice' },
  },
  {
    // The deterministic policy closed it on the AI's false positive verdict.
    case_id: 'c-auto', case_number: 'CASE-1004', status: 'closed', risk_score: 12,
    severity_band: 'low', title: 'Scanner noise', detection_source: 'rule', source_name: 'Edge firewall',
    verdict: 'FALSE_POSITIVE', decision_by: 'agent',
    created_at: iso(60), updated_at: iso(20), entity: { type: 'ip', value: '10.0.0.9' },
  },
  {
    // An older record closed with no decider: its outcome is pending, so it keeps the
    // plain short label it showed before.
    case_id: 'c-old', case_number: 'CASE-1005', status: 'resolved', risk_score: 30,
    severity_band: 'medium', title: 'Old resolved case', detection_source: 'rule', source_name: 'Edge firewall',
    decision_by: '',
    created_at: iso(70), updated_at: iso(25), entity: { type: 'host', value: 'db-02' },
  },
] as unknown as Case[];

/** The previous window: fewer open cases, so the snapshot carries a change chip. */
const PREV_CASES: Case[] = [CASES[0], CASES[2]];

const METRICS: Metrics = {
  total_cases: 3, open_cases: 2, needs_human_cases: 1, closed_cases: 1,
  by_status: { open: 1, needs_human: 1, closed: 1 },
  by_verdict: { TRUE_POSITIVE: 1, FALSE_POSITIVE: 1, NEEDS_HUMAN: 1, none: 0 },
  persona_usage: {}, playbook_usage: {}, avg_risk_score: 57,
  active_risk_index: 76, active_risk_case_count: 2,
  mttr_minutes: 120, resolved_count: 1,
  cases_per_day: [{ date: '2026-06-28', count: 2 }, { date: '2026-06-30', count: 5 }],
  burndown: [],
  timing_trend: [
    { date: '2026-06-29', mttd: 12, respond: 30, resolve: 180 },
    { date: '2026-06-30', mttd: 10, respond: 40, resolve: 200 },
  ],
  feedback: {
    graded_cases: 0, feedback_count: 0, agreement_rate: 0, avg_accuracy: 0,
    avg_reasoning_quality: 0, avg_action_appropriateness: 0, time_saved_minutes: 0,
    outcome_distribution: {},
  },
  cost: {},
} as unknown as Metrics;

const POSTURE = {
  window_hours: 24, generated_at: new Date(NOW).toISOString(), case_count: 3,
  severity_counts: { critical: 1, high: 1, medium: 0, low: 1, info: 0 },
  open_now: { count: 7, window_exempt: true, as_of: new Date(NOW).toISOString(), complete: true, reason: '' },
  window_covered: true, window_coverage_reason: '',
  lifecycle: {
    mtta_minutes: { p50: 45, p90: 120, mean: 60, max: 200, count: 2, available: true, reason: '' },
    mttr_minutes: { p50: 180, p90: 600, mean: 240, max: 900, count: 1, available: true, reason: '' },
    dwell_minutes: { p50: 30, p90: 90, mean: 40, max: 100, count: 2, available: true, reason: '' },
    mttd_minutes: { p50: 9, p90: 30, mean: 12, max: 60, count: 3, available: true, reason: '' },
  },
  quality: {
    total_cases: 3, verdicted_cases: 3, true_positive_cases: 1, false_positive_cases: 1,
    needs_human_cases: 1, escalated_cases: 0, terminal_cases: 3, auto_closed_cases: 1,
    human_closed_cases: 1, system_closed_cases: 1, policy_closed_cases: 0,
    alert_to_incident_ratio: 0.33, false_positive_rate: 0.33, escalation_rate: 0.33,
    containment_rate: 1, automation_rate: 0.33, analyst_confirmed_fp: 4,
  },
  aging: { queue_depth: 2, age_buckets: [], oldest: [], arrivals: 3, closures: 1, closure_vs_arrival: 0.33, backlog: 2 },
  sla: { enabled: false },
} as unknown as PostureResponse;

const NOISE: NoiseReduction = {
  window_hours: 24,
  generated_at: new Date(NOW).toISOString(),
  bands: ['critical', 'high', 'medium', 'low', 'info'],
  stages: [
    { key: 'ingested', label: 'Ingested', source: 'counters', deterministic: true, total: 1000, by_severity: { critical: 50, high: 150, medium: 300, low: 400, info: 100 } },
    { key: 'clustered', label: 'Clustered', source: 'counters', deterministic: true, total: 400, by_severity: {} },
    { key: 'cases', label: 'Cases opened', source: 'cases', deterministic: false, total: 40, by_severity: {} },
    { key: 'auto_cleared', label: 'Auto-cleared', source: 'cases', deterministic: true, total: 20, by_severity: {} },
    { key: 'escalated', label: 'Escalated', source: 'cases', deterministic: true, total: 20, by_severity: {} },
    { key: 'needs_human', label: 'Needs human', source: 'cases', deterministic: true, total: 6, by_severity: {} },
    { key: 'closed', label: 'Closed by human', source: 'cases', deterministic: true, total: 12, by_severity: {} },
  ],
  drops: { suppressed: 5, ignored: 2 },
  reduction: { overall_pct: 96, human_reduction_pct: 50 },
  counters: { available: true, since: '2026-06-30T08:00:00Z', incomplete: false },
  cases_meta: { truncated: false, store_total: 40, fetched: 40 },
};

const COVERAGE: SourceCoverage = {
  generated_at: new Date(NOW).toISOString(),
  sources_total: 4, sources_enabled: 3, sources_silent: 1,
  events_per_min: 128, alerts_triaged_24h: 42, worst_last_event_seconds: 600,
  silent_after_seconds: 900, sources: [],
} as unknown as SourceCoverage;

const TRENDS: MetricsTrends = {
  window_hours: 24, bucket_minutes: 60, generated_at: new Date(NOW).toISOString(),
  buckets: [
    { t: iso(120), new_cases: 1, closed: 1, auto_closed: 1, human_closed: 0, system_closed: 0, false_positives: 0, needs_human: 0, escalated: 0, sent_to_human: 0, fp_rate: 0, alerts: 10 },
    { t: iso(60), new_cases: 2, closed: 2, auto_closed: 0, human_closed: 1, system_closed: 1, false_positives: 1, needs_human: 1, escalated: 0, sent_to_human: 1, fp_rate: 50, alerts: 20 },
  ],
  truncated: false, store_total: 3, fetched: 3,
} as unknown as MetricsTrends;

function mountMocks() {
  fetchPostureMock.mockReset().mockResolvedValue(POSTURE);
  // The page's previous-window read is the only one with a RELATIVE `to` bound; the
  // drill-down pins an absolute ISO head instead.
  listCasesMock.mockReset().mockImplementation((params?: { to?: string }) =>
    Promise.resolve(
      params?.to?.startsWith('now-')
        ? { cases: PREV_CASES, total: PREV_CASES.length }
        : { cases: CASES, total: CASES.length, window_total_exact: true },
    ),
  );
  getMetricsMock.mockReset().mockResolvedValue(METRICS);
  usageMock.mockReset().mockResolvedValue({
    total_cost: 1.25, total_tokens: 12000, call_count: 8, currency: 'USD',
    cost_over_time: [{ ts: iso(60), cost: 0.5 }, { ts: iso(30), cost: 0.75 }],
  });
  noiseMock.mockReset().mockResolvedValue(NOISE);
  coverageMock.mockReset().mockResolvedValue(COVERAGE);
  trendsMock.mockReset().mockResolvedValue(TRENDS);
  putUserMock.mockReset().mockResolvedValue({});
  useOptionalPrefsMock.mockReset().mockReturnValue(null);
}

async function mount() {
  const onNavigate = vi.fn();
  render(<Overview onNavigate={onNavigate} />);
  await screen.findByTestId('page-hero');
  await waitFor(() => expect(screen.getByTestId('noise-funnel')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('region', { name: 'Latest cases' })).toBeInTheDocument());
  return onNavigate;
}


function latestRow(caseNumber: string): HTMLElement {
  const queue = screen.getByRole('region', { name: 'Latest cases' });
  return within(queue).getByRole('button', { name: new RegExp(`\\(${caseNumber}\\)`) });
}

describe('Overview Latest cases facts (UIG1)', () => {
  beforeEach(() => {
    localStorage.removeItem('soc.overview.deeperOpen');
    mountMocks();
  });

  it('the latest cases status reads CaseStatus words in a capped column', async () => {
    await mount();
    const open = latestRow('CASE-1001');
    const status = open.querySelector('[data-case-status]') as HTMLElement;
    expect(status).toHaveAttribute('data-case-status', 'open');
    expect(status).toHaveTextContent('Open');
    expect(status).toHaveClass('max-w-full');
    expect(status.parentElement).toHaveClass('max-w-[7.75rem]', 'shrink-0', 'flex-col', 'items-end');
    // A case awaiting an analyst reads the queue's words, never "Escalated" in red.
    const human = latestRow('CASE-1002');
    expect(human.querySelector('[data-case-status]')).toHaveTextContent('Open · awaiting analyst');
    expect(human).not.toHaveTextContent('Escalated');
    // No chip: the status draws no border.
    for (const el of [status, human.querySelector('[data-case-status]') as HTMLElement]) {
      expect(el).not.toHaveClass('border');
    }
    // An open case states no outcome.
    expect(within(open).queryByTestId('latest-case-outcome')).toBeNull();
  });

  it('an ended case shows its outcome with the actor glyph; an ended case whose outcome is pending keeps its muted short label', async () => {
    await mount();
    const fp = within(latestRow('CASE-1003')).getByTestId('latest-case-outcome');
    const fpWord = within(fp).getByTestId('case-outcome');
    expect(fpWord).toHaveTextContent('False positive');
    expect(fpWord.querySelector('[data-outcome-glyph="analyst"]')).not.toBeNull();
    expect(fpWord).toHaveClass('max-w-full');
    expect(fpWord).not.toHaveClass('border');

    const auto = within(latestRow('CASE-1004')).getByTestId('latest-case-outcome');
    expect(within(auto).getByTestId('case-outcome').querySelector('[data-outcome-glyph="agent_auto"]')).not.toBeNull();

    const old = within(latestRow('CASE-1005')).getByTestId('latest-case-outcome');
    expect(within(old).queryByTestId('case-outcome')).toBeNull();
    const label = old.firstElementChild as HTMLElement;
    expect(label).toHaveClass('text-muted-foreground', 'whitespace-nowrap');
    expect(label.textContent?.trim()).not.toBe('');
  });
});
