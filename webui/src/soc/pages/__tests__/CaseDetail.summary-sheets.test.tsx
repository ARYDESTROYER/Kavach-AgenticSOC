/**
 * CaseDetail: the Summary's side sheets, mounted (Round 17 review).
 *
 *   - Focus goes back to a sheet's opener only when that sheet itself is dismissed (Close,
 *     Escape). When the other Summary sheet, the review sheet, a tab change or a case switch
 *     takes its place, focus stays where that went (WCAG 2.4.3).
 *   - One right-edge sheet at a time, proved by behaviour: the review sheet and the
 *     narrow-pane facts sheet close an open Summary sheet, and "View record" closes the
 *     review sheet.
 *   - The case's keyboard still works while a Summary sheet is open: Alt+2 opens Evidence
 *     (and closes the sheet), from the case or from inside the sheet.
 *   - A Summary module's link to another tab gives focus to that tab's trigger.
 *   - In the sheet presentation (a case opened from the Overview or Investigate is itself a
 *     modal sheet), a click inside the Decision record never dismisses the case.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { Case } from '@/lib/types';

const NOW = '2026-11-23T12:00:00Z';
const AGENT_CLOSED = {
  case_id: 'c-sheet-1',
  case_number: 'CASE-0201',
  title: 'Weekly scanner sweep',
  status: 'closed',
  decision_by: 'agent',
  verdict: 'FALSE_POSITIVE',
  confidence: 0.93,
  risk_score: 12,
  severity_band: 'low',
  disposition: 'false_positive',
  first_seen_millis: Date.parse('2026-11-23T11:50:00Z'),
  created_at: NOW,
  updated_at: NOW,
  history: [{ ts: NOW, event: 'decision', status: 'closed', decision_by: 'agent', escalate: false }],
  feedback: [],
} as unknown as Case;

const env = vi.hoisted(() => ({
  grants: new Set<string>(),
  cases: {} as Record<string, unknown>,
  review: null as null | Record<string, unknown>,
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn(), warning: vi.fn() } }));

vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(status: number, message: string, body?: unknown) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }
  const target: Record<string, unknown> = {
    getCase: vi.fn((id: string) => Promise.resolve(env.cases[id])),
    getModels: vi.fn(() => Promise.resolve({ providers: {} })),
    getSettings: vi.fn(() => Promise.resolve({ prefs: {}, configured: {}, read_only: false })),
  };
  return {
    ApiError,
    api: new Proxy(target, {
      get: (t, prop) => {
        if (prop === 'then') return undefined;
        if (!(prop in t)) t[prop as string] = vi.fn(() => Promise.resolve({}));
        return t[prop as string];
      },
    }),
  };
});

vi.mock('@/lib/api-reviews', () => ({
  getCaseReviewState: vi.fn((caseId: string) => Promise.resolve({ ...env.review, case_id: caseId })),
  recordReview: vi.fn(() => Promise.resolve({ agrees: true, can_reopen: true, sampled: true, review_id: 'acr-1' })),
}));

vi.mock('@/soc/auth', () => {
  const has = (resource: string, action: string) => env.grants.has(`${resource}:${action}`);
  return {
    useAuth: () => ({ username: 't2', role: 'analyst_tier2', authEnabled: true, rbacEnabled: true, hasPermission: has, user: null }),
    useOptionalAuth: () => ({ hasPermission: has }),
  };
});

import { CaseDetail } from '@/soc/pages/CaseDetail';

const TIER2 = ['cases:read', 'cases:write', 'cases:comment', 'cases:assign', 'cases:close'];

/** A queue row outside the case, as Case Manager has: it switches the case. */
function Host({ presentation = 'embedded', onClose = () => undefined }: { presentation?: 'embedded' | 'sheet'; onClose?: () => void }) {
  const [caseId, setCaseId] = React.useState(AGENT_CLOSED.case_id);
  return (
    <>
      <button type="button" onClick={() => setCaseId('c-sheet-2')}>
        Next case in the queue
      </button>
      <CaseDetail caseId={caseId} presentation={presentation} onClose={onClose} />
    </>
  );
}

async function renderCase(props: React.ComponentProps<typeof Host> = {}) {
  render(<Host {...props} />);
  await waitFor(() => expect(document.querySelector('[data-case-title]')).toHaveTextContent(AGENT_CLOSED.title as string));
  await screen.findByTestId('summary-view-record');
}

/** Radix moves focus on open in an effect and returns it on close after a timeout. */
const settle = () => act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 60)));
const dialog = (name: string) => screen.queryByRole('dialog', { name });
const focusedDialog = () => (document.activeElement as HTMLElement | null)?.closest('[role="dialog"]')?.getAttribute('aria-labelledby');

async function openRecord() {
  const link = screen.getByTestId('summary-view-record');
  link.focus();
  fireEvent.click(link);
  await screen.findByRole('dialog', { name: 'Decision record' });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Decision record' })).toHaveFocus());
  return link;
}

beforeAll(async () => {
  await import('@/soc/pages/casedetail/review/ReviewCard');
});

beforeEach(() => {
  env.cases = {
    [AGENT_CLOSED.case_id]: AGENT_CLOSED,
    'c-sheet-2': { ...AGENT_CLOSED, case_id: 'c-sheet-2', case_number: 'CASE-0202', title: 'Second sweep' },
  };
  env.review = { agent_closed: true, state: 'pending', can_record: true, review_id: 'acr-1', sampled_at: NOW, expires_at: '2026-11-30T12:00:00Z' };
  env.grants = new Set(TIER2);
  window.localStorage.clear();
});

