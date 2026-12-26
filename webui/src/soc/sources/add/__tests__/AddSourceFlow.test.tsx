/**
 * Round 19 SRC (sources SPEC 5.4, 7.2 "AddSourceFlow"; D9, D40): the stepped Add flow.
 * Pull: Connect, the Test that runs by itself, the Continue rules (all pass, warnings, a
 * failure offering "Save without a passing test", which saves turned off; a key with too
 * much access blocking the way), the suggested role pre-selected and a role required, one
 * atomic save with the secrets, a 422 returning to Connect with nothing saved, and "This
 * deployment's Elasticsearch connection". Push: the mapping step, the address on review,
 * and "Use these mappings" from a parse preview.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import type { ConnectorManifest } from '@/lib/types';
import type { SourceTestCheck, SourceTestGroup, SourceTestGroupResult, SourceTestRequest } from '@/lib/types-sources';

const { runMock, saveMock, parseMock, setupMock, listMock, healthMock } = vi.hoisted(() => ({
  runMock: vi.fn(),
  saveMock: vi.fn(),
  parseMock: vi.fn(),
  setupMock: vi.fn(),
  listMock: vi.fn(),
  healthMock: vi.fn(),
}));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return { ...actual, runSourceTestGroup: runMock, saveSourceAtomic: saveMock, parsePreview: parseMock };
});
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: { ...actual.api, setupStatus: setupMock, listSources: listMock, sourcesHealth: healthMock, updateSecrets: vi.fn(), sources: { analyzeSample: vi.fn() } },
  };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn(), warning: vi.fn() } }));

import { toast } from 'sonner';
import { AddSourceSteps, exampleRequest } from '../AddSourceSteps';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true, default: 'logs-*' }],
} as unknown as ConnectorManifest;
const HOOK = {
  source_type: 'webhook',
  display_name: 'Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  auth_fields: [],
  config_fields: [{ key: 'auth_mode', label: 'Authentication', type: 'select', options: ['none', 'bearer'], default: 'none' }],
} as unknown as ConnectorManifest;

const c = (id: string, group: SourceTestGroup, status: SourceTestCheck['status'] = 'pass', evidence: Record<string, unknown> = {}): SourceTestCheck => ({
  id, group, title: id, status, summary: `${id} said this.`, remediation: null, evidence, calls: [], fixes: [], duration_ms: 1,
});
const res = (group: SourceTestGroup, checks: SourceTestCheck[], extra: Partial<SourceTestGroupResult> = {}): SourceTestGroupResult => ({
  run_id: 'a'.repeat(32), group, source_id: null, source_name: 'x', source_type: 'elasticsearch', endpoint: 'https://es:9200', draft: true, demo: false,
  started_at: '', finished_at: '', duration_ms: 1, checks, feeds_tested: [''], feeds_more: 0, stop: false, stop_reason: null, stored: false, suggestions: null, ...extra,
});

function passing(overrides: Partial<Record<SourceTestGroup, SourceTestGroupResult>> = {}) {
  const groups: Record<string, SourceTestGroupResult> = {
    connection: res('connection', [c('C1', 'connection'), c('C2', 'connection')]),
    identity: res('identity', [c('C3', 'identity'), c('C4', 'identity')]),
    indices: res('indices', [c('C6', 'indices')]),
    data: res('data', [c('C14', 'data', 'pass', { feeds: [{ feed_id: '', total: 100, kinds: { alert: 90, event: 10 } }] })], {
      suggestions: { time_field: null, roles: { '': 'alerts' }, mappings: { user_field: 'user.name' }, severity_scale_max: null, patterns: [] },
    }),
    preview: res('preview', [c('C16', 'preview')]),
    ...overrides,
  };
  runMock.mockImplementation(async (body: SourceTestRequest) => groups[body.group]);
}

const onSaved = vi.fn();
function renderFlow() {
  return render(<AddSourceSteps connectors={[ES, HOOK]} existingIds={['taken']} onSaved={onSaved} />);
}

async function toTest(useDeployment = false) {
  renderFlow();
  fireEvent.click(screen.getByRole('button', { name: /Elasticsearch/ }));
  if (useDeployment) {
    fireEvent.click(await screen.findByLabelText("This deployment's Elasticsearch connection"));
  } else {
    fireEvent.change(screen.getByRole('textbox', { name: /^Elasticsearch URL/ }), { target: { value: 'https://es:9200' } });
    fireEvent.change(screen.getByLabelText(/^API key/), { target: { value: 'k-123' } });
  }
  fireEvent.click(screen.getByRole('button', { name: /Test connection/ }));
}

beforeEach(() => {
  runMock.mockReset();
  saveMock.mockReset().mockImplementation(async (body: { id: string }) => ({ ok: true, sources: [{ id: body.id, source_type: 'x' }], key_check: null }));
  parseMock.mockReset();
  setupMock.mockReset().mockResolvedValue({ configured: { es_api_key: false } });
  listMock.mockReset().mockResolvedValue({ sources: [] });
  healthMock.mockReset().mockResolvedValue({ sources: [] });
  onSaved.mockReset();
});

describe('AddSourceSteps, pull', () => {
  it('tests by itself, pre-selects the suggested role, and saves once with the secrets', async () => {
    passing();
    await toTest();
    const cont = await screen.findByRole('button', { name: /^Continue$/ });
    expect(runMock.mock.calls.map((x) => (x[0] as SourceTestRequest).group)).toEqual(['connection', 'identity', 'indices', 'data', 'preview']);
    expect(runMock.mock.calls[0][0]).toMatchObject({ source_type: 'elasticsearch', secrets: { es_api_key: 'k-123' }, config: expect.objectContaining({ es_url: 'https://es:9200' }) });
    fireEvent.click(cont);
    expect(await screen.findByText('Suggested: Alerts, because 90% of documents are event.kind: alert.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Feed 1: Alerts' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByRole('heading', { name: 'Map fields' })).toBeInTheDocument();
    expect(screen.getByLabelText('User')).toHaveValue('user.name');
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save source' }));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    const body = saveMock.mock.calls[0][0];
    expect(body).toMatchObject({ source_type: 'elasticsearch', enabled: true, secrets: { es_api_key: 'k-123' } });
    expect(body.config.index_patterns).toEqual([expect.objectContaining({ pattern: 'logs-*', role: 'alerts' })]);
    expect(body.config.user_field).toBe('user.name');
    expect(onSaved).toHaveBeenCalledWith(body.id, expect.anything(), false);
  });

  it('Test again sends the draft as it is now, a fix applied in the Test step included (SRC-X3)', async () => {
    const failingC7 = res('indices', [
      {
        ...c('C7', 'indices', 'fail'),
        fixes: [{ kind: 'set_time_field', feed_id: null, field: null, value: 'event.created', label: "Use 'event.created' as the time field" }],
      },
    ]);
    passing({ indices: failingC7 });
    await toTest();
    // The first failure opens by itself.
    fireEvent.click(await screen.findByRole('button', { name: "Use 'event.created' as the time field" }));
    const before = runMock.mock.calls.length;
    fireEvent.click(await screen.findByRole('button', { name: 'Test again' }));
    await waitFor(() => expect(runMock.mock.calls.length).toBeGreaterThan(before));
    const sent = runMock.mock.calls[before][0] as SourceTestRequest;
    expect(sent.config).toMatchObject({ time_field: 'event.created' });
  });

  it('says Continue with warnings when the test warns', async () => {
    passing({ indices: res('indices', [c('C13', 'indices', 'warn')]) });
    await toTest();
    expect(await screen.findByRole('button', { name: /Continue with warnings/ })).toBeInTheDocument();
  });

  it('offers Save without a passing test on a failure, which saves turned off and un-fed', async () => {
    passing({ connection: res('connection', [c('C1', 'connection'), c('C2', 'connection', 'fail')], { stop: true, stop_reason: 'Fix the connection, then test again.' }) });
    await toTest();
    expect(await screen.findByRole('button', { name: 'Test again' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save without a passing test' }));
    expect(await screen.findByText('The source is saved turned off. Test it again when the cluster is reachable.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save source' }));
    await waitFor(() => expect(saveMock).toHaveBeenCalled());
    const body = saveMock.mock.calls[0][0];
    expect(body.enabled).toBe(false);
    expect(body.config.index_patterns).toBeUndefined();
    expect(body.config.data_view_pattern).toBe('logs-*');
  });

  it('blocks the way forward for a key with too much access (D9)', async () => {
    passing({
      identity: res('identity', [c('C3', 'identity', 'fail')], {
        stop: true,
        stop_reason: 'This key has more access than Agentic SOC allows. Replace it, then test again.',
      }),
    });
    await toTest();
    expect(await screen.findByText('Replace the key before continuing.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Continue/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save without a passing test' })).toBeNull();
  });

  it('returns to Connect with the findings when the save is refused, nothing saved', async () => {
    passing();
    saveMock.mockRejectedValue(
      new ApiError(422, 'x', { detail: { code: 'source_key_too_powerful', message: 'This key has more access than Agentic SOC allows.', findings: ['This key can write to \'logs-*\' (\'write\').'] } }),
    );
    await toTest();
    fireEvent.click(await screen.findByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save source' }));
    expect(await screen.findByText("This key can write to 'logs-*' ('write').")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Connect' })).toBeInTheDocument();
    expect(screen.getByText('Nothing was saved.')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('asks for a role when the test suggested none', async () => {
    passing({ data: res('data', [c('C8', 'data')]) });
    await toTest();
    fireEvent.click(await screen.findByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByText('Choose a role for this feed.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Choose data' })).toBeInTheDocument();
  });

  it("tests through the deployment's connection without a URL or a key", async () => {
    setupMock.mockResolvedValue({ configured: { es_api_key: true } });
    passing();
    await toTest(true);
    await waitFor(() => expect(runMock).toHaveBeenCalled());
    const first = runMock.mock.calls[0][0] as SourceTestRequest;
    expect(first.options?.use_deployment).toBe(true);
    expect(first.config?.es_url).toBeUndefined();
    expect(first.secrets).toEqual({});
  });

  it('refuses an id another source uses', async () => {
    renderFlow();
    // Let the deployment-key read answer inside act.
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Elasticsearch/ }));
    fireEvent.change(screen.getByLabelText('Source ID'), { target: { value: 'taken' } });
    expect(screen.getByText('Another source already uses this ID.')).toBeInTheDocument();
  });
});

describe('AddSourceSteps, push', () => {
  it('maps fields, shows the address, saves, then fills mappings from a parse preview', async () => {
    parseMock.mockResolvedValue({
      format: 'json',
      records: 1,
      truncated: false,
      error: null,
      events: [{ ocsf: { class_name: null, severity_id: 4, time: 0, message: 'login failed', src_ip: '10.0.0.9', user: 'bob', host: null, rule: null }, filled: [], unmapped_keys: [] }],
      suggestions: { user_field: 'user.name', source_ip_field: 'source.ip' },
    });
    runMock.mockResolvedValue(res('receiver', [c('R1', 'receiver', 'pass'), c('R6', 'receiver', 'info')]));
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Webhook/ }));
    expect(screen.getByRole('heading', { name: 'Configure' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByRole('heading', { name: 'Field mapping' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByText(/\/api\/ingest\/webhook-/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save source' }));
    expect(await screen.findByRole('heading', { name: 'Check delivery' })).toBeInTheDocument();
    expect(saveMock.mock.calls[0][0].config.index_patterns).toBeUndefined();
    fireEvent.change(screen.getByLabelText('Paste a sample payload'), { target: { value: '{"user": {"name": "bob"}}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview parse' }));
    expect(await screen.findByText(/Nothing was ingested/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use these mappings' }));
    listMock.mockResolvedValue({ sources: [{ id: saveMock.mock.calls[0][0].id, source_type: 'webhook', ingest_mode: 'push_http', config: {} }] });
    fireEvent.click(screen.getByRole('button', { name: 'Save mappings' }));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    expect(saveMock.mock.calls[1][0].config).toMatchObject({ user_field: 'user.name', source_ip_field: 'source.ip' });
  });
});

describe('AddSourceSteps, push: Save mappings and the flow\'s own save (I49)', () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
  });

  /** A server that keeps the revision check, as `POST /api/sources` does. */
  function revisionServer() {
    let stored: { id: string; updated_at: string } | null = null;
    let n = 0;
    saveMock.mockImplementation(async (body: { id: string; expected_updated_at?: string | null; config: Record<string, unknown> }) => {
      if (body.expected_updated_at != null && body.expected_updated_at !== stored?.updated_at) {
        const message = 'Someone changed this source after you opened it. Reload it to see their changes.';
        throw new ApiError(409, message, { detail: { code: 'source_changed', message, updated_at: stored?.updated_at ?? null, removed: false } });
      }
      n += 1;
      stored = { id: body.id, updated_at: `2026-12-26T10:00:0${n}.000001+00:00` };
      return { ok: true, sources: [{ ...stored, source_type: 'webhook', ingest_mode: 'push_http', config: body.config }], key_check: null };
    });
    // A list read gives what is stored now (the flow must not build Save mappings on it).
    listMock.mockImplementation(async () => ({ sources: stored ? [{ ...stored, source_type: 'webhook', ingest_mode: 'push_http', config: {} }] : [] }));
    return {
      changeElsewhere() {
        if (stored) stored = { ...stored, updated_at: '2026-12-26T11:00:00.000001+00:00' };
      },
    };
  }

  async function toDelivery() {
    runMock.mockResolvedValue(res('receiver', [c('R1', 'receiver', 'pass')]));
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Webhook/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByRole('heading', { name: 'Field mapping' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save source' }));
    expect(await screen.findByRole('heading', { name: 'Check delivery' })).toBeInTheDocument();
  }

  it("refuses Save mappings with the conflict alert after someone else saved the new source", async () => {
    const server = revisionServer();
    await toDelivery();
    server.changeElsewhere();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save mappings' }));
    });
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    // Built on the revision the flow's own save returned, not on one read just before.
    expect(saveMock.mock.calls[1][0].expected_updated_at).toBe('2026-12-26T10:00:01.000001+00:00');
    expect(await screen.findByText('The source could not be saved.')).toBeInTheDocument();
    expect(screen.getByText('Someone changed this source after you opened it. Close this and open it again.')).toBeInTheDocument();
    expect(vi.mocked(toast.success)).not.toHaveBeenCalledWith('Mappings saved');
  });

  // NP-SRC-V1-1: Save mappings sits at the bottom of Check delivery and the flow's alert at the
  // top, so a refusal brings the alert into view and moves focus to it, every time.
  it('brings the refused Save mappings alert into view and moves focus to it, each time it is refused', async () => {
    const scrolled: Element[] = [];
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    try {
      const server = revisionServer();
      await toDelivery();
      server.changeElsewhere();
      const button = screen.getByRole('button', { name: 'Save mappings' });
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      const title = await screen.findByText('The source could not be saved.');
      const alert = title.closest('[role="alert"]') as HTMLElement;
      await waitFor(() => expect(alert).toHaveFocus());
      expect(scrolled).toContain(alert);
      // The same refusal again (the same sentence) still brings it back to the person.
      button.focus();
      scrolled.length = 0;
      await act(async () => {
        fireEvent.click(button);
      });
      await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(alert).toHaveFocus());
      expect(scrolled).toContain(alert);
    } finally {
      spy.mockRestore();
    }
  });

  it('saves the mappings again on the revision its own last save returned', async () => {
    revisionServer();
    await toDelivery();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save mappings' }));
    });
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Mappings saved'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save mappings' }));
    });
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(3));
    expect(saveMock.mock.calls[2][0].expected_updated_at).toBe('2026-12-26T10:00:02.000001+00:00');
    expect(screen.queryByText('The source could not be saved.')).toBeNull();
  });
});

