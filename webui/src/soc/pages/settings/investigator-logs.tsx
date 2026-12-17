/**
 * Settings, Advanced, Investigator log access (Round 20 LOGS SPEC 6.4, LOGS-D2, LOGS-D18).
 *
 * One switch chooses how the automatic investigator reads your logs. Off (`v1`, the default
 * in 0.2.1): the original access, the case's own source over the last 24 hours. On (`v2`):
 * an opening read of the case's entity, host and user on your sources, a window around the
 * case the investigator may widen with a reason, and citations of the events it read. v2 has
 * its own caps, well above the original access's, so it is opt-in. The comparison of the two
 * with your analysts' classifications is the last part of the group, its own lazy chunk.
 *
 * The section needs `settings:manage` to open, so every control here is editable by whoever
 * sees it. A value the server refuses (422) is shown at its field. In Demo mode investigations
 * always read all sources while the switch keeps showing the real setting (Demo never changes
 * it), so a Demo notice under the switch says so (SPEC 5.13). Nothing here is read by the
 * close or escalate decision (#3).
 */
import * as React from 'react';

import type { InvestigatorLogsConfig, Preferences } from '@/lib/types';
import { useDemo } from '@/soc/demo';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { SegmentedControl } from '@/soc/components/SegmentedControl';

import { NumPref, SettingRow, SettingsGroup, useSaveErrorFor } from './primitives';

const InvestigatorLogsComparison = React.lazy(() => import('./investigator-logs-comparison'));

/** The defaults of `InvestigatorLogsConfig` (backend `config.py`). */
export const INVESTIGATOR_LOGS_DEFAULTS: Required<Omit<InvestigatorLogsConfig, 'mode_version'>> = {
  mode: 'v1',
  sources: 'all',
  max_window: '30d',
  opening_read: true,
  max_tool_calls: 8,
  max_tokens: 120_000,
  timeout_seconds: 300,
  enrich_counterparts: false,
};

export const INVESTIGATOR_LOGS_CAPTION = 'Reads more of your SIEM and costs more per case.';

export const MODE_SWITCH_HELP =
  "Off: the original access (the case's own source, the last 24 hours). On: an opening read of the case's entity, host and user on your sources, a window around the case that the investigator may widen with a reason, and citations of the events it read.";

/** The Demo note under the switch (SPEC 5.13), after the notice's own "Demo mode:". */
export const DEMO_MODE_SWITCH_NOTE =
  'Investigations always read all sources here, so you can see how it works. The switch shows your own setting, which Demo mode never changes.';

export const ENRICH_HELP = 'Sends up to 3 addresses per investigation to your enrichment providers. Off by default.';

/** "The original access uses up to 20,000." (the per-case token cap). */
export function tokensHelp(v1Tokens: number | null | undefined): string {
  const value = typeof v1Tokens === 'number' && Number.isFinite(v1Tokens) ? v1Tokens.toLocaleString('en-US') : null;
  return value ? `The original access uses up to ${value}.` : 'The original access uses the per-case token cap.';
}

const SOURCES_OPTIONS = [
  { value: 'all', label: 'All log sources you can browse' },
  { value: 'origin', label: "Only the case's own source" },
] as const;

const WINDOW_OPTIONS = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
] as const;

/** The server's refusal of one field, under it. */
function FieldError({ path }: { path: string }) {
  const message = useSaveErrorFor(path);
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-xs text-critical-text" data-testid={`save-error-${path}`}>
      {message}
    </p>
  );
}

export interface InvestigatorLogsGroupProps {
  prefs: Preferences;
  update: (patch: Partial<Preferences>) => void;
  /** Draw the comparison panel (the cut line, SPEC 8; default on). */
  comparison?: boolean;
}

