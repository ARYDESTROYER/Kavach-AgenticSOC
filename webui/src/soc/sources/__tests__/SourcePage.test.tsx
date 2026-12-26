/**
 * Round 19 SRC (sources SPEC 5.2, 7.2 "SourcePage"): the source page. Tabs per kind, the
 * deep-linked tab and an unknown tab word or id, Demo read-only, permissions, the 409 and
 * the 422 key refusal on save (the draft kept, nothing saved), the un-fed source's "All
 * data" card with "Split into feeds", and the Overview figures.
 *
 * Round 21 SRC part 2 (SPEC 6.6, 13.2): the page header (the state in its controls, one primary
 * action, the overflow holding the rest, nothing for a viewer with neither grant), the About
 * panel's rows, Started from and the unknown preset sentence, the held and read position rows
 * on the Overview and the Feeds tab, and chart labels without the zone under a caption with it.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import type { ConnectorManifest, SourceHealthRow, SourceInstance } from '@/lib/types';
import type { SourceInsights } from '@/lib/types-sources';

const { perms, insightsMock, reportMock, routingMock, saveMock, runMock, logsMock } = vi.hoisted(() => ({
  perms: { current: new Set<string>(['sources:read', 'sources:manage', 'cases:read', 'audit:view']) },
  insightsMock: vi.fn(),
  reportMock: vi.fn(),
  routingMock: vi.fn(),
  saveMock: vi.fn(),
  runMock: vi.fn(),
  logsMock: vi.fn(),
}));

vi.mock('@/soc/components/Can', () => ({
  useCan: (r: string, a: string) => perms.current.has(`${r}:${a}`),
  Can: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return {
    ...actual,
    getSourceInsights: insightsMock,
    getSourceTestReport: reportMock,
    saveSourceAtomic: saveMock,
    runSourceTestGroup: runMock,
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: routingMock }));
vi.mock('@/lib/api-audit', () => ({ listAuditPage: vi.fn().mockResolvedValue({ records: [], next_cursor: null }) }));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, sourceLogs: logsMock, upsertSource: vi.fn(), deleteSource: vi.fn(), updateSecrets: vi.fn() } };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() } }));

import { api } from '@/lib/api';
import { toast } from 'sonner';
import { TOAST_CLEARANCE_VAR } from '@/soc/hooks/useToastClearance';
import { RouterProvider } from '@/soc/router';
import SourcePage from '../SourcePage';
import { ELASTIC, SYSLOG, WINDOWS } from './preset-fixtures';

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
const HOOK = { source_type: 'webhook', display_name: 'Webhook', category: 'transport', ingest_modes: ['push_http'], auth_fields: [], config_fields: [] } as unknown as ConnectorManifest;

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
const PUSH: SourceInstance = { id: 'wh-1', source_type: 'webhook', display_name: 'Hook', enabled: true, ingest_mode: 'push_http', config: {} };
const HEALTH: Record<string, SourceHealthRow> = {
  'es-1': {
    source_id: 'es-1', source_name: 'Prod ES', source_type: 'elasticsearch', enabled: true, is_primary: false, ingest_mode: 'pull',
    kind: 'pull', can_browse: true, buffer_depth: 0, last_poll_millis: 0, last_poll_ok: true, events_24h: 240, events_per_min: 0.2,
    secret_lost: ['es_api_key'],
  },
  'wh-1': { source_id: 'wh-1', source_name: 'Hook', source_type: 'webhook', enabled: true, is_primary: false, ingest_mode: 'push_http', kind: 'push', can_browse: false, buffer_depth: 0, last_poll_millis: 0 },
};
const INSIGHTS: SourceInsights = {
  source_id: 'es-1',
  generated_at: '2026-12-13T03:00:00Z',
  demo: false,
  volume: {
    available: true,
    reason: null,
    unit: 'ingested',
    total_24h: 240,
    total_7d: 1500,
    history_days: 2,
    role_split: { available: false, complete: false },
    buckets: Array.from({ length: 168 }, (_, i) => ({
      start: new Date(Date.UTC(2026, 11, 6, i)).toISOString(),
      count: 10,
      usual_low: null,
      usual_mid: null,
      usual_high: null,
      alerts: null,
      events: null,
    })),
  },
  polls: { available: true, reason: null, ticks: 3, success: 2, partial: 0, failure: 1, at_least: false, hourly: Array.from({ length: 24 }, () => ({ success: 1, partial: 0, failure: 0 })) },
  cases: { available: true, reason: null, zone: 'UTC', opened_7d: 4, open_now: 2, event_activity_open: null, auto_closed_7d: 1, by_verdict: { false_positive: 3 }, per_day: [{ day: '13 Dec 2026', count: 4, auto_closed: 1, open_now: 2 }] },
  feeds: [{ feed_id: '', pattern: 'logs-*', label: 'All data', role: 'legacy', enabled: true, auto_investigate: true, interval_s: 30, cursor_key: 'es-1:primary', cursor_millis: null, lag_seconds: null }],
  last_test: null,
  key_posture: null,
  receiver: null,
};

/** Renders the page and lets its first reads (insights, the stored report) settle inside act. */
async function renderPage(props: Partial<React.ComponentProps<typeof SourcePage>> = {}) {
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(
      <SourcePage sourceId="es-1" sources={[PULL, PUSH]} connectors={[ES, HOOK]} health={HEALTH} reload={vi.fn()} loading={false} {...props} />,
    );
  });
  return result;
}

beforeEach(() => {
  perms.current = new Set(['sources:read', 'sources:manage', 'cases:read', 'audit:view']);
  insightsMock.mockReset().mockResolvedValue(INSIGHTS);
  reportMock.mockReset().mockResolvedValue(null);
  routingMock.mockReset().mockResolvedValue({ mode: 'signal', undeclared: [{ source_id: 'es-1' }] });
  saveMock.mockReset();
  runMock.mockReset();
  logsMock.mockReset().mockResolvedValue({ source_id: 'es-1', mode: 'search', count: 0, logs: [] });
});