describe('AddSourceSteps, editing a source someone removed (I48)', () => {
  it('says someone removed the source when the save is refused with removed', async () => {
    const removed = 'Someone removed this source after you opened it, so nothing was saved.';
    saveMock.mockRejectedValue(
      new ApiError(409, removed, { detail: { code: 'source_changed', message: removed, updated_at: null, removed: true } }),
    );
    render(
      <AddSourceSteps
        connectors={[ES, HOOK]}
        existingIds={['wh-1']}
        existing={{ id: 'wh-1', source_type: 'webhook', display_name: 'Hook', enabled: true, ingest_mode: 'push_http', config: {}, updated_at: '2026-12-26T09:00:00.000001+00:00' }}
        onSaved={onSaved}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Configure' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(await screen.findByRole('heading', { name: 'Field mapping' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Save source' }));
    });
    expect(saveMock.mock.calls[0][0].expected_updated_at).toBe('2026-12-26T09:00:00.000001+00:00');
    expect(await screen.findByText('The source could not be saved.')).toBeInTheDocument();
    expect(screen.getByText(removed)).toBeInTheDocument();
    expect(screen.queryByText('Someone changed this source after you opened it. Close this and open it again.')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    // NP-SRC-V1-1: the refused Save source moves focus to the alert, where it is read.
    await waitFor(() => expect(screen.getByText('The source could not be saved.').closest('[role="alert"]')).toHaveFocus());
  });
});

describe('the Check delivery example request (SRC-X13)', () => {
  it('sends the header the receiver expects, never a secret', () => {
    const at = 'https://soc.example/api/ingest/hook-1';
    expect(exampleRequest(at, 'webhook', { auth_mode: 'none' })).not.toContain('Authorization');
    expect(exampleRequest(at, 'webhook', { auth_mode: 'bearer' })).toContain("-H 'Authorization: Bearer <your token>'");
    const hec = exampleRequest(at, 'hec', { auth_mode: 'bearer' });
    expect(hec).toContain("-H 'Authorization: Splunk <your token>'");
    expect(hec).toContain(`-d '{"event": {"message": "test"`);
    expect(exampleRequest(at, 'webhook', { auth_mode: 'hmac', signature_header: 'X-Sig' })).toContain("-H 'X-Sig: <HMAC SHA-256 of the body, in hex>'");
  });
});
