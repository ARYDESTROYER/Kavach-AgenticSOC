/**
 * An in-page section link never drops focus to the page body (Round 18 integration review,
 * LIVE-1). The Summary's links switch tabs, and the tab switch removes the link that was
 * clicked. When the section asked for is not on the new tab, focus moves to the tab's
 * panel; when it is, its heading takes focus (CaseDetail.requested-tab.test.tsx).
 *
 * Here Evidence is a stub without the Related cases section, so "All related" asks for a
 * section the tab does not hold.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const CASE = {
  case_id: 'c-focus-1',
  case_number: 'CASE-2026-0420',
  title: 'Repeated SSH failures from one source',
  status: 'open',
  verdict: 'NEEDS_HUMAN',
  risk_score: 30,
  severity_band: 'low',
  updated_at: '2026-10-10T10:00:00Z',
  created_at: '2026-10-10T09:00:00Z',
  history: [],
};

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const target: Record<string, unknown> = {
    getCase: vi.fn((id: string) => Promise.resolve({ ...CASE, case_id: id })),
    get: vi.fn((path: string) =>
      Promise.resolve(
        String(path).endsWith('/triage')
          ? { related: [{ case_id: 'c-same-1', case_number: 'CASE-2026-0421', title: 'Same user', verdict: 'TRUE_POSITIVE', status: 'closed', relationship: ['same_entity'] }] }
          : {},
      ),
    ),
  };
  const fake = new Proxy(target, {
    get: (t, prop) => {
      if (prop === 'then') return undefined;
      if (!(prop in t)) t[prop as string] = vi.fn(() => Promise.resolve({}));
      return t[prop as string];
    },
  });
  target.cases = { threatContext: () => Promise.resolve({}) };
  return { ...actual, api: fake };
});

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ username: 'probe', user: null, hasPermission: () => true }),
  useCan: () => () => true,
}));

vi.mock('../casedetail/EvidencePanel', () => ({
  EvidencePanel: () => <div data-testid="evidence-stub">Evidence without related cases</div>,
}));

import { CaseDetail } from '@/soc/pages/CaseDetail';

describe('CaseDetail: an in-page section link whose section is absent', () => {
  it('moves focus to the tab panel, never to the page body', async () => {
    render(<CaseDetail caseId={CASE.case_id} presentation="embedded" onClose={() => undefined} />);
    await waitFor(() => expect(document.querySelector('[data-case-title]')).toHaveTextContent(/Repeated SSH failures/));
    const link = await screen.findByTestId('summary-link-related');
    link.focus();
    fireEvent.click(link);
    await screen.findByTestId('evidence-stub');
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    const panel = document.activeElement as HTMLElement;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel).toContainElement(screen.getByTestId('evidence-stub'));
  });
});
