/**
 * "Applies when" as chips under the editor header, with a picker per criterion (Round 14,
 * SPEC §4.10.4, §4.10.12): rules (from the rule catalogue and recent case rules),
 * techniques (ATT&CK ids), severity, entity types, sources, verdicts, statuses, tags and a
 * minimum event count. Read only for a built-in or a viewer without `runbooks:manage`.
 *
 * A picker is a dialog named for its condition ("Rule condition"). It stays open until the
 * person presses Done or Escape, or clicks elsewhere. Done and Escape give focus back to what
 * opened it: the chip it was opened from, else Add condition. A click elsewhere leaves focus
 * where it landed (the field clicked keeps what is typed next), and gives it back to the opener
 * only when the click landed where nothing takes focus. Done keeps what the picker shows: a
 * value typed in its field but not yet added becomes a chip (a refused one keeps the picker
 * open with the field's error), and Minimum events adds its shown 1 even when the number was
 * never changed. Escape and a click elsewhere add nothing.
 *
 * Values typed here are operator text and rule values seen in cases are untrusted: every
 * chip renders its value as a plain text node (#9).
 */
import * as React from 'react';
import { Plus, X } from 'lucide-react';

import { cn } from '@/lib/cn';
import type { AppliesWhen, MatchCriterion, RunbookEntityType, RunbookVerdict } from '@/lib/types-runbooks';
import type { SeverityLevel } from '@/lib/types-rules';
import { HelpTip } from '@/soc/components/HelpTip';
import { NumberField } from '@/soc/components/NumberField';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Switch } from '@/ui/switch';
import { PATTERN_LABEL, RULES_PATTERN_HINT } from '@/soc/runbooks/selection/method-words';

import {
  CASE_STATUSES,
  CASE_STATUS_WORD,
  CRITERIA_ORDER,
  CRITERION_LABEL,
  ENTITY_TYPES,
  ENTITY_TYPE_LABEL,
  RUNBOOK_LIMITS,
  SEVERITY_LEVELS,
  SEVERITY_WORD,
  VERDICTS,
  VERDICT_WORD,
} from '../shared/labels';

/** Where the pickers' suggestions come from (all optional; free text always works). */
export interface CriteriaSuggestions {
  rules: string[];
  techniques: string[];
  sources: Array<{ value: string; label: string }>;
}

export interface AppliesWhenEditorProps {
  value: AppliesWhen;
  onChange?: (next: AppliesWhen) => void;
  readOnly: boolean;
  suggestions: CriteriaSuggestions;
  /** Issues for `applies_when.*`, shown under the chips. */
  issues?: string[];
}

/** A rule value that matches rule names rather than one rule (Round 21, `pattern:`). */
export function isRulePattern(rule: string): boolean {
  return rule.trim().toLowerCase().startsWith('pattern:');
}

const TECHNIQUE_RE = /^T\d{4}(?:\.\d{3})?$/;

export const MATCHING_HELP =
  'Each condition matches any of its values, and a runbook needs every condition it lists. A rule match is the most specific, then a technique, then the other conditions; the fallback comes last. Ties go to the higher priority, then the most conditions matched, then the newest published. Before the investigation a case has no verdict, status, tags or techniques yet: a runbook that names its rules still guides the investigator, and the rest is checked again when the case needs a person. Tags carried over from an earlier version of a runbook are conditions too: the case must carry the tag.';

/** What a criterion is called in the Add condition menu. */
function criterionMenuLabel(criterion: MatchCriterion): string {
  return criterion === 'always' ? 'Fallback for any case' : criterion === 'min_event_count' ? 'Minimum events' : CRITERION_LABEL[criterion];
}

/** The accessible name of a criterion's picker. */
export function pickerName(criterion: MatchCriterion): string {
  return criterion === 'always' ? 'Fallback condition' : criterion === 'min_event_count' ? 'Minimum events condition' : `${CRITERION_LABEL[criterion]} condition`;
}

function hasCriterion(value: AppliesWhen, criterion: MatchCriterion): boolean {
  const v = value[criterion];
  if (Array.isArray(v)) return v.length > 0;
  if (criterion === 'always') return value.always;
  return v !== null && v !== undefined;
}

