/**
 * Rulings I47, I48 and I50 on the Sources route (the list and a source's page).
 *
 * - I47: a save that makes a source primary gives the source it demotes a fresh revision on the
 *   server, and answers that revision as `demoted`. The list and the page put it in the list at
 *   once, so the viewer's own next save of the demoted source, before the reload lands, is built
 *   on it and accepted (it is not refused as someone else's change, and it never makes the
 *   demoted source primary again).
 * - I48: a save for a source someone removed is refused as `source_changed` with `removed`, and
 *   the list's, the page header's, the Configuration tab's and a bulk action's sentences say
 *   someone removed it.
 * - I50: each save the list makes puts the source it returned in the list before the reload, and
 *   Make primary reads the row as it is when confirmed, so the viewer's own save of a row followed
 *   by Make primary from a dialog opened before that save landed is accepted.
 * - I56: Make primary waits for the row's own save in flight. The row menu's Make primary is held
 *   while the row's switch saves, and a confirmation made while a save of the row is in flight (a
 *   bulk action's) waits for it and is built on the source it returned, so neither of the viewer's
 *   two saves is refused and no notice blames someone else.
 * - I72: Make primary also waits for a save of the primary source it replaces (that source's
 *   switch or a bulk action's save), so that save lands first and neither save is refused. A save
 *   it waited for that fails keeps its own notice, and Make primary is still sent.
 * - NP-SRC-P8-W2-1 and NP-SRC-P8-V1-1: a bulk action waits for the list's saves in flight right
 *   before each save, after a syslog source's port check, and for any that start while it waits
 *   (a Make primary that waited for the same save, or one confirmed during the port check).
 * - I79 (NP-SRC-P8-V2-1): each row action holds the rows it saves and turns back on only its own
 *   when it settles, so one action's end never re-enables a row another is still saving; Make
 *   primary also holds the primary source it demotes until its save lands.
 * - I80: Make primary is offered only where the server keeps it, never on a receiver a client
 *   outside the Console stored with ingest mode pull.
 *
 * The whole route under the real router, against a mock server that keeps the revision check as
 * `POST /api/sources` does: a fresh revision for every source a save demotes, `demoted` in the
 * answer, and `removed` for a source that is no longer stored. List reads after the first wait
 * until the case lets them land.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({
  listSources: vi.fn(),
  upsertSource: vi.fn(),
  saveSourceAtomic: vi.fn(),
  // NP-SRC-P8-V1-1: while set, a syslog source's port check (a bulk Turn on) waits for it.
  portCheck: null as Promise<void> | null,
  portWaits: 0,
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
vi.mock('@/lib/api-sources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-sources')>()),
  getSourceInsights: () => new Promise<never>(() => undefined),
  getSourceTestReport: vi.fn().mockResolvedValue(null),
  saveSourceAtomic: h.saveSourceAtomic,
  runSourceTestGroup: vi.fn(),
}));
vi.mock('@/soc/sources/draft', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/sources/draft')>();
  return {
    ...actual,
    enableConflict: (...args: Parameters<typeof actual.enableConflict>) => {
      if (!h.portCheck) return actual.enableConflict(...args);
      h.portWaits += 1;
      return h.portCheck.then(() => actual.enableConflict(...args));
    },
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'signal', undeclared: [] }) }));
vi.mock('@/lib/api-audit', () => ({ listAuditPage: vi.fn().mockResolvedValue({ records: [], next_cursor: null }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }, Toaster: () => null }));
// The Add a source flow, reduced to its save: a new pull source saved as the primary source.
vi.mock('@/soc/sources/add/AddSourceFlow', () => ({
  default: ({ onSaved }: { onSaved: (id: string, response: unknown) => void }) => (
    <button
      type="button"
      onClick={async () =>
        onSaved(
          'es-9',
          await h.saveSourceAtomic({ id: 'es-9', source_type: 'elasticsearch', display_name: 'New ES', enabled: true, is_primary: true, config: {} }),
        )
      }
    >
      Save the new primary source
    </button>
  ),
}));

import { toast } from 'sonner';
import { ApiError, api } from '@/lib/api';
import { RouterProvider } from '@/soc/router';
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
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true, help: 'A read-only API key.' },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true, default: 'all-logs-*' }],
} as unknown as ConnectorManifest;

const pull = (id: string, name: string, patch: Partial<SourceInstance> = {}): SourceInstance => ({
  id,
  source_type: 'elasticsearch',
  display_name: name,
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  config: { es_url: 'https://es:9200', data_view_pattern: 'logs-*' },
  configured_secrets: ['es_api_key'],
  updated_at: `2026-12-26T09:00:00.000001+00:00#${id}`,
  ...patch,
});

const SOURCES: SourceInstance[] = [pull('es-1', 'Prod ES', { is_primary: true }), pull('es-2', 'Lake ES'), pull('es-3', 'Quiet ES')];

const SYSLOG: ConnectorManifest = {
  source_type: 'syslog',
  display_name: 'Syslog',
  category: 'transport',
  ingest_modes: ['push_syslog'],
  auth_fields: [],
  config_fields: [{ key: 'port', label: 'Port', type: 'number', default: 514 }],
} as unknown as ConnectorManifest;

/** A syslog receiver, off; `ingest_mode: 'pull'` is a row only a client outside the Console stores. */
const edge = (patch: Partial<SourceInstance> = {}): SourceInstance => ({
  id: 'sys-1',
  source_type: 'syslog',
  display_name: 'Edge syslog',
  enabled: false,
  is_primary: false,
  ingest_mode: 'push_syslog',
  config: { protocol: 'udp', port: 5514 },
  configured_secrets: [],
  updated_at: '2026-12-26T09:00:00.000001+00:00#sys-1',
  ...patch,
});

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';
const REMOVED = 'Someone removed this source after you opened it, so nothing was saved.';

