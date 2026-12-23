/**
 * Sources list (Round 19 SRC, sources SPEC 5.1 and 7.2 "SourcesList"). Fully mocked.
 *
 * Status words in order with the server's reason under Error, Silent and a warning finding,
 * "Listening" for a push source that received nothing (never "Connection failed"); "Last
 * test" with "Changed since"; the hourly sparkline; the key banners with their "Open"
 * links; the KPI strip ("Cases opened", "Need attention"); everything in one frame (no
 * row before health answers); stacked rows at phone width; the Add flow (no editor
 * dialog); the Demo notice; the "Role not declared" badge; names that open the page.
 *
 * Round 21 SRC part 2 (SPEC 6.4, 6.5): Browse connectors in Demo mode, for a viewer without
 * Manage sources and on the empty page; the type cell's mark without a chip; a preset's category
 * mark; a `preset_id` of another base type ignored.
 */
import * as React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';

const {
  listConnectorsMock,
  listSourcesMock,
  sourcesHealthMock,
  sourcesCoverageMock,
  upsertSourceMock,
  demoStatusMock,
  deleteSourceMock,
  routingMock,
  perms,
} = vi.hoisted(() => ({
  perms: { deny: new Set<string>() },
  listConnectorsMock: vi.fn(),
  listSourcesMock: vi.fn(),
  sourcesHealthMock: vi.fn(),
  sourcesCoverageMock: vi.fn(),
  upsertSourceMock: vi.fn(),
  demoStatusMock: vi.fn(),
  deleteSourceMock: vi.fn(),
  routingMock: vi.fn(),
}));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {},
    request: vi.fn(),
    api: {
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
      demo: { status: demoStatusMock },
      listConnectors: listConnectorsMock,
      listSources: listSourcesMock,
      sourcesHealth: sourcesHealthMock,
      sourcesCoverage: sourcesCoverageMock,
      upsertSource: upsertSourceMock,
      deleteSource: deleteSourceMock,
    },
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: routingMock }));
// Every grant allowed (auth off) unless a case denies one.
vi.mock('@/soc/components/Can', async () => {
  const actual = await vi.importActual<typeof import('@/soc/components/Can')>('@/soc/components/Can');
  const allowed = (r: string, a: string) => !perms.deny.has(`${r}:${a}`);
  return {
    ...actual,
    useCan: allowed,
    Can: ({ resource, action, fallback = null, children }: { resource: string; action: string; fallback?: React.ReactNode; children: React.ReactNode }) => (
      <>{allowed(resource, action) ? children : fallback}</>
    ),
  };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() }, Toaster: () => null }));
vi.mock('@/soc/sources/add/AddSourceFlow', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="add-flow-stub">Add a source</div> : null),
}));

import { ThemeProvider } from '../../theme';
import { PrefsProvider } from '../../prefs';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import { TooltipProvider } from '@/ui/tooltip';
import Sources from '../Sources';
import type { ConnectorManifest, SourceCoverage, SourceHealthRow, SourceInstance } from '@/lib/types';

const CONNECTORS = [
  { source_type: 'elasticsearch', display_name: 'Elasticsearch', category: 'siem', ingest_modes: ['pull'] },
  { source_type: 'webhook', display_name: 'Webhook', category: 'transport', ingest_modes: ['push_http'] },
] as unknown as ConnectorManifest[];

const SOURCES: SourceInstance[] = [
  { id: 'es-1', source_type: 'elasticsearch', display_name: 'Prod ES', enabled: true, is_primary: true, ingest_mode: 'pull', can_browse: true, config: {} },
  { id: 'es-2', source_type: 'elasticsearch', display_name: 'Broken ES', enabled: true, ingest_mode: 'pull', config: {} },
  { id: 'es-3', source_type: 'elasticsearch', display_name: 'Quiet ES', enabled: true, ingest_mode: 'pull', config: {} },
  { id: 'wh-1', source_type: 'webhook', display_name: 'Webhook Ingest', enabled: true, ingest_mode: 'push_http', config: {} },
];

