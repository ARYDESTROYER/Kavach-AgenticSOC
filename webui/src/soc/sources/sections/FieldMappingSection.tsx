/**
 * Round 19 SRC (sources SPEC 5.4 step 5, 5.5): Field mapping, the one place a source's
 * mappings live (pull and push). Eight keys: Time field, Source IP, User, Host, Rule, Rule
 * name, Severity and Message, each a text field with the fields a test saw (type, how often
 * set, the first sample's value) as choices. A value the retired Advanced settings held is
 * shown here as the effective value with "Moved from Advanced settings"; a save writes it
 * to the source's own mapping. Suggestions from a pasted record apply all eight keys and
 * work before the source is saved. Field names and values are plain text (#9).
 */
import * as React from 'react';
import { Sparkles } from 'lucide-react';

import { api } from '@/lib/api';
import { LoadingGlyph } from '@/design-system/loading';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Textarea } from '@/ui/textarea';

import { MAPPING_DEFS, MAPPING_KEYS, type MappingKey, type SourceDraft } from '../draft';
import { candidatesFor, type FieldHints } from './hints';
import { SectionShell } from './SectionShell';

export interface FieldMappingSectionProps {
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  /** What a test in this page session saw about each field. */
  hints?: FieldHints;
  /** The connector's defaults (the manifest's), shown as placeholders. */
  defaults?: Partial<Record<MappingKey, string>>;
  readOnly?: boolean;
  /** Show only the mapping fields (the Add flow's Map fields step). */
  bare?: boolean;
  /** A push source: nothing is polled, so the help says so (SRC-X18). */
  push?: boolean;
}

/** Apply suggested mappings to the empty keys of a draft; returns the keys it filled. */
export function applyMappingSuggestions(draft: SourceDraft, suggestions: Record<string, unknown>): { draft: SourceDraft; filled: MappingKey[] } {
  const mappings = { ...draft.mappings };
  const filled: MappingKey[] = [];
  for (const key of MAPPING_KEYS) {
    const v = suggestions[key];
    if (typeof v === 'string' && v.trim() && !mappings[key]) {
      mappings[key] = v.trim();
      filled.push(key);
    }
  }
  return { draft: { ...draft, mappings }, filled };
}

export function FieldMappingSection({ draft, onChange, hints = {}, defaults = {}, readOnly, bare, push }: FieldMappingSectionProps) {
  const ids = React.useId();
  const [sample, setSample] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ ok: boolean; text: string } | null>(null);

  const suggest = async () => {
    const raw = sample.trim();
    if (!raw) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      setNote({ ok: false, text: 'That is not valid JSON. Paste one record as a JSON object.' });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const res = await api.sources.analyzeSample(draft.id || 'draft', parsed);
      const { draft: next, filled } = applyMappingSuggestions(draft, (res.suggested_mappings ?? {}) as Record<string, unknown>);
      onChange(next);
      setNote({
        ok: true,
        text: filled.length
          ? `Filled ${filled.length} empty ${filled.length === 1 ? 'mapping' : 'mappings'} from the record. Check them, then save.`
          : 'No empty mapping matched a field in this record.',
      });
    } catch {
      setNote({ ok: false, text: 'Could not read suggestions from that record.' });
    } finally {
      setBusy(false);
    }
  };

  const fields = (
    <div className="grid gap-4 md:grid-cols-2">
      {MAPPING_DEFS.map((def) => {
        const id = `${ids}-${def.key}`;
        const listId = `${id}-list`;
        const value = draft.mappings[def.key] ?? '';
        const hint = value ? hints[value] : undefined;
        const options = candidatesFor(hints, def.families);
        const moved = draft.moved.includes(def.key);
        return (
          <div key={def.key} className="space-y-1">
            <Label htmlFor={id}>{def.label}</Label>
            <Input
              id={id}
              list={options.length ? listId : undefined}
              className="font-mono text-sm"
              value={value}
              placeholder={defaults[def.key] || def.placeholder}
              onChange={(e) => onChange({ ...draft, mappings: { ...draft.mappings, [def.key]: e.target.value } })}
              aria-describedby={`${id}-help`}
              disabled={readOnly}
            />
            {options.length ? (
              <datalist id={listId}>
                {options.map((o) => (
                  <option key={o.path} value={o.path}>
                    {[o.family, o.populated != null ? `${o.populated}% set` : null].filter(Boolean).join(', ')}
                  </option>
                ))}
              </datalist>
            ) : null}
            <div id={`${id}-help`} className="space-y-0.5 text-xs text-muted-foreground">
              <p>{push && def.pushHelp ? def.pushHelp : def.help}</p>
              {moved ? <p className="text-warning-text">Moved from Advanced settings. Saving keeps it here.</p> : null}
              {hint ? (
                <p>
                  {[hint.family ? `Type ${hint.family}` : null, hint.populated != null ? `set on ${hint.populated}% of events` : null]
                    .filter(Boolean)
                    .join(', ')}
                  {hint.sample ? (
                    <>
                      {', first sample '}
                      <span className="break-all font-mono text-foreground">{hint.sample}</span>
                    </>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );

  const suggester = readOnly ? null : (
    <details className="rounded-md border border-border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-foreground">Suggest from a sample record</summary>
      <div className="mt-2 space-y-2">
        <Label htmlFor={`${ids}-sample`} className="text-xs">
          Paste one raw record as JSON
        </Label>
        <Textarea
          id={`${ids}-sample`}
          className="min-h-[6rem] font-mono text-xs"
          value={sample}
          onChange={(e) => setSample(e.target.value)}
          placeholder='{"source": {"ip": "192.0.2.1"}, "user": {"name": "alice"}, "message": "..."}'
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void suggest()} disabled={busy || !sample.trim()}>
            {busy ? <LoadingGlyph size="sm" className="size-4" /> : <Sparkles className="size-4" aria-hidden />}
            Suggest mappings
          </Button>
          <span className="text-xs text-muted-foreground">The record is read on the server and never kept.</span>
        </div>
        {note ? (
          <p className={note.ok ? 'text-xs text-muted-foreground' : 'text-xs text-critical-text'} role="status">
            {note.text}
          </p>
        ) : null}
      </div>
    </details>
  );

  if (bare) {
    return (
      <div className="space-y-4">
        {fields}
        {suggester}
      </div>
    );
  }
  return (
    <SectionShell
      id="field-mapping"
      title="Field mapping"
      description="Which field holds each value Agentic SOC reads. Blank uses the default shown."
    >
      {fields}
      {suggester}
    </SectionShell>
  );
}

export default FieldMappingSection;
