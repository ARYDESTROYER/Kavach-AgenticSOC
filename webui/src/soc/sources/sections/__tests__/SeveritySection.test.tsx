/**
 * Integration ruling I1 (SAFE-1): a source never holds both severity values and a severity ladder
 * maximum. The values are written on the 0 to 100 scale, so a ladder applied after them read every
 * event as Critical; the server refuses both (`422 source_severity_map_invalid`), and the Severity
 * section disables the ladder field beside the values with one sentence saying why, then enables it
 * once the values are removed.
 *
 * Rulings I11 and I12: a source an earlier version saved with both reads by its severity values and
 * ignores the ladder maximum. The section reads the stored source on every render (the source page
 * does not remount it after a save), says the held sentence with Clear only while the field holds
 * the stored value, says any other value is refused at save, and reads an empty field as it should.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/api-sources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-sources')>()),
  saveSourceAtomic: vi.fn(),
}));

import { ApiError } from '@/lib/api';
import { saveSourceAtomic, type SourceSaveRequest } from '@/lib/api-sources';

import { draftFrom, draftKey, type SourceDraft } from '../../draft';
import { ConfigurationTab } from '../../page/ConfigurationTab';
import { useSavedSource } from '../../SourcePage';
import { SeveritySection, severityValueMap } from '../OtherSections';

const HOOK = {
  source_type: 'webhook',
  display_name: 'Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  auth_fields: [],
  config_fields: [],
} as unknown as ConnectorManifest;

const WHY = 'Severity values already read on the 0 to 100 scale, so this source takes no ladder maximum. Remove them to set one.';

const IGNORED = 'An earlier version saved this ladder maximum beside the severity values. It is ignored while severity values are set.';
const REFUSED =
  'A source with severity values takes no ladder maximum, so saving this value is refused. Clear it, or remove the severity values.';
const CLEARED = 'Severity values already read on the 0 to 100 scale, so this field stays empty. Save to clear the ladder maximum saved before.';
/** The server's refusal (`422 source_severity_map_invalid`, `routes_source_test.SEVERITY_MAP_WITH_LADDER_MESSAGE`). */
const SERVER_BOTH =
  'Severity values already read on the 0 to 100 scale, so this source cannot also have a severity ladder maximum. Remove the severity values or clear the ladder maximum.';

const VALUES = { '1': 50, '2': 30, '*': 10 };

function source(config: Record<string, unknown>, ceiling: number | null = null): SourceInstance {
  return {
    id: 'wh-1',
    source_type: 'webhook',
    ingest_mode: 'push_http',
    display_name: 'Webhook',
    enabled: true,
    config,
    severity_scale_max: ceiling,
    updated_at: '2026-12-24T00:00:00Z',
  } as SourceInstance;
}

function draft(config: Record<string, unknown>, ceiling: number | null = null): SourceDraft {
  return draftFrom(HOOK, source(config, ceiling));
}

function Harness({
  initial,
  push = true,
  suggested,
  saved,
}: {
  initial: SourceDraft;
  push?: boolean;
  suggested?: number;
  saved?: SourceInstance | null;
}) {
  const [d, setD] = React.useState(initial);
  return <SeveritySection draft={d} onChange={setD} push={push} suggested={suggested} saved={saved} />;
}

function describedBy(field: HTMLElement): string[] {
  return field.getAttribute('aria-describedby')?.split(' ') ?? [];
}

