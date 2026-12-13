/**
 * Round 19 (EVR, SPEC 5.4, 7.3): Settings, Advanced, Event routing: the role note while
 * sources declare no role, the upgrade note, the mode with its help, the rows that apply
 * only on a signal, and the events share row.
 */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { EventsRoutingSummary, Preferences } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';

import {
  EventRoutingGroup,
  SIGNAL_MODE_HELP,
  SIGNAL_ONLY_NOTE,
  UPGRADE_NOTE,
  roleCalloutText,
  undeclaredNames,
  volumeModeHelp,
} from '../event-routing';
import { SETTING_ANCHORS, SETTINGS_SECTIONS_META } from '../settings-sections-meta';

expect.extend(toHaveNoViolations);

const SUMMARY: EventsRoutingSummary = {
  mode: 'signal',
  changed_on_upgrade: false,
  undeclared: [
    { source_id: 'elasticsearch', name: '', implicit: true },
    { source_id: 'wazuh-1', name: 'Wazuh manager', implicit: false },
  ],
  counts: { event_activity_open: 3 },
};

function prefs(over: Record<string, unknown> = {}): Preferences {
  return {
    auto_investigate_risk_floor: 70,
    budget: { enabled: true, daily_usd: 10, events_share: 0.6 },
    events_routing: { mode: 'signal', severity_signal: 'high', mitre_rule_signal: true },
    ...over,
  } as unknown as Preferences;
}

/** Let the summary read land inside act (it is read on mount). */
async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function renderGroup(p: Preferences, summary: EventsRoutingSummary = SUMMARY, persisted?: Preferences) {
  const update = vi.fn();
  const onNavigate = vi.fn();
  const utils = render(
    <TooltipProvider>
      <EventRoutingGroup
        prefs={p}
        persistedPrefs={persisted}
        update={update}
        onNavigate={onNavigate}
        loadSummary={async () => summary}
      />
    </TooltipProvider>,
  );
  return { ...utils, update, onNavigate };
}

describe('Event routing settings', () => {
  it('names the sources that declare no role and links to Sources', async () => {
    const { onNavigate } = renderGroup(prefs());
    const callout = await screen.findByTestId('event-routing-role-callout');
    expect(callout).toHaveTextContent(
      "These sources do not say which of their records are alerts: This deployment's Elasticsearch connection and Wazuh manager.",
    );
    expect(callout).toHaveTextContent('stay in Active');
    // A warning that stays: it has no dismiss control.
    expect(within(callout).queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
    await userEvent.setup().click(within(callout).getByRole('button', { name: 'Open Sources' }));
    expect(onNavigate).toHaveBeenCalledWith('sources');
  });

  it('says nothing about roles when every feed declares one', async () => {
    renderGroup(prefs(), { ...SUMMARY, undeclared: [] });
    await settle();
    expect(screen.queryByTestId('event-routing-role-callout')).not.toBeInTheDocument();
  });

  it('shows the upgrade note from the saved settings until the mode is saved', async () => {
    const saved = prefs({ events_routing: { mode: 'signal', changed_on_upgrade: true } });
    renderGroup(prefs(), SUMMARY, saved);
    await settle();
    expect(screen.getByTestId('event-routing-upgrade-callout')).toHaveTextContent(UPGRADE_NOTE);
  });

  it('switches the mode and words its help', async () => {
    const { update, rerender } = renderGroup(prefs());
    await settle();
    expect(screen.getByTestId('event-routing-mode-help')).toHaveTextContent(SIGNAL_MODE_HELP);
    await userEvent.setup().click(screen.getByRole('radio', { name: 'On the routing score' }));
    expect(update).toHaveBeenCalledWith({ events_routing: expect.objectContaining({ mode: 'volume' }) });
    rerender(
      <TooltipProvider>
        <EventRoutingGroup prefs={prefs({ events_routing: { mode: 'volume' } })} update={update} loadSummary={async () => SUMMARY} />
      </TooltipProvider>,
    );
    await settle();
    expect(screen.getByTestId('event-routing-mode-help')).toHaveTextContent(volumeModeHelp(70));
    expect(volumeModeHelp(70)).toMatch(/^When the routing score reaches the floor of 70\./);
  });

  it('turns the signal rows off in volume mode', async () => {
    renderGroup(prefs({ events_routing: { mode: 'volume' } }));
    await settle();
    expect(screen.getByRole('switch', { name: 'Detection rules mapped to ATT&CK count as a signal' })).toBeDisabled();
    expect(screen.getByLabelText('Asset criticality that counts as critical')).toBeDisabled();
    expect(screen.getByLabelText('Asset signal cooldown')).toBeDisabled();
    expect(screen.getByLabelText('Save busy event activity at most every')).toBeDisabled();
    expect(screen.getAllByText(SIGNAL_ONLY_NOTE).length).toBeGreaterThanOrEqual(4);
  });

  it('shows the events share and sends the admin to Models', async () => {
    const { onNavigate } = renderGroup(prefs({ budget: { events_share: 0.45 } }));
    await settle();
    expect(screen.getByTestId('event-routing-share')).toHaveTextContent('45%');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Change on Models' }));
    expect(onNavigate).toHaveBeenCalledWith('models', { tab: 'cost' });
  });

  it('is found by Settings search and owns events_routing', () => {
    const anchor = SETTING_ANCHORS.find((a) => a.anchor === 'advanced-event-routing');
    expect(anchor).toMatchObject({ section: 'advanced', label: 'Event routing' });
    expect(anchor?.keywords).toEqual(expect.arrayContaining(['event routing', 'signal', 'volume']));
    const advanced = SETTINGS_SECTIONS_META.find((s) => s.id === 'advanced');
    expect(advanced?.ownedKeys).toContain('events_routing');
  });

  it('words names plainly', () => {
    expect(undeclaredNames([{ source_id: 'a', name: '', implicit: false }])).toBe('a');
    expect(roleCalloutText([{ source_id: 'x', name: '<b>x</b>', implicit: false }])).toContain('<b>x</b>');
  });

  it('has no axe violations', async () => {
    const { container } = renderGroup(prefs(), SUMMARY, prefs({ events_routing: { changed_on_upgrade: true } }));
    await screen.findByTestId('event-routing-role-callout');
    expect(await axe(container)).toHaveNoViolations();
  });
});
