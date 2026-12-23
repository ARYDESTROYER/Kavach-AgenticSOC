/**
 * Round 21 (SRC SPEC 6.4): one card of Browse connectors in detail, read only.
 *
 * A preset: its mark, how it ingests, how much it maps (the capability word and what it
 * means), "What it maps" field by field, the sender's steps (the same block as Add a source),
 * and its synthetic sample, which a viewer who can manage sources can preview ($0, a draft,
 * never ingested). A connector: its full description, its fields and its key guides (the
 * `GuideSlot`, KGD C1). The footer's Connect is disabled with the reason beside it; it stays
 * focusable (`aria-disabled`, not `disabled`) so the reason is read out, and pressing it does
 * nothing. Text is trusted copy or server data shown as text (#9).
 */
import * as React from 'react';
import { ArrowLeft } from 'lucide-react';

import type { ConnectorManifest, ConnectorPreset } from '@/lib/types';
import { CategoryMark, hasCategoryMark } from '@/design-system/category-mark';
import { SourceMark } from '@/design-system/source-mark';
import { CAPABILITY_GLYPH, cardSentence, ingestWord } from '@/soc/components/ConnectorPicker';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { Button } from '@/ui/button';

import { connectionFields, draftFrom, manifestIsPull, type MappingKey } from '../draft';
import { ParsePreviewPanel, readableSample } from '../add/ParsePreviewPanel';
import { SenderSteps } from '../add/PresetSetup';
import { severityValueMap, severityValuesSentence } from '../sections/OtherSections';
import { applyPreset, CAPABILITY_WORD, capabilityExplanation } from '../presets';
import { GuideSlot } from './GuideSlot';

export type BrowseEntry =
  | { kind: 'preset'; preset: ConnectorPreset; manifest: ConnectorManifest }
  | { kind: 'connector'; manifest: ConnectorManifest };

const MAPS: { key: MappingKey; label: string }[] = [
  { key: 'source_ip_field', label: 'Address' },
  { key: 'user_field', label: 'User' },
  { key: 'host_field', label: 'Host' },
  { key: 'rule_field', label: 'Rule' },
  { key: 'rule_name_field', label: 'Rule name' },
  { key: 'severity_field', label: 'Severity' },
  { key: 'time_field', label: 'Time' },
  { key: 'message_field', label: 'Message' },
];

function Field({ path }: { path: string }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground [overflow-wrap:anywhere]">{path}</code>;
}

/**
 * The keys the syslog CEF and LEEF parsers read from the message itself (`receivers/formats.py`
 * `_CEF_ALIASES`, `_LEEF_ALIASES` and the CEF header): a preset over them maps these without a
 * field mapping of its own.
 */
const MESSAGE_KEYS: Record<'cef' | 'leef', readonly MappingKey[]> = {
  cef: ['source_ip_field', 'user_field', 'host_field', 'rule_field', 'rule_name_field', 'severity_field', 'time_field', 'message_field'],
  leef: ['source_ip_field', 'user_field', 'severity_field', 'time_field'],
};

/** A footnote under "What it maps" whenever a row says "Not set by this preset". */
export const MAPS_DEFAULTS_NOTE = 'A field the preset does not set is read from the default fields when your records have them.';

export const NOT_SET = 'Not set by this preset';

/**
 * What a preset maps for one key (SPEC 6.4, SRC2 X3), never more than the preset can show: its
 * own field (`path`); for a syslog CEF or LEEF preset, what the parser reads from the message;
 * for a fully mapped preset, the default fields; otherwise "Not set by this preset", which the
 * footnote explains. Pure.
 */
export function mapsReading(preset: ConnectorPreset, manifest: ConnectorManifest, key: MappingKey): { path?: string; text?: string } {
  const seeded = preset.field_mapping?.[key];
  if (seeded) return { path: seeded };
  const format = String(preset.config?.format_hint ?? '').toLowerCase();
  const syslog = manifest.source_type === 'syslog';
  const parser = syslog && (format === 'cef' || format === 'leef') ? (format as 'cef' | 'leef') : null;
  if (parser && MESSAGE_KEYS[parser].includes(key)) {
    return { text: key === 'time_field' ? 'From the time in the message' : `Read from the ${parser.toUpperCase()} message` };
  }
  if (syslog && key === 'time_field') return { text: 'When it arrived' };
  if (preset.capability === 'message_only' && key !== 'message_field' && key !== 'time_field') return { text: 'Not mapped' };
  return { text: preset.capability === 'fields_mapped' ? 'The default fields' : NOT_SET };
}

function mapsValue(preset: ConnectorPreset, manifest: ConnectorManifest, key: MappingKey): React.ReactNode {
  const reading = mapsReading(preset, manifest, key);
  const value = reading.path ? <Field path={reading.path} /> : reading.text;
  if (key !== 'severity_field' || preset.capability === 'message_only') return value;
  const values = severityValueMap(preset.config ?? {});
  const ladder =
    preset.severity_scale_max != null
      ? `Severity ladder maximum ${preset.severity_scale_max.toLocaleString('en-GB')}.`
      : values.length
        ? severityValuesSentence(values)
        : null;
  return (
    <span className="space-y-0.5">
      <span className="block">{value}</span>
      {ladder ? <span className="block text-xs text-muted-foreground">{ladder}</span> : null}
    </span>
  );
}

