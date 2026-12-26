/**
 * Ruling I41: the setup wizard's Data sources step rewrites an existing source in one place,
 * Make primary. It sends the revision of the source as the list read it, so a change someone
 * else saved after the list loaded is refused (`409 source_changed`) instead of written over:
 * nothing is saved, a notice names the source in the Sources list's words, and the list is read
 * again, so the row shows their change and the next Make primary is built on it. No error stays
 * on the step asking for a reload that has already happened (NP-LIST-V1-3).
 *
 * The step against a mock server that keeps the revision check (`expected_updated_at`), as
 * `POST /api/sources` does, and lists what it stores.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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

import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const PULL_ES: SourceInstance = {
  id: 'es-2',
  source_type: 'elasticsearch',
  display_name: 'Lake search',
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  config: {},
  configured_secrets: [],
  updated_at: '2026-12-25T09:00:00.000001+00:00',
};

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';
const REMOVED = 'Someone removed this source after you opened it, so nothing was saved.';
const REFUSED =
  'Lake search was not made the primary source. Someone changed this source after the list loaded, so nothing was saved. The list is reloading; check it and try again.';

/**
 * The server: the upsert keeps the revision check (and, ruling I48, refuses a revision for a
 * source that is no longer stored, with `removed`); the list reads what it stores.
 */
function revisionServer() {
  let stored: SourceInstance | null = { ...PULL_ES };
  let n = 0;
  let listFails = false;
  const bodies: Record<string, unknown>[] = [];
  h.upsertSource.mockImplementation(async (body: Record<string, unknown>) => {
    bodies.push(body);
    if (body.expected_updated_at !== undefined && !stored) {
      throw new ApiError(409, REMOVED, { detail: { code: 'source_changed', message: REMOVED, updated_at: null, removed: true } });
    }
    if (!stored) throw new Error('this server only updates its one source');
    if (body.expected_updated_at !== undefined && body.expected_updated_at !== stored.updated_at) {
      throw new ApiError(409, CHANGED, { detail: { code: 'source_changed', message: CHANGED, updated_at: stored.updated_at, removed: false } });
    }
    n += 1;
    stored = {
      ...stored,
      display_name: body.display_name as string,
      enabled: body.enabled as boolean,
      is_primary: body.is_primary as boolean,
      updated_at: `2026-12-25T10:00:0${n}.000001+00:00`,
    };
    return { ok: true, sources: [{ ...stored }] };
  });
  h.listSources.mockImplementation(async () => {
    if (listFails) {
      listFails = false;
      throw new ApiError(503, 'The sources could not be read.', { detail: 'The sources could not be read.' });
    }
    return { sources: stored ? [{ ...stored }] : [] };
  });
  return {
    bodies,
    stored: () => stored as SourceInstance,
    /** The next list read fails. */
    failNextList() {
      listFails = true;
    },
    changeElsewhere(patch: Partial<SourceInstance>) {
      stored = { ...(stored as SourceInstance), ...patch, updated_at: '2026-12-25T09:30:00.000001+00:00' };
    },
    /** Someone else removes the source. */
    removeElsewhere() {
      stored = null;
    },
    isStored: () => stored !== null,
  };
}

async function openDataSources() {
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
  await screen.findByRole('heading', { level: 1, name: /Connect the systems you already use/i });
  return { user };
}

