/**
 * Settings and the selection method the Demo holds (Round 21, R21-RBS review RBS-A1, SIGNOFF
 * W2): while Demo Mode is on the settings read overlays the Demo-held method. When Demo Mode
 * ends on the same page the page reads the settings again, and a save of another Runbooks
 * setting never sends the selection block, so the Demo method is never stored and no real
 * trial ends.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { settingsMock, putMock, demo } = vi.hoisted(() => ({
  settingsMock: vi.fn(),
  putMock: vi.fn(),
  demo: { active: true, confirmed: true },
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    ...actual,
    api: {
      getSettings: settingsMock,
      putSettings: putMock,
      getModels: ok({ providers: {} }),
      getSettingsSchema: ok({ sections: [] }),
    },
  };
});

// A server that offers Weighted score beside Rules, so the Demo has a second method to hold. This
// release offers Rules alone (SIGNOFF W6); the hold path stays covered for when one passes.
vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  getRunbookSelectionTrialsAffected: vi.fn().mockResolvedValue({
    total: 0, trials: [], hidden: 0, demo: true, available_methods: ['rules', 'scored'],
  }),
  listRunbookLibrary: vi.fn().mockResolvedValue({ runbooks: [], over_guidance_budget: null }),
}));

vi.mock('@/soc/demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/demo')>()),
  useDemo: () => ({
    status: null, active: demo.active, confirmed: demo.confirmed, loading: false, expected: demo.active,
    refresh: async () => null,
  }),
}));

vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const value = {
    hasPermission: () => true,
    authEnabled: true,
    rbacEnabled: true,
    isAuthenticated: true,
    loading: false,
    loadError: false,
    username: 'admin',
    role: 'admin',
    mustChangePassword: false,
    refresh: async () => null,
    logout: async () => undefined,
  };
  return { ...actual, useAuth: () => value, useOptionalAuth: () => value };
});

import { TooltipProvider } from '@/ui/tooltip';
import { RouterProvider } from '@/soc/router';
import Settings from '../Settings';

function prefs(mode: string) {
  return {
    sources: [],
    setup_complete: true,
    polling_enabled: false,
    runbooks: { enabled: true, auto_attach: true, selection: { mode } },
  } as unknown;
}

function tree() {
  return (
    <RouterProvider>
      <TooltipProvider>
        <Settings />
      </TooltipProvider>
    </RouterProvider>
  );
}

/**
 * I58: renders the page and lets it settle inside act: the settings read, the Runbooks section
 * and the lazy rows of How a runbook is chosen all resolve before act returns, so the first read
 * of the rows waits for the state it reads rather than for a one second timer, however slow the
 * page's first render is.
 */
async function renderSettled() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(tree());
  });
  return view as ReturnType<typeof render>;
}

beforeEach(() => {
  window.location.hash = '#/settings?s=runbooks';
  demo.active = true;
  demo.confirmed = true;
  // The Demo holds Weighted score; the stored method is Rules.
  settingsMock.mockReset().mockResolvedValue({ prefs: prefs('scored'), configured: {}, read_only: false });
  putMock.mockReset().mockImplementation(async (patch: Record<string, unknown>) => ({
    prefs: { ...(prefs('rules') as Record<string, unknown>), ...patch }, configured: {}, read_only: false,
  }));
});

afterEach(() => {
  window.location.hash = '';
});

// I43: How a runbook is chosen is a lazy chunk of the Runbooks section. Load it once before the
// file, so a case's one second wait for its rows never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/pages/settings/runbooks-selection');
});

describe('Settings after Demo Mode ends (RBS-A1)', () => {
  it('reads the settings again, and a save of another runbook setting sends no selection', async () => {
    const { rerender } = await renderSettled();
    expect(screen.getByRole('radiogroup', { name: 'How a runbook is chosen' })).toBeInTheDocument();
    expect(settingsMock).toHaveBeenCalledTimes(1);

    // Demo Mode ends on this page; the read now answers the stored method.
    settingsMock.mockResolvedValue({ prefs: prefs('rules'), configured: {}, read_only: false });
    demo.active = false;
    rerender(tree());
    await waitFor(() => expect(settingsMock).toHaveBeenCalledTimes(2));
    const group = await screen.findByRole('radiogroup', { name: 'How a runbook is chosen' });
    await waitFor(() => expect(within(group).getByRole('radio', { name: 'Rules Default' })).toBeChecked());

    fireEvent.click(screen.getByRole('switch', { name: 'Attach the matching runbook' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(putMock).toHaveBeenCalledTimes(1));
    const body = putMock.mock.calls[0][0] as { runbooks: Record<string, unknown> };
    expect(body.runbooks.auto_attach).toBe(false);
    expect(body.runbooks).not.toHaveProperty('selection');
  });

  it('a failed status read is not Demo Mode ending', async () => {
    const { rerender } = await renderSettled();
    expect(screen.getByRole('radiogroup', { name: 'How a runbook is chosen' })).toBeInTheDocument();
    demo.active = false;
    demo.confirmed = false;
    rerender(tree());
    await new Promise((r) => setTimeout(r, 20));
    expect(settingsMock).toHaveBeenCalledTimes(1);
  });
});