/**
 * The server, as the upsert route answers since rulings I47 and I48: the revision check, a fresh
 * revision for each source a save demotes from primary with `demoted` in the answer, and
 * `removed` for a revision sent for a source that is no longer stored (which is never created
 * again). `holdNextSave` keeps the next save in flight until the case releases it.
 */
function revisionServer(extra: SourceInstance[] = []) {
  const stored = new Map([...SOURCES, ...extra].map((s) => [s.id, { ...s }]));
  const bodies: Record<string, unknown>[] = [];
  let n = 0;
  let hold: { wait: Promise<void>; fail: boolean } | null = null;
  const revision = () => {
    n += 1;
    return `2026-12-26T10:00:${String(n).padStart(2, '0')}.000001+00:00`;
  };
  const save = async (body: Record<string, unknown>) => {
    bodies.push(body);
    if (hold) {
      const waiting = hold;
      hold = null;
      await waiting.wait;
      if (waiting.fail) throw new ApiError(500, 'The source could not be saved.');
    }
    const id = body.id as string;
    const current = stored.get(id);
    const expected = body.expected_updated_at;
    if (expected !== undefined && expected !== null) {
      if (!current) {
        throw new ApiError(409, REMOVED, { detail: { code: 'source_changed', message: REMOVED, updated_at: null, removed: true } });
      }
      if (expected !== current.updated_at) {
        throw new ApiError(409, CHANGED, { detail: { code: 'source_changed', message: CHANGED, updated_at: current.updated_at, removed: false } });
      }
    }
    const demoted: { id: string; updated_at: string }[] = [];
    // As the route does, a receiver is never stored as the primary source and demotes nothing.
    const primary = body.is_primary === true && (current?.source_type ?? body.source_type) !== 'syslog';
    if (primary) {
      for (const [other, s] of stored) {
        if (other === id || !s.is_primary) continue;
        const r = revision();
        stored.set(other, { ...s, is_primary: false, updated_at: r });
        demoted.push({ id: other, updated_at: r });
      }
    }
    stored.set(id, {
      ...(current ?? { id, source_type: body.source_type as string, ingest_mode: 'pull' }),
      display_name: body.display_name as string,
      enabled: body.enabled as boolean,
      is_primary: primary,
      config: body.config as Record<string, unknown>,
      updated_at: revision(),
    });
    // A save answers without the list's server-computed `can_browse`.
    return { ok: true, sources: [...stored.values()].map((s) => ({ ...s })), demoted, key_check: null };
  };
  h.upsertSource.mockImplementation(save);
  h.saveSourceAtomic.mockImplementation(save);
  return {
    bodies,
    stored: (id: string) => stored.get(id),
    listed: () => ({ sources: [...stored.values()].map((s) => ({ ...s, can_browse: true })) }),
    removeElsewhere(id: string) {
      stored.delete(id);
    },
    /**
     * Keeps the next save in flight until the returned function is called; with `fail`, the
     * released save then fails as a server error would.
     */
    holdNextSave({ fail = false }: { fail?: boolean } = {}): () => void {
      let release = () => undefined as void;
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      hold = { wait, fail };
      return release;
    },
  };
}

/** The list reads: the first lands at once; each later one waits until the case lands it. */
function heldReads(first: { sources: SourceInstance[] }) {
  const waiting: { resolve: (v: { sources: SourceInstance[] }) => void; reject: (e: unknown) => void }[] = [];
  h.listSources.mockResolvedValueOnce(first);
  h.listSources.mockImplementation(() => new Promise((resolve, reject) => waiting.push({ resolve, reject })));
  return waiting;
}

