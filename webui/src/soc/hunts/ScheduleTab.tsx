/**
 * The Schedule tab (Round 20, HUNT SPEC 6.2): the daily event review's plan, in six sections.
 *
 * - When: the time (refusing a time earlier than the ingestion delay after midnight), the zone
 *   (IANA names; when the plan says UTC and the browser is elsewhere, "Your browser is in
 *   {zone}. Use it?"), the days, and the next run with the day it reviews.
 * - What it reads: the sources (each with its readiness), the methods (slots 1 to 4, the
 *   library count 0 to 2, lead triage, off by default), the watchlist (200 at most).
 * - Limits: reads, minutes, sample size, history days, read deadline, manual runs; the spend
 *   limits only when the answer carries them (`cost:view`).
 * - Expected reads: the reads per method and per source of the draft, live from `POST
 *   /plan/preview` (400 ms after the last change), with the over-cap sentence in place.
 * - Library: the six hunts with ATT&CK, their grammar, readiness per source and ES|QL (Copy).
 * - Owner and history: the owner, when it was turned on, the last 30 fire dates as a strip of
 *   marks (a list for screen readers), and the days the day filter leaves out.
 *
 * Save sends the changed sections with the plan revision it read (`409 hunt_revision_conflict`
 * says "Someone changed the daily event review a moment ago." with Reload). A zone change while
 * the review is on can leave hours unreviewed: the warning reads the newest
 * `hunt.schedule_changed` audit row (HUNT2-R5) for a viewer who may read the audit log.
 */
import * as React from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { listAuditPage } from "@/lib/api-audit";
import {
  getHuntLibrary,
  huntErrorCode,
  previewHuntPlan,
  saveHuntPlan,
  type HuntPlanPatch,
} from "@/lib/api-hunts";
import { cn } from "@/lib/cn";
import { fmtNumber } from "@/lib/format";
import { isKnownZone, knownZones } from "@/lib/hunt-zone";
import { localZoneName } from "@/lib/time";
import type { SourceInstance } from "@/lib/types";
import type {
  HuntDayRecord,
  HuntLibraryEntry,
  HuntPlanReads,
  HuntScheduleState,
  HuntSourceReadiness,
  HuntingConfig,
  HuntingWatchEntry,
} from "@/lib/types-hunts";
import { Callout, Panel } from "@/design-system";
import { ExplainTrigger } from "@/design-system/explain";
import { useTimeFormat } from "@/soc/appearance";
import { NumberField } from "@/soc/components/NumberField";
import { SegmentedControl } from "@/soc/components/SegmentedControl";
import { TimeText } from "@/soc/components/TimeText";
import { usePermission } from "@/soc/pages/PageAccess";
import { useNavigateOptional } from "@/soc/router";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/select";
import { Switch } from "@/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/ui/tooltip";

import { explainPlanReads } from "./explain";
import { useHuntGrants } from "./grants";
import { CopyButton, Mark, ReasonButton, writeErrorText } from "./parts";
import {
  METHOD_WORDS,
  REVISION_CONFLICT,
  joinWords,
  missedSentence,
  nextRunLong,
  plural,
  reviewDay,
  scheduleZone,
  weekdayDay,
} from "./text";
import { LoadingState } from '@/design-system/loading';

/** Why the bar's Turn on waits: turning the review on uses the saved plan. */
export const SAVE_PLAN_FIRST = "Save the plan first.";

const DAYS: readonly { key: string; label: string; name: string }[] = [
  { key: "mon", label: "Mon", name: "Monday" },
  { key: "tue", label: "Tue", name: "Tuesday" },
  { key: "wed", label: "Wed", name: "Wednesday" },
  { key: "thu", label: "Thu", name: "Thursday" },
  { key: "fri", label: "Fri", name: "Friday" },
  { key: "sat", label: "Sat", name: "Saturday" },
  { key: "sun", label: "Sun", name: "Sunday" },
];
/**
 * A day toggle: pressed is the strong state (the primary edge, its tint, full-contrast text and
 * a check glyph, so it is never colour alone, as the audit log's toggles); a day the review
 * skips is a quiet outline. In forced colours an outline marks the pressed day.
 */
export const DAY_TOGGLE =
  "inline-flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-medium focus-visible:outline-none " +
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed " +
  "forced-colors:aria-pressed:outline forced-colors:aria-pressed:outline-2 forced-colors:aria-pressed:outline-offset-1";
export const DAY_ON = "border-primary bg-primary/10 text-foreground";
export const DAY_OFF = "border-input bg-card text-muted-foreground hover:bg-muted";
const WATCH_KINDS: HuntingWatchEntry["kind"][] = [
  "ip",
  "user",
  "host",
  "domain",
  "hash",
  "url",
];
const WATCH_MAX = 200;
/** The lead triage spend bounds, as `HuntingSpend` in `config.py` accepts them (a 422 beyond). */
export const SPEND_BOUNDS = {
  per_run_usd: { min: 0, max: 5 },
  daily_usd: { min: 0, max: 20 },
  budget_headroom: { min: 0.1, max: 0.9 },
} as const;
const SOURCES_MAX = 8;

