/**
 * Overview — the KPI drill-down's DEPTH contract.
 *
 * `overview.drilldown.test.tsx` pins placement, population, in-place narrowing and the
 * three-valued honesty flag. THIS file pins the parts that stop the panel from answering
 * whole-population questions over one page of the newest rows:
 *
 *   1. SORT — a real server sort on an IMMUTABLE axis, with the menu built from the
 *      allow-list the response echoes.
 *   2. PAGING — `offset` under a PINNED HEAD, accumulating and deduping, resetting when
 *      the question changes, and never re-running the self-healing facet effects.
 *   3. FACETS — a scalar lifecycle GROUP the server resolves, a status menu that is the
 *      union of every page read, and a severity menu seeded from the server's whole-window
 *      band tally.
 *   4. HONESTY — a page-aware footer, and a footer that NAMES which narrowings were
 *      evaluated over the rows read rather than the population.
 *   5. HAND-OFF — the drill-through carries what the destination can honour and DISCLOSES
 *      what it cannot.
 *
 * Fully offline; nothing here touches #3 runtime behaviour.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const { fetchPostureMock } = vi.hoisted(() => ({ fetchPostureMock: vi.fn() }));
vi.mock('../pages/Metrics.posture.api', async () => {
  const actual = await vi.importActual<typeof import('../pages/Metrics.posture.api')>(
    '../pages/Metrics.posture.api',
  );
  return { ...actual, fetchPosture: fetchPostureMock };
});

// Opening a listed case mounts the SHARED <CaseDetail> over the dashboard. The real
// component reads auth context unconditionally and this page mounts under no
// <AuthProvider>, so it is stubbed to a probe (the same stub Scans and Investigate use).
vi.mock('@/soc/pages/CaseDetail', () => ({
  CaseDetail: ({ caseId }: { caseId?: string | null }) =>
    caseId ? <div data-testid="case-detail-probe">{caseId}</div> : null,
}));

const { listCasesMock, getMetricsMock, usageMock, trendsMock } = vi.hoisted(() => ({
  listCasesMock: vi.fn(),
  getMetricsMock: vi.fn(),
  usageMock: vi.fn(),
  trendsMock: vi.fn(),
}));
vi.mock('@/lib/api', () => ({
  api: {
    listCases: listCasesMock,
    getMetrics: getMetricsMock,
    usageSummary: usageMock,
    metricsTrends: trendsMock,
  },
}));

import Overview from '../pages/Overview';
import { AnnouncerProvider } from '../components/announcer';
import {
  DRILLDOWN_PAGE_LIMIT,
  DRILLDOWN_SORTS,
  dedupeById,
  mergeTokens,
} from '../components/KpiDrilldownPanel';
import { SEVERITY_BAND_ORDER } from '../components/badges';
import type { PostureResponse } from '../pages/Metrics.posture.api';
import type { Case, Metrics } from '@/lib/types';

/**
 * A cohort whose two timestamps DISAGREE about order.
 *
 * `axis-newest-created` is the newest by creation and the OLDEST by update;
 * `axis-newest-updated` is the reverse. Under the comparator this panel used to run —
 * `updated_at || created_at` — the second row would lead. It must not: the server orders
 * by the creation instant, which is immutable and is the same axis as both the range
 * bound and the head pin, and a client comparator on a different axis would silently
 * reshuffle the very pages the server just ordered.
 */
const CASES: Case[] = [
  {
    case_id: 'axis-newest-created',
    case_number: 'A-1',
    title: 'Newest by creation',
    status: 'open',
    risk_score: 40,
    created_at: '2026-07-01T06:00:00Z',
    updated_at: '2026-07-01T01:00:00Z',
  },
  {
    case_id: 'axis-newest-updated',
    case_number: 'A-2',
    title: 'Newest by update',
    status: 'investigating',
    risk_score: 90,
    created_at: '2026-07-01T02:00:00Z',
    updated_at: '2026-07-01T09:00:00Z',
  },
  {
    case_id: 'axis-oldest',
    case_number: 'A-3',
    title: 'Oldest all round',
    status: 'closed',
    risk_score: 10,
    created_at: '2026-07-01T00:00:00Z',
    updated_at: '2026-07-01T00:30:00Z',
  },
] as unknown as Case[];

const TRENDS = {
  window_hours: 24,
  bucket_minutes: 60,
  generated_at: '2026-07-01T08:00:00Z',
  buckets: [],
  truncated: false,
  store_total: 0,
  fetched: 0,
};

const METRICS = {
  total_cases: 3, open_cases: 2, needs_human_cases: 0, closed_cases: 1,
  by_status: {}, by_verdict: {}, persona_usage: {}, playbook_usage: {},
  avg_risk_score: 46, mttr_minutes: 60, resolved_count: 1, cases_per_day: [],
  feedback: {
    graded_cases: 0, feedback_count: 0, agreement_rate: 0, avg_accuracy: 0,
    avg_reasoning_quality: 0, avg_action_appropriateness: 0, time_saved_minutes: 0,
    outcome_distribution: {},
  },
  cost: {},
} as unknown as Metrics;

/**
 * The band tally is deliberately NOT a page-derived one: `high` has cases in the window
 * but NONE of the three rows above bands as `high` (risk 40/90/10 land elsewhere on the
 * ladder), and `low` is zero-filled. A page-scoped menu can therefore never offer `high`,
 * and a menu that trusted the tally's key ORDER would offer `low`.
 */
const BAND_TALLY = { critical: 3, high: 2, medium: 1, low: 0, info: 0 };

