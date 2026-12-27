/**
 * The case's keyboard with a guided tour step shown (Round 21 TOUR-D25, SPEC 12.3). The step is
 * non-modal and tells the person to press Alt+1 to Alt+6 and `]`, so those keys act on the case
 * with focus in the page or in the step; every other key typed in the step belongs to it, so
 * `a` typed there acknowledges nothing.
 */
import * as React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { Case } from '@/lib/types';

const NOW = '2026-11-23T12:00:00Z';
const OPEN_CASE = {
  case_id: 'c-tour-1',
  case_number: 'CASE-0301',
  title: 'Password spraying against the VPN',
  status: 'open',
  verdict: 'TRUE_POSITIVE',
  confidence: 0.81,
  risk_score: 72,
  severity_band: 'high',
  first_seen_millis: Date.parse('2026-11-23T11:50:00Z'),
  created_at: NOW,
  updated_at: NOW,
  history: [],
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
import { TourCard } from '@/soc/tours/TourCard';
import { TOUR_STEP_ATTR } from '@/soc/tours/attr';

const TIER2 = ['cases:read', 'cases:write', 'cases:comment', 'cases:assign', 'cases:close'];

const step = {
  idBase: 'tour-cd',
  tourTitle: 'Triage a case',
  n: 4,
  total: 6,
  copy: { title: 'Views of one case', body: 'Alt+1 to Alt+6 move between them.' },
  missing: false,
  opening: null,
  busy: false,
  nextTour: null,
  onNext: vi.fn(),
  onBack: vi.fn(),
  onClose: vi.fn(),
  onNextTour: vi.fn(),
};

function Host() {
  return (
    <>
      <CaseDetail caseId={OPEN_CASE.case_id} presentation="embedded" onClose={() => undefined} />
      <TourCard {...step} headingRef={React.createRef()} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />
    </>
  );
}

async function renderCase() {
  render(<Host />);
  await waitFor(() => expect(document.querySelector('[data-case-title]')).toHaveTextContent(OPEN_CASE.title as string));
}

const stepHeading = () => document.querySelector(`[${TOUR_STEP_ATTR}] h2, [${TOUR_STEP_ATTR}] [id$="-title"]`) as HTMLElement;
const evidenceActive = () => screen.getByRole('tab', { name: /^Evidence/ }).getAttribute('data-state') === 'active';

beforeEach(() => {
  env.cases = { [OPEN_CASE.case_id]: OPEN_CASE };
  env.review = null;
  env.grants = new Set(['cases:read', 'cases:write', 'cases:comment', 'cases:assign', 'cases:close']);
  window.localStorage.clear();
});

afterEach(() => {
  delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
});

describe('with a triage step shown', () => {
  it('the step is the one the case recognises', async () => {
    await renderCase();
    expect(TOUR_STEP_ATTR).toBe('data-tour-step');
    expect(document.querySelector(`[${TOUR_STEP_ATTR}][role="dialog"]`)).not.toBeNull();
    expect(stepHeading()).not.toBeNull();
  });

  it('Alt+2 selects Evidence with focus in the page', async () => {
    await renderCase();
    const title = document.querySelector('[data-case-title]') as HTMLElement;
    title.focus();
    fireEvent.keyDown(title, { key: '2', code: 'Digit2', altKey: true });
    await waitFor(() => expect(evidenceActive()).toBe(true));
  });

  it('Alt+2 selects Evidence with focus in the step', async () => {
    await renderCase();
    const heading = stepHeading();
    heading.focus();
    fireEvent.keyDown(heading, { key: '2', code: 'Digit2', altKey: true });
    await waitFor(() => expect(evidenceActive()).toBe(true));
  });

  it('] opens the case facts from the step', async () => {
    (HTMLElement.prototype as { checkVisibility?: () => boolean }).checkVisibility = () => false;
    await renderCase();
    fireEvent.keyDown(stepHeading(), { key: ']' });
    await screen.findByRole('dialog', { name: 'Case facts' });
  });

  it('a typed in the step acknowledges nothing, while from the page it opens the action', async () => {
    await renderCase();
    const before = document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;
    fireEvent.keyDown(stepHeading(), { key: 'a' });
    await act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 30)));
    expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length).toBe(before);
    const title = document.querySelector('[data-case-title]') as HTMLElement;
    title.focus();
    fireEvent.keyDown(title, { key: 'a' });
    await waitFor(() => expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length).toBeGreaterThan(before));
  });
});