/** Whether any row of "What it maps" says "Not set by this preset" (the footnote is then shown). */
export function mapsNeedsNote(preset: ConnectorPreset, manifest: ConnectorManifest): boolean {
  return MAPS.some(({ key }) => mapsReading(preset, manifest, key).text === NOT_SET);
}

export function ConnectorDetail({
  entry,
  reason,
  canPreview,
  sendCeiling,
  onBack,
}: {
  entry: BrowseEntry;
  /** Why Connect is disabled (Demo mode, or the viewer cannot manage sources). */
  reason: string;
  /** The viewer may run the $0 parse preview (`sources:manage`). */
  canPreview: boolean;
  sendCeiling: boolean;
  onBack: () => void;
}) {
  const ids = React.useId();
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    titleRef.current?.focus();
  }, []);
  const m = entry.manifest;
  const preset = entry.kind === 'preset' ? entry.preset : null;
  const push = !manifestIsPull(m);
  const draft = React.useMemo(() => (preset ? applyPreset(draftFrom(m, null), preset, m) : null), [preset, m]);
  const Glyph = preset ? CAPABILITY_GLYPH[preset.capability] : null;

  return (
    <div className="flex min-h-full flex-col" data-testid="connector-detail">
      <div className="flex-1 space-y-5 p-4 sm:p-5">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          All connectors
        </Button>
        <div className="flex items-start gap-3">
          {preset && hasCategoryMark(preset.category) ? (
            <CategoryMark category={preset.category} decorative className="mt-0.5 size-7 text-foreground" />
          ) : (
            <SourceMark sourceType={m.source_type} decorative className="mt-0.5 size-7 text-foreground" />
          )}
          <div className="min-w-0 space-y-1">
            <h3 ref={titleRef} tabIndex={-1} className="text-lg font-semibold text-foreground focus-visible:outline-none">
              {preset ? preset.name : m.display_name}
            </h3>
            <p className="text-sm text-muted-foreground">
              {ingestWord(m)}
              {preset ? `, through ${m.display_name}` : ''}
            </p>
            {preset && Glyph ? (
              <p className="flex items-start gap-1.5 text-sm text-foreground">
                <Glyph className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="font-medium">{CAPABILITY_WORD[preset.capability]}.</span> {capabilityExplanation(preset)}
                </span>
              </p>
            ) : null}
            {!preset && m.read_support === 'not_yet' ? <p className="text-sm text-warning-text">Not read by this backend yet</p> : null}
          </div>
        </div>

        {preset ? (
          <>
            <p className="text-sm text-foreground">{preset.summary}</p>
            <section aria-labelledby={`${ids}-maps`} className="space-y-2">
              <h4 id={`${ids}-maps`} className="text-sm font-semibold text-foreground">
                What it maps
              </h4>
              <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)]">
                {MAPS.map(({ key, label }) => (
                  <React.Fragment key={key}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words text-foreground">{mapsValue(preset, m, key)}</dd>
                  </React.Fragment>
                ))}
              </dl>
              {mapsNeedsNote(preset, m) ? <p className="text-xs text-muted-foreground">{MAPS_DEFAULTS_NOTE}</p> : null}
            </section>
            <SenderSteps preset={preset} defaultOpen headingLevel={4} />
            {push && canPreview && draft ? (
              <ParsePreviewPanel
                manifest={m}
                draft={draft}
                preset={preset}
                sendCeiling={sendCeiling}
                headingLevel={4}
                title="Sample"
                allowOwn={false}
              />
            ) : (
              <section aria-labelledby={`${ids}-sample`} className="space-y-2">
                <h4 id={`${ids}-sample`} className="text-sm font-semibold text-foreground">
                  Sample
                </h4>
                <CodeBlock value={readableSample(preset.sample)} caption="Synthetic sample" wrap maxHeightClassName="max-h-48" />
              </section>
            )}
          </>
        ) : (
          <>
            {/* The plain sentence leads; the manifest's full description follows (SRC2 X7). */}
            <p className="text-sm text-foreground">{cardSentence(m)}</p>
            {(m.description ?? '').trim() && (m.description ?? '').trim() !== cardSentence(m) ? (
              <p className="text-sm text-muted-foreground">{(m.description ?? '').trim()}</p>
            ) : null}
            {connectionFields(m).length ? (
              <section aria-labelledby={`${ids}-fields`} className="space-y-2">
                <h4 id={`${ids}-fields`} className="text-sm font-semibold text-foreground">
                  What it asks for
                </h4>
                <ul className="space-y-1 text-sm">
                  {connectionFields(m).map((f) => (
                    <li key={f.key} className="text-foreground">
                      {f.label}
                      {f.secret ? <span className="text-muted-foreground">, Secret</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <div data-slot="connector-guides">
              <GuideSlot manifest={m} />
            </div>
          </>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border bg-card px-4 py-3 sm:px-5">
        <Button
          type="button"
          aria-disabled="true"
          aria-describedby={`${ids}-reason`}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          onClick={(e) => e.preventDefault()}
        >
          Connect
        </Button>
        <p id={`${ids}-reason`} className="text-sm text-muted-foreground">
          {reason}
        </p>
      </div>
    </div>
  );
}

export default ConnectorDetail;
