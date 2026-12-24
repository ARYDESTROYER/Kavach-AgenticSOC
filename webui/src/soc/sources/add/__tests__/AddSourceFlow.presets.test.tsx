/**
 * Round 21 SRC part 2 (SPEC 6.2, 13.2): starting a source from a preset. Choosing the FortiGate
 * preset fills Configure and says so, with the sender steps open, their stamp and the publish
 * line; "Use the plain connector instead" resets the preset's name; the mapping step previews the
 * preset's sample (with the ladder maximum only for a server that lists presets) and reads time
 * and severity in words; the three refusals land on their fields; Review lists what the preset
 * set; the save body holds preset_id and the role.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import type { ConnectorManifest, SourceInstance } from '@/lib/types';
import type { ReceiverParseResult } from '@/lib/types-sources';

const { saveMock, parseMock, settingsMock, runMock } = vi.hoisted(() => ({
  saveMock: vi.fn(),
  parseMock: vi.fn(),
  settingsMock: vi.fn(),
  runMock: vi.fn(),
}));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return { ...actual, runSourceTestGroup: runMock, saveSourceAtomic: saveMock, parsePreview: parseMock };
});
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      setupStatus: vi.fn().mockResolvedValue({ configured: {} }),
      listSources: vi.fn().mockResolvedValue({ sources: [] }),
      sourcesHealth: vi.fn().mockResolvedValue({ sources: [] }),
      updateSecrets: vi.fn(),
      getSettings: settingsMock,
      sources: { analyzeSample: vi.fn() },
    },
  };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn(), warning: vi.fn() } }));

import { AddSourceSteps } from '../AddSourceSteps';
import { previewSeverity, timeLine } from '../ParsePreviewPanel';
import { FORTIGATE, SURICATA, SYSLOG, WEBHOOK } from '../../__tests__/preset-fixtures';

const RESULT: ReceiverParseResult = {
  format: 'cef',
  records: 1,
  events: [
    {
      ocsf: { class_name: 'Detection Finding', severity_id: 4, time: Date.UTC(2026, 11, 22, 10), message: 'utm:ips signature dropped', src_ip: '198.51.100.7', user: null, host: 'fgt1', rule: '16384' },
      filled: ['src_ip'],
      unmapped_keys: [],
      time_source: 'message',
      level: 'critical',
    },
  ],
  suggestions: {},
  truncated: false,
  error: null,
};

function renderFlow(connectors: ConnectorManifest[] = [SYSLOG, WEBHOOK], sources: SourceInstance[] = []) {
  return render(<AddSourceSteps connectors={connectors} existingIds={[]} sources={sources} onSaved={vi.fn()} />);
}

async function chooseFortiGate(connectors?: ConnectorManifest[], sources?: SourceInstance[]) {
  renderFlow(connectors, sources);
  fireEvent.click(screen.getByRole('button', { name: /Fortinet FortiGate \(CEF\)/ }));
  await screen.findByText('Started from the Fortinet FortiGate (CEF) preset');
}

const cont = () => fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));

beforeEach(() => {
  // The delivery step tests the saved receiver by itself.
  runMock.mockReset().mockImplementation(async (body: { group: string }) => ({
    run_id: 'a'.repeat(32), group: body.group, source_id: 'x', source_name: 'x', source_type: 'webhook', endpoint: '', draft: false, demo: false,
    started_at: '', finished_at: '', duration_ms: 1, checks: [], feeds_tested: [], feeds_more: 0, stop: false, stop_reason: null, stored: false, suggestions: null,
  }));
  saveMock.mockReset().mockImplementation(async (body: { id: string }) => ({ ok: true, sources: [{ id: body.id, source_type: 'syslog' }], key_check: null }));
  parseMock.mockReset().mockResolvedValue(RESULT);
  settingsMock.mockReset().mockResolvedValue({ prefs: { evidence_fields: ['source.ip', 'user.name'] } });
});

describe('AddSourceSteps, starting from a preset', () => {
  it('fills Configure and says so, with the sender steps open and their stamp', async () => {
    await chooseFortiGate();
    expect(screen.getByLabelText('Display name')).toHaveValue('Fortinet FortiGate (CEF)');
    expect(screen.getByText('Its settings are filled in. Change anything that differs for your setup.')).toBeInTheDocument();
    const steps = screen.getByTestId('preset-sender-steps');
    const toggle = within(steps).getByRole('button', { name: 'Set up the sender' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(steps).getByText(/Open the FortiGate CLI and run/)).toBeInTheDocument();
    expect(within(steps).getByText('config log syslogd setting', { selector: 'code' })).toBeInTheDocument();
    expect(within(steps).getByText(/Verified on .*2026 against FortiOS 7\.4\.1 CLI reference\./)).toBeInTheDocument();
    expect(within(steps).getByText('FortiOS 8.0 adds a custom log format. Keep CEF for this preset.')).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/Senders reach this source only once the Agentic SOC backend publishes TCP port 5515\./)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Events' })).toHaveAttribute('aria-checked', 'true');
  });

  it('goes back to the plain connector, resetting the preset name but keeping a changed one', async () => {
    await chooseFortiGate();
    fireEvent.click(screen.getByRole('button', { name: 'Use the plain connector instead' }));
    expect(screen.queryByText('Started from the Fortinet FortiGate (CEF) preset')).toBeNull();
    expect(screen.getByLabelText('Display name')).toHaveValue('Syslog');
    expect(screen.getByText(/^Not chosen yet\./)).toBeInTheDocument();
  });

  it('keeps a name the person typed when going back to the plain connector', async () => {
    await chooseFortiGate();
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Edge firewalls' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the plain connector instead' }));
    expect(screen.getByLabelText('Display name')).toHaveValue('Edge firewalls');
  });

  it('stops a port another syslog source listens on, under the Port field, and moves focus there (SRC2 X4)', async () => {
    const other = { id: 'fw-a', source_type: 'syslog', display_name: 'Edge firewalls', enabled: true, config: { protocol: 'tcp', port: 5515 } } as SourceInstance;
    await chooseFortiGate(undefined, [other]);
    const port = screen.getByLabelText('Port');
    const sentence = 'Edge firewalls already listens on TCP port 5515. Choose another port.';
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(sentence);
    expect(port).toHaveAttribute('aria-invalid', 'true');
    expect(port.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id);
    cont();
    expect(port).toHaveFocus();
    expect(screen.getByText('Configure', { selector: 'h2' })).toBeInTheDocument();
  });

  it('keeps focus in the step after Use the plain connector instead (SRC2 X6)', async () => {
    await chooseFortiGate();
    const heading = screen.getByText('Configure', { selector: 'h2' });
    // The button holds focus when pressed, as it does from the keyboard; it then leaves the page.
    const plain = screen.getByRole('button', { name: 'Use the plain connector instead' });
    plain.focus();
    fireEvent.click(plain);
    expect(plain).not.toBeInTheDocument();
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('words the Events help for the routing mode the page passes (SRC2 C5)', async () => {
    const { unmount } = render(
      <AddSourceSteps connectors={[SYSLOG, WEBHOOK]} existingIds={[]} sources={[]} routingMode="volume" onSaved={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Generic Webhook/ }));
    expect(await screen.findByText(/a cluster goes to an investigation when its routing score reaches the floor/)).toBeInTheDocument();
    unmount();
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Generic Webhook/ }));
    expect(await screen.findByText(/a cluster goes to an investigation when a signal fires/)).toBeInTheDocument();
  });

  it('removes severity values with a named button, then focuses the ladder field and says so (SRC2 X6)', async () => {
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    cont();
    await screen.findByText('Synthetic sample');
    fireEvent.click(screen.getByRole('button', { name: 'Remove severity values' }));
    await waitFor(() => expect(screen.getByLabelText('Severity ladder maximum')).toHaveFocus());
    expect(screen.queryByTestId('severity-values')).toBeNull();
    expect(screen.getByText('Severity values removed. Save to keep the change.')).toBeInTheDocument();
  });

  it('previews the sample with the ladder maximum and reads time and severity in words', async () => {
    await chooseFortiGate();
    cont();
    expect(await screen.findByText('Synthetic sample')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Preview the sample' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(1));
    expect(parseMock.mock.calls[0][0]).toMatchObject({ source_type: 'syslog', payload: FORTIGATE.sample, severity_scale_max: 8 });
    expect(parseMock.mock.calls[0][0].config).toMatchObject({ preset_id: FORTIGATE.id, format_hint: 'cef' });
    const result = screen.getByTestId('parse-preview-result');
    // FortiGate 7 of 8 is stored at 75, which Logs and Case Manager show as Critical (ruling I1).
    expect(await within(result).findByText('Severity Critical')).toBeInTheDocument();
    expect(within(result).getByText(/^Time .+, read from the message$/)).toBeInTheDocument();
    expect(within(result).getByText(/Nothing was ingested\./)).toBeInTheDocument();
  });

  // SRC2 T1: a ladder maximum is typed, so only the server check keeps it out (an older server's
  // preview forbids the field).
  it.each([
    ['lists no presets', undefined, false],
    ['lists presets, even none', [], true],
  ])('a server that %s gets the ladder maximum only when it takes it', async (_label, presets, sent) => {
    const hook = { ...WEBHOOK, presets } as ConnectorManifest;
    renderFlow([hook]);
    fireEvent.click(screen.getByRole('button', { name: /Generic Webhook/ }));
    cont();
    fireEvent.change(await screen.findByLabelText('Severity ladder maximum'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Paste a sample payload'), { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview parse' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(1));
    if (sent) expect(parseMock.mock.calls[0][0]).toMatchObject({ severity_scale_max: 10 });
    else expect(parseMock.mock.calls[0][0]).not.toHaveProperty('severity_scale_max');
  });

  it('names the rule name, the address and the format in words, and leaves out an empty message (SRC2 X5)', async () => {
    parseMock.mockResolvedValue({ ...RESULT, events: [{ ...RESULT.events[0], ocsf: { ...RESULT.events[0].ocsf, message: '' } }] });
    await chooseFortiGate();
    cont();
    await screen.findByText('Synthetic sample');
    fireEvent.click(screen.getByRole('button', { name: 'Preview the sample' }));
    const result = screen.getByTestId('parse-preview-result');
    expect(await within(result).findByText(/^Address 198\.51\.100\.7, user not set, host fgt1, rule name 16384$/)).toBeInTheDocument();
    expect(within(result).getByText('1 record parsed as CEF. Nothing was ingested.')).toBeInTheDocument();
    expect(within(result).queryByText('No message')).toBeNull();
  });

  it('goes back to the sample after Use my own payload, and shows a JSON sample indented (SRC2 X16)', async () => {
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    cont();
    await screen.findByText('Synthetic sample');
    expect(screen.getByText(/"event_type": "alert"/)).toBeInTheDocument();
    expect(screen.getByText('The preview shows what Agentic SOC reads. Nothing is ingested.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use my own payload' }));
    expect(screen.getByLabelText('Paste a sample payload')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use the sample' }));
    expect(screen.getByRole('button', { name: 'Preview the sample' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Preview the sample' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(1));
    // The raw sample is sent, not the indented one.
    expect(parseMock.mock.calls[0][0]).toMatchObject({ payload: SURICATA.sample, content_type: 'application/x-ndjson' });
  });

  it('starts Check delivery from the sample, with its content type only while it is the sample (SRC2 T3)', async () => {
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    cont();
    await screen.findByText('Synthetic sample');
    cont();
    await screen.findByText('Started from');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    });
    const box = await screen.findByLabelText('Paste a sample payload');
    expect(box).toHaveValue(SURICATA.sample);
    fireEvent.click(screen.getByRole('button', { name: 'Preview parse' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(1));
    expect(parseMock.mock.calls[0][0]).toMatchObject({ payload: SURICATA.sample, content_type: 'application/x-ndjson' });
    fireEvent.change(box, { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview parse' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(2));
    expect(parseMock.mock.calls[1][0]).not.toHaveProperty('content_type');
  });

  it('words the four time sources and the severities as the queue shows them', () => {
    expect(timeLine('record', 'X')).toBe('Time X');
    expect(timeLine('message', 'X')).toBe('Time X, read from the message');
    expect(timeLine('transport', 'X')).toBe('Time: when the queue received it');
    expect(timeLine('received', 'X')).toBe('Time: when it arrived (the record has no time Agentic SOC can read)');
    const ocsf = RESULT.events[0].ocsf;
    expect([1, 2, 3, 4, 5].map((id) => previewSeverity({ ocsf: { ...ocsf, severity_id: id } }))).toEqual([
      'Low',
      'Medium',
      'High',
      'Critical',
      'Critical',
    ]);
  });

  it('lists what the preset set on Review, and saves preset_id and the role', async () => {
    renderFlow();
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    await screen.findByText('Started from the Suricata EVE JSON (HTTP) preset');
    cont();
    await screen.findByText('Synthetic sample');
    cont();
    const review = await screen.findByText('Started from');
    expect(review.nextElementSibling).toHaveTextContent('Suricata EVE JSON (HTTP)');
    expect(screen.getByText('Records are').nextElementSibling).toHaveTextContent('Events');
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][0].config).toMatchObject({ preset_id: SURICATA.id, role: 'events', format_hint: 'ndjson' });
  });

  it('says the three evidence cases on Review', async () => {
    const withExtra = { ...SURICATA, evidence_fields_extra: ['alert.signature', 'flow_id'] };
    const hook = { ...WEBHOOK, presets: [withExtra] } as ConnectorManifest;
    const { unmount } = renderFlow([hook]);
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    cont();
    await screen.findByText('Synthetic sample');
    cont();
    expect(await screen.findByText(/A copy of your global list as it is now, with 2 fields from the preset first\./)).toBeInTheDocument();
    unmount();
    settingsMock.mockResolvedValue({ prefs: { evidence_fields: ['*'] } });
    renderFlow([hook]);
    fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
    cont();
    await screen.findByText('Synthetic sample');
    cont();
    expect(await screen.findByText('Your global list already includes every field, so nothing is added.')).toBeInTheDocument();
  });

  describe('the refusals land on their fields', () => {
    async function toSave() {
      renderFlow();
      fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
      cont();
      await screen.findByText('Synthetic sample');
      cont();
      await screen.findByText('Started from');
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
      });
    }
    const refuse = (code: string, message: string) =>
      saveMock.mockRejectedValue(new ApiError(422, code, { detail: { code, message } }));

    it('an unknown preset returns to the catalogue', async () => {
      refuse('source_preset_unknown', 'This version does not know that preset.');
      await toSave();
      expect(await screen.findByText('That preset could not be used.')).toBeInTheDocument();
      expect(screen.getByText('This version does not know that preset.')).toBeInTheDocument();
      expect(screen.getByLabelText('Search products and connectors')).toBeInTheDocument();
    });

    it('a records path returns to Configure, with the field focused (SRC2 T3)', async () => {
      refuse('source_records_path_invalid', 'The records list field must be a dotted path.');
      const hook = {
        ...WEBHOOK,
        config_fields: [...(WEBHOOK.config_fields ?? []), { key: 'records_path', label: 'Records path', type: 'string' }],
      } as ConnectorManifest;
      renderFlow([hook]);
      fireEvent.click(screen.getByRole('button', { name: /Suricata EVE JSON/ }));
      cont();
      await screen.findByText('Synthetic sample');
      cont();
      await screen.findByText('Started from');
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
      });
      expect(await screen.findByText('Records list field')).toBeInTheDocument();
      expect(screen.getByText('The records list field must be a dotted path.')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Records path')).toHaveFocus());
    });

    it('a severity values map returns to the mapping step', async () => {
      refuse('source_severity_map_invalid', 'Severity values must be numbers from 0 to 100.');
      await toSave();
      expect(await screen.findByText('Severity values must be numbers from 0 to 100.')).toBeInTheDocument();
      expect(screen.getByText('Synthetic sample')).toBeInTheDocument();
    });
  });
});