const base = (id: string, patch: Partial<SourceHealthRow>): SourceHealthRow => ({
  source_id: id,
  source_name: SOURCES.find((s) => s.id === id)?.display_name ?? id,
  source_type: 'elasticsearch',
  enabled: true,
  is_primary: false,
  ingest_mode: 'pull',
  kind: 'pull',
  can_browse: true,
  buffer_depth: 0,
  last_poll_millis: 0,
  ...patch,
});

const HEALTH: SourceHealthRow[] = [
  base('es-1', {
    last_poll_ok: true,
    events_24h: 1200,
    volume_24h: Array.from({ length: 24 }, (_, i) => i * 2),
    config_hash: 'bbbb',
    last_test: { finished_at: new Date().toISOString(), overall: 'warnings', counts: { warn: 2 }, config_hash: 'aaaa', stale: false },
    findings: [{ level: 'warning', code: 'events_role_alerts', sentence: "This feed's role is Events, but 80% of its documents are alerts." }],
  }),
  base('es-2', {
    last_poll_ok: true,
    status_reason: 'Its key has more access than Agentic SOC allows.',
    findings: [{ level: 'error', code: 'key_too_powerful', sentence: 'Its key has more access than Agentic SOC allows.' }],
    key_posture: { status: 'too_powerful', reasons: [], sentence: '', via: 'check' },
    secret_lost: ['es_api_key'],
  }),
  base('es-3', { last_poll_ok: true, silent: true }),
  base('wh-1', { kind: 'push', ingest_mode: 'push_http', source_type: 'webhook', receiver: { state: 'route', restarts: 0, auth_failures: 0 } }),
];

const COVERAGE: SourceCoverage = {
  sources_total: 4,
  sources_enabled: 4,
  sources_silent: 1,
  events_per_min: 12,
  alerts_triaged_24h: 7,
  worst_last_event_seconds: 300,
  events_24h: 1200,
  cases_opened_24h: 7,
};

