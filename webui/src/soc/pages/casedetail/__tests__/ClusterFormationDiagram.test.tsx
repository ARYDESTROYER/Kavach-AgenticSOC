/**
 * ClusterFormationDiagram (Round 14, SPEC §4.9.2): each node names its role in the flow
 * with a plain sentence-case label (no overline prop), uses the radius scale (no arbitrary
 * radius) and keeps its copy free of dashes used as punctuation.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.fn();
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => navigate,
}));

import { ClusterFormationDiagram, type ClusterExplanation } from '../ClusterFormationDiagram';

const data: ClusterExplanation = {
  available: true,
  cluster_id: 'abcdef0123456789',
  input_count: 3,
  input_refs: ['h-1', 'h-2', 'h-3'],
  source_breakdown: { wazuh: 2, splunk: 1 },
  correlation: { mode: 'threshold', window_seconds: 300, group_by: 'source.ip', observed_count: 3 },
  opened_case: { case_id: 'case-1', display_id: 'CASE-000048', status: 'open', verdict: 'needs_human' },
};

describe('ClusterFormationDiagram', () => {
  it('labels each node by its role in plain sentence case', () => {
    render(<ClusterFormationDiagram data={data} />);
    const section = screen.getByRole('region', { name: 'How this case was clustered' });
    for (const label of ['Input alerts', 'Correlation cluster', 'Opened case']) {
      const node = within(section).getByText(label);
      expect(node).toHaveClass('text-xs', 'font-medium');
      expect(node.className).not.toMatch(/uppercase|tracking-/);
    }
    expect(within(section).getByText('CASE-000048')).toBeInTheDocument();
  });

  it('draws nodes on the radius scale, never an arbitrary radius', () => {
    const { container } = render(<ClusterFormationDiagram data={data} />);
    expect(container.innerHTML).not.toMatch(/rounded-\[/);
    const nodes = screen.getAllByRole('button');
    expect(nodes).toHaveLength(3);
    nodes.forEach((node) => expect(node).toHaveClass('rounded-md'));
  });

  it('renders nothing when the explanation is unavailable', () => {
    const { container } = render(<ClusterFormationDiagram data={{ available: false }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names each related case by its case number and opens it (cross-cutting review)', () => {
    navigate.mockReset();
    render(
      <ClusterFormationDiagram
        data={{
          ...data,
          related_cases: [
            {
              case_id: 'demo-tune-00000049-0001',
              case_number: 'CASE-000049',
              relationship: 'same_entity_history',
              verdict: 'false_positive',
            },
            { case_id: 'legacy-id-without-number', relationship: 'cross_source' },
          ],
        }}
      />,
    );
    const list = screen.getByTestId('cluster-related-cases');
    const link = within(list).getByRole('link', { name: 'Open case CASE-000049' });
    // The number is the label; the internal id stays only in the tooltip.
    expect(link).toHaveTextContent(/^CASE-000049$/);
    expect(link).toHaveAttribute('title', 'demo-tune-00000049-0001');
    expect(link).toHaveAttribute('href', '#/case_manager?caseId=demo-tune-00000049-0001');
    expect(link).toHaveClass('font-mono', 'text-primary');
    expect(list.textContent).not.toMatch(/demo-tune/);
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith('case_manager', { caseId: 'demo-tune-00000049-0001' });
    // A row without a number still opens its case, named by the full id (never cut).
    expect(
      within(list).getByRole('link', { name: 'Open case legacy-id-without-number' }),
    ).toHaveTextContent(/^legacy-id-without-number$/);
  });

  it('names the inputs by the case origin (Round 19 integration review CON-4)', () => {
    const cases: Array<[ClusterExplanation['origin_role'], string]> = [
      ['event', 'event'],
      ['mixed', 'record'],
      ['alert', 'alert'],
      [null, 'alert'],
      [undefined, 'alert'],
    ];
    for (const [origin, noun] of cases) {
      const { unmount } = render(<ClusterFormationDiagram data={{ ...data, origin_role: origin }} />);
      const section = screen.getByRole('region', { name: 'How this case was clustered' });
      expect(within(section).getByText(`Input ${noun}s`)).toBeInTheDocument();
      expect(section.textContent).toContain(`A redacted view of the persisted ${noun} inputs`);
      for (const other of ['alert', 'event', 'record'].filter((word) => word !== noun)) {
        expect(within(section).queryByText(`Input ${other}s`)).toBeNull();
      }
      unmount();
    }
  });

  it('counts every member and says when the case lists only its newest (leftover L14)', () => {
    const big: ClusterExplanation = { ...data, origin_role: 'event', input_count: 1_520, input_listed: 1_000 };
    const { unmount } = render(<ClusterFormationDiagram data={big} />);
    const section = screen.getByRole('region', { name: 'How this case was clustered' });
    // Every figure on the card uses the same thousands separators as the listed line.
    expect(section).toHaveTextContent('1,520 inputs');
    expect(within(section).getByText('1,520 matched signals')).toBeInTheDocument();
    expect(within(section).getByText('+1,517')).toBeInTheDocument();
    expect(within(section).getByTestId('cluster-inputs-partly-listed')).toHaveTextContent(
      'The case lists its newest 1,000 of 1,520 events; every one is counted.',
    );
    unmount();
    // Every member listed (or an older server that does not say): no line.
    render(<ClusterFormationDiagram data={{ ...data, input_listed: 3 }} />);
    expect(screen.queryByTestId('cluster-inputs-partly-listed')).toBeNull();
  });

  it('says an older case without member identities lists none of its inputs (verifier P7)', () => {
    const { unmount } = render(
      <ClusterFormationDiagram data={{ ...data, input_count: 5, input_listed: 0, input_refs: [] }} />,
    );
    const section = screen.getByRole('region', { name: 'How this case was clustered' });
    expect(within(section).getByText('5 matched signals')).toBeInTheDocument();
    expect(within(section).getByTestId('cluster-inputs-partly-listed')).toHaveTextContent(
      'The case lists none of its 5 alerts; every one is counted.',
    );
    expect(section.textContent).not.toMatch(/newest 0 of/);
    unmount();
    // An older server that does not send input_listed (the fixture has none) keeps the card
    // without the line.
    expect(data).not.toHaveProperty('input_listed');
    render(<ClusterFormationDiagram data={{ ...data, input_count: 5, input_refs: [] }} />);
    expect(screen.queryByTestId('cluster-inputs-partly-listed')).toBeNull();
  });

  it('formats every count on the card with thousands separators (verifier P6)', async () => {
    // The stored trigger sentence a threshold case records (engine/correlation.py), raw figures
    // and all: the card quotes it verbatim, as the Summary and Evidence do.
    const sentence = "1520 'r' events from ip 10.0.0.1 within 86400s (threshold N=1500, grouped by source.ip)";
    const big: ClusterExplanation = {
      ...data,
      input_count: 1_520,
      input_listed: 1_000,
      source_breakdown: { wazuh: 1_234, splunk: 286 },
      correlation: {
        mode: 'threshold', window_seconds: 86_400, group_by: 'source.ip', observed_count: 1_520, threshold: 1_500,
        reason: sentence,
      },
    };
    render(<ClusterFormationDiagram data={big} />);
    const section = screen.getByRole('region', { name: 'How this case was clustered' });
    expect(within(section).getByText('threshold 1,500')).toBeInTheDocument();
    expect(within(section).getAllByText('1,440 min window').length).toBeGreaterThan(0);
    // The correlation node's summary is the stored sentence, unchanged.
    expect(within(section).getByText(sentence)).toBeInTheDocument();
    // No raw run of four or more digits anywhere else on the card. The exceptions: the case
    // and cluster ids, and the stored sentence, a record quoted verbatim.
    const visible = (section.textContent ?? '')
      .replace('CASE-000048', '')
      .replace('cluster-abcdef012345', '')
      .replace(sentence, '');
    expect(visible).not.toMatch(/(^|[^\d,])\d{4,}/);
    // The input node's hover lists each source's count the same way.
    fireEvent.focus(within(section).getAllByRole('button')[0]);
    expect(await screen.findByText('1,234')).toBeInTheDocument();
    expect(screen.queryByText('1234')).toBeNull();
  });

  it('counts the rest from the references it shows when the case lists fewer than three', () => {
    render(<ClusterFormationDiagram data={{ ...data, input_count: 5, input_listed: 2, input_refs: ['h-1', 'h-2'] }} />);
    const section = screen.getByRole('region', { name: 'How this case was clustered' });
    expect(within(section).getByText('+3')).toBeInTheDocument();
    expect(within(section).queryByText('+2')).toBeNull();
  });

  it('keeps the visible flow free of dashes used as punctuation', () => {
    const { container } = render(<ClusterFormationDiagram data={data} />);
    expect(container.textContent ?? '').not.toMatch(/[\u2013\u2014]/);
  });
});
