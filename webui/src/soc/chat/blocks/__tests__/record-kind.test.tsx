/**
 * The record kind in chat (Round 20 CHATUI D18, SPEC 4.3, 6.9; A19, A20), read from the
 * golden fixture the backend test `test_chat_record_kind_golden.py` writes from LOGS's own
 * code (never by hand): the Kind cell renders LOGS's word with its glyph and no chip; the
 * run log renders the `record_kind` parameter as the data token "Records" with LOGS's filter
 * word.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import golden from '../__fixtures__/record-kind.golden.json';
import { TableView } from '../renderers/TableView';
import { RecordKindCell } from '../renderers/RecordKind';
import { parseBlocks, type TableBlock } from '../schema';
import { RECORD_KINDS, recordKindFilterWord, recordKindOf, recordKindWord } from '@/lib/record-kind';
import { RECORD_KIND_GLYPH } from '@/soc/components/logs/RecordKindGlyph';
import { recordKindOfCell } from '../../record-kind-words';
import { RunLogList, stepsFromResponse } from '../../message/RunLog';
import type { ChatStep } from '@/lib/types';

const table = (raw: unknown[]): TableBlock => parseBlocks(raw, { limit: 10 }).blocks[0] as TableBlock;

describe('the adapter reads LOGS’s words (golden fixture)', () => {
  it('matches the cell words LOGS writes', () => {
    for (const kind of RECORD_KINDS) {
      expect(recordKindWord(kind)).toBe((golden.kind_words as Record<string, string>)[kind]);
      expect(recordKindOfCell(recordKindWord(kind))).toBe(kind);
      expect(recordKindOf(kind)).toBe(kind);
    }
  });

  it('matches the glyph and the dimension LOGS names', () => {
    // One glyph set across the Console (request 7): the chat draws LOGS's, never its own.
    expect(Object.keys(RECORD_KIND_GLYPH)).toEqual([...RECORD_KINDS]);
  });

  it('reads only LOGS’s exact word as a Kind cell', () => {
    expect(recordKindOfCell('alert')).toBeNull();
    expect(recordKindOfCell(' Alert')).toBeNull();
    expect(recordKindOfCell('Alerts')).toBeNull();
    expect(recordKindOfCell(42)).toBeNull();
  });
});

describe('the Kind cell (A19)', () => {
  it.each([
    ['alert', 'lucide-bell-ring', true],
    ['event', 'lucide-activity', false],
    ['undeclared', 'lucide-circle-dashed', false],
  ] as const)('%s reads its word with its glyph, no chip and no background', (kind, glyph, strong) => {
    render(<RecordKindCell kind={kind} />);
    const cell = document.querySelector(`[data-record-kind="${kind}"]`) as HTMLElement;
    expect(cell).toHaveTextContent(recordKindWord(kind));
    expect(cell.querySelector('svg')).toHaveClass(glyph);
    expect(cell.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(cell.className).not.toMatch(/\bbg-|\bborder\b|rounded/);
    if (strong) expect(cell).toHaveClass('font-medium', 'text-foreground');
    else expect(cell).toHaveClass('text-muted-foreground');
  });

  it('renders the golden table’s Kind column as cells, every other column as before', () => {
    const block = table(golden.search_table);
    render(<TableView block={block} />);
    const cells = Array.from(document.querySelectorAll('[data-record-kind]')).map((el) => el.getAttribute('data-record-kind'));
    expect(cells).toEqual(['alert', 'event', 'event', 'undeclared', 'alert']);
    // The header still reads LOGS's column label.
    expect(screen.getByRole('columnheader', { name: /Kind/ })).toBeInTheDocument();
    // The message column is plain text.
    expect(screen.getAllByText('Outbound beacon to rare host').length).toBeGreaterThan(0);
  });

  it('renders any other text in a Kind column as text', () => {
    const raw = structuredClone(golden.search_table) as Array<{ rows: unknown[][] }>;
    raw[0].rows[0][1] = 'Something else';
    render(<TableView block={table(raw)} />);
    expect(screen.getByText('Something else').closest('[data-record-kind]')).toBeNull();
  });

  it('adds nothing to a table without the column', () => {
    const plain = table([{ id: 't', type: 'table', title: 'Hosts', columns: [{ key: 'h', label: 'Host' }], rows: [['web-01'], ['db-01']] }]);
    render(<TableView block={plain} />);
    expect(document.querySelector('[data-record-kind]')).toBeNull();
    expect(screen.queryByTestId('kind-view')).toBeNull();
  });
});

describe('the run log token (A20)', () => {
  const step = (tool: string, params: Record<string, string>): ChatStep =>
    ({
      index: 1,
      ordinal: 1,
      kind: 'tool',
      tool,
      label: 'Searched logs',
      params,
      status: 'ok',
      duration_ms: 400,
      summary: '5 records',
      untrusted_params: {},
      query: null,
      rows: 5,
      basis: 'exact',
      coverage: null,
      sources: [],
      usage: null,
      group: null,
    }) as unknown as ChatStep;

  it.each(Object.entries(golden.step_params))('%s reads its record kind as the token "Records Alerts"', (tool, params) => {
    render(<RunLogList id="log" steps={stepsFromResponse([step(tool, params as Record<string, string>)])} />);
    const tokens = Array.from(document.querySelectorAll('[data-token]'));
    const records = tokens.find((token) => token.firstElementChild?.textContent === 'Records') as HTMLElement;
    expect(records).toBeDefined();
    expect(records.lastElementChild).toHaveTextContent(recordKindFilterWord('alert'));
    expect(records.lastElementChild).toHaveTextContent(/^Alerts$/);
  });

  it('reads every kind through the filter words, and the group by as "record kind"', () => {
    for (const kind of RECORD_KINDS) {
      const { unmount } = render(<RunLogList id="log" steps={stepsFromResponse([step('search_logs', { record_kind: kind })])} />);
      const token = Array.from(document.querySelectorAll('[data-token]')).find((t) => t.firstElementChild?.textContent === 'Records');
      expect(token?.lastElementChild).toHaveTextContent(recordKindFilterWord(kind));
      unmount();
    }
    render(<RunLogList id="log" steps={stepsFromResponse([step('log_stats', golden.step_params.log_stats)])} />);
    const log = screen.getByRole('list', { name: 'Lookups' });
    expect(within(log).getByText('record kind')).toBeInTheDocument();
    expect(log).not.toHaveTextContent('record_kind');
  });

  it('draws no Records token without the parameter', () => {
    render(<RunLogList id="log" steps={stepsFromResponse([step('search_logs', { window: 'now-7d' })])} />);
    const names = Array.from(document.querySelectorAll('[data-token]')).map((t) => t.firstElementChild?.textContent);
    expect(names).not.toContain('Records');
  });
});