/** The list row that holds a source's name. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest<HTMLElement>('.py-5');
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

describe('Wizard Data sources step: Make primary sends the revision (I41)', () => {
  beforeEach(() => {
    h.listSources.mockReset();
    h.upsertSource.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.warning).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it("refuses Make primary after someone else's change, saves nothing and reads the list again", async () => {
    const server = revisionServer();
    const { user } = await openDataSources();
    await screen.findByText('Lake search');
    server.changeElsewhere({ display_name: 'Lake search renamed elsewhere' });
    const reads = h.listSources.mock.calls.length;

    await user.click(within(rowOf('Lake search')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ id: 'es-2', is_primary: true, expected_updated_at: PULL_ES.updated_at });
    // Nothing was saved: their change stands, and the notice names the source in the Sources
    // list's words (NP-LIST-V1-3).
    expect(server.stored()).toMatchObject({ display_name: 'Lake search renamed elsewhere', is_primary: false });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(REFUSED));
    expect(toast.success).not.toHaveBeenCalled();
    // The list is read again and shows their change, and nothing on the step still asks for a
    // reload: neither the update error nor the server's "Reload it" sentence stays.
    await waitFor(() => expect(h.listSources.mock.calls.length).toBeGreaterThan(reads));
    expect(await screen.findByText('Lake search renamed elsewhere')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t update data sources')).not.toBeInTheDocument();
    expect(screen.queryByText(CHANGED)).not.toBeInTheDocument();
    expect(screen.queryByText('The list didn’t refresh')).not.toBeInTheDocument();

    // Built on their change, the next Make primary is accepted.
    await user.click(within(rowOf('Lake search renamed elsewhere')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search renamed elsewhere is now the primary source'));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', '2026-12-25T09:30:00.000001+00:00');
    expect(server.stored()).toMatchObject({ display_name: 'Lake search renamed elsewhere', is_primary: true });
  });

  it('says the list did not refresh, never that the change was not applied, when the read after a refusal fails', async () => {
    const server = revisionServer();
    const { user } = await openDataSources();
    await screen.findByText('Lake search');
    server.changeElsewhere({ display_name: 'Lake search renamed elsewhere' });
    server.failNextList();

    await user.click(within(rowOf('Lake search')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(REFUSED));
    // Nothing was saved and the list read after the refusal failed: the step says only that the
    // list did not refresh, and its Reload list reads their change.
    expect(await screen.findByText('The list didn’t refresh')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t update data sources')).not.toBeInTheDocument();
    expect(server.stored()).toMatchObject({ display_name: 'Lake search renamed elsewhere', is_primary: false });
    await user.click(screen.getByRole('button', { name: 'Reload list' }));
    expect(await screen.findByText('Lake search renamed elsewhere')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('The list didn’t refresh')).not.toBeInTheDocument());
  });

  it('says someone removed the source when a refused Make primary finds it gone (I48)', async () => {
    const server = revisionServer();
    const { user } = await openDataSources();
    await screen.findByText('Lake search');
    server.removeElsewhere();

    await user.click(within(rowOf('Lake search')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ id: 'es-2', expected_updated_at: PULL_ES.updated_at });
    // Nothing was saved and the source is not created again: the notice says it was removed, and
    // the list read after it no longer shows the row.
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Lake search was not made the primary source. Someone removed this source after the list loaded, so nothing was saved. The list is reloading.',
      ),
    );
    expect(server.isStored()).toBe(false);
    await waitFor(() => expect(screen.queryByText('Lake search')).not.toBeInTheDocument());
    expect(screen.queryByText('Couldn’t update data sources')).not.toBeInTheDocument();
    expect(screen.queryByText(REMOVED)).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('holds Edit while its own Make primary reads the list, so no editor opens on the source it demoted (I47)', async () => {
    const prod: SourceInstance = { ...PULL_ES, id: 'es-1', display_name: 'Prod search', is_primary: true, updated_at: '2026-12-26T09:00:00.000001+00:00' };
    let stored: SourceInstance[] = [prod, { ...PULL_ES }];
    // The first list read lands at once; the one after Make primary waits until the case lets it.
    const waiting: (() => void)[] = [];
    h.listSources.mockResolvedValueOnce({ sources: stored.map((x) => ({ ...x })) });
    h.listSources.mockImplementation(
      () => new Promise((resolve) => waiting.push(() => resolve({ sources: stored.map((x) => ({ ...x })) }))),
    );
    h.upsertSource.mockImplementation(async (body: Record<string, unknown>) => {
      // As the server since I47: the source it demotes gets a fresh revision.
      stored = stored.map((x) =>
        x.id === body.id
          ? { ...x, is_primary: true, updated_at: '2026-12-26T10:00:02.000001+00:00' }
          : x.is_primary
            ? { ...x, is_primary: false, updated_at: '2026-12-26T10:00:01.000001+00:00' }
            : x,
      );
      return { ok: true, sources: stored.map((x) => ({ ...x })), demoted: [{ id: 'es-1', updated_at: '2026-12-26T10:00:01.000001+00:00' }] };
    });
    const { user } = await openDataSources();
    await screen.findByText('Prod search');
    await user.click(within(rowOf('Lake search')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake search is now the primary source'));
    await waitFor(() => expect(waiting).toHaveLength(1));
    // Until the list read lands the rows read the list from before (Prod search still primary),
    // and no Edit opens an editor on it.
    expect(within(rowOf('Prod search')).getByRole('button', { name: 'Edit' })).toBeDisabled();
    waiting[0]();
    await waitFor(() => expect(within(rowOf('Prod search')).getByRole('button', { name: 'Edit' })).toBeEnabled());
    expect(within(rowOf('Prod search')).queryByText('Primary')).toBeNull();
  });
});
