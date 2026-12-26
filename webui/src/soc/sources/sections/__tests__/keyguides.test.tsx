/**
 * Round 21 (KGD SPEC 5.10, 11.3, 11.4): the key guides in the Connection section of Add a
 * source, the source page and the setup wizard.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/soc/theme', () => ({ useTheme: () => ({ isDark: false }) }));

import { draftFrom, emptyFeed, type SourceDraft } from '../../draft';
import { ConnectionSection, draftPatterns } from '../ConnectionSection';
import { SectionLevelContext } from '../SectionShell';

const REQUEST = 'POST /_security/api_key\n{\n  "names": ["all-logs-*"]\n}';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  setup_help: '1. **Elasticsearch URL**: the address.\n2. Select **Test connection**.',
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true, help: 'The address of the Elasticsearch HTTP API.' },
    {
      key: 'es_api_key',
      label: 'API key (read-only)',
      type: 'password',
      secret: true,
      help: 'A key that can only read the log indices.',
      help_link: 'https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys',
      help_code: REQUEST,
      help_code_language: 'json',
    },
    { key: 'es_ca_cert', label: 'CA certificate (PEM)', type: 'textarea', help: 'Paste the PEM text.' },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', default: 'all-logs-*' }],
} as unknown as ConnectorManifest;

const OPENSEARCH = {
  ...ES,
  source_type: 'opensearch',
  display_name: 'OpenSearch',
  read_support: 'not_yet',
  setup_help: '1. This backend cannot read OpenSearch yet.\n2. **OpenSearch URL**: the address.',
  auth_fields: [
    { key: 'es_url', label: 'OpenSearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'Credential (read-only)', type: 'password', secret: true, help_code: 'basic' },
  ],
} as unknown as ConnectorManifest;

const EVENT_HUB = {
  source_type: 'azure_event_hub',
  display_name: 'Azure Event Hubs',
  category: 'queue',
  ingest_modes: ['push_queue'],
  setup_help: '1. Paste the connection string.',
  auth_fields: [{ key: 'connection_string', label: 'Connection string', type: 'password', secret: true, required: true }],
  config_fields: [{ key: 'eventhub_name', label: 'Event Hub name', type: 'string', required: true }],
} as unknown as ConnectorManifest;

const HOOK = {
  source_type: 'webhook',
  display_name: 'Generic Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  setup_help: '1. Save the source to get its address.',
  auth_fields: [
    { key: 'auth', label: 'Authentication', type: 'select', options: ['bearer', 'hmac', 'none'], default: 'bearer' },
    { key: 'token', label: 'Bearer token', type: 'password', secret: true, generate: 'token' },
    { key: 'shared_secret', label: 'HMAC shared secret', type: 'password', secret: true, generate: 'token' },
  ],
  config_fields: [],
} as unknown as ConnectorManifest;

function Harness({ manifest, initial, readOnly = false }: { manifest: ConnectorManifest; initial: SourceDraft; readOnly?: boolean }) {
  const [draft, setDraft] = React.useState(initial);
  return (
    <ConnectionSection
      manifest={manifest}
      draft={draft}
      onChange={setDraft}
      configuredSecrets={[]}
      secretLost={[]}
      showValidation={false}
      readOnly={readOnly}
    />
  );
}

/** Opens the guide under the field `key` and waits for its steps. */
async function openGuide(key: string) {
  const field = document.querySelector(`[data-guide-field="${key}"]`) as HTMLElement;
  expect(field, `guided field ${key}`).not.toBeNull();
  await act(async () => {
    fireEvent.click(within(field).getByRole('button', { name: 'Where do I find this?' }));
  });
  return within(field).findByTestId('key-guide-panel');
}

// I43: the key guide panel is a lazy chunk. Load it once before the file, so a case's one second
// wait for the guide never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/key-guides/KeyGuidePanel');
});

