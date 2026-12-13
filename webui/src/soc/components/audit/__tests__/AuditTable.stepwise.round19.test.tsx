/**
 * The audit table mounts a long set in steps (Round 19 UIX review, the Audit at-scale
 * budgets): the first rows in the commit that shows the page, the rest a step per frame,
 * so a 500-row page is never one long task. A Load more page (a small addition) mounts at
 * once, so a J past the last row lands on a row that exists.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/ui/tooltip';

import { AUDIT_ROW_STEP, AuditTable } from '../AuditTable';
import { buildListItems } from '../audit-model';
import { rec } from './audit-fixtures';

const records = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => rec({ record_id: `mem:${from + i}`, event_label: `Event ${from + i}` }));

function table(items: ReturnType<typeof buildListItems>) {
  return (
    <TooltipProvider>
      <AuditTable
        items={items}
        layout="wide"
        zone="utc"
        onZoneChange={vi.fn()}
        order="desc"
        onOrderChange={vi.fn()}
        selectedId={null}
        onOpen={vi.fn()}
        onToggleGroup={vi.fn()}
        hasMore={false}
        canLoadMore={false}
        onLoadMore={vi.fn().mockResolvedValue(false)}
        canOpenCase
        registerRow={vi.fn()}
      />
    </TooltipProvider>
  );
}

const bodyRows = () => document.querySelectorAll('tbody tr').length;

describe('AuditTable mounts a long set in steps', () => {
  it('shows the first step at once and the whole set a few frames later', async () => {
    render(table(buildListItems(records(320), 'all', {}, new Set())));
    expect(bodyRows()).toBe(AUDIT_ROW_STEP);
    await waitFor(() => expect(bodyRows()).toBe(320));
    expect(screen.getByText('Event 319')).toBeInTheDocument();
  });

  it('mounts a short page and a Load more page at once', async () => {
    const first = buildListItems(records(50), 'all', {}, new Set());
    const { rerender } = render(table(first));
    expect(bodyRows()).toBe(50);
    rerender(table(buildListItems([...records(50), ...records(50, 50)], 'all', {}, new Set())));
    expect(bodyRows()).toBe(100);
  });
});
