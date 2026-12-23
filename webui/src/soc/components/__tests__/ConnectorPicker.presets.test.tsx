/**
 * Round 21 SRC part 2 (SPEC 5.3, 6.1, 13.2): the catalogue with presets. Product groups come
 * first in their order (an empty group is not shown), then "Or choose a connector"; one search
 * reads vendor, product and connector words and says how many match; capability words; one
 * roving tab stop across products and connectors; no bordered chip around a mark; the full
 * first sentence; `read_support` drives the backend note; an older server lists connectors only;
 * Not built yet is computed; the trademark notice.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';
import { SourceOrPresetMark } from '@/soc/sources/PresetMark';
import { cardSentence, ConnectorPicker, ingestWord } from '../ConnectorPicker';
import { ELASTIC, FORTIGATE, SURICATA, SYSLOG, WEBHOOK, WINDOWS } from '../../sources/__tests__/preset-fixtures';

const CONNECTORS = [ELASTIC, SYSLOG, WEBHOOK];

function renderPicker(props: Partial<React.ComponentProps<typeof ConnectorPicker>> = {}) {
  const onSelect = vi.fn();
  const onSelectPreset = vi.fn();
  const view = render(<ConnectorPicker connectors={CONNECTORS} onSelect={onSelect} onSelectPreset={onSelectPreset} {...props} />);
  return { onSelect, onSelectPreset, unmount: view.unmount };
}

const headings = () => screen.getAllByRole('heading').map((h) => h.textContent);

describe('ConnectorPicker with presets', () => {
  it('lists the product groups in order, then the connectors, and leaves empty groups out', () => {
    renderPicker();
    expect(headings()).toEqual(['Firewalls', 'Network monitoring', 'Operating systems', 'SIEM and log stores', 'Network transports', 'Not built yet']);
    expect(screen.getByText('Or choose a connector')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Endpoint' })).toBeNull();
  });

  it('finds products by vendor and connectors by protocol, and says how many match', () => {
    renderPicker();
    const search = screen.getByLabelText('Search products and connectors');
    fireEvent.change(search, { target: { value: 'fortinet' } });
    expect(screen.getByRole('button', { name: /Fortinet FortiGate \(CEF\)/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 product or connector matches');
    fireEvent.change(search, { target: { value: 'syslog' } });
    expect(screen.getByRole('button', { name: /^Syslog/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fortinet FortiGate/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 products and connectors match');
    fireEvent.change(search, { target: { value: 'okta' } });
    expect(screen.getByRole('status')).toHaveTextContent('No product or connector matches.');
    expect(screen.getByText(/Try another word, or send any format through Generic Webhook or Syslog\./)).toBeInTheDocument();
  });

  it('words each preset capability and names its connector', () => {
    renderPicker();
    const fortigate = screen.getByRole('button', { name: /Fortinet FortiGate/ });
    expect(within(fortigate).getByText('Partly mapped')).toBeInTheDocument();
    expect(within(fortigate).getByText(FORTIGATE.summary)).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /Suricata/ })).getByText('Fields mapped')).toBeInTheDocument();
  });

  it('chooses a preset with its base connector, and a connector on its own', () => {
    const { onSelect, onSelectPreset } = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: /Suricata/ }));
    expect(onSelectPreset).toHaveBeenCalledWith(SURICATA, WEBHOOK);
    fireEvent.click(screen.getByRole('button', { name: /^Generic Webhook/ }));
    expect(onSelect).toHaveBeenCalledWith(WEBHOOK);
  });

  it('is one tab stop across products and connectors', () => {
    renderPicker();
    const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-card-key]'));
    expect(cards.map((c) => c.dataset.cardKey)).toEqual([
      `preset:${FORTIGATE.id}`,
      `preset:${SURICATA.id}`,
      `preset:${WINDOWS.id}`,
      'connector:elasticsearch',
      'connector:webhook',
      'connector:syslog',
    ]);
    expect(cards.filter((c) => c.tabIndex === 0)).toHaveLength(1);
    act(() => cards[2].focus());
    fireEvent.keyDown(cards[2], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cards[3]);
    expect(cards[3].tabIndex).toBe(0);
  });

  it('draws the mark without a bordered chip around it', () => {
    renderPicker();
    for (const card of document.querySelectorAll<HTMLButtonElement>('button[data-card-key]')) {
      const mark = card.querySelector('svg[data-source-mark], svg[data-category-mark]') as SVGElement;
      expect(mark).not.toBeNull();
      expect(mark.parentElement).toBe(card);
    }
  });

  it('shows the full first sentence of a connector and the backend note from read_support', () => {
    const opensearch = { ...ELASTIC, source_type: 'opensearch', display_name: 'OpenSearch', presets: [], read_support: 'not_yet' } as ConnectorManifest;
    renderPicker({ connectors: [...CONNECTORS, opensearch] });
    expect(screen.getByText('Receive syslog over UDP, TCP or TLS.')).toBeInTheDocument();
    const os = screen.getByRole('button', { name: /^OpenSearch/ });
    expect(within(os).getByText('Not read by this backend yet')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /^Elasticsearch/ })).queryByText('Not read by this backend yet')).toBeNull();
  });

  it('lists connectors only for an older server, or without a preset handler', () => {
    const old = CONNECTORS.map((c) => ({ ...c, presets: undefined }) as ConnectorManifest);
    const { unmount } = render(<ConnectorPicker connectors={old} onSelect={vi.fn()} onSelectPreset={vi.fn()} />);
    expect(screen.queryByText('Or choose a connector')).toBeNull();
    expect(document.querySelectorAll('button[data-card-key^="preset:"]')).toHaveLength(0);
    unmount();
    render(<ConnectorPicker connectors={CONNECTORS} onSelect={vi.fn()} />);
    expect(screen.getByLabelText('Search connectors')).toBeInTheDocument();
    expect(document.querySelectorAll('button[data-card-key^="preset:"]')).toHaveLength(0);
  });

  it('computes Not built yet, and says the names are trademarks of their owners', () => {
    const splunk = { ...WEBHOOK, source_type: 'splunk', display_name: 'Splunk', presets: [] } as ConnectorManifest;
    const { unmount } = renderPicker();
    const planned = screen.getByTestId('not-built-yet');
    expect(within(planned).getByText('Splunk')).toBeInTheDocument();
    expect(within(planned).queryByText('Syslog')).toBeNull();
    expect(screen.getByTestId('trademark-notice')).toHaveTextContent(
      'Product names are trademarks of their owners. Agentic SOC uses them only to say which products it works with, and this implies no endorsement.',
    );
    unmount();
    renderPicker({ connectors: [...CONNECTORS, splunk] });
    expect(within(screen.getByTestId('not-built-yet')).queryByText('Splunk')).toBeNull();
  });
});

describe('ConnectorPicker, SRC part 2 review fixes', () => {
  it('says nothing about what is built while no manifest is loaded (SRC2 C2)', () => {
    renderPicker({ connectors: [] });
    expect(screen.queryByTestId('not-built-yet')).toBeNull();
    expect(screen.queryByText(/No product or connector matches/)).toBeNull();
    expect(screen.getByTestId('catalogue-unavailable')).toHaveTextContent('The connector list is not available. Try again in a moment.');
  });

  it('chooses nothing on Enter in an empty search field (SRC2 X14)', () => {
    const { onSelect, onSelectPreset } = renderPicker();
    fireEvent.keyDown(screen.getByLabelText('Search products and connectors'), { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onSelectPreset).not.toHaveBeenCalled();
  });

  it('filters Not built yet by the search, and points to a product preset (SRC2 X14)', () => {
    renderPicker();
    const search = screen.getByLabelText('Search products and connectors');
    fireEvent.change(search, { target: { value: 'splunk' } });
    const planned = screen.getByTestId('not-built-yet');
    expect(within(planned).getByText('Splunk')).toBeInTheDocument();
    expect(within(planned).queryByText(/QRadar/)).toBeNull();
    expect(screen.getByText(/Several of them can send through a product preset\./)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'okta' } });
    expect(screen.queryByTestId('not-built-yet')).toBeNull();
  });

  it('lists a preset of a category this version does not know under Other products, with its connector mark (SRC2 C3)', () => {
    const future = { ...SURICATA, id: 'future-email', name: 'Future mail gateway', category: 'email_gateway' } as unknown as typeof SURICATA;
    const hook = { ...WEBHOOK, presets: [SURICATA, future] } as ConnectorManifest;
    renderPicker({ connectors: [ELASTIC, SYSLOG, hook] });
    expect(screen.getByRole('heading', { name: 'Other products' })).toBeInTheDocument();
    const card = screen.getByRole('button', { name: /Future mail gateway/ });
    expect(card.querySelector('svg[data-category-mark]')).toBeNull();
    expect(card.querySelector('svg[data-source-mark]')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Search products and connectors'), { target: { value: 'future' } });
    expect(screen.getByRole('status')).toHaveTextContent('1 product or connector matches');
  });

  it("keeps a saved source's connector mark when its preset's category has no drawing here (SRC2 C3)", () => {
    const future = { ...SURICATA, id: 'future-email', category: 'email_gateway' } as unknown as typeof SURICATA;
    const hook = { ...WEBHOOK, presets: [future] } as ConnectorManifest;
    const source = { id: 'wh', source_type: 'webhook', display_name: 'Mail', enabled: true, config: { preset_id: 'future-email' } } as SourceInstance;
    const { container } = render(<SourceOrPresetMark source={source} manifests={[hook]} />);
    expect(container.querySelector('svg[data-category-mark]')).toBeNull();
    expect(container.querySelector('svg[data-source-mark]')).not.toBeNull();
  });

  it('writes each card in plain words: no asides, no clause after a semicolon, and File tail for a file (SRC2 X7)', () => {
    expect(cardSentence({ source_type: 'aws_sqs', description: 'Consume an SQS queue by long-polling; messages are deleted after emit (offset advance).' })).toBe(
      'Consume an SQS queue by long-polling.',
    );
    expect(cardSentence({ source_type: 'file', description: 'Tail a file or directory from a byte offset (stdlib; rotation-aware). On-box/mounted logs.' })).toBe(
      'Tail a file or directory from a byte offset.',
    );
    expect(cardSentence({ source_type: 'hec', description: "Accepts the Splunk envelope at this Console's /api/ingest/ address, not at /services/collector." })).toBe(
      "Receives the Splunk HTTP Event Collector format at this source's own address.",
    );
    expect(ingestWord({ ...WEBHOOK, source_type: 'file', category: 'file', ingest_modes: ['object_store'] } as ConnectorManifest)).toBe('File tail');
  });

  it("marks a type the Demo simulates in Not built yet (SRC2 X2)", () => {
    renderPicker({ simulatedTypes: ['qradar'] });
    const planned = screen.getByTestId('not-built-yet');
    expect(within(planned).getAllByText(/simulated in this Demo/)).toHaveLength(1);
  });
});
