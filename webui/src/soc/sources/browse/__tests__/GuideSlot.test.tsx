/**
 * Round 21 (KGD contract C1, SPEC 11.3): the body of the Browse connectors guide slot.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';

import { GuideSlot } from '../GuideSlot';

const manifest = (source_type: string, keys: string[], extra: Partial<ConnectorManifest> = {}): ConnectorManifest => ({
  source_type,
  display_name: source_type,
  category: 'siem',
  auth_fields: keys.map((key) => ({ key, label: key, type: 'text' })),
  config_fields: [],
  setup_help: '1. Fill in the fields.\n2. Save the source.',
  ...extra,
});

describe('GuideSlot', () => {
  it('Elasticsearch lists its two guides by title, then How to connect', () => {
    render(<GuideSlot manifest={manifest('elasticsearch', ['es_url', 'es_api_key', 'es_ca_cert'])} />);
    const list = screen.getByRole('list', { name: 'Key guides' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Find your Elastic Cloud endpoint', 'Create a read-only Elasticsearch API key']);
    const how = screen.getByTestId('how-to-connect');
    expect(how).toHaveTextContent('How to connect');
    expect(list.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Generic Webhook lists its guide and How to connect', () => {
    render(<GuideSlot manifest={manifest('webhook', ['auth', 'token', 'shared_secret'])} />);
    expect(screen.getByRole('button', { name: 'Create a token for a webhook source' })).toBeInTheDocument();
    expect(screen.getByTestId('how-to-connect')).toBeInTheDocument();
  });

  it('Syslog shows only How to connect', () => {
    render(<GuideSlot manifest={manifest('syslog', ['host', 'port'])} />);
    expect(screen.queryByRole('list', { name: 'Key guides' })).toBeNull();
    expect(screen.getByTestId('how-to-connect')).toBeInTheDocument();
  });

  it('OpenSearch says it cannot be read yet', () => {
    render(<GuideSlot manifest={manifest('opensearch', ['es_url', 'es_api_key'], { read_support: 'not_yet', display_name: 'OpenSearch' })} />);
    expect(screen.getByTestId('connector-not-read-yet')).toHaveTextContent('This backend cannot read OpenSearch yet.');
    expect(screen.queryByRole('list', { name: 'Key guides' })).toBeNull();
  });
});
