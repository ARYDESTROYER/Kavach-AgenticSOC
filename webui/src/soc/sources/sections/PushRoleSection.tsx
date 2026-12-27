/**
 * Round 21 (SRC-D11, SPEC 6.3): what a push source sends, Alerts or Events, written to
 * `config.role`, which ingest already reads (`engine/ingest.py`, `push_role_declared`). Before
 * Round 21 a push source showed "Role not declared" with no control to fix it.
 *
 * No role yet: nothing is selected and a sentence says how the source is routed until a person
 * chooses. Alerts: a warning that each record becomes its own case. A saved `ignore` role (set
 * through the API) shows a third choice. Read only for a Demo source and without the Manage
 * sources permission, as the other sections are.
 */
import * as React from 'react';

import { Label } from '@/ui/label';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';

import type { FeedRole, SourceDraft } from '../draft';
import { eventsRoleHelp, ROLE_HELP_FIXED } from './FeedsSection';
import { SectionShell } from './SectionShell';

export const PUSH_ROLE_TITLE = 'What this source sends';
export const PUSH_ROLE_NOT_CHOSEN =
  'Not chosen yet. Until you choose, a cluster from this source goes to an investigation when its routing score reaches the floor.';
export const PUSH_ROLE_ALERTS_WARNING = 'Each record becomes its own case. Choose Events for traffic, audit and other high-volume logs.';
export const PUSH_ROLE_IGNORE = 'Ignore: its events are dropped at ingest.';
/** Alerts' help on a push source, worded to agree with the warning below it (SRC2 X15). */
export const PUSH_ROLE_ALERTS_HELP = 'Detections the source already raised. Each record is investigated.';

/** A push draft's declared role, or `null` when none is stored. */
export function pushRole(draft: Pick<SourceDraft, 'config'>): FeedRole | null {
  const role = draft.config.role;
  return role === 'alerts' || role === 'events' || role === 'ignore' ? role : null;
}

export function PushRoleSection({
  draft,
  onChange,
  readOnly,
  routingMode,
  routingFloor,
}: {
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  readOnly?: boolean;
  routingMode?: string | null;
  routingFloor?: number | null;
}) {
  const ids = React.useId();
  const role = pushRole(draft);
  const options: { value: FeedRole; word: string; help: string }[] = [
    { value: 'alerts', word: 'Alerts', help: PUSH_ROLE_ALERTS_HELP },
    { value: 'events', word: 'Events', help: eventsRoleHelp(routingMode, routingFloor) },
  ];
  if (role === 'ignore') options.push({ value: 'ignore', word: 'Ignore', help: ROLE_HELP_FIXED.ignore });
  const describedBy = role == null || role === 'alerts' || role === 'ignore' ? `${ids}-note` : undefined;
  return (
    <SectionShell id="role" title={PUSH_ROLE_TITLE}>
      <RadioGroup
        aria-labelledby="section-role-title"
        aria-describedby={describedBy}
        value={role ?? ''}
        onValueChange={(v) => onChange({ ...draft, config: { ...draft.config, role: v } })}
        className="space-y-2"
        disabled={readOnly}
        data-testid="push-role"
      >
        {options.map((o) => (
          <div key={o.value} className="flex items-start gap-2">
            <RadioGroupItem id={`${ids}-${o.value}`} value={o.value} aria-describedby={`${ids}-${o.value}-help`} className="mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor={`${ids}-${o.value}`} className="cursor-pointer">
                {o.word}
              </Label>
              <p id={`${ids}-${o.value}-help`} className="text-xs text-muted-foreground">
                {o.help}
              </p>
            </div>
          </div>
        ))}
      </RadioGroup>
      {role == null ? (
        <p id={`${ids}-note`} className="text-sm text-muted-foreground">
          {PUSH_ROLE_NOT_CHOSEN}
        </p>
      ) : role === 'alerts' ? (
        <p id={`${ids}-note`} className="text-sm text-warning-text">
          {PUSH_ROLE_ALERTS_WARNING}
        </p>
      ) : role === 'ignore' ? (
        <p id={`${ids}-note`} className="text-sm text-muted-foreground">
          {PUSH_ROLE_IGNORE}
        </p>
      ) : null}
    </SectionShell>
  );
}

export default PushRoleSection;
