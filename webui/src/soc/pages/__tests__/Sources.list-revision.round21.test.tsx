/**
 * Ruling I41: the Sources list's own saves (a row's switch, Make primary from its row menu, and
 * the bulk Turn on and Turn off) send the revision of the source as the list read it, as the
 * source page's header saves do since VSRC3-1. A source someone else changed after the list
 * loaded is refused (`409 source_changed`): nothing is saved for it, a notice names it in the
 * source page's words, and the list reloads with their change. A bulk action counts those
 * refusals apart from its failures and names one.
 *
 * The list against a mock server that keeps the revision check (`expected_updated_at`), as
 * `POST /api/sources` does, and lists what it stores.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({
  listSources: vi.fn(),
  upsertSource: vi.fn(),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({}),
      prefs: {
        effective: ok({
          terminology: {}, theme_mode: 'dark', saved_views: [], pinned_view_ids: [],
          tables: {}, last_list_state: {}, misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        }),
        putUser: ok({}),
        tables: { put: ok({}) },
      },
      views: { list: ok({ views: [], count: 0 }) },
      demo: { status: ok({ mode: 'off', active: false, run_id: null }) },
      listConnectors: vi.fn(),
      listSources: h.listSources,
      sourcesHealth: ok({ sources: [] }),
      sourcesCoverage: ok(null),
      upsertSource: h.upsertSource,
      deleteSource: ok({ ok: true, sources: [] }),
    },
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'signal', undeclared: [] }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }, Toaster: () => null }));

import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';
import { ThemeProvider } from '../../theme';
import { PrefsProvider } from '../../prefs';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import { TooltipProvider } from '@/ui/tooltip';
import Sources from '../Sources';

const ES: ConnectorManifest = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [],
  config_fields: [],
} as unknown as ConnectorManifest;

const pull = (id: string, name: string, patch: Partial<SourceInstance> = {}): SourceInstance => ({
  id,
  source_type: 'elasticsearch',
  display_name: name,
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  config: { data_view_pattern: 'logs-*' },
  updated_at: `2026-12-25T09:00:00.000001+00:00#${id}`,
  ...patch,
});

const SOURCES: SourceInstance[] = [
  pull('es-1', 'Prod ES', { is_primary: true }),
  pull('es-2', 'Broken ES'),
  pull('es-3', 'Quiet ES'),
  pull('es-4', 'Edge ES'),
];

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';

/**
 * The server: `POST /api/sources` keeps the revision check and `GET /api/sources` lists what it
 * stores. `changeElsewhere` is someone else's save, which the list has not read; `failNext`
 * makes the next save of a source fail for another reason.
 */
function revisionServer() {
  const stored = new Map(SOURCES.map((s) => [s.id, { ...s }]));
  const failing = new Set<string>();
  const bodies: Record<string, unknown>[] = [];
  let n = 0;
  const revision = () => {
    n += 1;
    return `2026-12-25T10:00:${String(n).padStart(2, '0')}.000001+00:00`;
  };
  h.upsertSource.mockImplementation(async (body: Record<string, unknown>) => {
    bodies.push(body);
    const id = body.id as string;
    const current = stored.get(id);
    if (failing.delete(id)) throw new ApiError(500, 'The source could not be saved.', { detail: 'The source could not be saved.' });
    if (current && body.expected_updated_at !== undefined && body.expected_updated_at !== current.updated_at) {
      throw new ApiError(409, CHANGED, { detail: { code: 'source_changed', message: CHANGED, updated_at: current.updated_at } });
    }
    const primary = body.is_primary === true;
    if (primary) for (const [other, s] of stored) if (other !== id && s.is_primary) stored.set(other, { ...s, is_primary: false });
    stored.set(id, {
      ...(current as SourceInstance),
      display_name: body.display_name as string,
      enabled: body.enabled as boolean,
      is_primary: primary,
      config: body.config as Record<string, unknown>,
      updated_at: revision(),
    });
    return { ok: true, sources: [...stored.values()].map((s) => ({ ...s })) };
  });
  // A list read takes a moment, as a real one does, so the table is drawn (its loading rows)
  // before the sources arrive; `listed` waits for the sources themselves (NP-LIST-V1-2).
  h.listSources.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
    return { sources: [...stored.values()].map((s) => ({ ...s, can_browse: true })) };
  });
  return {
    bodies,
    stored: (id: string) => stored.get(id) as SourceInstance,
    changeElsewhere(id: string, patch: Partial<SourceInstance>) {
      stored.set(id, { ...(stored.get(id) as SourceInstance), ...patch, updated_at: revision() });
    },
    failNext(id: string) {
      failing.add(id);
    },
  };
}

function renderList() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <Sources onNavigate={vi.fn()} />
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

const sentence = (refused: string) =>
  `${refused}. Someone changed this source after the list loaded, so nothing was saved. The list is reloading; check it and try again.`;

/**
 * The list once its first read has landed. The table is drawn while that read is in flight
 * (its loading rows), so this waits for a source's row as well: only then has the list read the
 * sources, and only then may a case change one elsewhere or look its rows up (NP-LIST-V1-2).
 */
