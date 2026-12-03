/**
 * CaseDetail: the Summary tab, mounted (Round 17, critiques 1, 4 and 16).
 *
 *   - Opening a case on the Summary makes the same reads the Brief made before Round 17
 *     (the triage read carries the MITRE names), and asks for neither the stages nor the
 *     trace until their sheets open.
 *   - "View record" reads the trace once; "How this case was built" reads the stages once.
 *   - One right-edge sheet at a time: a tab change, the review sheet and a case switch close
 *     a Summary sheet.
 *   - A switched case never shows the previous case's techniques.
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const CASE = {
  case_id: 'c-sum-1',
  case_number: 'CASE-000501',
  title: 'Password spray against the VPN',
  status: 'escalated',
  verdict: 'TRUE_POSITIVE',
  decision_by: 'system',
  confidence: 0.91,
  risk_score: 74,
  severity_band: 'high',
  summary: 'Many accounts saw failed sign-ins from one address.',
  entity: { type: 'ip', value: '203.0.113.9' },
  member_event_keys: ['k1', 'k2'],
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  created_at: '2026-11-03T08:08:00Z',
  updated_at: '2026-11-03T08:09:00Z',
  mitre: ['T1110'],
  automation_actions: [{ action: 'tag', detail: 'tag=vpn', rule_id: 'r1' }],
  history: [{ event: 'decision', status: 'escalated', decision_by: 'system', ts: '2026-11-03T08:09:00Z' }],
};

const MITRE: Record<string, unknown[]> = {
  'c-sum-1': [{ id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] }],
  'c-sum-2': [],
};

/** Every client call, as "method path" (a path only for the path-taking methods). */
const calls = vi.hoisted(() => [] as string[]);

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const answers: Record<string, (...args: unknown[]) => unknown> = {
    getCase: (id) => ({ ...CASE, case_id: id as string, mitre: id === 'c-sum-2' ? [] : CASE.mitre }),
    get: (path) => {
      const p = String(path);
      const triage = /^cases\/([^/]+)\/triage$/.exec(p);
      if (triage) return { chips: null, mitre: MITRE[decodeURIComponent(triage[1])] ?? [], mitre_total: (MITRE[decodeURIComponent(triage[1])] ?? []).length };
      if (p.endsWith('/stages')) return { case_id: 'x', stages: [] };
      if (p.endsWith('/timeline')) return { case_id: 'x', total: 0, totals: { cost: 0, tokens: 0 }, spans: [] };
      return {};
    },
  };
  const target: Record<string, unknown> = {};
  const record = (name: string) =>
    vi.fn((...args: unknown[]) => {
      const first = args[0];
      const second = args[1];
      calls.push(
        name === 'request' ? `${name} ${String(second)}` : typeof first === 'string' && name !== 'getCase' ? `${name} ${first}` : name,
      );
      const answer = answers[name];
      return Promise.resolve(answer ? answer(...args) : {});
    });
  const fake = new Proxy(target, {
    get: (t, prop) => {
      if (prop === 'then') return undefined;
      if (!(prop in t)) t[prop as string] = record(String(prop));
      return t[prop as string];
    },
  });
  return {
    ...actual,
    api: fake,
    request: vi.fn((method: string, path: string) => {
      calls.push(`request ${path}`);
      return Promise.resolve(
        path.endsWith('/files')
          ? { case_id: 'x', files: [], deleted: [], count: 0, bytes: 0, can_upload: false, limits: {} }
          : { runs: [], progress: {}, newer_versions: {}, other_tasks: [], revision: 1 },
      );
    }),
  };
});

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ username: 'probe', hasPermission: () => true, user: null }),
  useOptionalAuth: () => ({ hasPermission: () => true }),
  useCan: () => () => true,
}));

import { api } from '@/lib/api';
import { CaseDetail } from '@/soc/pages/CaseDetail';

function Host({ caseId = CASE.case_id }: { caseId?: string }) {
  return <CaseDetail caseId={caseId} presentation="embedded" onClose={() => undefined} />;
}

async function loaded() {
  await waitFor(() => expect(document.querySelector('[data-case-title]')).toHaveTextContent(/Password spray/));
}

const settle = () => act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 60)));
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const reads = (suffix: string) => calls.filter((c) => c.endsWith(suffix)).length;

/** The paths of the reads made on open, with the case id written as {id}. */
function openSet(): string[] {
  return [...new Set(calls.map((c) => c.replace(new RegExp(CASE.case_id, 'g'), '{id}')))].sort();
}

beforeEach(() => {
  calls.length = 0;
  window.localStorage.clear();
});

afterEach(() => {
  (api.get as unknown as Mock).mockClear();
});