function renderSources(onNavigate = vi.fn()) {
  render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <Sources onNavigate={onNavigate} />
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
  return onNavigate;
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  listConnectorsMock.mockReset().mockResolvedValue({ connectors: CONNECTORS });
  listSourcesMock.mockReset().mockResolvedValue({ sources: SOURCES });
  sourcesHealthMock.mockReset().mockResolvedValue({ sources: HEALTH });
  sourcesCoverageMock.mockReset().mockResolvedValue(COVERAGE);
  upsertSourceMock.mockReset().mockResolvedValue({ ok: true, sources: SOURCES });
  demoStatusMock.mockReset().mockResolvedValue({ mode: 'off', active: false, run_id: null });
  deleteSourceMock.mockReset().mockResolvedValue({ ok: true, sources: [] });
  routingMock.mockReset().mockResolvedValue({ mode: 'signal', undeclared: [{ source_id: 'es-3' }] });
  perms.deny = new Set();
  window.localStorage.clear();
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe('Sources list (Round 19)', () => {
  it('reads each status in words with the server reason underneath', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    expect(screen.getByTestId('source-status-es-2')).toHaveTextContent('Error');
    expect(screen.getAllByText('Its key has more access than Agentic SOC allows.').length).toBeGreaterThan(0);
    expect(screen.getByTestId('source-status-es-3')).toHaveTextContent('Silent');
    expect(screen.getByTestId('source-status-wh-1')).toHaveTextContent('Listening');
    expect(screen.getByTestId('source-status-es-1')).toHaveTextContent('Active');
    expect(screen.getByText("This feed's role is Events, but 80% of its documents are alerts.")).toBeInTheDocument();
    expect(screen.queryByText(/Connection failed/)).toBeNull();
  });

  it('sorts problems first', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    const names = within(screen.getByRole('table', { name: 'Sources' }))
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(names.slice(0, 2)).toEqual(['Broken ES', 'Quiet ES']);
  });

  it('shows the last test with Changed since, and Not tested', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    expect(screen.getByTestId('source-last-test-es-1')).toHaveTextContent('2 warnings');
    expect(screen.getByTestId('source-last-test-es-1')).toHaveTextContent('changed since');
    expect(screen.getByTestId('source-last-test-wh-1')).toHaveTextContent('Not tested');
  });

  it('draws the last 24 hours as a named sparkline', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    expect(screen.getByRole('img', { name: 'Events per hour, last 24 hours: 552 in all' })).toBeInTheDocument();
  });

  it('raises the key banners with an Open link for each source', async () => {
    const onNavigate = renderSources();
    const banners = await screen.findByTestId('sources-key-banners');
    expect(banners).toHaveTextContent('1 source uses a key with more access than Agentic SOC allows.');
    expect(banners).toHaveTextContent('1 source lost its key when the backend restarted.');
    fireEvent.click(within(banners).getAllByRole('button', { name: 'Open Broken ES' })[0]);
    expect(onNavigate).toHaveBeenCalledWith('sources', { sourceId: 'es-2', tab: 'configuration' });
  });

  it('fills the KPI strip with Cases opened and Need attention', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    const strip = screen.getByTestId('coverage-banner');
    expect(within(strip).getByText('Cases opened')).toBeInTheDocument();
    expect(within(strip).queryByText('Alerts triaged')).toBeNull();
    expect(screen.getByTestId('kpi-coverage-alerts')).toHaveTextContent('7');
    expect(screen.getByTestId('kpi-coverage-silent')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-coverage-silent')).toHaveTextContent('1 with errors, 1 silent');
    expect(screen.getByTestId('kpi-coverage-events')).toHaveTextContent('1,200');
  });

  it('lands in one frame: no row until the health answers too', async () => {
    let releaseHealth: (v: unknown) => void = () => undefined;
    sourcesHealthMock.mockReturnValue(new Promise((r) => (releaseHealth = r)));
    renderSources();
    // The other reads answer while health waits; let them land inside act.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText('Prod ES')).toBeNull();
    await act(async () => {
      releaseHealth({ sources: HEALTH });
    });
    await screen.findByText('Prod ES');
    expect(screen.getByTestId('source-status-es-2')).toHaveTextContent('Error');
  });

  it('opens a source page from its name and the Add flow from Add source (no editor dialog)', async () => {
    const onNavigate = renderSources();
    const link = await screen.findByRole('link', { name: 'Prod ES' });
    expect(link).toHaveAttribute('href', '#/sources?sourceId=es-1');
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledWith('sources', { sourceId: 'es-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Add source' }));
    expect(await screen.findByTestId('add-flow-stub')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Add a source/ })).toBeNull();
  });

  it('marks a source whose feeds declare no role', async () => {
    renderSources();
    await screen.findByText('Quiet ES');
    expect(screen.getByText('Role not declared')).toBeInTheDocument();
  });

  it('lists every source without the badge when the routing read fails', async () => {
    routingMock.mockReset().mockRejectedValue(new Error('403'));
    renderSources();
    await screen.findByText('Quiet ES');
    expect(screen.getByText('Prod ES')).toBeInTheDocument();
    expect(screen.queryByText('Role not declared')).toBeNull();
  });

  it('the inline switch round-trips through the upsert', async () => {
    renderSources();
    await screen.findByText('Prod ES');
    fireEvent.click(screen.getByRole('switch', { name: 'Prod ES turned on' }));
    await waitFor(() => expect(upsertSourceMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'es-1', enabled: false })));
  });

  it('stacks rows below 768px instead of a sideways table', async () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    renderSources();
    const rows = await screen.findByTestId('sources-rows');
    expect(within(rows).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByRole('table', { name: 'Sources' })).toBeNull();
  });

  it('in Demo mode says the sources are managed and offers no Add source', async () => {
    listSourcesMock.mockResolvedValue({ sources: SOURCES.map((s) => ({ ...s, demo: true })) });
    renderSources();
    expect(await screen.findByTestId('sources-demo-fixed')).toHaveTextContent('Demo mode: These sources are managed for you.');
    expect(screen.queryByRole('button', { name: 'Add source' })).toBeNull();
  });

  it('in Demo mode offers Browse connectors, which says why nothing can be connected', async () => {
    listSourcesMock.mockResolvedValue({ sources: SOURCES.map((s) => ({ ...s, demo: true })) });
    renderSources();
    expect(await screen.findByTestId('sources-demo-fixed')).toHaveTextContent(
      'These sources are managed for you. Browse connectors to see what Agentic SOC can connect.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Browse connectors' }));
    expect(await screen.findByTestId('browse-reason')).toHaveTextContent('Demo mode manages the sources, so nothing here can be connected now.');
  });
});

