/**
 * Round 19 INT (EVR X5): Models opens the tab its route names. Settings' Event routing
 * group sends `navigate('models', { tab: 'cost' })`, so Cost & budget opens; any other word
 * opens Catalog, and a new route request wins over the tab the person picked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  // The first-load frame already draws the route's tab, selected, so a wait on the tab alone
  // ends before the catalogue answers. Each case waits for what only the loaded page draws.
  it('opens Cost & budget when the route names cost', async () => {
    renderPage('cost');
    expect(await screen.findByTestId('budget-card')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cost & budget' })).toHaveAttribute('aria-selected', 'true');
  });

  it('the first-load frame is the tab the route names (Round 21, UIL L2)', () => {
    catalogMock.mockReset().mockImplementation(() => new Promise(() => {}));
    providersMock.mockReset().mockImplementation(() => new Promise(() => {}));
    const view = renderPage('cost');
    expect(screen.getByRole('tab', { name: 'Cost & budget' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Catalog' })).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Loading cost and budget' })).toBeInTheDocument();
    // The catalogue's strip frame belongs to the Catalog tab only.
    expect(screen.queryByRole('status', { name: 'Loading the model catalogue' })).toBeNull();
    expect(view.container.querySelector('[data-kpi-loading]')).toBeNull();
    view.unmount();

    const catalog = renderPage();
    expect(screen.getByRole('tab', { name: 'Catalog' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status', { name: 'Loading the model catalogue' })).toBeInTheDocument();
    expect(catalog.container.querySelectorAll('[data-kpi-loading]').length).toBeGreaterThan(0);
  });

  it('opens Catalog by default, and a new route request wins over the picked tab', async () => {
    const user = userEvent.setup();
    const view = renderPage();
    // The frame's other tabs are disabled, so the pick needs the loaded tab list.
    expect(await screen.findByTestId('models-summary')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Catalog' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Providers' }));
    expect(screen.getByRole('tab', { name: 'Providers' })).toHaveAttribute('aria-selected', 'true');
    view.rerender(
      <TooltipProvider>
        <Models tab="cost" />
      </TooltipProvider>,
    );
    expect(screen.getByRole('tab', { name: 'Cost & budget' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a reload with providers on screen shows the slim bar on the Providers tab, a first load does not, and the refresh glyph turns only after a press (Round 21, UIL 7.7)', async () => {
    const LISTING = { providers: [{ name: 'openai_compatible', configured: true, models: [], supports_base_url: true }] };
    providersMock.mockReset().mockResolvedValue(LISTING);
    renderPage('providers');
    expect(screen.queryByRole('progressbar', { name: 'Loading providers' })).toBeNull();
    await screen.findByTestId('providers-panel');

    let resolveSecond: (v: unknown) => void = () => {};
    providersMock.mockImplementationOnce(() => new Promise((res) => { resolveSecond = res; }));
    const refresh = screen.getByRole('button', { name: 'Refresh models' });
    fireEvent.click(refresh);
    expect(await screen.findByRole('progressbar', { name: 'Loading providers' })).toBeInTheDocument();
    await waitFor(() => expect(refresh).toHaveAttribute('data-refresh-spinning'));
    resolveSecond(LISTING);
    await waitFor(() => expect(screen.queryByRole('progressbar', { name: 'Loading providers' })).toBeNull());
  });
});