function renderRoute() {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <RouterProvider>
                <Sources />
              </RouterProvider>
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

async function listed() {
  const table = await screen.findByRole('table', { name: 'Sources' }, { timeout: 4000 });
  await within(table).findByRole('link', { name: 'Prod ES' }, { timeout: 4000 });
  return table;
}

async function openPage(id: string, tab?: string) {
  await act(async () => {
    window.location.hash = `#/sources?sourceId=${id}${tab ? `&tab=${tab}` : ''}`;
  });
  return screen.findByTestId('source-page-header', undefined, { timeout: 4000 });
}

async function headerAction(user: ReturnType<typeof userEvent.setup>, name: string, item: string) {
  await user.click(screen.getByRole('button', { name: `More actions for ${name}` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

/** Leaves a source's page through All sources (nothing is unsaved, so nothing asks). */
async function leave() {
  await act(async () => {
    fireEvent.click(screen.getByRole('link', { name: 'All sources' }));
  });
  await waitFor(() => expect(screen.queryByTestId('source-page-header')).toBeNull());
}

const listSentence = (refused: string, removed = false) =>
  removed
    ? `${refused}. Someone removed this source after the list loaded, so nothing was saved. The list is reloading.`
    : `${refused}. Someone changed this source after the list loaded, so nothing was saved. The list is reloading; check it and try again.`;

// A source's page is a lazy chunk, and so is the refusal sentence module: loaded once before the
// file, so no case's one second wait covers a cold chunk load (I43).
beforeAll(async () => {
  await import('@/soc/sources/SourcePage');
  await import('../sources-refusal');
});

beforeEach(() => {
  window.location.hash = '#/sources';
  vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES] } as never);
  h.listSources.mockReset();
  h.upsertSource.mockReset();
  h.saveSourceAtomic.mockReset();
  h.portCheck = null;
  h.portWaits = 0;
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.warning).mockReset();
  window.localStorage.clear();
});

afterEach(() => {
  window.location.hash = '';
});

describe('the viewer’s own Make primary and the source it demoted (I47)', () => {
  it('accepts the list’s next save of the demoted source before the reload lands', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    await user.click(screen.getByRole('button', { name: 'Actions for Lake ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake ES is now the primary source'));
    const demotedRevision = server.stored('es-1')?.updated_at;
    expect(demotedRevision).not.toBe(SOURCES[0].updated_at);
    // The save's list reload is still waiting.
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    // Prod ES, which the switch demoted, is turned off from the list in that window.
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Prod ES turned on' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-1', is_primary: false, expected_updated_at: demotedRevision });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Prod ES turned off'));
    expect(toast.error).not.toHaveBeenCalled();
    // The viewer's choice stands: Lake ES is primary and Prod ES is off and not primary.
    expect(server.stored('es-2')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('accepts the list’s next save of the source a new primary source from Add source demoted', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    await user.click(screen.getByRole('button', { name: 'Add source' }));
    await user.click(await screen.findByRole('button', { name: 'Save the new primary source' }));
    await waitFor(() => expect(server.stored('es-9')).toMatchObject({ is_primary: true }));
    const demotedRevision = server.stored('es-1')?.updated_at;
    expect(demotedRevision).not.toBe(SOURCES[0].updated_at);
    // The list reload the save started is still waiting; Prod ES is turned off in that window.
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Prod ES turned on' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-1', is_primary: false, expected_updated_at: demotedRevision });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Prod ES turned off'));
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-9')).toMatchObject({ is_primary: true });
  });

  it('accepts the next save of the demoted source from its own page before the reload lands', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    await openPage('es-2');
    await headerAction(user, 'Lake ES', 'Make primary');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake ES is now the primary source'));
    const demotedRevision = server.stored('es-1')?.updated_at;
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    // Prod ES's page, opened before the reload lands, reads it demoted with its new revision.
    await leave();
    await openPage('es-1');
    await headerAction(user, 'Prod ES', 'Turn off');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-1', is_primary: false, expected_updated_at: demotedRevision });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Prod ES turned off'));
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-2')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });
});

describe('a save for a source someone removed (I48)', () => {
  it('says the list’s switch found the source removed', async () => {
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    server.removeElsewhere('es-3');
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Quiet ES turned on' }));
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(listSentence('Quiet ES was not turned off', true)));
    expect(server.stored('es-3')).toBeUndefined();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('counts a bulk action’s removed source apart and says it was removed', async () => {
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    server.removeElsewhere('es-3');
    for (const id of ['es-2', 'es-3']) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(vi.mocked(toast.warning).mock.calls.at(-1)?.[0]).toBe(
      '1 turned off, 1 not. Quiet ES was removed after the list loaded, so nothing was saved for it.',
    );
    expect(server.stored('es-2')).toMatchObject({ enabled: false });
    expect(server.stored('es-3')).toBeUndefined();
  });

  it('says the page header’s save found the source removed', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    await openPage('es-3');
    server.removeElsewhere('es-3');
    await headerAction(user, 'Quiet ES', 'Turn off');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Quiet ES was not turned off. Someone removed this source after you opened it, so nothing was saved.'),
    );
    expect(server.stored('es-3')).toBeUndefined();
  });

  it('says the Configuration save found the source removed', async () => {
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    await openPage('es-3', 'configuration');
    const field = await screen.findByLabelText('Display name', undefined, { timeout: 4000 });
    fireEvent.change(field, { target: { value: 'Quiet ES renamed' } });
    server.removeElsewhere('es-3');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(await screen.findByText('Someone removed this source after you opened it.')).toBeInTheDocument();
    expect(screen.getByText('Nothing was saved. Your changes are kept below until you reload, which shows that the source is gone.')).toBeInTheDocument();
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.stored('es-3')).toBeUndefined();
  });
});

