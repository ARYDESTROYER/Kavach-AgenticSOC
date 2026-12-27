/**
 * Round 21 (UIG2-D19, SPEC 5.12): the Models capability cell is one line of summary labels,
 * "1M context, 128K out", then a "+N" text button whose name and tooltip use the same words.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import { TooltipProvider } from '@/ui/tooltip';
import { ModelsCatalog, capabilitySummary, fmtWindow } from '@/soc/components/ModelsCatalog';
import type { ModelCatalogRow } from '@/soc/pages/Models.api';

const ROW: ModelCatalogRow = {
  id: 'wide-model',
  label: 'Wide model',
  provider: 'anthropic',
  context_window: 1_000_000,
  max_output: 128_000,
  modalities: ['text', 'vision'],
  capabilities: ['tools', 'cache', 'reasoning'],
  input_per_million: 5,
  output_per_million: 25,
  cache_write_per_million: 6.25,
  cache_read_per_million: 0.5,
  batch_multiplier: 0.5,
  base_url: null,
  pricing_source: 'exact',
  assigned_roles: [],
  price_overridden: false,
};

describe('Models capability summary', () => {
  it('a million-token window reads 1M context', () => {
    expect(fmtWindow(1_000_000)).toBe('1M');
    expect(fmtWindow(1_500_000)).toBe('1.5M');
    expect(fmtWindow(2_000_000)).toBe('2M');
    expect(capabilitySummary(ROW)[0]).toEqual({ key: 'ctx', label: '1M context' });
  });

  it('999,500 reads 1M and 999,499 reads 999K', () => {
    expect(fmtWindow(999_500)).toBe('1M');
    expect(fmtWindow(999_499)).toBe('999K');
  });

  it('thousands read whole', () => {
    expect(fmtWindow(128_000)).toBe('128K');
    expect(fmtWindow(200_000)).toBe('200K');
    expect(fmtWindow(16_384)).toBe('16K');
    expect(fmtWindow(512)).toBe('512');
    expect(capabilitySummary(ROW)[1]).toEqual({ key: 'out', label: '128K out' });
  });

  it('two labels then +N on one line', () => {
    render(
      <TooltipProvider>
        <ModelsCatalog rows={[ROW]} />
      </TooltipProvider>,
    );
    const line = screen.getByTestId('capability-summary');
    expect(line).toHaveClass('whitespace-nowrap');
    expect(within(line).getByText('1M context, 128K out')).toBeInTheDocument();
    const rest = capabilitySummary(ROW).slice(2);
    const more = within(line).getByTestId('capability-more');
    expect(more).toHaveTextContent(`+${rest.length}`);
    // No chips in the cell: the badge recipe is gone from it.
    expect(line.querySelector('[class*="rounded-full"]')).toBeNull();
  });

  it('+N names the rest with the summary labels', () => {
    render(
      <TooltipProvider>
        <ModelsCatalog rows={[ROW]} />
      </TooltipProvider>,
    );
    const rest = capabilitySummary(ROW).slice(2).map((c) => c.label);
    expect(rest.length).toBeGreaterThan(0);
    expect(screen.getByTestId('capability-more')).toHaveAccessibleName(
      `+${rest.length} more capabilities: ${rest.join(', ')}`,
    );
    expect(rest.join(' ')).not.toMatch(/ctx/);
  });
});
