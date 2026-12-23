/**
 * DataTable loading contract (Round 21, UIL L1, L2, L9, UIL-D13): a first load draws the
 * table's own rows as static frames, from its displayed columns at the viewer's density,
 * with one ring over them; a later refresh keeps usable rows mounted under the slim bar.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { DataTable, inSentence, type DataTableColumn } from '../DataTable';
import { markRouteStart } from '../PageSkeleton';

interface Row {
  id: string;
  a: string;
  b: string;
}

const columns: DataTableColumn<Row>[] = [
  { id: 'a', header: 'A', cell: (r) => r.a },
  { id: 'b', header: 'B', align: 'right', cell: (r) => r.b },
];

describe('DataTable: standardized loading state', () => {
  it('draws the first load as the table\'s own rows', () => {
    const { container } = render(
      <DataTable<Row>
        columns={columns}
        rows={[]}
        getRowId={(r) => r.id}
        selectable
        onRowClick={() => undefined}
        loading
        loadingRows={3}
        ariaLabel="Test table"
      />,
    );
    const frames = container.querySelectorAll('tbody tr[data-loading-row]');
    expect(frames).toHaveLength(3);
    const first = frames[0] as HTMLElement;
    expect(first).toHaveAttribute('aria-hidden', 'true');
    // The selection cell, one cell a displayed column, the row action cell.
    expect(first.querySelectorAll('td')).toHaveLength(4);
    // A data cell's density padding (compact) and its alignment.
    const cells = first.querySelectorAll('td');
    expect(cells[1]).toHaveClass('px-4', 'py-2', 'text-left');
    expect(cells[2]).toHaveClass('text-right');
    expect(cells[2].querySelector('.ml-auto')).not.toBeNull();
    // Static bars, no pulse.
    expect(container.querySelector('.animate-pulse')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
  });

  it('defaults to six frame rows', () => {
    const { container } = render(
      <DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} loading ariaLabel="Default table" />,
    );
    expect(container.querySelectorAll('tbody tr[data-loading-row]')).toHaveLength(6);
  });

  it('puts one ring over the rows', () => {
    const { container } = render(
      <DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} loading loadingRows={3} ariaLabel="Test table" />,
    );
    expect(screen.getByRole('status', { name: 'Loading test table' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Loading test table' })).not.toBeInTheDocument();
    const ring = screen.getByTestId('data-table-initial-loading');
    expect(ring).toHaveClass('absolute', 'inset-x-0', 'bottom-0', 'pointer-events-none');
    expect(ring.closest('tbody')).toBeNull();
    expect(screen.getAllByTestId('console-loading-glyph')).toHaveLength(1);
    expect(container.querySelector('[data-loading-shape="rows"]')).toBeNull();
    // No description line on a first load.
    expect(screen.queryByText('Preparing the latest records.')).toBeNull();
  });

  it('the ring covers only the frame rows, near their top, on a backing (UIL review X2, X3)', () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.tagName === 'THEAD' ? 40 : 0;
      },
    });
    try {
      render(
        <DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} loading loadingRows={12} ariaLabel="Tall table" />,
      );
      const ring = screen.getByTestId('data-table-initial-loading');
      // Below the header row: the header stays clear and readable.
      expect(ring.style.top).toBe('40px');
      // Near the top of the rows, so a frame taller than the view keeps its ring on screen.
      expect(ring).toHaveClass('items-start', 'pt-10');
      expect(ring).toHaveAttribute('data-loading-layout', 'table');
      // The words sit on a quiet backing, never on a frame bar.
      expect(ring.className).toContain('[&_[data-loading-status]]:bg-card/95');
    } finally {
      if (height) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height);
    }
  });

  it('a frame of one or two rows takes the ring and its words on one line', () => {
    render(<DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} loading loadingRows={1} ariaLabel="Trials" />);
    const ring = screen.getByTestId('data-table-initial-loading');
    expect(ring).toHaveAttribute('data-loading-layout', 'inline');
    expect(ring).not.toHaveClass('items-start');
    expect(screen.getByRole('status', { name: 'Loading trials' })).toBeInTheDocument();
  });

  it('leaves the frame cell empty in an actions column and in a column headed for screen readers only', () => {
    const withActions: DataTableColumn<Row>[] = [
      ...columns,
      { id: 'icon', header: <span className="sr-only">Flag</span>, cell: () => null },
      { id: 'actions', header: 'Actions', cell: () => null },
    ];
    const { container } = render(
      <DataTable<Row>
        columns={withActions}
        rows={[]}
        getRowId={(r) => r.id}
        loading
        loadingRows={3}
        showRowAction={false}
        ariaLabel="Actions table"
      />,
    );
    const cells = (container.querySelector('tbody tr[data-loading-row]') as HTMLElement).querySelectorAll('td');
    expect(cells).toHaveLength(4);
    expect(cells[0].querySelector('.bg-muted\\/75')).not.toBeNull();
    expect(cells[1].querySelector('.bg-muted\\/75')).not.toBeNull();
    expect(cells[2].querySelector('.bg-muted\\/75')).toBeNull();
    expect(cells[3].querySelector('.bg-muted\\/75')).toBeNull();
  });

  it('with loadingPage the ring takes turns with the page\'s other regions', () => {
    markRouteStart('sources', 'datatable-turn');
    render(
      <>
        <DataTable<Row>
          columns={columns}
          rows={[]}
          getRowId={(r) => r.id}
          loading
          loadingPage="sources"
          ariaLabel="First table"
        />
        <DataTable<Row>
          columns={columns}
          rows={[]}
          getRowId={(r) => r.id}
          loading
          loadingPage="sources"
          loadingPrimary
          ariaLabel="Main table"
        />
      </>,
    );
    // One ring, on the primary table.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Loading main table' })).toBeInTheDocument();
    const rings = screen.getAllByTestId('data-table-initial-loading');
    expect(rings.map((el) => el.getAttribute('data-loading-presence'))).toEqual(['frame', 'ring']);
  });

  it('keeps existing rows visible and shows only the non-blocking refresh bar', () => {
    render(
      <DataTable<Row>
        columns={columns}
        rows={[{ id: '1', a: 'Alpha', b: 'Bravo' }]}
        getRowId={(r) => r.id}
        loading
        ariaLabel="Refresh table"
      />,
    );

    expect(screen.getByText('Alpha')).toBeVisible();
    expect(screen.getByText('Bravo')).toBeVisible();
    expect(screen.queryByTestId('data-table-initial-loading')).not.toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Loading refresh table' }),
    ).toBeVisible();
  });

  it('rows that replace the frame land with loading-land', () => {
    const { container, rerender } = render(
      <DataTable<Row> columns={columns} rows={[]} getRowId={(r) => r.id} loading ariaLabel="Land table" />,
    );
    expect(container.querySelector('tbody')).not.toHaveClass('loading-land');
    rerender(
      <DataTable<Row>
        columns={columns}
        rows={[{ id: '1', a: 'Alpha', b: 'Bravo' }]}
        getRowId={(r) => r.id}
        ariaLabel="Land table"
      />,
    );
    expect(container.querySelector('tbody')).toHaveClass('loading-land');
    // A table that never drew frames does not fade in.
    const plain = render(
      <DataTable<Row> columns={columns} rows={[{ id: '1', a: 'A', b: 'B' }]} getRowId={(r) => r.id} ariaLabel="Plain" />,
    );
    expect(plain.container.querySelector('tbody')).not.toHaveClass('loading-land');
  });

  it('lets pager controls wrap within a narrow table card instead of being clipped', () => {
    render(
      <DataTable<Row>
        columns={columns}
        rows={[{ id: '1', a: 'Alpha', b: 'Bravo' }]}
        getRowId={(r) => r.id}
        page={1}
        pageSize={10}
        total={25}
        onPageChange={() => {}}
        onPageSizeChange={() => {}}
        ariaLabel="Paged table"
      />,
    );

    const pageLabel = screen.getByText('Page 1 of 3');
    expect(pageLabel.parentElement).toHaveClass('flex-wrap', 'w-full');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Last page' })).toBeInTheDocument();
  });

  it('excludes read-only rows from row and select-all mutations with an exposed reason', () => {
    const onSelectedChange = vi.fn();
    render(
      <DataTable<Row>
        columns={columns}
        rows={[
          { id: 'live', a: 'Live', b: 'row' },
          { id: 'demo', a: 'Demo', b: 'row' },
        ]}
        getRowId={(r) => r.id}
        selectable
        selected={[]}
        onSelectedChange={onSelectedChange}
        isRowSelectable={(row) => row.id !== 'demo'}
        getRowSelectionDisabledReason={(row) =>
          row.id === 'demo' ? 'Managed by Demo Mode' : undefined
        }
        ariaLabel="Mixed table"
      />,
    );

    expect(screen.getByLabelText('Managed by Demo Mode: demo')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Select all available rows'));
    expect(onSelectedChange).toHaveBeenCalledWith(['live']);
  });
});

describe('inSentence (Round 19 UIX (m), signed off at INT)', () => {
  it('lower-cases a label read inside a sentence, keeping a leading acronym', () => {
    expect(inSentence('Cases')).toBe('cases');
    expect(inSentence('Your sessions')).toBe('your sessions');
    expect(inSentence('RBAC roles')).toBe('RBAC roles');
    expect(inSentence('LLM model catalog')).toBe('LLM model catalog');
    expect(inSentence('MITRE ATT&CK technique coverage by tactic')).toBe('MITRE ATT&CK technique coverage by tactic');
    // One capital alone is a word, not an acronym.
    expect(inSentence('T')).toBe('t');
  });
});