describe('the list’s own saves and Make primary (I50)', () => {
  // Since I56 the row menu holds Make primary while the row's switch saves and its list reloads,
  // so the dialog is opened here during the row's bulk save, the remaining way to open it then.
  it('accepts Make primary from a dialog opened while the row’s own save was in flight', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    // The bulk Turn off's save stays in flight while the row's Make primary dialog is opened.
    const release = server.holdNextSave();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row es-3' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    const dialog = await screen.findByRole('alertdialog');
    // The bulk save lands; its list reload stays waiting.
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 source turned off'));
    const saved = server.stored('es-3')?.updated_at;
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await user.click(within(dialog).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    // Built on the revision the viewer's own bulk save stored, not the dialog's older reading.
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, enabled: false, expected_updated_at: saved });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
  });
});

describe('Make primary while the row saves (I56)', () => {
  it('holds the row menu’s Make primary while the row’s switch is saving, then builds it on the switch', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    // The verifier's steps: the switch's save held, the row's menu opened, Make primary chosen.
    const release = server.holdNextSave();
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Quiet ES turned on' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    const held = await screen.findByRole('menuitem', { name: 'Make primary' });
    expect(held).toHaveAttribute('aria-disabled', 'true');
    await user.click(held);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.keyboard('{Escape}');
    // The switch's save lands and so does its list reload; Make primary is offered again.
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES turned off'));
    const switched = server.stored('es-3')?.updated_at;
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await act(async () => {
      reads.shift()?.resolve(server.listed());
    });
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Quiet ES turned on' })).not.toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    const offered = await screen.findByRole('menuitem', { name: 'Make primary' });
    expect(offered).not.toHaveAttribute('aria-disabled');
    await user.click(offered);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, enabled: false, expected_updated_at: switched });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    // Neither of the viewer's two saves was refused, and nothing blames someone else.
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
  });

  it('waits for the row’s save in flight before a confirmed Make primary is built', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // A bulk Turn off of the row is saving (held) when Make primary is confirmed on that row.
    const release = server.holdNextSave();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select row es-3' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    // Make primary waits: nothing more is sent while the row's save is in flight.
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[0]).toMatchObject({ id: 'es-3', enabled: false, is_primary: false });
    const answer = (await h.upsertSource.mock.results[0].value) as { sources: SourceInstance[] };
    const saved = answer.sources.find((x) => x.id === 'es-3')?.updated_at;
    // Built on the source the bulk save returned: its revision, and turned off.
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, enabled: false, expected_updated_at: saved });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    expect(toast.success).toHaveBeenCalledWith('1 source turned off');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
  });
});