/** A time earlier than the ingestion delay after midnight is refused (HUNT SPEC 4.1, 4.6). */
export function timeProblem(time: string, delayMinutes: number): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59)
    return `${time || "This"} is not a time of day.`;
  if (Number(m[1]) * 60 + Number(m[2]) < delayMinutes) {
    return `${time} is earlier than the ${delayMinutes} minute ingestion delay after midnight.`;
  }
  return null;
}

/** The sections of the draft that differ from the saved plan (the PUT body). */
export function planDiff(
  saved: HuntingConfig,
  draft: HuntingConfig,
): HuntPlanPatch {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(draft)) {
    if (key === "plan_revision") continue;
    if (
      JSON.stringify(value) !==
      JSON.stringify((saved as Record<string, unknown>)[key])
    )
      out[key] = value;
  }
  return out as HuntPlanPatch;
}

export interface ScheduleTabProps {
  schedule: HuntScheduleState;
  demo: boolean;
  onSaved: (next: HuntScheduleState) => void;
  onReload: () => void;
  onTurnOn: () => void;
  onTurnOff: () => void;
  onRunNow: () => void;
  busy: boolean;
  /** Why Turn on is unavailable although the viewer manages the review (`grants.ts`). */
  turnOnBlocked?: string | null;
}

export function ScheduleTab({
  schedule,
  demo,
  onSaved,
  onReload,
  onTurnOn,
  onTurnOff,
  onRunNow,
  busy,
  turnOnBlocked = null,
}: ScheduleTabProps) {
  // The grants with the server's role floors while role-based access is off (`grants.ts`).
  const grants = useHuntGrants();
  const canManage = grants.manage && !demo;
  const saved = React.useMemo(() => schedule.plan ?? {}, [schedule.plan]);
  const [draft, setDraft] = React.useState<HuntingConfig>(saved);
  const seenRevision = React.useRef(schedule.plan_revision);
  React.useEffect(() => {
    if (schedule.plan_revision !== seenRevision.current) {
      seenRevision.current = schedule.plan_revision;
      setDraft(schedule.plan ?? {});
    }
  }, [schedule.plan_revision, schedule.plan]);
  const diff = React.useMemo(() => planDiff(saved, draft), [saved, draft]);
  const dirty = Object.keys(diff).length > 0;
  const [saving, setSaving] = React.useState(false);
  const [conflict, setConflict] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  // Expected reads of the draft, 400 ms after the last change. Demo mode answers with the
  // deployment's real plan, so its own plan's figures (on the schedule) are shown instead.
  const [preview, setPreview] = React.useState<{
    reads: HuntPlanReads;
    readiness: HuntSourceReadiness[];
  } | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const diffKey = JSON.stringify(diff);
  React.useEffect(() => {
    if (demo) return undefined;
    const controller = new AbortController();
    const id = setTimeout(() => {
      previewHuntPlan(
        JSON.parse(diffKey) as HuntPlanPatch,
        controller.signal,
      ).then(
        (p) => {
          if (controller.signal.aborted) return;
          setPreview({ reads: p.plan_reads, readiness: p.readiness ?? [] });
          setPreviewError(null);
        },
        (e: unknown) => {
          if (!controller.signal.aborted)
            setPreviewError(
              writeErrorText(e, "The expected reads could not be worked out."),
            );
        },
      );
    }, 400);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [diffKey, demo]);

  const patch = <K extends keyof HuntingConfig>(
    key: K,
    value: HuntingConfig[K],
  ) => setDraft((d) => ({ ...d, [key]: value }));
  const delay = draft.schedule?.ingestion_delay_minutes ?? 15;
  const time = draft.schedule?.local_time ?? "06:00";
  const timeError = timeProblem(time, delay);

  const save = async () => {
    if (timeError) return;
    setSaving(true);
    setSaveError(null);
    setConflict(false);
    try {
      const next = await saveHuntPlan(diff, schedule.plan_revision ?? 0);
      onSaved(next);
      seenRevision.current = next.plan_revision;
      setDraft(next.plan ?? {});
      toast.success("The daily event review was saved.");
    } catch (e) {
      if (huntErrorCode(e) === "hunt_revision_conflict") setConflict(true);
      else setSaveError(writeErrorText(e, "The plan could not be saved."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="hunt-schedule">
      <ZoneChangeWarning
        revision={schedule.plan_revision ?? 0}
        zone={schedule.zone ?? ""}
        active={schedule.state === "on" && (grants.manage || grants.run)}
      />
      <When
        schedule={schedule}
        draft={draft}
        patch={patch}
        disabled={!canManage}
        timeError={timeError}
      />
      <WhatItReads
        schedule={schedule}
        draft={draft}
        patch={patch}
        disabled={!canManage}
        readiness={preview?.readiness}
        demo={demo}
      />
      <Limits
        schedule={schedule}
        draft={draft}
        patch={patch}
        disabled={!canManage}
      />
      <ExpectedReads
        reads={preview?.reads ?? schedule.plan_reads}
        error={previewError}
        draft={draft}
      />
      <Library names={sourceNames(schedule.readiness)} />
      <OwnerHistory schedule={schedule} />

      {/* The Settings save bar's chrome (Round 21 UIG2): a hairline above and below on the
          page's own background, no radius and no shadow. It holds the review's actions on this
          tab (UIG2-D27): the header leaves them out here, so each shows once. In Demo every
          action is disabled and the page's notice says why, so the bar closes the page instead
          of staying over its end. */}
      <div
        className={cn(
          !demo && "sticky bottom-0 z-20",
          "-mx-1 flex flex-wrap items-center justify-between gap-2 border-y border-border/90 bg-background px-4 py-3",
        )}
        data-testid="hunt-schedule-actions"
      >
        <div className="min-w-0 text-sm">
          {conflict ? (
            <span className="inline-flex flex-wrap items-center gap-2 text-warning-text">
              {REVISION_CONFLICT}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onReload}
              >
                Reload
              </Button>
            </span>
          ) : saveError ? (
            <span role="alert" className="text-critical-text">
              {saveError}
            </span>
          ) : dirty ? (
            <span className="text-muted-foreground">Unsaved changes</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {grants.run && grants.readSources ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={demo || busy || Boolean(schedule.active_run)}
              onClick={onRunNow}
            >
              Run now
            </Button>
          ) : null}
          {grants.manage ? (
            schedule.state === "on" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={demo || busy}
                onClick={onTurnOff}
              >
                Turn off
              </Button>
            ) : (
              <ReasonButton
                variant="outline"
                size="sm"
                disabled={demo || busy}
                reason={demo ? null : (turnOnBlocked ?? (dirty ? SAVE_PLAN_FIRST : null))}
                tipId="hunt-schedule-turn-on-tip"
                onClick={onTurnOn}
                data-testid="hunt-schedule-turn-on"
              >
                {schedule.state === "paused" ? "Turn on again" : "Turn on"}
              </ReasonButton>
            )
          ) : null}
          {grants.manage ? (
            <Button
              type="button"
              size="sm"
              disabled={!canManage || !dirty || saving || Boolean(timeError)}
              onClick={() => void save()}
            >
              {saving ? "Saving" : "Save"}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Source names by id, from the readiness the schedule answer carries. */
function sourceNames(
  readiness: HuntSourceReadiness[] | undefined,
): Record<string, string> {
  return Object.fromEntries(
    (readiness ?? [])
      .filter((r) => r.name)
      .map((r) => [r.source_id, r.name as string]),
  );
}

type Patch = <K extends keyof HuntingConfig>(
  key: K,
  value: HuntingConfig[K],
) => void;

/* --------------------------------------------------------------------- When -- */

function When({
  schedule,
  draft,
  patch,
  disabled,
  timeError,
}: {
  schedule: HuntScheduleState;
  draft: HuntingConfig;
  patch: Patch;
  disabled: boolean;
  timeError: string | null;
}) {
  const s = draft.schedule ?? {};
  const zones = React.useMemo(() => knownZones(), []);
  // An empty plan zone follows the SLA policy's zone, which the schedule names.
  const zone = s.timezone || schedule.zone || "UTC";
  const followsSla = !s.timezone;
  const browser = localZoneName();
  const days = s.days ?? DAYS.map((d) => d.key);
  const setSchedule = (next: Partial<NonNullable<HuntingConfig["schedule"]>>) =>
    patch("schedule", { ...s, ...next });
  const fire = schedule.next_fire;
  return (
    <Panel title="When" data-testid="hunt-schedule-when">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="hunt-time">Time (24 hour, HH:MM)</Label>
          {/* A text field, not a time input: a time input shows the browser's 12 hour
              clock in some locales, while the review, its reports and its notices all
              name the time as HH:MM in its own zone. */}
          <Input
            id="hunt-time"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            placeholder="06:00"
            value={s.local_time ?? "06:00"}
            disabled={disabled}
            onChange={(e) => setSchedule({ local_time: e.target.value })}
            aria-invalid={timeError ? true : undefined}
            aria-describedby={timeError ? "hunt-time-error" : undefined}
            className="w-36"
          />
          {timeError ? (
            <p id="hunt-time-error" className="text-xs text-critical-text">
              {timeError}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hunt-zone">Time zone</Label>
          <Select
            value={zones.includes(zone) ? zone : "UTC"}
            onValueChange={(v) => setSchedule({ timezone: v })}
            disabled={disabled}
          >
            <SelectTrigger id="hunt-zone" className="w-full max-w-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {zones.map((z) => (
                <SelectItem key={z} value={z}>
                  {z}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {followsSla ? (
            <p className="text-xs text-muted-foreground" data-testid="hunt-zone-sla">
              {`The SLA policy's zone, ${zone}, until you choose one here.`}
            </p>
          ) : null}
          {zone === "UTC" &&
          browser !== "UTC" &&
          isKnownZone(browser) &&
          !disabled ? (
            <p
              className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              data-testid="hunt-zone-hint"
            >
              {`Your browser is in ${browser}. Use it?`}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0 text-xs"
                onClick={() => setSchedule({ timezone: browser })}
              >
                Use {browser}
              </Button>
            </p>
          ) : null}
        </div>
      </div>
      <fieldset className="mt-4 space-y-1.5">
        <legend className="text-sm font-medium">Days</legend>
        {disabled ? (
          // A disabled toggle does not show whether it is pressed, so a viewer reads the days.
          <p className="text-sm text-foreground" data-testid="hunt-days-text">
            {days.length === DAYS.length
              ? "Every day"
              : joinWords(
                  DAYS.filter((d) => days.includes(d.key)).map((d) => d.name),
                )}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d) => {
              const on = days.includes(d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-pressed={on}
                  aria-label={d.name}
                  disabled={disabled || (on && days.length === 1)}
                  title={on && days.length === 1 ? "The review runs on at least one day." : undefined}
                  className={cn(DAY_TOGGLE, on ? DAY_ON : DAY_OFF)}
                  data-testid={`hunt-day-${d.key}`}
                  onClick={() =>
                    setSchedule({
                      days: on
                        ? days.filter((x) => x !== d.key)
                        : DAYS.map((x) => x.key).filter(
                            (k) => k === d.key || days.includes(k),
                          ),
                    })
                  }
                >
                  {on ? <Check className="size-3.5 shrink-0" aria-hidden /> : null}
                  {d.label}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>
      {fire ? (
        <p className="mt-3 text-sm text-foreground" data-testid="hunt-next-run">
          {`Next run ${nextRunLong(fire.local, fire.zone)}, reviewing ${weekdayDay(fire.reviewed_date)}.`}
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          {schedule.state === "on"
            ? "No run is due."
            : "The review is off, so no run is due."}
        </p>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------- What it reads -- */

function WhatItReads({
  schedule,
  draft,
  patch,
  disabled,
  readiness,
  demo,
}: {
  schedule: HuntScheduleState;
  draft: HuntingConfig;
  patch: Patch;
  disabled: boolean;
  readiness?: HuntSourceReadiness[];
  demo: boolean;
}) {
  const navigate = useNavigateOptional();
  const can = usePermission();
  const [sources, setSources] = React.useState<SourceInstance[] | null>(null);
  const [allReady, setAllReady] = React.useState<
    Record<string, HuntSourceReadiness>
  >({});
  React.useEffect(() => {
    if (demo) {
      // The Demo's plan reads its own sources; the deployment's list is not the Demo's.
      setSources(
        (schedule.readiness ?? []).map(
          (r) =>
            ({
              id: r.source_id,
              display_name: r.name ?? r.source_id,
            }) as SourceInstance,
        ),
      );
      return undefined;
    }
    if (!can("sources", "read")) {
      setSources([]);
      return undefined;
    }
    let live = true;
    api.listSources().then(
      (res) => {
        if (!live) return;
        const list = res.sources ?? [];
        setSources(list);
        // Each source's readiness, from one preview that reads nothing (at most 8 at once).
        void previewHuntPlan({
          sources: list.slice(0, SOURCES_MAX).map((s) => s.id),
        })
          .then((p) => {
            if (live)
              setAllReady(
                Object.fromEntries(
                  (p.readiness ?? []).map((r) => [r.source_id, r]),
                ),
              );
          })
          .catch(() => undefined);
      },
      () => {
        if (live) setSources([]);
      },
    );
    return () => {
      live = false;
    };
  }, [can, demo, schedule.readiness]);
  const chosen = draft.sources ?? [];
  const ready = {
    ...allReady,
    ...Object.fromEntries(
      (readiness ?? schedule.readiness ?? []).map((r) => [r.source_id, r]),
    ),
  };
  const slots = draft.slots ?? {};
  const setSlots = (next: Partial<NonNullable<HuntingConfig["slots"]>>) =>
    patch("slots", { ...slots, ...next });
  const watch = draft.watchlist ?? [];
  const triageAvailable = schedule.triage_available === true;
  return (
    <Panel title="What it reads" data-testid="hunt-schedule-reads">
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Sources</legend>
          <p className="text-xs text-muted-foreground">
            Elasticsearch sources and push sources that declare an Events feed,
            at most 8.
          </p>
          {sources === null ? (
            <LoadingState layout="inline" label="Loading the sources" />
          ) : !sources.length ? (
            <p className="text-sm text-muted-foreground">
              {can("sources", "read")
                ? "No source is configured."
                : "Choosing sources needs the permission to read sources."}
            </p>
          ) : (
            <ul className="divide-y divide-border/70">
              {sources.map((src) => {
                const r = ready[src.id];
                const on = chosen.includes(src.id);
                const reasons = r?.reasons ?? [];
                const readable = r
                  ? r.ready || reasons.some((x) => /source test/i.test(x))
                  : true;
                return (
                  <li
                    key={src.id}
                    className="flex flex-wrap items-start justify-between gap-2 py-2"
                  >
                    <label className="flex min-w-0 items-start gap-2 text-sm">
                      <Checkbox
                        checked={on}
                        disabled={
                          disabled ||
                          (!on && (!readable || chosen.length >= SOURCES_MAX))
                        }
                        onCheckedChange={(v) =>
                          patch(
                            "sources",
                            v === true
                              ? [...chosen, src.id]
                              : chosen.filter((x) => x !== src.id),
                          )
                        }
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">
                          {src.display_name || src.id}
                        </span>
                        {reasons.map((reason) => (
                          <span
                            key={reason}
                            className="block text-xs text-muted-foreground"
                          >
                            {reason}
                          </span>
                        ))}
                      </span>
                    </label>
                    {r ? (
                      r.ready ? (
                        <Mark tone="success">Ready</Mark>
                      ) : (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto px-0"
                          onClick={() =>
                            navigate("sources", {
                              sourceId: src.id,
                              tab: reasons.some((x) => /feed/i.test(x))
                                ? "feeds"
                                : "test",
                            })
                          }
                        >
                          {reasons.some((x) => /feed/i.test(x))
                            ? "Open its Feeds tab"
                            : "Test this source first"}
                        </Button>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Methods</legend>
          <ul className="divide-y divide-border/70" data-testid="hunt-method-switches">
            {(
              [
                ["indicators", "Indicator sweep"],
                ["first_seen", "First-seen pairs"],
                ["rare", "Rare values"],
                ["random_review", "Random review"],
              ] as const
            ).map(([key, label]) => (
              <li key={key}>
                <label className="flex items-center justify-between gap-2 py-2 text-sm">
                  {label}
                  <Switch
                    checked={slots[key] !== false}
                    disabled={disabled}
                    onCheckedChange={(v) => setSlots({ [key]: v })}
                    aria-label={label}
                  />
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span id="hunt-library-count">Library hunts a run</span>
            <SegmentedControl
              aria-label="Library hunts a run"
              size="sm"
              value={String(slots.library ?? 2)}
              disabled={disabled}
              onValueChange={(v) => setSlots({ library: Number(v) })}
              options={[
                { value: "0", label: "0" },
                { value: "1", label: "1" },
                { value: "2", label: "2" },
              ]}
            />
          </div>
          <label
            className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 py-2 text-sm"
            data-testid="hunt-triage-switch"
          >
            <span className="min-w-0">
              <span className="block">Lead triage by the investigator</span>
              <span className="block text-xs text-muted-foreground">
                {triageAvailable
                  ? `Off by default. The investigator reads the top ${draft.lead_triage_top_k ?? 3} leads and writes a note on each, inside the run's limits and the AI budget.`
                  : "Off by default. Not available in this version."}
              </span>
            </span>
            <Switch
              checked={slots.lead_triage === true}
              disabled={
                disabled || (!triageAvailable && slots.lead_triage !== true)
              }
              onCheckedChange={(v) => setSlots({ lead_triage: v })}
              aria-label="Lead triage by the investigator"
            />
          </label>
        </fieldset>

        <fieldset className="space-y-2" data-testid="hunt-watchlist">
          <legend className="text-sm font-medium">Watchlist</legend>
          <p className="text-xs text-muted-foreground">{`Values the indicator sweep looks for every day (${watch.length} of ${WATCH_MAX}).`}</p>
          {watch.map((w, i) => (
            // Below sm each entry stacks (Kind and Remove on one line, then Value and Note at
            // full width), so a value is never cut to a few characters on a phone.
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-wrap"
              data-testid="hunt-watch-entry"
            >
              <Select
                value={w.kind}
                disabled={disabled}
                onValueChange={(v) =>
                  patch(
                    "watchlist",
                    watch.map((x, j) =>
                      j === i
                        ? { ...x, kind: v as HuntingWatchEntry["kind"] }
                        : x,
                    ),
                  )
                }
              >
                <SelectTrigger
                  className="h-8 w-28 sm:order-none"
                  aria-label={`Kind of watchlist entry ${i + 1}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WATCH_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {k === "ip"
                        ? "Address"
                        : k === "url"
                          ? "URL"
                          : k[0].toUpperCase() + k.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="order-3 col-span-2 h-8 min-w-0 font-mono text-sm sm:order-none sm:flex-1"
                aria-label={`Value of watchlist entry ${i + 1}`}
                value={w.value}
                disabled={disabled}
                maxLength={256}
                onChange={(e) =>
                  patch(
                    "watchlist",
                    watch.map((x, j) =>
                      j === i ? { ...x, value: e.target.value } : x,
                    ),
                  )
                }
              />
              <Input
                className="order-4 col-span-2 h-8 min-w-0 text-sm sm:order-none sm:flex-1"
                aria-label={`Note of watchlist entry ${i + 1}`}
                placeholder="Note"
                value={w.note ?? ""}
                disabled={disabled}
                maxLength={120}
                onChange={(e) =>
                  patch(
                    "watchlist",
                    watch.map((x, j) =>
                      j === i ? { ...x, note: e.target.value } : x,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="order-2 justify-self-end sm:order-none"
                aria-label={`Remove watchlist entry ${i + 1}`}
                disabled={disabled}
                onClick={() =>
                  patch(
                    "watchlist",
                    watch.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            disabled={disabled || watch.length >= WATCH_MAX}
            onClick={() =>
              patch("watchlist", [...watch, { kind: "ip", value: "" }])
            }
          >
            <Plus className="size-4" aria-hidden />
            Add a value
          </Button>
        </fieldset>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------- Limits -- */

function Limits({
  schedule,
  draft,
  patch,
  disabled,
}: {
  schedule: HuntScheduleState;
  draft: HuntingConfig;
  patch: Patch;
  disabled: boolean;
}) {
  const spend = draft.spend;
  const showSpend = !schedule.cost_withheld && spend !== undefined;
  const num = (
    key:
      | "max_reads_per_run"
      | "max_minutes_per_run"
      | "sample_size"
      | "history_days"
      | "read_deadline_seconds"
      | "max_manual_runs_per_day",
    label: string,
    min: number,
    max: number,
    unit?: string,
  ) => (
    <NumberField
      label={label}
      value={draft[key]}
      min={min}
      max={max}
      unit={unit}
      disabled={disabled}
      onChange={(v) => patch(key, v)}
    />
  );
  return (
    <Panel title="Limits" data-testid="hunt-schedule-limits">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {num("max_reads_per_run", "Reads per run", 10, 400, "reads")}
        {num("max_minutes_per_run", "Minutes per run", 5, 120, "min")}
        {num("sample_size", "Random review sample", 50, 500, "events")}
        {num("history_days", "History", 3, 30, "days")}
        {num("read_deadline_seconds", "Read deadline", 2, 60, "s")}
        {num("max_manual_runs_per_day", "Manual runs a day", 0, 10)}
        {showSpend ? (
          <>
            <NumberField
              label="Spend per run (lead triage)"
              value={spend?.per_run_usd}
              min={SPEND_BOUNDS.per_run_usd.min}
              max={SPEND_BOUNDS.per_run_usd.max}
              step="any"
              unit="USD"
              disabled={disabled}
              onChange={(v) => patch("spend", { ...spend, per_run_usd: v })}
            />
            <NumberField
              label="Spend a day (lead triage)"
              value={spend?.daily_usd}
              min={SPEND_BOUNDS.daily_usd.min}
              max={SPEND_BOUNDS.daily_usd.max}
              step="any"
              unit="USD"
              disabled={disabled}
              onChange={(v) => patch("spend", { ...spend, daily_usd: v })}
            />
            <NumberField
              label="Stop at this share of the AI budget"
              value={spend?.budget_headroom}
              min={SPEND_BOUNDS.budget_headroom.min}
              max={SPEND_BOUNDS.budget_headroom.max}
              step="any"
              disabled={disabled}
              onChange={(v) => patch("spend", { ...spend, budget_headroom: v })}
            />
          </>
        ) : null}
      </div>
    </Panel>
  );
}

/* ----------------------------------------------------------- Expected reads -- */

function ExpectedReads({
  reads,
  error,
  draft,
}: {
  reads?: HuntPlanReads;
  error: string | null;
  draft: HuntingConfig;
}) {
  if (!reads) return null;
  const rows = Object.entries(reads.reserved ?? {});
  return (
    <Panel
      title="Expected reads"
      caption="of the plan as it is now"
      aside={
        <ExplainTrigger explanation={explainPlanReads(reads)}>
          <span className="tabular-nums">{`${fmtNumber(reads.needed ?? 0)} of ${fmtNumber(reads.cap ?? 0)}`}</span>
        </ExplainTrigger>
      }
      data-testid="hunt-expected-reads"
    >
      {error ? <p className="text-sm text-critical-text">{error}</p> : null}
      {reads.fits === false ? (
        <p
          className="mb-2 text-sm text-critical-text"
          data-testid="hunt-over-cap"
        >
          {`The plan needs ${reads.needed} reads for ${METHOD_WORDS[reads.over_cap_slot ?? ""] ?? "a method"} and the methods before it, more than the ${reads.cap} allowed per run. Turn a method off, choose fewer sources or raise the read limit.`}
        </p>
      ) : null}
      {reads.may_hit_time_limit ? (
        <p className="mb-2 text-sm text-warning-text">{`The run may stop at its ${draft.max_minutes_per_run ?? 30} minute limit before every read is made.`}</p>
      ) : null}
      <Table className="text-sm">
        <TableHeader>
          <TableRow>
            <TableHead>Method</TableHead>
            <TableHead className="text-right">Reads reserved</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([name, n]) => (
            <TableRow key={name}>
              <TableCell>{METHOD_WORDS[name] ?? name}</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtNumber(n)}
              </TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell>Library hunts (what is left)</TableCell>
            <TableCell className="text-right tabular-nums">
              {fmtNumber(reads.library_remaining ?? 0)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      {reads.per_source?.each !== undefined ? (
        <p className="mt-2 text-xs text-muted-foreground">{`Each source takes ${plural(reads.per_source.each, "read")} of the methods above.`}</p>
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------------------------------ Library -- */

function Library({ names }: { names: Record<string, string> }) {
  const [items, setItems] = React.useState<HuntLibraryEntry[] | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    getHuntLibrary(controller.signal).then(
      (r) => {
        if (!controller.signal.aborted) setItems(r.items ?? []);
      },
      () => {
        if (!controller.signal.aborted) setItems([]);
      },
    );
    return () => controller.abort();
  }, []);
  return (
    <Panel
      title="Library"
      count={items?.length}
      caption="the built-in hunts the review takes in turn"
      data-testid="hunt-library"
    >
      {!items ? (
        <LoadingState layout="inline" label="Loading the library" />
      ) : (
        <ul className="divide-y divide-border/70">
          {items.map((h) => (
            <li
              key={h.id}
              className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">{h.name}</span>
                <span className="flex flex-wrap gap-1">
                  {(h.mitre ?? []).map((m) => (
                    <Badge
                      key={m}
                      variant="outline"
                      size="sm"
                      className="font-mono font-normal"
                    >
                      {m}
                    </Badge>
                  ))}
                </span>
              </div>
              {h.description ? (
                <p className="text-muted-foreground">{h.description}</p>
              ) : null}
              {(h.queries ?? []).map((q) =>
                q.grammar ? (
                  <p key={q.id} className="break-words font-mono text-xs">
                    {q.grammar}
                  </p>
                ) : null,
              )}
              {h.readiness ? (
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {h.readiness.map((r) => (
                    <li key={r.source_id}>
                      <Mark
                        tone={r.ready ? "success" : "warning"}
                        className="text-xs"
                      >
                        {r.ready
                          ? `Ready on ${names[r.source_id] ?? r.source_id}`
                          : `Not ready on ${names[r.source_id] ?? r.source_id}: missing ${joinWords(r.missing_fields ?? [])}`}
                      </Mark>
                    </li>
                  ))}
                </ul>
              ) : null}
              {h.esql
                ? Object.entries(h.esql).map(([sid, text]) => (
                    <details key={sid}>
                      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">{`ES|QL for ${names[sid] ?? sid}`}</summary>
                      <div className="mt-1 flex items-start gap-2">
                        <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2 font-mono text-xs">
                          {text}
                        </pre>
                        <CopyButton
                          text={text}
                          label={`Copy the ES|QL of ${h.name}`}
                        />
                      </div>
                    </details>
                  ))
                : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------- Owner and history -- */

const DAY_TONE: Record<
  HuntDayRecord["state"],
  "success" | "warning" | "critical" | "neutral" | "info"
> = {
  succeeded: "success",
  partial: "warning",
  failed: "critical",
  missed: "neutral",
  claimed: "info",
  running: "info",
};
const DAY_FILL: Record<HuntDayRecord["state"], string> = {
  succeeded: "bg-success",
  partial: "bg-warning",
  failed: "bg-critical",
  missed: "bg-muted-foreground/40",
  claimed: "bg-info",
  running: "bg-info",
};
const DAY_WORDS: Record<HuntDayRecord["state"], string> = {
  succeeded: "Succeeded",
  partial: "Partial",
  failed: "Failed",
  missed: "Missed",
  claimed: "Starting",
  running: "Running",
};

function dayText(d: HuntDayRecord, at: string): string {
  const base = `${reviewDay(d.reviewed_date)}: ${DAY_WORDS[d.state]}`;
  if (d.state === "missed") return `${base}. ${missedSentence(d.reason, at)}`;
  if (d.state === "succeeded" || d.state === "partial")
    return `${base}, ${plural(d.leads ?? 0, "lead")}`;
  return base;
}

function OwnerHistory({ schedule }: { schedule: HuntScheduleState }) {
  const t = useTimeFormat();
  const days = (schedule.days ?? []).slice(-30);
  const allowed = schedule.plan?.schedule?.days ?? DAYS.map((d) => d.key);
  const off = DAYS.filter((d) => !allowed.includes(d.key)).map((d) => d.name);
  const owner =
    schedule.owner_display ||
    schedule.owner ||
    (schedule.state === "on" || schedule.enabled_at
      ? "Anyone (sign-in is off)"
      : "Nobody yet");
  return (
    <Panel title="Owner and history" data-testid="hunt-owner-history">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Owner</dt>
        <dd className="text-foreground">{owner}</dd>
        <dt className="text-muted-foreground">Turned on</dt>
        <dd>
          {schedule.enabled_at ? (
            <TimeText value={schedule.enabled_at} kind="dayTime" />
          ) : (
            "Never"
          )}
        </dd>
        {off.length ? (
          <>
            <dt className="text-muted-foreground">Not reviewed</dt>
            <dd>{`The review does not run on ${joinWords(off)}, so the day before each is not reviewed.`}</dd>
          </>
        ) : null}
      </dl>
      <div className="mt-4 space-y-1">
        <p className="text-xs text-muted-foreground">{`The last ${plural(days.length, "fire date")} (reviewed dates in ${scheduleZone(schedule)})`}</p>
        {days.length ? (
          <TooltipProvider delayDuration={150}>
            <div
              className="flex flex-wrap gap-1"
              aria-hidden="true"
              data-testid="hunt-day-ring"
            >
              {days.map((d) => (
                <Tooltip key={d.fire_date}>
                  <TooltipTrigger asChild>
                    <span
                      className={cn(
                        "inline-block size-4 rounded-sm",
                        DAY_FILL[d.state],
                      )}
                      data-day-state={d.state}
                    />
                  </TooltipTrigger>
                  <TooltipContent>
                    {dayText(d, d.claimed_at ? t.dayTime(d.claimed_at) : "")}
                  </TooltipContent>
                </Tooltip>
              ))}
            </div>
          </TooltipProvider>
        ) : (
          <p className="text-sm text-muted-foreground">No fire date yet.</p>
        )}
        <ul className="sr-only">
          {days.map((d) => (
            <li key={d.fire_date}>
              {dayText(d, d.claimed_at ? t.dayTime(d.claimed_at) : "")}
            </li>
          ))}
        </ul>
        {days.length ? (
          <p className="flex flex-wrap gap-3 pt-1 text-xs text-muted-foreground">
            {(["succeeded", "partial", "failed", "missed"] as const).map(
              (s) => (
                <Mark key={s} tone={DAY_TONE[s]} className="text-xs">
                  {DAY_WORDS[s]}
                </Mark>
              ),
            )}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------- the zone change gap -- */

/** The newest plan change's unreviewed span (HUNT2-R5), for a viewer who may read the audit log. */
/**
 * The newest zone-change gap read per plan revision and effective zone in this browser session:
 * the audit list read is recorded as an audit log view (one row per viewer and filter set per
 * five minutes), so a revision's warning is read once, not on every visit to the tab. The zone
 * is part of the key because a change of the SLA policy's zone in Settings moves a review that
 * has no zone of its own without a new plan revision, and writes the change's row (BS-7).
 */
const zoneGapByRevision = new Map<string, { from: string; to: string } | null>();

/** Forget the session's zone-change reads (tests). */
export function resetZoneGapCache(): void {
  zoneGapByRevision.clear();
}

function ZoneChangeWarning({
  revision,
  zone,
  active,
}: {
  revision: number;
  /** The review's effective zone (its own, else the SLA policy's). */
  zone: string;
  active: boolean;
}) {
  const can = usePermission();
  const t = useTimeFormat();
  const key = `${revision}|${zone}`;
  const [gap, setGap] = React.useState<{ from: string; to: string } | null>(
    () => zoneGapByRevision.get(key) ?? null,
  );
  // Only while the review is on (a zone change leaves hours unreviewed only then), and only for
  // a viewer who may read the audit log.
  const read = active && can("audit", "view");
  React.useEffect(() => {
    if (!read) {
      setGap(null);
      return undefined;
    }
    if (zoneGapByRevision.has(key)) {
      setGap(zoneGapByRevision.get(key) ?? null);
      return undefined;
    }
    const controller = new AbortController();
    listAuditPage(
      {
        // `event` is the structured action (`hunt.schedule_changed`); `action` would be the
        // row's action type (`status`), which never matches it.
        event: "hunt.schedule_changed",
        scope: "all",
        limit: 1,
        order: "desc",
      },
      controller.signal,
    ).then(
      (page) => {
        if (controller.signal.aborted) return;
        const input = (page.records?.[0]?.tool_input ?? null) as {
          unreviewed_from?: unknown;
          unreviewed_to?: unknown;
        } | null;
        const from =
          typeof input?.unreviewed_from === "string"
            ? input.unreviewed_from
            : null;
        const to =
          typeof input?.unreviewed_to === "string" ? input.unreviewed_to : null;
        // A gap older than two weeks is history, not news.
        const next =
          from && to && Date.parse(to) > Date.now() - 14 * 86_400_000
            ? { from, to }
            : null;
        zoneGapByRevision.set(key, next);
        setGap(next);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [read, key]);
  if (!gap) return null;
  return (
    <Callout
      intent="warning"
      title="A zone change left hours unreviewed"
      data-testid="hunt-zone-gap"
    >
      {`The last change of the review's time zone leaves ${t.range(gap.from, gap.to)} unreviewed. Run the review once now to cover it.`}
    </Callout>
  );
}