afterEach(() => {
  delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
});

describe('focus when a Summary sheet closes', () => {
  it('stays in the build story when it replaces the Decision record', async () => {
    await renderCase();
    await openRecord();
    const story = screen.getByTestId('summary-build-story');
    story.focus();
    fireEvent.click(story);
    const sheet = await screen.findByRole('dialog', { name: 'How this case was built' });
    await settle();
    await settle();
    expect(dialog('Decision record')).toBeNull();
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(story);
  });

  it('stays in the review sheet when Start review opens with the record open', async () => {
    await renderCase();
    const viewRecord = await openRecord();
    fireEvent.click(screen.getByRole('button', { name: 'Start review' }));
    const review = await screen.findByRole('dialog', { name: 'Review this auto-close' });
    await settle();
    await settle();
    // One right-edge sheet: the review closed the record.
    expect(dialog('Decision record')).toBeNull();
    expect(review.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(viewRecord);
  });

  it('stays on the queue when a case switch closes the record', async () => {
    await renderCase();
    await openRecord();
    const row = screen.getByRole('button', { name: 'Next case in the queue' });
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(document.querySelector('[data-case-title]')).toHaveTextContent('Second sweep'));
    await settle();
    await settle();
    expect(dialog('Decision record')).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('returns to "View record" when the record itself is dismissed', async () => {
    await renderCase();
    const viewRecord = await openRecord();
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Decision record' }), { key: 'Escape' });
    await waitFor(() => expect(dialog('Decision record')).toBeNull());
    await waitFor(() => expect(viewRecord).toHaveFocus());
  });
});

describe('one right-edge sheet at a time', () => {
  it('"View record" closes an open review sheet', async () => {
    await renderCase();
    // I57: Start review draws once the case's review state is read, after the Summary; the click
    // waits for the button it presses.
    fireEvent.click(await screen.findByRole('button', { name: 'Start review' }));
    await screen.findByRole('dialog', { name: 'Review this auto-close' });
    fireEvent.click(screen.getByTestId('summary-view-record'));
    await screen.findByRole('dialog', { name: 'Decision record' });
    await waitFor(() => expect(dialog('Review this auto-close')).toBeNull());
  });

  it('the narrow-pane facts sheet closes a Summary sheet', async () => {
    // The pane is too narrow for the inspector column: `]` opens the facts sheet.
    (HTMLElement.prototype as { checkVisibility?: () => boolean }).checkVisibility = () => false;
    await renderCase();
    await openRecord();
    fireEvent.keyDown(document.body, { key: ']' });
    await screen.findByRole('dialog', { name: 'Case facts' });
    await waitFor(() => expect(dialog('Decision record')).toBeNull());
    await settle();
    expect(focusedDialog()).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Case facts' }).contains(document.activeElement)).toBe(true);
  });
});

describe("the case's keyboard while a Summary sheet is open", () => {
  it('Alt+2 from the case opens Evidence and closes the sheet', async () => {
    await renderCase();
    await openRecord();
    const title = document.querySelector('[data-case-title]') as HTMLElement;
    title.focus();
    fireEvent.keyDown(title, { key: '2', code: 'Digit2', altKey: true });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Evidence/ })).toHaveAttribute('data-state', 'active'));
    await waitFor(() => expect(dialog('Decision record')).toBeNull());
  });

  it('Alt+2 from inside the sheet does too, and the selected tab takes focus', async () => {
    await renderCase();
    await openRecord();
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Decision record' }), { key: '2', code: 'Digit2', altKey: true });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Evidence/ })).toHaveAttribute('data-state', 'active'));
    await waitFor(() => expect(dialog('Decision record')).toBeNull());
    await settle();
    await settle();
    // Focus went down with the sheet: the selected tab takes it, never <body>.
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a letter typed inside the sheet still belongs to the sheet', async () => {
    await renderCase();
    await openRecord();
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Decision record' }), { key: 'c' });
    await settle();
    expect(screen.queryByRole('dialog', { name: /Close/ })).toBeNull();
  });
});

describe('a Summary link to another tab', () => {
  it('gives focus to the selected tab trigger, never <body>', async () => {
    await renderCase();
    const link = screen.getByTestId('summary-link-investigation');
    link.focus();
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByRole('tab', { name: /^AI investigation/ })).toHaveAttribute('data-state', 'active'));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^AI investigation/ })).toHaveFocus());
  });
});

describe('the sheet presentation (a case opened from the Overview)', () => {
  it('a click inside the Decision record never dismisses the case', async () => {
    const onClose = vi.fn();
    await renderCase({ presentation: 'sheet', onClose });
    expect(screen.getByRole('dialog', { name: 'Case detail' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('summary-view-record'));
    const record = await screen.findByRole('dialog', { name: 'Decision record' });
    expect(record).toHaveAttribute('data-case-sheet');
    // Radix arms its outside-pointer listener on the next tick.
    await settle();
    const inside = within(record).getByRole('heading', { name: 'Decision record' });
    fireEvent.pointerDown(inside);
    fireEvent.mouseDown(inside);
    fireEvent.pointerUp(inside);
    fireEvent.click(inside);
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Case detail' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Decision record' })).toBeInTheDocument();
  });
});
