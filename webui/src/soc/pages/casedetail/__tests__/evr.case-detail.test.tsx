/**
 * Round 19 (EVR, SPEC 5.3, 7.3): an Event activity case on the case page: "No SLA" in the
 * header and the Summary, the retention line on Scope, the hourly attach entries in the
 * History and as a span on the case clock.
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(() => Promise.resolve({})), caseAssign: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock('@/soc/investigations/useAiRun', () => ({
  useAiRun: () => null,
  useAiRunFinished: () => null,
  useAiRunCount: () => 0,
}));

import type { Case, SlaPolicy } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { caseOutcome } from '@/soc/components/outcome';

import { CaseHeaderMeta } from '../CaseHeaderMeta';
import { attachTitle, caseHistoryItems } from '../CaseHistory';
import { NO_SLA_EVENT_ACTIVITY, caseSlaReading } from '../triageReads';
import { SituationBand } from '../summary/SituationBand';
import { ScopeModule } from '../summary/ScopeModule';
import { scopeReading, scopeRetention } from '../summary/scope-model';
import { summaryTimeline } from '../summary/model';
import { caseClockLane } from '../summary/activity-model';

const NO_SIGNAL = 'no routing signal: event clusters go to an investigation on a signal, not on volume';

const POLICY = {
  enabled: true,
  business_hours_only: false,
  targets: { P3: { response_minutes: 120, resolve_minutes: 1440 } },
} as unknown as SlaPolicy;

function activityCase(over: Partial<Case> & Record<string, unknown> = {}): Case {
  return {
    case_id: 'evt-1',
    case_number: 'CASE-7001',
    status: 'new',
    origin_role: 'event',
    assignee: '',
    awaiting_reason: NO_SIGNAL,
    priority_level: 'P3',
    risk_score: 20,
    severity_band: 'low',
    created_at: '2026-12-12T08:00:00Z',
    ...over,
  } as Case;
}

describe('No SLA for Event activity', () => {
  it('never reads the policy for an Event activity case', () => {
    expect(caseSlaReading(activityCase(), POLICY, null)).toBeNull();
    // Picked up: the policy reads again.
    expect(caseSlaReading(activityCase({ assignee: 'alice' }), POLICY, null)).not.toBeNull();
  });

  it('says so in the header meta strip with an Explain', () => {
    const c = activityCase();
    render(
      <TooltipProvider>
        <CaseHeaderMeta
          c={c}
          outcome={caseOutcome(c)}
          users={[]}
          canAssign
          currentUser="probe"
          slaPolicy={POLICY}
          onCaseChange={vi.fn()}
          ownerOpen={false}
          onOwnerOpenChange={vi.fn()}
        />
      </TooltipProvider>,
    );
    const sla = screen.getByTestId('case-detail-sla');
    expect(sla).toHaveAttribute('data-sla-state', 'not_tracked');
    expect(sla).toHaveTextContent(NO_SLA_EVENT_ACTIVITY);
  });

  it('draws the Summary SLA cell as No SLA', () => {
    render(
      <TooltipProvider>
        <SituationBand c={activityCase()} rationale={null} />
      </TooltipProvider>,
    );
    const cell = screen.getByTestId('summary-sla');
    expect(cell).toHaveAttribute('data-sla-state', 'not_tracked');
    expect(screen.getByTestId('summary-sla-headline')).toHaveTextContent('No SLA: event activity');
    // The verdict cell says why there is no verdict, and where the case facts explain it.
    expect(screen.getByTestId('summary-gate-caption')).toHaveTextContent(
      'Event activity: no signal sent these events to an investigation.',
    );
  });

  it('heads an Event activity case "Not sent to the AI" and opens the case facts from the line (X12)', async () => {
    const onOpenFacts = vi.fn();
    render(
      <TooltipProvider>
        <SituationBand c={activityCase()} rationale={null} onOpenFacts={onOpenFacts} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('summary-verdict-word')).toHaveTextContent('Not sent to the AI');
    expect(screen.getByTestId('summary-verdict-word')).not.toHaveTextContent('Awaiting AI');
    screen.getByRole('button', { name: 'Why it waits and what you can do' }).click();
    expect(onOpenFacts).toHaveBeenCalledTimes(1);
  });

  it('keeps "Awaiting AI" for an alert case the AI has not assessed', () => {
    render(
      <TooltipProvider>
        <SituationBand c={activityCase({ origin_role: 'alert' })} rationale={null} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('summary-verdict-word')).toHaveTextContent('Awaiting AI');
  });

  it('leaves an ordinary case without a reading as before', () => {
    render(
      <TooltipProvider>
        <SituationBand c={activityCase({ origin_role: 'alert' })} rationale={null} />
      </TooltipProvider>,
    );
    expect(screen.queryByTestId('summary-sla')).not.toBeInTheDocument();
  });
});

describe('the Scope retention line', () => {
  const busy = activityCase({
    member_count: 100_000,
    member_event_keys: Array.from({ length: 1000 }, (_, i) => `k${i}`),
  });

  it('states retained against total, only when references were dropped', () => {
    expect(scopeRetention(busy, null)?.text).toBe('The case keeps its newest 1,000 of 100,000 events.');
    expect(scopeRetention(activityCase({ member_event_keys: ['a', 'b'] }), null)).toBeNull();
  });

  it('adds the push ring sentence for a push source', () => {
    const retention = scopeRetention(busy, { status: 'unavailable', reason: 'push_source_not_retrievable' });
    expect(retention?.push).toBe(true);
    render(
      <TooltipProvider>
        <ScopeModule scope={scopeReading(busy, null)} retention={retention} />
      </TooltipProvider>,
    );
    const line = screen.getByTestId('summary-scope-retention');
    expect(line).toHaveTextContent('The case keeps its newest 1,000 of 100,000 events.');
    expect(line).toHaveTextContent('Push sources keep their newest 500 events in memory');
  });
});

describe('hourly attach entries', () => {
  const hourly = {
    ts: '2026-12-12T14:58:00Z',
    first_ts: '2026-12-12T14:02:00Z',
    event: 'attach',
    added_events: 312,
    attaches: 12,
  };

  it('reads an hourly entry with its span, and a rollup with its day', () => {
    document.documentElement.dataset.viewerZone = 'utc';
    try {
      expect(attachTitle(hourly)).toBe('312 new events attached (12 times, 14:02 to 14:58)');
      expect(attachTitle({ ...hourly, rollup: true, ts: '2026-12-06T23:59:00Z' })).toBe(
        '312 new events attached before 6 Dec 2026',
      );
      expect(attachTitle({ ts: hourly.ts, event: 'attach', added_events: 5 })).toBe('5 new events attached');
    } finally {
      delete document.documentElement.dataset.viewerZone;
    }
  });

  it('lists it in the History once', () => {
    const items = caseHistoryItems(activityCase({ history: [hourly] }));
    expect(items).toHaveLength(1);
    expect(items[0].title).toMatch(/^312 new events attached \(12 times, /);
  });

  it('spans first_ts to ts on the Summary and the case clock', () => {
    const c = activityCase({ history: [hourly] });
    const row = summaryTimeline(c).rows.find((r) => r.title.startsWith('312 new events'));
    expect(row?.fromMs).toBe(Date.parse(hourly.first_ts));
    expect(row?.ms).toBe(Date.parse(hourly.ts));
    const lane = caseClockLane(c, Date.parse('2026-12-12T16:00:00Z'));
    const marker = lane?.markers.find((m) => m.title.startsWith('312 new events'));
    expect(marker?.from).toBeLessThan(marker?.at ?? 0);
  });
});
