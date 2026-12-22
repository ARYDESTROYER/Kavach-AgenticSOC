/**
 * Knowledge, Round 19 (UIX SPEC 5.9, sweep 22): resolved cases read by their case number.
 *
 *  - "Resolved case CASE-000039" with a label, "Resolved case, closed 12 Dec 2026" with only
 *    the closing day, else plain "Resolved case"; never the internal `resolved_case:` id in a
 *    row (the reader's details carry it);
 *  - the Resolved cases panel lists the newest closed first, undated ones last by id;
 *  - the strip's third tile is "Resolved cases" (a raw count), and the dimensions moved to
 *    the embedding model line;
 *  - while the corpus loads the strip shows loading numerals rather than disappearing.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  ragStats: vi.fn(),
  ragDocuments: vi.fn(),
  ragDocument: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: { ...actual.api, ragStats: mocks.ragStats, ragDocuments: mocks.ragDocuments, ragDocument: mocks.ragDocument },
  };
});

vi.mock('@/soc/components/Can', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/components/Can')>();
  return { ...actual, useCan: () => true, Can: ({ children }: { children?: React.ReactNode }) => <>{children}</> };
});

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import Knowledge, { orderResolvedCases, resolvedCaseLabel } from '../Knowledge';
import { TooltipProvider } from '@/ui/tooltip';

const resolved = (id: string, label: string | null, closed: string | null) => ({
  document_id: `resolved_case:${id}`,
  title: `resolved_case:${id}`,
  source: 'resolved_case',
  chunk_count: 1,
  tags: [],
  case_label: label,
  case_closed_at: closed,
});

const DOCS = [
  { document_id: 'd1', title: 'Advisory', source: 'threat_context', chunk_count: 2, tags: [] },
  resolved('c-old', 'CASE-000012', '2026-12-01T10:00:00Z'),
  resolved('c-none', null, null),
  resolved('c-new', 'CASE-000039', '2026-12-12T10:00:00Z'),
  resolved('c-dated', null, '2026-12-12T08:00:00Z'),
];

function renderKnowledge() {
  return render(
    <TooltipProvider>
      <Knowledge />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  mocks.ragStats.mockReset().mockResolvedValue({
    total_chunks: 6,
    document_count: 5,
    embedding_model: 'text-embedding-3-small',
    dim: 256,
    by_source: { threat_context: 2, resolved_case: 4 },
  });
  mocks.ragDocuments.mockReset().mockResolvedValue({ documents: DOCS });
  mocks.ragDocument.mockReset().mockImplementation(async (id: string) => ({
    ...DOCS.find((d) => d.document_id === id),
    chunks: [{ chunk_id: 'c1', text: 'chunk text' }],
  }));
});

describe('the words for a resolved case', () => {
  it('reads the case number, else the closing day, else plain words', () => {
    expect(resolvedCaseLabel({ case_label: 'CASE-000039', case_closed_at: '2026-12-12T10:00:00Z' })).toBe(
      'Resolved case CASE-000039',
    );
    expect(resolvedCaseLabel({ case_label: null, case_closed_at: '2026-12-12T10:00:00Z' })).toMatch(
      /^Resolved case, closed 12 Dec 2026$/,
    );
    expect(resolvedCaseLabel({ case_label: null, case_closed_at: null })).toBe('Resolved case');
    expect(resolvedCaseLabel({})).toBe('Resolved case');
  });

  it('orders newest closed first, ties by id, undated last', () => {
    const order = orderResolvedCases(DOCS.slice(1)).map((d) => d.document_id);
    expect(order).toEqual([
      'resolved_case:c-new',
      'resolved_case:c-dated',
      'resolved_case:c-old',
      'resolved_case:c-none',
    ]);
  });
});

describe('the Knowledge page', () => {
  it('lists resolved cases by their labels in the closed-date order, never by internal id', async () => {
    renderKnowledge();
    const panel = await screen.findByTestId('knowledge-source-resolved-cases');
    const rows = await within(panel).findAllByRole('listitem');
    expect(rows.map((r) => within(r).getByRole('button').textContent)).toEqual([
      'Resolved case CASE-000039',
      expect.stringMatching(/^Resolved case, closed 12 Dec 2026$/),
      'Resolved case CASE-000012',
      'Resolved case',
    ]);
    expect(panel.textContent).not.toContain('resolved_case:');
  });

  it('counts resolved cases in the strip and names the dimensions on the model line', async () => {
    renderKnowledge();
    const tile = await screen.findByTestId('kpi-resolved-cases');
    await within(tile).findByText('4');
    expect(screen.queryByText('Vector dimensions')).toBeNull();
    expect(screen.getByTestId('knowledge-embedding-model')).toHaveTextContent(
      'Embedding model text-embedding-3-small, 256 dimensions',
    );
  });

  it('opens a resolved case in the reader with its label as the title and the id in its details', async () => {
    renderKnowledge();
    const panel = await screen.findByTestId('knowledge-source-resolved-cases');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Resolved case CASE-000039' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Resolved case CASE-000039' })).toBeInTheDocument();
    expect(within(dialog).getByTestId('knowledge-doc-id')).toHaveTextContent('resolved_case:c-new');
  });

  it('keeps the strip on screen with loading numerals while the corpus loads', () => {
    mocks.ragStats.mockReturnValue(new Promise(() => {}));
    mocks.ragDocuments.mockReturnValue(new Promise(() => {}));
    renderKnowledge();
    const strip = screen.getByTestId('knowledge-summary');
    expect(strip.querySelectorAll('[data-loading-numeral]').length).toBe(3);
    // Round 21 (UIL L5): no "Loading" caption in a tile; the strip says it once.
    expect(within(strip).queryByText('Loading')).toBeNull();
    expect(within(strip).getByRole('status')).toHaveTextContent('Loading figures');
  });
});
