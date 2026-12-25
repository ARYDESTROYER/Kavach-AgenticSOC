import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('@/soc/theme', () => ({ useTheme: () => ({ isDark: false }) }));

import type { ConfiguredStatus, SourceInstance } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { KeysSection, deploymentPatterns } from '../keys';
import { SettingsSectionContext } from '../primitives';
import { SECTION_META_BY_ID } from '../settings-sections-meta';

// I43: the key guide panel is a lazy chunk. Load it once before the file, so a case's one second
// wait for the guide never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/key-guides/KeyGuidePanel');
});

describe('KeysSection composition', () => {
  it('groups write-only credentials under the one Settings-wide save contract', () => {
    // The Settings shell hands every section its registry title and help (one source).
    const meta = SECTION_META_BY_ID.keys;
    const { container } = render(
      <TooltipProvider>
        <SettingsSectionContext.Provider value={{ title: meta.title, help: meta.help }}>
          <KeysSection
            configured={{ openai_api_key: true } as ConfiguredStatus}
            draft={{ openai_api_key: 'replacement' }}
            setDraft={vi.fn()}
            saving={false}
            readOnly={false}
          />
        </SettingsSectionContext.Provider>
      </TooltipProvider>,
    );

    // Round 14 (C9 option A): three groups, each a titled panel of key rows.
    expect(container.querySelectorAll('[data-settings-group]')).toHaveLength(3);
    for (const title of ['Data access', 'AI runtime', 'Threat intelligence']) {
      expect(screen.getByRole('heading', { name: title, level: 3 })).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Secret keys', level: 2 })).toBeInTheDocument();
    // No per-section save: the Settings save bar saves keys; the explanation is the help tip.
    expect(screen.queryByRole('button', { name: 'Update keys' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About Secret keys' })).toBeInTheDocument();
    expect(screen.queryByText(/write-only/i)).not.toBeInTheDocument();
  });

  it('disables write-only inputs while the Settings save is in flight', () => {
    render(
      <TooltipProvider>
        <KeysSection
          configured={{} as ConfiguredStatus}
          draft={{}}
          setDraft={vi.fn()}
          saving
          readOnly={false}
        />
      </TooltipProvider>,
    );

    expect(screen.getByLabelText('OpenAI API key')).toBeDisabled();
  });

  it('shows the key guides under five rows and writes the deployment pattern in (Round 21, KGD)', async () => {
    const { container } = render(
      <TooltipProvider>
        <KeysSection
          configured={{} as ConfiguredStatus}
          draft={{}}
          setDraft={vi.fn()}
          saving={false}
          readOnly={false}
          logPatterns="soc-logs-*, all-logs-*"
        />
      </TooltipProvider>,
    );
    const rows = [...container.querySelectorAll<HTMLElement>('[data-setting-row="field"]')];
    const guided = rows.filter((row) => within(row).queryByRole('button', { name: 'Where do I find this?' }));
    expect(guided.map((row) => row.querySelector('label')?.textContent)).toEqual([
      'Elasticsearch read-only API key',
      'OpenAI API key',
      'Anthropic API key',
      'AbuseIPDB API key',
      'VirusTotal API key',
    ]);
    expect(screen.getByText("Read-only key for the deployment's own log indices.")).toBeInTheDocument();
    expect(screen.getByText('IP reputation. The same key as on its enrichment panel.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(guided[0]).getByRole('button', { name: 'Where do I find this?' }));
    });
    const panel = await within(guided[0]).findByTestId('key-guide-panel');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["soc-logs-*", "all-logs-*"]');
    expect(within(panel).getAllByText('Uses the index patterns this deployment reads.').length).toBeGreaterThan(0);
  });

  // Review KGD2-C3: the deployment's key also serves each Elasticsearch source on the
  // deployment's connection, so their patterns are written in too; a source with its own
  // address or key, and a Demo row, add none.
  it('writes in the patterns of the sources on the deployment connection', async () => {
    const sources = [
      { id: 'on-deployment', source_type: 'elasticsearch', config: { data_view_pattern: 'edr-*,fw-*' }, configured_secrets: [] },
      {
        id: 'fed',
        source_type: 'elasticsearch',
        config: { es_url: '', index_patterns: [{ pattern: 'auth-*', role: 'alerts' }, { pattern: 'noise-*', role: 'ignore' }] },
      },
      { id: 'own-address', source_type: 'elasticsearch', config: { es_url: 'https://other:9200', data_view_pattern: 'other-*' } },
      { id: 'own-key', source_type: 'elasticsearch', config: { data_view_pattern: 'keyed-*' }, configured_secrets: ['es_api_key'] },
      { id: 'demo', source_type: 'elasticsearch', demo: true, config: { data_view_pattern: 'logs-demo-*' } },
      { id: 'hook', source_type: 'webhook', config: { data_view_pattern: 'hook-*' } },
    ] as SourceInstance[];
    expect(deploymentPatterns('all-logs-*, edr-*', sources)).toEqual({
      values: ['all-logs-*', 'edr-*', 'fw-*', 'auth-*'],
      of: 'deployment',
    });
    const { container } = render(
      <TooltipProvider>
        <KeysSection
          configured={{} as ConfiguredStatus}
          draft={{}}
          setDraft={vi.fn()}
          saving={false}
          readOnly={false}
          logPatterns="all-logs-*"
          sources={sources}
        />
      </TooltipProvider>,
    );
    const row = [...container.querySelectorAll<HTMLElement>('[data-setting-row="field"]')][0];
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: 'Where do I find this?' }));
    });
    const panel = await within(row).findByTestId('key-guide-panel');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent(
      '"names": ["all-logs-*", "edr-*", "fw-*", "auth-*"]',
    );
  });
});
