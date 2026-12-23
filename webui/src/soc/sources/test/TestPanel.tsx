/**
 * Round 19 SRC (sources SPEC 5.3): the Test panel. A sticky summary bar (the overall word
 * and sentence, counts, who tested and when with the zone, the stale line; Run test, Copy
 * report, Options; while running "Testing, N s" and Stop), then the check groups as `h3`
 * sections whose rows hold a reserved height: "Waiting" before a run, "Checking" while
 * their group runs, filled as the group lands (a 120 ms fade, none with reduced motion).
 *
 * The first failure of a run scrolls into view and opens, unless the person scrolled since
 * the run started; focus never moves. A polite live region says the first failure and the
 * end. Options re-run only what they affect. Everything the server said is plain text (#9).
 * A lazy chunk: only the source page and the Add flow import it.
 */
import * as React from 'react';
import { Copy, Play, Settings2, Square } from 'lucide-react';
import { toast } from 'sonner';

import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import type {
  SourceTestCheck,
  SourceTestFix,
  SourceTestGroup,
  SourceTestOptions,
  SourceTestReport,
} from '@/lib/types-sources';
import { ExplainTrigger } from '@/design-system/explain';
import { useTimeFormat } from '@/soc/appearance';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Switch } from '@/ui/switch';

import { explainLastTest } from '../explain';
import { overallSentence } from '../status';
import { CheckRow, StatusGlyph, type RowPhase } from './CheckRow';
import { buildReportMarkdown, STATUS_WORD } from './copyReport';
import {
  GROUP_CHECKS,
  GROUP_TITLES,
  PULL_GROUPS,
  PUSH_GROUPS,
  runCounts,
  runOverall,
  useSourceTestRun,
  type TestRunState,
  type TestTarget,
  type UseSourceTestRun,
} from './useSourceTestRun';

const COUNT_ORDER: { key: string; one: string; many: string }[] = [
  { key: 'pass', one: 'passed', many: 'passed' },
  { key: 'warn', one: 'warning', many: 'warnings' },
  { key: 'fail', one: 'failed', many: 'failed' },
  { key: 'not_permitted', one: 'not permitted', many: 'not permitted' },
  { key: 'skipped', one: 'skipped', many: 'skipped' },
  { key: 'info', one: 'info', many: 'info' },
];

const RECEIVER_ROWS: Record<'http' | 'listener' | 'consumer', string[]> = {
  http: ['R1', 'R2', 'R3', 'R6'],
  listener: ['R4', 'R6'],
  consumer: ['R5', 'R6'],
};

export type ReceiverKind = keyof typeof RECEIVER_ROWS;

/** Which receiver checks a push connector runs (sources SPEC 4.5). */
export function receiverKindOf(sourceType: string): ReceiverKind {
  if (sourceType === 'webhook' || sourceType === 'hec') return 'http';
  if (sourceType === 'syslog') return 'listener';
  return 'consumer';
}

export interface TestPanelHandle {
  run: () => void;
  controller: UseSourceTestRun;
}

export interface TestPanelProps {
  target: TestTarget | null;
  /** The source's name and connector, for the copied report. */
  name: string;
  typeLabel: string;
  sourceType: string;
  canManage: boolean;
  /** The last stored test (a saved source), shown until this page session runs one. */
  stored?: SourceTestReport | null;
  /** The configuration changed since the stored test. */
  storedStale?: boolean;
  /** Feeds to offer under Options (a pull source). */
  feeds?: { id: string; label: string }[];
  /** Run every group on mount (the Add flow's Test step, a new source). */
  autoRun?: boolean;
  /** The Add flow's compact form (no Options, no Copy report). */
  compact?: boolean;
  /**
   * Round 21 (FIX-X8): where the summary bar pins. `shell` (the source page) pins it under
   * the Console's top bar; `container` (the default, a sheet) at the top of its own scroll box.
   */
  stickyBelow?: 'shell' | 'container';
  /** Apply a fix to the draft (F5). */
  onFix?: (fix: SourceTestFix) => void;
  onStateChange?: (state: TestRunState) => void;
  /** Called when a run's report was stored (reload the stored report and the list). */
  onStored?: () => void;
  /** A session the page owns (its Fields tab reads the same run). */
  session?: TestSession;
  /** The level of the group headings (2 on the source page, 3 or 4 inside a step). */
  headingLevel?: 2 | 3 | 4;
  /** Hide Run test (a flow whose footer runs it). */
  hideRun?: boolean;
  className?: string;
}

