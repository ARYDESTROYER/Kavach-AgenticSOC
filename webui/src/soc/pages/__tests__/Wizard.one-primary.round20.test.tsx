/**
 * Round 20 (REL): every setup step shows one filled primary action.
 *
 * The documentation captures showed two at once: the footer's filled Skip for now beside
 * the stepped source flow's own Test connection (or Continue with warnings, or Save
 * source). On Data sources the step's own action is the flow's (or, with no source yet,
 * Add your first source), so the footer's forward button and the list's Add source are
 * secondary there. Every other step keeps the footer's forward button as its one primary.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { listConnectorsMock, listSourcesMock, demoStatusMock, authMeMock, rolesGetMock } = vi.hoisted(() => ({
  listConnectorsMock: vi.fn(),
  listSourcesMock: vi.fn(),
  demoStatusMock: vi.fn(),
  authMeMock: vi.fn(),
  rolesGetMock: vi.fn(),
}));

vi.mock('@/lib/api', () => {
  const ok = (v: unknown) => vi.fn().mockResolvedValue(v);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {},
    api: {
      setupStatus: ok({ setup_complete: false, configured: {} }),
      listConnectors: listConnectorsMock,
      listSources: listSourcesMock,
      deleteSource: ok({ ok: true, sources: [] }),
      upsertSource: ok({ ok: true, sources: [] }),
      getSettings: ok({ prefs: {} }),
      putSettings: ok({ ok: true }),
      completeSetup: ok({ ok: true }),
      auth: { me: authMeMock, logout: ok({ ok: true }) },
      roles: { get: rolesGetMock },
      demo: {
        status: demoStatusMock,
        enable: ok({ mode: 'seeded', active: true }),
        disable: ok({ mode: 'off', active: false }),
        reset: ok({ mode: 'off', active: false }),
      },
    },
  };
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));

// The stepped flow's Connect step: its own filled primary, drawn with the real Button.
vi.mock('@/soc/sources/add/WizardSourceFlow', async () => {
  const { Button } = await import('@/ui/button');
  return {
    WizardSourceFlow: () => (
      <div data-testid="source-flow-stub">
        <Button type="button">Test connection</Button>
      </div>
    ),
  };
});

import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const CONNECTORS = [
  { source_type: 'elasticsearch', display_name: 'Elasticsearch', category: 'siem', ingest_modes: ['pull'], fields: [] },
];

const SAVED = {
  id: 'es-1',
  source_type: 'elasticsearch',
  display_name: 'Production SIEM',
  enabled: true,
  is_primary: true,
  ingest_mode: 'pull',
  config: {},
  configured_secrets: ['api_key'],
};

/** Enabled buttons drawn with the filled primary variant (the `bg-primary` fill). */
function filledPrimaries(): string[] {
  return screen
    .getAllByRole('button')
    .filter((button) => !(button as HTMLButtonElement).disabled)
    .filter((button) => button.className.split(/\s+/).includes('bg-primary'))
    .map((button) => (button.textContent ?? '').replace(/\s+/g, ' ').trim());
}

function renderWizard() {
  return render(
    <TooltipProvider>
      <AuthProvider>
        <DemoProvider>
          <Wizard onComplete={vi.fn()} />
        </DemoProvider>
      </AuthProvider>
    </TooltipProvider>,
  );
}

async function openStep(name: RegExp, heading: RegExp) {
  const user = userEvent.setup();
  renderWizard();
  await user.click(await screen.findByRole('button', { name }));
  await screen.findByRole('heading', { level: 1, name: heading });
  return { user };
}

// I35: the Wizard's later stages are a lazy chunk. Load it once before the file, so a case's first
// render never waits on a cold chunk that finishes loading after the case has ended, outside act.
beforeAll(async () => {
  await import('@/soc/pages/wizard/RuntimeReviewSteps');
});

describe('Wizard: one filled primary action per step (Round 20 REL)', () => {
  beforeEach(() => {
    listConnectorsMock.mockReset().mockResolvedValue({ connectors: CONNECTORS });
    listSourcesMock.mockReset().mockResolvedValue({ sources: [] });
    demoStatusMock.mockReset().mockResolvedValue({ mode: 'off', active: false });
    authMeMock.mockReset().mockResolvedValue({ auth_enabled: false, authenticated: true, user: null });
    rolesGetMock
      .mockReset()
      .mockResolvedValue({ roles: [], default_role: 'analyst_tier1', rbac_enabled: false, matrix: {} });
  });

  it('keeps the footer secondary while the source flow shows its own primary', async () => {
    const { user } = await openStep(/Data sources/i, /Connect the systems you already use/i);
    await user.click(await screen.findByRole('button', { name: /Add your first source/ }));
    await screen.findByTestId('source-flow-stub');
    await waitFor(() => expect(filledPrimaries()).toEqual(['Test connection']));
    expect(screen.getByRole('button', { name: /Skip for now/ }).className.split(/\s+/)).not.toContain('bg-primary');
  });

  it('makes Add your first source the one primary of an empty Data sources step', async () => {
    await openStep(/Data sources/i, /Connect the systems you already use/i);
    await screen.findByRole('button', { name: /Add your first source/ });
    await waitFor(() => expect(filledPrimaries()).toEqual(['Add your first source']));
  });

  it('makes the footer Continue the one primary once a source is saved', async () => {
    listSourcesMock.mockResolvedValue({ sources: [SAVED] });
    await openStep(/Data sources/i, /Connect the systems you already use/i);
    await screen.findByText('Production SIEM');
    await waitFor(() => expect(filledPrimaries()).toEqual(['Continue']));
  });

  it('keeps the footer forward button as the one primary of the other steps', async () => {
    const user = userEvent.setup();
    renderWizard();
    await screen.findByRole('button', { name: /Data sources/i });
    await waitFor(() => expect(filledPrimaries()).toEqual(['Continue']));
    await user.click(screen.getByRole('button', { name: /AI runtime/i }));
    await waitFor(() => expect(filledPrimaries()).toEqual(['Skip for now']));
    await user.click(screen.getByRole('button', { name: /Review/i }));
    await waitFor(() => expect(filledPrimaries()).toEqual(['Launch Agentic SOC']));
  });
});
