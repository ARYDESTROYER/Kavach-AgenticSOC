/**
 * Round 19 SRC (sources SPEC 5.3, 7.2): the Test panel. Groups run in order, one request
 * each with one run id; a group answering `stop` ends the run and marks the rest "Not run"
 * with its sentence under the group header; Stop sends nothing more and reads "Stopped by
 * you."; rows wait, check and fill; the first failure opens and scrolls into view once and
 * is said in the live region with the end of the run; one check re-runs alone; an option
 * change re-runs only what it affects.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SourceTestCheck, SourceTestGroup, SourceTestGroupResult, SourceTestReport, SourceTestRequest } from '@/lib/types-sources';

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return { ...actual, runSourceTestGroup: runMock };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { TestPanel } from '../TestPanel';
import { GROUP_CHECKS } from '../useSourceTestRun';

function check(id: string, group: SourceTestGroup, status: SourceTestCheck['status'] = 'pass', summary = `${id} ok.`): SourceTestCheck {
  return { id, group, title: GROUP_CHECKS[group].find((c) => c.id === id)?.title ?? id, status, summary, remediation: null, evidence: {}, calls: [], fixes: [], duration_ms: 3 };
}

function result(group: SourceTestGroup, checks: SourceTestCheck[], extra: Partial<SourceTestGroupResult> = {}): SourceTestGroupResult {
  return {
    run_id: 'r'.repeat(32),
    group,
    source_id: 'es-1',
    source_name: 'Prod ES',
    source_type: 'elasticsearch',
    endpoint: 'https://es:9200',
    draft: false,
    demo: false,
    started_at: '2026-12-13T03:00:00Z',
    finished_at: '2026-12-13T03:00:01Z',
    duration_ms: 10,
    checks,
    feeds_tested: [''],
    feeds_more: 0,
    stop: false,
    stop_reason: null,
    stored: false,
    suggestions: null,
    ...extra,
  };
}

const PASSING: Record<string, SourceTestGroupResult> = {
  connection: result('connection', [check('C1', 'connection'), check('C2', 'connection')]),
  identity: result('identity', [check('C3', 'identity'), check('C4', 'identity'), check('C5', 'identity', 'not_permitted')]),
  indices: result('indices', GROUP_CHECKS.indices.map((c) => check(c.id, 'indices'))),
  data: result('data', GROUP_CHECKS.data.map((c) => check(c.id, 'data'))),
  preview: result('preview', GROUP_CHECKS.preview.map((c) => check(c.id, 'preview')), { stored: true }),
};

const TARGET = { kind: 'saved' as const, sourceId: 'es-1', push: false };

function renderPanel(props: Partial<React.ComponentProps<typeof TestPanel>> = {}) {
  return render(
    <TestPanel target={TARGET} name="Prod ES" typeLabel="Elasticsearch" sourceType="elasticsearch" canManage {...props} />,
  );
}

beforeEach(() => {
  runMock.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe('TestPanel', () => {
  it('runs the five groups in order with one run id and shows each as it lands', async () => {
    runMock.mockImplementation(async (body: SourceTestRequest) => PASSING[body.group]);
    const onStored = vi.fn();
    renderPanel({ onStored });
    expect(screen.getByText('This source has not been tested yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run test' }).className).toContain('min-w-[6.75rem]');
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(runMock).toHaveBeenCalledTimes(5));
    expect(runMock.mock.calls.map((c) => (c[0] as SourceTestRequest).group)).toEqual(['connection', 'identity', 'indices', 'data', 'preview']);
    const ids = new Set(runMock.mock.calls.map((c) => (c[0] as SourceTestRequest).run_id));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toMatch(/^[0-9a-f]{32}$/);
    expect(runMock.mock.calls[0][0]).toMatchObject({ source_id: 'es-1', check: null });
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    // I57: the panel sets its announcement in an effect after the last group draws, so the read
    // waits for the announcement itself.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Test finished: 21 passed, 0 warnings, 0 failed.'));
    await waitFor(() => expect(onStored).toHaveBeenCalled());
    // Group headings (h2 on the page) and the status in words.
    expect(screen.getByRole('heading', { level: 2, name: 'Identity and privileges' })).toBeInTheDocument();
    expect(screen.getAllByText('Not permitted').length).toBeGreaterThan(0);
  });

  it('stops at a group that says stop and marks the rest Not run with its sentence', async () => {
    const reason = 'This key has more access than Agentic SOC allows. Replace it, then test again.';
    runMock.mockImplementation(async (body: SourceTestRequest) =>
      body.group === 'identity'
        ? result('identity', [check('C3', 'identity', 'fail', 'This credential is the elastic superuser.'), check('C4', 'identity', 'skipped', 'Not run: fix the key first.'), check('C5', 'identity', 'skipped', 'Not run: fix the key first.')], { stop: true, stop_reason: reason })
        : PASSING[body.group],
    );
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await screen.findByText('This credential is the elastic superuser.');
    await waitFor(() => expect(screen.getAllByText(reason).length).toBe(3));
    expect(runMock).toHaveBeenCalledTimes(2);
    // The first failure opened, scrolled into view once and was said politely.
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1));
    // I57: the announcement is set in the effect that scrolls, and draws on the render after it.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Identity failed: This credential is the elastic superuser.'));
    expect(screen.getByRole('button', { name: /Identity/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('Stop sends no further group and says so', async () => {
    let release: (value: SourceTestGroupResult) => void = () => undefined;
    runMock.mockImplementation(
      (body: SourceTestRequest) =>
        new Promise<SourceTestGroupResult>((resolve) => {
          if (body.group === 'connection') resolve(PASSING.connection);
          else release = resolve;
        }),
    );
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(runMock).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText('Checking').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Waiting').length).toBeGreaterThan(0);
    // Stop takes the width Run had, so the bar never rewraps when a run starts (FIX-X9).
    expect(screen.getByRole('button', { name: 'Stop' }).className).toContain('min-w-[6.75rem]');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await act(async () => release(PASSING.identity));
    expect(screen.getAllByText('Stopped by you.').length).toBeGreaterThan(0);
    expect(runMock).toHaveBeenCalledTimes(2);
  });

  it('re-runs one check alone and replaces only its row', async () => {
    runMock.mockImplementation(async (body: SourceTestRequest) => {
      if (body.check === 'C2') return result('connection', [check('C2', 'connection', 'warn', 'Connected, but certificate verification is off.')]);
      return PASSING[body.group];
    });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await screen.findByText('Ready');
    fireEvent.click(screen.getByRole('button', { name: /Reach and TLS/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Re-run this check' }));
    await screen.findByText('Connected, but certificate verification is off.');
    const last = runMock.mock.calls.at(-1)?.[0] as SourceTestRequest;
    expect(last).toMatchObject({ group: 'connection', check: 'C2' });
    expect(screen.getByText('C1 ok.')).toBeInTheDocument();
  });

  it('shows the stored report with its time and the stale line before a run', () => {
    renderPanel({
      stored: {
        schema_version: 1,
        source_id: 'es-1',
        run_id: 'r'.repeat(32),
        actor: 'alice',
        started_at: '2026-12-13T03:00:00Z',
        finished_at: '2026-12-13T03:00:02Z',
        source_type: 'elasticsearch',
        endpoint: null,
        config_hash: 'aaaa',
        complete: true,
        overall: 'warnings',
        counts: { pass: 19, warn: 1 },
        checks: [{ id: 'C13', group: 'indices', title: 'Mapping coverage', status: 'warn', summary: "'user.name' is set on 40% of events.", remediation: null, duration_ms: 4, metrics: {} }],
        last_rerun: null,
      },
      storedStale: true,
    });
    expect(screen.getByText('Works, with 1 warning')).toBeInTheDocument();
    expect(screen.getByText(/by alice, took 2.0 s/)).toBeInTheDocument();
    expect(screen.getByText('The configuration changed since this test.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run again' })).toBeInTheDocument();
  });

  it('applies a fix to the draft through the caller, never saving', async () => {
    const onFix = vi.fn();
    runMock.mockImplementation(async (body: SourceTestRequest) =>
      body.group === 'indices'
        ? result('indices', [
            {
              ...check('C7', 'indices', 'fail', "'@timestamp' is not in any matched index."),
              fixes: [{ kind: 'set_time_field', feed_id: null, field: null, value: 'event.created', label: "Use 'event.created' as the time field" }],
            },
          ])
        : PASSING[body.group],
    );
    renderPanel({ onFix });
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    const fix = await screen.findByRole('button', { name: "Use 'event.created' as the time field" });
    fireEvent.click(fix);
    expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ kind: 'set_time_field', value: 'event.created' }));
  });

  it('without the manage permission offers no run and no re-run', () => {
    renderPanel({ canManage: false });
    expect(screen.queryByRole('button', { name: /Run (test|again)/ })).toBeNull();
    expect(within(screen.getByTestId('test-summary')).queryByRole('button', { name: 'Options' })).toBeNull();
  });

  it('says one warning in the singular in the closing sentence (SRC-X14)', async () => {
    runMock.mockImplementation(async (body: SourceTestRequest) =>
      body.group === 'data'
        ? result('data', GROUP_CHECKS.data.map((c) => check(c.id, 'data', c.id === 'C8' ? 'warn' : 'pass')))
        : PASSING[body.group],
    );
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Test finished: 20 passed, 1 warning, 0 failed.'));
  });

  it('re-running one check from the stored report keeps the other stored rows (SRC-X2)', async () => {
    const stored: SourceTestReport = {
      schema_version: 1,
      source_id: 'es-1',
      run_id: 's'.repeat(32),
      actor: 'alice',
      started_at: '2026-12-13T02:00:00Z',
      finished_at: '2026-12-13T02:00:02Z',
      source_type: 'elasticsearch',
      endpoint: 'https://es:9200',
      config_hash: 'h',
      complete: true,
      overall: 'problems',
      counts: { pass: 20, fail: 1 },
      checks: Object.entries(GROUP_CHECKS)
        .filter(([g]) => g !== 'receiver')
        .flatMap(([g, defs]) =>
          defs.map((d) => ({
            id: d.id,
            group: g as SourceTestGroup,
            title: d.title,
            status: d.id === 'C12' ? ('fail' as const) : ('pass' as const),
            summary: `${d.id} stored.`,
            remediation: null,
            duration_ms: 2,
            metrics: {},
          })),
        ),
      last_rerun: { check: 'C12', at: '2026-12-13T02:10:00Z', actor: 'alice' },
    };
    runMock.mockImplementation(async () => result('indices', [check('C12', 'indices', 'pass', 'C12 now passes.')]));
    renderPanel({ stored });
    // The stored line names the check by its title, never its id (SRC-X17).
    expect(screen.getByText(/Entity coverage re-run/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Entity coverage/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-run this check' }));
    await screen.findByText('C12 now passes.');
    expect(runMock).toHaveBeenCalledTimes(1);
    expect(runMock.mock.calls[0][0]).toMatchObject({ group: 'indices', check: 'C12' });
    // The other rows keep their stored results, and the reading is the merged set's.
    expect(screen.getByText('C2 stored.')).toBeInTheDocument();
    expect(screen.queryByText('This check did not run.')).toBeNull();
    expect(screen.queryByText(/Incomplete/)).toBeNull();
    expect(within(screen.getByTestId('test-summary')).getByText('Ready')).toBeInTheDocument();
    expect(screen.getByTestId('test-summary').textContent).toContain('22 passed');
    expect(screen.getByTestId('test-summary').textContent).not.toContain('failed');
  });

  it('runs by itself to the end under StrictMode (SRC-X4)', async () => {
    runMock.mockImplementation(async (body: SourceTestRequest, signal?: AbortSignal) => {
      await new Promise((r) => setTimeout(r, 5));
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return PASSING[body.group];
    });
    render(
      <React.StrictMode>
        <TestPanel target={TARGET} name="Prod ES" typeLabel="Elasticsearch" sourceType="elasticsearch" canManage autoRun />
      </React.StrictMode>,
    );
    expect(await screen.findByText('Ready', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText('Checking')).toBeNull();
  });

  it('the data group reserves nine rows while it runs, C24 right after C8', async () => {
    runMock.mockImplementation(
      (body: SourceTestRequest) =>
        body.group === 'data' ? new Promise<SourceTestGroupResult>(() => undefined) : Promise.resolve(PASSING[body.group]),
    );
    const { container } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(runMock).toHaveBeenCalledTimes(4));
    const group = screen.getByRole('group', { name: 'Data and samples' });
    const ids = Array.from(group.querySelectorAll('li[data-check-id]')).map((li) => li.getAttribute('data-check-id'));
    expect(ids).toHaveLength(9);
    expect(ids.indexOf('C24')).toBe(ids.indexOf('C8') + 1);
    expect(within(group).getByText('Future-dated events')).toBeInTheDocument();
    expect(container.querySelector('li[data-check-id="C24"]')).toHaveAttribute('data-check-status', 'checking');
  });

  it('keeps Re-run this check focusable while the check runs again (FIX-X7)', async () => {
    let release: (value: SourceTestGroupResult) => void = () => undefined;
    runMock.mockImplementation((body: SourceTestRequest) => {
      if (body.check === 'C2') {
        return new Promise<SourceTestGroupResult>((resolve) => {
          release = resolve;
        });
      }
      return Promise.resolve(PASSING[body.group]);
    });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }));
    await screen.findByText('Ready');
    fireEvent.click(screen.getByRole('button', { name: /Reach and TLS/ }));
    const rerun = screen.getByRole('button', { name: 'Re-run this check' });
    rerun.focus();
    fireEvent.click(rerun);
    await waitFor(() => expect(rerun).toHaveAttribute('aria-disabled', 'true'));
    expect(rerun).not.toBeDisabled();
    expect(document.activeElement).toBe(rerun);
    // A second press while it runs sends nothing more.
    fireEvent.click(rerun);
    expect(runMock.mock.calls.filter((c) => (c[0] as SourceTestRequest).check === 'C2')).toHaveLength(1);
    await act(async () => release(result('connection', [check('C2', 'connection', 'pass', 'C2 again.')])));
    await screen.findByText('C2 again.');
    const after = screen.getByRole('button', { name: 'Re-run this check' });
    expect(after).not.toHaveAttribute('aria-disabled');
    expect(document.activeElement).toBe(after);
  });

  it('keeps every row clear of the pinned summary bar (FIX-X8)', () => {
    const { container, unmount } = renderPanel({ stickyBelow: 'shell' });
    const section = container.querySelector('section[aria-label="Test"]') as HTMLElement;
    expect(section.style.getPropertyValue('--test-row-margin')).toMatch(/^calc\(var\(--header-h\) \+ \d+px \+ 0\.5rem\)$/);
    expect(section.className).toContain('[&_li_*]:scroll-mt-[var(--test-row-margin)]');
    expect(screen.getByTestId('test-summary').className).toContain('top-[var(--header-h)]');
    unmount();
    const sheet = renderPanel();
    const inSheet = sheet.container.querySelector('section[aria-label="Test"]') as HTMLElement;
    expect(inSheet.style.getPropertyValue('--test-row-margin')).toMatch(/^calc\(\d+px \+ 0\.5rem\)$/);
    expect(screen.getByTestId('test-summary').className).toMatch(/\btop-0\b/);
  });

  it('draws a waiting row with the muted word alone, never dimmed (SRC-X5)', () => {
    const { container } = renderPanel();
    const waiting = container.querySelectorAll('li[data-check-status="waiting"]');
    expect(waiting.length).toBeGreaterThan(0);
    waiting.forEach((li) => expect(li.className).not.toMatch(/opacity-/));
  });
});
