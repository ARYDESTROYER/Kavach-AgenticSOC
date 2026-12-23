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

import BrowseConnectors, { BROWSE_REASON_DEMO, BROWSE_REASON_PERMISSION } from '../BrowseConnectors';
import { FORTIGATE, SURICATA, SYSLOG, WEBHOOK, ELASTIC } from '../../__tests__/preset-fixtures';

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
    expect(within(detail).getByRole('button', { name: 'Set up Fortinet to send' })).toHaveAttribute('aria-expanded', 'true');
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
    const slot = detail.querySelector('[data-slot="connector-guides"]');
    expect(slot).not.toBeNull();
    expect(slot).toBeEmptyDOMElement();
  });
});
