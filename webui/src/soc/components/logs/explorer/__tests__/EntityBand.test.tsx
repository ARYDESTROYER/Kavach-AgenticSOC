/**
 * Round 19 (EVT review R16): the entity band never shows the previous run's first and last
 * seen while the chart of a new run reads.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/auth', () => ({ useAuth: () => ({ hasPermission: () => false }) }));

import { TooltipProvider } from '@/ui/tooltip';

import { EntityBand } from '../EntityBand';

const ENTITY = { kind: 'ip', value: '192.0.2.150', role: 'any', start: 0, end: 15 };

function show(pending: boolean) {
  return render(
    <TooltipProvider>
      <EntityBand entity={ENTITY} firstMs={null} lastMs={null} pending={pending} matched={null} onRemove={vi.fn()} />
    </TooltipProvider>,
  );
}

describe('EntityBand', () => {
  it('says it is finding first and last seen while the chart reads, never "Not seen"', () => {
    show(true);
    expect(screen.getByTestId('logs-entity-band')).toHaveTextContent('Finding when it was first and last seen');
    expect(screen.getByTestId('logs-entity-band')).not.toHaveTextContent('Not seen in this range');
  });

  it('says not seen once the chart of this run found nothing', () => {
    show(false);
    expect(screen.getByTestId('logs-entity-band')).toHaveTextContent('Not seen in this range');
  });
});
