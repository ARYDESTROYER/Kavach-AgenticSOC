/**
 * Round 19 SRC (sources SPEC 5.4 "Wizard", 7.2 "WizardSourceFlow"): the setup wizard embeds
 * the same flow inline (no sheet); "Edit" opens Connect with the saved values and a lost
 * key reads "Enter again (lost at restart)" only on the source page; the save notice says
 * what the server confirmed.
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, setupStatus: vi.fn().mockResolvedValue({ configured: {} }) } };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
// SRC2 C5: the wizard reads the routing mode for the Events help.
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: vi.fn().mockResolvedValue({ mode: 'volume' }) }));

import { sourceSaveNotice, withDemoted, WizardSourceFlow } from '../WizardSourceFlow';
import { WEBHOOK } from '../../__tests__/preset-fixtures';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [],
} as unknown as ConnectorManifest;

describe('WizardSourceFlow', () => {
  it('renders the flow inline, starting at Choose a connector', async () => {
    render(<WizardSourceFlow connectors={[ES]} onSaved={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId('wizard-source-flow')).toBeInTheDocument();
    // The steps are a lazy chunk; a loaded machine can take over a second to import them.
    expect(await screen.findByRole('heading', { level: 3, name: 'Choose a connector' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it("words a push source's Events help for the deployment's routing mode (SRC2 C5)", async () => {
    render(<WizardSourceFlow connectors={[ES, WEBHOOK]} onSaved={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Generic Webhook/ }, { timeout: 5000 }));
    expect(await screen.findByText(/a cluster goes to an investigation when its routing score reaches the floor/)).toBeInTheDocument();
  });

  it('opens Edit on Connect with the saved values', async () => {
    const existing: SourceInstance = {
      id: 'es-1',
      source_type: 'elasticsearch',
      display_name: 'Prod ES',
      ingest_mode: 'pull',
      config: { es_url: 'https://es:9200', data_view_pattern: 'logs-*' },
      configured_secrets: ['es_api_key'],
    };
    render(<WizardSourceFlow connectors={[ES]} existing={existing} onSaved={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Connect' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES');
    expect(screen.getByLabelText('Source ID')).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Elasticsearch URL' })).toHaveValue('https://es:9200');
    expect(screen.getByText('Saved')).toBeInTheDocument();
    // Round 21 (KGD review KX-6): under the wizard's own steps the flow keeps no rail at any
    // width and names its step in line, so a key guide gets the form's full width.
    const rail = screen.getByRole('list', { name: 'Steps', hidden: true });
    expect(rail).not.toHaveClass('lg:block');
    expect(screen.getByText(/^Step \d+ of \d+/).querySelector('span')).not.toHaveClass('lg:hidden');
  });

  it('says only what the server confirmed', () => {
    const src = { id: 'a', source_type: 'x', is_primary: false };
    expect(sourceSaveNotice({ sources: [] }, 'a', { primaryRequested: false, demo: false }).tone).toBe('warning');
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: false, demo: true }).text).toBe(
      'Saved. Real sources appear here after Demo mode is turned off.',
    );
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: true, demo: false })).toEqual({
      tone: 'warning',
      text: 'Source saved. Only a pull source can be the primary source.',
    });
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: false, demo: false, savedOff: true }).text).toMatch(/turned off/);
  });

  it('puts a demoted source in the list at its new revision, and leaves a list that holds none as it is (I65)', () => {
    const a: SourceInstance = { id: 'a', source_type: 'elasticsearch', is_primary: true, updated_at: 'r1' };
    const b: SourceInstance = { id: 'b', source_type: 'elasticsearch', is_primary: false, updated_at: 'r2' };
    const list = [a, b];
    const next = withDemoted(list, [{ id: 'a', updated_at: 'r3' }]);
    expect(next).toEqual([{ ...a, is_primary: false, updated_at: 'r3' }, b]);
    expect(next[1]).toBe(b);
    // The wizard's step hides rows it removed only while its list is the one they were removed
    // from, so a save that demoted none of the listed sources keeps that list.
    expect(withDemoted(list, [{ id: 'gone', updated_at: 'r4' }])).toBe(list);
  });
});
