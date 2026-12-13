/**
 * The trial's case inspector and the Cases CSV (Round 19 TRIAL, SPEC §5.2 Cases).
 *
 * Pins: the two investigations side by side, the case's facts in words, Open case linking to
 * Case Manager; a hidden record says so in both columns and shows no arm figure; Cost appears
 * only with `cost:view`; focus lands on the title, not on a figure; a stored value renders as
 * text; the CSV writes Hidden for a hidden record's answers and defuses a formula lead.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { RunbookTrialRecordView } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { CaseInspector } from '../CaseInspector';
import { CSV_MAX_ROWS, recordsCsv } from '../TrialRecords';
import { HIDDEN_RECORD_TEXT } from '../text';
import { sample } from './samples';

expect.extend(toHaveNoViolations);

const PAGE = sample<{ records: RunbookTrialRecordView[] }>('trial-records-scanner-triage-tuned.json');
const SHOWN = PAGE.records[0];
const HIDDEN = PAGE.records.find((r) => r.normal.hidden === 'until_closed')!;

function words(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/, explain/g, '');
}

function renderInspector(record: RunbookTrialRecordView | null, costWithheld = false) {
  const onOpenChange = vi.fn();
  render(
    <TooltipProvider>
      <CaseInspector record={record} onOpenChange={onOpenChange} costWithheld={costWithheld} />
    </TooltipProvider>,
  );
  return { onOpenChange };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the case inspector', () => {
  it('shows the two investigations side by side and the case in words', async () => {
    renderInspector(SHOWN);
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Case CASE-000051')).toBeTruthy();
    const arms = sheet.querySelector('[data-inspector-arms]') as HTMLElement;
    expect(within(arms).getByRole('columnheader', { name: 'Normal investigation' })).toBeTruthy();
    expect(within(arms).getByRole('columnheader', { name: 'Trial' })).toBeTruthy();
    const verdict = arms.querySelector('[data-inspector-row="verdict"]') as HTMLElement;
    expect(words(verdict)).toContain('False positive');
    const status = arms.querySelector('[data-inspector-row="status"]') as HTMLElement;
    expect(within(status).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Closed', 'Finished']);
    const tools = arms.querySelector('[data-inspector-row="tools"]') as HTMLElement;
    expect(tools.textContent).not.toMatch(/es_query|enrich\b/);
    expect(arms.querySelector('[data-inspector-row="cost"]')).toBeTruthy();
    const facts = within(sheet).getByRole('region', { name: 'The case' });
    expect(facts.textContent).toContain('Rule match');
    expect(facts.textContent).toContain('Low');
    expect(facts.textContent).toContain('Network & Linux (RFC 5424 Syslog)');
    expect(facts.textContent).toContain('IP address');
    expect(facts.textContent).toContain('False positive');
    const open = within(sheet).getByRole('link', { name: 'Open case' });
    expect(open.getAttribute('href')).toContain('demo-tune-00000539-0003');
  });

  it('lands focus on the title, not on a figure', async () => {
    renderInspector(SHOWN);
    const sheet = await screen.findByRole('dialog');
    await waitFor(() => expect(document.activeElement).toBe(sheet.querySelector('[data-inspector-title]')));
  });

  it('leaves Cost out without permission to view costs', async () => {
    renderInspector(SHOWN, true);
    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('[data-inspector-row="cost"]')).toBeNull();
    expect(sheet.textContent).not.toMatch(/\$/);
  });

  it('hides both answers of a record a classification can still reach', async () => {
    renderInspector(HIDDEN);
    const sheet = await screen.findByRole('dialog');
    const hidden = sheet.querySelector('[data-inspector-hidden]') as HTMLElement;
    expect(within(hidden).getAllByText(HIDDEN_RECORD_TEXT)).toHaveLength(2);
    expect(sheet.querySelector('[data-inspector-arms]')).toBeNull();
    const facts = within(sheet).getByRole('region', { name: 'The case' });
    expect(facts.textContent).toContain('Lookups dry run');
    expect(facts.textContent).toContain('Hidden');
  });

  it('renders a stored value as text', async () => {
    renderInspector({ ...SHOWN, source_label: '<img src=x onerror=alert(1)>', rule: '<b>rule</b>' });
    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('img')).toBeNull();
    expect(sheet.querySelector('b')).toBeNull();
    expect(sheet.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('renders nothing open without a record', () => {
    renderInspector(null);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no axe violations', async () => {
    renderInspector(SHOWN);
    const sheet = await screen.findByRole('dialog');
    expect(await axe(sheet)).toHaveNoViolations();
  });
});

describe('the Cases CSV', () => {
  const lines = (csv: string) => csv.trim().split(/\r?\n/);

  it('writes a header and one line per record', () => {
    const csv = recordsCsv(PAGE.records, false);
    expect(lines(csv)).toHaveLength(PAGE.records.length + 1);
    expect(lines(csv)[0]).toMatch(/^"Case",/);
  });

  it('writes Hidden for the answers of a hidden record', () => {
    const csv = recordsCsv([HIDDEN], false);
    const [, row] = lines(csv);
    // Both verdicts, both actions, People, Review and the trial cost.
    expect(row.match(/"Hidden"/g)).toHaveLength(7);
    expect(lines(recordsCsv([HIDDEN], true))[1].match(/"Hidden"/g)).toHaveLength(6);
  });

  it('leaves the cost out without permission to view costs', () => {
    const withCost = lines(recordsCsv([SHOWN], false))[0];
    const without = lines(recordsCsv([SHOWN], true))[0];
    expect(withCost.toLowerCase()).toContain('cost');
    expect(without.toLowerCase()).not.toContain('cost');
  });

  it('defuses a cell that would start a formula', () => {
    const csv = recordsCsv([{ ...SHOWN, rule: '=HYPERLINK("http://x")', source_label: '+1' }], false);
    expect(csv).not.toMatch(/(^|,)"=HYPERLINK/m);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(`"'+1"`);
  });

  it('writes severity and entity kind in the words the table shows', () => {
    const row = lines(recordsCsv([{ ...SHOWN, severity: 'low', entity_kind: 'ip' }], false))[1];
    expect(row).toContain('"Low"');
    expect(row).toContain('"IP address"');
    expect(row).not.toMatch(/"low"|"ip"/);
  });

  it('bounds the download', () => {
    expect(CSV_MAX_ROWS).toBe(2000);
  });
});
