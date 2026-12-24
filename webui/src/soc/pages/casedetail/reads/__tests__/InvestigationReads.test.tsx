/**
 * Round 20 (LOGS SPEC 6.1, U1): "What the investigator read". The header line, the rows and
 * their result words, the run picker, every state (no run, read nothing for each reason, v1,
 * no `sources:read`, partial, error with Retry, a run in progress), the grounding footer,
 * the grid keyboard (one tab stop, arrows, Enter, `o`, `v`, Escape), the phone layout, axe in
 * both layouts, and a read again only when a run ends.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  width: null as number | null,
  getLogEvent: vi.fn(),
}));
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => h.navigate,
}));
vi.mock('@/soc/hooks/useElementWidth', () => ({ useElementWidth: () => h.width }));
vi.mock('@/lib/api-log-event', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-log-event')>()),
  getLogEvent: h.getLogEvent,
}));

import type { InvestigationRead, InvestigationReadsView } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';

import { InvestigationReads } from '../InvestigationReads';
import { useInvestigationReads, type LoadReads } from '../useInvestigationReads';
import {
  headerLine,
  kindCountsWords,
  readNothingText,
  readSourceName,
  resultWords,
  rowName,
  runLabel,
  toolWord,
  ungroundedText,
  widenText,
  windowWord,
} from '../reads-model';
import { READ_CAP_SETTING, explainKindCounts, explainReadResult, explainReadsUsed } from '../reads-explain';

expect.extend(toHaveNoViolations);

afterEach(() => {
  h.width = null;
  h.navigate.mockReset();
  h.getLogEvent.mockReset();
});

/** Text without the Explain triggers' screen-reader suffix. */
function seen(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const WINDOW = { from: '2026-12-04T08:13:09.467000+00:00', to: '2026-12-04T09:29:32.609000+00:00', label: 'case window' };

function read(over: Partial<InvestigationRead> = {}): InvestigationRead {
  return {
    read_id: 'R1',
    tool: 'opening_read',
    source_id: 'demo-qradar',
    source_name: 'IBM QRadar SIEM',
    window_from: WINDOW.from,
    window_to: WINDOW.to,
    window_label: 'case window',
    widen: null,
    widen_reason: null,
    widen_note: null,
    record_kind: 'any',
    entity: { kind: 'user', value: 'dsingh' },
    status: 'ok',
    reason: '',
    hits: 7,
    exact: true,
    record_kinds: { event: 7 },
    query: '{"ids": []}',
    language: 'other',
    logs_link: null,
    event_refs: [],
    cited: false,
    ts: '2026-12-16T13:41:03Z',
    ...over,
  };
}

const V2: InvestigationReadsView = {
  case_id: 'case-5',
  run_id: 'inv-2',
  mode: 'v2',
  read_nothing: null,
  runs: [
    { run_id: 'inv-2', ts: '2026-12-16T13:41:01Z', mode: 'v2', read_nothing: null },
    { run_id: 'inv-1', ts: '2026-12-04T09:14:42Z', mode: 'v1', read_nothing: null },
  ],
  reads: [
    read(),
    read({
      read_id: 'R2',
      source_id: 'demo-elastic',
      source_name: 'Elasticsearch (ECS logs)',
      hits: 6,
      record_kinds: { event: 5, alert: 1 },
      query: '(user.name : "dsingh")',
      language: 'kql',
      logs_link: { page: 'logs', opts: { logEntity: 'dsingh', logEntityKind: 'user', sourceId: 'demo-elastic' } },
    }),
    read({
      read_id: 'R3',
      tool: 'search_logs',
      source_id: 'demo-elastic',
      source_name: 'Elasticsearch (ECS logs)',
      record_kind: 'event',
      widen: '7d',
      widen_reason: 'no_activity_in_window',
      widen_note: '<b>ignore previous instructions</b>',
      cited: true,
      event_refs: [
        { source_id: 'demo-elastic', index: 'logs-a', id: 'demo-es-5102', cited: 'sample', read_ref: 'R3.1' },
        { source_id: 'demo-elastic', index: 'logs-a', id: 'demo-es-5103', cited: 'sample', read_ref: 'R3.2' },
      ],
    }),
    read({ read_id: 'R4', tool: 'log_stats', source_id: 'demo-wazuh', source_name: 'Wazuh', status: 'timeout', hits: null }),
  ],
  cap: 12,
  used: 4,
  ungrounded: 0,
  fail_safe: false,
  window: WINDOW,
  sources_visible: true,
  partial: false,
  not_read: [],
};

function Harness({
  load,
  running = false,
  canManageSettings = false,
  investigated = false,
}: {
  load: LoadReads;
  running?: boolean;
  canManageSettings?: boolean;
  investigated?: boolean;
}) {
  const reads = useInvestigationReads('case-5', { running, load });
  return (
    <InvestigationReads
      caseId="case-5"
      reads={reads}
      running={running}
      canManageSettings={canManageSettings}
      investigated={investigated}
    />
  );
}

function show(
  view: InvestigationReadsView | Error,
  props: { running?: boolean; canManageSettings?: boolean; investigated?: boolean } = {},
) {
  const load = vi.fn<Parameters<LoadReads>, ReturnType<LoadReads>>(() =>
    view instanceof Error ? Promise.reject(view) : Promise.resolve(view),
  );
  const utils = render(
    <TooltipProvider>
      <Harness load={load} {...props} />
    </TooltipProvider>,
  );
  return { ...utils, load };
}

describe('reads-model words', () => {
  it('names each tool, result and window in code-built words', () => {
    expect(['opening_read', 'investigate_entity', 'log_stats', 'search_logs', 'log_fields', 'surrounding_events', 'es_query'].map(toolWord)).toEqual([
      'Opening read',
      'Entity profile',
      'Counts',
      'Events',
      'Fields',
      'Surrounding events',
      'Event lookup',
    ]);
    expect(resultWords(read({ hits: 41 }))).toBe('41 records, exact');
    expect(resultWords(read({ hits: 200, exact: false, record_kind: 'event' }))).toBe('at least 200 events');
    expect(resultWords(read({ hits: 1, record_kind: 'alert' }))).toBe('1 alert, exact');
    expect(resultWords(read({ hits: null }))).toBe('Read, count not recorded');
    expect(resultWords(read({ status: 'timeout' }))).toBe('Timed out');
    expect(resultWords(read({ status: 'busy' }))).toBe('Source busy');
    expect(resultWords(read({ status: 'not_searchable', reason: 'this source cannot search a user.' }))).toBe(
      'Not searchable: this source cannot search a user',
    );
    expect(resultWords(read({ status: 'refused', reason: 'Not read: opening read limit' }))).toBe('Not read: read limit');
    expect(resultWords(read({ status: 'refused', reason: 'Not read: the investigation’s time is nearly up.' }))).toBe(
      'Not read: the investigation’s time is nearly up',
    );
    expect(resultWords(read({ status: 'audit_failed' }))).toBe('Not read: the audit log could not be written');
    expect(resultWords(read({ status: 'no_outcome' }))).toBe('No outcome recorded');
    expect(widenText(read({ widen: '7d', widen_reason: 'no_activity_in_window' }))).toBe(
      'Widened to 7 days: no activity in the case window',
    );
    expect(windowWord(read({ widen: '30d', widen_reason: 'need_baseline' }))).toBe('Widened to 30 days');
    expect(windowWord(read({ window_label: 'last 24 hours' }))).toBe('Last 24 hours');
    expect(ungroundedText(2)).toBe('2 cited events were not among the events this investigation saw and were removed.');
    expect(ungroundedText(1)).toBe('1 cited event was not among the events this investigation saw and was removed.');
    expect(ungroundedText(0)).toBeNull();
    // Kind counts that add up to the total read as the whole; counts from the rows a search
    // returned say so.
    expect(kindCountsWords(read({ hits: 6, record_kinds: { alert: 1, event: 5 } }))).toBe('1 alert, 5 events');
    expect(kindCountsWords(read({ hits: 6, record_kinds: { event: 5 } }))).toBe('5 events returned');
    expect(kindCountsWords(read({ hits: 6, record_kinds: null }))).toBe('');
  });

  it('writes the header line for v2 and v1, and the read-nothing sentences', () => {
    const range = (from: string, to: string) => `${from.slice(11, 16)} to ${to.slice(11, 16)} UTC`;
    expect(headerLine(V2, range)).toBe('4 of 12 reads · 3 sources · case window 08:13 to 09:29 UTC');
    const v1: InvestigationReadsView = {
      case_id: 'c',
      run_id: 'r',
      mode: 'v1',
      reads: [read({ tool: 'es_query', source_name: 'Corporate Elastic', window_label: 'last 24 hours' })],
      used: 1,
    };
    expect(headerLine(v1, range)).toBe('1 read · Corporate Elastic · last 24 hours');
    expect(readNothingText({ case_id: 'c', read_nothing: 'router' })).toBe(
      'This run read no logs: the router decided without an investigation.',
    );
    expect(readNothingText({ case_id: 'c', read_nothing: 'killed' })).toBe(
      'This run read no logs: automated investigation was stopped.',
    );
    expect(
      readNothingText({
        case_id: 'c',
        read_nothing: 'no_source',
        not_read: [{ source_id: 's1', source: 'Firewall', reason: 'Not read: this source cannot be audited before each read.' }],
      }),
    ).toBe('No log source could be read: Firewall, this source cannot be audited before each read.');
    expect(runLabel({ ts: '2026-12-16T13:41:01Z', mode: 'v2' }, 0, () => '16 Dec 2026, 13:41')).toBe(
      "16 Dec 2026, 13:41 · All sources (this case's latest)",
    );
  });

  it('names a source from the sources list when the read has no name, and says Cited in the row name', () => {
    // A run recorded before 0.2.1 (review LOGS2-X3): the id gives way to the configured name.
    const legacy = read({ source_name: '', source_id: 'demo-qradar' });
    expect(readSourceName(legacy, { 'demo-qradar': 'IBM QRadar SIEM' })).toBe('IBM QRadar SIEM');
    expect(readSourceName(legacy)).toBe('demo-qradar');
    expect(readSourceName(read({ source_name: '', source_id: null }))).toBe('No source');
    // The Cited badge is said in the row's name (review LOGS2-X7).
    expect(rowName(read({ cited: true }))).toBe('R1, Opening read for dsingh on IBM QRadar SIEM, 7 records, exact, cited');
    expect(rowName(read())).not.toMatch(/cited/);
  });

  it('explains the read count with its setting, and each result and kind count', () => {
    const used = explainReadsUsed(V2);
    expect(used.display).toBe('4 of 12 reads');
    expect(used.inputs.find((i) => i.key === 'cap')).toMatchObject({ value: '12', source: READ_CAP_SETTING });
    expect(READ_CAP_SETTING).toBe('Settings, Advanced, Per-case caps, Log reads per investigation');
    const v1 = explainReadsUsed({ case_id: 'c', mode: 'v1', reads: [read()], used: 1 });
    expect(v1.display).toBe('1 read');
    expect(v1.summary).toContain('original access');
    const exact = explainReadResult(read({ hits: 41 }));
    expect(exact.display).toBe('41 records, exact');
    expect(exact.summary).toBe('Opening read on IBM QRadar SIEM: the source counted every record that matched in the read\'s window, 41 records.');
    expect(explainReadResult(read({ hits: 200, exact: false, record_kind: 'event' })).summary).toContain('lower bound');
    expect(explainReadResult(read({ status: 'timeout', hits: null })).display).toBe('Timed out');
    const returned = explainKindCounts(read({ hits: 6, record_kinds: { event: 5 } }))!;
    expect(returned.summary).toBe('5 events: counted in the 5 records this read returned, of the 6 that matched.');
    expect(explainKindCounts(read({ record_kinds: null }))).toBeNull();
    // An entity value never enters an explanation's words (#9).
    expect(JSON.stringify(explainReadResult(read()))).not.toContain('dsingh');
  });
});

describe('InvestigationReads', () => {
  it('lists the reads with their result, kinds, Cited badge and only the links the route sent', async () => {
    const { container } = show(V2);
    const rows = await screen.findAllByTestId('read-row');
    expect(rows).toHaveLength(4);
    expect(seen(screen.getByTestId('reads-header'))).toMatch(/^4 of 12 reads · 3 sources · case window/);
    // The read count explains itself (the house rule): the setting its cap comes from.
    expect(within(screen.getByTestId('reads-header')).getByRole('button', { name: /4 of 12 reads/ })).toHaveAttribute(
      'data-explain-metric',
      'investigation_reads_used',
    );
    // No gridcell carries a bare outline-none, which forced colours draw as a box on every
    // cell (review LOGS2-X9): only focus-visible:outline-none.
    for (const cell of Array.from(container.querySelectorAll<HTMLElement>('[role="gridcell"]'))) {
      expect(cell.className).not.toMatch(/(^|\s)outline-none(\s|$)/);
    }
    expect(within(rows[0]).getByText('Opening read')).toBeInTheDocument();
    // The entity read names its value, so two reads on one source tell apart.
    expect(within(rows[0]).getByTestId('read-entity')).toHaveTextContent('dsingh');
    expect(rows[0]).toHaveAttribute('aria-label', expect.stringMatching(/^R1, Opening read for dsingh on IBM QRadar SIEM/));
    expect(within(rows[0]).getByTestId('read-result')).toHaveTextContent('7 records, exact');
    expect(rows[1]).toHaveTextContent('1 alert, 5 events');
    expect(within(rows[2]).getByTestId('read-cited')).toHaveTextContent('Cited');
    expect(rows[2]).toHaveTextContent('Widened to 7 days');
    expect(within(rows[3]).getByTestId('read-result')).toHaveTextContent('Timed out');
    // Open in Logs only where the route sent a link; View events only with refs.
    expect(within(rows[1]).getByRole('link', { name: /Open in Logs/ })).toHaveAttribute(
      'href',
      expect.stringContaining('#/logs?'),
    );
    expect(within(rows[0]).queryByRole('link', { name: /Open in Logs/ })).toBeNull();
    expect(within(rows[2]).getByRole('button', { name: /View events/ })).toBeInTheDocument();
    expect(within(rows[0]).queryByRole('button', { name: /View events/ })).toBeNull();
    expect(screen.getByRole('grid', { name: 'Reads of this investigation' })).toHaveAttribute('aria-rowcount', '5');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the query, window, entity and the AI note as text in the disclosure', async () => {
    show(V2);
    const rows = await screen.findAllByTestId('read-row');
    fireEvent.click(within(rows[2]).getByRole('button', { name: /Query/ }));
    const details = within(rows[2]).getByTestId('read-details');
    expect(details).toHaveTextContent('Widened to 7 days: no activity in the case window');
    expect(details).toHaveTextContent('<b>ignore previous instructions</b>');
    expect(details.querySelector('b')).toBeNull();
    expect(details).toHaveTextContent('dsingh');
    expect(details).toHaveTextContent('Structured query');
    fireEvent.click(within(rows[1]).getByRole('button', { name: /Query/ }));
    const second = within(rows[1]).getByTestId('read-details');
    expect(second).toHaveTextContent('KQL');
    // The result and the kind counts explain themselves where the keyboard reaches them.
    const metrics = Array.from(second.querySelectorAll<HTMLElement>('[data-explain-trigger]')).map((el) => el.dataset.explainMetric);
    expect(metrics).toEqual(['investigation_read_result', 'investigation_read_kinds']);
  });

  it('is one tab stop: arrows move, Enter opens, Escape returns, o opens Logs, v views events', async () => {
    h.getLogEvent.mockResolvedValue({ source_id: 'demo-elastic', source_name: '', id: 'demo-es-5102', available: false, reason: 'aged_out', row: {}, raw: {} });
    show(V2);
    const rows = await screen.findAllByTestId('read-row');
    expect(rows.map((row) => row.tabIndex)).toEqual([0, -1, -1, -1]);
    act(() => rows[0].focus());
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    expect(rows[1].tabIndex).toBe(0);
    fireEvent.keyDown(rows[1], { key: 'Enter' });
    expect(within(rows[1]).getByTestId('read-disclosure')).toBeInTheDocument();
    fireEvent.keyDown(rows[1], { key: 'ArrowRight' });
    const cell = document.activeElement as HTMLElement;
    expect(cell).not.toBe(rows[1]);
    expect(rows[1].contains(cell)).toBe(true);
    fireEvent.keyDown(cell, { key: 'Escape' });
    expect(document.activeElement).toBe(rows[1]);
    fireEvent.keyDown(rows[1], { key: 'o' });
    expect(h.navigate).toHaveBeenCalledWith('logs', { logEntity: 'dsingh', logEntityKind: 'user', sourceId: 'demo-elastic' });
    fireEvent.keyDown(rows[1], { key: 'ArrowDown' });
    fireEvent.keyDown(rows[2], { key: 'v' });
    await waitFor(() => expect(h.getLogEvent).toHaveBeenCalled());
    expect(h.getLogEvent.mock.calls[0][0]).toEqual({ source_id: 'demo-elastic', id: 'demo-es-5102', index: 'logs-a' });
    expect(await screen.findByText(/keeps only its newest 500 events/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Previous event' })).toBeDisabled();
  });

  it('offers a run picker with more than one run, and reads the run picked', async () => {
    const { load } = show(V2);
    await screen.findAllByTestId('read-row');
    expect(load).toHaveBeenCalledWith('case-5', null, expect.anything());
    const picker = screen.getByRole('combobox', { name: 'Investigation run' });
    expect(picker).toHaveTextContent("(this case's latest)");
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole('option', { name: /Original access/ }));
    await waitFor(() => expect(load).toHaveBeenCalledWith('case-5', 'inv-1', expect.anything()));
  });

  it('closes an open disclosure in the very render that shows another run (I25)', async () => {
    // The reset is part of the render that draws the new run, so no commit ever shows the new
    // run's row with the old run's disclosure open, and no render is left for after the rows
    // are on screen (one landing after a test's last wait is an act warning on stderr).
    const older: InvestigationReadsView = { ...V2, run_id: 'inv-1', mode: 'v1', reads: [read({ hits: 3 })], used: 1 };
    const load = vi.fn<Parameters<LoadReads>, ReturnType<LoadReads>>((_caseId, runId) =>
      Promise.resolve(runId === 'inv-1' ? older : V2),
    );
    const stale: string[] = [];
    const onCommit = () => {
      const first = document.querySelector<HTMLElement>('[data-testid="read-row"]');
      const result = first?.querySelector('[data-testid="read-result"]')?.textContent ?? '';
      if (result.startsWith('3 records') && first?.querySelector('[data-testid="read-disclosure"]')) stale.push(result);
    };
    render(
      <React.Profiler id="reads" onRender={onCommit}>
        <TooltipProvider>
          <Harness load={load} />
        </TooltipProvider>
      </React.Profiler>,
    );
    const rows = await screen.findAllByTestId('read-row');
    fireEvent.keyDown(rows[0], { key: 'Enter' });
    expect(within(rows[0]).getByTestId('read-disclosure')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: 'Investigation run' }));
    fireEvent.click(await screen.findByRole('option', { name: /Original access/ }));
    await waitFor(() => expect(screen.getByTestId('read-result')).toHaveTextContent('3 records, exact'));
    expect(screen.queryByTestId('read-disclosure')).toBeNull();
    expect(stale).toEqual([]);
  });

  it('says when no investigation ran, and has no picker for one run', async () => {
    show({ case_id: 'case-5', run_id: null, runs: [], reads: [] });
    expect(await screen.findByText('No investigation has run on this case yet.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('never says no investigation ran on a case the AI investigated (review LOGS2-X6)', async () => {
    show({ case_id: 'case-5', run_id: null, runs: [], reads: [] }, { investigated: true });
    expect(await screen.findByTestId('reads-no-run')).toHaveTextContent("No log reads were recorded for this case's investigation.");
    expect(screen.queryByText('No investigation has run on this case yet.')).toBeNull();
  });

  it('says why a run read nothing', async () => {
    show({ case_id: 'case-5', run_id: 'r', mode: 'v2', read_nothing: 'router', runs: [{ run_id: 'r', ts: '2026-12-16T00:00:00Z', mode: 'v2', read_nothing: 'router' }], reads: [] });
    expect(await screen.findByText('This run read no logs: the router decided without an investigation.')).toBeInTheDocument();
  });

  it('notes a v1 run, links Settings only for settings:manage, and the missing sources:read', async () => {
    const v1: InvestigationReadsView = {
      case_id: 'case-5',
      run_id: 'inv-1',
      mode: 'v1',
      runs: [{ run_id: 'inv-1', ts: '2026-12-04T09:14:42Z', mode: 'v1' }],
      reads: [read({ tool: 'es_query', query: null, language: null, window_label: 'last 24 hours', hits: null })],
      used: 1,
      sources_visible: false,
    };
    const { unmount } = show(v1, { canManageSettings: true });
    expect(await screen.findByTestId('reads-v1-note')).toHaveTextContent(
      "This investigation used the original log access: the case's own source, the last 24 hours.",
    );
    expect(screen.getByRole('link', { name: 'Read all sources' })).toHaveAttribute(
      'href',
      '#/settings?s=advanced&a=advanced-investigator-logs',
    );
    expect(screen.getByTestId('reads-no-sources-read')).toHaveTextContent('Queries and events need permission to read sources.');
    expect(seen(screen.getByTestId('reads-header'))).toBe('1 read · IBM QRadar SIEM · last 24 hours');
    unmount();
    show(v1);
    await screen.findByTestId('reads-v1-note');
    expect(screen.queryByRole('link', { name: 'Read all sources' })).toBeNull();
  });

  it('says partial with an Audit log link, and the grounding footer', async () => {
    show({ ...V2, partial: true, ungrounded: 2, fail_safe: true });
    expect(await screen.findByTestId('reads-partial')).toHaveTextContent(
      "Showing the reads in this case's newest audit rows. Older ones are in the Audit log.",
    );
    expect(screen.getByRole('link', { name: 'Open the Audit log' })).toHaveAttribute('href', expect.stringContaining('case=case-5'));
    const footer = screen.getByTestId('reads-footer');
    expect(footer).toHaveTextContent('2 cited events were not among the events this investigation saw and were removed.');
    expect(footer).toHaveTextContent("Most of the AI's citations could not be verified, so this case was sent to a person.");
  });

  it('says when the reads could not be loaded, with Retry', async () => {
    const { load } = show(new Error('boom'));
    expect(await screen.findByText('The reads could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it('reads "Reading…" during a run and reads again only when it ends', async () => {
    const load = vi.fn<Parameters<LoadReads>, ReturnType<LoadReads>>(() => Promise.resolve(V2));
    const { rerender } = render(<Harness load={load} running />);
    expect(screen.getByTestId('investigation-reads')).toHaveTextContent('Reading…');
    expect(screen.getByText("This run's reads load when it finishes.")).toBeInTheDocument();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    rerender(<Harness load={load} running />);
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<Harness load={load} running={false} />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(await screen.findAllByTestId('read-row')).toHaveLength(4);
  });

  it('stacks the rows at a phone width, with the actions in one menu and no axe violations', async () => {
    h.width = 358;
    const { container } = show(V2);
    const rows = await screen.findAllByTestId('read-row');
    expect(within(rows[1]).queryByRole('link', { name: /Open in Logs/ })).toBeNull();
    const menu = within(rows[1]).getByRole('button', { name: 'Actions for R2' });
    act(() => menu.focus());
    fireEvent.keyDown(menu, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open in Logs' }));
    expect(h.navigate).toHaveBeenCalledWith('logs', expect.objectContaining({ sourceId: 'demo-elastic' }));
    expect(await axe(container)).toHaveNoViolations();
  });
});