const POSTURE: PostureResponse = {
  window_hours: 24,
  generated_at: '2026-07-01T08:00:00Z',
  case_count: 6,
  severity_counts: BAND_TALLY,
  open_now: { count: 2, window_exempt: true, as_of: '2026-07-01T08:00:00Z', complete: true, reason: '' },
  window_covered: true,
  window_coverage_reason: '',
  oldest_fetched_at: '2026-06-30T08:00:00Z',
  lifecycle: {
    mtta_minutes: { p50: 45, p90: 120, mean: 60, max: 200, count: 2, available: true, reason: '' },
    mttr_minutes: { p50: 180, p90: 600, mean: 240, max: 900, count: 1, available: true, reason: '' },
    dwell_minutes: { p50: '—', p90: '—', mean: '—', max: '—', count: 0, available: false, reason: 'none yet' },
  },
  quality: {
    total_cases: 3, verdicted_cases: 2, true_positive_cases: 1, false_positive_cases: 1,
    needs_human_cases: 0, escalated_cases: 0, terminal_cases: 1, auto_closed_cases: 1,
    human_closed_cases: 0, system_closed_cases: 0,
    alert_to_incident_ratio: 0.5, false_positive_rate: 0.5, escalation_rate: 0,
    containment_rate: 0.5, automation_rate: 0.5,
  },
  aging: { queue_depth: 2, age_buckets: [], oldest: [], arrivals: 3, closures: 1, closure_vs_arrival: 0.33, backlog: 2 },
  sla: { enabled: false, evaluated: 0, response_breached: 0, response_at_risk: 0, resolve_breached: 0, resolve_at_risk: 0, attainment_pct: 100, breaching: [] },
};

/** The echo a current server sends back on any request that engages the new parameters. */
function echo(over: Record<string, unknown> = {}) {
  return {
    sortable_fields: DRILLDOWN_SORTS.map((s) => s.field).filter(
      (f, i, all) => all.indexOf(f) === i,
    ),
    sort_field: 'created_at',
    sort_order: 'desc',
    limit_applied: DRILLDOWN_PAGE_LIMIT,
    offset_applied: 0,
    max_offset: 10_000 - DRILLDOWN_PAGE_LIMIT,
    status_group_applied: null,
    ...over,
  };
}

/**
 * One page of the ACTIVE lifecycle group, answered by a store that resolved the group
 * itself: the page IS the population, and every row this request matches has been read.
 * The three-valued exactness flag is the ONLY thing a caller varies.
 */
function groupPage(exact: boolean) {
  return {
    cases: [CASES[0], CASES[1]],
    total: 2,
    window_total_exact: exact,
    ...echo({ status_group_applied: 'active' }),
  };
}

function renderOverview(onNavigate = vi.fn()) {
  return {
    onNavigate,
    ...render(
      <AnnouncerProvider>
        <Overview onNavigate={onNavigate} />
      </AnnouncerProvider>,
    ),
  };
}

async function openPanel(testId: string) {
  const tile = await screen.findByTestId(testId);
  // Opening from the STRIP is only reachable while nothing is open: behind an open panel
  // the strip is `aria-hidden` and `pointer-events: none`. Fail loudly here rather than
  // letting user-event's pointer guard report a modal scrim as an inert control.
  expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  await userEvent.click(tile);
  await screen.findByTestId('kpi-drilldown');
  await waitFor(() =>
    expect(
      screen.queryByTestId('kpi-drilldown-rows') ?? screen.getByTestId('kpi-drilldown-scope'),
    ).toBeInTheDocument(),
  );
  return tile;
}

/**
 * Re-point the OPEN panel at another metric through the panel's OWN switcher.
 *
 * Clicking a neighbouring TILE is no longer a user-reachable path, and forcing it
 * synthetically would not test this either: the pointerdown lands outside the layer, so
 * Radix dismisses the panel and the tile's own click then re-opens it. The panel would
 * CLOSE AND REOPEN rather than swap — remounting the fetch, which is precisely what the
 * double-fetch test below forbids — so the failure would have nothing to do with the
 * contract under test. The switcher reaches the SAME `onSelectMetric` path the panel's
 * render-phase re-seed is written for.
 */
async function switchMetric(key: string) {
  await userEvent.click(screen.getByTestId(`kpi-drilldown-metric-${key}`));
  await waitFor(() =>
    expect(screen.getByTestId('kpi-drilldown')).toHaveAttribute('data-kpi', key),
  );
}

const rowText = () =>
  screen.getAllByTestId('kpi-drilldown-row').map((r) => r.textContent ?? '');

const lastQuery = () =>
  (listCasesMock.mock.calls.at(-1)?.[0] ?? {}) as Record<string, unknown>;

/**
 * Open a Radix Select and read back the option labels it offers.
 *
 * Everything here happens INSIDE the drill-down's modal layer, and both halves survive
 * that: the Select's own portal is created AFTER the dialog ran `hideOthers` (which has
 * no MutationObserver), so it is never `aria-hidden` and the role queries resolve; and
 * the closing Escape dismisses the HIGHEST layer only, so it takes the listbox and leaves
 * the dialog beneath it standing. That is the layer stack, not the `defaultPrevented`
 * guard the panel used to carry.
 */
async function optionsOf(testId: string): Promise<string[]> {
  await userEvent.click(screen.getByTestId(testId));
  const listbox = await screen.findByRole('listbox');
  const labels = within(listbox)
    .getAllByRole('option')
    .map((o) => o.textContent ?? '');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  expect(screen.getByTestId('kpi-drilldown')).toBeInTheDocument();
  return labels;
}


