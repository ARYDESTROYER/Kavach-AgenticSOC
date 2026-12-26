/**
 * Ruling I65: the setup wizard's own Add a source flow takes `demoted` from its save's answer and
 * puts each demoted source in the step's list with its new revision, as the Sources list does
 * under I47. A save that makes a new source primary gives the old primary a fresh revision on the
 * server; an Edit opened on that row before the list read after the save lands is built on the
 * new revision and is accepted (before, it was built on the reading from before and refused as
 * someone else's change).
 *
 * The real step and the real wizard flow (`WizardSourceFlow`) against a mock server that keeps
 * the revision check and demotes as `POST /api/sources` does. The flow's steps are reduced to
 * their save, built with the real `draftFrom` and `saveDraft`.
 *
 * The real Add flow offers no primary choice (NP-SRC-P7-V1-2): it makes a new source primary only
 * when the wizard lists no sources (`defaultPrimary`), so a demoted source is not in the wizard's
 * list and the patch is defensive. The mocked steps below save a new source marked primary while
 * a source is listed, a state a person cannot reach, to show the patch holds when the server
 * demotes a listed source; the notice the step shows for that state is not pinned.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({
  listSources: vi.fn(),
  saveSourceAtomic: vi.fn(),
  es: {
    source_type: 'elasticsearch',
    display_name: 'Elasticsearch',
    category: 'siem',
    ingest_modes: ['pull'],
    auth_fields: [],
    config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true, default: 'logs-*' }],
  },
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
      listConnectors: ok({ connectors: [h.es] }),
      listSources: h.listSources,
      deleteSource: ok({ ok: true, sources: [] }),
      upsertSource: vi.fn(),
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
vi.mock('@/lib/api-sources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-sources')>()),
  saveSourceAtomic: h.saveSourceAtomic,
}));
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'signal', undeclared: [] }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), message: vi.fn() },
  Toaster: () => null,
}));
// The flow's steps, reduced to their save: a new pull source saved as the primary source, or the
// source the flow was opened with saved renamed, each through the real draft and save.
vi.mock('@/soc/sources/add/AddSourceSteps', async () => {
  const { draftFrom } = await import('@/soc/sources/draft');
  const { saveDraft } = await import('@/soc/sources/save');
  function AddSourceSteps({
    connectors,
    existing,
    onSaved,
  }: {
    connectors: ConnectorManifest[];
    existing: SourceInstance | null;
    onSaved: (id: string, response: { sources?: SourceInstance[] }, forceDisabled: boolean) => void;
  }) {
    const [refused, setRefused] = React.useState(false);
    const save = async () => {
      const base = draftFrom(connectors[0], existing);
      const draft = existing
        ? { ...base, displayName: `${existing.display_name} edited` }
        : { ...base, id: 'es-9', displayName: 'New search', isPrimary: true, pattern: 'logs-*' };
      try {
        onSaved(draft.id, await saveDraft(draft, connectors[0], { existing }), false);
      } catch {
        setRefused(true);
      }
    };
    return (
      <div>
        <button type="button" onClick={() => void save()}>
          {existing ? 'Save the edit' : 'Save the new primary source'}
        </button>
        {refused ? <p>The save was refused</p> : null}
      </div>
    );
  }
  return { AddSourceSteps };
});

import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const pull = (id: string, name: string, patch: Partial<SourceInstance> = {}): SourceInstance => ({
  id,
  source_type: 'elasticsearch',
  display_name: name,
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  config: { data_view_pattern: 'logs-*' },
  configured_secrets: [],
  updated_at: `2026-12-26T09:00:00.000001+00:00#${id}`,
  ...patch,
});

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';

/**
 * The server, as the upsert route answers since rulings I47 and I48: the revision check, and a
 * fresh revision for each source a save demotes from primary, with `demoted` in the answer. The
 * first list read lands at once; each later one waits until the case lands it.
 */
function revisionServer() {
  const stored = new Map([pull('es-1', 'Prod search', { is_primary: true })].map((s) => [s.id, { ...s }]));
  const bodies: Record<string, unknown>[] = [];
  let n = 0;
  const revision = () => {
    n += 1;
    return `2026-12-26T10:00:0${n}.000001+00:00`;
  };
  h.saveSourceAtomic.mockImplementation(async (body: Record<string, unknown>) => {
    bodies.push(body);
    const id = body.id as string;
    const current = stored.get(id);
    const expected = body.expected_updated_at;
    if (expected !== undefined && expected !== null && current && expected !== current.updated_at) {
      throw new ApiError(409, CHANGED, { detail: { code: 'source_changed', message: CHANGED, updated_at: current.updated_at, removed: false } });
    }
    const demoted: { id: string; updated_at: string }[] = [];
    if (body.is_primary === true) {
      for (const [other, s] of stored) {
        if (other === id || !s.is_primary) continue;
        const r = revision();
        stored.set(other, { ...s, is_primary: false, updated_at: r });
        demoted.push({ id: other, updated_at: r });
      }
    }
    stored.set(id, {
      ...(current ?? pull(id, '')),
      display_name: body.display_name as string,
      enabled: body.enabled as boolean,
      is_primary: body.is_primary === true,
      config: body.config as Record<string, unknown>,
      updated_at: revision(),
    });
    return { ok: true, sources: [...stored.values()].map((s) => ({ ...s })), demoted, key_check: null };
  });
  const waiting: (() => void)[] = [];
  const listed = () => ({ sources: [...stored.values()].map((s) => ({ ...s })) });
  h.listSources.mockResolvedValueOnce(listed());
  h.listSources.mockImplementation(() => new Promise((resolve) => waiting.push(() => resolve(listed()))));
  return { bodies, stored: (id: string) => stored.get(id), waiting };
}

/** The list row that holds a source's name. */
function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest<HTMLElement>('.py-5');
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

describe('Wizard Data sources step: the Add flow’s save that demotes a source (I65)', () => {
  beforeEach(() => {
    h.listSources.mockReset();
    h.saveSourceAtomic.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.warning).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  it('accepts an Edit of the demoted row opened before the list read after the save lands', async () => {
    const server = revisionServer();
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
    await screen.findByText('Prod search');

    // The Add flow saves a new source marked primary; the server demotes Prod search.
    await user.click(screen.getByRole('button', { name: 'Add source' }));
    await user.click(await screen.findByRole('button', { name: 'Save the new primary source' }, { timeout: 4000 }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    const demotedRevision = server.stored('es-1')?.updated_at;
    expect(demotedRevision).not.toBe(pull('es-1', '').updated_at);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    // The list read after the save is still waiting.
    await waitFor(() => expect(server.waiting.length).toBeGreaterThan(0));
    await screen.findByText('Prod search');
    expect(within(rowOf('Prod search')).queryByText('Primary')).toBeNull();

    // An Edit of Prod search opened in that window is built on its new revision and accepted.
    await user.click(within(rowOf('Prod search')).getByRole('button', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Save the edit' }, { timeout: 4000 }));
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-1', is_primary: false, expected_updated_at: demotedRevision });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    // An Edit of a source that is not primary.
    expect(toast.success).toHaveBeenLastCalledWith('Source saved');
    expect(screen.queryByText('The save was refused')).toBeNull();
    // The viewer's choice stands: the new source is primary and Prod search is not.
    expect(server.stored('es-9')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, display_name: 'Prod search edited' });
  });
});
