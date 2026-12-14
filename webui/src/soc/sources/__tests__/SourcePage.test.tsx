/**
 * Round 19 SRC (sources SPEC 5.2, 7.2 "SourcePage"): the source page. Tabs per kind, the
 * deep-linked tab and an unknown tab word or id, Demo read-only, permissions, the 409 and
 * the 422 key refusal on save (the draft kept, nothing saved), the un-fed source's "All
 * data" card with "Split into feeds", and the Overview figures.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import SourcePage from '../SourcePage';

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
    expect(screen.getByText('Role not declared')).toBeInTheDocument();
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

  it('is read only in Demo mode, with the notice and no actions menu', async () => {
    await renderPage({ tab: 'configuration', sources: [{ ...PULL, demo: true }] });
    expect(screen.getByText('This source is managed for you. Its settings cannot be changed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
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
    const statusPanel = screen.getByRole('heading', { name: 'Status' }).closest('section') as HTMLElement;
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

  it('asks before leaving with unsaved changes through All sources', async () => {
    await renderPage({ tab: 'configuration' });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'All sources' }));
    await waitFor(() => expect(screen.getByText('Leave without saving?')).toBeInTheDocument());
    expect(screen.getByText('Your changes to this source will be lost.')).toBeInTheDocument();
    // Keep editing returns focus to the button that asked, not to the page body.
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Leave without saving?')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'All sources' })).toHaveFocus());
  });
});
