/**
 * Round 19 SRC (sources SPEC 5.5): the Display, Correlation and Severity sections of a
 * source's Configuration (shared with the Add flow). Display: the name, Enabled and, for a
 * pull source, Primary. Correlation: how a cluster's primary entity is chosen and whether
 * clusters go to an investigation on their own. Severity: the declared top of the source's
 * native severity ladder (blank is "not declared", the 0 to 100 identity) and, for a push
 * source, the severity values a preset seeded (Round 21, SRC-D8), with Remove. A source never
 * holds both (integration ruling I1): beside severity values the ladder field is disabled with one
 * sentence saying why, and Remove enables it.
 */
import * as React from 'react';

import { HelpTip } from '@/soc/components/HelpTip';
import { Button } from '@/ui/button';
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

/** A stored severity value map, read defensively (the server repairs it on read too). */
export function severityValueMap(config: Record<string, unknown>): [string, number][] {
  const raw = config.severity_value_map;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  return Object.entries(raw as Record<string, unknown>)
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
    .map(([k, v]) => [k, v as number]);
}

/**
 * "Severity values: 1 reads as 50, 2 as 30, anything else as 10." (SRC SPEC 6.2): the listed
 * values in their stored order, then the wildcard, which reads as "anything else".
 */
export function severityValuesSentence(entries: [string, number][]): string {
  const fmt = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  const listed = entries.filter(([k]) => k !== '*');
  const star = entries.find(([k]) => k === '*');
  const parts = listed.map(([k, v], i) => `${k} ${i === 0 ? 'reads as' : 'as'} ${fmt(v)}`);
  if (star) parts.push(`anything else ${listed.length ? 'as' : 'reads as'} ${fmt(star[1])}`);
  return `Severity values: ${parts.join(', ')}.`;
}

/** Why the ladder field is disabled beside severity values (ruling I1; the server answers `422 source_severity_map_invalid`). */
const LADDER_HELD_SENTENCE =
  'Severity values already read on the 0 to 100 scale, so this source takes no ladder maximum. Remove them to set one.';

/**
 * NP-1: a source an earlier version saved with a ladder maximum beside its severity values (the
 * server leaves it as it is until a save changes either). The field stays enabled so it can be
 * cleared, which the server's refusal of any other change asks for.
 */
const LADDER_HELD_BOTH_SENTENCE =
  "An earlier version saved this ladder maximum beside the severity values. It is applied after them, so this source's events read at the wrong severity. Clear it, or remove the severity values.";

export function SeveritySection({
  draft,
  onChange,
  readOnly,
  suggested,
  push,
  mapError,
}: Props & {
  suggested?: number | null;
  /** A push source: its severity values are shown (never for a pull source, which refuses them). */
  push?: boolean;
  /** The server's refusal of the severity values (`422 source_severity_map_invalid`). */
  mapError?: string | null;
}) {
  const ids = React.useId();
  const values = push ? severityValueMap(draft.config) : [];
  // Ruling I1: severity values and a ladder maximum are never both on a source.
  const held = values.length > 0;
  // NP-1: a ladder an earlier version saved beside the values. Once seen, the field stays enabled
  // for this section's life, so clearing it never disables the field under the caret.
  const bothNow = held && draft.severityScaleMax.trim() !== '';
  const [heldBoth, setHeldBoth] = React.useState(bothNow);
  if (bothNow && !heldBoth) setHeldBoth(true);
  const scaleRef = React.useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = React.useState(false);
  return (
    <SectionShell id="severity" title="Severity">
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-scale`}>Severity ladder maximum</Label>
        <Input
          ref={scaleRef}
          id={`${ids}-scale`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="100"
          value={draft.severityScaleMax}
          onChange={(e) => onChange({ ...draft, severityScaleMax: e.target.value })}
          className="w-32 tabular-nums"
          aria-describedby={held ? `${ids}-scale-held ${ids}-scale-help` : `${ids}-scale-help`}
          disabled={readOnly || (held && !heldBoth)}
        />
        {held ? (
          <p id={`${ids}-scale-held`} className="text-xs leading-relaxed text-foreground">
            {bothNow ? LADDER_HELD_BOTH_SENTENCE : LADDER_HELD_SENTENCE}
          </p>
        ) : null}
        <p id={`${ids}-scale-help`} className="text-xs leading-relaxed text-muted-foreground">
          The highest value this source puts in its severity field. Leave it blank for a 0 to 100 scale. Each severity is projected as
          min(100, max(0, raw / maximum x 100)), so a 0 to 10 ladder left blank reads ten times too low.
          {suggested && !held ? ` The last test suggests ${suggested}.` : ''}
        </p>
      </div>
      {push && (values.length || mapError) ? (
        <div className="space-y-1" data-testid="severity-values">
          {values.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-foreground">{severityValuesSentence(values)}</p>
              {!readOnly ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Remove severity values"
                  onClick={() => {
                    onChange({ ...draft, config: { ...draft.config, severity_value_map: null } });
                    // The row leaves with its button: focus moves to the ladder field and the
                    // change is said once (SRC2 X6).
                    setRemoved(true);
                    window.requestAnimationFrame(() => scaleRef.current?.focus());
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          ) : null}
          {mapError ? (
            <p className="text-sm text-critical-text" role="alert">
              {mapError}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="sr-only" role="status" aria-live="polite">
        {removed && !values.length ? 'Severity values removed. Save to keep the change.' : ''}
      </p>
    </SectionShell>
  );
}
