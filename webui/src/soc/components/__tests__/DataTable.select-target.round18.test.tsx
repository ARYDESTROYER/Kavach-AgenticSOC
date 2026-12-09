/**
 * Round 18 (UI/UX item 25): the selection checkboxes' target is the whole leading cell.
 *
 * The 16x16 box was the whole target (it passed WCAG 2.5.8 only through the spacing
 * exception). A click anywhere in the leading cell now toggles the row (or, in the header,
 * every selectable row), the box keeps its look, the row's own click never fires, and a
 * click on the box itself still toggles exactly once.
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DataTable, type DataTableColumn } from '../DataTable';

type Row = { id: string; title: string; locked?: boolean };

const rows: Row[] = [
  { id: 'a', title: 'First case' },
  { id: 'b', title: 'Second case' },
  { id: 'c', title: 'Locked case', locked: true },
];
const columns: DataTableColumn<Row>[] = [{ id: 'title', header: 'Title', cell: (r) => r.title }];

function renderTable(selected: string[] = []) {
  const onSelectedChange = vi.fn();
  const onRowClick = vi.fn();
  render(
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      selectable
      selected={selected}
      onSelectedChange={onSelectedChange}
      isRowSelectable={(r) => !r.locked}
      onRowClick={onRowClick}
    />,
  );
  return { onSelectedChange, onRowClick };
}

/** The leading cell that holds a checkbox. */
const cellOf = (checkbox: HTMLElement) => checkbox.closest('td, th') as HTMLElement;

describe('DataTable: the leading cell is the checkbox target', () => {
  it('toggles a row from anywhere in its leading cell, never opening the row', () => {
    const { onSelectedChange, onRowClick } = renderTable();
    const cell = cellOf(screen.getByRole('checkbox', { name: 'Select row a' }));
    expect(cell).toHaveAttribute('data-select-cell');
    expect(cell).toHaveClass('cursor-pointer');
    fireEvent.click(cell);
    expect(onSelectedChange).toHaveBeenCalledTimes(1);
    expect(onSelectedChange).toHaveBeenCalledWith(['a']);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('a click on the box itself still toggles exactly once', () => {
    const { onSelectedChange, onRowClick } = renderTable();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row b' }));
    expect(onSelectedChange).toHaveBeenCalledTimes(1);
    expect(onSelectedChange).toHaveBeenCalledWith(['b']);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('the header cell selects every selectable row', () => {
    const { onSelectedChange } = renderTable();
    const cell = cellOf(screen.getByRole('checkbox', { name: 'Select all available rows' }));
    expect(cell).toHaveAttribute('data-select-cell');
    fireEvent.click(cell);
    expect(onSelectedChange).toHaveBeenCalledWith(['a', 'b']);
  });

  it('a row that cannot be selected does not toggle from its cell, and shows no pointer', () => {
    const { onSelectedChange } = renderTable();
    const cell = cellOf(screen.getByRole('checkbox', { name: 'Selection unavailable for row c' }));
    expect(cell).not.toHaveClass('cursor-pointer');
    fireEvent.click(cell);
    expect(onSelectedChange).not.toHaveBeenCalled();
  });
});