describe('Connection section key guides', () => {
  it('Elasticsearch shows guides under the URL and the key, both full width, and no old disclosure', () => {
    render(<Harness manifest={ES} initial={draftFrom(ES, null)} />);
    for (const key of ['es_url', 'es_api_key']) {
      const field = document.querySelector(`[data-guide-field="${key}"]`) as HTMLElement;
      expect(within(field).getByRole('button', { name: 'Where do I find this?' })).toBeInTheDocument();
      expect(field.parentElement).toHaveClass('md:col-span-2');
    }
    expect(screen.queryByText('How to create a read-only key')).toBeNull();
    expect(document.body.textContent?.toLowerCase()).not.toContain('tlsoc');
    // A field with a guide shows the guide, not its example; Learn more stays.
    expect(within(document.querySelector('[data-guide-field="es_api_key"]') as HTMLElement).queryByText('Show an example')).toBeNull();
    expect(screen.getByRole('link', { name: /Learn more about API key \(read-only\)/ })).toHaveAttribute('target', '_blank');
    // A connector with guides has no How to connect in this section (KGD-D7).
    expect(screen.queryByText('How to connect')).toBeNull();
    // No help popover in any field.
    expect(screen.queryByRole('button', { name: /^Help for / })).toBeNull();
  });

  it('a new Elasticsearch draft on the Connect step writes the default pattern into the key guide', async () => {
    const draft = draftFrom(ES, null);
    expect(draft.feeds).toEqual([]);
    expect(draft.pattern).toBe('all-logs-*');
    render(<Harness manifest={ES} initial={draft} />);
    const panel = await openGuide('es_api_key');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["all-logs-*"]');
    expect(within(panel).getAllByText('Uses the index patterns this source reads.').length).toBeGreaterThan(0);
  });

  it('a draft with feeds writes the read feeds in; a bare star leaves the placeholder', async () => {
    const fed = { ...draftFrom(ES, null), feeds: [emptyFeed('logs-a-*', 'events'), emptyFeed('logs-b-*', 'alerts'), emptyFeed('noise-*', 'ignore')] };
    expect(draftPatterns(fed)).toEqual({ values: ['logs-a-*', 'logs-b-*'], of: 'source' });
    const { unmount } = render(<Harness manifest={ES} initial={fed} />);
    let panel = await openGuide('es_api_key');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["logs-a-*", "logs-b-*"]');
    unmount();
    render(<Harness manifest={ES} initial={{ ...draftFrom(ES, null), pattern: '*' }} />);
    panel = await openGuide('es_api_key');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["all-logs-*"]');
    expect(within(panel).queryByTestId('key-guide-patterns-line')).toBeNull();
  });

  it('read-only mode shows the guides and offers no Generate', () => {
    render(<Harness manifest={HOOK} initial={draftFrom(HOOK, null)} readOnly />);
    expect(screen.getByRole('button', { name: 'Where do I find this?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Generate/ })).toBeNull();
  });

  it('OpenSearch says it cannot be read yet, has no key guide and shows How to connect', () => {
    render(<Harness manifest={OPENSEARCH} initial={draftFrom(OPENSEARCH, null)} />);
    const callout = screen.getByTestId('not-read-yet');
    expect(callout).toHaveTextContent('Not read by this backend yet');
    expect(callout).toHaveTextContent(
      'This backend cannot read OpenSearch yet. You can save the source, but Test connection will say that it reads Elasticsearch only.',
    );
    expect(screen.queryByRole('button', { name: 'Where do I find this?' })).toBeNull();
    // Without a guide the field shows its example.
    expect(screen.getByText('Show an example')).toBeInTheDocument();
    const how = screen.getByTestId('how-to-connect');
    expect(how).toHaveTextContent('How to connect');
    expect(within(how).getByText('OpenSearch URL').tagName).toBe('STRONG');
    // Review KX-16: the callout says it once; How to connect leaves its own line out and
    // starts its steps at 1.
    expect(how).not.toHaveTextContent('This backend cannot read OpenSearch yet');
    expect(within(how).getAllByRole('listitem')).toHaveLength(1);
    expect(how.querySelector('ol')).not.toHaveAttribute('start');
    expect(screen.getAllByText(/This backend cannot read OpenSearch yet/)).toHaveLength(1);
  });

  // Review KX-3: the example scrolls from the keyboard and its field spans the grid; KX-10:
  // both disclosures turn the trigger's chevron and hide the browser marker.
  it('shows an example in a focusable region, in a field that spans the grid', () => {
    const { container } = render(<Harness manifest={OPENSEARCH} initial={draftFrom(OPENSEARCH, null)} />);
    const example = screen.getByTestId('field-example');
    const code = within(example).getByRole('region', { name: 'Example for Credential (read-only)', hidden: true });
    expect(code.tagName).toBe('PRE');
    expect(code).toHaveAttribute('tabindex', '0');
    const cell = example.closest('.md\\:col-span-2');
    expect(cell).not.toBeNull();
    for (const details of [example, screen.getByTestId('how-to-connect')]) {
      expect(details).toHaveClass('group');
      const summary = details.querySelector('summary') as HTMLElement;
      expect(summary).toHaveClass('list-none');
      expect(summary.querySelector('svg.group-open\\:rotate-180')).not.toBeNull();
    }
    expect(container.querySelectorAll('.max-w-\\[46rem\\]').length).toBeGreaterThan(0);
  });

  // Review KX-10: How to connect keeps its own copy of the summary classes so neither chunk
  // loads the other; this holds the two copies together.
  it('draws both disclosure summaries with one class string', async () => {
    const { DISCLOSURE_SUMMARY } = await import('../fields');
    const { HOW_TO_CONNECT_SUMMARY } = await import('@/soc/key-guides/HowToConnect');
    expect(HOW_TO_CONNECT_SUMMARY).toBe(DISCLOSURE_SUMMARY);
  });

  // Review KX-5: a guided field stops at one readable column; KX-13: Learn more and the guide
  // trigger share a line.
  it('caps a guided field at 46rem and puts Learn more on the trigger line', () => {
    render(<Harness manifest={ES} initial={draftFrom(ES, null)} />);
    const key = document.querySelector('[data-guide-field="es_api_key"]') as HTMLElement;
    expect(key).toHaveClass('max-w-[46rem]');
    const trigger = within(key).getByRole('button', { name: 'Where do I find this?' });
    const learn = within(key).getByRole('link', { name: /Learn more/ });
    expect(learn.parentElement).toBe(trigger.parentElement);
  });

  // Review KGD2-C6: a help_link that is not http(s) never becomes a link (a manifest can come
  // from a connector plugin).
  it('links Learn more only for an http(s) address', () => {
    const plugin = (href: string) =>
      ({
        ...EVENT_HUB,
        source_type: 'kafka',
        auth_fields: [{ key: 'brokers', label: 'Brokers', type: 'string', help: 'Hosts.', help_link: href }],
      }) as unknown as ConnectorManifest;
    const { unmount } = render(<Harness manifest={plugin('javascript:alert(1)')} initial={draftFrom(plugin('x'), null)} />);
    expect(screen.queryByRole('link', { name: /Learn more/ })).toBeNull();
    unmount();
    render(<Harness manifest={plugin('https://kafka.apache.org/documentation/')} initial={draftFrom(plugin('x'), null)} />);
    expect(screen.getByRole('link', { name: /Learn more/ })).toHaveAttribute('href', 'https://kafka.apache.org/documentation/');
  });

  // Integration review EXP-1: the guide's title sits one level under the section that holds
  // the field, so the outline never skips a level (h2 then h4 on the source page did).
  it.each([
    ['the source page', undefined, 2, 3],
    ['the Add a source flow', 3, 3, 4],
    ['the setup wizard step', 4, 4, 5],
  ] as const)('a guide opened in %s is titled one level under its section', async (_where, provided, section, guide) => {
    const harness = <Harness manifest={ES} initial={draftFrom(ES, null)} />;
    render(provided ? <SectionLevelContext.Provider value={provided}>{harness}</SectionLevelContext.Provider> : harness);
    expect(screen.getByRole('heading', { level: section, name: 'Connection' })).toBeInTheDocument();
    const panel = await openGuide('es_api_key');
    expect(within(panel).getByRole('heading', { level: guide, name: 'Create a read-only Elasticsearch API key' })).toBeInTheDocument();
    // The outline, in document order, never goes down more than one level at a time.
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => Number(h.tagName.slice(1)));
    for (let i = 1; i < levels.length; i += 1) expect(levels[i] - levels[i - 1], levels.join(' ')).toBeLessThanOrEqual(1);
  });

  it('Event Hubs shows the guide under Connection string', () => {
    render(<Harness manifest={EVENT_HUB} initial={draftFrom(EVENT_HUB, null)} />);
    const field = document.querySelector('[data-guide-field="connection_string"]') as HTMLElement;
    expect(within(field).getByRole('button', { name: 'Where do I find this?' })).toBeInTheDocument();
    expect(document.querySelector('[data-guide-field="eventhub_name"]')).toBeNull();
  });

  it('the webhook token offers Generate a token and the shared secret Generate a secret', () => {
    render(<Harness manifest={HOOK} initial={draftFrom(HOOK, null)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate a token' }));
    const token = screen.getByLabelText('Bearer token') as HTMLInputElement;
    expect(token.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(screen.getByText('Your new token')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate a secret' })).toBeInTheDocument();
  });

  // Review KX-9: the help line sits under its input, before Generate and the new token.
  it('reads input, help, then Generate', () => {
    const withHelp = {
      ...HOOK,
      auth_fields: HOOK.auth_fields?.map((f) => (f.key === 'token' ? { ...f, help: 'A secret you create.' } : f)),
    } as unknown as ConnectorManifest;
    render(<Harness manifest={withHelp} initial={draftFrom(withHelp, null)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate a token' }));
    const input = screen.getByLabelText('Bearer token');
    const help = screen.getByText('A secret you create.');
    const generate = screen.getByRole('button', { name: /Generate a new token|Generate a token/ });
    const box = screen.getByText('Your new token');
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(input, help)).toBe(true);
    expect(after(help, generate)).toBe(true);
    expect(after(help, box)).toBe(true);
  });

  it('older server manifests: no generate, no read_support, Markdown setup text as text', () => {
    const older = {
      ...HOOK,
      setup_help: '## Connect\n1. Save the source.\n2. See [the docs](https://example.com).',
      auth_fields: HOOK.auth_fields?.map(({ generate: _generate, ...rest }) => rest),
    } as unknown as ConnectorManifest;
    render(<Harness manifest={{ ...older, source_type: 'kafka' } as ConnectorManifest} initial={draftFrom(older, null)} />);
    expect(screen.queryByRole('button', { name: /^Generate/ })).toBeNull();
    expect(screen.queryByTestId('not-read-yet')).toBeNull();
    const how = screen.getByTestId('how-to-connect');
    expect(within(how).queryByRole('heading')).toBeNull();
    expect(within(how).queryByRole('link')).toBeNull();
    expect(how).toHaveTextContent('[the docs](https://example.com)');
  });
});