describe('opening a case on the Summary', () => {
  it('makes the reads the Brief made, and asks for neither the stages nor the trace', async () => {
    render(<Host />);
    await loaded();
    await settle();
    expect(tab(/^Summary/)).toHaveAttribute('data-state', 'active');
    // The pre-Round 17 set, recorded against the Brief's CaseDetail (2e5f1835) with this
    // same harness: no read was added for the Summary (its MITRE names ride on triage).
    expect(openSet()).toEqual(
      [
        'caseRationale {id}',
        'get cases/{id}/campaign',
        'get cases/{id}/triage',
        'getCase',
        'getModels',
        'getSettings',
        'request cases/{id}/runbooks',
        'request investigations/active',
      ].sort(),
    );
    expect(reads('/stages')).toBe(0);
    expect(reads('/timeline')).toBe(0);
  });

  it('shows the techniques the triage read named, in the Context module', async () => {
    render(<Host />);
    await loaded();
    const context = await screen.findByTestId('summary-context');
    expect(within(context).getByText('T1110')).toBeInTheDocument();
    expect(within(context).getByText('Brute Force')).toBeInTheDocument();
  });
});

describe('the Summary sheets', () => {
  it('reads the trace once when the Decision record opens, and closes it on a tab change', async () => {
    render(<Host />);
    await loaded();
    await settle();
    fireEvent.click(await screen.findByTestId('summary-view-record'));
    expect(await screen.findByRole('dialog', { name: 'Decision record' })).toBeInTheDocument();
    await waitFor(() => expect(reads('/timeline')).toBe(1));
    expect(reads('/stages')).toBe(0);
    fireEvent.mouseDown(tab(/^Evidence/));
    await waitFor(() => expect(tab(/^Evidence/)).toHaveAttribute('data-state', 'active'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Decision record' })).toBeNull());
  });

  it('reads the stages once when the build story opens, and closes it on a case switch', async () => {
    const { rerender } = render(<Host />);
    await loaded();
    await settle();
    fireEvent.click(await screen.findByTestId('summary-build-story'));
    expect(await screen.findByRole('dialog', { name: 'How this case was built' })).toBeInTheDocument();
    await waitFor(() => expect(reads('/stages')).toBe(1));
    rerender(<Host caseId="c-sum-2" />);
    // Once the next case has loaded, the sheet stays closed (it never reopens on it).
    await waitFor(() => expect(calls.some((c) => c === 'get cases/c-sum-2/triage')).toBe(true));
    await settle();
    expect(screen.queryByRole('dialog', { name: 'How this case was built' })).toBeNull();
    expect(reads('cases/c-sum-2/stages')).toBe(0);
  });

  it('keeps one right-edge sheet: the build story replaces the Decision record', async () => {
    render(<Host />);
    await loaded();
    await settle();
    fireEvent.click(await screen.findByTestId('summary-view-record'));
    await screen.findByRole('dialog', { name: 'Decision record' });
    fireEvent.click(screen.getByTestId('summary-build-story'));
    await screen.findByRole('dialog', { name: 'How this case was built' });
    expect(screen.queryByRole('dialog', { name: 'Decision record' })).toBeNull();
  });
});

describe('a case switch', () => {
  it("never shows the previous case's techniques", async () => {
    const { rerender } = render(<Host />);
    await loaded();
    expect(await screen.findByTestId('summary-context')).toHaveTextContent('T1110');
    rerender(<Host caseId="c-sum-2" />);
    await waitFor(() => expect(calls.some((c) => c === 'get cases/c-sum-2/triage')).toBe(true));
    await settle();
    expect(screen.queryByTestId('summary-context')).toBeNull();
    expect(document.body).not.toHaveTextContent('Brute Force');
  });

  it('clears the techniques before the next triage read answers', async () => {
    let release: () => void = () => undefined;
    const get = api.get as unknown as Mock;
    const original = get.getMockImplementation();
    const { rerender } = render(<Host />);
    await loaded();
    expect(await screen.findByTestId('summary-context')).toHaveTextContent('T1110');
    get.mockImplementation((path: string) => {
      calls.push(`get ${path}`);
      if (String(path) === 'cases/c-sum-2/triage') {
        return new Promise((resolve) => {
          release = () => resolve({ chips: null, mitre: [], mitre_total: 0 });
        });
      }
      return original ? original(path) : Promise.resolve({});
    });
    rerender(<Host caseId="c-sum-2" />);
    await waitFor(() => expect(document.querySelector('[data-case-title]')).toBeTruthy());
    await settle();
    // The read for the new case is still out: the old names are already gone.
    expect(screen.queryByTestId('summary-context')).toBeNull();
    await act(async () => release());
    if (original) get.mockImplementation(original);
  });
});

/** React is imported for the JSX runtime in older setups. */
void React;