describe('SourcePage', () => {
  it('shows seven tabs for a pull source and five for a push source', async () => {
    const { unmount } = await renderPage();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Feeds', 'Fields', 'Events', 'Test', 'Configuration', 'History']);
    unmount();
    await renderPage({ sourceId: 'wh-1' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Events', 'Test', 'Configuration', 'History']);
  });

  it('opens the linked tab, and Overview for a word it does not know', async () => {
    const { unmount } = await renderPage({ tab: 'test' });
    expect(screen.getByRole('tab', { name: 'Test' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('This source has not been tested yet.')).toBeInTheDocument();
    unmount();
    await renderPage({ tab: 'nonsense' });
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says an unknown source does not exist', async () => {
    await renderPage({ sourceId: 'gone' });
    expect(screen.getByText('This source does not exist or was removed.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to sources' })).toBeInTheDocument();
  });

  it('draws the Overview figures and marks a source whose role is not declared', async () => {
    await renderPage();
    expect(await screen.findByText('Ingested events')).toBeInTheDocument();
    const role = screen.getByTestId('source-role');
    expect(within(role).getByText('Not declared')).toBeInTheDocument();
    expect(within(role).getByRole('button', { name: 'Choose in Configuration' })).toBeInTheDocument();
    expect(screen.getByText(/Not enough history for a usual range yet \(2 of 4 days\)./)).toBeInTheDocument();
    expect(screen.getByText(/2 succeeded, 0 partial, 1 failed/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Ingested events per hour' })).toBeInTheDocument();
  });

  it('shows the un-fed source as one All data card with Split into feeds', async () => {
    await renderPage({ tab: 'feeds' });
    expect(await screen.findByText('All data (no feeds configured)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Split into feeds' })).toBeInTheDocument();
  });

  it('keeps the draft and offers Reload when someone saved first (409)', async () => {
    saveMock.mockRejectedValue(
      new ApiError(409, 'changed', { detail: { code: 'source_changed', message: 'Someone changed this source after you opened it. Reload it to see their changes.', updated_at: 'x' } }),
    );
    await renderPage({ tab: 'configuration' });
    const name = screen.getByLabelText('Display name');
    fireEvent.change(name, { target: { value: 'Prod ES renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone changed this source after you opened it.')).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'es-1', expected_updated_at: '2026-12-13T01:00:00Z', display_name: 'Prod ES renamed' }));
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('shows a refused key with the server findings and saves nothing (D9)', async () => {
    saveMock.mockRejectedValue(
      new ApiError(422, 'refused', {
        detail: {
          code: 'source_key_too_powerful',
          message: 'This key has more access than Agentic SOC allows.',
          findings: ['This credential is the elastic superuser.'],
          remediation: 'Create a read-only API key.',
        },
      }),
    );
    await renderPage({ tab: 'configuration' });
    fireEvent.change(screen.getByLabelText(/^API key/), { target: { value: 'elastic-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByText('This key has more access than Agentic SOC allows.');
    const box = alert.closest('[role="alert"]') as HTMLElement;
    expect(within(box).getByText('This credential is the elastic superuser.')).toBeInTheDocument();
    expect(within(box).getByText('Nothing was saved.')).toBeInTheDocument();
    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ secrets: { es_api_key: 'elastic-key' } }));
  });

  it('says a key lost at restart must be entered again', async () => {
    await renderPage({ tab: 'configuration' });
    expect(screen.getByText('Enter again (lost at restart)')).toBeInTheDocument();
  });

  it('is read only in Demo mode, with the notice and nothing in the menu that changes the source', async () => {
    const user = userEvent.setup();
    await renderPage({ tab: 'configuration', sources: [{ ...PULL, demo: true }] });
    expect(screen.getByText('This source is managed for you. Its settings cannot be changed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    // SRC-D28 with UIG2 H3 (SRC2 X10): Test now is the primary and the one secondary, Open in
    // Logs, is a ghost button; there is no one-item menu and nothing that changes the source.
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
    const actions = screen.getByTestId('source-page-actions');
    expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Test now', 'Open in Logs']);
    void user;
  });

  it('shows a Demo push source as a read-only summary, never a connector form (SRC-C6, SRC-X8)', async () => {
    const splunk = {
      id: 'demo-splunk', source_type: 'splunk', display_name: 'Splunk Enterprise Security (HEC)', enabled: true,
      ingest_mode: 'push_http', demo: true, protocol: 'HEC / HTTPS', config: { protocol: 'HEC / HTTPS', format: 'Splunk HEC JSON' },
    } as unknown as SourceInstance;
    const wazuh = { ...splunk, id: 'demo-wazuh', source_type: 'wazuh', display_name: 'Wazuh Manager' } as SourceInstance;
    const WAZUH = { ...ES, source_type: 'wazuh', display_name: 'Wazuh indexer' } as ConnectorManifest;
    const { unmount } = await renderPage({ sourceId: 'demo-splunk', tab: 'configuration', sources: [splunk] });
    expect(screen.getByText('This source is managed for you. Its settings cannot be changed.')).toBeInTheDocument();
    expect(screen.queryByText(/not known to this backend/)).toBeNull();
    expect(screen.getByText('HTTP push (simulated)')).toBeInTheDocument();
    unmount();
    await renderPage({ sourceId: 'demo-wazuh', tab: 'configuration', sources: [wazuh], connectors: [WAZUH, HOOK] });
    expect(screen.getByTestId('demo-source-summary')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Elasticsearch URL|API key/)).toBeNull();
  });

  it('says which kind of Demo source it is, never that a simulated sender is never polled (SRC-X7)', async () => {
    insightsMock.mockResolvedValue({ ...INSIGHTS, demo: true });
    const { unmount } = await renderPage({ sources: [{ ...PULL, demo: true }, PUSH] });
    await screen.findByText('Ingested events');
    expect(screen.getByText('This source holds a fixed copy of events. Demo mode never polls it into cases.')).toBeInTheDocument();
    expect(screen.queryByText(/its events become cases/)).toBeNull();
    unmount();
    await renderPage({ sourceId: 'wh-1', sources: [PULL, { ...PUSH, demo: true }] });
    await screen.findByText('This sender is simulated; its events become cases.');
    expect(screen.queryByText(/never polls it into cases/)).toBeNull();
    // The notice's own label says Demo mode; the sentence does not repeat it.
    expect(screen.queryByText(/^Demo mode simulates/)).toBeNull();
  });

  it('says the reason once, words verdicts and counts hosts honestly (SRC-X9, X11, C9)', async () => {
    const failing = {
      ...HEALTH,
      'es-1': {
        ...HEALTH['es-1'],
        last_poll_ok: false,
        status_reason: 'The server refused the connection.',
        findings: [{ level: 'error', code: 'poll_failed', sentence: 'The server refused the connection.' }],
      },
    } as Record<string, SourceHealthRow>;
    insightsMock.mockResolvedValue({
      ...INSIGHTS,
      cases: { ...INSIGHTS.cases, by_verdict: { FALSE_POSITIVE: 3, NEEDS_HUMAN: 1 } },
      last_test: { finished_at: '2026-12-13T02:00:00Z', overall: 'problems', counts: {}, config_hash: 'h', stale: false, hosts_24h: null, hosts_quiet: null, actor: 'alice', complete: true },
    });
    await renderPage({ health: failing });
    await screen.findByText('Ingested events');
    const statusPanel = screen.getByTestId('source-about');
    expect(within(statusPanel).getAllByText('The server refused the connection.')).toHaveLength(1);
    expect(screen.getByText('False positive')).toBeInTheDocument();
    expect(screen.queryByText('FALSE POSITIVE')).toBeNull();
    expect(screen.getByText('not counted')).toBeInTheDocument();
    expect(screen.getByText('the last test did not count them')).toBeInTheDocument();
  });

  it('asks for the key when the saved address changes and sends nothing (S17, SRC-C1)', async () => {
    await renderPage({ tab: 'configuration' });
    fireEvent.change(screen.getByLabelText(/^Elasticsearch URL/), { target: { value: 'https://attacker.example:9200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter the API key (read-only) for this address. A saved key is never sent to a new address.')).toBeInTheDocument();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('without the manage permission offers no Test now, no save and no fixes', async () => {
    perms.current = new Set(['sources:read']);
    await renderPage({ tab: 'configuration' });
    expect(screen.queryByRole('button', { name: 'Test now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText(/needs the Manage sources permission/)).toBeInTheDocument();
  });

  it('asks before leaving with unsaved changes through the All sources link', async () => {
    window.location.hash = '#/sources?sourceId=es-1&tab=configuration';
    await act(async () => {
      render(
        <RouterProvider>
          <SourcePage sourceId="es-1" tab="configuration" sources={[PULL, PUSH]} connectors={[ES, HOOK]} health={HEALTH} reload={vi.fn()} loading={false} />
        </RouterProvider>,
      );
    });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Changed' } });
    const link = screen.getByRole('link', { name: 'All sources' });
    expect(fireEvent.click(link)).toBe(false);
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeInTheDocument();
    expect(screen.getByText('Your changes to this source will be lost.')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/sources?sourceId=es-1&tab=configuration');
    // Keep editing keeps the draft and returns focus to the link that asked.
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByLabelText('Display name')).toHaveValue('Changed');
    await waitFor(() => expect(screen.getByRole('link', { name: 'All sources' })).toHaveFocus());
  });

  it('follows All sources without asking when nothing is unsaved', async () => {
    window.location.hash = '#/sources?sourceId=es-1&tab=configuration';
    await act(async () => {
      render(
        <RouterProvider>
          <SourcePage sourceId="es-1" tab="configuration" sources={[PULL, PUSH]} connectors={[ES, HOOK]} health={HEALTH} reload={vi.fn()} loading={false} />
        </RouterProvider>,
      );
    });
    fireEvent.click(screen.getByRole('link', { name: 'All sources' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(window.location.hash).toBe('#/sources');
  });

  describe('the header (SRC-D28)', () => {
    it('puts the state in the controls, Test now as the one primary and the rest in the overflow', async () => {
      const user = userEvent.setup();
      await renderPage();
      const header = screen.getByTestId('source-page-header');
      expect(within(header).getByRole('heading', { level: 1, name: 'Prod ES' })).toBeInTheDocument();
      expect(within(header).getByRole('link', { name: 'All sources' })).toHaveAttribute('href', '#/sources');
      expect(within(header).getByTestId('source-page-status')).toBeInTheDocument();
      const actions = within(header).getByTestId('source-page-actions');
      expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim() || b.getAttribute('aria-label'))).toEqual([
        'Test now',
        'More actions for Prod ES',
      ]);
      await user.click(within(actions).getByRole('button', { name: 'More actions for Prod ES' }));
      const menu = await screen.findByRole('menu');
      expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual([
        'Open in Logs',
        'Make primary',
        'Turn off',
        'Remove source',
      ]);
      // The chip, the meta line and the title badges are gone.
      expect(header.querySelector('[data-source-mark]')).toBeNull();
      expect(within(header).queryByText('Role not declared')).toBeNull();
    });

    it('offers Open in Logs as the primary without manage, and nothing with neither grant', async () => {
      perms.current = new Set(['sources:read']);
      const { unmount } = await renderPage();
      const actions = screen.getByTestId('source-page-actions');
      expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Open in Logs']);
      unmount();
      await renderPage({ sources: [{ ...PULL, can_browse: false }, PUSH] });
      expect(screen.queryByTestId('source-page-actions')).toBeNull();
      expect(screen.getByTestId('source-page-status')).toBeInTheDocument();
    });
  });

  describe('the About panel (SPEC 6.6)', () => {
    it('lists the connector, how it ingests, Primary and Last test', async () => {
      await renderPage({ sources: [{ ...PULL, is_primary: true }, PUSH] });
      await screen.findByText('Ingested events');
      const about = screen.getByTestId('source-about');
      expect(within(about).getByText('Elasticsearch')).toBeInTheDocument();
      expect(within(about).getByText('Pulls every 30 seconds')).toBeInTheDocument();
      expect(within(about).getByText('This is the primary source.')).toBeInTheDocument();
      expect(within(about).getByText('Not tested yet')).toBeInTheDocument();
      expect(within(about).queryByTestId('source-started-from')).toBeNull();
    });

    it('says the preset a source started from, or that this version does not include it', async () => {
      const user = userEvent.setup();
      const started = { ...PULL, config: { ...PULL.config, preset_id: WINDOWS.id } };
      const { unmount } = await renderPage({ sources: [started, PUSH], connectors: [ELASTIC, HOOK] });
      const row = await screen.findByTestId('source-started-from');
      expect(within(row).getByText('Windows Security events (Elastic) preset')).toBeInTheDocument();
      await user.click(within(row).getByRole('button', { name: 'Set up the sender' }));
      expect(await screen.findByRole('dialog')).toHaveTextContent('Ship the Security channel with Winlogbeat or Elastic Agent.');
      unmount();
      await renderPage({ sources: [{ ...PULL, config: { ...PULL.config, preset_id: 'gone-preset' } }, PUSH], connectors: [ELASTIC, HOOK] });
      const unknown = await screen.findByTestId('source-started-from');
      expect(unknown).toHaveTextContent('A preset this version does not include');
      expect(within(unknown).getByText('gone-preset').tagName).toBe('CODE');
    });

    it('says events held until their time only when a count is above 0, and At least when a feed says so', async () => {
      const feed = INSIGHTS.feeds[0];
      const held = (count: number, at_least: boolean) => ({ count, at_least, latest_at: '2026-12-13T05:00:00Z', checked_at: '2026-12-13T02:59:00Z' });
      insightsMock.mockResolvedValue({ ...INSIGHTS, feeds: [{ ...feed, held_back: held(0, false), cursor_ahead_seconds: null }] });
      const { unmount } = await renderPage();
      await screen.findByText('Ingested events');
      expect(screen.queryByTestId('source-held-back')).toBeNull();
      expect(screen.queryByTestId('source-read-position')).toBeNull();
      unmount();
      insightsMock.mockResolvedValue({
        ...INSIGHTS,
        feeds: [
          { ...feed, held_back: held(3, false), cursor_ahead_seconds: 7_250 },
          { ...feed, feed_id: 'fw', held_back: held(2, true), cursor_ahead_seconds: 120 },
        ],
      });
      await renderPage();
      expect(await screen.findByTestId('source-held-back')).toHaveTextContent('At least 5 events dated in the future are held until their time.');
      expect(screen.getByTestId('source-read-position')).toHaveTextContent("A feed's read position is 2 hours in the future.");
      expect(within(screen.getByTestId('source-held-back')).getByRole('button', { name: 'See feeds' })).toBeInTheDocument();
    });

    it('labels chart buckets without the zone and names the zone once in the caption', async () => {
      await renderPage();
      await screen.findByText('Ingested events');
      const table = screen.getByRole('table', { name: 'Ingested events per hour' });
      const labels = Array.from(table.querySelectorAll('tbody th, tbody td:first-child')).map((c) => c.textContent ?? '');
      expect(labels.length).toBeGreaterThan(0);
      expect(labels.every((l) => !/UTC|GMT/.test(l))).toBe(true);
      expect(screen.getAllByText(/Times in /).length).toBeGreaterThan(0);
    });
  });

  describe('the Feeds tab rows (FIX hand-off)', () => {
    it('says what a feed holds and where it reads, and nothing when the keys are null or absent', async () => {
      const feed = INSIGHTS.feeds[0];
      insightsMock.mockResolvedValue({
        ...INSIGHTS,
        feeds: [{ ...feed, held_back: { count: 1, at_least: false, latest_at: '2026-12-13T05:00:00Z', checked_at: '2026-12-13T02:59:00Z' }, cursor_ahead_seconds: 600 }],
      });
      const { unmount } = await renderPage({ tab: 'feeds' });
      expect(await screen.findByTestId('feed-held-all')).toHaveTextContent(/^1 event dated more than a minute ahead is held until its time; the latest is dated .+\. Counted .+\.$/);
      expect(screen.getByTestId('feed-ahead-all')).toHaveTextContent('The read position is 10 minutes in the future.');
      unmount();
      insightsMock.mockResolvedValue({ ...INSIGHTS, feeds: [{ ...feed, held_back: null, cursor_ahead_seconds: null }] });
      await renderPage({ tab: 'feeds' });
      await screen.findByText('All data (no feeds configured)');
      expect(screen.queryByTestId('feed-held-all')).toBeNull();
      expect(screen.queryByTestId('feed-ahead-all')).toBeNull();
    });
  });
});

describe('SourcePage, SRC part 2 review fixes', () => {
  const SYS_A = { id: 'sys-a', source_type: 'syslog', display_name: 'Edge firewalls', enabled: true, ingest_mode: 'push_syslog', config: { protocol: 'udp', port: 5514 } } as SourceInstance;
  const SYS_B = { id: 'sys-b', source_type: 'syslog', display_name: 'Core switches', enabled: false, ingest_mode: 'push_syslog', config: { protocol: 'udp', port: 5514 } } as SourceInstance;
  const SYS_HEALTH = {
    'sys-b': { ...HEALTH['wh-1'], source_id: 'sys-b', source_name: 'Core switches', source_type: 'syslog', enabled: false, ingest_mode: 'push_syslog' },
  } as Record<string, SourceHealthRow>;

  it('refuses Turn on in the menu while another enabled syslog source listens on the port (SRC2 C1)', async () => {
    const user = userEvent.setup();
    vi.mocked(api.upsertSource).mockClear();
    await renderPage({ sourceId: 'sys-b', sources: [SYS_A, SYS_B], connectors: [SYSLOG, ES], health: SYS_HEALTH });
    await user.click(screen.getByRole('button', { name: 'More actions for Core switches' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Turn on' }));
    expect(toast.error).toHaveBeenCalledWith('Core switches was not turned on. Edge firewalls already listens on UDP port 5514. Choose another port.');
    expect(api.upsertSource).not.toHaveBeenCalled();
  });

  it('says a taken port under the Port field of Configuration and does not save (SRC2 T3)', async () => {
    const enabledB = { ...SYS_B, enabled: true };
    await renderPage({ sourceId: 'sys-b', tab: 'configuration', sources: [SYS_A, enabledB], connectors: [SYSLOG, ES], health: SYS_HEALTH });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Core switches, renamed' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(screen.getAllByText('Edge firewalls already listens on UDP port 5514. Choose another port.').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Port')).toHaveAttribute('aria-invalid', 'true');
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("reads a push source's role from config.role, and Not declared without one (SRC2 T3)", async () => {
    const { unmount } = await renderPage({ sourceId: 'wh-1', sources: [PULL, { ...PUSH, config: { role: 'events' } }] });
    expect(within(screen.getByTestId('source-role')).getByText('Events')).toBeInTheDocument();
    unmount();
    await renderPage({ sourceId: 'wh-1' });
    expect(within(screen.getByTestId('source-role')).getByText('Not declared')).toBeInTheDocument();
  });

  it('links Not declared to Configuration only for a viewer who manages sources (SRC2 C4)', async () => {
    perms.current = new Set(['sources:read']);
    await renderPage({ sourceId: 'wh-1' });
    const role = screen.getByTestId('source-role');
    expect(within(role).queryByRole('button', { name: 'Choose in Configuration' })).toBeNull();
    expect(within(role).getByText('A SOC administrator can choose it.')).toBeInTheDocument();
  });

  it('writes mixed feed roles in sentence case (SRC2 X15)', async () => {
    const feeds = { index_patterns: [{ pattern: 'a-*', role: 'alerts', enabled: true }, { pattern: 'b-*', role: 'events', enabled: true }] };
    await renderPage({ sources: [{ ...PULL, config: { ...PULL.config, ...feeds } }, PUSH] });
    expect(screen.getByTestId('source-role')).toHaveTextContent('Alerts and events');
  });

  it('never shows the Severity values line for a pull source (SRC2 T3)', async () => {
    const stored = { ...PULL, config: { ...PULL.config, severity_value_map: { '1': 75 } } };
    await renderPage({ tab: 'configuration', sources: [stored, PUSH] });
    expect(screen.queryByTestId('severity-values')).toBeNull();
    expect(screen.queryByText(/^Severity values:/)).toBeNull();
  });

  it('insets the sender sheet like its header and opens it on its title (SRC2 X1)', async () => {
    const user = userEvent.setup();
    const started = { ...PULL, config: { ...PULL.config, preset_id: WINDOWS.id } };
    await renderPage({ sources: [started, PUSH], connectors: [ELASTIC, HOOK] });
    await user.click(within(await screen.findByTestId('source-started-from')).getByRole('button', { name: 'Set up the sender' }));
    const body = await screen.findByTestId('sender-sheet-body');
    expect(body.className).toMatch(/\bpx-6\b/);
    expect(body.className).toMatch(/\bpb-6\b/);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up the sender' })).toHaveFocus());
  });

  it('says a Demo source of a type with no connector is simulated (SRC2 X2)', async () => {
    const entra = { id: 'demo-entra', source_type: 'sentinel', display_name: 'Microsoft Entra ID', enabled: true, ingest_mode: 'push_http', demo: true, config: {} } as unknown as SourceInstance;
    insightsMock.mockResolvedValue({ ...INSIGHTS, demo: true });
    await renderPage({ sourceId: 'demo-entra', sources: [entra] });
    expect(screen.getByTestId('source-about')).toHaveTextContent(/simulated in Demo mode/);
  });
});

/**
 * Ruling I19: the reload window after a save. The page reads its list of sources again after a
 * save, and until that read lands the list still shows the source from before it. Straight after
 * a save the page reads the source the save returned, so "Unsaved changes", the leave guard and
 * the next save's expected revision read it too. The mock server keeps the revision check of
 * `POST /api/sources` (`expected_updated_at` against the stored `updated_at`, else 409).
 */
describe('SourcePage, straight after a save (I19)', () => {
  const CHANGED = 'Someone changed this source after you opened it. Reload it to see their changes.';

  afterEach(() => {
    vi.mocked(api.upsertSource).mockReset();
  });

  /**
   * The Configuration tab saves through `saveSourceAtomic` (`bodies`), the header's Turn on,
   * Turn off and Make primary through `api.upsertSource` (`headerBodies`). Both keep the revision
   * check (a sent `expected_updated_at` other than the stored one answers 409), store the source
   * and give it a new revision, and answer as `POST /api/sources` does, without the
   * server-computed `can_browse` that `GET /api/sources` adds; `current()` is the source as the
   * list reads it, and `change` is someone else's save.
   */
  function revisionServer(initial: SourceInstance) {
    const { can_browse: browse, ...first } = initial;
    let stored: SourceInstance = first;
    let n = 0;
    const bodies: Record<string, unknown>[] = [];
    const headerBodies: Record<string, unknown>[] = [];
    const answers: SourceInstance[] = [];
    const listed = (): SourceInstance => (browse === undefined ? { ...stored } : { ...stored, can_browse: browse });
    const store = (body: Record<string, unknown>) => {
      n += 1;
      stored = {
        ...stored,
        display_name: body.display_name as string,
        enabled: body.enabled as boolean,
        is_primary: body.is_primary as boolean,
        config: body.config as Record<string, unknown>,
        updated_at: `2026-12-24T10:00:0${n}.000001+00:00`,
      };
      answers.push({ ...stored });
      return { ok: true, sources: [{ ...stored }] };
    };
    saveMock.mockImplementation(async (body: Record<string, unknown>) => {
      bodies.push(body);
      if (body.expected_updated_at !== undefined && body.expected_updated_at !== stored.updated_at) {
        throw new ApiError(409, 'changed', { detail: { code: 'source_changed', message: CHANGED, updated_at: stored.updated_at } });
      }
      return store(body);
    });
    vi.mocked(api.upsertSource).mockImplementation(async (body) => {
      const sent = body as unknown as Record<string, unknown>;
      headerBodies.push(sent);
      if (sent.expected_updated_at !== undefined && sent.expected_updated_at !== stored.updated_at) {
        throw new ApiError(409, 'changed', { detail: { code: 'source_changed', message: CHANGED, updated_at: stored.updated_at } });
      }
      return store(sent);
    });
    const change = (patch: Partial<SourceInstance>) => {
      stored = { ...stored, ...patch, updated_at: '2026-12-24T11:00:00.000001+00:00' };
      return listed();
    };
    return { bodies, headerBodies, answers, change, current: listed };
  }

  /** Renames the source on the Configuration tab and saves; the list reload never lands. */
  async function rename(value: string) {
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
  }

  it('makes a second save before the list reload lands with the revision the first save returned', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    await renderPage({ tab: 'configuration', reload });
    await rename('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', PULL.updated_at);
    // The page reads the saved source: no unsaved changes, and the header has its name.
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 })).toHaveTextContent('Prod ES renamed');
    expect(screen.queryByLabelText('unsaved changes')).toBeNull();
    // A second save in the same window is not refused as a conflict.
    await rename('Prod ES renamed again');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', '2026-12-24T10:00:01.000001+00:00');
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(server.current().display_name).toBe('Prod ES renamed again');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('leaves through All sources without asking straight after a save', async () => {
    revisionServer(PULL);
    window.location.hash = '#/sources?sourceId=es-1&tab=configuration';
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    await act(async () => {
      render(
        <RouterProvider>
          <SourcePage sourceId="es-1" tab="configuration" sources={[PULL, PUSH]} connectors={[ES, HOOK]} health={HEALTH} reload={reload} loading={false} />
        </RouterProvider>,
      );
    });
    await rename('Prod ES renamed');
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('link', { name: 'All sources' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(window.location.hash).toBe('#/sources');
  });

  it('keeps the saved reading when the reload fails or an older read lands, and reads a newer list', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    await rename('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    const draw = async (sources: SourceInstance[]) => {
      await act(async () => {
        rerender(<SourcePage {...props} sources={sources} />);
      });
    };
    // The reload failed: the list still holds the same objects.
    await draw([PULL, PUSH]);
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    // A slower read that started before the save lands after it: the same revision, a new object.
    await draw([{ ...PULL }, PUSH]);
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    // The reload lands with the saved source: the list is read, and it reads the same.
    const heading = () => within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 });
    await draw([{ ...server.current() }, PUSH]);
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(heading()).toHaveTextContent('Prod ES renamed');
    // Someone else's newer change lands: the page reads the list, not the source this save returned.
    await draw([{ ...server.current(), display_name: 'Renamed by someone else', updated_at: '2026-12-24T11:00:00+00:00' }, PUSH]);
    expect(heading()).toHaveTextContent('Renamed by someone else');
  });

  /** Picks one of the header's menu actions (Turn on, Turn off, Make primary). */
  async function headerAction(name: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for Prod ES' }));
    await user.click(await screen.findByRole('menuitem', { name }));
  }

  const toggle = (name: string) => screen.getByRole('switch', { name });

  it('reads a header save straight away: after Turn off, a Configuration save carries its revision and stays off (VSRC1-1)', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    await renderPage({ tab: 'configuration', reload });
    await headerAction('Turn off');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    expect(server.headerBodies[0]).toHaveProperty('enabled', false);
    // The list reload has not landed: the page reads the source Turn off returned.
    await waitFor(() => expect(screen.getByTestId('source-page-status')).toHaveTextContent('Disabled'));
    expect(toggle('Turned on')).not.toBeChecked();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    await rename('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ expected_updated_at: '2026-12-24T10:00:01.000001+00:00', enabled: false, display_name: 'Prod ES renamed' });
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current()).toMatchObject({ display_name: 'Prod ES renamed', enabled: false });
  });

  it('keeps Open in Logs straight after a save: the save answer has no can_browse, the list does', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    await renderPage({ tab: 'configuration', reload });
    await rename('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    // POST /api/sources answers without the list's server-computed can_browse.
    expect(server.answers[0]).not.toHaveProperty('can_browse');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for Prod ES renamed' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual(['Open in Logs', 'Make primary', 'Turn off', 'Remove source']);
  });

  it('keeps an edited draft through Make primary and takes the primary it saved (VSRC1-1)', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    await renderPage({ tab: 'configuration', reload });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Prod ES renamed' } });
    await headerAction('Make primary');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    expect(server.headerBodies[0]).toMatchObject({ is_primary: true, display_name: 'Prod ES' });
    // The rename is still unsaved; the Primary switch reads what Make primary saved.
    await waitFor(() => expect(toggle('Primary source')).toBeChecked());
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ expected_updated_at: '2026-12-24T10:00:01.000001+00:00', is_primary: true, display_name: 'Prod ES renamed' });
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it('follows the list after Turn off once its reload lands, and a later save never turns the source back on (VSRC1-2)', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    await headerAction('Turn off');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(screen.getByTestId('source-page-status')).toHaveTextContent('Disabled');
    expect(toggle('Turned on')).not.toBeChecked();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    await rename('Prod ES renamed');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ enabled: false, expected_updated_at: '2026-12-24T10:00:01.000001+00:00' });
    expect(server.current().enabled).toBe(false);
  });

  it("re-seeds an unedited draft from someone else's newer list and keeps an edited one (VSRC1-2)", async () => {
    const server = revisionServer(PULL);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload: vi.fn(), loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    const theirs = server.change({ display_name: 'Renamed by someone else' });
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...theirs }, PUSH]} />);
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Renamed by someone else');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    // An edited draft keeps the edits when a newer list lands.
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mine' } });
    const again = server.change({ display_name: 'Renamed twice' });
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...again }, PUSH]} />);
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it("shows their changes after a conflict's Reload once the list lands, and the next save carries their revision (VSRC1-2)", async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    // Someone else saves first; this page still lists the source it opened.
    server.change({ display_name: 'Renamed by someone else' });
    await rename('Prod ES renamed');
    expect(await screen.findByText('Someone changed this source after you opened it.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    });
    expect(reload).toHaveBeenCalled();
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Renamed by someone else');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    await rename('Mine after reload');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toHaveProperty('expected_updated_at', '2026-12-24T11:00:00.000001+00:00');
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current().display_name).toBe('Mine after reload');
  });

  /* Ruling I30: a Configuration save sends the revision its draft started from. */

  it("refuses a save after someone else's change lands while the draft is edited, and Reload re-seeds the draft (I30)", async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mine' } });
    // Someone else renames the source and turns it off; the list read lands while the draft is edited.
    const theirs = server.change({ display_name: 'Renamed by someone else', enabled: false });
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...theirs }, PUSH]} />);
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    expect(within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 })).toHaveTextContent('Renamed by someone else');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    // The revision the draft started from, not theirs: the server refuses it.
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', PULL.updated_at);
    expect(await screen.findByText('Someone changed this source after you opened it.')).toBeInTheDocument();
    expect(server.current()).toMatchObject({ display_name: 'Renamed by someone else', enabled: false });
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    // Reload re-seeds the draft from the fresh source.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    });
    expect(reload).toHaveBeenCalled();
    expect(screen.getByLabelText('Display name')).toHaveValue('Renamed by someone else');
    expect(toggle('Turned on')).not.toBeChecked();
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    await rename('Mine after reload');
    await waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ expected_updated_at: theirs.updated_at, enabled: false, display_name: 'Mine after reload' });
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current()).toMatchObject({ display_name: 'Mine after reload', enabled: false });
  });

  it('keeps Turn off through an edited draft once its reload lands: the Configuration save stays off and is accepted (I30)', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Prod ES renamed' } });
    await headerAction('Turn off');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    expect(server.headerBodies[0]).toMatchObject({ enabled: false, display_name: 'Prod ES' });
    // The header save's own reload lands with the source it saved.
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(screen.getByTestId('source-page-status')).toHaveTextContent('Disabled');
    expect(toggle('Turned on')).not.toBeChecked();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ expected_updated_at: '2026-12-24T10:00:01.000001+00:00', enabled: false, display_name: 'Prod ES renamed' });
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current()).toMatchObject({ display_name: 'Prod ES renamed', enabled: false });
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it('keeps Make primary through an edited draft once its reload lands: the Configuration save stays primary and is accepted (I30)', async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Prod ES renamed' } });
    await headerAction('Make primary');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(toggle('Primary source')).toBeChecked();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES renamed');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toMatchObject({ expected_updated_at: '2026-12-24T10:00:01.000001+00:00', is_primary: true, display_name: 'Prod ES renamed' });
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current()).toMatchObject({ display_name: 'Prod ES renamed', is_primary: true });
  });

  it('takes the fresh revision once an edited draft reads as the fresh source does (I30)', async () => {
    const server = revisionServer(PULL);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload: vi.fn(), loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mine' } });
    // Someone else saves the same name: nothing of theirs is left for the draft to write over.
    const theirs = server.change({ display_name: 'Mine' });
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...theirs }, PUSH]} />);
    });
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    await rename('Mine again');
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', theirs.updated_at);
    expect(screen.queryByText('Someone changed this source after you opened it.')).toBeNull();
    expect(server.current().display_name).toBe('Mine again');
  });

  it("still refuses the save when the page's own Turn off follows someone else's change to an edited draft (I30)", async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn(() => new Promise<void>(() => undefined));
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mine' } });
    const theirs = server.change({ display_name: 'Renamed by someone else' });
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...theirs }, PUSH]} />);
    });
    // Turn off is built on their source; it does not make the draft's older fields current.
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for Renamed by someone else' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Turn off' }));
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    await waitFor(() => expect(toggle('Turned on')).not.toBeChecked());
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', PULL.updated_at);
    expect(await screen.findByText('Someone changed this source after you opened it.')).toBeInTheDocument();
    expect(server.current()).toMatchObject({ display_name: 'Renamed by someone else', enabled: false });
  });

  /*
   * VSRC3-1 (ruling I30): the header's Turn on, Turn off and Make primary send the revision the
   * page reads, so a change someone else saved that the page has not read yet is refused, never
   * written over, and the page says so and reads the list again; an edited draft keeps its edits.
   */

  const REFUSED_OFF =
    'Prod ES was not turned off. Someone changed this source after you opened it, so nothing was saved. Their change is loading now; check it and try again.';

  it("refuses the page's own Turn off after someone else's unread change, keeps the edited draft, and the Configuration save is refused too (VSRC3-1)", async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    vi.mocked(toast.error).mockClear();
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Mine' } });
    // Someone else renames the source; the page has not read it.
    server.change({ display_name: 'Renamed by someone else' });
    await headerAction('Turn off');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    expect(server.headerBodies[0]).toMatchObject({ expected_updated_at: PULL.updated_at, enabled: false, display_name: 'Prod ES' });
    // Refused: their change stands, the page says so and reads the list again.
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(REFUSED_OFF));
    expect(server.current()).toMatchObject({ display_name: 'Renamed by someone else', enabled: true });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    expect(toggle('Turned on')).toBeChecked();
    // The list read lands with their change; the edited draft keeps its edits.
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(within(screen.getByTestId('source-page-header')).getByRole('heading', { level: 1 })).toHaveTextContent('Renamed by someone else');
    expect(screen.getByLabelText('Display name')).toHaveValue('Mine');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // The Configuration save still carries the revision the draft started from and is refused.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('expected_updated_at', PULL.updated_at);
    expect(await screen.findByText('Someone changed this source after you opened it.')).toBeInTheDocument();
    expect(server.current()).toMatchObject({ display_name: 'Renamed by someone else', enabled: true });
    // Reload re-seeds the draft from their source.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Renamed by someone else');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
  });

  it("refuses Make primary after someone else's unread change; once their change is read, the page's next Make primary is accepted (VSRC3-1)", async () => {
    const server = revisionServer(PULL);
    const reload = vi.fn().mockResolvedValue(undefined);
    const props = { sourceId: 'es-1', tab: 'configuration', connectors: [ES, HOOK], health: HEALTH, reload, loading: false };
    const { rerender } = await renderPage({ ...props, sources: [PULL, PUSH] });
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    server.change({ display_name: 'Renamed by someone else' });
    await headerAction('Make primary');
    await waitFor(() => expect(server.headerBodies).toHaveLength(1));
    expect(server.headerBodies[0]).toMatchObject({ expected_updated_at: PULL.updated_at, is_primary: true });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Prod ES was not made the primary source. Someone changed this source after you opened it, so nothing was saved. Their change is loading now; check it and try again.',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(server.current().display_name).toBe('Renamed by someone else');
    expect(server.current().is_primary).not.toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // Their change lands: the unedited draft follows it, and Make primary is built on their revision.
    await act(async () => {
      rerender(<SourcePage {...props} sources={[{ ...server.current() }, PUSH]} />);
    });
    expect(screen.getByLabelText('Display name')).toHaveValue('Renamed by someone else');
    expect(screen.getByText('No unsaved changes')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for Renamed by someone else' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make primary' }));
    await waitFor(() => expect(server.headerBodies).toHaveLength(2));
    expect(server.headerBodies[1]).toMatchObject({ expected_updated_at: '2026-12-24T11:00:00.000001+00:00', is_primary: true, display_name: 'Renamed by someone else' });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Renamed by someone else is now the primary source'));
    expect(server.current()).toMatchObject({ display_name: 'Renamed by someone else', is_primary: true });
  });
});

