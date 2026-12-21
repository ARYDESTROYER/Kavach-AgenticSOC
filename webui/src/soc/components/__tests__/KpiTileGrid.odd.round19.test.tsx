/**
 * Round 19 (UIX SPEC 5.15, sweep 15): on a phone's two columns a panel strip's odd last
 * tile spans both columns, so the Cases strip (seven tiles) ends with "Low" across the
 * row instead of beside an empty cell. A one-tile strip (one column) never gets the span.
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import { KpiTile, KpiTileGrid, ODD_LAST_TILE_SPANS } from '../KpiTile';

function strip(count: number) {
  return render(
    <KpiTileGrid surface="panel" count={count} data-testid="grid">
      {Array.from({ length: count }, (_, i) => (
        <KpiTile key={i} label={`Tile ${i + 1}`} value={i} />
      ))}
    </KpiTileGrid>,
  );
}

describe('KpiTileGrid odd last tile', () => {
  it('is the phone-only span on the last odd child', () => {
    expect(ODD_LAST_TILE_SPANS).toBe('max-md:[&>*:last-child:nth-child(odd)]:col-span-2');
  });

  it.each([3, 5, 7])('a %i-tile panel strip carries the span', (count) => {
    const { getByTestId } = strip(count);
    expect(getByTestId('grid').className).toContain(ODD_LAST_TILE_SPANS);
  });

  it('even strips carry it too (it never matches an even last child)', () => {
    const { getByTestId } = strip(6);
    expect(getByTestId('grid').className).toContain(ODD_LAST_TILE_SPANS);
  });

  it('a one-tile strip has one column and no span', () => {
    const { getByTestId } = strip(1);
    expect(getByTestId('grid').className).not.toContain('col-span-2');
  });

  it('a card grid (not a strip) never gets the span', () => {
    const { getByTestId } = render(
      <KpiTileGrid count={3} data-testid="grid">
        <KpiTile label="A" value={1} />
        <KpiTile label="B" value={2} />
        <KpiTile label="C" value={3} />
      </KpiTileGrid>,
    );
    expect(getByTestId('grid').className).not.toContain('col-span-2');
  });
});
