/** The KPI strip's first load (Round 21, UIL L5, UIL-D9): busy, and one quiet status line. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { KpiStrip } from '../KpiStrip';
import { KpiTile } from '../KpiTile';

describe('KpiStrip loading', () => {
  it('a loading strip is busy and says Loading figures once, inside the reveal', () => {
    render(
      <KpiStrip label="Case summary" loading>
        <KpiTile label="Open" loading />
        <KpiTile label="Critical" loading />
      </KpiStrip>,
    );
    const strip = screen.getByRole('group', { name: 'Case summary' });
    expect(strip).toHaveAttribute('aria-busy', 'true');
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent('Loading figures');
    expect(statuses[0]).toHaveClass('sr-only', 'loading-reveal');
    expect(statuses[0]).toHaveAttribute('data-loading-status', '');
    // No tile says Loading.
    expect(screen.getAllByText(/Loading/)).toHaveLength(1);
  });

  it('a loaded strip is not busy and says nothing', () => {
    render(
      <KpiStrip label="Case summary">
        <KpiTile label="Open" value="3" />
      </KpiStrip>,
    );
    expect(screen.getByRole('group', { name: 'Case summary' })).not.toHaveAttribute('aria-busy');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
