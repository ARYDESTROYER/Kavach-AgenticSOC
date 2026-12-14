/**
 * Round 19 INT (EVR X5): Models opens the tab its route names. Settings' Event routing
 * group sends `navigate('models', { tab: 'cost' })`, so Cost & budget opens; any other word
 * opens Catalog, and a new route request wins over the tab the person picked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { catalogMock, providersMock } = vi.hoisted(() => ({ catalogMock: vi.fn(), providersMock: vi.fn() }));

vi.mock('../Models.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../Models.api')>();
  return { ...actual, modelsApi: { ...actual.modelsApi, catalog: catalogMock, providers: providersMock } };
});
vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ username: 'tester', authEnabled: false, hasPermission: () => true }),
}));
vi.mock('@/soc/components/Can', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/components/Can')>();
  return { ...actual, ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>, useCan: () => true };
});
// The Cost & budget tab's two panels read their own endpoints; this suite checks which tab opens.
vi.mock('@/soc/components/BudgetCard', () => ({ BudgetCard: () => <div data-testid="budget-card" /> }));

import type * as React from 'react';
import { TooltipProvider } from '@/ui/tooltip';
import Models, { modelsTab } from '../Models';

function renderPage(tab?: string) {
  return render(
    <TooltipProvider>
      <Models tab={tab} />
    </TooltipProvider>,
  );
}

describe('Models: the route tab', () => {
  beforeEach(() => {
    catalogMock.mockReset().mockResolvedValue({ models: [], providers: {}, configured: {}, overrides: {} });
    providersMock.mockReset().mockResolvedValue({ providers: [] });
  });

  it('maps a route word to a tab', () => {
    expect(modelsTab('cost')).toBe('cost');
    expect(modelsTab('providers')).toBe('providers');
    expect(modelsTab(undefined)).toBe('catalog');
    expect(modelsTab('anything')).toBe('catalog');
  });

  it('opens Cost & budget when the route names cost', async () => {
    renderPage('cost');
    expect(await screen.findByRole('tab', { name: 'Cost & budget' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('budget-card')).toBeInTheDocument();
  });

  it('opens Catalog by default, and a new route request wins over the picked tab', async () => {
    const user = userEvent.setup();
    const view = renderPage();
    expect(await screen.findByRole('tab', { name: 'Catalog' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Providers' }));
    expect(screen.getByRole('tab', { name: 'Providers' })).toHaveAttribute('aria-selected', 'true');
    view.rerender(
      <TooltipProvider>
        <Models tab="cost" />
      </TooltipProvider>,
    );
    expect(screen.getByRole('tab', { name: 'Cost & budget' })).toHaveAttribute('aria-selected', 'true');
  });
});
