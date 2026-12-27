/**
 * Round 19 SRC fix (SRC-X16): the connector cards are one tab stop with arrow keys inside,
 * ArrowDown in Search moves to the first match and Enter there chooses it, each card has a
 * one-line description, and OpenSearch and Wazuh say this backend does not read them yet.
 * Round 21 (SRC part 2): a card shows the first sentence of its description in full (up to
 * three lines), and "Not read by this backend yet" comes from the manifest's `read_support`.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';
import { ConnectorPicker, oneLine } from '../ConnectorPicker';

const connectors = [
  { source_type: 'elasticsearch', display_name: 'Elasticsearch / ELK', category: 'siem', ingest_modes: ['pull'],
    description: 'Poll a read-only Elasticsearch index pattern. Uses the read-only key.' },
  { source_type: 'opensearch', display_name: 'OpenSearch', category: 'siem', ingest_modes: ['pull'], read_support: 'not_yet',
    // The manifest's wording since ruling I77, with a parenthetical aside the card drops.
    description: 'The OpenSearch connector is registered and a source can be saved, but this backend cannot read OpenSearch (a cluster or Amazon OpenSearch Service) yet. Until it can, the source reads no data; this backend reads Elasticsearch only.' },
  { source_type: 'wazuh', display_name: 'Wazuh indexer', category: 'edr_xdr', ingest_modes: ['pull'], read_support: 'not_yet', description: 'Wazuh alerts.' },
  { source_type: 'webhook', display_name: 'Generic Webhook', category: 'transport', ingest_modes: ['push_http'], description: 'Receive JSON.' },
] as unknown as ConnectorManifest[];

describe('ConnectorPicker keyboard and copy', () => {
  it('is one tab stop with arrows, Home and End inside', () => {
    render(<ConnectorPicker connectors={connectors} onSelect={vi.fn()} />);
    const cards = screen.getAllByRole('button');
    expect(cards.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    cards[0].focus();
    fireEvent.keyDown(cards[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cards[1]);
    expect(cards[1].tabIndex).toBe(0);
    expect(cards[0].tabIndex).toBe(-1);
    fireEvent.keyDown(cards[1], { key: 'End' });
    expect(document.activeElement).toBe(cards[cards.length - 1]);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(document.activeElement).toBe(cards[0]);
  });

  it('moves from Search to the first match and chooses it with Enter', () => {
    const onSelect = vi.fn();
    render(<ConnectorPicker connectors={connectors} onSelect={onSelect} />);
    const search = screen.getByRole('textbox', { name: 'Search connectors' });
    fireEvent.change(search, { target: { value: 'web' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveTextContent('Generic Webhook');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ source_type: 'webhook' }));
  });

  it('gives each card one line and marks the connectors this backend does not read yet', () => {
    render(<ConnectorPicker connectors={connectors} onSelect={vi.fn()} />);
    // The card drops a parenthetical aside (SRC2 X7); the detail keeps the full description.
    expect(
      screen.getByText('The OpenSearch connector is registered and a source can be saved, but this backend cannot read OpenSearch yet.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Not read by this backend yet')).toHaveLength(2);
    expect(oneLine('', 'webhook')).toBe('webhook');
    expect(oneLine('x '.repeat(80), 'f').length).toBeLessThanOrEqual(93);
  });
});
