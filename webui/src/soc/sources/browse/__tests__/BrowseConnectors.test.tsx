/**
 * Round 21 SRC part 2 (SRC-D14, SPEC 6.4, 13.2): Browse connectors, the catalogue read only. The
 * sheet says why nothing can be connected (Demo mode, or no manage grant); a card opens its detail
 * and "All connectors" returns focus to that card; Connect stays focusable, disabled with its
 * reason; the sample preview runs only with `sources:manage`; a connector's detail renders the key
 * guides' slot inside `data-slot="connector-guides"` (KGD C1).
 */
import * as React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { parseMock } = vi.hoisted(() => ({ parseMock: vi.fn() }));
vi.mock('@/lib/api-sources', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-sources')>('@/lib/api-sources');
  return { ...actual, parsePreview: parseMock };
});

import type { ConnectorPreset } from '@/lib/types';
import BrowseConnectors, { BROWSE_REASON_DEMO, BROWSE_REASON_PERMISSION } from '../BrowseConnectors';
import { MAPS_DEFAULTS_NOTE, mapsReading } from '../ConnectorDetail';
import { SenderStepsBody } from '../../add/PresetSetup';
import { FORTIGATE, SURICATA, SYSLOG, WEBHOOK, WINDOWS, ELASTIC } from '../../__tests__/preset-fixtures';

const CONNECTORS = [ELASTIC, SYSLOG, WEBHOOK];

function renderSheet(props: Partial<React.ComponentProps<typeof BrowseConnectors>> = {}) {
  return render(<BrowseConnectors open onOpenChange={vi.fn()} connectors={CONNECTORS} reason="demo" canPreview {...props} />);
}

beforeEach(() => {
  parseMock.mockReset().mockResolvedValue({ format: 'ndjson', records: 1, events: [], suggestions: {}, truncated: false, error: null });
});

describe('BrowseConnectors', () => {
  it('opens on its title and says why nothing can be connected', async () => {
    const { unmount } = renderSheet();
    const sheet = await screen.findByTestId('browse-connectors');
    await waitFor(() => expect(within(sheet).getByRole('heading', { name: 'Connectors' })).toHaveFocus());
    expect(within(sheet).getByText('What Agentic SOC can read or receive.')).toBeInTheDocument();
    expect(within(sheet).getByTestId('browse-reason')).toHaveTextContent(BROWSE_REASON_DEMO);
    unmount();
    renderSheet({ reason: 'permission' });
    expect(await screen.findByTestId('browse-reason')).toHaveTextContent(BROWSE_REASON_PERMISSION);
  });

  it('shows a preset in detail, with Connect disabled and its reason, and returns focus to its card', async () => {
    renderSheet();
    const card = await screen.findByRole('button', { name: /Fortinet FortiGate \(CEF\)/ });
    fireEvent.click(card);
    const detail = await screen.findByTestId('connector-detail');
    await waitFor(() => expect(within(detail).getByRole('heading', { level: 3, name: FORTIGATE.name })).toHaveFocus());
    expect(within(detail).getByText('Syslog listener, through Syslog')).toBeInTheDocument();
    expect(within(detail).getByText('What it maps')).toBeInTheDocument();
    expect(within(detail).getByRole('button', { name: 'Set up the sender' })).toHaveAttribute('aria-expanded', 'true');
    // The footer says the reason beside Connect, so the header leaves it out (SRC2 X11).
    expect(screen.queryByTestId('browse-reason')).toBeNull();
    const connect = within(detail).getByRole('button', { name: 'Connect' });
    expect(connect).toHaveAttribute('aria-disabled', 'true');
    expect(connect).not.toBeDisabled();
    const reasonId = connect.getAttribute('aria-describedby') as string;
    expect(document.getElementById(reasonId)).toHaveTextContent(BROWSE_REASON_DEMO);
    fireEvent.click(within(detail).getByRole('button', { name: 'All connectors' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Fortinet FortiGate \(CEF\)/ })).toHaveFocus());
    expect(screen.queryByTestId('connector-detail')).toBeNull();
  });

  it('runs the sample preview only for a viewer who manages sources', async () => {
    const { unmount } = renderSheet({ canPreview: true });
    fireEvent.click(await screen.findByRole('button', { name: /Suricata EVE JSON/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preview the sample' }));
    await waitFor(() => expect(parseMock).toHaveBeenCalledTimes(1));
    expect(parseMock.mock.calls[0][0]).toMatchObject({ source_type: 'webhook', payload: SURICATA.sample });
    expect(screen.queryByRole('button', { name: 'Use my own payload' })).toBeNull();
    unmount();
    renderSheet({ canPreview: false });
    fireEvent.click(await screen.findByRole('button', { name: /Suricata EVE JSON/ }));
    const detail = await screen.findByTestId('connector-detail');
    expect(within(detail).getByText('Synthetic sample')).toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: 'Preview the sample' })).toBeNull();
  });

  it("lists a connector's fields and keeps the key guides' slot", async () => {
    renderSheet();
    fireEvent.click(await screen.findByRole('button', { name: /^Elasticsearch/ }));
    const detail = await screen.findByTestId('connector-detail');
    expect(within(detail).getByText('Poll a read-only Elasticsearch index pattern. Uses the read-only key.')).toBeInTheDocument();
    const asks = within(detail).getByRole('heading', { name: 'What it asks for' }).nextElementSibling as HTMLElement;
    expect(within(asks).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Elasticsearch URL', 'API key (read-only), Secret']);
    // The slot holds KGD's body (contract C1): the connector's key guides by title.
    const slot = detail.querySelector('[data-slot="connector-guides"]') as HTMLElement | null;
    expect(slot).not.toBeNull();
    const guides = within(slot as HTMLElement).getByRole('list', { name: 'Key guides' });
    expect(within(guides).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Find your Elastic Cloud endpoint',
      'Create a read-only Elasticsearch API key',
    ]);
  });
});