async function listed() {
  const table = await screen.findByRole('table', { name: 'Sources' }, { timeout: 4000 });
  await within(table).findByRole('link', { name: 'Prod ES' }, { timeout: 4000 });
  return table;
}

async function bulk(label: 'Turn on' | 'Turn off', ids: string[]) {
  for (const id of ids) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: label }));
  });
}

beforeEach(() => {
  vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES] } as never);
  h.listSources.mockReset();
  h.upsertSource.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.warning).mockReset();
  window.localStorage.clear();
});

describe('the Sources list sends the revision it read (I41)', () => {
  it("refuses a row switch after someone else's change, saves nothing and reloads the list", async () => {
    const server = revisionServer();
    renderList();
    const table = await listed();
    expect(within(table).getByRole('link', { name: 'Quiet ES' })).toBeInTheDocument();
    server.changeElsewhere('es-3', { display_name: 'Quiet ES renamed elsewhere' });
    const theirs = server.stored('es-3').updated_at;
    const reads = h.listSources.mock.calls.length;
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Quiet ES turned on' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', SOURCES[2].updated_at);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(sentence('Quiet ES was not turned off')));
    expect(toast.success).not.toHaveBeenCalled();
    // Their change stands: nothing of the list's older reading was written over it.
    expect(server.stored('es-3')).toMatchObject({ display_name: 'Quiet ES renamed elsewhere', enabled: true });
    // The list reads again and shows their change, still on.
    await waitFor(() => expect(h.listSources.mock.calls.length).toBeGreaterThan(reads));
    expect(await within(table).findByRole('link', { name: 'Quiet ES renamed elsewhere' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Quiet ES renamed elsewhere turned on' })).toBeChecked();
    // Built on their change, the next switch is accepted.
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Quiet ES renamed elsewhere turned on' }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES renamed elsewhere turned off'));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', theirs);
    expect(server.stored('es-3')).toMatchObject({ display_name: 'Quiet ES renamed elsewhere', enabled: false });
  });

  it("refuses Make primary from the row menu after someone else's change and reloads the list", async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    renderList();
    await listed();
    server.changeElsewhere('es-2', { display_name: 'Broken ES renamed elsewhere' });
    await user.click(screen.getByRole('button', { name: 'Actions for Broken ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ id: 'es-2', is_primary: true, expected_updated_at: SOURCES[1].updated_at });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(sentence('Broken ES was not made the primary source')));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    // Nothing was saved: their change stands and the primary source is unchanged.
    expect(server.stored('es-2')).toMatchObject({ display_name: 'Broken ES renamed elsewhere', is_primary: false });
    expect(server.stored('es-1')).toMatchObject({ is_primary: true });
    expect(await screen.findByRole('link', { name: 'Broken ES renamed elsewhere' })).toBeInTheDocument();
  });

  it('counts a bulk refusal apart, names the source and reloads the list', async () => {
    const server = revisionServer();
    renderList();
    const table = await listed();
    server.changeElsewhere('es-3', { display_name: 'Quiet ES renamed elsewhere' });
    const reads = h.listSources.mock.calls.length;
    await bulk('Turn off', ['es-1', 'es-3']);
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(vi.mocked(toast.warning).mock.calls.at(-1)?.[0]).toBe(
      '1 turned off, 1 not. Quiet ES changed after the list loaded, so nothing was saved for it.',
    );
    expect(toast.success).not.toHaveBeenCalled();
    // Each save carried the revision the list read; only the unchanged source was saved.
    expect(server.bodies.map((b) => [b.id, b.expected_updated_at])).toEqual(
      expect.arrayContaining([
        ['es-1', SOURCES[0].updated_at],
        ['es-3', SOURCES[2].updated_at],
      ]),
    );
    expect(server.stored('es-1')).toMatchObject({ enabled: false });
    expect(server.stored('es-3')).toMatchObject({ display_name: 'Quiet ES renamed elsewhere', enabled: true });
    await waitFor(() => expect(h.listSources.mock.calls.length).toBeGreaterThan(reads));
    expect(await within(table).findByRole('link', { name: 'Quiet ES renamed elsewhere' })).toBeInTheDocument();
  });

  it('counts refusals and failures apart in one bulk action', async () => {
    const server = revisionServer();
    renderList();
    await listed();
    server.changeElsewhere('es-2', { display_name: 'Broken ES renamed elsewhere' });
    server.changeElsewhere('es-3', { display_name: 'Quiet ES renamed elsewhere' });
    server.failNext('es-4');
    await bulk('Turn off', ['es-1', 'es-2', 'es-3', 'es-4']);
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    // The list lists Broken ES first (by name, every status alike), so it is the one named.
    expect(vi.mocked(toast.warning).mock.calls.at(-1)?.[0]).toBe(
      '1 turned off, 3 not. Broken ES and 1 more changed after the list loaded, so nothing was saved for them. 1 failed.',
    );
    expect(server.stored('es-1')).toMatchObject({ enabled: false });
    expect(server.stored('es-2')).toMatchObject({ display_name: 'Broken ES renamed elsewhere', enabled: true });
    expect(server.stored('es-3')).toMatchObject({ display_name: 'Quiet ES renamed elsewhere', enabled: true });
    expect(server.stored('es-4')).toMatchObject({ enabled: true });
  });
});