describe('Sources list, Round 21 (SRC part 2)', () => {
  it('offers Browse connectors instead of Add source to a viewer without Manage sources', async () => {
    perms.deny = new Set(['sources:manage']);
    renderSources();
    await screen.findByText('Prod ES');
    expect(screen.queryByRole('button', { name: 'Add source' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Browse connectors' }));
    expect(await screen.findByTestId('browse-reason')).toHaveTextContent('Ask a SOC administrator to connect one.');
  });

  it('offers Browse connectors on the empty page to a viewer without Manage sources', async () => {
    perms.deny = new Set(['sources:manage']);
    listSourcesMock.mockResolvedValue({ sources: [] });
    sourcesHealthMock.mockResolvedValue({ sources: [] });
    renderSources();
    expect(await screen.findByText('Connect your first source')).toBeInTheDocument();
    expect(screen.getByText('Ask a SOC administrator to connect a source.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Browse connectors' })).toBeInTheDocument();
  });

  it("draws the type cell's mark without a chip, and a preset's category mark", async () => {
    const PRESETS = [
      { ...CONNECTORS[0] },
      {
        ...CONNECTORS[1],
        presets: [{ id: 'suricata-eve-http', name: 'Suricata EVE JSON (HTTP)', category: 'ids', base_type: 'webhook' }],
      },
    ] as unknown as ConnectorManifest[];
    listConnectorsMock.mockResolvedValue({ connectors: PRESETS });
    listSourcesMock.mockResolvedValue({
      sources: [
        { ...SOURCES[0], config: { preset_id: 'suricata-eve-http' } },
        SOURCES[1],
        SOURCES[2],
        { ...SOURCES[3], config: { preset_id: 'suricata-eve-http' } },
      ],
    });
    renderSources();
    const table = await screen.findByRole('table', { name: 'Sources' });
    await within(table).findByText('Prod ES');
    const marks = Array.from(table.querySelectorAll<SVGElement>('svg[data-source-mark], svg[data-category-mark]'));
    expect(marks.length).toBeGreaterThan(0);
    // No bordered chip around any mark.
    marks.forEach((mark) => expect(mark.parentElement?.className ?? '').not.toMatch(/\bborder\b/));
    // The webhook source started from the Suricata preset shows the IDS category mark; the
    // Elasticsearch source naming a webhook preset keeps its own connector mark (SRC-D2).
    const hookRow = within(table).getByText('Webhook Ingest').closest('tr') as HTMLElement;
    expect(hookRow.querySelector('svg[data-category="ids"]')).not.toBeNull();
    const esRow = within(table).getByText('Prod ES').closest('tr') as HTMLElement;
    expect(esRow.querySelector('svg[data-category-mark]')).toBeNull();
    expect(esRow.querySelector('svg[data-source-mark]')).not.toBeNull();
  });
});
