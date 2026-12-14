/**
 * Settings, Advanced, Event routing (Round 19 EVR, SPEC 5.4).
 *
 * How a cluster from a feed declared as Events reaches a paid investigation. On a signal
 * (the default): an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical
 * event, a known bad address in the reputation cache, a baseline anomaly, or a critical
 * asset that is busy and shows a sign beyond volume. On the routing score: the behaviour
 * before version 0.2.1. Alert feeds, and feeds that declare no role, are never affected.
 *
 * Routing only: nothing here is read by the close or escalate decision (#3). The source
 * names come from `GET /api/events-routing` and render as plain text (#9).
 */
import * as React from 'react';

import { Callout } from '@/design-system';
import type { EventsRoutingConfig, EventsRoutingSummary, Preferences } from '@/lib/types';
import { Button } from '@/ui/button';
import { SegmentedControl } from '@/soc/components/SegmentedControl';

import { NumPref, SettingRow, SettingsGroup, type NavigateFn } from './primitives';

/** The defaults of `EventsRoutingConfig` (backend `config.py`). */
export const EVENTS_ROUTING_DEFAULTS: Required<Omit<EventsRoutingConfig, 'changed_on_upgrade'>> = {
  mode: 'signal',
  severity_signal: 'high',
  mitre_rule_signal: true,
  asset_criticality_min: 70,
  asset_cooldown_hours: 24,
  attach_save_seconds: 120,
};

export const EVENT_ROUTING_CAPTION =
  'How clusters from feeds declared as Events reach a paid investigation. Alert feeds, and feeds that do not declare a role, are not affected.';

export const SIGNAL_MODE_HELP =
  'When one fires: an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a known bad address in the reputation cache, a baseline anomaly, or a critical asset that is busy and shows a sign beyond volume. Volume alone never starts one.';

export function volumeModeHelp(floor: number | null): string {
  const lead =
    floor !== null
      ? `When the routing score reaches the floor of ${floor.toLocaleString('en-US', { maximumFractionDigits: 2 })}.`
      : 'When the routing score reaches the floor for an automatic investigation.';
  return `${lead} The score rises with volume, so busy, healthy machines are investigated too. This was the behaviour before version 0.2.1.`;
}

export const UPGRADE_NOTE =
  'Changed on upgrade to 0.2.1: event clusters now go to an investigation on a signal, not on volume. Choose On the routing score to keep the earlier behaviour.';

export const SIGNAL_ONLY_NOTE = 'Used only when event clusters go on a signal.';

export const ATTACH_SAVE_HELP =
  'A busy Event activity case gathers new events and saves them this often (sooner when its routing changes), in either routing mode.';

export const SHARE_ROW_HELP =
  'Investigations of event clusters stop at this share of the budget, so alerts keep the rest. Change it on Models, in the Cost & budget tab.';

const SEVERITY_OPTIONS = [
  { value: 'high', label: 'High and critical' },
  { value: 'critical', label: 'Critical only' },
  { value: 'off', label: 'Off' },
] as const;

