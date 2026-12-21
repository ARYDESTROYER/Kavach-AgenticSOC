/**
 * Threshold automation settings section (Round-5 Sett-A decomposition + Round-6 de-dup).
 *
 * ROUND-6 DE-DUPLICATION: two surfaces used to edit the SAME
 * `threshold_automation.rules`: this legacy section AND the G6 "Detection & rules"
 * home. The Detection & rules home is now THE editor. This section keeps only the
 * NON-rule automation control, the master enable switch (`threshold_automation.enabled`),
 * with the #3 explanation in its help tip, and a row that opens Detection & rules. The
 * wire keys are unchanged (nothing is deleted).
 *
 * INVARIANT #3 (unchanged): a matched rule can only tag, recommend, notify, queue a
 * reinvestigation or draft an approval proposal; it NEVER sets a case's status or
 * closes it. Every outside-world write goes through the approval queue.
 */
import * as React from 'react';
import { ArrowRight } from 'lucide-react';

import { request } from '@/lib/api';
import type { ThresholdAutomationConfig } from '@/lib/types';
import type { HuntScheduleState } from '@/lib/types-hunts';
import { DelayedLoadingState } from '@/soc/components/DelayedLoadingState';
import { usePermission } from '@/soc/pages/PageAccess';
import { useNavigateOptional } from '@/soc/router';

import { Button } from '@/ui/button';

import { SettingRow, SettingsGroup, SettingsSection, type SecProps } from './primitives';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The daily event review's state in one line (Round 20, HUNT SPEC 6.1): "On, next run
 * Thursday at 06:00 (UTC)", "Off" or "Paused". The next run's day and time are the review's
 * own local day and time in its zone, named beside them. Before the schedule is read the row
 * says only its name (the row shows a loading state beside it, CX-9).
 */
export function dailyReviewLine(schedule: HuntScheduleState | null): string {
  if (!schedule) return 'Daily event review';
  if (schedule.state === 'paused') return 'Daily event review: Paused';
  if (schedule.state !== 'on') return 'Daily event review: Off';
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(schedule.next_fire?.local ?? '');
  if (!m) return 'Daily event review: On';
  const weekday = WEEKDAYS[new Date(`${m[1]}T00:00:00Z`).getUTCDay()];
  return `Daily event review: On, next run ${weekday} at ${m[2]} (${schedule.next_fire?.zone ?? 'UTC'})`;
}

/** The Automation section's link group to the Hunts page's Schedule tab (anchor `automation-daily-event-review`). */
function DailyReviewGroup() {
  const can = usePermission();
  const navigate = useNavigateOptional();
  const readable = can('hunts', 'read');
  const [schedule, setSchedule] = React.useState<HuntScheduleState | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    if (!readable) return undefined;
    const controller = new AbortController();
    // The one read this section makes, through the shared helper rather than the Hunts
    // client: importing that client here would split it into a chunk the entry must name.
    request<HuntScheduleState>('GET', 'hunts/schedule', { signal: controller.signal }).then(
      (s) => {
        if (!controller.signal.aborted) setSchedule(s);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [readable]);
  const open = readable ? (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => navigate('hunts', { tab: 'schedule' })}>
      Open schedule
      <ArrowRight className="h-4 w-4" aria-hidden />
    </Button>
  ) : null;
  const help = 'The schedule, the sources it reads, its limits and its reports are on the Hunts page.';
  // While the one read is in flight (the Demo's first read computes its reports, about ten
  // seconds), the row keeps its name and height and says what it is waiting for (CX-9).
  const reading = readable && !failed && schedule === null;
  return (
    <SettingsGroup
      id="automation-daily-event-review"
      title="Daily event review"
      caption="Every morning it reads the previous day's event logs and finds leads by code. It is the one automation that stays off until someone turns it on."
    >
      {reading ? (
        <SettingRow
          variant="status"
          label="Daily event review"
          help={help}
          status={<DelayedLoadingState label="Reading the schedule" layout="inline" />}
          action={open}
        />
      ) : (
        <SettingRow
          variant="action"
          label={readable ? (failed ? 'Daily event review: could not be read' : dailyReviewLine(schedule)) : 'Daily event review'}
          help={help}
          action={open}
        />
      )}
    </SettingsGroup>
  );
}

/**
 * The automation section. `onOpenRules` (wired by the Settings page to
 * `setSection('detection_rules')`) switches to the Detection & rules home where the
 * per-rule editor lives. When absent (a standalone unit render) the row has no button.
 */
export function AutomationSection({
  prefs,
  update,
  onOpenRules,
}: SecProps & { onOpenRules?: () => void }) {
  const cfg: ThresholdAutomationConfig = prefs.threshold_automation || {};
  const ruleCount = (cfg.rules || []).length;

  const setCfg = (patch: Partial<ThresholdAutomationConfig>) =>
    update({ threshold_automation: { ...cfg, ...patch } });

  return (
    <SettingsSection title="Automation">
      <SettingsGroup
        title="Case automation"
        caption="Anything that would change another system goes through the approval queue."
      >
        <SettingRow
          variant="switch"
          label="Threshold automation enabled"
          help="The master switch. When off, no automation rule runs."
          checked={Boolean(cfg.enabled)}
          onCheckedChange={(v) => setCfg({ enabled: v })}
        />
        {/* One editor for the rules: this row only points at it and never edits a rule
            (#3-safe: no decide(), no status write). */}
        <SettingRow
          variant="action"
          label="Case automation rules"
          help={
            ruleCount > 0
              ? `You have ${ruleCount} case-automation ${ruleCount === 1 ? 'rule' : 'rules'}. You write them in Detection & rules.`
              : 'You have no case-automation rules yet. You write them in Detection & rules.'
          }
          action={
            onOpenRules ? (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={onOpenRules}>
                Open Detection &amp; rules
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Button>
            ) : null
          }
        />
      </SettingsGroup>
      <DailyReviewGroup />
    </SettingsSection>
  );
}
