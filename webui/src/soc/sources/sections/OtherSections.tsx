/**
 * Round 19 SRC (sources SPEC 5.5): the Display, Correlation and Severity sections of a
 * source's Configuration (shared with the Add flow). Display: the name, Enabled and, for a
 * pull source, Primary. Correlation: how a cluster's primary entity is chosen and whether
 * clusters go to an investigation on their own. Severity: the declared top of the source's
 * native severity ladder (blank is "not declared", the 0 to 100 identity).
 */
import * as React from 'react';

import { HelpTip } from '@/soc/components/HelpTip';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Switch } from '@/ui/switch';

import type { SourceDraft } from '../draft';
import { SectionShell } from './SectionShell';

const ENTITY_OPTIONS: { value: string; text: string }[] = [
  { value: 'auto', text: 'Automatic (IP, then host, user, rule)' },
  { value: 'ip', text: 'Source IP' },
  { value: 'host', text: 'Host' },
  { value: 'user', text: 'User' },
  { value: 'rule', text: 'Rule' },
];

interface Props {
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  readOnly?: boolean;
}

export function DisplaySection({
  draft,
  onChange,
  readOnly,
  primaryAllowed,
  showId,
}: Props & { primaryAllowed: boolean; showId?: boolean }) {
  const ids = React.useId();
  return (
    <SectionShell id="display" title="Display">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-name`}>Display name</Label>
          <Input
            id={`${ids}-name`}
            value={draft.displayName}
            onChange={(e) => onChange({ ...draft, displayName: e.target.value })}
            disabled={readOnly}
          />
        </div>
        {showId ? (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">Source ID</p>
            <p className="break-all font-mono text-sm text-muted-foreground">{draft.id}</p>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <div className="flex items-center gap-2">
          <Switch id={`${ids}-enabled`} checked={draft.enabled} onCheckedChange={(c) => onChange({ ...draft, enabled: c })} disabled={readOnly} />
          <Label htmlFor={`${ids}-enabled`} className="cursor-pointer">
            Turned on
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            id={`${ids}-primary`}
            checked={primaryAllowed && draft.isPrimary}
            onCheckedChange={(c) => onChange({ ...draft, isPrimary: c })}
            disabled={readOnly || !primaryAllowed}
            aria-describedby={`${ids}-primary-help`}
          />
          <Label htmlFor={`${ids}-primary`} className="cursor-pointer">
            Primary source
          </Label>
        </div>
      </div>
      <p id={`${ids}-primary-help`} className="text-xs text-muted-foreground">
        {primaryAllowed || readOnly ? 'The primary source is the one chat and Logs read first.' : 'Only a pull source can be the primary source.'}
      </p>
    </SectionShell>
  );
}

export function CorrelationSection({ draft, onChange, readOnly }: Props) {
  const ids = React.useId();
  return (
    <SectionShell id="correlation" title="Correlation">
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-entity`}>Entity strategy</Label>
        <Select value={draft.entityStrategy || 'auto'} onValueChange={(v) => onChange({ ...draft, entityStrategy: v })} disabled={readOnly}>
          <SelectTrigger id={`${ids}-entity`} className="sm:w-[22rem]" aria-describedby={`${ids}-entity-help`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ENTITY_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id={`${ids}-entity-help`} className="text-xs text-muted-foreground">
          How a cluster&apos;s primary entity is chosen. Pin Host, User or Rule for a source without a source IP (an audit log, for
          example) so its events still form cases.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id={`${ids}-auto`}
          checked={draft.autoCorrelate}
          onCheckedChange={(c) => onChange({ ...draft, autoCorrelate: c })}
          disabled={readOnly}
        />
        <Label htmlFor={`${ids}-auto`} className="cursor-pointer">
          Send clusters to an investigation automatically
        </Label>
        <HelpTip
          label="About automatic investigation"
          text="When off, this source's clusters still form, but the agent does not investigate them on its own: they wait for a person. Each feed can also set this."
        />
      </div>
    </SectionShell>
  );
}

export function SeveritySection({ draft, onChange, readOnly, suggested }: Props & { suggested?: number | null }) {
  const ids = React.useId();
  return (
    <SectionShell id="severity" title="Severity">
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-scale`}>Severity ladder maximum</Label>
        <Input
          id={`${ids}-scale`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="100"
          value={draft.severityScaleMax}
          onChange={(e) => onChange({ ...draft, severityScaleMax: e.target.value })}
          className="w-32 tabular-nums"
          aria-describedby={`${ids}-scale-help`}
          disabled={readOnly}
        />
        <p id={`${ids}-scale-help`} className="text-xs leading-relaxed text-muted-foreground">
          The highest value this source puts in its severity field. Leave it blank for a 0 to 100 scale. Each severity is projected as
          min(100, max(0, raw / maximum x 100)), so a 0 to 10 ladder left blank reads ten times too low.
          {suggested ? ` The last test suggests ${suggested}.` : ''}
        </p>
      </div>
    </SectionShell>
  );
}
