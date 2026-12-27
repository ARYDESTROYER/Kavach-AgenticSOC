/**
 * Ruling I31 (VSRC2-1): the saved reading survives the source page being opened again inside the
 * save window. A save puts the source it returned in the list the Sources route holds (keeping the
 * list's `can_browse`) before the list reload, so leaving the page and coming back before that
 * reload lands, or after it failed, reads the saved source: the Sources list shows the saved name,
 * and the next save carries the first save's revision instead of being refused as a conflict. A
 * read that started before the save and lands after it keeps the saved source in its place.
 *
 * The whole route (list and page) under the real router, against a mock server that keeps the
 * revision check (`expected_updated_at`), as `POST /api/sources` does.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

const h = vi.hoisted(() => ({
  listSources: vi.fn(),
  upsertSource: vi.fn(),
  saveSourceAtomic: vi.fn(),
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
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'signal', undeclared: [] }) }));
vi.mock('@/lib/api-audit', () => ({ listAuditPage: vi.fn().mockResolvedValue({ records: [], next_cursor: null }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }, Toaster: () => null }));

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

const PULL: SourceInstance = {
  id: 'es-1',
  source_type: 'elasticsearch',
  display_name: 'Prod ES',
  enabled: true,
  ingest_mode: 'pull',
  can_browse: true,
  config: { es_url: 'https://es:9200', data_view_pattern: 'logs-*' },
  configured_secrets: ['es_api_key'],
  updated_at: '2026-12-13T01:00:00Z',
};

const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';

/**
 * The server: `POST /api/sources` keeps the revision check and answers without the list's
 * server-computed `can_browse`; `listed()` is the source as `GET /api/sources` reads it.
 */
function revisionServer() {
  const { can_browse: _browse, ...first } = PULL;
  let stored: SourceInstance = first;
  let n = 0;
  const bodies: Record<string, unknown>[] = [];
  h.saveSourceAtomic.mockImplementation(async (body: Record<string, unknown>) => {
    bodies.push(body);
    if (body.expected_updated_at !== undefined && body.expected_updated_at !== stored.updated_at) {
      throw new ApiError(409, 'changed', { detail: { code: 'source_changed', message: CHANGED, updated_at: stored.updated_at } });
    }
    n += 1;
    stored = { ...stored, display_name: body.display_name as string, enabled: body.enabled as boolean, updated_at: `2026-12-24T10:00:0${n}.000001+00:00` };
    return { ok: true, sources: [{ ...stored }] };
  });
  return { bodies, listed: (): SourceInstance => ({ ...stored, can_browse: true }) };
}

/** The list reads: the first lands at once; each later one waits until the test lands or fails it. */
function heldReads() {
  const waiting: { resolve: (v: { sources: SourceInstance[] }) => void; reject: (e: unknown) => void }[] = [];
  h.listSources.mockResolvedValueOnce({ sources: [PULL] });
  h.listSources.mockImplementation(
    () => new Promise((resolve, reject) => waiting.push({ resolve, reject })),
  );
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

async function openConfiguration() {
  await act(async () => {
    window.location.hash = '#/sources?sourceId=es-1&tab=configuration';
  });
  return screen.findByLabelText('Display name', undefined, { timeout: 4000 });
}

async function renameAndSave(value: string) {
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value } });
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  });
}

/** Leaves the source page through All sources (nothing is unsaved, so nothing asks). */
async function leave() {
  await act(async () => {
    fireEvent.click(screen.getByRole('link', { name: 'All sources' }));
  });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() => expect(screen.queryByTestId('source-page-header')).toBeNull());
}

async function leaveToList() {
  await leave();
  return screen.findByRole('table', { name: 'Sources' });
}

// I43: a source's page is a lazy chunk. Load it once before the file, so a case's one second
// wait for its form never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/sources/SourcePage');
});

beforeEach(() => {
  window.location.hash = '#/sources';
  vi.mocked(api.listConnectors).mockResolvedValue({ connectors: [ES] } as never);
  h.listSources.mockReset();
  h.saveSourceAtomic.mockReset();
  h.upsertSource.mockReset();
  window.localStorage.clear();
});

afterEach(() => {
  window.location.hash = '';
});

describe('the Sources route inside the save window (I31)', () => {
  it('reads the saved source after the page is opened again before the reload lands', async () => {
    const server = revisionServer();
    const reads = heldReads();
    renderRoute();
    expect(await screen.findByRole('table', { name: 'Sources' })).toBeInTheDocument();
    await openConfiguration();
    await renameAndSave('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', PULL.updated_at);
    // The save's list reload is still waiting.
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    // Leave: the Sources list shows the saved name in the window.
    const table = await leaveToList();
    expect(within(table).getByRole('link', { name: 'Prod ES renamed' })).toBeInTheDocument();
    expect(within(table).queryByRole('link', { name: 'Prod ES' })).toBeNull();
    // Come back: the page is mounted afresh and reads the saved source.
    const field = await openConfiguration();
    expect(field).toHaveValue('Prod ES renamed');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    // More actions keeps Open in Logs: the list's can_browse is kept (ruling I42, VSRC4-1). The
    // button alone renders for any manager, so the menu is opened and its item read.
    const more = screen.getByRole('button', { name: 'More actions for Prod ES renamed' });
    await act(async () => {
      fireEvent.keyDown(more, { key: 'Enter' });
    });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Open in Logs' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(menu, { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // The second save carries the first save's revision and is accepted.
    await renameAndSave('Prod ES renamed again');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', '2026-12-24T10:00:01.000001+00:00');
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it('keeps the saved source when a read that started before the save lands after it, or the reload fails', async () => {
    const server = revisionServer();
    const reads = heldReads();
    renderRoute();
    expect(await screen.findByRole('table', { name: 'Sources' })).toBeInTheDocument();
    // A Refresh started before the save, still waiting. I57: the table draws while the first
    // read is in flight and Refresh is disabled until it lands, so the press waits for that.
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/ })).toBeEnabled());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    });
    await waitFor(() => expect(reads).toHaveLength(1));
    await openConfiguration();
    await renameAndSave('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await waitFor(() => expect(reads).toHaveLength(2));
    // The older read lands with the source from before the save, then the save's reload fails.
    await act(async () => {
      reads[0].resolve({ sources: [{ ...PULL }] });
    });
    // The source page still reads the saved source.
    expect(within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 })).toHaveTextContent('Prod ES renamed');
    await act(async () => {
      reads[1].reject(new Error('The list could not be read.'));
    });
    // Leave and come back after both: the page is mounted afresh and reads the saved source.
    await leave();
    expect(await openConfiguration()).toHaveValue('Prod ES renamed');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    await renameAndSave('Prod ES renamed again');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', '2026-12-24T10:00:01.000001+00:00');
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    // A read with the saved source, then someone else's newer change, is read as it lands.
    await waitFor(() => expect(reads.length).toBeGreaterThanOrEqual(3));
    await act(async () => {
      reads[reads.length - 1].resolve({ sources: [{ ...server.listed(), display_name: 'Renamed by someone else', updated_at: '2026-12-24T11:00:00.000001+00:00' }] });
    });
    await waitFor(() =>
      expect(within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 })).toHaveTextContent('Renamed by someone else'),
    );
  });
});
