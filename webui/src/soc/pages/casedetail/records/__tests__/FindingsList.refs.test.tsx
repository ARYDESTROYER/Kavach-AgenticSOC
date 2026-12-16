/**
 * Round 20 (LOGS SPEC 6.2, U2): findings with references. "Cites N events" still counts
 * `event_ids`; member and sample references group by source as chips that open the event
 * sheet on that source's references (an aged-out push event says the ring's size, an
 * unavailable source says so); the rows of a cited read the AI was not shown read apart;
 * each stored query names its source and language, with Open in Logs only where the read
 * has a Logs view; a cited source with no stored query says it was too long; a finding that
 * cites nothing reads "No cited event". Values stay text (#9).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

const h = vi.hoisted(() => ({ getLogEvent: vi.fn(), listSources: vi.fn() }));
vi.mock('@/lib/api-log-event', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-log-event')>()),
  getLogEvent: h.getLogEvent,
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, listSources: h.listSources } };
});

import type { Evidence, InvestigationReadsView } from '@/lib/types';
import { resetSourceTypes } from '@/soc/components/logs/source-types';
import { TooltipProvider } from '@/ui/tooltip';

import { FindingsList } from '../FindingsList';
import { hasCitation, readIdOf, seenGroups, tooLongSources, unseenGroups, unseenWords } from '../FindingRefs';

expect.extend(toHaveNoViolations);

afterEach(() => {
  h.getLogEvent.mockReset();
  h.listSources.mockReset();
  resetSourceTypes();
});

const FINDING: Evidence = {
  summary: 'The same account signed in from two countries less than an hour apart. More detail here.',
  event_ids: ['m-1', 'es-1'],
  query: 'legacy query',
  event_refs: [
    { source_id: 'corp-elastic', index: 'logs-1', id: 'm-1', cited: 'member', read_ref: null },
    { source_id: 'corp-elastic', index: 'logs-1', id: 'es-1', cited: 'sample', read_ref: 'R2.1' },
    { source_id: 'fw', index: '', id: 'fw-9', cited: 'sample', read_ref: 'R3.1' },
    { source_id: 'corp-elastic', index: 'logs-1', id: 'es-7', cited: 'read', read_ref: 'R2' },
    { source_id: 'corp-elastic', index: 'logs-1', id: 'es-8', cited: 'read', read_ref: 'R2' },
  ],
  queries: [{ source_id: 'corp-elastic', source_name: 'Corporate Elastic', language: 'kql', query: 'user.name : "dsingh"', grammar: null }],
  read_refs: ['R2'],
};

const READS: InvestigationReadsView = {
  case_id: 'c1',
  run_id: 'r1',
  mode: 'v2',
  reads: [
    {
      read_id: 'R2',
      tool: 'search_logs',
      source_id: 'corp-elastic',
      source_name: 'Corporate Elastic',
      logs_link: { page: 'logs', opts: { logEntity: 'dsingh', sourceId: 'corp-elastic' } },
    },
    { read_id: 'R3', tool: 'search_logs', source_id: 'fw', source_name: 'Firewall', logs_link: null },
  ],
};

function show(findings: Evidence[], reads: InvestigationReadsView | null = READS, onShowEvents = vi.fn()) {
  h.listSources.mockResolvedValue({ sources: [] });
  return render(
    <TooltipProvider>
      <FindingsList findings={findings} reads={reads} onShowEvents={onShowEvents} />
    </TooltipProvider>,
  );
}

describe('finding references (pure)', () => {
  it('groups seen references by source and unseen ones by read, and finds the too-long sources', () => {
    expect(seenGroups(FINDING).map((g) => [g.sourceId, g.refs.length])).toEqual([
      ['corp-elastic', 2],
      ['fw', 1],
    ]);
    const unseen = unseenGroups(FINDING);
    expect(unseen.map((g) => [g.readId, g.refs.length])).toEqual([['R2', 2]]);
    expect(unseenWords(unseen[0])).toBe('And 2 events from read R2 (not shown to the AI)');
    expect(tooLongSources(FINDING)).toEqual(['fw']);
    expect(readIdOf({ read_ref: 'R12.3' })).toBe('R12');
    expect(readIdOf({ read_ref: null })).toBeNull();
    expect(hasCitation({ summary: 'x' })).toBe(false);
    expect(hasCitation({ summary: 'x', read_refs: ['R1'] })).toBe(true);
  });
});

describe('FindingsList with references', () => {
  it('counts event_ids, shows chips by source, the unseen line and the queries', async () => {
    const onShowEvents = vi.fn();
    const { container } = show([FINDING], READS, onShowEvents);
    const finding = screen.getByTestId('investigation-finding');
    fireEvent.click(within(finding).getByTestId('finding-cites'));
    expect(onShowEvents).toHaveBeenCalledWith(['m-1', 'es-1']);
    expect(within(finding).getByTestId('finding-cites')).toHaveTextContent('Cites 2 events');
    const chips = within(finding).getAllByTestId('finding-ref-chip').map((chip) => chip.textContent);
    expect(chips).toEqual(['2 on Corporate Elastic', '1 on Firewall']);
    expect(within(finding).getByTestId('finding-unseen')).toHaveTextContent('And 2 events from read R2 (not shown to the AI)');
    const queries = within(finding).getByTestId('finding-queries');
    expect(queries).toHaveTextContent('Corporate Elastic · KQL');
    expect(queries).toHaveTextContent('user.name : "dsingh"');
    expect(within(queries).getByRole('link', { name: /Open in Logs/ })).toHaveAttribute('href', expect.stringContaining('#/logs?'));
    expect(within(finding).getByTestId('finding-query-too-long')).toHaveTextContent(
      'Firewall: Query too long to store; open the read in Logs',
    );
    // The per-source queries replace the legacy one-string query.
    expect(finding).not.toHaveTextContent('legacy query');
    expect(within(finding).queryByTestId('finding-no-citation')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('opens the event sheet on a source chip, with the aged-out and unavailable words', async () => {
    h.getLogEvent.mockImplementation(async (ref: { source_id: string; id: string }) => ({
      source_id: ref.source_id,
      source_name: '',
      id: ref.id,
      available: false,
      reason: ref.source_id === 'fw' ? 'aged_out' : 'source_unavailable',
      row: {},
      raw: {},
    }));
    show([FINDING]);
    fireEvent.click(screen.getByRole('button', { name: '1 on Firewall' }));
    expect(await screen.findByText('This source keeps only its newest 500 events, and this one is no longer among them.')).toBeInTheDocument();
    expect(h.getLogEvent.mock.calls[0][0]).toEqual({ source_id: 'fw', id: 'fw-9', index: null });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: '2 on Corporate Elastic' }));
    expect(await screen.findByText(/did not answer in time or could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled();
  });

  it('opens the unseen rows of a read in the same sheet', async () => {
    h.getLogEvent.mockResolvedValue({ source_id: 'corp-elastic', source_name: '', id: 'es-7', available: false, reason: 'not_found', row: {}, raw: {} });
    show([FINDING]);
    fireEvent.click(screen.getByTestId('finding-unseen'));
    expect(await screen.findByTestId('log-event-unavailable')).toBeInTheDocument();
    expect(h.getLogEvent.mock.calls[0][0]).toEqual({ source_id: 'corp-elastic', id: 'es-7', index: 'logs-1' });
  });

  it('reads "No cited event" for a finding that cites nothing, and keeps an older finding as it was', () => {
    show([{ summary: 'No match in threat intelligence.' }, { summary: 'Old finding.', event_ids: ['a'], query: 'user : "x"' }], null);
    const [none, old] = screen.getAllByTestId('investigation-finding');
    expect(within(none).getByTestId('finding-no-citation')).toHaveTextContent('No cited event');
    expect(within(old).queryByTestId('finding-refs')).toBeNull();
    expect(old).toHaveTextContent('user : "x"');
    expect(within(old).getByTestId('finding-cites')).toHaveTextContent('Cites 1 event');
  });

  it('draws no Open in Logs without the reads, and source ids as text when nothing names them', () => {
    show([FINDING], null);
    const queries = screen.getByTestId('finding-queries');
    expect(within(queries).queryByRole('link')).toBeNull();
    expect(screen.getByRole('button', { name: '1 on fw' })).toBeInTheDocument();
  });
});
