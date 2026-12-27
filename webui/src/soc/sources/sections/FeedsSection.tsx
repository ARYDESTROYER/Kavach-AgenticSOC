/**
 * Round 19 SRC (sources SPEC 5.4 step 4, 5.5; D40): the Feeds section of a pull source.
 * Each feed is a pattern this source reads with a role a person chooses: Alerts (every
 * cluster is investigated), Events (correlated, investigated on a signal) or Ignore. There
 * is no silent default: a feed has no role until someone picks one, and a role the test
 * suggested is pre-selected and labelled "Suggested". A pattern is checked on blur or with
 * "Check pattern" (a C6 check alone). An un-fed source shows its one pattern ("All data")
 * with "Split into feeds". Pattern, query and value text are operator input; check results
 * are server sentences (plain text, #9).
 */
import * as React from 'react';
import { ArrowDown, ArrowUp, Plus, Search, Split, Trash2 } from 'lucide-react';

import type { FieldMappingsExtra } from '@/lib/types';
import { cn } from '@/lib/cn';
import { HelpTip } from '@/soc/components/HelpTip';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';
import { Slider } from '@/ui/slider';
import { Switch } from '@/ui/switch';

import {
  derivedAutoInvestigate,
  emptyFeed,
  slugPattern,
  splitIntoFeeds,
  type FeedRole,
  type FeedRow,
  type SourceDraft,
} from '../draft';
import { SectionShell } from './SectionShell';

export const FEEDS_INTRO = 'Alerts (every cluster is investigated), Events (correlated, investigated on a signal) or Ignore';

const SIGNAL_EVENTS_HELP =
  'Raw logs. Correlated into clusters; a cluster goes to an investigation when a signal fires (an allowlisted rule, a detection rule mapped to ATT&CK, a high or critical event, a known bad address, a baseline anomaly or a critical asset with a sign beyond volume), not on volume. The rest wait in Case Manager under Event activity.';

/** EVR's mode-aware Events role help (D40). */
export function eventsRoleHelp(mode: string | null | undefined, floor?: number | null): string {
  if (mode === 'volume') {
    return `Raw logs. Correlated into clusters; a cluster goes to an investigation when its routing score reaches the floor${
      floor != null ? ` of ${floor}` : ''
    }. The rest wait in Case Manager under Event activity.`;
  }
  return SIGNAL_EVENTS_HELP;
}

const ROLE_WORD: Record<FeedRole, string> = { alerts: 'Alerts', events: 'Events', ignore: 'Ignore' };

/** The fixed help of the Alerts and Ignore roles (Round 21: shared with the push role control). */
export const ROLE_HELP_FIXED: Record<Exclude<FeedRole, 'events'>, string> = {
  alerts: 'Detections the source already raised. Every cluster is investigated.',
  ignore: 'The feed is dropped at ingest: its events never form cases.',
};

const SEVERITY_LABELS: Record<number, string> = { 1: 'Informational', 2: 'Low', 3: 'Medium', 4: 'High', 5: 'Critical', 6: 'Fatal' };

const FEED_MAPPING_DEFS: { key: keyof FieldMappingsExtra; label: string; placeholder: string }[] = [
  { key: 'source_ip_field', label: 'Source IP', placeholder: 'source.ip' },
  { key: 'user_field', label: 'User', placeholder: 'user.name' },
  { key: 'host_field', label: 'Host', placeholder: 'host.name' },
  { key: 'rule_field', label: 'Rule', placeholder: 'rule.id' },
  { key: 'severity_field', label: 'Severity', placeholder: 'event.severity' },
];

export interface PatternCheckResult {
  ok: boolean;
  sentence: string;
}

export interface FeedsSectionProps {
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  showValidation: boolean;
  /** EVR's routing mode for the Events help (`signal` by default). */
  routingMode?: string | null;
  routingFloor?: number | null;
  /** A C6 check of one pattern (absent where it cannot run, for example in Demo). */
  onCheckPattern?: (pattern: string) => Promise<PatternCheckResult>;
  readOnly?: boolean;
  /** Show only the feeds (the Add flow's Choose data step). */
  bare?: boolean;
}