describe('a bulk action and Make primary on a row it has not reached yet (NP-SRC-P7-V1-1)', () => {
  /** Selects the rows and starts the bulk Turn off with its first save held. */
  async function bulkTurnOffHeld(server: ReturnType<typeof revisionServer>, ids: string[]) {
    const release = server.holdNextSave();
    for (const id of ids) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    return release;
  }

  async function makePrimary(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
  }

  it('builds the bulk save of a row on the Make primary the viewer saved before the bulk reached it', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // The verifier's steps: two rows selected, the bulk's first save held, Make primary on the second.
    const release = await bulkTurnOffHeld(server, ['es-2', 'es-3']);
    expect(server.bodies[0]).toMatchObject({ id: 'es-2', enabled: false });
    await makePrimary(user, 'Quiet ES');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    const primaried = server.stored('es-3')?.updated_at;
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    // The bulk reaches Quiet ES and builds its save on the revision the viewer's Make primary stored.
    expect(server.bodies[2]).toMatchObject({ id: 'es-3', enabled: false, is_primary: true, expected_updated_at: primaried });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned off'));
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
    expect(server.stored('es-2')).toMatchObject({ enabled: false });
  });

  it('builds the bulk save of a row the viewer’s Make primary demoted on the demoted revision', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // Lake ES and Prod ES are turned off; while Lake ES saves, Quiet ES is made primary, which
    // demotes Prod ES before the bulk reaches it.
    const release = await bulkTurnOffHeld(server, ['es-2', 'es-1']);
    expect(server.bodies[0]).toMatchObject({ id: 'es-2' });
    await makePrimary(user, 'Quiet ES');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    const demoted = server.stored('es-1')?.updated_at;
    expect(demoted).not.toBe(SOURCES[0].updated_at);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(server.bodies[2]).toMatchObject({ id: 'es-1', enabled: false, is_primary: false, expected_updated_at: demoted });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned off'));
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // The viewer's choices stand: Quiet ES is primary, Prod ES is off and not primary again.
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('builds the bulk save of the next row on the revision a Make primary confirmed during the bulk gave it', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // Lake ES and Prod ES are turned off; Make primary on Lake ES is confirmed while Lake ES's
    // bulk save is held, so it is sent once that save lands and demotes Prod ES, which the bulk
    // saves next.
    const release = await bulkTurnOffHeld(server, ['es-2', 'es-1']);
    expect(server.bodies[0]).toMatchObject({ id: 'es-2' });
    await makePrimary(user, 'Lake ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(server.bodies[1]).toMatchObject({ id: 'es-2', is_primary: true, enabled: false });
    expect(server.bodies[2]).toMatchObject({ id: 'es-1', enabled: false, is_primary: false });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned off'));
    expect(toast.success).toHaveBeenCalledWith('Lake ES is now the primary source');
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-2')).toMatchObject({ is_primary: true, enabled: false });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('waits for a Make primary still saving before the bulk saves that row', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    const releaseBulk = await bulkTurnOffHeld(server, ['es-2', 'es-3']);
    // Make primary on Quiet ES is confirmed and its save is held too.
    const releasePrimary = server.holdNextSave();
    await makePrimary(user, 'Quiet ES');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true });
    // The bulk's first save lands; it does not save Quiet ES while Make primary is still saving.
    await act(async () => {
      releaseBulk();
    });
    await waitFor(() => expect(server.stored('es-2')).toMatchObject({ enabled: false }));
    expect(server.bodies).toHaveLength(2);
    await act(async () => {
      releasePrimary();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    const primaried = (await h.upsertSource.mock.results[1].value) as { sources: SourceInstance[] };
    expect(server.bodies[2]).toMatchObject({
      id: 'es-3',
      enabled: false,
      is_primary: true,
      expected_updated_at: primaried.sources.find((x) => x.id === 'es-3')?.updated_at,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned off'));
    expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source');
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
  });
});

describe('Make primary while a save of the primary source is in flight (I72)', () => {
  async function makePrimary(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
  }

  /** Selects the rows and starts the bulk Turn off with its first save held. */
  async function bulkTurnOffHeld(server: ReturnType<typeof revisionServer>, ids: string[], fail = false) {
    const release = server.holdNextSave({ fail });
    for (const id of ids) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    return release;
  }

  /** Turns the primary source off with its switch, the save held. */
  async function primarySwitchOffHeld(server: ReturnType<typeof revisionServer>, fail = false) {
    const release = server.holdNextSave({ fail });
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Prod ES turned on' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    return release;
  }

  it('waits for the bulk save of the primary source before Make primary on another row is sent', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // The verifier's steps: a bulk Turn off of Prod ES, the primary source, with its save held,
    // then Make primary confirmed on Quiet ES.
    const release = await bulkTurnOffHeld(server, ['es-1']);
    expect(server.bodies[0]).toMatchObject({ id: 'es-1', enabled: false, is_primary: true, expected_updated_at: SOURCES[0].updated_at });
    await makePrimary(user, 'Quiet ES');
    // Make primary waits: nothing more is sent while the primary source's save is in flight.
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, expected_updated_at: SOURCES[2].updated_at });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    expect(toast.success).toHaveBeenCalledWith('1 source turned off');
    // Both of the viewer's saves were accepted, and nothing blames someone else.
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('waits for the primary source’s switch save before Make primary on another row is sent', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    const release = await primarySwitchOffHeld(server);
    expect(server.bodies[0]).toMatchObject({ id: 'es-1', enabled: false, is_primary: true, expected_updated_at: SOURCES[0].updated_at });
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, expected_updated_at: SOURCES[2].updated_at });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    expect(toast.success).toHaveBeenCalledWith('Prod ES turned off');
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('sends Make primary once the primary source’s save lands, before the bulk saves the row next', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // Prod ES and Quiet ES are turned off; Make primary on Quiet ES is confirmed while the bulk's
    // save of Prod ES, the primary source, is held.
    const release = await bulkTurnOffHeld(server, ['es-1', 'es-3']);
    expect(server.bodies[0]).toMatchObject({ id: 'es-1', is_primary: true });
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, enabled: true, expected_updated_at: SOURCES[2].updated_at });
    // The bulk waits for that Make primary and builds its save of Quiet ES on the revision it stored.
    const primaried = (await h.upsertSource.mock.results[1].value) as { sources: SourceInstance[] };
    expect(server.bodies[2]).toMatchObject({
      id: 'es-3',
      enabled: false,
      is_primary: true,
      expected_updated_at: primaried.sources.find((x) => x.id === 'es-3')?.updated_at,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned off'));
    expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source');
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('still sends Make primary when the primary source’s save it waited for fails, which keeps its own notice', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    const release = await primarySwitchOffHeld(server, true);
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, expected_updated_at: SOURCES[2].updated_at });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    // The failed switch save says so itself; nothing else failed.
    expect(toast.error).toHaveBeenCalledWith('Could not update the source');
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalledWith('Prod ES turned off');
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: true });
  });

  /** Selects the rows and starts the bulk Turn off while another save is in flight (it waits). */
  async function bulkTurnOffWaiting(ids: string[]) {
    for (const id of ids) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn off' }));
    });
  }

  it('builds the bulk save of the row made primary on its revision when both waited for the primary’s save', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // Prod ES's switch save is held; a bulk Turn off of Quiet ES waits for it, and so does Make
    // primary on Quiet ES. Both resume when it lands, Make primary first.
    const release = await primarySwitchOffHeld(server);
    await bulkTurnOffWaiting(['es-3']);
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, expected_updated_at: SOURCES[2].updated_at });
    // The bulk waits for that Make primary too and builds its save of Quiet ES on what it stored.
    const primaried = (await h.upsertSource.mock.results[1].value) as { sources: SourceInstance[] };
    expect(server.bodies[2]).toMatchObject({
      id: 'es-3',
      enabled: false,
      is_primary: true,
      expected_updated_at: primaried.sources.find((x) => x.id === 'es-3')?.updated_at,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 source turned off'));
    expect(toast.success).toHaveBeenCalledWith('Prod ES turned off');
    expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source');
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: false });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('builds the bulk save of the demoted source on its demoted revision when both waited for its save', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    // Prod ES's switch save is held; a bulk Turn off of Prod ES and Make primary on Quiet ES,
    // which demotes Prod ES, both wait for it.
    const release = await primarySwitchOffHeld(server);
    await bulkTurnOffWaiting(['es-1']);
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true });
    // The bulk's save of Prod ES is built on the revision Make primary's demotion gave it, so it
    // is accepted and never makes Prod ES primary again.
    const primaried = (await h.upsertSource.mock.results[1].value) as { demoted: { id: string; updated_at: string }[] };
    expect(server.bodies[2]).toMatchObject({
      id: 'es-1',
      enabled: false,
      is_primary: false,
      expected_updated_at: primaried.demoted.find((x) => x.id === 'es-1')?.updated_at,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 source turned off'));
    expect(toast.success).toHaveBeenCalledWith('Prod ES turned off');
    expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source');
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  /** Starts a bulk Turn on of the rows with a syslog source's port check held; returns its release. */
  async function bulkTurnOnAtPortCheck(ids: string[]) {
    let release = () => undefined as void;
    h.portCheck = new Promise<void>((resolve) => {
      release = resolve;
    });
    for (const id of ids) fireEvent.click(screen.getByRole('checkbox', { name: `Select row ${id}` }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Turn on' }));
    });
    await waitFor(() => expect(h.portWaits).toBe(1));
    return release;
  }

  it('sends Make primary on another row at once while a bulk Turn on checks a syslog port, and refuses neither save', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES, SYSLOG] } as never);
    const server = revisionServer([edge()]);
    heldReads(server.listed());
    renderRoute();
    await listed();
    // A syslog source is never primary, so Make primary on Lake ES changes neither Edge syslog's
    // revision nor anything the bulk built for it.
    const release = await bulkTurnOnAtPortCheck(['sys-1', 'es-1']);
    const before = server.bodies.length;
    await makePrimary(user, 'Lake ES');
    await waitFor(() => expect(server.bodies).toHaveLength(before + 1));
    expect(server.bodies[before]).toMatchObject({ id: 'es-2', is_primary: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake ES is now the primary source'));
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 sources turned on'));
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-2')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: true });
    expect(server.stored('sys-1')).toMatchObject({ is_primary: false, enabled: true });
  });

  it('waits for a Make primary of the same syslog row still saving after its port check, so neither save is refused', async () => {
    const user = userEvent.setup();
    // A receiver stored with ingest mode pull (only a client outside the Console stores one) is
    // offered Make primary only when its connector's manifest lists no ingest modes (ruling I80:
    // every registered manifest lists them, so this stands for a connector that does not); the
    // server answers it without making it primary.
    vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES, { ...SYSLOG, ingest_modes: [] }] } as never);
    const server = revisionServer([edge({ ingest_mode: 'pull' })]);
    heldReads(server.listed());
    renderRoute();
    await listed();
    const releasePort = await bulkTurnOnAtPortCheck(['sys-1']);
    expect(server.bodies).toHaveLength(0);
    const releasePrimary = server.holdNextSave();
    await makePrimary(user, 'Edge syslog');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ id: 'sys-1', is_primary: true, expected_updated_at: edge().updated_at });
    // The port check ends while Make primary is still saving: the bulk waits for it.
    await act(async () => {
      releasePort();
    });
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      releasePrimary();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    const primaried = (await h.upsertSource.mock.results[0].value) as { sources: SourceInstance[] };
    expect(server.bodies[1]).toMatchObject({
      id: 'sys-1',
      enabled: true,
      expected_updated_at: primaried.sources.find((x) => x.id === 'sys-1')?.updated_at,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 source turned on'));
    expect(toast.warning).toHaveBeenCalledWith('Only a pull source can be the primary source.');
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('sys-1')).toMatchObject({ is_primary: false, enabled: true });
  });

  it('still sends Make primary on the row’s last known source when the row’s own save it waited for fails', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    heldReads(server.listed());
    renderRoute();
    await listed();
    const release = await bulkTurnOffHeld(server, ['es-3'], true);
    await makePrimary(user, 'Quiet ES');
    expect(server.bodies).toHaveLength(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    // Nothing was saved for Quiet ES, so Make primary is built on the source as the list read it.
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true, enabled: true, expected_updated_at: SOURCES[2].updated_at });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    expect(toast.warning).toHaveBeenCalledWith('0 updated, 1 failed');
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true, enabled: true });
  });
});