describe('SeveritySection beside severity values (ruling I1)', () => {
  it('disables the ladder field and says why', () => {
    render(<Harness initial={draft({ severity_value_map: { '1': 50, '2': 30, '*': 10 } })} suggested={10} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeDisabled();
    const why = screen.getByText(WHY);
    expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(why.id);
    // The last test's suggestion is not offered for a field that cannot take it.
    expect(screen.queryByText(/The last test suggests/)).toBeNull();
  });

  it('enables the field and moves focus to it once the values are removed', async () => {
    render(<Harness initial={draft({ severity_value_map: { '1': 50, '*': 10 } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove severity values' }));
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.queryByText(WHY)).toBeNull();
    fireEvent.change(field, { target: { value: '10' } });
    expect(field).toHaveValue('10');
  });

  it('opens a source saved with both on the held sentence and Clear (I12)', () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    render(<Harness initial={draftFrom(HOOK, stored)} saved={stored} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    expect(field).toHaveValue('10');
    const held = screen.getByText(IGNORED);
    expect(describedBy(field)).toContain(held.id);
    expect(screen.getByRole('button', { name: 'Clear ladder maximum' })).toHaveTextContent('Clear');
    expect(screen.queryByText(WHY)).toBeNull();
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('clears the held value with Clear, keeps the field and says an empty field is right (I11)', async () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    render(<Harness initial={draftFrom(HOOK, stored)} saved={stored} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear ladder maximum' }));
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toHaveValue('');
    expect(field).toBeEnabled();
    await waitFor(() => expect(field).toHaveFocus());
    expect(describedBy(field)).toContain(screen.getByText(CLEARED).id);
    expect(screen.queryByText(IGNORED)).toBeNull();
    expect(screen.queryByText(WHY)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear ladder maximum' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Ladder maximum cleared. Save to keep the change.');
  });

  it('says the held sentence only while the field holds the stored value (I11)', () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    render(<Harness initial={draftFrom(HOOK, stored)} saved={stored} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    field.focus();
    fireEvent.change(field, { target: { value: '' } });
    // The field keeps focus while it is cleared (a field disabled under the caret drops it).
    expect(field).toBeEnabled();
    expect(field).toHaveFocus();
    expect(screen.getByText(CLEARED)).toBeInTheDocument();
    expect(screen.queryByText(WHY)).toBeNull();
    // A value the person types is not the one an earlier version saved.
    fireEvent.change(field, { target: { value: '8' } });
    expect(screen.queryByText(IGNORED)).toBeNull();
    expect(describedBy(field)).toContain(screen.getByText(REFUSED).id);
    expect(screen.queryByRole('button', { name: 'Clear ladder maximum' })).toBeNull();
    // The stored value typed back reads as held again, however it is written.
    fireEvent.change(field, { target: { value: '10.0' } });
    expect(screen.getByText(IGNORED)).toBeInTheDocument();
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('says a ladder beside values is refused when no stored source holds it (Add flow)', () => {
    render(<Harness initial={draft({ severity_value_map: VALUES }, 10)} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    expect(describedBy(field)).toContain(screen.getByText(REFUSED).id);
    expect(screen.queryByText(IGNORED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear ladder maximum' })).toBeNull();
  });

  /** A stored map with no usable entry: the server applies no values and reads the ladder (I18). */
  const UNUSABLE = { 'bad key!': 50 };

  it('reads a map with no usable entry as the server does: no values, the ladder applied (I18)', () => {
    const stored = source({ severity_value_map: UNUSABLE }, 10);
    render(<Harness initial={draftFrom(HOOK, stored)} saved={stored} suggested={8} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    expect(field).toHaveValue('10');
    for (const sentence of [WHY, IGNORED, REFUSED, CLEARED]) expect(screen.queryByText(sentence)).toBeNull();
    expect(describedBy(field)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Clear ladder maximum' })).toBeNull();
    // No severity values are listed, so there are none to remove, and the last test's
    // suggestion is offered as for any source that takes a ladder.
    expect(screen.queryByTestId('severity-values')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove severity values' })).toBeNull();
    expect(screen.getByText(/The last test suggests 8\./)).toBeInTheDocument();
    // A value typed beside it is not refused either.
    fireEvent.change(field, { target: { value: '8' } });
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('keeps the field enabled for a map with no usable entry and no ladder (I1, I18)', () => {
    render(<Harness initial={draft({ severity_value_map: UNUSABLE })} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    expect(screen.queryByText(WHY)).toBeNull();
    // Only the usable entries are values: beside one usable entry the field is held.
    const { unmount } = render(<Harness initial={draft({ severity_value_map: { ...UNUSABLE, '1': 50 } })} />);
    expect(screen.getAllByLabelText('Severity ladder maximum')[1]).toBeDisabled();
    expect(screen.getByText(WHY)).toBeInTheDocument();
    expect(screen.getByText('Severity values: 1 reads as 50.')).toBeInTheDocument();
    unmount();
  });

  it('keeps the field for a push source without values and for a pull source', () => {
    const { unmount } = render(<Harness initial={draft({})} suggested={10} />);
    expect(screen.getByLabelText('Severity ladder maximum')).toBeEnabled();
    expect(screen.getByText(/The last test suggests 10\./)).toBeInTheDocument();
    expect(screen.queryByText(WHY)).toBeNull();
    unmount();
    render(<Harness initial={draft({ severity_value_map: { '1': 50 } })} push={false} />);
    expect(screen.getByLabelText('Severity ladder maximum')).toBeEnabled();
    expect(screen.queryByText(WHY)).toBeNull();
  });
});

/**
 * The source page as it holds the Configuration tab: the stored source and the draft live above
 * the tab, a save hands back the stored source and a fresh draft, and the tab is not remounted.
 * The page's list changes only when the list reload lands, later or never (NEW-SEV-2), and as
 * SourcePage does the page reads the source the save returned until then (`useSavedSource`,
 * ruling I19), so the draft is reset from it at once.
 * The save is the server's never-both rule with NP-1's leave-it rule (`refuse_severity_map_with_ladder`).
 */
function PageHarness({ initial, reload }: { initial: SourceInstance; reload?: () => Promise<SourceInstance | null> }) {
  const [listed, setListed] = React.useState(initial);
  const { source: stored, saved } = useSavedSource(listed);
  const seed = React.useMemo(() => draftFrom(HOOK, stored), [stored]);
  const [d, setD] = React.useState(seed);
  return (
    <ConfigurationTab
      source={stored}
      manifest={HOOK}
      draft={d}
      setDraft={setD}
      dirty={draftKey(d) !== draftKey(seed)}
      onDiscard={() => setD(seed)}
      onSaved={(updated) => {
        saved(updated);
        if (updated) setD(draftFrom(HOOK, updated));
        void (reload ? reload() : Promise.resolve(updated))
          .then((next) => {
            if (next) setListed(next);
          })
          .catch(() => undefined);
      }}
      onReload={vi.fn()}
      canManage
      demo={false}
      hints={{}}
      typeLabel="Webhook"
    />
  );
}

/** A list reload the test lands (or fails) when it chooses. */
function heldReload(server: { current: () => SourceInstance }) {
  let land: (() => void) | null = null;
  let fail: (() => void) | null = null;
  const reload = () =>
    new Promise<SourceInstance | null>((resolve, reject) => {
      land = () => resolve(server.current());
      fail = () => reject(new Error('The list could not be read.'));
    });
  return { reload, land: () => land?.(), fail: () => fail?.() };
}

function serverSave(initial: SourceInstance) {
  let stored = initial;
  const bodies: SourceSaveRequest[] = [];
  vi.mocked(saveSourceAtomic).mockImplementation(async (body) => {
    bodies.push(body);
    const map = (body.config as Record<string, unknown>).severity_value_map;
    // The server's usable-map rule (`clean_severity_value_map`), which the golden table
    // `severity-values.contract.json` holds `severityValueMap` to (ruling I18).
    const usable = severityValueMap(body.config as Record<string, unknown>).length > 0;
    const ladder = body.severity_scale_max ?? null;
    const unchanged =
      JSON.stringify(map ?? null) === JSON.stringify(stored.config.severity_value_map ?? null) &&
      ladder === stored.severity_scale_max;
    if (usable && ladder != null && !unchanged) {
      throw new ApiError(422, 'Unprocessable', { detail: { code: 'source_severity_map_invalid', message: SERVER_BOTH } });
    }
    stored = { ...stored, config: body.config as Record<string, unknown>, severity_scale_max: ladder, updated_at: 'saved' };
    return { ok: true, sources: [stored] };
  });
  return { bodies, current: () => stored };
}

describe('the Configuration tab on a source saved with both (I11, I12)', () => {
  beforeEach(() => {
    vi.mocked(saveSourceAtomic).mockReset();
  });

  /**
   * The Severity section's own element (SectionShell's `source-section-severity`, the region named
   * Severity), with no fallback to the page (ruling I17): a section that is not there fails the
   * query instead of widening it to sentences elsewhere on the page.
   */
  const section = () => within(screen.getByRole('region', { name: 'Severity' }));

  it('reads only the Severity section, never a sentence elsewhere on the page (I17)', () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    render(<PageHarness initial={stored} />);
    const region = screen.getByRole('region', { name: 'Severity' });
    expect(region).toHaveAttribute('id', 'source-section-severity');
    // A decoy outside the section, holding a sentence the section does not show now.
    const decoy = document.createElement('p');
    decoy.textContent = REFUSED;
    document.body.appendChild(decoy);
    try {
      expect(screen.getByText(REFUSED)).toBe(decoy);
      expect(section().queryByText(REFUSED)).toBeNull();
      expect(section().getByText(IGNORED)).toBeInTheDocument();
    } finally {
      decoy.remove();
    }
  });

  it('refuses a new value typed after the held one is cleared, with the server sentence', async () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    const { bodies } = serverSave(stored);
    render(<PageHarness initial={stored} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(section().getByText(IGNORED)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '' } });
    expect(section().getByText(CLEARED)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '8' } });
    expect(section().getByText(REFUSED)).toBeInTheDocument();
    expect(section().queryByText(IGNORED)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The source could not be saved.');
    expect(alert).toHaveTextContent(SERVER_BOTH);
    expect(bodies.at(-1)?.severity_scale_max).toBe(8);
    // Nothing was saved: the field still holds what was typed, and says so.
    expect(field).toHaveValue('8');
    expect(section().getByText(REFUSED)).toBeInTheDocument();
  });

  /** The section's reading once the ladder is cleared beside the values. */
  const expectNoLadder = () => {
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeDisabled();
    expect(section().getByText(WHY)).toBeInTheDocument();
    for (const sentence of [IGNORED, CLEARED, REFUSED]) expect(section().queryByText(sentence)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear ladder maximum' })).toBeNull();
    expect(section().getByRole('status')).toHaveTextContent(/^$/);
  };

  it('saves a cleared ladder as an explicit null, then shows no held sentence, also when reopened', async () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    const server = serverSave(stored);
    const list = heldReload(server);
    const { unmount } = render(<PageHarness initial={stored} reload={list.reload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear ladder maximum' }));
    expect(section().getByRole('status')).toHaveTextContent('Ladder maximum cleared. Save to keep the change.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('severity_scale_max', null);
    expect(server.bodies[0].config).toHaveProperty('severity_value_map', VALUES);
    // Straight after the save, before the page's list reload lands, the same tab (not
    // remounted) reads the stored source the save returned (NEW-SEV-2).
    expectNoLadder();
    // And once it lands.
    await act(async () => list.land());
    expectNoLadder();
    // Reopened on the saved source: the same reading.
    unmount();
    render(<PageHarness initial={server.current()} />);
    expectNoLadder();
  });

  it('keeps reading the saved source when the list reload after the save fails', async () => {
    const stored = source({ severity_value_map: VALUES }, 10);
    const server = serverSave(stored);
    const list = heldReload(server);
    render(<PageHarness initial={stored} reload={list.reload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear ladder maximum' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    await act(async () => list.fail());
    expectNoLadder();
  });

  it('saves a new ladder beside a stored map with no usable entry, which the server accepts (I18)', async () => {
    const stored = source({ severity_value_map: { 'bad key!': 50 } }, 10);
    const server = serverSave(stored);
    render(<PageHarness initial={stored} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    for (const sentence of [WHY, IGNORED, REFUSED, CLEARED]) expect(section().queryByText(sentence)).toBeNull();
    fireEvent.change(field, { target: { value: '8' } });
    expect(section().queryByText(REFUSED)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(server.bodies[0]).toHaveProperty('severity_scale_max', 8);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(server.current().severity_scale_max).toBe(8);
    expect(screen.getByLabelText('Severity ladder maximum')).toBeEnabled();
    expect(screen.getByLabelText('Severity ladder maximum')).toHaveValue('8');
    for (const sentence of [WHY, IGNORED, REFUSED, CLEARED]) expect(section().queryByText(sentence)).toBeNull();
  });
});
