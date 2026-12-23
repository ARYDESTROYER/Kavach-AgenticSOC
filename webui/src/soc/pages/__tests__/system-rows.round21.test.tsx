/**
 * Round 21 (UIG1, SPEC 4.6): system rows state their state as a status dot, neutral when
 * healthy or in progress and coloured only for an exception (a running job keeps the info
 * tone, SIGNOFF S13), and a number as plain text. Each page's part is its own describe block;
 * the mocks below are the union the pages read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { BackgroundJob, BackgroundJobsResponse, Proposal } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listJobs: vi.fn(),
  genericGet: vi.fn(),
  permissions: new Set<string>(),
  allGrants: false,
  listProposals: vi.fn(),
  inbox: {
    list: vi.fn(),
    unreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    dismiss: vi.fn(),
    getPrefs: vi.fn(),
    putPrefs: vi.fn(),
  },
  tuning: {
    recommendations: vi.fn(),
    getConfig: vi.fn(),
    putConfig: vi.fn(),
    apply: vi.fn(),
    rollback: vi.fn(),
    schedulerHealth: vi.fn(),
    sourceRecommendations: vi.fn(),
  },
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      get: mocks.genericGet,
      jobs: { ...actual.api.jobs, list: mocks.listJobs, cancel: vi.fn(), artifact: vi.fn() },
      batch: { getConfig: vi.fn(), putConfig: vi.fn() },
      listProposals: mocks.listProposals,
      approveProposal: vi.fn(),
      rejectProposal: vi.fn(),
      getCase: vi.fn(async () => ({ case_id: 'case-1', case_number: 'CASE-000001' })),
    },
  };
});

vi.mock('@/soc/auth', () => {
  const context = () => ({
    username: 'tester',
    authEnabled: true,
    isAuthenticated: true,
    rbacEnabled: true,
    refresh: vi.fn(),
    hasPermission: (resource: string, action: string) => mocks.allGrants || mocks.permissions.has(`${resource}:${action}`),
  });
  return { useAuth: context, useOptionalAuth: context };
});

vi.mock('@/lib/useEventStream', () => ({ useEventStream: () => ({ live: false }) }));
vi.mock('@/soc/pages/Tuning.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../Tuning.api')>();
  return { ...actual, tuningApi: mocks.tuning };
});
vi.mock('@/soc/pages/Inbox.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../Inbox.api')>();
  return { ...actual, inboxApi: mocks.inbox };
});
vi.mock('@/soc/hooks/useMediaQuery', () => ({ useMediaQuery: () => true, useIsMobile: () => false }));
vi.mock('@/soc/pages/AgentEffectiveness', () => ({
  AgentEffectivenessSummary: () => <section aria-label="Observed outcomes" />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

import { TooltipProvider } from '@/ui/tooltip';
import { SYSTEM_WORKER_TONES, SYSTEM_WORKER_WORDS } from '@/soc/components/system-states';
import BatchJobs from '../BatchJobs';
import Tuning from '../Tuning';
import type { TuningRecommendationsResponse } from '../Tuning.api';
import Approvals from '../Approvals';
import Inbox from '../Inbox';

function job(overrides: Partial<BackgroundJob> = {}): BackgroundJob {
  return {
    job_id: 'job-1',
    kind: 'data_export_archive',
    actor: 'tester',
    created_at: '2026-08-13T10:00:00Z',
    started_at: '2026-08-13T10:00:01Z',
    finished_at: null,
    status: 'running',
    progress: { done: 2, total: 6, unit: 'scopes' },
    failures: [],
    failure_count: 0,
    failures_truncated: 0,
    request_fingerprint: 'fp',
    result: null,
    params: { scopes: ['cases'] },
    cancel_requested: false,
    ...overrides,
  };
}

function response(overrides: Partial<BackgroundJobsResponse> = {}): BackgroundJobsResponse {
  return { jobs: [], total: 0, limit: 100, offset: 0, related: null, system_workers: null, ...overrides };
}

/** The dot for a state's words inside a container: its tone and that it is no chip. */
function dot(container: HTMLElement, words: string): HTMLElement {
  const el = within(container).getByText(words).closest('[data-status-tone]') as HTMLElement | null;
  expect(el, `a status dot reading ${words}`).not.toBeNull();
  return el as HTMLElement;
}