const DEFAULT_OPTIONS: Required<Pick<SourceTestOptions, 'window' | 'sample_size' | 'sample_view' | 'scope_filters'>> & {
  feed_id: string | null;
} = { window: '24h', sample_size: 5, sample_view: 'read', scope_filters: true, feed_id: null };

export type PanelOptions = typeof DEFAULT_OPTIONS;

/** A test session (a run controller and its options), shared by a page's Test and Fields tabs. */
export interface TestSession {
  controller: UseSourceTestRun;
  options: PanelOptions;
  setOptions: (next: PanelOptions) => void;
}

export function useTestSession(target: TestTarget | null): TestSession {
  const [options, setOptions] = React.useState<PanelOptions>(DEFAULT_OPTIONS);
  const controller = useSourceTestRun(target, options);
  return { controller, options, setOptions };
}

function storedAsCheck(c: SourceTestReport['checks'][number]): SourceTestCheck {
  return {
    id: c.id,
    group: c.group,
    title: c.title,
    status: c.status,
    summary: c.summary,
    remediation: c.remediation,
    evidence: {},
    calls: [],
    fixes: [],
    duration_ms: c.duration_ms,
  };
}

/** The reading of a stored report with checks re-run over it (the stored report's rule). */
export function mergedOverall(checks: SourceTestCheck[], complete: boolean): 'ready' | 'warnings' | 'problems' | 'incomplete' {
  if (checks.some((c) => c.status === 'fail')) return 'problems';
  if (!complete) return 'incomplete';
  if (checks.some((c) => c.status === 'warn')) return 'warnings';
  return 'ready';
}

