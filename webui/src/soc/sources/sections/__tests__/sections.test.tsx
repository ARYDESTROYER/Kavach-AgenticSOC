/**
 * Round 19 SRC (sources SPEC 5.5, 7.2 "section tests"; D40): the Configuration sections.
 * One place for mappings with the "Moved from Advanced settings" note; a secret's help
 * said once, "Saved" or "Enter again (lost at restart)"; an HTTP receiver's address; the
 * feed role a required choice with the mode-aware Events help; a feed pattern that keeps
 * focus while typed (ported from the retired SourceEditor test); push sources without
 * Feeds.
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { draftFrom, emptyFeed, type SourceDraft } from '../../draft';
import { ConnectionSection } from '../ConnectionSection';
import { eventsRoleHelp, FeedsSection } from '../FeedsSection';
import { FieldMappingSection } from '../FieldMappingSection';
import { ConfigurationTab } from '../../page/ConfigurationTab';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true, help: 'A read-only API key scoped to the log indices.' },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', default: 'logs-*' }],
} as unknown as ConnectorManifest;
const HOOK = {
  source_type: 'webhook',
  display_name: 'Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  auth_fields: [{ key: 'token', label: 'Bearer token', type: 'password', secret: true, help: 'Sent as a bearer token.' }],
  config_fields: [],
} as unknown as ConnectorManifest;

function Harness({ initial, children }: { initial: SourceDraft; children: (d: SourceDraft, set: (d: SourceDraft) => void) => React.ReactNode }) {
  const [d, setD] = React.useState(initial);
  return <>{children(d, setD)}</>;
}

describe('ConnectionSection', () => {
  it('says a secret help once, and Saved or Enter again (lost at restart)', () => {
    const d = draftFrom(ES, { id: 'es', source_type: 'elasticsearch', ingest_mode: 'pull', config: {} });
    const { rerender } = render(
      <ConnectionSection manifest={ES} draft={d} onChange={vi.fn()} configuredSecrets={['es_api_key']} secretLost={[]} showValidation={false} />,
    );
    expect(screen.getAllByText('A read-only API key scoped to the log indices.')).toHaveLength(1);
    expect(screen.queryByText(/Stored in the secret store/)).toBeNull();
    expect(screen.getByText('Saved')).toBeInTheDocument();
    rerender(<ConnectionSection manifest={ES} draft={d} onChange={vi.fn()} configuredSecrets={['es_api_key']} secretLost={['es_api_key']} showValidation={false} />);
    expect(screen.getByText('Enter again (lost at restart)')).toBeInTheDocument();
    // The field's own name is its label only (no help text folded in).
    expect(screen.getByRole('textbox', { name: 'Elasticsearch URL' })).toHaveAttribute('aria-required', 'true');
  });

  it("shows an HTTP receiver's address once saved, and says when it works before", () => {
    const d = draftFrom(HOOK, null);
    const { rerender } = render(
      <ConnectionSection manifest={HOOK} draft={d} onChange={vi.fn()} configuredSecrets={[]} secretLost={[]} showValidation={false} />,
    );
    expect(screen.getByText('The address works once you save the source.')).toBeInTheDocument();
    rerender(<ConnectionSection manifest={HOOK} draft={d} onChange={vi.fn()} configuredSecrets={[]} secretLost={[]} showValidation={false} savedId="wh-1" />);
    expect(screen.getByText(/\/api\/ingest\/wh-1$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });
});

describe('FieldMappingSection', () => {
  it('holds all eight mappings and notes a value moved from Advanced settings', () => {
    const d = draftFrom(ES, { id: 'es', source_type: 'elasticsearch', ingest_mode: 'pull', config: { field_mappings_extra: { host_field: 'agent.name' } } });
    render(<FieldMappingSection draft={d} onChange={vi.fn()} />);
    for (const label of ['Time field', 'Source IP', 'User', 'Host', 'Rule', 'Rule name', 'Severity', 'Message']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByLabelText('Host')).toHaveValue('agent.name');
    expect(screen.getAllByText('Moved from Advanced settings. Saving keeps it here.')).toHaveLength(1);
  });
});

describe('FeedsSection (D40)', () => {
  it('makes the role a required choice with no silent default', () => {
    const d = { ...draftFrom(ES, null), feeds: [emptyFeed('logs-*')] };
    render(<FeedsSection draft={d} onChange={vi.fn()} showValidation />);
    const group = screen.getByRole('radiogroup');
    expect(group).toHaveAttribute('aria-required', 'true');
    for (const name of ['Feed 1: Alerts', 'Feed 1: Events', 'Feed 1: Ignore']) expect(screen.getByRole('radio', { name })).not.toBeChecked();
    expect(screen.getByText('Choose a role for this feed.')).toBeInTheDocument();
  });

  it('words the Events help for the routing mode', () => {
    expect(eventsRoleHelp('signal')).toMatch(/when a signal fires/);
    expect(eventsRoleHelp('volume', 70)).toBe(
      'Raw logs. Correlated into clusters; a cluster goes to an investigation when its routing score reaches the floor of 70. The rest wait in Case Manager under Event activity.',
    );
  });

  it('keeps focus on the pattern while typing (no remount)', () => {
    const d = { ...draftFrom(ES, null), feeds: [emptyFeed('', 'events')] };
    render(<Harness initial={d}>{(draft, set) => <FeedsSection draft={draft} onChange={set} showValidation={false} />}</Harness>);
    const input = screen.getByLabelText('Index pattern') as HTMLInputElement;
    input.focus();
    for (const ch of ['l', 'o', 'g', 's']) fireEvent.change(input, { target: { value: input.value + ch } });
    expect(document.activeElement).toBe(screen.getByLabelText('Index pattern'));
    expect(screen.getByLabelText('Index pattern')).toHaveValue('logs');
  });

  it('offers Split into feeds on an un-fed source', () => {
    const d = { ...draftFrom(ES, null), pattern: 'logs-*' };
    const onChange = vi.fn();
    render(<FeedsSection draft={d} onChange={onChange} showValidation={false} />);
    expect(screen.getByText('All data (no feeds configured)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Split into feeds' }));
    expect(onChange.mock.calls[0][0].feeds.map((f: { role: string }) => f.role)).toEqual(['alerts', 'events']);
  });
});

describe('Configuration for a push source', () => {
  it('has Field mapping but no Feeds section', () => {
    const src: SourceInstance = { id: 'wh-1', source_type: 'webhook', ingest_mode: 'push_http', config: {} };
    const d = draftFrom(HOOK, src);
    render(
      <ConfigurationTab
        source={src}
        manifest={HOOK}
        draft={d}
        setDraft={vi.fn()}
        dirty={false}
        onDiscard={vi.fn()}
        onSaved={vi.fn()}
        onReload={vi.fn()}
        canManage
        demo={false}
        hints={{}}
        typeLabel="Webhook"
      />,
    );
    expect(screen.getByRole('heading', { name: 'Field mapping' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Feeds' })).toBeNull();
  });
});