function RoleChoice({
  row,
  index,
  onPatch,
  invalid,
  eventsHelp,
  readOnly,
}: {
  row: FeedRow;
  index: number;
  onPatch: (patch: Partial<FeedRow>) => void;
  invalid: boolean;
  eventsHelp: string;
  readOnly?: boolean;
}) {
  const ids = React.useId();
  const help = row.role === 'events' ? eventsHelp : row.role ? ROLE_HELP_FIXED[row.role] : null;
  return (
    <div className="space-y-1.5">
      <p id={`${ids}-label`} className="flex items-center gap-1.5 text-sm font-medium text-foreground">
        Role
        <span className="text-critical-text" aria-hidden>
          *
        </span>
        <HelpTip
          label="About feed roles"
          text={`Alerts: ${ROLE_HELP_FIXED.alerts} Events: ${eventsHelp} Ignore: ${ROLE_HELP_FIXED.ignore}`}
        />
      </p>
      <RadioGroup
        aria-labelledby={`${ids}-label`}
        aria-required="true"
        aria-invalid={invalid || undefined}
        aria-describedby={`${ids}-help`}
        value={row.role ?? ''}
        onValueChange={(v) => onPatch({ role: v as FeedRole })}
        className="flex flex-wrap gap-x-4 gap-y-2"
        disabled={readOnly}
      >
        {(['alerts', 'events', 'ignore'] as FeedRole[]).map((role) => (
          <div key={role} className="flex items-center gap-2">
            <RadioGroupItem id={`${ids}-${role}`} value={role} aria-label={`Feed ${index + 1}: ${ROLE_WORD[role]}`} />
            <Label htmlFor={`${ids}-${role}`} className="cursor-pointer font-normal">
              {ROLE_WORD[role]}
              {row.suggested === role ? <span className="ml-1 text-xs text-muted-foreground">(suggested)</span> : null}
            </Label>
          </div>
        ))}
      </RadioGroup>
      <div id={`${ids}-help`} className="space-y-1">
        {row.suggested && row.suggestedWhy ? <p className="text-xs text-muted-foreground">{row.suggestedWhy}</p> : null}
        {row.suggested && !row.suggestedWhy ? (
          <p className="text-xs text-muted-foreground">Suggested: {ROLE_WORD[row.suggested]}</p>
        ) : null}
        {help ? <p className="text-xs text-muted-foreground">{help}</p> : null}
        {invalid ? <p className="text-xs text-critical-text">Choose a role for this feed.</p> : null}
      </div>
    </div>
  );
}