/** A check's title by id ("Entity coverage" for C12), never the bare id (SRC-X17). */
function checkTitle(id: string, stored: SourceTestReport | null | undefined): string {
  const fromStore = stored?.checks.find((c) => c.id === id)?.title;
  if (fromStore) return fromStore;
  for (const defs of Object.values(GROUP_CHECKS)) {
    const hit = defs.find((d) => d.id === id);
    if (hit) return hit.title;
  }
  return 'A check';
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const TestPanel = React.forwardRef<TestPanelHandle, TestPanelProps>(function TestPanel(
  {
    target,
    name,
    typeLabel,
    sourceType,
    canManage,
    stored,
    storedStale,
    feeds,
    autoRun,
    compact,
    stickyBelow = 'container',
    onFix,
    onStateChange,
    onStored,
    session,
    headingLevel = 2,
    hideRun,
    className,
  },
  ref,
) {
  const t = useTimeFormat();
  const own = useTestSession(session ? null : target);
  const { controller, options, setOptions } = session ?? own;
  const pendingOptions = React.useRef<PanelOptions>(DEFAULT_OPTIONS);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  const { state } = controller;
  const push = target?.push ?? false;
  const groups = push ? PUSH_GROUPS : PULL_GROUPS;
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const [announcement, setAnnouncement] = React.useState('');
  const rowRefs = React.useRef(new Map<string, HTMLLIElement>());
  const scrolledSinceRun = React.useRef(false);
  const announcedFail = React.useRef<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  // Round 21 (FIX-X8): the pinned summary bar is measured, not assumed (it wraps to about
  // 210 px on a phone), and every row and control in it keeps that much scroll margin, so a
  // row focused or scrolled into view lands below the bar instead of under it (WCAG 2.4.11).
  const barRef = React.useRef<HTMLDivElement | null>(null);
  const [barHeight, setBarHeight] = React.useState(0);
  React.useEffect(() => {
    const bar = barRef.current;
    if (compact || !bar) return undefined;
    const publish = () => setBarHeight(Math.ceil(bar.getBoundingClientRect().height));
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(bar);
    return () => observer?.disconnect();
  }, [compact]);
  const rowMargin = compact
    ? undefined
    : stickyBelow === 'shell'
      ? `calc(var(--header-h) + ${barHeight}px + 0.5rem)`
      : `calc(${barHeight}px + 0.5rem)`;

  React.useImperativeHandle(ref, () => ({ run: () => void controller.run(), controller }), [controller]);

  React.useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  const storedOnce = React.useRef(false);
  React.useEffect(() => {
    if (state.stored && !storedOnce.current && state.status !== 'running') {
      storedOnce.current = true;
      onStored?.();
    }
    if (state.status === 'running') storedOnce.current = false;
  }, [state.stored, state.status, onStored]);

  // Run by itself once (the Add flow's Test step), and again when a remount dropped that
  // run in flight (the controller's epoch moves on then; SRC-X4).
  const autoRanEpoch = React.useRef(-1);
  React.useEffect(() => {
    if (autoRun && target && autoRanEpoch.current !== state.epoch) {
      autoRanEpoch.current = state.epoch;
      void controller.run();
    }
  }, [autoRun, target, controller, state.epoch]);

  // The elapsed seconds while running.
  React.useEffect(() => {
    if (state.status !== 'running') return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [state.status]);

  // "Unless the person scrolled since the run started."
  React.useEffect(() => {
    if (state.status !== 'running') return undefined;
    scrolledSinceRun.current = false;
    const mark = () => {
      scrolledSinceRun.current = true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) mark();
    };
    window.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('touchmove', mark, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', mark);
      window.removeEventListener('touchmove', mark);
      window.removeEventListener('keydown', onKey);
    };
  }, [state.status, state.runId]);

  // The first failure: open it, scroll it into view (instant with reduced motion), say it.
  React.useEffect(() => {
    const id = state.firstFailId;
    if (!id || announcedFail.current === id) return;
    announcedFail.current = id;
    const check = state.checks[id];
    setOpen((prev) => new Set(prev).add(id));
    if (check) setAnnouncement(`${check.title} failed: ${check.summary}`);
    if (!scrolledSinceRun.current) {
      window.requestAnimationFrame(() => {
        rowRefs.current.get(id)?.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      });
    }
  }, [state.firstFailId, state.checks]);

  // The end of a run.
  const lastStatus = React.useRef(state.status);
  React.useEffect(() => {
    if (lastStatus.current === 'running' && state.status === 'done') {
      const c = runCounts(state.checks);
      const fail = state.firstFailId ? state.checks[state.firstFailId] : null;
      // One polite region: the first failure stays in the closing sentence, so a run that
      // fails and ends in one step still says both.
      setAnnouncement(
        `${fail ? `${fail.title} failed: ${fail.summary} ` : ''}Test finished: ${c.pass} passed, ${c.warn} ${
          c.warn === 1 ? 'warning' : 'warnings'
        }, ${c.fail} failed.`,
      );
    }
    if (state.status === 'running' && lastStatus.current !== 'running') announcedFail.current = null;
    lastStatus.current = state.status;
  }, [state.status, state.checks, state.firstFailId]);

  const sessionRan = state.status !== 'idle';
  const storedChecks = React.useMemo(() => {
    const map: Record<string, SourceTestCheck> = {};
    for (const c of stored?.checks ?? []) map[c.id] = storedAsCheck(c);
    return map;
  }, [stored]);
  // A check re-run from the stored report is laid over it (SRC-X2): the other rows keep
  // their stored results, and the reading and the counts are those of the merged set.
  const overlaid = !sessionRan && Object.keys(state.checks).length > 0;
  const checks = sessionRan ? state.checks : overlaid ? { ...storedChecks, ...state.checks } : storedChecks;

  const overall = sessionRan
    ? state.status === 'running'
      ? null
      : state.status === 'stopped'
        ? null
        : runOverall(state, push)
    : overlaid
      ? mergedOverall(Object.values(checks), stored?.complete ?? false)
      : stored?.overall ?? null;
  const counts = sessionRan || overlaid ? runCounts(checks) : (stored?.counts as Record<string, number> | undefined) ?? {};
  const reading = overall ? overallSentence(overall, counts) : null;

  const receiverRows = RECEIVER_ROWS[receiverKindOf(sourceType)];

  function rowsFor(group: SourceTestGroup): { id: string; title: string }[] {
    const defs = group === 'receiver' ? GROUP_CHECKS.receiver.filter((d) => receiverRows.includes(d.id)) : GROUP_CHECKS[group];
    const gs = state.groups[group];
    if (sessionRan && gs?.phase === 'done' && gs.result) {
      // Once the group landed, its rows are what it answered (in the server's order).
      return gs.result.checks.map((c) => ({ id: c.id, title: c.title }));
    }
    if (!sessionRan && stored) {
      const fromStore = stored.checks.filter((c) => c.group === group).map((c) => ({ id: c.id, title: c.title }));
      if (fromStore.length) return fromStore;
    }
    return defs;
  }

  function phaseFor(group: SourceTestGroup, id: string): RowPhase {
    if (!sessionRan) return checks[id] ? 'done' : 'waiting';
    const gs = state.groups[group];
    if (!gs) return checks[id] ? 'done' : 'not_run';
    if (gs.phase === 'running') return state.checks[id] && state.rerunning.includes(id) ? 'done' : 'checking';
    if (gs.phase === 'waiting') return 'waiting';
    if (gs.phase === 'done') return state.checks[id] ? 'done' : 'not_run';
    return 'not_run';
  }

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const copy = React.useCallback(async (textValue: string, what: string) => {
    const ok = await copyText(textValue);
    if (ok) toast.success(what);
    else toast.error('Could not copy. Select the text and copy it instead.');
  }, []);

  const copyReport = () => {
    const at = sessionRan ? state.finishedAt ?? state.startedAt : stored?.finished_at ?? null;
    const markdown = buildReportMarkdown({
      name,
      type: typeLabel,
      endpoint: (sessionRan ? state.last?.endpoint : stored?.endpoint) ?? null,
      at,
      zone: t.zone,
      overall: reading?.sentence ?? (state.status === 'stopped' ? 'Stopped by you.' : 'Not finished'),
      groups: groups.map((g) => ({
        title: GROUP_TITLES[g],
        checks: rowsFor(g)
          .map((r) => checks[r.id])
          .filter((c): c is SourceTestCheck => Boolean(c)),
      })),
    });
    void copy(markdown, 'Report copied');
  };

  const applyOptions = (next: PanelOptions) => {
    const prev = options;
    setOptions(next);
    if (!sessionRan || state.status === 'running') return;
    const affected: SourceTestGroup[] = [];
    if (next.window !== prev.window) affected.push('data');
    if (next.feed_id !== prev.feed_id) affected.push('data', 'preview');
    const uniq = Array.from(new Set(affected));
    // The new options reach the requests below through the controller's ref on the next render.
    window.setTimeout(() => {
      if (uniq.length) void controller.rerunGroups(uniq.filter((g) => !push && groups.includes(g)));
      else {
        if (next.sample_size !== prev.sample_size) void controller.rerunCheck('data', 'C18');
        if (next.scope_filters !== prev.scope_filters) void controller.rerunCheck('preview', 'C16');
      }
    }, 0);
  };

  const [sampleView, setSampleView] = React.useState<'read' | 'excluded'>('read');
  const onSampleView = (view: 'read' | 'excluded') => {
    setSampleView(view);
    void controller.rerunCheck('data', 'C18', { sample_view: view });
  };

  const running = state.status === 'running';
  const elapsed = running && state.startedAt ? Math.max(0, Math.round((now - state.startedAt) / 1000)) : null;
  const tookS =
    sessionRan && state.startedAt && state.finishedAt ? Math.max(0, (state.finishedAt - state.startedAt) / 1000) : stored
      ? Math.max(0, (Date.parse(stored.finished_at) - Date.parse(stored.started_at)) / 1000)
      : null;
  const testedAt = sessionRan ? (state.finishedAt ? state.finishedAt : null) : stored?.finished_at ?? null;
  const testedBy = sessionRan ? 'you' : stored?.actor ?? null;

  const showStale = !sessionRan && Boolean(stored) && storedStale;
  const GroupHeading = (`h${headingLevel}` as 'h2' | 'h3' | 'h4');
  const noTest = !sessionRan && !stored;

  return (
    <section
      className={cn(
        'rounded-lg border border-border bg-card',
        !compact && '[&_li]:scroll-mt-[var(--test-row-margin)] [&_li_*]:scroll-mt-[var(--test-row-margin)]',
        className,
      )}
      style={rowMargin ? ({ '--test-row-margin': rowMargin } as React.CSSProperties) : undefined}
      aria-label="Test"
    >
      <div
        ref={barRef}
        className={cn(
          'flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2.5',
          !compact &&
            cn(
              'sticky z-10 rounded-t-lg bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85',
              stickyBelow === 'shell' ? 'top-[var(--header-h)]' : 'top-0',
            ),
        )}
        data-testid="test-summary"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            {running ? (
              <span>Testing, {elapsed ?? 0} s</span>
            ) : state.status === 'stopped' ? (
              <span>Stopped by you.</span>
            ) : reading && overall ? (
              <ExplainTrigger explanation={explainLastTest(reading.word, counts)}>
                <span className="inline-flex items-center gap-1.5">
                  <StatusGlyph status={overall === 'ready' ? 'pass' : overall === 'warnings' ? 'warn' : overall === 'problems' ? 'fail' : 'skipped'} />
                  {reading.sentence}
                </span>
              </ExplainTrigger>
            ) : noTest ? (
              <span>This source has not been tested yet.</span>
            ) : (
              <span>Not finished</span>
            )}
            {!running && (sessionRan || stored)
              ? COUNT_ORDER.filter((c) => (counts[c.key] ?? 0) > 0).map((c) => (
                  <Badge key={c.key} size="sm" variant="secondary" className="font-normal tabular-nums">
                    {counts[c.key]} {counts[c.key] === 1 ? c.one : c.many}
                  </Badge>
                ))
              : null}
          </div>
          {testedAt ? (
            <p className="text-xs text-muted-foreground">
              Tested {t.dayTime(testedAt)}
              {testedBy ? ` by ${testedBy}` : ''}
              {tookS != null ? `, took ${tookS.toFixed(1)} s` : ''}
              {stored?.last_rerun && !sessionRan
                ? `. ${checkTitle(stored.last_rerun.check, stored)} re-run ${t.dayTime(stored.last_rerun.at)}.`
                : ''}
            </p>
          ) : null}
          {showStale ? <p className="text-xs text-warning-text">The configuration changed since this test.</p> : null}
          {state.error ? (
            <p className="text-xs text-critical-text" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.last && state.last.feeds_more > 0 ? (
            <p className="text-xs text-muted-foreground">
              Only the first {state.last.feeds_tested.length} feeds were tested. Choose a feed in Options to test another.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Round 21 (FIX-X9): Stop and Run take one width, so the row never rewraps when a
              run starts or ends (a phone-width bar moved every row below it). */}
          {running ? (
            <Button type="button" size="sm" variant="outline" onClick={controller.stop} className="min-w-[6.75rem]">
              <Square className="size-3.5" aria-hidden />
              Stop
            </Button>
          ) : canManage && !hideRun ? (
            <Button type="button" size="sm" onClick={() => void controller.run()} disabled={!target} className="min-w-[6.75rem]">
              <Play className="size-3.5" aria-hidden />
              {sessionRan || stored ? 'Run again' : 'Run test'}
            </Button>
          ) : null}
          {!compact && (sessionRan || stored) ? (
            <Button type="button" size="sm" variant="outline" onClick={copyReport} disabled={running}>
              <Copy className="size-3.5" aria-hidden />
              Copy report
            </Button>
          ) : null}
          {!compact && !push && canManage ? (
            <Popover
              open={optionsOpen}
              onOpenChange={(o) => {
                setOptionsOpen(o);
                if (o) pendingOptions.current = options;
                else applyOptions(pendingOptions.current);
              }}
            >
              <PopoverTrigger asChild>
                <Button type="button" size="sm" variant="outline">
                  <Settings2 className="size-3.5" aria-hidden />
                  Options
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" aria-label="Test options" className="w-72 space-y-3">
                <OptionsForm
                  initial={options}
                  feeds={feeds ?? []}
                  onChange={(next) => {
                    pendingOptions.current = next;
                  }}
                />
              </PopoverContent>
            </Popover>
          ) : null}
        </div>
      </div>

      {groups.map((group) => {
        const gs = state.groups[group];
        const rows = rowsFor(group);
        const headingId = `test-group-${group}`;
        return (
          <div key={group} className="border-b border-border/70 last:border-b-0" aria-labelledby={headingId} role="group">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 pb-1 pt-3">
              <GroupHeading id={headingId} className="text-sm font-semibold text-foreground">
                {GROUP_TITLES[group]}
              </GroupHeading>
              {gs?.note ? <p className="text-xs text-muted-foreground">{gs.note}</p> : null}
            </div>
            <ul className="pb-1">
              {rows.map((row) => {
                const phase = phaseFor(group, row.id);
                const check = checks[row.id] ?? null;
                return (
                  <CheckRow
                    key={row.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    id={row.id}
                    title={row.title}
                    phase={phase}
                    check={phase === 'done' ? check : null}
                    stored={!sessionRan && !state.checks[row.id]}
                    open={open.has(row.id)}
                    onToggle={() => toggle(row.id)}
                    onRerun={canManage && target && phase === 'done' ? () => void controller.rerunCheck(group, row.id) : undefined}
                    rerunning={state.rerunning.includes(row.id)}
                    onFix={onFix}
                    sampleProps={row.id === 'C18' ? { view: sampleView, onView: onSampleView } : undefined}
                    feeds={feeds}
                    notRunNote={gs?.note ? null : phase === 'not_run' && sessionRan ? 'This check did not run.' : null}
                    compact={compact}
                  />
                );
              })}
            </ul>
          </div>
        );
      })}

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
});

function OptionsForm({
  initial,
  feeds,
  onChange,
}: {
  initial: PanelOptions;
  feeds: { id: string; label: string }[];
  onChange: (next: PanelOptions) => void;
}) {
  const [value, setValue] = React.useState(initial);
  const ids = React.useId();
  const set = <K extends keyof PanelOptions>(key: K, v: PanelOptions[K]) => {
    const next = { ...value, [key]: v };
    setValue(next);
    onChange(next);
  };
  return (
    <>
      <p className="text-sm font-medium text-foreground">Test options</p>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-window`}>Window</Label>
        <Select value={value.window} onValueChange={(v) => set('window', v as PanelOptions['window'])}>
          <SelectTrigger id={`${ids}-window`} className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="15m">15 minutes</SelectItem>
            <SelectItem value="1h">1 hour</SelectItem>
            <SelectItem value="24h">24 hours</SelectItem>
            <SelectItem value="7d">7 days</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-size`}>Sample size</Label>
        <Select value={String(value.sample_size)} onValueChange={(v) => set('sample_size', Number(v) as PanelOptions['sample_size'])}>
          <SelectTrigger id={`${ids}-size`} className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="5">5</SelectItem>
            <SelectItem value="20">20</SelectItem>
            <SelectItem value="50">50</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`${ids}-scope`}>Include scope filters</Label>
        <Switch id={`${ids}-scope`} checked={value.scope_filters} onCheckedChange={(c) => set('scope_filters', c)} />
      </div>
      {feeds.length > 1 ? (
        <div className="space-y-1">
          <Label htmlFor={`${ids}-feed`}>Feed</Label>
          <Select
            value={value.feed_id === '' ? '__unfed__' : value.feed_id ?? '__all__'}
            onValueChange={(v) => set('feed_id', v === '__all__' ? null : v === '__unfed__' ? '' : v)}
          >
            <SelectTrigger id={`${ids}-feed`} className="h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">The first 5 feeds</SelectItem>
              {feeds.map((f) => (
                <SelectItem key={f.id || '__unfed__'} value={f.id || '__unfed__'}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">Changes apply when this closes and re-run only what they affect.</p>
    </>
  );
}

export { STATUS_WORD };
export default TestPanel;
