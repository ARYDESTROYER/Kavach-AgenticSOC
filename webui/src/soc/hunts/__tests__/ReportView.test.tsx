/**
 * One report (HUNT SPEC 6.2, Reports tab): the header with its figures and their Explains,
 * the scope strip, the lead cards, the methods with their outcome sentences and queries
 * (Copy, Open in Logs, the reads sentence), the random review's strata, the data problems,
 * the download menu, a failed run, a manual run, and a report that is no longer kept.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, navigate, save } = vi.hoisted(() => ({
  api: { getHuntReport: vi.fn(), downloadHuntReport: vi.fn(), getHuntReportRows: vi.fn() },
  navigate: vi.fn(),
  save: vi.fn(() => true),
}));

vi.mock('@/lib/download-blob', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/download-blob')>();
  return { ...actual, downloadBlob: save };
});

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/soc/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/router')>();
  return { ...actual, useNavigateOptional: () => navigate };
});

import type { HuntReport } from '@/lib/types-hunts';
import { TooltipProvider } from '@/ui/tooltip';

import { ReportView } from '../ReportView';
import { gapsText, reportCounts, reportSummaryLine, reportTitle, slotOutcomeSentence } from '../text';
import { refused, reportSample } from './fixtures';

function renderReport(report: HuntReport | Error, props: Partial<React.ComponentProps<typeof ReportView>> = {}) {
  if (report instanceof Error) api.getHuntReport.mockRejectedValue(report);
  else api.getHuntReport.mockResolvedValue(report);
  return render(
    <TooltipProvider>
      <ReportView runId={report instanceof Error ? 'hunt-0123456789ab' : report.run_id} canReadSources demo={false} phone={false} leadFrame={null} {...props} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  navigate.mockReset();
});

describe('the report header', () => {
  it('names the reviewed day and zone, the figures and the record kind', async () => {
    renderReport(reportSample());
    const title = await screen.findByRole('heading', { level: 2 });
    expect(title).toHaveTextContent('Daily event review of Tuesday 15 Dec 2026 (UTC)');
    expect(screen.getByTestId('hunt-report-mark')).toHaveTextContent('Succeeded');
    expect(screen.getByTestId('hunt-report-summary')).toHaveTextContent('10 leads (6 new), 0 data problems.');
    const article = screen.getByTestId('hunt-report');
    expect(article).toHaveTextContent('Reads11 of 60');
    expect(article).toHaveTextContent('History13 days');
    // One phrase, not a label beside a value that reads "Records Events".
    expect(screen.getByTestId('hunt-report-records')).toHaveTextContent(/^Records: Events$/);
  });

  it('shows the cost only when the answer carries it', async () => {
    const report = { ...reportSample(), cost_usd: 0.42, cost_withheld: true };
    renderReport(report);
    await screen.findByTestId('hunt-report');
    expect(screen.queryByText('Cost')).toBeNull();
  });

  it('names a manual run by the end of its 24 hours, in the viewer zone', () => {
    const r = { ...reportSample(), kind: 'manual' as const };
    expect(reportTitle(r, (v) => `[${v}]`)).toBe(`Manual run, last 24 hours to [${r.window.to}]`);
  });

  it('a failed run says why it did not finish', async () => {
    renderReport({ ...reportSample(), state: 'failed', failure_code: 'hunt_no_readable_source' });
    const article = await screen.findByTestId('hunt-report');
    expect(within(article).getAllByText('Did not finish: No selected source could be read.').length).toBeGreaterThan(0);
  });

  it('a partial run names its gaps, and no leads is never read as no threat', () => {
    const r = reportSample();
    expect(reportSummaryLine({ ...r, ...reportCounts(r), state: 'partial' }, { gaps: gapsText({ ...r, partial_flags: ['read_limit'] }) })).toBe(
      'Finished with gaps: the read limit was reached. 10 leads.',
    );
    expect(reportSummaryLine({ ...r, leads: 0, new_leads: 0, data_problems: 0, state: 'succeeded' })).toBe(
      'No leads for 15 Dec 2026. This is not a sign that nothing happened: the review samples and counts, and does not see everything.',
    );
  });

  it('a report that is no longer kept says so', async () => {
    renderReport(refused(404, 'hunt_report_not_found'));
    expect(await screen.findByText('This report is no longer kept')).toBeInTheDocument();
  });

  it('downloads the report as NDJSON from its overflow menu', async () => {
    api.downloadHuntReport.mockResolvedValue({ blob: new Blob(['{}']), filename: 'daily-event-review-2026-12-15-hunt-5f6fae835d6f.ndjson' });
    renderReport(reportSample());
    const more = await screen.findByRole('button', { name: 'More actions for this report' });
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Download NDJSON/ }));
    await waitFor(() => expect(api.downloadHuntReport).toHaveBeenCalledWith('hunt-5f6fae835d6f', 'ndjson'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('daily-event-review-2026-12-15-hunt-5f6fae835d6f.ndjson', expect.any(Blob)));
  });
});

describe('the scope, the leads and the methods', () => {
  it('shows one chip per source with its feeds', async () => {
    renderReport(reportSample());
    const scope = await screen.findByTestId('hunt-report-scope');
    expect(scope).toHaveTextContent('Elasticsearch (ECS logs)');
    // The review reads the Events feeds only; the Demo source's alerts feed is not listed.
    expect(scope).toHaveTextContent('Feeds: ECS event logs');
    expect(scope).not.toHaveTextContent('Detections');
  });

  it('a lead card for each lead, in order', async () => {
    renderReport(reportSample());
    const cards = await screen.findAllByTestId('lead-card');
    expect(cards).toHaveLength(reportSample().leads?.length ?? 0);
    expect(cards[0]).toHaveAttribute('data-lead-key', reportSample().leads?.[0].lead_key);
  });

  it('a row per method with its outcome sentence, reads and leads', async () => {
    renderReport(reportSample());
    const slots = await screen.findAllByTestId('hunt-slot');
    expect(slots).toHaveLength(6);
    expect(slots[0]).toHaveTextContent('Indicator sweep');
    expect(slots[0]).toHaveTextContent('Found what the hypothesis describes.');
    expect(slots[2]).toHaveTextContent('Looked and found nothing that matches.');
  });

  it('a query with more than one read says this is the first, and Open in Logs opens its grammar', async () => {
    renderReport(reportSample());
    const slots = await screen.findAllByTestId('hunt-slot');
    expect(slots[1]).toHaveTextContent(
      "This slot made 2 reads on Elasticsearch (ECS logs); this is the first. Every read's query is in the audit log.",
    );
    fireEvent.click(within(slots[1]).getByRole('button', { name: 'Open in Logs' }));
    expect(navigate).toHaveBeenCalledWith('logs', expect.objectContaining({ q: 'event.category:authentication AND event.outcome:success' }));
    // The button says what it copies: the request (the native Query DSL), not the line shown.
    expect(within(slots[1]).getByRole('button', { name: 'Copy the request on Elasticsearch (ECS logs)' })).toHaveTextContent('Copy the request');
  });

  it('the indicator sweep shows a line for its query, and a shortened request says so beside Copy', async () => {
    const r = reportSample();
    const first = (r.queries ?? []).find((q) => q.slot === 1);
    expect(first).toBeTruthy();
    renderReport({ ...r, queries: (r.queries ?? []).map((q) => (q.slot === 1 ? { ...q, grammar: null, truncated: true } : q)) });
    const slots = await screen.findAllByTestId('hunt-slot');
    const sweep = slots[0];
    expect(within(sweep).getByTestId('hunt-query-line')).toHaveTextContent('Watchlist and case indicators in every role field');
    // The note is outside the collapsed request, beside the button.
    const note = within(sweep).getByText('Shortened, the full request is in the audit log.');
    expect(note.closest('details')).toBeNull();
  });

  it('the outcome sentences of every state (6.5) and lead triage', () => {
    expect(slotOutcomeSentence({ slot: 3, outcome: 'inconclusive' })).toBe('Found something, or could not read everything, but not enough to say.');
    expect(slotOutcomeSentence({ slot: 3, outcome: 'failed_no_data', missing_fields: [{ source_id: 's1', fields: ['process.name'] }] }, { s1: 'SIEM' })).toBe(
      'Could not look: process.name is missing on SIEM.',
    );
    expect(slotOutcomeSentence({ slot: 1, outcome: 'failed_no_data', missing_fields: [] })).toBe('No source declares event logs.');
    expect(slotOutcomeSentence({ slot: 2, outcome: 'not_run', not_run_reason: 'read_limit' })).toBe('Not run: read limit.');
    expect(slotOutcomeSentence({ slot: 7, outcome: 'validated' })).toBe('Wrote a note on each lead it read.');
    expect(slotOutcomeSentence({ slot: 7, outcome: 'not_run', not_run_reason: 'spend_limit' })).toBe('Not run: spend limit.');
  });

  it('the random review names its strata and the allocation has an Explain', async () => {
    renderReport(reportSample());
    const heading = await screen.findByRole('heading', { name: 'Random review' });
    const section = heading.closest('section') as HTMLElement;
    expect(within(section).getAllByRole('region').length).toBeGreaterThan(0);
    expect(section).toHaveTextContent('Sampled');
    expect(screen.getByRole('heading', { name: 'Data problems' })).toBeInTheDocument();
    expect(screen.getByText('The telemetry check found no problem in the sampled events.')).toBeInTheDocument();
  });
});
