/**
 * Round 19 INT (SRC 4, EVT 6): the source page opens an event through the one event sheet,
 * `EventSheet`; the Round 18 `LogEventSheet` re-export is gone.
 */
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sheet: vi.fn() }));
vi.mock('@/soc/components/logs/EventSheet', () => {
  function EventSheet(props: { eventRef: { id: string } | null; onOpenChange: (open: boolean) => void }) {
    h.sheet(props);
    return <div data-testid="event-sheet">{props.eventRef?.id}</div>;
  }
  return { EventSheet, default: EventSheet };
});

import { SourceEventSheet } from '../page/openEvent';

// I57: each case counts the sheet's renders from none, whichever case ran before it.
beforeEach(() => {
  h.sheet.mockClear();
});

describe('SourceEventSheet', () => {
  it('renders nothing while no event is open', () => {
    const { container } = render(<SourceEventSheet eventRef={null} onOpenChange={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
    expect(h.sheet).not.toHaveBeenCalled();
  });

  it('opens the event in the one event sheet', async () => {
    const onOpenChange = vi.fn();
    const ref = { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-events-2026.12.07' };
    render(<SourceEventSheet eventRef={ref} onOpenChange={onOpenChange} />);
    expect(await screen.findByTestId('event-sheet')).toHaveTextContent('demo-es-0007');
    expect(h.sheet).toHaveBeenLastCalledWith(expect.objectContaining({ eventRef: ref, onOpenChange }));
  });
});