interface ChipProps {
  label: string;
  children: React.ReactNode;
  removeLabel?: string;
  onRemove?: () => void;
  onOpen?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

function CriterionChip({ label, children, removeLabel, onRemove, onOpen }: ChipProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-card py-0.5 pl-2 text-sm',
        onRemove ? 'pr-0.5' : 'pr-2',
      )}
      data-criterion-chip={label}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex min-w-0 items-baseline gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-muted-foreground">{label}</span>
          <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">{children}</span>
        </button>
      ) : (
        <>
          <span className="text-muted-foreground">{label}</span>
          <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">{children}</span>
        </>
      )}
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}

/** What Done asks of a text picker before it closes. */
interface ValueAdderHandle {
  /**
   * Adds the value typed in the field but not yet added. True when nothing is left to add: the
   * field was empty, or its value is now a chip. False when the value is refused: the field
   * shows why and takes focus, and the picker stays open.
   */
  commitPending: () => boolean;
}

interface FieldError {
  message: string;
  /**
   * Spoken as an alert. Not when the refusal also moves focus to the field (Done): the field
   * names the message as its description, and an alert would say it a second time.
   */
  alert: boolean;
}

interface ValueAdderProps {
  label: string;
  placeholder: string;
  suggestions: string[];
  taken: string[];
  validate: (value: string) => string | null;
  onAdd: (value: string) => void;
  mono?: boolean;
  /** A line under the field that says how values are read (Round 21: rule patterns). */
  hint?: string;
}

/** A text value with suggestions: type and press Enter, or pick a suggestion. */
const ValueAdder = React.forwardRef<ValueAdderHandle, ValueAdderProps>(function ValueAdder(
  { label, placeholder, suggestions, taken, validate, onAdd, mono, hint },
  ref,
) {
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState<FieldError | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  /** Set when Done's refusal should put focus on the field once its error is rendered. */
  const focusOnError = React.useRef(false);
  const id = React.useId();
  const listId = `${id}-suggestions`;
  const query = text.trim().toLowerCase();
  const shown = suggestions
    .filter((s) => !taken.includes(s) && (!query || s.toLowerCase().includes(query)))
    .slice(0, 8);
  const add = (raw: string, alert = true): boolean => {
    const value = raw.trim();
    const problem = validate(value);
    if (problem) {
      setError({ message: problem, alert });
      return false;
    }
    onAdd(value);
    setText('');
    setError(null);
    return true;
  };
  React.useImperativeHandle(ref, () => ({
    commitPending: () => {
      if (!text.trim()) return true;
      if (add(text, false)) return true;
      focusOnError.current = true;
      return false;
    },
  }));
  // Focus moves after the error renders, so the field already names it when focus arrives.
  React.useLayoutEffect(() => {
    if (!focusOnError.current || !error) return;
    focusOnError.current = false;
    inputRef.current?.focus();
  }, [error]);
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          id={id}
          value={text}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined}
          aria-controls={shown.length ? listId : undefined}
          className={cn('h-9', mono && 'font-mono text-xs')}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            }
          }}
        />
        <Button type="button" size="sm" className="h-9" onClick={() => add(text)}>
          Add
        </Button>
      </div>
      {error ? (
        <p id={`${id}-error`} role={error.alert ? 'alert' : undefined} className="text-sm text-critical-text">
          {error.message}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground" data-value-hint="">
          {hint}
        </p>
      ) : null}
      {shown.length ? (
        <ul id={listId} aria-label="Suggestions" className="max-h-48 space-y-0.5 overflow-y-auto">
          {shown.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => add(s)}
                className="w-full rounded-sm px-2 py-1 text-left font-mono text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
});

