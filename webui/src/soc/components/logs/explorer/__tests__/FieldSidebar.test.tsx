/**
 * Round 19 (EVT SPEC 5.6): the field sidebar. Common fields first (each source's own
 * mapped fields included), presence with its percentage, top values on open with Filter for
 * and Filter out (disabled with the reason when the serialiser refuses), Add as column,
 * "Show events that have this field", Hide empty fields and Find a field.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LogFieldCatalog, LogFieldsResult } from '@/lib/types-logs';

import { FieldSidebar, cutFromStart } from '../FieldSidebar';

const CATALOG: LogFieldCatalog = {
  fields: [
    { path: 'event.outcome', family: 'keyword' },
    { path: 'data.srcip', family: 'ip' },
    { path: 'process.name', family: 'keyword' },
    { path: 'empty.field', family: 'keyword' },
  ],
  virtual: [],
  common: ['event.outcome', 'data.srcip'],
};
const SHOWN: LogFieldsResult = {
  fields: [
    { path: 'event.outcome', present: 50, family: 'keyword' },
    { path: 'data.srcip', present: 1, family: 'ip' },
  ],
  window: { from_ms: 0, to_ms: 1, from_iso: '', to_iso: '', now_ms: 1 },
};

function show(readFields = vi.fn(async (body: { lane?: string; paths?: string[] }) => {
  if (body.lane === 'fields-top') {
    return { fields: [{ path: 'event.outcome', present: 50, top: [{ value: 'failure', count: 30 }, { value: 'bad\nvalue', count: 2 }], distinct: 3, basis: 'exact' as const }], window: SHOWN.window };
  }
  return { fields: (body.paths ?? []).map((path) => ({ path, present: path === 'empty.field' ? 0 : 10 })), window: SHOWN.window };
})) {
  const props = {
    onAddColumn: vi.fn(),
    onRemoveColumn: vi.fn(),
    onFilter: vi.fn(),
    onExists: vi.fn(),
  };
  render(
    <FieldSidebar
      catalog={CATALOG}
      shown={SHOWN}
      total={{ count: 200, relation: 'eq' }}
      selected={[]}
      base={{ q: '', from: 'a', to: 'b', now_ms: 1 }}
      readFields={readFields}
      {...props}
    />,
  );
  return { ...props, readFields };
}

describe('FieldSidebar', () => {
  it('lists the common fields with their presence, a source mapped field included', async () => {
    show();
    const common = screen.getByRole('region', { name: 'Common fields' });
    expect(within(common).getByText('data.srcip')).toBeInTheDocument();
    expect(within(common).getByText('25%')).toBeInTheDocument();
    expect(within(common).getByText('under 1%')).toBeInTheDocument();
    // Other fields count per batch; an empty one is hidden while Hide empty fields is on.
    await waitFor(() => expect(screen.getByRole('region', { name: 'Other fields' })).toHaveTextContent('process.name'));
    expect(screen.queryByText('empty.field')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Hide empty fields' }));
    expect(screen.getByText('empty.field')).toBeInTheDocument();
  });

  it('opens top values with Filter for and out, refusing a value it cannot write', async () => {
    const { onFilter, onAddColumn, onExists, readFields } = show();
    fireEvent.click(screen.getByRole('button', { name: /event\.outcome/ }));
    const top = await screen.findByRole('list', { name: 'Top values of event.outcome' });
    expect(readFields).toHaveBeenCalledWith(expect.objectContaining({ lane: 'fields-top', top: ['event.outcome'] }), expect.any(AbortSignal));
    fireEvent.click(within(top).getByRole('button', { name: 'Filter out failure' }));
    expect(onFilter).toHaveBeenCalledWith('event.outcome', 'failure', 'out');
    const refused = within(top).getByRole('button', { name: 'Filter for bad\nvalue' });
    expect(refused).toBeDisabled();
    expect(refused).toHaveAttribute('title', 'This value cannot be searched for. Copy it instead.');
    expect(screen.getByText('About 3 different values')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add as column' }));
    expect(onAddColumn).toHaveBeenCalledWith('event.outcome');
    fireEvent.click(screen.getByRole('button', { name: 'Show events that have this field' }));
    expect(onExists).toHaveBeenCalledWith('event.outcome');
  });

  it('finds a field and cuts a long path from the start', () => {
    show();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a field' }), { target: { value: 'srcip' } });
    expect(screen.queryByText('event.outcome')).toBeNull();
    expect(screen.getByText('data.srcip')).toBeInTheDocument();
    expect(cutFromStart('a.very.long.path.that.keeps.going.until.the.end', 20)).toBe('…going.until.the.end');
    expect(cutFromStart('short.path', 20)).toBe('short.path');
  });

  it('lists no empty field after a search that matched nothing, and waits for presence before listing (R15)', async () => {
    const readFields = vi.fn(() => new Promise<LogFieldsResult>(() => undefined));
    const { rerender } = render(
      <FieldSidebar
        catalog={CATALOG}
        shown={null}
        total={{ count: 200, relation: 'eq' }}
        selected={[]}
        base={{ q: '', from: 'a', to: 'b', now_ms: 1 }}
        readFields={readFields}
        onAddColumn={vi.fn()}
        onRemoveColumn={vi.fn()}
        onFilter={vi.fn()}
        onExists={vi.fn()}
      />,
    );
    // Presence not counted yet: an Other field waits and its section says it is counting;
    // a Common field keeps its row, so the list does not jump when the counts land.
    expect(screen.queryByText('process.name')).toBeNull();
    expect(screen.getByTestId('logs-fields-counting')).toHaveTextContent('Counting the fields');
    expect(screen.getByText('event.outcome')).toBeInTheDocument();
    rerender(
      <FieldSidebar
        catalog={CATALOG}
        shown={null}
        total={{ count: 0, relation: 'eq' }}
        selected={['empty.field']}
        base={{ q: 'nothing', from: 'a', to: 'b', now_ms: 1 }}
        readFields={readFields}
        onAddColumn={vi.fn()}
        onRemoveColumn={vi.fn()}
        onFilter={vi.fn()}
        onExists={vi.fn()}
      />,
    );
    expect(screen.getByTestId('logs-fields-none')).toBeInTheDocument();
    expect(screen.queryByText('process.name')).toBeNull();
    // A selected field stays listed.
    expect(screen.getByText('empty.field')).toBeInTheDocument();
  });

  it('waits for the field names as one line, so the lists never jump on the first load (RC-07)', () => {
    render(
      <FieldSidebar
        catalog={null}
        shown={null}
        total={null}
        selected={[]}
        base={null}
        onAddColumn={vi.fn()}
        onRemoveColumn={vi.fn()}
        onFilter={vi.fn()}
        onExists={vi.fn()}
      />,
    );
    expect(screen.getByTestId('logs-fields-loading')).toHaveTextContent('Loading the fields');
    expect(screen.queryByRole('region', { name: 'Other fields' })).toBeNull();
    expect(screen.queryByText('Other fields')).toBeNull();
  });
});