describe('one row action’s end and the rows another is still saving (I79)', () => {
  const switchOf = (name: string) => screen.getByRole('switch', { name: `${name} turned on` });

  /** Opens a row's menu and returns its Make primary item, or null when it is not offered. */
  async function primaryItem(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await screen.findByRole('menuitem', { name: 'Edit configuration' });
    const item = screen.queryByRole('menuitem', { name: 'Make primary' });
    const disabled = item?.getAttribute('aria-disabled') === 'true';
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'Edit configuration' })).toBeNull());
    return item ? { disabled } : null;
  }

  async function landReads(reads: ReturnType<typeof heldReads>, server: ReturnType<typeof revisionServer>) {
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await act(async () => {
      while (reads.length) reads.shift()?.resolve(server.listed());
    });
  }

  it('keeps the row being made primary disabled after the primary’s switch save and its reload land, until its Make primary settles', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    // The verifier's case: Prod ES's switch save held, Make primary confirmed on Quiet ES, which
    // waits for that save, and its own save held too.
    const releaseSwitch = server.holdNextSave();
    await act(async () => {
      fireEvent.click(switchOf('Prod ES'));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    const releasePrimary = server.holdNextSave();
    // The switch save lands and so does its list reload; Make primary is sent and stays in flight.
    await act(async () => {
      releaseSwitch();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Prod ES turned off'));
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    await landReads(reads, server);
    await waitFor(() => expect(h.listSources.mock.calls.length).toBeGreaterThan(1));
    // Quiet ES is still being made primary: its switch and its Make primary stay disabled.
    expect(switchOf('Quiet ES')).toBeDisabled();
    expect(await primaryItem(user, 'Quiet ES')).toEqual({ disabled: true });
    fireEvent.click(switchOf('Quiet ES'));
    expect(server.bodies).toHaveLength(2);
    // Make primary lands; once its reload lands too, Quiet ES's switch is offered again.
    await act(async () => {
      releasePrimary();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    await landReads(reads, server);
    await waitFor(() => expect(switchOf('Quiet ES')).not.toBeDisabled());
    // Quiet ES is primary now, so it offers no Make primary; Prod ES, which it demoted, does.
    expect(await primaryItem(user, 'Quiet ES')).toBeNull();
    expect(await primaryItem(user, 'Prod ES')).toEqual({ disabled: false });
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: false });
  });

  it('keeps the primary source it demotes disabled while Make primary is saving, and offers it again once the save lands', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    const release = server.holdNextSave();
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    // Prod ES, the primary source Make primary demotes, is held while it saves; the list still
    // reads it as primary, so its menu offers no Make primary either.
    expect(switchOf('Prod ES')).toBeDisabled();
    expect(switchOf('Lake ES')).not.toBeDisabled();
    expect(await primaryItem(user, 'Prod ES')).toBeNull();
    fireEvent.click(switchOf('Prod ES'));
    expect(server.bodies).toHaveLength(1);
    // The save lands: the list holds Prod ES demoted at its new revision, so Prod ES's switch and
    // Make primary come back, while Quiet ES stays held until its Make primary's reload lands.
    await act(async () => {
      release();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    await waitFor(() => expect(switchOf('Prod ES')).not.toBeDisabled());
    expect(await primaryItem(user, 'Prod ES')).toEqual({ disabled: false });
    expect(switchOf('Quiet ES')).toBeDisabled();
    await landReads(reads, server);
    await waitFor(() => expect(switchOf('Quiet ES')).not.toBeDisabled());
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-1')).toMatchObject({ is_primary: false, enabled: true });
  });

  it('holds the source a queued Make primary now demotes, the one an earlier Make primary just made primary', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    // Make primary on Lake ES is saving (held) when Make primary on Quiet ES is confirmed; Quiet
    // ES's waits for it, then demotes Lake ES, not Prod ES, which the list read as primary.
    const releaseLake = server.holdNextSave();
    await user.click(screen.getByRole('button', { name: 'Actions for Lake ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Quiet ES' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make primary' }));
    expect(server.bodies).toHaveLength(1);
    const releaseQuiet = server.holdNextSave();
    await act(async () => {
      releaseLake();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake ES is now the primary source'));
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ id: 'es-3', is_primary: true });
    // Lake ES's own Make primary settles (its reload lands); Quiet ES's is still saving and
    // demotes Lake ES, so Lake ES's switch stays disabled.
    await landReads(reads, server);
    await waitFor(() => expect(h.listSources.mock.calls.length).toBeGreaterThan(1));
    expect(switchOf('Lake ES')).toBeDisabled();
    fireEvent.click(switchOf('Lake ES'));
    expect(server.bodies).toHaveLength(2);
    await act(async () => {
      releaseQuiet();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES is now the primary source'));
    await waitFor(() => expect(switchOf('Lake ES')).not.toBeDisabled());
    await landReads(reads, server);
    await waitFor(() => expect(switchOf('Quiet ES')).not.toBeDisabled());
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(server.stored('es-3')).toMatchObject({ is_primary: true });
    expect(server.stored('es-2')).toMatchObject({ is_primary: false, enabled: true });
  });

  it('turns back on only its own row when one of two row actions on different rows settles', async () => {
    const user = userEvent.setup();
    const server = revisionServer();
    const reads = heldReads(server.listed());
    renderRoute();
    await listed();
    const releaseLake = server.holdNextSave();
    await act(async () => {
      fireEvent.click(switchOf('Lake ES'));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    const releaseQuiet = server.holdNextSave();
    await act(async () => {
      fireEvent.click(switchOf('Quiet ES'));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    // Both rows are saving, so both stay disabled.
    expect(switchOf('Lake ES')).toBeDisabled();
    expect(switchOf('Quiet ES')).toBeDisabled();
    // Lake ES's save and its reload land first: Lake ES is offered again, Quiet ES is not.
    await act(async () => {
      releaseLake();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Lake ES turned off'));
    await landReads(reads, server);
    await waitFor(() => expect(switchOf('Lake ES')).not.toBeDisabled());
    expect(switchOf('Quiet ES')).toBeDisabled();
    expect(await primaryItem(user, 'Quiet ES')).toEqual({ disabled: true });
    await act(async () => {
      releaseQuiet();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Quiet ES turned off'));
    await landReads(reads, server);
    await waitFor(() => expect(switchOf('Quiet ES')).not.toBeDisabled());
    expect(await primaryItem(user, 'Quiet ES')).toEqual({ disabled: false });
    expect(toast.error).not.toHaveBeenCalled();
    expect(server.stored('es-2')).toMatchObject({ enabled: false });
    expect(server.stored('es-3')).toMatchObject({ enabled: false });
  });
});

describe('Make primary only where the server keeps it (I80)', () => {
  const WEBHOOK: ConnectorManifest = {
    source_type: 'webhook',
    display_name: 'Webhook',
    category: 'transport',
    ingest_modes: ['push_http'],
    auth_fields: [],
    config_fields: [],
  } as unknown as ConnectorManifest;

  it('offers no Make primary for a webhook source stored with ingest mode pull, and still offers it for a pull source', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES, WEBHOOK] } as never);
    // Only a client outside the Console stores a receiver with ingest mode pull; the server
    // answers its Make primary with 200 and never makes it primary.
    const hook: SourceInstance = {
      ...pull('wh-1', 'Edge hook'),
      source_type: 'webhook',
      config: {},
      configured_secrets: [],
    };
    const server = revisionServer([hook]);
    heldReads(server.listed());
    renderRoute();
    await listed();
    await user.click(screen.getByRole('button', { name: 'Actions for Edge hook' }));
    await screen.findByRole('menuitem', { name: 'Edit configuration' });
    expect(screen.queryByRole('menuitem', { name: 'Make primary' })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'Edit configuration' })).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Actions for Lake ES' }));
    expect(await screen.findByRole('menuitem', { name: 'Make primary' })).not.toHaveAttribute('aria-disabled');
    expect(server.bodies).toHaveLength(0);
  });
});