export function InvestigatorLogsGroup({ prefs, update, comparison = true }: InvestigatorLogsGroupProps) {
  const stored = prefs.investigator_logs ?? {};
  const config = { ...INVESTIGATOR_LOGS_DEFAULTS, ...stored };
  const set = (patch: Partial<InvestigatorLogsConfig>) => update({ investigator_logs: { ...stored, ...patch } });
  const on = config.mode === 'v2';
  const { active: demoActive } = useDemo();
  return (
    <SettingsGroup id="advanced-investigator-logs" title="Investigator log access" caption={INVESTIGATOR_LOGS_CAPTION}>
      <SettingRow
        variant="switch"
        label="Read all log sources during investigations"
        help={MODE_SWITCH_HELP}
        checked={on}
        onCheckedChange={(value) => set({ mode: value ? 'v2' : 'v1' })}
      />
      {demoActive ? (
        <SettingRow variant="block">
          <DemoNotice data-testid="investigator-logs-demo-note">{DEMO_MODE_SWITCH_NOTE}</DemoNotice>
        </SettingRow>
      ) : null}
      {on ? (
        <>
          <SettingRow
            variant="control"
            wide
            label="Sources"
            control={
              <SegmentedControl<'all' | 'origin'>
                aria-label="Sources"
                size="sm"
                orientation="both"
                className="h-auto min-h-8 max-w-full flex-wrap"
                value={config.sources}
                onValueChange={(value) => set({ sources: value })}
                options={[...SOURCES_OPTIONS]}
              />
            }
          />
          <SettingRow
            variant="control"
            label="Look back at most"
            help="No read starts earlier than this before the case's last event."
            control={
              <SegmentedControl<'24h' | '7d' | '30d'>
                aria-label="Look back at most"
                size="sm"
                value={config.max_window}
                onValueChange={(value) => set({ max_window: value })}
                options={[...WINDOW_OPTIONS]}
              />
            }
          />
          <SettingRow
            variant="switch"
            label="Opening read"
            help="Read the case's entity, host and user on your sources before the first step."
            checked={config.opening_read !== false}
            onCheckedChange={(value) => set({ opening_read: value })}
          />
          <SettingRow variant="field" controlWidth="9rem">
            <NumPref
              label="Tool calls per investigation"
              help="The opening read counts one."
              value={config.max_tool_calls}
              min={2}
              max={20}
              step={1}
              onChange={(value) => set({ max_tool_calls: Math.round(value) })}
            />
            <FieldError path="investigator_logs.max_tool_calls" />
          </SettingRow>
          <SettingRow variant="field" controlWidth="9rem">
            <NumPref
              label="Tokens per investigation"
              help={tokensHelp(prefs.caps?.max_tokens)}
              value={config.max_tokens}
              min={1000}
              step={1000}
              onChange={(value) => set({ max_tokens: Math.round(value) })}
            />
            <FieldError path="investigator_logs.max_tokens" />
          </SettingRow>
          <SettingRow variant="field" controlWidth="9rem">
            <NumPref
              label="Time per investigation"
              unit="s"
              value={config.timeout_seconds}
              min={30}
              step={10}
              onChange={(value) => set({ timeout_seconds: Math.round(value) })}
            />
            <FieldError path="investigator_logs.timeout_seconds" />
          </SettingRow>
          <SettingRow
            variant="switch"
            label="Look up addresses found in logs"
            help={ENRICH_HELP}
            checked={Boolean(config.enrich_counterparts)}
            onCheckedChange={(value) => set({ enrich_counterparts: value })}
          />
        </>
      ) : null}
      {['investigator_logs.mode', 'investigator_logs.sources', 'investigator_logs.max_window'].map((path) => (
        <FieldError key={path} path={path} />
      ))}
      {comparison ? (
        <SettingRow variant="block">
          <React.Suspense fallback={<div className="min-h-24" aria-hidden />}>
            <InvestigatorLogsComparison />
          </React.Suspense>
        </SettingRow>
      ) : null}
    </SettingsGroup>
  );
}

export default InvestigatorLogsGroup;