/**
 * axe inside act(), as Chat.test.tsx does: the shell announcer re-sets its live region on a
 * 60 ms timer (useLiveAnnouncer) and the open panel announces itself, so the update can
 * land while axe walks the DOM. Outside act() React writes a warning to stderr, which fails
 * the strict Console gate.
 */
async function axeInAct(node: Element) {
  let results: Awaited<ReturnType<typeof axe>> | undefined;
  await act(async () => {
    results = await axe(node);
  });
  return results as Awaited<ReturnType<typeof axe>>;
}

// I35: a KPI tile's rolling numeral is a lazy chunk. Load it once before the file, so a case's
// first render never waits on a cold chunk that finishes loading after the case has ended, outside
// act.
beforeAll(async () => {
  await import('@/soc/components/motion/AnimatedNumber');
});

describe('Overview — KPI drill-down depth', () => {
  beforeEach(() => {
    fetchPostureMock.mockReset();
    listCasesMock.mockReset();
    getMetricsMock.mockReset();
    usageMock.mockReset();
    trendsMock.mockReset();
    trendsMock.mockResolvedValue(TRENDS);
    fetchPostureMock.mockResolvedValue(POSTURE);
    listCasesMock.mockResolvedValue({
      cases: CASES,
      total: CASES.length,
      window_total_exact: true,
      ...echo(),
    });
    getMetricsMock.mockResolvedValue(METRICS);
    usageMock.mockResolvedValue({ total_cost: 0, total_tokens: 0, call_count: 0, currency: 'USD' });
  });

  // ---- (A) server-side sort ----------------------------------------------- //

  it('asks the STORE to sort, on the immutable creation axis', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    listCasesMock.mockClear();
    await openPanel('kpi-total-cases');

    // The default sort is "Most recent", and it is `created_at desc` on the wire.
    const recent = DRILLDOWN_SORTS.find((s) => s.key === 'recent');
    expect(recent).toMatchObject({ field: 'created_at', order: 'desc' });
    expect(lastQuery()).toMatchObject({ sort_field: 'created_at', sort_order: 'desc' });

    // Both recency sorts share that axis — neither reads the MUTABLE update timestamp,
    // which is what made offset paging repeat and skip rows.
    for (const key of ['recent', 'oldest'] as const) {
      expect(DRILLDOWN_SORTS.find((s) => s.key === key)?.field).toBe('created_at');
    }

    // Re-derived from that axis: the visible order is by CREATION, so the case that is
    // newest by creation leads even though another row was updated far more recently.
    // Under the comparator this replaces, `axis-newest-updated` would have led.
    expect(rowText()[0]).toContain('Newest by creation');
    expect(rowText()[1]).toContain('Newest by update');
    expect(rowText()[2]).toContain('Oldest all round');
  });

  it('changes the server sort when the operator picks another ordering', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    listCasesMock.mockClear();

    await userEvent.click(screen.getByTestId('kpi-drilldown-sort'));
    await userEvent.click(await screen.findByRole('option', { name: 'Highest risk' }));
    await waitFor(() => expect(listCasesMock).toHaveBeenCalled());
    expect(lastQuery()).toMatchObject({ sort_field: 'risk_score', sort_order: 'desc' });
  });

  it('builds the sort MENU from the allow-list the server echoed', async () => {
    // A deployment whose store cannot order by risk. No client change; the menu must
    // simply stop offering an ordering that will not be applied.
    listCasesMock.mockResolvedValue({
      cases: CASES,
      total: CASES.length,
      window_total_exact: true,
      ...echo({ sortable_fields: ['created_at'] }),
    });
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    const labels = await optionsOf('kpi-drilldown-sort');
    const byCreation = DRILLDOWN_SORTS.filter((s) => s.field === 'created_at').map((s) => s.label);
    const byRisk = DRILLDOWN_SORTS.filter((s) => s.field === 'risk_score').map((s) => s.label);
    expect(labels).toEqual(byCreation);
    for (const gone of byRisk) expect(labels).not.toContain(gone);
  });

  // ---- (B) offset paging under a pinned head ------------------------------ //

  it('pages by OFFSET under one pinned head, accumulating and deduping rows', async () => {
    const pageOne = Array.from({ length: DRILLDOWN_PAGE_LIMIT }, (_, i) => ({
      ...CASES[0],
      case_id: `p1-${i}`,
      case_number: `P1-${i}`,
      title: `Page one row ${i}`,
    })) as unknown as Case[];
    // Page two deliberately REPEATS the last row of page one — the race the head pin
    // narrows but cannot close — plus one genuinely new row.
    const pageTwo = [
      pageOne[DRILLDOWN_PAGE_LIMIT - 1],
      { ...CASES[0], case_id: 'p2-new', case_number: 'P2-0', title: 'Page two row' },
    ] as unknown as Case[];

    listCasesMock.mockImplementation(async (q: Record<string, unknown>) =>
      (q.offset as number) === 0
        ? { cases: pageOne, total: 201, window_total_exact: true, ...echo() }
        : { cases: pageTwo, total: 201, window_total_exact: true, ...echo({ offset_applied: q.offset }) },
    );

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    const firstQuery = lastQuery();
    expect(firstQuery.offset).toBe(0);
    const pin = firstQuery.to;
    expect(typeof pin).toBe('string');
    expect(Number.isNaN(Date.parse(String(pin)))).toBe(false);

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(rowText().length).toBeGreaterThan(DRILLDOWN_PAGE_LIMIT));

    const secondQuery = lastQuery();
    expect(secondQuery.offset).toBe(DRILLDOWN_PAGE_LIMIT);
    // The SAME head instant, so a case created while the operator reads cannot shift
    // every subsequent offset by one.
    expect(secondQuery.to).toBe(pin);

    // 200 + 2 fetched, one of them a repeat → 201 distinct rows.
    expect(rowText()).toHaveLength(201);
    const ids = screen.getAllByTestId('kpi-drilldown-row').map((r) => r.textContent);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does NOT raise the client page limit past the server clamp', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    expect(lastQuery().limit).toBe(DRILLDOWN_PAGE_LIMIT);
    // One named module constant, mirrored by the server's own clamp, which stays.
    expect(DRILLDOWN_PAGE_LIMIT).toBe(200);
  });

  it('steps by the limit the SERVER echoed, not by the client constant', async () => {
    // A deployment that clamps below what this panel asks for. Without the echo, a
    // clamped page is indistinguishable from a small result set: the clamp raises no
    // error, sets no header and changes nothing else about the response. The panel would
    // then step `offset` by 200 over 50-row pages — leaving a 150-row hole between every
    // page — and would read the short first page as "the store is exhausted".
    const SERVED = 50;
    const page = (tag: string) =>
      Array.from({ length: SERVED }, (_, i) => ({
        ...CASES[0], case_id: `${tag}-${i}`, case_number: `${tag}-${i}`, title: `${tag} ${i}`,
      })) as unknown as Case[];
    listCasesMock.mockImplementation(async (q: Record<string, unknown>) => ({
      cases: page(`o${q.offset}`),
      total: 500,
      window_total_exact: true,
      ...echo({ limit_applied: SERVED, offset_applied: q.offset }),
    }));

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    // The request still ASKS for the client constant — that mirror is unchanged.
    expect(lastQuery().limit).toBe(DRILLDOWN_PAGE_LIMIT);
    // A 50-row page under a 50-row clamp is a FULL page, so there is more to read.
    const more = screen.getByTestId('kpi-drilldown-more');
    expect(more).toBeInTheDocument();

    await userEvent.click(more);
    // Contiguous under the served size, not the asked-for one.
    await waitFor(() => expect(lastQuery().offset).toBe(SERVED));
    await waitFor(() => expect(rowText()).toHaveLength(SERVED * 2));
  });

  it('resets paging on a range change, and takes a FRESH head pin for the new range', async () => {
    const many = Array.from({ length: DRILLDOWN_PAGE_LIMIT }, (_, i) => ({
      ...CASES[0], case_id: `m-${i}`, case_number: `M-${i}`, title: `Row ${i}`,
    })) as unknown as Case[];
    listCasesMock.mockResolvedValue({
      cases: many, total: 500, window_total_exact: true, ...echo(),
    });

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    const firstPin = lastQuery().to;

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(DRILLDOWN_PAGE_LIMIT));

    await userEvent.click(screen.getByTestId('kpi-drilldown-range'));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    await waitFor(() => expect(lastQuery().from).toBe('now-168h'));
    // Back to the first page of the NEW question…
    expect(lastQuery().offset).toBe(0);
    // …under its own pin: the previous range's head instant describes a population this
    // request is not asking about.
    expect(lastQuery().to).not.toBe(firstPin);
  });

  it('resets paging on a sort, search or facet change too', async () => {
    // A SMALL page that is nonetheless a FULL one, via the server's echoed clamp (as in
    // the a11y case below): the reset is the same at any page size, and a 200-row page
    // re-rendered on every keystroke made this case slow enough to time out under a
    // fully parallel run.
    const SERVED = 5;
    const many = Array.from({ length: SERVED }, (_, i) => ({
      ...CASES[0], case_id: `m-${i}`, case_number: `M-${i}`, title: `Row ${i}`,
    })) as unknown as Case[];
    listCasesMock.mockResolvedValue({
      cases: many, total: 500, window_total_exact: true, ...echo({ limit_applied: SERVED }),
    });
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(SERVED));
    await userEvent.click(screen.getByTestId('kpi-drilldown-sort'));
    await userEvent.click(await screen.findByRole('option', { name: 'Oldest first' }));
    await waitFor(() => expect(lastQuery().sort_order).toBe('asc'));
    expect(lastQuery().offset).toBe(0);

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(SERVED));
    await userEvent.type(screen.getByTestId('kpi-drilldown-search'), 'row');
    await waitFor(() => expect(lastQuery().offset).toBe(0));

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(SERVED));
    await userEvent.click(screen.getByTestId('kpi-drilldown-status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Open' }));
    await waitFor(() => expect(lastQuery().offset).toBe(0));
  });

  it('keeps the a11y contract with the paging control on screen', async () => {
    // A SMALL page that is nonetheless a FULL one, via the server's echoed clamp — so
    // the paging control renders while axe still only has three rows to walk.
    listCasesMock.mockResolvedValue({
      cases: CASES,
      total: 500,
      window_total_exact: true,
      ...echo({ limit_applied: CASES.length }),
    });
    renderOverview();
    await screen.findByTestId('page-hero');
    const tile = await openPanel('kpi-total-cases');
    const more = screen.getByTestId('kpi-drilldown-more');

    // The panel's own axe pass runs in `overview.a11y.test.tsx`, on a fixture whose
    // store is exhausted and which therefore never renders this control at all.
    //
    // `document.body`, NOT the render container: the panel — and with it the paging
    // control this whole test exists for — is portalled OUT of `container`, and
    // `container` is itself `aria-hidden` while the dialog is open. A container-scoped
    // run therefore audits neither the panel nor, meaningfully, the page, and reports
    // success. The probe on the line above the run is what keeps it non-vacuous.
    expect(document.body.querySelector('[data-testid="kpi-drilldown-more"]')).not.toBeNull();
    expect(await axeInAct(document.body)).toHaveNoViolations();

    // The paging control is a plain <button> inside the layer: it registers no
    // dismissable layer of its own, so Escape reaches Radix's document listener and
    // dismisses the TOP layer — this one. A control that portalled out and registered
    // nothing would swallow the key instead, and the panel would stop closing from it.
    more.focus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('kpi-drilldown')).toBeNull());
    expect(tile).toHaveFocus();
    // A generous budget, not a weakened assertion: a full axe pass over the whole
    // Overview plus an open panel is the slowest thing in this file, and the default
    // 5s is a scheduling accident away from failing under a fully parallel run.
  }, 20_000);

  it('does not double-fetch on a metric switch that changes the default range', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    listCasesMock.mockClear();

    // Total Cases opens on the dashboard window; Open Cases is window-EXEMPT and opens
    // all-time. A reset that ran as an EFFECT issued the old range's request first and
    // superseded it a tick later — discarded by the sequence guard, but paid for.
    //
    // Driven from the panel's own switcher, which is now the only way to re-point an
    // open panel. It reaches the identical render-phase re-seed the code under test
    // lives in; a synthetic click on the neighbouring TILE would instead dismiss the
    // modal and remount the panel, and the second fetch this test forbids would then be
    // issued by that remount rather than by the bug.
    await switchMetric('open-cases');
    await waitFor(() => expect(listCasesMock).toHaveBeenCalled());
    expect(listCasesMock).toHaveBeenCalledTimes(1);
    expect(lastQuery()).not.toHaveProperty('from');
  });

  it('keeps a selected facet across a page that contains none of it', async () => {
    // Page one carries both statuses; page two carries only one. A page-scoped facet menu
    // would drop the operator's selection the moment page two arrived — silently widening
    // the list they were reading.
    const pageOne = [
      { ...CASES[0], case_id: 'f-1', status: 'open', title: 'Open one' },
      { ...CASES[1], case_id: 'f-2', status: 'investigating', title: 'Investigating one' },
    ] as unknown as Case[];
    const pageTwo = [
      { ...CASES[0], case_id: 'f-3', status: 'open', title: 'Open two' },
    ] as unknown as Case[];
    const padded = [
      ...pageOne,
      ...Array.from({ length: DRILLDOWN_PAGE_LIMIT - 2 }, (_, i) => ({
        ...CASES[0], case_id: `pad-${i}`, status: 'open', title: `Pad ${i}`,
      })),
    ] as unknown as Case[];

    listCasesMock.mockImplementation(async (q: Record<string, unknown>) =>
      (q.offset as number) === 0
        ? { cases: padded, total: 300, window_total_exact: true, ...echo() }
        : { cases: pageTwo, total: 300, window_total_exact: true, ...echo() },
    );

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    await userEvent.click(screen.getByTestId('kpi-drilldown-status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Investigating' }));
    await waitFor(() => expect(rowText()).toHaveLength(1));

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(DRILLDOWN_PAGE_LIMIT));

    // Still selected, still filtering. The self-healing effects watch the SESSION union,
    // which a page can only grow, so a page arrival cannot invalidate a selection.
    await waitFor(() => expect(rowText()).toHaveLength(1));
    expect(rowText()[0]).toContain('Investigating one');
  });

  // ---- (C) facets that are not page-scoped -------------------------------- //

  it('pushes the two multi-status populations down as a SCALAR group', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');

    await openPanel('kpi-open-cases');
    expect(lastQuery().status_group).toBe('active');
    // Never a list: the query helper stringifies an array into ONE comma-joined term
    // that matches nothing, with no error at any layer.
    expect(Array.isArray(lastQuery().status_group)).toBe(false);
    expect(lastQuery()).not.toHaveProperty('status');

    await switchMetric('resolved-closed');
    await waitFor(() => expect(lastQuery().status_group).toBe('terminal'));

    // The cohort tiles have no lifecycle set to push down and must not invent one.
    await switchMetric('total-cases');
    expect(lastQuery()).not.toHaveProperty('status_group');
  });

  it('leaves Event activity out of the Open cases population (Round 19 EVR)', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-open-cases');
    expect(lastQuery().activity).toBe('exclude');
    // Only the open stock leaves it out; a cohort tile counts every arrival.
    await switchMetric('resolved-closed');
    await waitFor(() => expect(lastQuery().status_group).toBe('terminal'));
    expect(lastQuery()).not.toHaveProperty('activity');
  });

  it('offers the statuses seen across EVERY page read, and resets them per question', async () => {
    const pageOne = [
      { ...CASES[0], case_id: 'u-1', status: 'open', title: 'Open one' },
      ...Array.from({ length: DRILLDOWN_PAGE_LIMIT - 1 }, (_, i) => ({
        ...CASES[0], case_id: `u-pad-${i}`, status: 'open', title: `Pad ${i}`,
      })),
    ] as unknown as Case[];
    const pageTwo = [
      { ...CASES[0], case_id: 'u-2', status: 'escalated', title: 'Escalated one' },
    ] as unknown as Case[];
    listCasesMock.mockImplementation(async (q: Record<string, unknown>) =>
      (q.offset as number) === 0
        ? { cases: pageOne, total: 300, window_total_exact: true, ...echo() }
        : { cases: pageTwo, total: 300, window_total_exact: true, ...echo() },
    );

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    expect(await optionsOf('kpi-drilldown-status')).not.toContain('Escalated');

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    await waitFor(() => expect(lastQuery().offset).toBe(DRILLDOWN_PAGE_LIMIT));
    // The UNION, not the current page: page two's status joins page one's.
    const merged = await optionsOf('kpi-drilldown-status');
    expect(merged).toContain('Escalated');
    expect(merged).toContain('Open');

    // A range change asks about a different population, so the union starts again.
    await userEvent.click(screen.getByTestId('kpi-drilldown-range'));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 24 hours' }));
    await waitFor(() => expect(lastQuery().from).toBe('now-24h'));
    expect(await optionsOf('kpi-drilldown-status')).not.toContain('Escalated');
  });

  it('seeds the severity menu from the WHOLE-WINDOW band tally, in ladder order', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    const labels = (await optionsOf('kpi-drilldown-severity')).filter(
      (l) => l !== 'All severities',
    );

    // A band the WINDOW contains but no fetched row carries is offered — impossible for
    // a page-scoped menu, which is the whole point of seeding from the server tally.
    expect(labels).toContain('High');
    // A zero-filled band is not an option: the server has already said the window holds
    // none of it, so offering it would promise rows that do not exist.
    expect(labels).not.toContain('Low');
    expect(labels).not.toContain('Info');

    // Ordered by MEMBERSHIP in the client ladder, never by ZIPPING the server's key
    // order against a client index. The two ladders are the same names in OPPOSITE
    // order, so an index zip would invert severity silently. This assertion fails under
    // a naive zip: the tally's own key order is critical→high→medium, and its first key
    // paired with the client ladder's first entry would name the LOWEST band.
    const expected = [...SEVERITY_BAND_ORDER]
      .reverse()
      .filter((b) => (BAND_TALLY as Record<string, number>)[b] > 0)
      .map((b) => b.charAt(0).toUpperCase() + b.slice(1));
    expect(labels).toEqual(expected);
    expect(labels[0]).not.toBe(
      SEVERITY_BAND_ORDER[0].charAt(0).toUpperCase() + SEVERITY_BAND_ORDER[0].slice(1),
    );

    expect(screen.getByTestId('kpi-drilldown-caveats')).toHaveTextContent(
      /Severity options come from the window/i,
    );
  });

  it('falls back to a page-derived severity menu outside the dashboard window, and SAYS so', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    await userEvent.click(screen.getByTestId('kpi-drilldown-range'));
    await userEvent.click(await screen.findByRole('option', { name: 'All time' }));
    await waitFor(() =>
      expect(screen.getByTestId('kpi-drilldown-caveats')).toHaveTextContent(
        /Severity options are derived from the rows read/i,
      ),
    );
    const labels = (await optionsOf('kpi-drilldown-severity')).filter(
      (l) => l !== 'All severities',
    );
    // The tally covered the dashboard window; outside it, only the rows read can speak.
    expect(labels).not.toContain('High');
  });

  it('adds no verdict query parameter — that population stays client-side', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-false-positive-rate');
    expect(lastQuery()).not.toHaveProperty('verdict');
    expect(lastQuery()).not.toHaveProperty('decision_by');
  });

  // ---- (D) honesty --------------------------------------------------------- //

  /**
   * WHAT THE THREE TESTS BELOW CATCH.
   *
   * `window_total_exact` is three-valued, and `false` is a state a store really sends.
   * The compatibility `list_window` fallback resolves a lifecycle group in Python over
   * ONE bounded scan and reports not-exact for it — explicitly so even when NO time
   * window was asked for, because a scan is a lower bound whatever the request said.
   * The status-group tiles are the path that reaches it: they push a group down and,
   * being window-exempt, push down no window at all.
   *
   * Each test below names the wrong implementation it fails under, and each was run
   * against that mutation to confirm it does:
   *
   *   1. The not-exact cell fails once the flag stops being consulted at all
   *      (`complete = total != null && readThrough >= total`). Every row the store
   *      matched HAS been read here, so nothing but the flag separates this page from
   *      a complete one.
   *   2. The control fails whenever the footer is wired to one wording. The two cells
   *      differ in NOTHING but the flag — same tile, same rows, same total, same single
   *      page — so a footer hardcoded to "lower bound" would satisfy (1) for no reason
   *      and be caught here instead.
   *   3. The third cell fails under the collapse proper:
   *      `res.window_total_exact === true || !narrowed`, which keeps `true` vs
   *      not-`true` and decides the remaining case from the REQUEST SHAPE. Reading the
   *      flag two-valued cannot tell "no window was requested, so the total IS the whole
   *      population" from "the store could not prove this", and (3) is the cell with
   *      nothing narrowed for the request shape to be right about — the mutation renders
   *      it a complete page of a total the store expressly refused to prove. The
   *      expression that keeps the third value is
   *      `flag === true || (!narrowed && flag == null)`: an explicit `false` is never
   *      proof under any branch.
   */
  it('never reads an explicit not-exact as a complete page', async () => {
    listCasesMock.mockResolvedValue(groupPage(false));
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-open-cases');
    // The pushed-down lifecycle path, and no window: exactly the request whose
    // compatibility answer is "windowless but not exact".
    expect(lastQuery().status_group).toBe('active');
    expect(lastQuery()).not.toHaveProperty('from');

    // Every row the store matched was read, and the page still cannot be called
    // complete: the store said it could not prove the number it returned.
    const scope = () => screen.getByTestId('kpi-drilldown-scope');
    await waitFor(() => expect(scope()).toHaveTextContent(/lower bound/i));
    expect(scope()).toHaveTextContent('first 2 of 2 in this order');
    expect(scope()).not.toHaveTextContent(/complete/i);
    // The heading badge is a SECOND rendering of the same three-valued read, and the
    // negative assertion above is only sound while it stays OUT of this subtree.
    const badge = screen.getByTestId('kpi-drilldown-completeness');
    expect(badge).toHaveTextContent(/^Bounded page · lower bound$/);
    expect(scope().contains(badge)).toBe(false);
  });

  it('reads the SAME page as complete once the store proves the total', async () => {
    // The control. Identical fixture, flag flipped — so "lower bound" above is a read
    // of the flag and not a constant, and the pair fails in one direction or the other
    // for any implementation that stops distinguishing the three values.
    listCasesMock.mockResolvedValue(groupPage(true));
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-open-cases');

    const scope = () => screen.getByTestId('kpi-drilldown-scope');
    await waitFor(() => expect(scope()).toHaveTextContent(/complete page of 2 cases/i));
    expect(scope()).not.toHaveTextContent(/lower bound/i);
    // …and the badge flips with it. The pair is what stops the two surfaces drifting into
    // answering the same question differently.
    expect(screen.getByTestId('kpi-drilldown-completeness')).toHaveTextContent(
      /^Complete page$/,
    );
  });

  it('lets an explicit not-exact outrank the request shape', async () => {
    // A deployment that predates the group parameter: it ignores the unknown query
    // term, echoes nothing back, and answers with an undifferentiated page — but it
    // does carry the exactness flag, and its bounded scan reports not-exact. Nothing
    // the OPERATOR asked for narrowed this request: the tile is window-exempt, and the
    // group is not narrowing because the response never says it was applied (the head
    // pin does not count — it is this panel's own paging device). So `narrowed` is
    // false here, and `... || !narrowed` alone would call three of three rows a
    // complete page of a total the store expressly refused to prove.
    listCasesMock.mockResolvedValue({
      cases: CASES,
      total: CASES.length,
      window_total_exact: false,
    });
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-open-cases');
    expect(lastQuery().status_group).toBe('active');
    expect(lastQuery()).not.toHaveProperty('from');

    const scope = () => screen.getByTestId('kpi-drilldown-scope');
    await waitFor(() => expect(scope()).toHaveTextContent(/lower bound/i));
    expect(scope()).toHaveTextContent('first 3 of 3 in this order');
    expect(scope()).not.toHaveTextContent(/complete/i);
  });

  it('states a page-scoped range once it is past the first page', async () => {
    const many = Array.from({ length: DRILLDOWN_PAGE_LIMIT }, (_, i) => ({
      ...CASES[0], case_id: `s-${i}`, case_number: `S-${i}`, title: `Row ${i}`,
    })) as unknown as Case[];
    listCasesMock.mockImplementation(async (q: Record<string, unknown>) =>
      (q.offset as number) === 0
        ? { cases: many, total: 260, window_total_exact: true, ...echo() }
        : {
            cases: many.slice(0, 60).map((c, i) => ({ ...c, case_id: `s2-${i}` })),
            total: 260,
            window_total_exact: true,
            ...echo(),
          },
    );

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');
    // Page one: the old wording, unchanged — it really is the newest N.
    expect(screen.getByTestId('kpi-drilldown-scope')).toHaveTextContent(
      'first 200 of 260 in this order',
    );

    await userEvent.click(screen.getByTestId('kpi-drilldown-more'));
    // Page two: "first 260 of 260 in this order" would be a lie about WHICH rows were read, and the
    // completeness test now accounts for the offset instead of comparing the total with
    // one page's length.
    await waitFor(() =>
      expect(screen.getByTestId('kpi-drilldown-scope')).toHaveTextContent(
        /complete: all 260 cases read/i,
      ),
    );
    expect(screen.getByTestId('kpi-drilldown-scope')).not.toHaveTextContent(/first 260 of/);
    expect(screen.getByTestId('kpi-drilldown-scope')).toHaveTextContent(/2 pages read/i);
  });

  it('NAMES the narrowings that were evaluated over the rows read', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    // The critical tile's predicate is a READ-TIME band, which is stored, mapped and
    // materialised nowhere — it can only ever run over the rows that were read.
    await openPanel('kpi-total-critical');
    const caveats = () => screen.getByTestId('kpi-drilldown-caveats');
    expect(caveats()).toHaveTextContent(/not the whole population/i);
    expect(caveats()).toHaveTextContent(/population rule/i);
    expect(caveats()).toHaveTextContent(/the ordering/i);

    await userEvent.type(screen.getByTestId('kpi-drilldown-search'), 'newest');
    await waitFor(() => expect(caveats()).toHaveTextContent(/free-text search/i));
  });

  it('never presents the cohort total and a row count as the same measurement', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-critical');
    expect(screen.getByTestId('kpi-drilldown-caveats')).toHaveTextContent(
      /counts every case the store matched for this request; the counts above describe the rows read/i,
    );
  });

  it('excludes policy closes from the FP numerator, exactly as the rate does', async () => {
    const verdicted = [
      { ...CASES[0], case_id: 'fp-agent', title: 'Agent false positive', verdict: 'FALSE_POSITIVE' },
      {
        ...CASES[1],
        case_id: 'fp-policy',
        title: 'Policy closed',
        verdict: 'FALSE_POSITIVE',
        decision_by: 'analyst_policy',
      },
      {
        ...CASES[2],
        case_id: 'fp-policy-payload',
        title: 'Policy closed by payload',
        verdict: 'FALSE_POSITIVE',
        analyst_policy: { rule_identity: 'r' },
      },
    ] as unknown as Case[];
    listCasesMock.mockResolvedValue({
      cases: verdicted, total: 3, window_total_exact: true, ...echo(),
    });

    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-false-positive-rate');

    // The server's rate strips policy closes from BOTH halves before it counts anything,
    // so listing one as part of "the rate's numerator" would count a different
    // population than the numeral above it. Both fields the server predicate reads are
    // on the wire, so this is the same test rather than a disclosure of a mismatch.
    await waitFor(() => expect(rowText()).toHaveLength(1));
    expect(rowText()[0]).toContain('Agent false positive');
    expect(screen.getByTestId('kpi-drilldown')).toHaveTextContent(/excluding operator policy closes/i);
  });

  // ---- (E) the hand-off ---------------------------------------------------- //

  it('carries the operator’s facets through the drill-through', async () => {
    const { onNavigate } = renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    await userEvent.click(screen.getByTestId('kpi-drilldown-status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Investigating' }));
    await userEvent.click(screen.getByTestId('kpi-drilldown-drillthrough'));

    expect(onNavigate).toHaveBeenCalledWith(
      'cases',
      expect.objectContaining({ status: 'investigating' }),
    );
    // The panel does NOT close itself on a hand-off, and deliberately asserts nothing
    // about that here: `onNavigate` is a spy, so the route never changes and this page
    // never unmounts. In the app the navigation unmounts <Overview/> — and the panel it
    // owns with it — so the operator is never left behind a modal over a page they have
    // already left. If the hand-off ever stops unmounting this page, the dismissal
    // becomes the panel's own responsibility and belongs here as an assertion.
  });

  it('DISCLOSES what the destination cannot carry', async () => {
    renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-total-cases');

    // The Cases list has no seeded free-text search and no seeded ordering, so neither
    // travels — and a filter that silently disappeared on a hand-off is worse than one
    // that never travelled, because the list then looks authoritative and is wider than
    // it claims.
    await userEvent.type(screen.getByTestId('kpi-drilldown-search'), 'newest');
    await waitFor(() =>
      expect(screen.getByTestId('kpi-drilldown-carryover')).toHaveTextContent(
        /cannot carry .*search text/i,
      ),
    );

    await userEvent.click(screen.getByTestId('kpi-drilldown-status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Investigating' }));
    await waitFor(() =>
      expect(screen.getByTestId('kpi-drilldown-carryover')).toHaveTextContent(/carries .*status/i),
    );
  });

  it('still opens ONE case with no window, and widens nothing the operator set', async () => {
    const { onNavigate } = renderOverview();
    await screen.findByTestId('page-hero');
    await openPanel('kpi-open-cases');

    const panel = screen.getByTestId('kpi-drilldown');
    await userEvent.click(
      within(panel).getByRole('button', { name: /Open case Newest by creation/i }),
    );
    // NOTE for whoever un-stubs <CaseDetail>: it is a Radix Sheet, i.e. a SECOND layer
    // over this one. Stubbed to a plain <div> here (see the mock at the top of the file),
    // nothing stacks — which is the only reason the in-panel click further down still
    // reaches a top layer. Restore the real component and this file needs the layered
    // treatment `overview.lattice.test.tsx` gives the sheet.
    // The row opens the case OVER the dashboard rather than routing to it, so nothing is
    // handed over that could carry a window narrower than the row just clicked.
    expect(await screen.findByTestId('case-detail-probe')).toHaveTextContent(
      'axis-newest-created',
    );
    expect(onNavigate).not.toHaveBeenCalledWith(
      'cases',
      expect.objectContaining({ caseId: 'axis-newest-created' }),
    );

    // The window-exempt stock's own drill-THROUGH is still a navigation, and still
    // carries no window when the operator has not narrowed the range.
    onNavigate.mockClear();
    await userEvent.click(screen.getByTestId('kpi-drilldown-drillthrough'));
    expect(onNavigate).toHaveBeenCalledWith('cases', { status: '__active__' });
  });

  // ---- pure helpers -------------------------------------------------------- //

  it('dedupes by case id and keeps the first occurrence', () => {
    const a = [{ case_id: 'x' }, { case_id: 'y' }] as unknown as Case[];
    const b = [{ case_id: 'y' }, { case_id: 'z' }] as unknown as Case[];
    expect(dedupeById(a, b).map((c) => c.case_id)).toEqual(['x', 'y', 'z']);
    expect(dedupeById(a, []).map((c) => c.case_id)).toEqual(['x', 'y']);
  });

  it('keeps the previous array IDENTITY when a union gains nothing', () => {
    // Not an optimisation: the facet menus are derived from these unions and the
    // self-healing effects are keyed on the menus, so a fresh array on every page would
    // re-run the very effects that must not fire on a page arrival.
    const previous = ['open'];
    expect(mergeTokens(previous, ['open', '', null, undefined, '  open  '])).toBe(previous);
    expect(mergeTokens(previous, ['escalated'])).toEqual(['open', 'escalated']);
    expect(previous).toEqual(['open']);
  });
});
