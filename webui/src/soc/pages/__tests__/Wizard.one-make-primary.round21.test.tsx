/**
 * Ruling I89 (NP-SRC-P9-V2-1): the setup wizard's Data sources step runs one Make primary at a
 * time. While one runs, every row's Make primary is disabled, as every row's Edit already is, and
 * the saving row's Remove waits until it settles. Before, the flag named only the row that saved,
 * so Make primary on a second row moved it: the first row's Make primary and Remove came back
 * while its save was in flight, a click on its Make primary sent a second save on the revision
 * the first save was replacing, and that save was refused with the notice that blames someone
 * else. NP-SRC-P10-V1-1: the wizard, not the step, holds the flag, so a step left and opened
 * again while the save runs still knows it. NP-SRC-P11-V1-1: closing or finishing the wizard
 * unmounts it and the flag with it, so Close, Apply changes and Launch wait while one saves.
 * NP-SRC-P12-V1-1: so does the finish error's Try again, which finishes the wizard too.
 * NP-SRC-P13-V1-1: the other order, a Make primary clicked while Try again completes setup,
 * waits too, so no Make primary starts while the wizard finishes.
 *
 * The step against a mock server that keeps the revision check (`expected_updated_at`), as
 * `POST /api/sources` does, demotes the primary as it does, and holds each save until the test
 * lets it go.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';

import type { SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({
  listSources: vi.fn(),
  upsertSource: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const ok = (v: unknown) => vi.fn().mockResolvedValue(v);
  return {
    ...actual,
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: {
      setupStatus: ok({ setup_complete: false, configured: {} }),
      listConnectors: ok({
        connectors: [{ source_type: 'elasticsearch', display_name: 'Elasticsearch', category: 'siem', ingest_modes: ['pull'], fields: [] }],
      }),
      listSources: h.listSources,
      deleteSource: ok({ ok: true, sources: [] }),
      upsertSource: h.upsertSource,
      getSettings: ok({ prefs: {} }),
      putSettings: ok({ ok: true }),
      completeSetup: ok({ ok: true }),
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

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));

vi.mock('@/soc/sources/add/WizardSourceFlow', () => ({
  WizardSourceFlow: () => <div data-testid="source-editor-stub" />,
}));

import { ApiError, api } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const LAKE: SourceInstance = {
  id: 'es-2',
  source_type: 'elasticsearch',
  display_name: 'Lake search',
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  config: {},
  configured_secrets: [],
  updated_at: '2026-12-25T09:00:00.000002+00:00',
};
const QUIET: SourceInstance = { ...LAKE, id: 'es-3', display_name: 'Quiet search', updated_at: '2026-12-25T09:00:00.000003+00:00' };

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';

/**
 * The server: each upsert waits until the test releases it, then keeps the revision check and
 * demotes the other sources as `POST /api/sources` does; the list reads what it stores.
 */
function heldServer() {
  const stored = new Map<string, SourceInstance>([
    [LAKE.id, { ...LAKE }],
    [QUIET.id, { ...QUIET }],
  ]);
  let n = 0;
  const bodies: Record<string, unknown>[] = [];
  const held: Array<() => void> = [];
  const refused: string[] = [];
  h.upsertSource.mockImplementation(async (body: Record<string, unknown>) => {
    bodies.push(body);
    await new Promise<void>((resolve) => held.push(resolve));
    const id = body.id as string;
    const current = stored.get(id);
    if (!current) throw new Error('this server only updates its own sources');
    if (body.expected_updated_at !== undefined && body.expected_updated_at !== current.updated_at) {
      refused.push(id);
      throw new ApiError(409, CHANGED, { detail: { code: 'source_changed', message: CHANGED, updated_at: current.updated_at, removed: false } });
    }
    n += 1;
    const stamp = `2026-12-25T10:00:0${n}.000001+00:00`;
    if (body.is_primary) {
      for (const [otherId, other] of stored) {
        if (otherId !== id && other.is_primary) stored.set(otherId, { ...other, is_primary: false, updated_at: stamp });
      }
    }
    stored.set(id, { ...current, is_primary: body.is_primary as boolean, updated_at: stamp });
    return { ok: true, sources: [...stored.values()].map((s) => ({ ...s })) };
  });
  h.listSources.mockImplementation(async () => ({ sources: [...stored.values()].map((s) => ({ ...s })) }));
  return {
    bodies,
    refused,
    stored: (id: string) => stored.get(id) as SourceInstance,
    held: () => held.length,
    /** Lets the oldest held save go and waits for what follows it to settle. */
    async release() {
      const next = held.shift();
      if (!next) throw new Error('no save is held');
      await act(async () => {
        next();
      });
    },
  };
}