describe('SourcePage, the saved toast and the save bar (I34)', () => {
  afterEach(() => {
    vi.mocked(api.upsertSource).mockReset();
    document.documentElement.style.removeProperty(TOAST_CLEARANCE_VAR);
  });

  it('names the source by the name it was saved with', async () => {
    saveMock.mockImplementation(async (body: Record<string, unknown>) => ({
      ok: true,
      sources: [{ ...PULL, display_name: body.display_name as string, updated_at: '2026-12-24T10:00:01.000001+00:00' }],
    }));
    await renderPage({ tab: 'configuration', reload: vi.fn(() => new Promise<void>(() => undefined)) });
    vi.mocked(toast.success).mockClear();
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Prod ES renamed' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("'Prod ES renamed' saved");
    // A second rename in the save window: the toast names the newest name, never the one before.
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Prod ES renamed again' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenLastCalledWith("'Prod ES renamed again' saved");
  });

  /** Places the source page's save bar at `top`, `height` px tall (jsdom has no layout). */
  function placeSaveBar(top: number, height: number) {
    const base = HTMLElement.prototype.getBoundingClientRect;
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-testid="source-save-bar"]')) return DOMRect.fromRect({ x: 0, y: top, width: 1000, height });
      return base.call(this);
    });
  }

  it('lifts the bottom toasts above the save bar while it sits where they are, and drops the lift when the page goes', async () => {
    const spy = placeSaveBar(window.innerHeight - 56, 56);
    try {
      const { unmount } = await renderPage({ tab: 'configuration' });
      expect(screen.getByTestId('source-save-bar')).toContainElement(screen.getByRole('button', { name: 'Save' }));
      // The toaster (and the tour offer, a toast in it) is lifted by the bar's height.
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe('56px');
      unmount();
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe('');
    } finally {
      spy.mockRestore();
    }
  });

  it('adds no lift while the bar sits above the toasts, and none for a reader with no save bar', async () => {
    const spy = placeSaveBar(200, 56);
    try {
      const { unmount } = await renderPage({ tab: 'configuration' });
      expect(screen.getByTestId('source-save-bar')).toBeInTheDocument();
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe('');
      unmount();
    } finally {
      spy.mockRestore();
    }
    const low = placeSaveBar(window.innerHeight - 56, 56);
    try {
      perms.current = new Set(['sources:read', 'cases:read']);
      await renderPage({ tab: 'configuration' });
      expect(screen.queryByTestId('source-save-bar')).toBeNull();
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe('');
    } finally {
      low.mockRestore();
    }
  });
});
