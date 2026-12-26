/**
 * Round 21 (SRC SPEC 6.2, 6.4, SRC-D21): "Check the mapping", a parse preview of a draft.
 *
 * With a preset, its synthetic sample shows read only with "Preview the sample" and "Use my
 * own payload"; without one, a textarea "Paste a sample payload" with "Preview parse". The
 * preview sends the draft's config (and its ladder maximum, only to a server whose manifests
 * carry presets: an older server forbids the field) to `POST /api/sources/parse-preview`. It
 * is never ingested, never audited and costs nothing ($0). Each parsed event shows its
 * message, its address, user, host and rule name, its severity word and where its time came from.
 * The severity word is the band Logs and Case Manager show (integration ruling I1): the server's
 * `level`, else the band of the score the event is stored at. Every value is untrusted text,
 * rendered as text (#9). The button waits with the shared glyph and the result region keeps its
 * height (L7, L8).
 */
import * as React from 'react';
import { Eye } from 'lucide-react';

import { parsePreview, sourceRefusal } from '@/lib/api-sources';
import type { ConnectorManifest, ConnectorPreset } from '@/lib/types';
import type { ParseTimeSource, ReceiverParsedEvent, ReceiverParseResult } from '@/lib/types-sources';
import { LoadingGlyph } from '@/design-system/loading';
import { useTimeFormat } from '@/soc/appearance';
import { severityBandFromNumber } from '@/soc/components/badges';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { SEVERITY_LABEL, type SeverityBand } from '@/soc/components/semantic-labels';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { Textarea } from '@/ui/textarea';

import { draftCeiling, draftConfig, type SourceDraft } from '../draft';

/**
 * The score a push event is stored at for each OCSF `severity_id` (the backend's
 * `OCSF_SEVERITY_TO_SCORE`). Banded on the one ladder, 10 reads Low, 30 Medium, 50 High and 75
 * or 90 Critical, which is what Logs and Case Manager show, one band above the OCSF word.
 */
const STORED_SCORE: Readonly<Record<number, number>> = { 0: 0, 1: 10, 2: 30, 3: 50, 4: 75, 5: 90, 6: 100 };

/** A parsed event's severity as the queue will show it: the server's `level`, else (an older server) the band of its stored score. */
export function previewSeverity(event: Pick<ReceiverParsedEvent, 'ocsf' | 'level'>): string {
  const level = event.level;
  if (level && Object.prototype.hasOwnProperty.call(SEVERITY_LABEL, level)) return SEVERITY_LABEL[level as SeverityBand];
  const score = STORED_SCORE[Number(event.ocsf.severity_id)] ?? 0;
  return SEVERITY_LABEL[severityBandFromNumber(score)];
}

/** The time line of a parsed event, by where its time came from. */
export function timeLine(timeSource: ParseTimeSource | undefined, formatted: string): string {
  if (timeSource === 'message') return `Time ${formatted}, read from the message`;
  if (timeSource === 'transport') return 'Time: when the queue received it';
  if (timeSource === 'received') return 'Time: when it arrived (the record has no time Agentic SOC can read)';
  return `Time ${formatted}`;
}

const FORMAT_WORD: Record<string, string> = {
  json: 'JSON',
  ndjson: 'newline-delimited JSON',
  cef: 'CEF',
  leef: 'LEEF',
  gelf: 'GELF',
  syslog: 'RFC 3164 syslog',
  syslog3164: 'RFC 3164 syslog',
  rfc3164: 'RFC 3164 syslog',
  syslog5424: 'RFC 5424 syslog',
  rfc5424: 'RFC 5424 syslog',
  kv: 'key=value pairs',
  parquet: 'Parquet',
  logfmt: 'key=value pairs',
  raw: 'plain text',
};

/** The preview's opening line: how many records, read as which format, and that nothing was ingested. */
export function parsedSummary(result: Pick<ReceiverParseResult, 'records' | 'format' | 'truncated'>): string {
  const n = `${result.records.toLocaleString('en-GB')} ${result.records === 1 ? 'record' : 'records'}`;
  const key = String(result.format ?? '').trim().toLowerCase();
  const word = FORMAT_WORD[key];
  const read = word ? `${n} parsed as ${word}` : `${n} parsed, the format found from the payload`;
  return `${read}${result.truncated ? ', the first 20 shown' : ''}. Nothing was ingested.`;
}

/**
 * One parsed event's lines (SRC2 X5): its message when it has one, then the address, user, host
 * and rule name (the preview's `rule` is the finding title, the rule's name, never its id), the
 * severity in words and where the time came from. Shared by Check the mapping and Check
 * delivery. Every value is untrusted text, rendered as text (#9).
 */
