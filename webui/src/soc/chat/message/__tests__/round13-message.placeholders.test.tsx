/**
 * Round 13 (SPEC-chat §5.1, T20): quiet block placeholders at the height their cards will
 * take, never a dashed box.
 *
 * I57: the placeholders show only while the lazy blocks kit has not loaded, which holds
 * for the first answer with blocks in a file. In round13-message.test.tsx this case relied
 * on running first; with the cases shuffled another case loaded the kit first and the
 * placeholders never showed. A file of its own keeps the kit cold whatever the order.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import type { ChatResponse } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { Message } from '../Message';
import { placeholderBodyHeight } from '../../blocks/placeholder-geometry';
import { parseBlocks } from '../../blocks/schema';
import { assistantItem, response, stubEngine } from './fixtures';

const KPIS = {
  id: 'k1',
  type: 'kpi_group',
  provenance: 'code',
  artifact_kind: 'kpis',
  items: [
    { key: 'open', label: 'Open cases', value: 12, unit: 'count' },
    { key: 'closed', label: 'Closed cases', value: 30, unit: 'count' },
  ],
};

const TABLE = {
  id: 't1',
  type: 'table',
  provenance: 'source',
  artifact_kind: 'table',
  allowed_views: ['table'],
  columns: [{ key: 'h', label: 'Host', type: 'text' }],
  rows: [['web-01'], ['web-02'], ['db-01']],
};

const LINE = {
  id: 'l1',
  type: 'chart',
  kind: 'line',
  provenance: 'code',
  artifact_kind: 'series',
  unit: 'count',
  x: { kind: 'time', values: Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(2026, 9, i + 1)).toISOString()) },
  series: [{ key: 's', label: 'Cases', values: [1, 2, 3, 4, 5, 6] }],
};

describe('block placeholders (T20)', () => {
  it('reserves each card’s height in quiet, motionless boxes, then gives way to the cards', async () => {
    render(
      <TooltipProvider>
        <Message
          latest
          headingId="h-a1"
          engine={stubEngine()}
          item={assistantItem({ response: response({ blocks: [KPIS, TABLE, LINE] as unknown as ChatResponse['blocks'] }) })}
        />
      </TooltipProvider>,
    );
    const loading = screen.getByTestId('blocks-loading');
    expect(loading).toHaveAttribute('aria-hidden', 'true');
    const boxes = Array.from(loading.children) as HTMLElement[];
    expect(boxes.map((box) => box.dataset.blockWidth)).toEqual(['compact', 'compact', 'wide']);
    // Round 20 D8 (e): each placeholder is the real panel frame with its block's own
    // title, and a body box of the height the block will take (placeholder-geometry).
    for (const [box, block] of boxes.map((box, i) => [box, [KPIS, TABLE, LINE][i]] as const)) {
      const frame = box.firstElementChild as HTMLElement;
      expect(frame).toHaveClass('surface-panel', 'rounded-xl');
      expect(frame.className).not.toMatch(/border-dashed|animate-/);
      const body = frame.querySelector('[data-placeholder-body]') as HTMLElement;
      expect(body.style.height).toBe(`${placeholderBodyHeight(parseBlocks([block]).blocks[0], null)}px`);
    }
    expect(boxes[1]).toHaveTextContent('Table');
    // The first import of the lazy blocks kit in this file (about 2 s on a loaded runner).
    await waitFor(() => expect(screen.queryByTestId('blocks-loading')).toBeNull(), { timeout: 8000 });
  });
});