function FeedCard({
  row,
  index,
  count,
  onPatch,
  onRemove,
  onMove,
  invalidRole,
  eventsHelp,
  onCheckPattern,
  readOnly,
}: {
  row: FeedRow;
  index: number;
  count: number;
  onPatch: (patch: Partial<FeedRow>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  invalidRole: boolean;
  eventsHelp: string;
  onCheckPattern?: (pattern: string) => Promise<PatternCheckResult>;
  readOnly?: boolean;
}) {
  const ids = React.useId();
  const ignore = row.role === 'ignore';
  const derived = derivedAutoInvestigate({ role: row.role ?? 'events', correlate: row.correlate });
  const aiChecked = row.autoInvestigate === null ? derived : row.autoInvestigate;
  const [check, setCheck] = React.useState<PatternCheckResult | null>(null);
  const [checking, setChecking] = React.useState(false);
  const lastChecked = React.useRef('');
  const runCheck = async () => {
    const pattern = row.pattern.trim();
    if (!onCheckPattern || !pattern) return;
    lastChecked.current = pattern;
    setChecking(true);
    try {
      setCheck(await onCheckPattern(pattern));
    } finally {
      setChecking(false);
    }
  };
  const label = row.label.trim() || row.pattern.trim() || `Feed ${index + 1}`;
  return (
    <li className={cn('space-y-4 rounded-lg border bg-card p-4', ignore ? 'border-dashed border-border' : 'border-border')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 truncate text-sm font-semibold text-foreground">
          Feed {index + 1}
          <span className="ml-2 font-normal text-muted-foreground">{label}</span>
          {!row.enabled ? (
            <Badge size="sm" variant="secondary" className="ml-2 font-normal">
              Turned off
            </Badge>
          ) : null}
        </div>
        {!readOnly ? (
          <div className="flex items-center gap-0.5">
            <Button type="button" variant="ghost" size="icon" className="size-8" disabled={index === 0} aria-label={`Move feed ${index + 1} up`} onClick={() => onMove(-1)}>
              <ArrowUp className="size-4" aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" disabled={index === count - 1} aria-label={`Move feed ${index + 1} down`} onClick={() => onMove(1)}>
              <ArrowDown className="size-4" aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-critical-text focus-visible:text-critical-text"
              aria-label={`Remove feed ${index + 1}`}
              onClick={onRemove}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-pattern`}>Index pattern</Label>
          <div className="flex gap-2">
            <Input
              id={`${ids}-pattern`}
              value={row.pattern}
              placeholder="logs-*"
              onChange={(e) => onPatch({ pattern: e.target.value })}
              onBlur={() => {
                if (row.pattern.trim() && row.pattern.trim() !== lastChecked.current) void runCheck();
              }}
              className={cn('font-mono text-sm', ignore && 'line-through decoration-1')}
              disabled={readOnly}
            />
            {onCheckPattern ? (
              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={() => void runCheck()} disabled={checking || !row.pattern.trim()}>
                <Search className="size-3.5" aria-hidden />
                Check pattern
              </Button>
            ) : null}
          </div>
          <p className={cn('min-h-4 text-xs', check ? (check.ok ? 'text-muted-foreground' : 'text-critical-text') : 'text-muted-foreground')} aria-live="polite">
            {checking ? 'Checking the pattern' : check?.sentence ?? ''}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-label`}>Label (optional)</Label>
          <Input
            id={`${ids}-label`}
            value={row.label}
            placeholder={row.pattern.trim() || 'A name for this feed'}
            onChange={(e) => onPatch({ label: e.target.value })}
            disabled={readOnly}
          />
        </div>
      </div>

      <RoleChoice row={row} index={index} onPatch={onPatch} invalid={invalidRole} eventsHelp={eventsHelp} readOnly={readOnly} />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2">
          <Switch id={`${ids}-enabled`} checked={row.enabled} onCheckedChange={(c) => onPatch({ enabled: c })} disabled={readOnly} />
          <Label htmlFor={`${ids}-enabled`} className="cursor-pointer">
            Polled
          </Label>
        </div>
        {!ignore ? (
          <>
            <div className="flex items-center gap-2">
              <Switch id={`${ids}-correlate`} checked={row.correlate} onCheckedChange={(c) => onPatch({ correlate: c })} disabled={readOnly} />
              <Label htmlFor={`${ids}-correlate`} className="cursor-pointer">
                Correlate
              </Label>
              <HelpTip label="About Correlate" text="When on, this feed's events are grouped into clusters before triage. Events are never dropped." />
            </div>
            <div className="flex items-center gap-2">
              <Switch id={`${ids}-ai`} checked={aiChecked} onCheckedChange={(c) => onPatch({ autoInvestigate: c })} disabled={readOnly} />
              <Label htmlFor={`${ids}-ai`} className="cursor-pointer">
                Auto-investigate
              </Label>
              {row.autoInvestigate === null ? (
                <span className="text-xs text-muted-foreground">Follows the role: {derived ? 'on' : 'off'}</span>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      {!ignore ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label id={`${ids}-floor-label`}>Severity floor</Label>
            <span className="text-xs text-muted-foreground">
              {row.severityFloor == null ? 'None' : `${SEVERITY_LABELS[row.severityFloor]} (${row.severityFloor})`}
            </span>
          </div>
          <Slider
            aria-labelledby={`${ids}-floor-label`}
            min={0}
            max={6}
            step={1}
            value={[row.severityFloor ?? 0]}
            onValueChange={(v) => onPatch({ severityFloor: v[0] === 0 ? null : v[0] })}
            className="max-w-sm"
            disabled={readOnly}
          />
          <p className="text-xs text-muted-foreground">Below it, events still form candidates but are not sent to an investigation.</p>
        </div>
      ) : null}

      <div id={index === 0 ? 'source-section-feed-query' : undefined} className="grid gap-4 md:grid-cols-[minmax(0,1fr)_10rem]">
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-query`}>Feed query (optional)</Label>
          <Input
            id={`${ids}-query`}
            value={row.query}
            placeholder='event.outcome:"failure"'
            onChange={(e) => onPatch({ query: e.target.value })}
            className="font-mono text-xs"
            disabled={readOnly}
          />
          <p className="text-xs text-muted-foreground">A query_string filter for this feed only. It is never sent to the AI.</p>
        </div>
        <div className="space-y-1.5" id={index === 0 ? 'source-section-poll-schedule' : undefined}>
          <Label htmlFor={`${ids}-sched`}>Poll schedule</Label>
          <div className="relative">
            <Input
              id={`${ids}-sched`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Inherit"
              aria-describedby={`${ids}-sched-unit`}
              value={row.pollInterval == null ? '' : String(row.pollInterval)}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D+/g, '');
                onPatch({ pollInterval: digits === '' ? null : Math.max(1, Number(digits)) });
              }}
              className="pr-7 tabular-nums"
              disabled={readOnly}
            />
            <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground" aria-hidden="true">
              s
            </span>
          </div>
          <p id={`${ids}-sched-unit`} className="text-xs text-muted-foreground">
            Seconds. Blank uses the source interval.
          </p>
        </div>
      </div>

      <details className="rounded-md border border-border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-foreground">Feed field mapping</summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Overrides for this feed only. Blank uses the source&apos;s Field mapping.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {FEED_MAPPING_DEFS.map((def) => (
            <div key={def.key} className="space-y-1">
              <Label htmlFor={`${ids}-fm-${def.key}`} className="text-xs">
                {def.label}
              </Label>
              <Input
                id={`${ids}-fm-${def.key}`}
                className="h-8 font-mono text-xs"
                placeholder={def.placeholder}
                value={row.fieldMapping[def.key] || ''}
                onChange={(e) => onPatch({ fieldMapping: { ...row.fieldMapping, [def.key]: e.target.value } })}
                disabled={readOnly}
              />
            </div>
          ))}
        </div>
      </details>
    </li>
  );
}

export function FeedsSection({ draft, onChange, showValidation, routingMode, routingFloor, onCheckPattern, readOnly, bare }: FeedsSectionProps) {
  const eventsHelp = eventsRoleHelp(routingMode, routingFloor);
  const rows = draft.feeds;
  const setRows = (feeds: FeedRow[]) => onChange({ ...draft, feeds });
  const patchRow = (i: number, patch: Partial<FeedRow>) =>
    setRows(
      rows.map((r, idx) => {
        if (idx !== i) return r;
        const next = { ...r, ...patch };
        if ('pattern' in patch && (!r.id || r.id === slugPattern(r.pattern))) next.id = slugPattern(next.pattern);
        return next;
      }),
    );
  const moveRow = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const next = rows.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  };
  const ids = React.useId();

  const body = rows.length ? (
    <>
      <ul className="space-y-3">
        {rows.map((row, i) => (
          <FeedCard
            key={row.uid}
            row={row}
            index={i}
            count={rows.length}
            onPatch={(patch) => patchRow(i, patch)}
            onRemove={() => setRows(rows.filter((_, idx) => idx !== i))}
            onMove={(dir) => moveRow(i, dir)}
            invalidRole={showValidation && row.enabled && Boolean(row.pattern.trim()) && row.role == null}
            eventsHelp={eventsHelp}
            onCheckPattern={onCheckPattern}
            readOnly={readOnly}
          />
        ))}
      </ul>
      {!readOnly ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, emptyFeed(draft.pattern.trim())])}>
          <Plus className="size-4" aria-hidden /> Add feed
        </Button>
      ) : null}
    </>
  ) : (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-semibold text-foreground">All data (no feeds configured)</p>
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-pattern`}>Index pattern</Label>
        <Input
          id={`${ids}-pattern`}
          className="font-mono text-sm"
          value={draft.pattern}
          placeholder="logs-*"
          onChange={(e) => onChange({ ...draft, pattern: e.target.value })}
          aria-invalid={(showValidation && !draft.pattern.trim()) || undefined}
          disabled={readOnly}
        />
        <p className="text-xs text-muted-foreground">
          Without feeds every cluster is triaged the same way. Split the source into an Alerts feed and an Events feed to treat events differently.
        </p>
        {showValidation && !draft.pattern.trim() ? (
          <p className="text-xs text-critical-text">Enter the index pattern this source reads.</p>
        ) : null}
      </div>
      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(splitIntoFeeds(draft))}>
            <Split className="size-4" aria-hidden /> Split into feeds
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onChange({ ...draft, feeds: [emptyFeed(draft.pattern.trim())] })}
          >
            <Plus className="size-4" aria-hidden /> Add one feed
          </Button>
        </div>
      ) : null}
    </div>
  );

  if (bare) return <div className="space-y-3">{body}</div>;
  return (
    <SectionShell id="feeds" title="Feeds" description={`Each feed is a pattern this source reads, with a role: ${FEEDS_INTRO}.`}>
      {body}
    </SectionShell>
  );
}

export default FeedsSection;