export function ParsedEventItem({ event, formatTime }: { event: ReceiverParseResult['events'][number]; formatTime: (at: number | string | null | undefined) => string }) {
  const e = event;
  return (
    <li className="space-y-0.5 rounded-md bg-muted/40 p-2 text-xs">
      {e.ocsf.message ? <span className="block break-words text-foreground">{e.ocsf.message}</span> : null}
      <span className="block break-words text-muted-foreground">
        Address {e.ocsf.src_ip ?? 'not set'}, user {e.ocsf.user ?? 'not set'}, host {e.ocsf.host ?? 'not set'}, rule name{' '}
        {e.ocsf.rule ?? 'not set'}
      </span>
      <span className="block text-muted-foreground">Severity {previewSeverity(e)}</span>
      <span className="block text-muted-foreground">{timeLine(e.time_source, formatTime(e.ocsf.time))}</span>
    </li>
  );
}

/** A sample shown to read: JSON indented so it never breaks inside a word; anything else as it is. */
export function readableSample(sample: string): string {
  const text = sample.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return sample;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return sample;
  }
}

export interface ParsePreviewPanelProps {
  manifest: ConnectorManifest;
  draft: SourceDraft;
  preset?: ConnectorPreset | null;
  /** Whether the server's manifests carry presets (it then takes the ladder maximum, SRC-D21). */
  sendCeiling: boolean;
  /** Fill the empty mappings from what the preview found (absent: no button). */
  onUseSuggestions?: (suggestions: Record<string, string>) => void;
  headingLevel?: 3 | 4;
  /** The panel title (default "Check the mapping"). */
  title?: string;
  /** Offer "Use my own payload" beside a preset's sample (default true; Browse shows the sample only). */
  allowOwn?: boolean;
}

export function ParsePreviewPanel({
  manifest,
  draft,
  preset,
  sendCeiling,
  onUseSuggestions,
  headingLevel = 3,
  title = 'Check the mapping',
  allowOwn = true,
}: ParsePreviewPanelProps) {
  const t = useTimeFormat();
  const ids = React.useId();
  const [own, setOwn] = React.useState(!preset);
  const [payload, setPayload] = React.useState('');
  const [parsed, setParsed] = React.useState<ReceiverParseResult | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const Heading = `h${headingLevel}` as 'h3' | 'h4';

  const run = async (text: string, contentType: string | null) => {
    setParsing(true);
    try {
      const ceiling = draftCeiling(draft);
      setParsed(
        await parsePreview({
          source_type: manifest.source_type,
          config: draftConfig(draft, manifest),
          payload: text,
          ...(contentType ? { content_type: contentType } : {}),
          ...(sendCeiling && ceiling != null ? { severity_scale_max: ceiling } : {}),
        }),
      );
    } catch (e) {
      const r = sourceRefusal(e);
      setParsed({ format: '', records: 0, events: [], suggestions: {}, truncated: false, error: r?.message ?? 'The payload could not be parsed.' });
    } finally {
      setParsing(false);
    }
  };

  const showSample = Boolean(preset) && !own;
  return (
    <section aria-labelledby={`${ids}-title`} className="space-y-3 rounded-lg border border-border p-4" data-testid="parse-preview-panel">
      <Heading id={`${ids}-title`} className="text-sm font-semibold text-foreground">
        {title}
      </Heading>
      {showSample && preset ? (
        <>
          <CodeBlock value={readableSample(preset.sample)} caption="Synthetic sample" wrap maxHeightClassName="max-h-48" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void run(preset.sample, preset.sample_content_type)} disabled={parsing}>
              {parsing ? <LoadingGlyph size="xs" /> : <Eye className="size-4" aria-hidden />}
              Preview the sample
            </Button>
            {allowOwn ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOwn(true);
                  setParsed(null);
                }}
              >
                Use my own payload
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <Label htmlFor={`${ids}-payload`}>Paste a sample payload</Label>
          <Textarea id={`${ids}-payload`} className="min-h-[7rem] font-mono text-xs" value={payload} onChange={(e) => setPayload(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void run(payload, null)} disabled={!payload.trim() || parsing}>
              {parsing ? <LoadingGlyph size="xs" /> : <Eye className="size-4" aria-hidden />}
              Preview parse
            </Button>
            {preset ? (
              // The way back to the preset's sample after "Use my own payload" (SRC2 X16).
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOwn(false);
                  setParsed(null);
                }}
              >
                Use the sample
              </Button>
            ) : null}
          </div>
        </>
      )}
      <div className="min-h-[4.5rem]" aria-live="polite" data-testid="parse-preview-result">
        {!parsed && !parsing ? (
          // The reserved place says what will fill it, so it never reads as an empty band.
          <p className="text-sm text-muted-foreground">The preview shows what Agentic SOC reads. Nothing is ingested.</p>
        ) : null}
        {parsed ? (
          parsed.error ? (
            <p className="text-sm text-critical-text">{parsed.error}</p>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground">{parsedSummary(parsed)}</p>
              <ul className="space-y-1">
                {parsed.events.map((e, i) => (
                  <ParsedEventItem key={i} event={e} formatTime={t.eventTime} />
                ))}
              </ul>
              {onUseSuggestions && Object.keys(parsed.suggestions).length ? (
                <Button type="button" size="sm" variant="outline" onClick={() => onUseSuggestions(parsed.suggestions)}>
                  Use these mappings
                </Button>
              ) : null}
            </div>
          )
        ) : null}
      </div>
    </section>
  );
}

export default ParsePreviewPanel;
