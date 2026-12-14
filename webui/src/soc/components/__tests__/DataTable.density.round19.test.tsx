/**
 * DataTable and the viewer's table density (Round 19 UIF, D24): Settings, Account,
 * Appearance "Compact" steps every table one rung tighter (a compact table's 8px cell
 * padding becomes 4px, a normal table's 12px becomes 8px); "Default" (or nothing stored)
 * keeps the Round 14 rhythm. The container names the density it applied.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const misc: { current: Record<string, unknown> } = { current: {} };
vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: misc.current } }),
}));

import { DataTable, type DataTableColumn } from '../DataTable';

interface Row {
  id: string;
  title: string;
}
const rows: Row[] = [{ id: 'a', title: 'Impossible travel for jdoe' }];
const columns: DataTableColumn<Row>[] = [{ id: 'title', header: 'Title', cell: (r) => r.title }];

const cell = () => screen.getByText('Impossible travel for jdoe').closest('td') as HTMLElement;

beforeEach(() => {
  misc.current = {};
});

describe('DataTable density', () => {
  it('keeps the Round 14 rhythm by default', () => {
    const { container } = render(<DataTable<Row> columns={columns} rows={rows} getRowId={(r) => r.id} ariaLabel="Cases" />);
    expect(cell()).toHaveClass('py-2');
    expect(container.querySelector('[data-density]')).toHaveAttribute('data-density', 'default');
  });

  it('steps a compact table to 4px cell padding when the viewer chose Compact', () => {
    misc.current = { table_density: 'compact' };
    const { container } = render(<DataTable<Row> columns={columns} rows={rows} getRowId={(r) => r.id} ariaLabel="Cases" />);
    expect(cell()).toHaveClass('py-1');
    expect(cell()).not.toHaveClass('py-2');
    expect(container.querySelector('[data-density]')).toHaveAttribute('data-density', 'compact');
  });

  it('steps a normal table to the compact rhythm', () => {
    misc.current = { table_density: 'compact' };
    render(<DataTable<Row> columns={columns} rows={rows} getRowId={(r) => r.id} density="normal" ariaLabel="Cases" />);
    expect(cell()).toHaveClass('py-2');
  });

  it('reads an unknown stored value as the default', () => {
    misc.current = { table_density: 'tiny' };
    render(<DataTable<Row> columns={columns} rows={rows} getRowId={(r) => r.id} density="normal" ariaLabel="Cases" />);
    expect(cell()).toHaveClass('py-3');
  });

  it('names the density on the empty-state container too', () => {
    misc.current = { table_density: 'compact' };
    const { container } = render(
      <DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} emptyState={<p>Nothing</p>} ariaLabel="Cases" />,
    );
    expect(container.querySelector('[data-table-empty]')).toHaveAttribute('data-density', 'compact');
  });
});