/** Six workers, one per worker state the Jobs payload can name. */
const WORKERS = {
  w_running: { enabled: true, gated: false, running: true, cadence: 'daily', last_attempt_at: '2026-08-13T08:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: '', processed: 1 },
  w_paused: { enabled: true, gated: true, running: false, cadence: 'daily', last_attempt_at: null, last_success_at: null, last_error: '', processed: 0 },
  w_off: { enabled: false, gated: false, running: false, cadence: 'daily', last_attempt_at: null, last_success_at: null, last_error: '', processed: 0 },
  w_failing: { enabled: true, gated: false, running: false, cadence: 'daily', last_attempt_at: '2026-08-13T09:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: 'boom', processed: 0 },
  w_stopped: { enabled: true, gated: false, running: false, cadence: 'daily', last_attempt_at: '2026-08-13T08:00:00Z', last_success_at: '2026-08-13T08:00:00Z', last_error: '', processed: 3 },
};
const WORKER_EXPECT: Array<[string, keyof typeof SYSTEM_WORKER_WORDS]> = [
  ['W running', 'running'],
  ['W paused', 'paused'],
  ['W off', 'off'],
  ['W failing', 'failing'],
  ['W stopped', 'stopped'],
];

describe('Jobs (UIG1 4.6.1)', () => {
  beforeEach(() => {
    mocks.allGrants = false;
    mocks.permissions = new Set(['models:read', 'automation:read']);
    mocks.genericGet.mockReset();
    mocks.listJobs.mockReset();
  });

  it('Jobs: job status and LLM Batch state are status dots; the discount is text', async () => {
    mocks.listJobs.mockResolvedValue(
      response({
        jobs: [
          job({ job_id: 'job-run', status: 'running' }),
          job({ job_id: 'job-ok', status: 'succeeded', finished_at: '2026-08-13T10:05:00Z' }),
          job({ job_id: 'job-bad', status: 'failed', finished_at: '2026-08-13T10:05:00Z' }),
        ],
        total: 3,
        related: {
          total: 2,
          llm_batches: [
            { id: 'batch-1', provider: 'anthropic', state: 'retrieved', model: 'm', discount: 0.5, requests: 1, retrieved: 1, submitted_at: '2026-08-13T09:00:00Z', polled_at: '2026-08-13T09:30:00Z' },
            { id: 'batch-2', provider: 'openai', state: 'errored', model: 'm', discount: 0.5, requests: 1, retrieved: 0, submitted_at: '2026-08-13T09:00:00Z', polled_at: '2026-08-13T09:30:00Z' },
          ],
        },
      }),
    );
    render(
      <TooltipProvider>
        <BatchJobs />
      </TooltipProvider>,
    );
    const own = await screen.findByRole('region', { name: 'Your jobs' });
    await within(own).findByText('job-run');
    // A running job keeps the info tone (SIGNOFF S13); a finished one is neutral; a failure critical.
    expect(dot(own, 'Running')).toHaveAttribute('data-status-tone', 'info');
    expect(dot(own, 'Succeeded')).toHaveAttribute('data-status-tone', 'neutral');
    expect(dot(own, 'Failed')).toHaveAttribute('data-status-tone', 'critical');
    for (const words of ['Running', 'Succeeded', 'Failed']) expect(dot(own, words)).not.toHaveClass('border');

    const batch = screen.getByTestId('jobs-llm-batch');
    expect(dot(batch, 'Retrieved')).toHaveAttribute('data-status-tone', 'neutral');
    expect(dot(batch, 'Errored')).toHaveAttribute('data-status-tone', 'critical');
    // The discount is a figure in muted text, not a pill.
    const discount = within(batch).getAllByText('50% off')[0];
    expect(discount).toHaveClass('tabular-nums', 'text-muted-foreground');
    expect(discount.closest('[data-status-tone]')).toBeNull();
    expect(discount.querySelector('svg')).toBeNull();
  });

  it('Jobs names a worker\'s state in Health\'s words and tones', async () => {
    mocks.listJobs.mockResolvedValue(response({ system_workers: { scheduler_runtime_running: true, workers: WORKERS } }));
    render(
      <TooltipProvider>
        <BatchJobs />
      </TooltipProvider>,
    );
    const section = await screen.findByRole('region', { name: 'System workers' });
    for (const [title, key] of WORKER_EXPECT) {
      const row = within(section).getByText(title).closest('li') as HTMLElement;
      expect(row, title).not.toBeNull();
      const state = row.querySelector('[data-status-tone]') as HTMLElement;
      expect(state, title).toHaveTextContent(SYSTEM_WORKER_WORDS[key]);
      expect(state, title).toHaveAttribute('data-status-tone', SYSTEM_WORKER_TONES[key]);
    }
    // The old words are gone.
    for (const old of ['Idle', 'Gated', 'Disabled']) expect(section).not.toHaveTextContent(old);
  });
});

const TUNING_RECS: TuningRecommendationsResponse = {
  enabled: true,
  cadence: 'nightly',
  fp_rate_target: 0.3,
  min_samples: 25,
  auto_apply_confirmed: false,
  window_cases: 120,
  rule_noise: [
    { rule_id: 'auth-brute', total: 40, fp: 30, tp: 10, fp_rate: 0.62, volume_ewma: 4.2, over_target: true },
  ],
  recommendations: [
    {
      rule_id: 'auth-brute',
      kind: 'correlation_n',
      before: 3,
      after: 4,
      feed_key: null,
      source_id: null,
      feed_id: null,
      fp_rate: 0.62,
      samples: 40,
      auto_apply: false,
      shadow_blocked: false,
      reason: 'approval_required',
    },
  ],
  applied: [
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { id: 'led-active', rule_id: 'rule-live', target: 'correlation_n', before: 3, after: 4, rolled_back: false, applied_at: '2026-07-01T10:00:00Z' } as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { id: 'led-reverted', rule_id: 'rule-reverted', target: 'severity_floor', before: 2, after: 3, rolled_back: true, rolled_back_at: '2026-07-01T12:00:00Z', applied_at: '2026-07-01T09:00:00Z' } as any,
  ],
} as TuningRecommendationsResponse;

describe('Auto-tuning (UIG1 4.6.2)', () => {
  beforeEach(() => {
    mocks.allGrants = true;
    for (const fn of Object.values(mocks.tuning)) fn.mockReset();
    mocks.tuning.recommendations.mockResolvedValue(TUNING_RECS);
    mocks.tuning.getConfig.mockResolvedValue({
      config: {
        enabled: true, min_samples: 25, max_n_step: 1, fp_rate_target: 0.3, wilson_z: 1.96,
        ewma_alpha: 0.2, cadence: 'nightly', shadow_eval: true, auto_apply_confirmed: false,
      },
    });
    mocks.tuning.schedulerHealth.mockResolvedValue({ scheduler_runtime_running: true, workers: WORKERS });
    mocks.tuning.sourceRecommendations.mockResolvedValue({
      status: 'available', scanned_cases: 12, truncated: false, evidence_schema: 'case.telemetry_gaps.v1',
      capture_status: 'available', capture_not_available_reason: '', not_available_reason: '',
      recommendations: [
        {
          field: 'dns.question.name', source_type: 'dns', source_label: 'Outgoing DNS logs',
          benefit: 'Resolve the destination domain.', affected_case_count: 2, case_ids: ['case-1', 'case-2'],
          evidence: [{ result: 'DNS context was missing', query: 'source.ip:10.0.0.5' }],
        },
      ],
    });
  });

  function renderTuning() {
    return render(
      <TooltipProvider>
        <Tuning onNavigate={vi.fn()} />
      </TooltipProvider>,
    );
  }

  it('Auto-tuning: rule, change and recommendation states are status dots', async () => {
    renderTuning();
    await screen.findAllByText('auth-brute');
    // The rule's state: Needs attention in the warning tone, no glyph.
    const attention = screen
      .getAllByText('Needs attention')
      .map((el) => el.closest('[data-status-tone]'))
      .find(Boolean) as HTMLElement;
    expect(attention).toHaveAttribute('data-status-tone', 'warning');
    expect(attention).not.toHaveClass('border');
    // The recommendation needs approval (review first): a warning dot.
    const approval = screen
      .getAllByText('Approval required')
      .map((el) => el.closest('[data-status-tone]'))
      .find(Boolean) as HTMLElement;
    expect(approval).toHaveAttribute('data-status-tone', 'warning');

    // Policy and history: the ledger states are neutral dots, the workers Health's words.
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Policy & history' }), { key: 'Enter' });
    await screen.findAllByText('rule-live');
    for (const words of ['Active', 'Rolled back']) {
      const el = screen.getAllByText(words).map((n) => n.closest('[data-status-tone]')).find(Boolean) as HTMLElement;
      expect(el, words).toHaveAttribute('data-status-tone', 'neutral');
    }
  });

  it('Auto-tuning names a worker\'s state in Health\'s words and tones', async () => {
    renderTuning();
    await screen.findAllByText('auth-brute');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Policy & history' }), { key: 'Enter' });
    await waitFor(() => expect(screen.getAllByText('Failing').length).toBeGreaterThan(0));
    for (const [, key] of WORKER_EXPECT) {
      const dots = screen
        .getAllByText(SYSTEM_WORKER_WORDS[key])
        .map((el) => el.closest('[data-status-tone]'))
        .filter(Boolean) as HTMLElement[];
      expect(dots.length, key).toBeGreaterThan(0);
      expect(dots[0], key).toHaveAttribute('data-status-tone', SYSTEM_WORKER_TONES[key]);
    }
    for (const old of ['Ready', 'Waiting', 'Disabled']) expect(screen.queryByText(old)).toBeNull();
  });

  it('Auto-tuning: the affected-case count is plain text', async () => {
    renderTuning();
    await screen.findAllByText('auth-brute');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Outcomes' }), { key: 'Enter' });
    const count = await screen.findByText('2 affected cases');
    expect(count).toHaveClass('text-xs', 'tabular-nums', 'text-muted-foreground');
    expect(count).not.toHaveClass('border');
  });
});

const FUTURE = new Date(Date.now() + 30 * 86_400_000).toISOString();

function proposal(over: Partial<Proposal>): Proposal {
  return {
    id: 'p-1',
    kind: 'suppression',
    status: 'pending',
    payload: { field: 'event.module', value: 'modsec_sqli' },
    rationale: 'Noise from a scanner.',
    confidence: 0.82,
    source_case_ids: ['case-1'],
    created_by: 'agent',
    created_at: '2026-11-20T10:00:00Z',
    expires_at: FUTURE,
    ...over,
  } as Proposal;
}

describe('Approvals (UIG1 4.6.3)', () => {
  beforeEach(() => {
    mocks.allGrants = true;
    mocks.listProposals.mockReset();
  });

  function renderApprovals() {
    return render(
      <TooltipProvider>
        <Approvals onNavigate={vi.fn()} />
      </TooltipProvider>,
    );
  }

  it('Approvals: confidence is a figure, the expiry a line, the decided status a dot', async () => {
    const errors = vi.spyOn(console, 'error');
    mocks.listProposals.mockResolvedValue({
      proposals: [
        proposal({ id: 'open' }),
        proposal({
          id: 'gone',
          kind: 'automation_ack',
          created_by: 'automation',
          status: 'rejected',
          decision_intent: 'reject',
          payload: { rule_id: 'lead-review' },
          decided_by: 'zoe',
          decided_at: new Date(Date.now() - 60_000).toISOString(),
        }),
        proposal({
          id: 'ack',
          kind: 'automation_ack',
          created_by: 'automation',
          status: 'approved',
          decision_intent: 'approve',
          payload: { rule_id: 'lead-review' },
          decided_by: 'farhan.qureshi',
          decided_at: new Date(Date.now() - 3 * 60_000).toISOString(),
        }),
      ],
    });
    renderApprovals();
    fireEvent.click(await screen.findByRole('radio', { name: 'All' }));
    const open = (await screen.findAllByRole('article', { name: 'Suppression proposal' }))[0];

    // The confidence: a plain figure with no colour and no glyph.
    const confidence = open.querySelector('[data-confidence="82"]') as HTMLElement;
    expect(confidence).toHaveTextContent('82% confidence');
    expect(confidence).not.toHaveClass('border');
    expect(confidence.querySelector('svg')).toBeNull();
    expect(within(confidence).getByText('82%')).toHaveClass('tabular-nums', 'text-foreground');

    // The expiry: a muted line with its clock, no chip.
    const expiry = within(open).getByText(/^Expires/);
    expect(expiry).toHaveClass('text-muted-foreground', 'inline-flex');
    expect(expiry).not.toHaveClass('border');
    expect(expiry.querySelector('svg')).not.toBeNull();

    // The decided statuses: neutral dots (a decision is not an exception; only an expiry,
    // which this page lists as open, would take the warning tone in proposalState).
    const cards = screen.getAllByRole('article', { name: 'Automation review proposal' });
    const words = cards.map((c) => c.querySelector('[data-status-tone]') as HTMLElement | null);
    const acknowledged = words.find((w) => w?.textContent === 'Acknowledged') as HTMLElement;
    const rejected = words.find((w) => w?.textContent === 'Rejected') as HTMLElement;
    expect(acknowledged).toHaveAttribute('data-status-tone', 'neutral');
    expect(rejected).toHaveAttribute('data-status-tone', 'neutral');
    for (const el of [acknowledged, rejected]) expect(el).not.toHaveClass('border');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it.each([
    ['the confidence', (card: HTMLElement) => card.querySelector('[data-confidence="82"]') as HTMLElement, /The agent's confidence in this recommendation/],
    ['the expiry', (card: HTMLElement) => within(card).getByText(/^Expires/), /^Expires/],
  ])('Approvals: the tooltip of %s opens on hover with no console error', async (_name, pick, text) => {
    const errors = vi.spyOn(console, 'error');
    mocks.listProposals.mockResolvedValue({ proposals: [proposal({ id: 'open' })] });
    renderApprovals();
    const open = (await screen.findAllByRole('article', { name: 'Suppression proposal' }))[0];
    await userEvent.hover(pick(open));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it.each([
    ['the confidence', (card: HTMLElement) => card.querySelector('[data-confidence="82"]') as HTMLElement, /The agent's confidence in this recommendation/],
    ['the expiry', (card: HTMLElement) => within(card).getByText(/^Expires/), /^Expires/],
  ])('Approvals: the tooltip of %s opens on keyboard focus too', async (_name, pick, text) => {
    mocks.listProposals.mockResolvedValue({ proposals: [proposal({ id: 'open' })] });
    renderApprovals();
    const open = (await screen.findAllByRole('article', { name: 'Suppression proposal' }))[0];
    const trigger = pick(open);
    // A tooltip's content is reachable by keyboard (WCAG 1.4.13): the trigger is a tab stop.
    expect(trigger).toHaveAttribute('tabindex', '0');
    act(() => trigger.focus());
    expect(trigger).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
  });
});

describe('Inbox (UIG1 4.6.4)', () => {
  beforeEach(() => {
    mocks.allGrants = true;
    for (const fn of Object.values(mocks.inbox)) fn.mockReset();
    mocks.inbox.unreadCount.mockResolvedValue({ unread: 0 });
    mocks.inbox.list.mockResolvedValue({
      items: [
        { id: 'n-sev', category: 'case_escalated', title: 'Case escalated', body: 'Risk 82', severity: 'high', case_id: 'case-1', state: 'read', created_at: '2026-06-30T12:00:00Z' },
        { id: 'n-odd', category: 'system', title: 'Odd severity', body: 'From a plug-in', severity: 'vendor_p3', state: 'read', created_at: '2026-06-30T11:00:00Z' },
        { id: 'n-job', category: 'job', title: 'Export ready', body: 'Your export finished', job_id: 'job-1', job_status: 'failed', state: 'read', created_at: '2026-06-30T10:00:00Z' },
        { id: 'n-run', category: 'job', title: 'Export running', body: 'Your export is running', job_id: 'job-2', job_status: 'running', state: 'read', created_at: '2026-06-30T09:00:00Z' },
      ],
      total: 4,
      limit: 50,
      offset: 0,
    });
  });

  it('Inbox: severity is a word; an unknown severity stays as text; job status is a dot', async () => {
    render(
      <TooltipProvider>
        <Inbox onNavigate={vi.fn()} />
      </TooltipProvider>,
    );
    await screen.findByText('Case escalated');
    const row = (id: string) => document.querySelector(`[data-inbox-row="${id}"]`) as HTMLElement;

    const sev = row('n-sev').querySelector('[data-severity="high"]') as HTMLElement;
    expect(sev).toHaveTextContent('High');
    expect(sev).not.toHaveClass('border');

    // An unknown value is never dropped: humanised plain text, muted.
    const odd = within(row('n-odd')).getByText('Vendor p3');
    expect(odd).toHaveClass('text-muted-foreground');
    expect(odd.closest('[data-severity]')).toBeNull();

    expect(dot(row('n-job'), 'Failed')).toHaveAttribute('data-status-tone', 'critical');
    expect(dot(row('n-run'), 'Running')).toHaveAttribute('data-status-tone', 'info');
  });
});