function CheckList<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T[];
  onChange: (next: T[]) => void;
}) {
  const id = React.useId();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{legend}</legend>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {options.map((o) => {
          const checked = value.includes(o.value);
          return (
            <label key={o.value} htmlFor={`${id}-${o.value}`} className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox
                id={`${id}-${o.value}`}
                checked={checked}
                onCheckedChange={(next) =>
                  onChange(next === true ? [...value, o.value] : value.filter((v) => v !== o.value))
                }
              />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function CriterionPicker({
  criterion,
  value,
  onChange,
  suggestions,
  adderRef,
}: {
  criterion: MatchCriterion;
  value: AppliesWhen;
  onChange: (next: AppliesWhen) => void;
  suggestions: CriteriaSuggestions;
  /** The text field of a rule, technique, source or tag picker, for Done. */
  adderRef: React.Ref<ValueAdderHandle>;
}) {
  const set = (patch: Partial<AppliesWhen>) => onChange({ ...value, ...patch });
  switch (criterion) {
    case 'rule_ids':
      return (
        <ValueAdder
          ref={adderRef}
          label="Add a rule"
          placeholder="Exact rule value, for example ssh_auth_failed"
          suggestions={suggestions.rules}
          taken={value.rule_ids}
          mono
          hint={RULES_PATTERN_HINT}
          validate={(v) =>
            !v
              ? 'Type a rule value.'
              : v.length > RUNBOOK_LIMITS.ruleChars
                ? `A rule value has at most ${RUNBOOK_LIMITS.ruleChars} characters.`
                : value.rule_ids.includes(v)
                  ? 'This rule is already listed.'
                  : value.rule_ids.length >= RUNBOOK_LIMITS.rules
                    ? `A runbook lists at most ${RUNBOOK_LIMITS.rules} rules.`
                    : null
          }
          onAdd={(v) => set({ rule_ids: [...value.rule_ids, v] })}
        />
      );
    case 'mitre':
      return (
        <ValueAdder
          ref={adderRef}
          label="Add an ATT&CK technique"
          placeholder="T1110 or T1110.003"
          suggestions={suggestions.techniques}
          taken={value.mitre}
          mono
          validate={(raw) => {
            const v = raw.toUpperCase();
            if (!TECHNIQUE_RE.test(v)) return 'Use a technique id such as T1110 or T1110.003.';
            if (value.mitre.includes(v)) return 'This technique is already listed.';
            if (value.mitre.length >= RUNBOOK_LIMITS.mitre) return `A runbook lists at most ${RUNBOOK_LIMITS.mitre} techniques.`;
            return null;
          }}
          onAdd={(v) => set({ mitre: [...value.mitre, v.toUpperCase()] })}
        />
      );
    case 'entity_types':
      return (
        <CheckList<RunbookEntityType>
          legend="The case has an entity of one of these types"
          options={ENTITY_TYPES.map((t) => ({ value: t, label: ENTITY_TYPE_LABEL[t] }))}
          value={value.entity_types}
          onChange={(next) => set({ entity_types: ENTITY_TYPES.filter((t) => next.includes(t)) })}
        />
      );
    case 'verdicts':
      return (
        <CheckList<RunbookVerdict>
          legend="The verdict is one of"
          options={VERDICTS.map((v) => ({ value: v, label: VERDICT_WORD[v] }))}
          value={value.verdicts}
          onChange={(next) => set({ verdicts: VERDICTS.filter((v) => next.includes(v)) })}
        />
      );
    case 'statuses':
      return (
        <CheckList<string>
          legend="The case status is one of"
          options={CASE_STATUSES.map((s) => ({ value: s, label: CASE_STATUS_WORD[s] ?? s }))}
          value={value.statuses}
          onChange={(next) => set({ statuses: CASE_STATUSES.filter((s) => next.includes(s)).slice(0, RUNBOOK_LIMITS.statuses) })}
        />
      );
    case 'severity_at_least': {
      const id = 'severity-at-least';
      return (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Severity at least</legend>
          <RadioGroup
            value={value.severity_at_least ?? ''}
            onValueChange={(v) => set({ severity_at_least: (v || null) as SeverityLevel | null })}
            className="grid gap-1.5"
          >
            {SEVERITY_LEVELS.map((level) => (
              <label key={level} htmlFor={`${id}-${level}`} className="flex items-center gap-2 text-sm">
                <RadioGroupItem id={`${id}-${level}`} value={level} />
                {SEVERITY_WORD[level]} or higher
              </label>
            ))}
          </RadioGroup>
        </fieldset>
      );
    }
    case 'sources':
      return (
        <ValueAdder
          ref={adderRef}
          label="Add a source"
          placeholder="A source id, or type:wazuh for every source of a type"
          suggestions={suggestions.sources.map((s) => s.value)}
          taken={value.sources}
          mono
          validate={(v) =>
            !v
              ? 'Type a source id.'
              : value.sources.includes(v)
                ? 'This source is already listed.'
                : value.sources.length >= RUNBOOK_LIMITS.sources
                  ? `A runbook lists at most ${RUNBOOK_LIMITS.sources} sources.`
                  : null
          }
          onAdd={(v) => set({ sources: [...value.sources, v] })}
        />
      );
    case 'any_tags':
      return (
        <ValueAdder
          ref={adderRef}
          label="Add a tag"
          placeholder="A case tag, for example vip"
          suggestions={[]}
          taken={value.any_tags}
          validate={(v) =>
            !v
              ? 'Type a tag.'
              : v.length > RUNBOOK_LIMITS.tagChars
                ? `A tag has at most ${RUNBOOK_LIMITS.tagChars} characters.`
                : value.any_tags.includes(v)
                  ? 'This tag is already listed.'
                  : value.any_tags.length >= RUNBOOK_LIMITS.tags
                    ? `A runbook lists at most ${RUNBOOK_LIMITS.tags} tags.`
                    : null
          }
          onAdd={(v) => set({ any_tags: [...value.any_tags, v] })}
        />
      );
    case 'min_event_count':
      return (
        <NumberField
          label="At least this many events"
          value={value.min_event_count ?? 1}
          min={1}
          max={1_000_000}
          step={1}
          defaultValue={1}
          unit="events"
          onChange={(v) => set({ min_event_count: v })}
        />
      );
    case 'always':
      return (
        <div className="flex items-start justify-between gap-3">
          <span className="space-y-1">
            <span className="block text-sm font-medium text-foreground">Fallback for any case</span>
            <span className="block text-sm text-muted-foreground">
              Applies when no other runbook matches. A fallback lists no other condition. It is a
              checklist for people; the investigator is never given it as guidance.
            </span>
          </span>
          <Switch
            checked={value.always}
            aria-label="Fallback for any case"
            onCheckedChange={(on) => set({ always: on })}
          />
        </div>
      );
    default:
      return null;
  }
}

export function AppliesWhenEditor({ value, onChange, readOnly, suggestions, issues = [] }: AppliesWhenEditorProps) {
  const [open, setOpen] = React.useState<MatchCriterion | null>(null);
  const addRef = React.useRef<HTMLButtonElement>(null);
  /**
   * The criterion chosen from the Add condition menu, opened once the menu has finished
   * closing (wrb-03). While the menu closes it still moves focus: back to its trigger, and to
   * itself when the pointer leaves the item the picker now covers. Either move lands outside
   * the picker, which would read it as dismissed and close it at once. So the picker opens
   * from the menu's own close hand-back, which is told not to focus the trigger, and then
   * takes focus itself.
   */
  const pickRef = React.useRef<MatchCriterion | null>(null);
  /** The control the open picker gives focus back to: the chip it was opened from, else Add condition. */
  const returnRef = React.useRef<HTMLElement | null>(null);
  /** The open picker's text field, when it has one (rule, technique, source, tag). */
  const adderRef = React.useRef<ValueAdderHandle>(null);
  const editable = !readOnly && !!onChange;
  const change = (next: AppliesWhen) => onChange?.(next);
  const chips: React.ReactNode[] = [];
  const openPicker = editable
    ? (criterion: MatchCriterion) => (event: React.MouseEvent<HTMLButtonElement>) => {
        // The chip itself, not the active element: a browser that does not focus a button on
        // click (Safari) would otherwise leave nothing to return to.
        returnRef.current = event.currentTarget;
        setOpen(criterion);
      }
    : () => undefined;
  // Done keeps what the picker shows: a value still typed in its field (a refused one keeps
  // the picker open, its field saying why), and Minimum events' 1 before the number is changed.
  const done = () => {
    if (adderRef.current && !adderRef.current.commitPending()) return;
    if (open === 'min_event_count' && value.min_event_count == null) change({ ...value, min_event_count: 1 });
    setOpen(null);
  };

  value.rule_ids.forEach((rule) =>
    chips.push(
      <CriterionChip
        key={`r:${rule}`}
        // Round 21 (R21-RBS 8.7): a rule that starts with pattern: matches rule names.
        label={isRulePattern(rule) ? PATTERN_LABEL : 'Rule'}
        removeLabel={`Remove ${isRulePattern(rule) ? 'pattern' : 'rule'} ${rule}`}
        onRemove={editable ? () => change({ ...value, rule_ids: value.rule_ids.filter((r) => r !== rule) }) : undefined}
      >
        <span className="font-mono text-xs">{rule}</span>
      </CriterionChip>,
    ),
  );
  value.mitre.forEach((t) =>
    chips.push(
      <CriterionChip
        key={`m:${t}`}
        label="Technique"
        removeLabel={`Remove technique ${t}`}
        onRemove={editable ? () => change({ ...value, mitre: value.mitre.filter((x) => x !== t) }) : undefined}
      >
        <span className="font-mono text-xs">{t}</span>
      </CriterionChip>,
    ),
  );
  if (value.entity_types.length) {
    chips.push(
      <CriterionChip
        key="entity"
        label="Entity"
        removeLabel="Remove the entity condition"
        onOpen={editable ? openPicker('entity_types') : undefined}
        onRemove={editable ? () => change({ ...value, entity_types: [] }) : undefined}
      >
        {value.entity_types.map((t) => ENTITY_TYPE_LABEL[t]).join(', ')}
      </CriterionChip>,
    );
  }
  if (value.severity_at_least) {
    chips.push(
      <CriterionChip
        key="severity"
        label="Severity"
        removeLabel="Remove the severity condition"
        onOpen={editable ? openPicker('severity_at_least') : undefined}
        onRemove={editable ? () => change({ ...value, severity_at_least: null }) : undefined}
      >
        {SEVERITY_WORD[value.severity_at_least]} or higher
      </CriterionChip>,
    );
  }
  value.sources.forEach((s) =>
    chips.push(
      <CriterionChip
        key={`s:${s}`}
        label="Source"
        removeLabel={`Remove source ${s}`}
        onRemove={editable ? () => change({ ...value, sources: value.sources.filter((x) => x !== s) }) : undefined}
      >
        <span className="font-mono text-xs">{s}</span>
      </CriterionChip>,
    ),
  );
  if (value.verdicts.length) {
    chips.push(
      <CriterionChip
        key="verdicts"
        label="Verdict"
        removeLabel="Remove the verdict condition"
        onOpen={editable ? openPicker('verdicts') : undefined}
        onRemove={editable ? () => change({ ...value, verdicts: [] }) : undefined}
      >
        {value.verdicts.map((v) => VERDICT_WORD[v]).join(', ')}
      </CriterionChip>,
    );
  }
  if (value.statuses.length) {
    chips.push(
      <CriterionChip
        key="statuses"
        label="Status"
        removeLabel="Remove the status condition"
        onOpen={editable ? openPicker('statuses') : undefined}
        onRemove={editable ? () => change({ ...value, statuses: [] }) : undefined}
      >
        {value.statuses.map((s) => CASE_STATUS_WORD[s] ?? s).join(', ')}
      </CriterionChip>,
    );
  }
  value.any_tags.forEach((tag) =>
    chips.push(
      <CriterionChip
        key={`t:${tag}`}
        label="Tag"
        removeLabel={`Remove tag ${tag}`}
        onRemove={editable ? () => change({ ...value, any_tags: value.any_tags.filter((x) => x !== tag) }) : undefined}
      >
        {tag}
      </CriterionChip>,
    ),
  );
  if (value.min_event_count != null) {
    chips.push(
      <CriterionChip
        key="events"
        label="Events"
        removeLabel="Remove the event count condition"
        onOpen={editable ? openPicker('min_event_count') : undefined}
        onRemove={editable ? () => change({ ...value, min_event_count: null }) : undefined}
      >
        {value.min_event_count.toLocaleString()} or more
      </CriterionChip>,
    );
  }
  if (value.always) {
    chips.push(
      <CriterionChip
        key="always"
        label="Fallback"
        removeLabel="Remove the fallback condition"
        onRemove={editable ? () => change({ ...value, always: false }) : undefined}
      >
        any case
      </CriterionChip>,
    );
  }

  const addable = CRITERIA_ORDER.filter(
    (c) =>
      c === 'rule_ids' || c === 'mitre' || c === 'sources' || c === 'any_tags' || !hasCriterion(value, c),
  );

  return (
    <section aria-labelledby="applies-when-title" className="space-y-1.5" data-applies-when="" data-rb-field="rb-header-applies_when">
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 id="applies-when-title" className="mr-1 text-sm font-medium text-foreground">
          Applies when
        </h2>
        {chips.length ? chips : <span className="text-sm text-muted-foreground">No condition yet.</span>}
        {editable ? (
          <Popover open={open !== null} onOpenChange={(next) => (next ? undefined : setOpen(null))}>
            <DropdownMenu>
              <PopoverAnchor asChild>
                <DropdownMenuTrigger asChild>
                  <Button ref={addRef} type="button" variant="ghost" size="sm" className="h-8">
                    <Plus aria-hidden />
                    Add condition
                  </Button>
                </DropdownMenuTrigger>
              </PopoverAnchor>
              <DropdownMenuContent
                align="start"
                className="w-64"
                onCloseAutoFocus={(event) => {
                  const pick = pickRef.current;
                  if (!pick) return;
                  pickRef.current = null;
                  event.preventDefault();
                  returnRef.current = addRef.current;
                  setOpen(pick);
                }}
              >
                <DropdownMenuLabel>Condition</DropdownMenuLabel>
                {addable.map((c) => (
                  <DropdownMenuItem
                    key={c}
                    onSelect={() => {
                      pickRef.current = c;
                    }}
                  >
                    {criterionMenuLabel(c)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <PopoverContent
              align="start"
              className="w-80 space-y-3"
              aria-label={open ? pickerName(open) : undefined}
              data-criterion-picker={open ?? undefined}
              onOpenAutoFocus={(event) => {
                // A radio group (Severity) has no tab stop until a value is chosen: start on
                // the chosen level, else the first, rather than skipping to Done.
                const box = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
                const radio = box?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? box?.querySelector<HTMLElement>('[role="radio"]');
                if (!radio) return;
                event.preventDefault();
                radio.focus();
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                // This runs once the picker is gone, after its exit animation. Escape and Done
                // closed it with focus inside, so focus is lost by now and goes back to the
                // opener. A click or Tab elsewhere put focus where the person wanted it (the
                // field they clicked, or another picker or menu): leave it there, as Radix does
                // after an outside interaction, so the keys typed next are not taken away.
                const active = document.activeElement;
                const container = e.currentTarget instanceof Node ? e.currentTarget : null;
                if (
                  active instanceof HTMLElement &&
                  active !== document.body &&
                  active.isConnected &&
                  !container?.contains(active)
                ) {
                  return;
                }
                const target = returnRef.current;
                returnRef.current = null;
                (target?.isConnected ? target : addRef.current)?.focus();
              }}
            >
              {open ? (
                <CriterionPicker criterion={open} value={value} onChange={change} suggestions={suggestions} adderRef={adderRef} />
              ) : null}
              <div className="flex justify-end">
                <Button type="button" variant="outline" size="sm" onClick={done}>
                  Done
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
      <p className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        Each condition matches any of its values; a runbook needs every condition it lists. The most specific runbook wins.
        <HelpTip text={MATCHING_HELP} label="How matching works" alwaysPopover />
      </p>
      {issues.length ? (
        <ul className="space-y-0.5" aria-label="Problems with Applies when">
          {issues.map((message, index) => (
            <li key={index} className="text-sm text-critical-text">
              {message}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
