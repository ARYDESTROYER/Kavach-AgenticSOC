/**
 * NP-SRC-P7-V1-3 (rulings I65 and SRC-D6): the setup wizard's Add a source flow reads the source
 * list itself when it opens, so its syslog port check counts a source someone else added after
 * the wizard last read its list. The server does not check ports, so this check is the only one.
 * The I65 patch of the wizard's list (each source a save demoted, at its new revision) goes
 * through the wizard's own setter and does not replace the list the flow checks against.
 *
 * The real step, the real wizard flow and the real Add a source steps: the wizard's list reads
 * no sources, and the list read when the flow opens holds a syslog source on TCP port 5515.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({ listSources: vi.fn() }));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const ok = (v: unknown) => vi.fn().mockResolvedValue(v);
  const { SYSLOG } = await import('../../sources/__tests__/preset-fixtures');
  return {
    ...actual,
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: {
      setupStatus: ok({ setup_complete: false, configured: {} }),
      listConnectors: ok({ connectors: [SYSLOG] }),
      listSources: h.listSources,
      sourcesHealth: ok({ sources: [] }),
      deleteSource: ok({ ok: true, sources: [] }),
      upsertSource: vi.fn(),
      updateSecrets: vi.fn(),
      getSettings: ok({ prefs: {} }),
      putSettings: ok({ ok: true }),
      completeSetup: ok({ ok: true }),
      sources: { analyzeSample: vi.fn() },
      auth: { me: ok({ auth_enabled: false, authenticated: true, user: null }), logout: ok({ ok: true }) },
      roles: { get: ok({ roles: [], default_role: 'analyst_tier1', rbac_enabled: false, matrix: {} }) },
      demo: {
        status: ok({ mode: 'off', active: false }),
        enable: ok({ mode: 'seeded', active: true }),
        disable: ok({ mode: 'off', active: false }),
        reset: ok({ mode: 'off', active: false }),
      },
    },
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'signal', undeclared: [] }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), message: vi.fn() },
  Toaster: () => null,
}));

import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const EDGE: SourceInstance = {
  id: 'fw-a',
  source_type: 'syslog',
  display_name: 'Edge firewalls',
  enabled: true,
  is_primary: false,
  ingest_mode: 'push_syslog',
  config: { protocol: 'tcp', port: 5515 },
  configured_secrets: [],
  updated_at: '2026-12-26T09:00:00.000001+00:00',
};

describe('Wizard Data sources step: the Add flow reads the list when it opens (NP-SRC-P7-V1-3)', () => {
  beforeEach(() => {
    h.listSources.mockReset();
    // The wizard's own read finds no sources; someone else adds Edge firewalls afterwards.
    h.listSources.mockResolvedValueOnce({ sources: [] });
    h.listSources.mockResolvedValue({ sources: [EDGE] });
  });

  it('stops a port that a source added after the wizard read its list listens on', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <AuthProvider>
          <DemoProvider>
            <Wizard onComplete={vi.fn()} />
          </DemoProvider>
        </AuthProvider>
      </TooltipProvider>,
    );
    await user.click(await screen.findByRole('button', { name: /Data sources/i }));
    await user.click(await screen.findByRole('button', { name: 'Add your first source' }));
    // The steps are a lazy chunk; a loaded machine can take over a second to import them.
    await user.click(await screen.findByRole('button', { name: /Fortinet FortiGate \(CEF\)/ }, { timeout: 5000 }));
    await screen.findByText('Started from the Fortinet FortiGate (CEF) preset');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Edge firewalls already listens on TCP port 5515. Choose another port.');
    expect(screen.getByLabelText('Port')).toHaveAttribute('aria-invalid', 'true');
    // The wizard's list read, then the flow's own read when it opened.
    expect(h.listSources).toHaveBeenCalledTimes(2);
  });
});