describe('What it maps (SRC2 X3)', () => {
  const text = (preset: ConnectorPreset, manifest: typeof SYSLOG, key: Parameters<typeof mapsReading>[2]) => mapsReading(preset, manifest, key).text;

  it('says a CEF preset reads its values from the message, never "The default fields"', () => {
    for (const key of ['source_ip_field', 'user_field', 'host_field', 'rule_field', 'rule_name_field', 'severity_field', 'message_field'] as const) {
      expect(text(FORTIGATE, SYSLOG, key)).toBe('Read from the CEF message');
    }
    expect(text(FORTIGATE, SYSLOG, 'time_field')).toBe('From the time in the message');
  });

  it('says Not set by this preset for a partly mapped preset, and the default fields only for a fully mapped one', () => {
    expect(text(WINDOWS, ELASTIC, 'severity_field')).toBe('Not set by this preset');
    expect(text(WINDOWS, ELASTIC, 'host_field')).toBe('Not set by this preset');
    expect(mapsReading({ ...WINDOWS, field_mapping: { rule_field: 'event.code' } }, ELASTIC, 'rule_field').path).toBe('event.code');
    expect(text(SURICATA, WEBHOOK, 'host_field')).toBe('The default fields');
  });

  it('explains Not set by this preset under the list', async () => {
    render(<BrowseConnectors open onOpenChange={vi.fn()} connectors={[ELASTIC, SYSLOG, WEBHOOK]} reason="demo" canPreview={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /Windows Security events/ }));
    const detail = await screen.findByTestId('connector-detail');
    expect(within(detail).getByText(MAPS_DEFAULTS_NOTE)).toBeInTheDocument();
    expect(within(detail).queryByText('The default fields')).toBeNull();
  });
});

describe('the sender steps render text only (SRC2 T2, #9)', () => {
  it('renders markup in a step as text and an unsafe link as plain text', () => {
    const preset: ConnectorPreset = {
      ...FORTIGATE,
      steps: ['Run <b>x</b> then `end`.'],
      warnings: ['<img src=x onerror=alert(1)>'],
      links: [
        { label: 'Bad page', href: 'javascript:alert(1)', publisher: 'Nobody' },
        { label: 'Plain http', href: 'http://docs.fortinet.com/x', publisher: 'Nobody' },
      ],
    };
    const { container } = render(<SenderStepsBody preset={preset} />);
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/Run <b>x<\/b> then/)).toBeInTheDocument();
    expect(screen.getByText('end', { selector: 'code' })).toBeInTheDocument();
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('Bad page')).toBeInTheDocument();
  });

  it('draws an allowed link inline with its new tab words, and the stamp continues its sentence', () => {
    const { container } = render(<SenderStepsBody preset={{ ...FORTIGATE, verified_against: 'both pages' }} />);
    const link = container.querySelector('a') as HTMLAnchorElement;
    expect(link.className).not.toMatch(/inline-flex/);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveTextContent('(opens in a new tab)');
    expect(screen.getByText(/Verified on .+ against both pages\./)).toBeInTheDocument();
  });
});