async function openDataSources(props: { onComplete?: () => void; onExit?: () => void } = {}) {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <AuthProvider>
        <DemoProvider>
          <Wizard onComplete={props.onComplete ?? vi.fn()} onExit={props.onExit} />
        </DemoProvider>
      </AuthProvider>
    </TooltipProvider>,
  );
  await user.click(await screen.findByRole('button', { name: /Data sources/i }));
  await screen.findByRole('heading', { level: 1, name: /Connect the systems you already use/i });
  return { user };
}

/** The list row that holds a source's name. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest<HTMLElement>('.py-5');
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

const makePrimary = (name: string) => within(rowOf(name)).getByRole('button', { name: 'Make primary' });
const removeOf = (name: string) => within(rowOf(name)).getByRole('button', { name: 'Remove' });

describe('Wizard Data sources step: one Make primary at a time (I89)', () => {
  beforeEach(() => {
    h.listSources.mockReset();
    h.upsertSource.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.warning).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it("disables every row's Make primary while one runs, and a click on another row sends nothing", async () => {
    const server = heldServer();
    const { user } = await openDataSources();
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    expect(makePrimary('Lake search')).toBeDisabled();
    expect(makePrimary('Quiet search')).toBeDisabled();

    // A click on the other row's Make primary sends nothing while the first runs.
    await user.click(makePrimary('Quiet search'));
    expect(server.bodies).toHaveLength(1);

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    // Once it settles the other row can be made primary, built on the list read after it.
    await waitFor(() => expect(makePrimary('Quiet search')).toBeEnabled());
    await user.click(makePrimary('Quiet search'));
    await waitFor(() => expect(server.held()).toBe(1));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, expected_updated_at: QUIET.updated_at });
    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet search is now the primary source'));
    expect(server.refused).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3').is_primary).toBe(true);
    expect(server.stored('es-2').is_primary).toBe(false);
  });

  it("keeps the first row's Make primary disabled while it saves, so its save is never sent twice", async () => {
    const server = heldServer();
    const { user } = await openDataSources();
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    // The verifier's case: Make primary tried on a second row while the first saves. Before,
    // the flag moved to the second row and the first row's button came back.
    await user.click(makePrimary('Quiet search'));
    expect(makePrimary('Lake search')).toBeDisabled();
    await user.click(makePrimary('Lake search'));
    expect(server.bodies.map((b) => b.id)).toEqual(['es-2']);

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    expect(server.refused).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps the saving row's Remove waiting until its Make primary settles, though another row's was tried", async () => {
    const server = heldServer();
    const { user } = await openDataSources();
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    // Before, Make primary on the second row moved the flag there and lifted this guard.
    await user.click(makePrimary('Quiet search'));
    expect(removeOf('Lake search')).toHaveAttribute('aria-disabled', 'true');
    await user.click(removeOf('Lake search'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(removeOf('Lake search')).not.toHaveAttribute('aria-disabled'));
  });

  it('keeps every Make primary disabled on a step left and opened again while the save runs (NP-SRC-P10-V1-1)', async () => {
    const server = heldServer();
    const { user } = await openDataSources();
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    // Leave the step and come back while the save is held. Before, the step held the flag
    // itself, so the step opened again with every Make primary on and Remove not waiting.
    await user.click(screen.getByRole('button', { name: /Back/ }));
    await user.click(await screen.findByRole('button', { name: /Data sources/i }));
    await screen.findByText('Quiet search');
    expect(makePrimary('Lake search')).toBeDisabled();
    expect(makePrimary('Quiet search')).toBeDisabled();
    expect(removeOf('Lake search')).toHaveAttribute('aria-disabled', 'true');
    await user.click(makePrimary('Lake search'));
    expect(server.bodies.map((b) => b.id)).toEqual(['es-2']);

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(makePrimary('Quiet search')).toBeEnabled());
    expect(removeOf('Lake search')).not.toHaveAttribute('aria-disabled');
    expect(server.refused).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('keeps a re-run wizard open while a Make primary saves: Close and Apply changes wait (NP-SRC-P11-V1-1)', async () => {
    const server = heldServer();
    const onExit = vi.fn();
    const onComplete = vi.fn();
    const { user } = await openDataSources({ onExit, onComplete });
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    // Before, Close and the last step's Apply changes stayed on: either one unmounted the
    // wizard and its flag, so a wizard opened again let a second save go on the old revision.
    expect(screen.getByRole('button', { name: /Close/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Close/ }));
    await user.click(screen.getByRole('button', { name: /Review & launch/ }));
    expect(await screen.findByRole('button', { name: /Apply changes/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Apply changes/ }));
    expect(onExit).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Apply changes/ })).toBeEnabled());
    expect(screen.getByRole('button', { name: /Close/ })).toBeEnabled();
    expect(server.bodies.map((b) => b.id)).toEqual(['es-2']);
    expect(server.refused).toEqual([]);
  });

  it('keeps the first-run wizard open while a Make primary saves: Launch waits (NP-SRC-P11-V1-1)', async () => {
    const server = heldServer();
    const onComplete = vi.fn();
    const { user } = await openDataSources({ onComplete });
    await screen.findByText('Quiet search');

    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    await user.click(screen.getByRole('button', { name: /Review & launch/ }));
    expect(await screen.findByRole('button', { name: /Launch Agentic SOC/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Launch Agentic SOC/ }));
    expect(onComplete).not.toHaveBeenCalled();

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch Agentic SOC/ })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /Launch Agentic SOC/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it("keeps the finish error's Try again waiting while a Make primary saves (NP-SRC-P12-V1-1)", async () => {
    const server = heldServer();
    const onComplete = vi.fn();
    vi.mocked(api.completeSetup).mockClear();
    vi.mocked(api.completeSetup).mockRejectedValueOnce(new ApiError(503, 'Unavailable'));
    const { user } = await openDataSources({ onComplete });
    await screen.findByText('Quiet search');

    // One failed completion leaves the notice, which shows on every step.
    await user.click(screen.getByRole('button', { name: /Review & launch/ }));
    await user.click(await screen.findByRole('button', { name: /Launch Agentic SOC/ }));
    await screen.findByRole('button', { name: 'Try again' });
    expect(api.completeSetup).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Data sources/i }));
    await screen.findByText('Quiet search');
    await user.click(makePrimary('Lake search'));
    await waitFor(() => expect(server.held()).toBe(1));
    // Before, Try again stayed on and finished the wizard, and its flag, while the save ran.
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(api.completeSetup).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    await server.release();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(api.completeSetup).toHaveBeenCalledTimes(2);
    expect(server.refused).toEqual([]);
  });

  it('keeps Make primary waiting while Try again completes setup (NP-SRC-P13-V1-1)', async () => {
    const server = heldServer();
    const onComplete = vi.fn();
    vi.mocked(api.completeSetup).mockClear();
    vi.mocked(api.completeSetup).mockRejectedValueOnce(new ApiError(503, 'Unavailable'));
    const { user } = await openDataSources({ onComplete });
    await screen.findByText('Quiet search');

    await user.click(screen.getByRole('button', { name: /Review & launch/ }));
    await user.click(await screen.findByRole('button', { name: /Launch Agentic SOC/ }));
    await screen.findByRole('button', { name: 'Try again' });
    await user.click(screen.getByRole('button', { name: /Data sources/i }));
    await screen.findByText('Quiet search');

    // Try again's completion is held, so the wizard is finishing.
    let complete: () => void = () => undefined;
    vi.mocked(api.completeSetup).mockImplementationOnce(
      () => new Promise((resolve) => { complete = () => resolve({ ok: true } as never); }),
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.completeSetup).toHaveBeenCalledTimes(2));
    // Before, Make primary stayed on and its save was still running when the wizard closed.
    expect(makePrimary('Lake search')).toBeDisabled();
    await user.click(makePrimary('Lake search'));
    expect(server.bodies).toEqual([]);

    await act(async () => {
      complete();
    });
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(server.bodies).toEqual([]);
    expect(server.held()).toBe(0);
  });
});
