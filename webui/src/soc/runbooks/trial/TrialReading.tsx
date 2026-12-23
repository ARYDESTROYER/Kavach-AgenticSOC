/**
 * The trial's reading (Round 17): one verdict line in the shape a mature A/B or shadow
 * evaluation reads ("Trial ahead", "No clear difference", "Trial behind", "Not enough
 * evidence yet") with a status dot, one or two plain sentences on what it rests on, then
 * the sample size and the progress toward the target and the minimum days. A danger
 * callout names every case the trial would have closed that people confirmed as a threat.
 * The reading's rules sit behind its explanation; no p-value is in the headline.
 */
import { Callout, Panel, type StatusTone } from "@/design-system";
import { ExplainTrigger } from "@/design-system/explain";
import { cn } from "@/lib/cn";
import type { RunbookTrialView } from "@/lib/types-runbooks";

import { formatDay } from "../shared/dates";
import { trialMethodLine } from "../selection/method-words";
import { explainReading } from "./explain";
import { TrialCaseLink, TrialMeter } from "./parts";
import {
  END_REASON_LABEL,
  PHASE_LABEL,
  READING_LABEL,
  READING_TONE,
  TRIAL_STATEMENT,
  plural,
  readingSentences,
} from "./text";

export interface TrialReadingProps {
  view: RunbookTrialView;
  /** The signed-in person, so the starter reads "you". */
  username: string | null;
  /** Round 19: the progress card under the reading carries the meters; an older server's view does not. */
  meters?: boolean;
}

/** The reading's dot, a little larger than a row's status dot to sit beside a 20px word. */
const DOT: Readonly<Record<StatusTone, string>> = {
  neutral: "bg-muted-foreground/60",
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  critical: "bg-critical",
};

function who(name: string | null | undefined, username: string | null): string {
  if (!name) return "someone";
  return username && name === username ? "you" : name;
}

export function TrialReading({
  view,
  username,
  meters = true,
}: TrialReadingProps) {
  const trial = view.trial;
  const reading = view.reading;
  if (!trial || !reading) return null;
  const d = view.disagreements;
  const missed = d?.trial_only_missed ?? [];
  const ended = trial.phase === "ended";
  const sentences = readingSentences(reading);
  const aside = `Trial of v${trial.version.toLocaleString()} · started ${formatDay(trial.started_at)} by ${who(trial.started_by, username)}`;
  const explanation = explainReading(reading, {
    b: view.test?.b ?? 0,
    c: view.test?.c ?? 0,
    waiting: d?.waiting ?? 0,
    discordant: d?.discordant ?? 0,
    missed: missed.length,
    p: view.test?.p_exact ?? null,
  });
  return (
    <Panel
      as="section"
      title="Reading"
      aside={aside}
      data-trial-reading={reading.reading}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              className="inline-flex items-center gap-2.5 text-xl font-semibold leading-7 text-foreground"
              data-reading-word=""
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2.5 shrink-0 rounded-full",
                  DOT[READING_TONE[reading.reading]],
                )}
              />
              <ExplainTrigger explanation={explanation}>
                {READING_LABEL[reading.reading]}
              </ExplainTrigger>
            </span>
            <span
              className="text-sm text-muted-foreground"
              data-trial-phase={trial.phase}
            >
              {ended
                ? `${END_REASON_LABEL[trial.end_reason ?? "stopped"]}${trial.ended_at ? ` on ${formatDay(trial.ended_at)}` : ""}`
                : PHASE_LABEL[trial.phase]}
            </span>
          </p>
          <div
            className="max-w-[46rem] space-y-1 text-sm text-foreground"
            data-trial-sentences=""
          >
            {sentences.map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
          {/* Round 21 (R21-RBS 8.8): a trial started under another selection method says so. */}
          {trial.selection_method && trial.selection_method !== "rules" ? (
            <p
              className="max-w-[46rem] text-sm text-muted-foreground"
              data-trial-method={trial.selection_method}
            >
              {trialMethodLine(trial.selection_method)}
            </p>
          ) : null}
        </div>

        {missed.length ? (
          <Callout
            intent="error"
            role="note"
            title={`With this runbook, Agentic SOC would have closed ${plural(missed.length, "case")} that people confirmed as a threat.`}
            data-trial-missed=""
          >
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {missed.map((ref) => (
                <li
                  key={ref.case_id}
                  className="flex min-w-0 items-baseline gap-1.5"
                >
                  <TrialCaseLink caseId={ref.case_id} label={ref.case_number} />
                  {ref.rule ? (
                    <span className="truncate text-xs text-muted-foreground">
                      {ref.rule}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Callout>
        ) : null}

        {meters ? (
          <div className="grid gap-4 sm:grid-cols-2" data-trial-progress="">
            <TrialMeter
              label="Paired cases"
              value={reading.paired}
              max={reading.target_pairs}
              tone={reading.paired >= reading.target_pairs ? "success" : "info"}
              text={`${reading.paired.toLocaleString()} of ${reading.target_pairs.toLocaleString()} target`}
            />
            <TrialMeter
              label="Days running"
              value={reading.days_running}
              max={reading.min_days}
              tone={
                reading.days_running >= reading.min_days ? "success" : "info"
              }
              text={`${reading.days_running.toLocaleString()} of at least ${reading.min_days.toLocaleString()}`}
            />
          </div>
        ) : null}

        {trial.end_note ? (
          <p
            className="text-sm text-foreground [overflow-wrap:anywhere]"
            data-trial-end-note=""
          >
            <span className="text-muted-foreground">Reason: </span>
            {trial.end_note}
          </p>
        ) : null}

        <p
          className="max-w-[60rem] border-t border-border/70 pt-3 text-xs leading-relaxed text-muted-foreground"
          data-trial-statement=""
        >
          {TRIAL_STATEMENT}
        </p>
      </div>
    </Panel>
  );
}