/** The undeclared sources by name, in words ("A, B and C"). */
export function undeclaredNames(rows: EventsRoutingSummary['undeclared']): string {
  const names = rows.map((row) =>
    row.implicit ? "This deployment's Elasticsearch connection" : row.name.trim() || row.source_id,
  );
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function roleCalloutText(rows: EventsRoutingSummary['undeclared']): string {
  return `These sources do not say which of their records are alerts: ${undeclaredNames(rows)}. Their clusters still go to an investigation on the routing score, as before version 0.2.1, and stay in Active. Set each feed's role on its source page to use signal routing for its events.`;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface EventRoutingGroupProps {
  prefs: Preferences;
  /** The last saved settings: the upgrade note reads what the server holds. */
  persistedPrefs?: Preferences;
  update: (patch: Partial<Preferences>) => void;
  onNavigate?: NavigateFn;
  /** Injectable for tests: `GET /api/events-routing`. */
  loadSummary?: () => Promise<EventsRoutingSummary>;
}

export function EventRoutingGroup({ prefs, persistedPrefs, update, onNavigate, loadSummary }: EventRoutingGroupProps) {
  const routing: EventsRoutingConfig = { ...EVENTS_ROUTING_DEFAULTS, ...(prefs.events_routing ?? {}) };
  const saved = persistedPrefs ?? prefs;
  // The note shows while the saved settings carry it and the draft has not kept the mode (X16).
  const changedOnUpgrade =
    Boolean(saved.events_routing?.changed_on_upgrade) && prefs.events_routing?.changed_on_upgrade !== false;
  const set = (patch: Partial<EventsRoutingConfig>) => update({ events_routing: { ...(prefs.events_routing ?? {}), ...patch } });
  const volume = routing.mode === 'volume';
  const floor = finite((prefs as Record<string, unknown>).auto_investigate_risk_floor);
  const share = finite(prefs.budget?.events_share) ?? 0.6;
  const sharePct = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;

  const [summary, setSummary] = React.useState<EventsRoutingSummary | null>(null);
  React.useEffect(() => {
    let live = true;
    const read = loadSummary ?? (() => import('@/lib/api-events-routing').then((m) => m.getEventsRouting()));
    read()
      .then((next) => {
        if (live) setSummary(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [loadSummary]);
  const undeclared = summary?.undeclared ?? [];
  const helpId = React.useId();

  return (
    <SettingsGroup id="advanced-event-routing" title="Event routing" caption={EVENT_ROUTING_CAPTION}>
      {undeclared.length ? (
        <SettingRow variant="block">
          <Callout
            intent="warning"
            title="Some sources do not declare their records' role"
            data-testid="event-routing-role-callout"
            action={
              onNavigate ? (
                <Button variant="link" size="sm" className="h-auto px-0" onClick={() => onNavigate('sources')}>
                  Open Sources
                </Button>
              ) : undefined
            }
          >
            {roleCalloutText(undeclared)}
          </Callout>
        </SettingRow>
      ) : null}
      {changedOnUpgrade ? (
        <SettingRow variant="block">
          <Callout
            intent="intro"
            title="Changed on upgrade"
            data-testid="event-routing-upgrade-callout"
            action={
              volume ? undefined : (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  data-testid="event-routing-keep-signal"
                  onClick={() => set({ changed_on_upgrade: false })}
                >
                  Keep On a signal
                </Button>
              )
            }
          >
            {UPGRADE_NOTE}
          </Callout>
        </SettingRow>
      ) : null}
      <SettingRow
        variant="control"
        wide
        label="Send event clusters to an investigation"
        help={volume ? volumeModeHelp(floor) : SIGNAL_MODE_HELP}
        helpId={helpId}
        liveHelp
        helpTestId="event-routing-mode-help"
        control={
          <SegmentedControl<'signal' | 'volume'>
            aria-label="Send event clusters to an investigation"
            aria-describedby={helpId}
            size="sm"
            value={volume ? 'volume' : 'signal'}
            onValueChange={(mode) => set({ mode })}
            options={[
              { value: 'signal', label: 'On a signal' },
              { value: 'volume', label: 'On the routing score' },
            ]}
          />
        }
      />
      <SettingRow
        variant="select"
        label="Severity that counts as a signal"
        help={volume ? SIGNAL_ONLY_NOTE : "Banded on each source's own severity scale."}
        value={routing.severity_signal ?? 'high'}
        onValueChange={(value) => set({ severity_signal: value as EventsRoutingConfig['severity_signal'] })}
        options={SEVERITY_OPTIONS}
        disabled={volume}
      />
      <SettingRow
        variant="switch"
        label="Detection rules mapped to ATT&CK count as a signal"
        help={volume ? SIGNAL_ONLY_NOTE : 'A rule an operator mapped to ATT&CK techniques, or a bundled ModSecurity detection rule.'}
        checked={routing.mitre_rule_signal !== false}
        onCheckedChange={(value) => set({ mitre_rule_signal: value })}
        disabled={volume}
      />
      <SettingRow variant="field" controlWidth="9rem">
        <NumPref
          label="Asset criticality that counts as critical"
          help={
            volume
              ? SIGNAL_ONLY_NOTE
              : 'A critical asset sends an event cluster when it is busy and shows a sign beyond volume: an event at medium or above, or three or more rules.'
          }
          value={routing.asset_criticality_min}
          min={1}
          max={100}
          step={5}
          disabled={volume}
          onChange={(value) => set({ asset_criticality_min: Math.round(value) })}
        />
      </SettingRow>
      <SettingRow variant="field" controlWidth="9rem">
        <NumPref
          label="Asset signal cooldown"
          unit="h"
          help={
            volume
              ? SIGNAL_ONLY_NOTE
              : 'After an asset-signal investigation the same cluster waits this long unless another signal fires.'
          }
          value={routing.asset_cooldown_hours}
          min={0}
          max={168}
          step={1}
          disabled={volume}
          onChange={(value) => set({ asset_cooldown_hours: Math.round(value) })}
        />
      </SettingRow>
      <SettingRow variant="field" controlWidth="9rem">
        {/* The attach buffer serves Event activity in both modes (X9), so this one stays enabled. */}
        <NumPref
          label="Save busy event activity at most every"
          unit="s"
          help={ATTACH_SAVE_HELP}
          value={routing.attach_save_seconds}
          min={30}
          max={3600}
          step={30}
          onChange={(value) => set({ attach_save_seconds: Math.round(value) })}
        />
      </SettingRow>
      <SettingRow
        variant="status"
        label="Event share of the AI budget"
        help={SHARE_ROW_HELP}
        status={
          <span className="text-sm font-medium tabular-nums text-foreground" data-testid="event-routing-share">
            {sharePct}
          </span>
        }
        action={
          onNavigate ? (
            <Button variant="outline" size="sm" onClick={() => onNavigate('models', { tab: 'cost' })}>
              Open Models
            </Button>
          ) : undefined
        }
      />
      {onNavigate ? (
        <SettingRow
          variant="status"
          label="Open Event activity"
          help="Event clusters no signal sent to an investigation, waiting in Case Manager."
          status={
            <span className="text-sm font-medium tabular-nums text-foreground" data-testid="event-routing-open-count">
              {typeof summary?.counts?.event_activity_open === 'number'
                ? summary.counts.event_activity_open.toLocaleString('en-US')
                : 'Not read yet'}
            </span>
          }
          action={
            <Button
              variant="outline"
              size="sm"
              data-testid="event-routing-open-activity"
              onClick={() => onNavigate('case_manager', { queueScope: 'events' })}
            >
              Open in Case Manager
            </Button>
          }
        />
      ) : null}
    </SettingsGroup>
  );
}
