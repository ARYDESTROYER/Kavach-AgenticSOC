/**
 * The source strip (Round 21 UIG2-D15, D16): names whole (no 12rem cap; a chip is still bounded
 * by the strip), a name with markup rendered as text (#9), and Queries sent on the muted code
 * surface without a border or card fill.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LogExploreSourceStatus } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { SourceStrip } from '../SourceStrip';

const status = (over: Partial<LogExploreSourceStatus> = {}): LogExploreSourceStatus => ({
  source_id: 'src-1',
  source_name: 'Splunk Enterprise Security (HEC)',
  ok: true,
  mode: 'native',
  total: { count: 12, relation: 'eq' },
  returned: 12,
  kql: 'event.outcome:"failure"',
  ...over,
});

function show(sources: LogExploreSourceStatus[]) {
  return render(
    <TooltipProvider>
      <SourceStrip sources={sources} running={false} sourceTypes={{}} onRetry={vi.fn()} />
    </TooltipProvider>,
  );
}

describe('SourceStrip (UIG2)', () => {
  it('names are whole, without a 12rem cap', () => {
    show([status()]);
    const name = screen.getByText('Splunk Enterprise Security (HEC)');
    expect(name.className).not.toContain('max-w-[12rem]');
    expect(name).toHaveClass('truncate');
    expect(name).toHaveAttribute('title', 'Splunk Enterprise Security (HEC)');
  });

  it('a name holding <b> renders as text', () => {
    const { container } = show([status({ source_name: '<b>bold</b> source' })]);
    expect(screen.getByText('<b>bold</b> source')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('Queries sent has no border or card fill', () => {
    show([status()]);
    fireEvent.click(screen.getByRole('button', { name: /Queries sent/ }));
    const list = screen.getByTestId('logs-queries-sent');
    expect(list.className).not.toMatch(/\bborder\b/);
    expect(list.className).not.toContain('bg-card');
    expect(list).toHaveClass('bg-muted/40');
  });
});
