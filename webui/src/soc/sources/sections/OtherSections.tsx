/**
 * Round 19 SRC (sources SPEC 5.5): the Display, Correlation and Severity sections of a
 * source's Configuration (shared with the Add flow). Display: the name, Enabled and, for a
 * pull source, Primary. Correlation: how a cluster's primary entity is chosen and whether
 * clusters go to an investigation on their own. Severity: the declared top of the source's
 * native severity ladder (blank is "not declared", the 0 to 100 identity) and, for a push
 * source, the severity values a preset seeded (Round 21, SRC-D8), with Remove. A source never
 * holds both (integration ruling I1): beside severity values the ladder field is disabled with one
 * sentence saying why, and Remove enables it. A source an earlier version saved with both reads by
 * its severity values and ignores the ladder maximum (ruling I12); the section says so beside that
 * stored value, with Clear, and says a save of any other value beside the values is refused (I11).
 * Severity values are the usable entries the server reads (ruling I18, `severityValueMap`).
 */
import * as React from 'react';

import { HelpTip } from '@/soc/components/HelpTip';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Switch } from '@/ui/switch';

import type { SourceInstance } from '@/lib/types';

import { draftCeiling, type SourceDraft } from '../draft';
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

/** A severity value map key once stripped and lower-cased (`formats.SEVERITY_MAP_KEY_RE`). */
const SEVERITY_MAP_KEY_RE = /^(\*|[a-z0-9_.-]{1,32})$/;
const SEVERITY_MAP_MAX_ENTRIES = 32;
const SEVERITY_MAP_MAX_VALUE = 1000;
/**
 * What the server strips from a key: Python's `str.strip()` removes the characters `str.isspace()`
 * names, which are not the ones `String.prototype.trim()` removes (the information separators and
 * next line are whitespace to the server, a byte order mark is not).
 */
const SERVER_SPACE = new Set<number>([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

function serverStrip(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && SERVER_SPACE.has(text.charCodeAt(start))) start += 1;
  while (end > start && SERVER_SPACE.has(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

/**
 * The usable entries of a stored severity value map, by the rule the server reads it with
 * (ruling I18; `connectors/receivers/formats.clean_severity_value_map`, which the I12 reading and
 * the never-both refusal use): each key stripped and lower-cased must match the key pattern, each
 * value must be a number from 0 to 1000 (never a boolean or a numeral in text), a later key that
 * reads alike replaces the value in its place, and at most 32 entries are kept. Empty when nothing
 * usable remains, which is a source holding no severity values. The golden table
 * `severity-values.contract.json` holds this rule and the server's to the same answers.
 */
export function severityValueMap(config: Record<string, unknown>): [string, number][] {
  const raw = config.severity_value_map;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const out = new Map<string, number>();
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (out.size >= SEVERITY_MAP_MAX_ENTRIES) break;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > SEVERITY_MAP_MAX_VALUE) continue;
    const lowered = serverStrip(key).toLowerCase();
    if (!SEVERITY_MAP_KEY_RE.test(lowered)) continue;
    out.set(lowered, value);
  }
  return [...out.entries()];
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
 * Ruling I12 (NP-1): the ladder maximum an earlier version saved beside the severity values, while
 * the field still holds it. The server leaves the pair as it is until a save changes either, and
 * reads the source by its values, so the maximum is ignored; Clear sends an explicit null.
 */
const LADDER_IGNORED_SENTENCE =
  'An earlier version saved this ladder maximum beside the severity values. It is ignored while severity values are set.';

/** Ruling I11: any other ladder maximum beside severity values, which a save refuses. */
const LADDER_REFUSED_SENTENCE =
  'A source with severity values takes no ladder maximum, so saving this value is refused. Clear it, or remove the severity values.';

/** Ruling I11: the field cleared beside severity values while the saved source still holds a ladder maximum. */
const LADDER_CLEARED_SENTENCE =
  'Severity values already read on the 0 to 100 scale, so this field stays empty. Save to clear the ladder maximum saved before.';

export function SeveritySection({
  draft,
  onChange,
  readOnly,
  suggested,
  push,
  mapError,
  saved,
}: Props & {
  suggested?: number | null;
  /** A push source: its severity values are shown (never for a pull source, which refuses them). */
  push?: boolean;
  /** The server's refusal of the severity values (`422 source_severity_map_invalid`). */
  mapError?: string | null;
  /**
   * The stored source this draft edits (absent in the Add flow). Its ladder maximum and severity
   * values are read on every render, not latched at mount, so a save that changes them is read
   * here without a remount (ruling I11).
   */
  saved?: Pick<SourceInstance, 'config' | 'severity_scale_max'> | null;
}) {
  const ids = React.useId();
  // The usable values only, as the server reads them (ruling I18): a map with no usable entry
  // holds no severity values, so its ladder maximum is applied and the field is not held.
  const values = push ? severityValueMap(draft.config) : [];
  // Ruling I1: severity values and a ladder maximum are never both on a source.
  const held = values.length > 0;
  // Ruling I12 (NP-1): the stored source holds both, as an earlier version could save it.
  const savedLadder = saved?.severity_scale_max ?? null;
  const savedBoth = Boolean(push && saved && savedLadder != null && severityValueMap(saved.config ?? {}).length > 0);
  const typed = draft.severityScaleMax.trim();
  // The held sentence only while the field still holds the stored value (ruling I11).
  const ignored = held && savedBoth && typed !== '' && draftCeiling(draft) === savedLadder;
  let heldSentence: string | null = null;
  if (held) {
    if (ignored) heldSentence = LADDER_IGNORED_SENTENCE;
    else if (typed !== '') heldSentence = LADDER_REFUSED_SENTENCE;
    else heldSentence = savedBoth ? LADDER_CLEARED_SENTENCE : LADDER_HELD_SENTENCE;
  }
  // Beside the values the field is disabled, unless it holds a value to clear or the stored
  // source still holds a ladder maximum (the field then stays enabled while it is cleared, so
  // focus never drops under the caret).
  const enabled = !held || savedBoth || typed !== '';
  const scaleRef = React.useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = React.useState(false);
  const [cleared, setCleared] = React.useState(false);
  let status = '';
  if (removed && !values.length) status = 'Severity values removed. Save to keep the change.';
  // Said only while the stored source still holds the ladder maximum, so a save ends it.
  else if (cleared && savedBoth && held && typed === '') status = 'Ladder maximum cleared. Save to keep the change.';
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
          aria-describedby={heldSentence ? `${ids}-scale-held ${ids}-scale-help` : `${ids}-scale-help`}
          disabled={readOnly || !enabled}
        />
        {heldSentence ? (
          <div className="flex flex-wrap items-center gap-2">
            <p id={`${ids}-scale-held`} className="text-xs leading-relaxed text-foreground">
              {heldSentence}
            </p>
            {ignored && !readOnly ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Clear ladder maximum"
                onClick={() => {
                  // An empty field saves as an explicit null, which the server accepts (NP-1).
                  onChange({ ...draft, severityScaleMax: '' });
                  // The button leaves with its sentence: focus moves to the field, which stays
                  // enabled while the stored source holds the ladder maximum.
                  setCleared(true);
                  window.requestAnimationFrame(() => scaleRef.current?.focus());
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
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
        {status}
      </p>
    </SectionShell>
  );
}
