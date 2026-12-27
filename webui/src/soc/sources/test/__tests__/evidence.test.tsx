/**
 * Round 19 SRC (sources SPEC 5.3): evidence views found in the live Demo check. A
 * reporting hosts check that did not run shows no "not known hosts" line, and an
 * evidence table's scroll box contains its visually hidden labels, so a wide table never
 * scrolls the whole page sideways on a phone.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { SourceTestCheck } from '@/lib/types-sources';

import { C22View, C23View, CheckEvidence, EvidenceTable, roleWord } from '../evidence';
import { classText, severityText } from '../SampleViewer';

describe('C22View', () => {
  it('renders nothing for a check that did not run', () => {
    const { container } = render(<C22View ev={{ hosts_24h: null, hosts_7d: null, field: '' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the counts when the check ran', () => {
    render(<C22View ev={{ hosts_24h: 12, hosts_7d: 15, field: 'host.name', quiet: ['web-1'], new_24h: [] }} />);
    expect(screen.getByText(/hosts in 24 hours/)).toBeInTheDocument();
    expect(screen.getByText('web-1')).toBeInTheDocument();
  });
});

describe('EvidenceTable', () => {
  it('positions its scroll box so absolutely placed labels stay inside it', () => {
    render(<EvidenceTable head={['Field', 'Type']} rows={[['source.ip', 'ip']]} caption="Fields" />);
    const box = screen.getByRole('table').parentElement as HTMLElement;
    expect(box.className).toMatch(/\brelative\b/);
    expect(box.className).toMatch(/\boverflow-x-auto\b/);
  });
});

describe('C23View (SRC-X10)', () => {
  it('draws whichever of dataset, module, category and product a feed holds, with the field name', () => {
    render(
      <C23View
        ev={{
          feeds: [
            {
              feed_id: '',
              total: 21,
              dataset: [],
              module: [
                { value: 'dns', count: 6 },
                { value: 'vpn', count: 4 },
              ],
              category: [{ value: 'network', count: 10 }],
              product: [],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText('event.module')).toBeInTheDocument();
    expect(screen.getByText('event.category')).toBeInTheDocument();
    expect(screen.getByText('dns')).toBeInTheDocument();
    expect(screen.queryByText(/No event.dataset values/)).toBeNull();
  });
});

describe('evidence words (SRC-X17)', () => {
  const c1 = (evidence: Record<string, unknown>): SourceTestCheck => ({
    id: 'C1', group: 'connection', title: 'URL', status: 'pass', summary: 'ok', remediation: null,
    evidence, calls: [], fixes: [], duration_ms: 1,
  });

  it('shows C1 in words, drops false flags and says set ones as sentences', () => {
    render(<CheckEvidence check={c1({ scheme: 'https', host: 'es.corp', port: 9200, port_defaulted: false, inherited: false, tls_ignored: true, addresses: [] })} />);
    expect(screen.getByText('Scheme')).toBeInTheDocument();
    expect(screen.queryByText(/port defaulted/i)).toBeNull();
    expect(screen.queryByText(/inherited/i)).toBeNull();
    expect(screen.queryByText('false')).toBeNull();
    expect(screen.getByText('The CA certificate is not used on an http address.')).toBeInTheDocument();
  });

  it('names feed roles in C14 as words', () => {
    expect(roleWord('legacy')).toBe('Not declared');
    expect(roleWord('events')).toBe('Events');
    expect(roleWord('alerts')).toBe('Alerts');
    render(
      <CheckEvidence
        check={{ ...c1({ feeds: [{ feed_id: '', role: 'legacy', total: 21, kinds: { alert: 1 }, suggested_role: 'events' }] }), id: 'C14', group: 'data' }}
      />,
    );
    expect(screen.getByText('Not declared')).toBeInTheDocument();
    expect(screen.getByText('Events')).toBeInTheDocument();
    expect(screen.queryByText('legacy')).toBeNull();
  });
});

describe('C24 and C16 in the words of each check (FIX-X1, FIX-X2)', () => {
  const data = (id: string, evidence: Record<string, unknown>): SourceTestCheck => ({
    id, group: 'data', title: id, status: 'warn', summary: 'ok', remediation: null,
    evidence, calls: [], fixes: [], duration_ms: 1,
  });

  it('lists the future-dated events per feed, never the raw keys', () => {
    render(
      <CheckEvidence
        check={data('C24', {
          future_total: 7,
          slack_seconds: 60,
          feeds: [
            { feed_id: 'fw', future: 7, latest: '2026-12-24T03:00:00Z' },
            { feed_id: '', future: 0, latest: null },
          ],
        })}
      />,
    );
    const table = screen.getByRole('table', { name: 'Events polling holds back until their time, per feed' });
    expect(table).toBeInTheDocument();
    expect(screen.getByText('fw')).toBeInTheDocument();
    expect(screen.getByText('All data')).toBeInTheDocument();
    expect(screen.getByText('none')).toBeInTheDocument();
    expect(screen.queryByText('2026-12-24T03:00:00Z')).toBeNull();
    expect(screen.queryByText(/Slack seconds/i)).toBeNull();
    expect(screen.queryByText(/Future total/i)).toBeNull();
    expect(screen.getByTestId('c24-evidence')).toHaveTextContent('Events held back until their time: 7');
    expect(screen.queryByText(/at least/)).toBeNull();
  });

  it('says at least when the server could not count every index (integration ruling I3)', () => {
    render(
      <CheckEvidence
        check={data('C24', {
          future_total: 100,
          at_least: true,
          slack_seconds: 60,
          feeds: [{ feed_id: 'fw', future: 100, latest: null, at_least: true }],
        })}
      />,
    );
    expect(screen.getByTestId('c24-evidence')).toHaveTextContent('Events held back until their time: at least 100');
    const table = screen.getByRole('table', { name: 'Events polling holds back until their time, per feed' });
    expect(table).toHaveTextContent('at least 100');
  });

  it('never says 0 when the server counted none but could not count every index (V-INGEST-1)', () => {
    render(
      <CheckEvidence
        check={data('C24', {
          future_total: 0,
          at_least: true,
          slack_seconds: 60,
          feeds: [{ feed_id: 'fw', future: 0, latest: null, at_least: true }],
        })}
      />,
    );
    const line = screen.getByTestId('c24-evidence');
    expect(line).toHaveTextContent('Events held back until their time: none counted, some may be held');
    expect(line).not.toHaveTextContent(/time: 0/);
    const table = screen.getByRole('table', { name: 'Events polling holds back until their time, per feed' });
    expect(table).toHaveTextContent('fw');
    expect(table).toHaveTextContent('none counted');
    expect(table).not.toHaveTextContent('at least 0');
  });

  it('draws nothing for a stored check, which keeps no evidence', () => {
    const { container } = render(<CheckEvidence check={data('C24', {})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names a feed as the page does, and draws no table when nothing is ahead (SRC2 X12)', () => {
    const { unmount } = render(
      <CheckEvidence
        check={data('C24', { future_total: 2, slack_seconds: 60, feeds: [{ feed_id: 'ecs-alerts', future: 2, latest: null }, { feed_id: 'gone', future: 0, latest: null }] })}
        feeds={[{ id: 'ecs-alerts', label: 'Detections' }]}
      />,
    );
    expect(screen.getByText('Detections')).toBeInTheDocument();
    expect(screen.queryByText('ecs-alerts')).toBeNull();
    expect(screen.getByText('gone')).toBeInTheDocument();
    unmount();
    render(<CheckEvidence check={data('C24', { future_total: 0, slack_seconds: 60, feeds: [{ feed_id: 'ecs-alerts', future: 0, latest: null }] })} />);
    expect(screen.getByTestId('c24-evidence')).toHaveTextContent('Events held back until their time: 0');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('renders a feed holding markup as text', () => {
    const { container } = render(
      <CheckEvidence check={data('C24', { future_total: 1, slack_seconds: 60, feeds: [{ feed_id: '<b>fw</b>', future: 1, latest: null }] })} />,
    );
    expect(screen.getByText('<b>fw</b>')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('says read position, and how far ahead it is, rounded down to whole units', () => {
    render(
      <CheckEvidence
        check={data('C16', {
          feeds: [{ feed_id: 'fw', count: 12, at_least: false, cursor_millis: Date.UTC(2026, 11, 24, 3), cursor_ahead_seconds: 7_250 }],
        })}
      />,
    );
    expect(screen.getByText(/, read position /)).toBeInTheDocument();
    expect(screen.getByText(/, 2 hours in the future/)).toBeInTheDocument();
    expect(screen.queryByText(/cursor/)).toBeNull();
  });
});

describe('the sample viewer Normalised words (SRC-X15)', () => {
  it('reads the class and the severity the event carries', () => {
    expect(classText({ class_uid: 2004, class_name: 'Detection Finding', severity_id: 4, severity: 'High', filled: [], unmapped_keys: [] }))
      .toBe('Detection Finding (2004)');
    expect(severityText({ class_uid: 2004, class_name: 'Detection Finding', severity_id: 4, severity: 'High', filled: [], unmapped_keys: [] }))
      .toBe('High (4)');
    expect(severityText({ class_name: null, severity: null, filled: [], unmapped_keys: [] })).toBe('not set');
  });
});
