/**
 * Round 19 SRC (sources SPEC 4.4 C18, 5.3): the sample viewer, "exactly what it sees".
 * A feed select, "Read | Excluded" (Excluded re-runs C18 with the scope filters negated and
 * says which filter dropped each sample), "Sample N of M" and three views of one sample:
 * Fields (path, type, value with a filter), Raw (the canonical JSON in its own scrolling
 * mono box) and Normalised (the OCSF class, filled paths and keys left unmapped).
 *
 * Every value is source-controlled UNTRUSTED data (#9): plain text only, never markup,
 * never sent to a model, never stored. A lazy chunk of its own.
 */
import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import type { SourceTestCheck } from '@/lib/types-sources';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { EvidenceTable, Mono } from './evidence';

/** "Detection Finding (2004)" from the class the event carries (SRC-X15). */
export function classText(o: Sample['ocsf'] | undefined): string {
  if (!o) return 'not set';
  const uid = typeof o.class_uid === 'number' ? o.class_uid : null;
  if (o.class_name) return uid != null ? `${o.class_name} (${uid})` : o.class_name;
  return uid != null ? `Class ${uid}` : 'not set';
}

/** "High (4)" from the event's severity id and its OCSF word. */
export function severityText(o: Sample['ocsf'] | undefined): string {
  if (!o) return 'not set';
  const id = typeof o.severity_id === 'number' ? o.severity_id : null;
  const word = typeof o.severity === 'string' && o.severity ? o.severity : null;
  if (word && id != null) return `${word} (${id})`;
  if (word) return word;
  return id != null ? String(id) : 'not set';
}

interface Sample {
  feed_id: string;
  id: string;
  index: string;
  fields: { path: string; family: string | null; value: unknown }[];
  ocsf: {
    class_uid?: number | null;
    class_name: string | null;
    severity_id?: number | null;
    severity: unknown;
    filled: string[];
    unmapped_keys: string[];
  };
  raw_json?: string;
  raw?: string;
  raw_truncated?: boolean;
  excluded_by?: string | null;
}

type View = 'fields' | 'raw' | 'normalised';

const text = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

function prettyRaw(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export interface SampleViewerProps {
  check: SourceTestCheck;
  view: 'read' | 'excluded';
  onView: (view: 'read' | 'excluded') => void;
}

export default function SampleViewer({ check, view, onView }: SampleViewerProps) {
  const all = React.useMemo(
    () => (Array.isArray(check.evidence?.samples) ? check.evidence.samples : []) as Sample[],
    [check],
  );
  const feeds = React.useMemo(() => Array.from(new Set(all.map((s) => s.feed_id ?? ''))), [all]);
  const [feed, setFeed] = React.useState<string>(feeds[0] ?? '');
  React.useEffect(() => {
    if (!feeds.includes(feed)) setFeed(feeds[0] ?? '');
  }, [feeds, feed]);
  const samples = all.filter((s) => (s.feed_id ?? '') === feed);
  const [index, setIndex] = React.useState(0);
  React.useEffect(() => setIndex(0), [feed, check]);
  const [mode, setMode] = React.useState<View>('fields');
  const [filter, setFilter] = React.useState('');
  const sample = samples[Math.min(index, Math.max(samples.length - 1, 0))];
  const ids = React.useId();

  const fields = (sample?.fields ?? []).filter((f) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return f.path.toLowerCase().includes(q) || text(f.value).toLowerCase().includes(q);
  });

  return (
    <div className="space-y-3" data-testid="sample-viewer">
      <div className="flex flex-wrap items-end gap-3">
        {feeds.length > 1 ? (
          <div className="space-y-1">
            <Label htmlFor={`${ids}-feed`} className="text-xs">
              Feed
            </Label>
            <Select value={feed} onValueChange={setFeed}>
              <SelectTrigger id={`${ids}-feed`} className="h-8 w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {feeds.map((f) => (
                  <SelectItem key={f || '__all__'} value={f}>
                    {f || 'All data'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <SegmentedControl<'read' | 'excluded'>
          aria-label="Which events to sample"
          size="sm"
          value={view}
          onValueChange={onView}
          options={[
            { value: 'read', label: 'Read' },
            { value: 'excluded', label: 'Excluded' },
          ]}
        />
        <SegmentedControl<View>
          aria-label="Sample view"
          size="sm"
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'fields', label: 'Fields' },
            { value: 'raw', label: 'Raw' },
            { value: 'normalised', label: 'Normalised' },
          ]}
        />
      </div>

      {!sample ? (
        <p className="text-xs text-muted-foreground">No samples to show.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Previous sample"
              disabled={index === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <span aria-live="polite" className="tabular-nums">
              Sample {index + 1} of {samples.length}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Next sample"
              disabled={index >= samples.length - 1}
              onClick={() => setIndex((i) => Math.min(samples.length - 1, i + 1))}
            >
              <ChevronRight className="size-4" aria-hidden />
            </Button>
            <span>
              Index <Mono className="text-foreground">{sample.index}</Mono>, id <Mono className="text-foreground">{sample.id}</Mono>
            </span>
            {view === 'excluded' ? (
              <span>
                Excluded by: <span className="text-foreground">{sample.excluded_by || 'unknown'}</span>
              </span>
            ) : null}
          </div>

          {mode === 'fields' ? (
            <div className="space-y-2">
              <div className="max-w-xs space-y-1">
                <Label htmlFor={`${ids}-filter`} className="text-xs">
                  Filter fields
                </Label>
                <Input id={`${ids}-filter`} className="h-8" value={filter} onChange={(e) => setFilter(e.target.value)} />
              </div>
              <EvidenceTable
                caption="Fields of this sample"
                head={['Field', 'Type', 'Value']}
                rows={fields.map((f) => [
                  <Mono key="p">{f.path}</Mono>,
                  f.family ?? 'not checked',
                  <span key="v" className="whitespace-pre-wrap break-all font-mono text-xs">
                    {text(f.value)}
                  </span>,
                ])}
              />
            </div>
          ) : mode === 'raw' ? (
            <div className="space-y-1">
              <CodeBlock value={prettyRaw(sample.raw_json ?? sample.raw ?? '')} caption="Raw event" copyable={false} />
              {sample.raw_truncated ? (
                <p className="text-xs text-muted-foreground">The raw event is cut at 16 KiB.</p>
              ) : null}
            </div>
          ) : (
            <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
              <dt className="text-muted-foreground">OCSF class</dt>
              <dd className="text-foreground">{classText(sample.ocsf)}</dd>
              <dt className="text-muted-foreground">Severity</dt>
              <dd className="text-foreground">{severityText(sample.ocsf)}</dd>
              <dt className="text-muted-foreground">Filled</dt>
              <dd className="break-words font-mono text-foreground">
                {Array.from(new Set(sample.ocsf?.filled ?? [])).join(', ') || 'none'}
              </dd>
              <dt className="text-muted-foreground">Not mapped</dt>
              <dd className="break-words font-mono text-foreground">{(sample.ocsf?.unmapped_keys ?? []).join(', ') || 'none'}</dd>
            </dl>
          )}
        </>
      )}
    </div>
  );
}
