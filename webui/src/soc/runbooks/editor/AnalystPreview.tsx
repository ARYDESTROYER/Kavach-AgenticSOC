/**
 * "Preview as analyst" (Round 14, SPEC §4.10.12): the run view as an analyst will see it
 * before anyone starts, phase by phase, every step To do. "Fill with CASE-000214" resolves
 * the lookup template values from one case the match preview found (its primary entity, rule
 * and source); a value the case does not have stays a template chip with a note. The
 * investigator guidance meter shows the server's measured length against the investigator
 * guidance limit in force, a setting the server sends (§4.10.9, Round 17): "Investigator
 * guidance: 2,140 of 6,000 characters".
 *
 * Every case value is shown as plain text (#9); nothing here writes anything. Focus stays on
 * Fill while it reads the case (wrb-07); the outcome is spoken once through the editor's
 * announcer, a failure assertively (WCAG 4.1.3), since the line that shows it is not a live
 * region.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import type { PhaseId, RunbookDefinition, RunbookStep, RunbookTemplateValue } from '@/lib/types-runbooks';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { useAnnouncer, type Announce } from '@/soc/components/announcer';

import { KindChip, StatusMark, TemplateChip } from '../shared/chips';
import {
  LOOKUP_TOOL_LABEL,
  PHASE_LABEL,
  PHASE_ORDER,
  phaseFrameworkLine,
  TEMPLATE_VALUE_LABEL,
  templateToken,
  templateValueOf,
  windowLabel,
} from '../shared/labels';

/** The case values a preview fills, keyed by template value. */
export type CaseValues = Partial<Record<RunbookTemplateValue, string>>;

export interface PreviewCase {
  case_id: string;
  case_number: string;
  title: string;
}

export interface AnalystPreviewProps {
  defn: RunbookDefinition;
  /** Cases to fill from (the match preview's "Gets it" list first). */
  cases: PreviewCase[];
  /** Resolves one case's values; the editor reads the case once and caches it. */
  loadCaseValues?: (caseId: string) => Promise<CaseValues>;
  /** The server's measured investigator guidance length and budget, when validated. */
  guidance: { chars: number; budget: number } | null;
  /** Speaks the outcome of a fill (the editor's announcer); else the page's announcer. */
  announce?: Announce;
  className?: string;
}

/** "a", "a and b", "a, b and c". */
function listWords(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The template values a definition's lookups use, once each, in step order. */
function templatesUsedBy(defn: RunbookDefinition): RunbookTemplateValue[] {
  const used = defn.steps.flatMap((s) =>
    s.lookup ? [...Object.values(s.lookup.filter), s.lookup.indicator ?? ''].map(templateValueOf).filter(Boolean) : [],
  ) as RunbookTemplateValue[];
  return Array.from(new Set(used));
}

/**
 * What a screen reader hears once a fill has read the case: "Preview filled with values from
 * CASE-000214. It has no value for the case user." (the visible lines say the same).
 */
export function fillAnnouncement(caseName: string, missing: readonly RunbookTemplateValue[]): string {
  const filled = `Preview filled with values from ${caseName}.`;
  if (!missing.length) return filled;
  const words = missing.map((t) => TEMPLATE_VALUE_LABEL[t].charAt(0).toLowerCase() + TEMPLATE_VALUE_LABEL[t].slice(1));
  return `${filled} It has no value for ${listWords(words)}.`;
}

/** The visible and spoken text of a failed fill. */
export const FILL_FAILED_TEXT = 'Could not read that case. Try again.';

function phasesOf(defn: RunbookDefinition): PhaseId[] {
  const used = new Set(defn.steps.map((s) => s.phase));
  return PHASE_ORDER.filter((p) => used.has(p));
}

/** One filter value, filled from the case when it can be. */
function FilterValue({ value, values }: { value: string; values: CaseValues | null }) {
  const template = templateValueOf(value);
  if (!template) return <span className="font-mono text-xs text-foreground">{value}</span>;
  const filled = values?.[template];
  if (filled) {
    return (
      <span className="font-mono text-xs text-foreground" data-filled-from={template}>
        {filled}
      </span>
    );
  }
  return <TemplateChip>{templateToken(template)}</TemplateChip>;
}

function LookupLine({ step, values }: { step: RunbookStep; values: CaseValues | null }) {
  const l = step.lookup;
  if (!l) return null;
  const entries = Object.entries(l.filter);
  return (
    <div className="mt-1.5 space-y-1 text-xs text-muted-foreground" data-preview-lookup="">
      <span className="block">
        {LOOKUP_TOOL_LABEL[l.tool]}
        {l.tool === 'log_stats' || l.tool === 'log_search' || l.tool === 'related_cases' ? ` · ${windowLabel(l.window)}` : ''}
      </span>
      {entries.map(([k, v]) => (
        <span key={k} className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono">{k}</span>
          <span>equals</span>
          <FilterValue value={v} values={values} />
        </span>
      ))}
      {l.indicator ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>Enriches</span>
          <FilterValue value={l.indicator} values={values} />
        </span>
      ) : null}
      {l.group_by.length ? <span className="block">Grouped by {l.group_by.join(', ')}</span> : null}
    </div>
  );
}

/** Shown in place of the meter for a fallback (`applies_when.always`) runbook. */
export const FALLBACK_GUIDANCE_TEXT = 'A fallback is a checklist for people: the investigator is never given it as guidance.';

/**
 * Under the meter when the guidance is over the limit in force. Such a version can be
 * published for people (Round 17); the investigator is not given it at all, never a cut copy.
 */
export const OVER_BUDGET_GUIDANCE_TEXT =
  'Over the limit: people can run this version, but the investigator is not given it. To guide the investigator, shorten the focus, escalate and benign lines of the Triage and Investigate steps, or raise the limit in Settings.';

export function GuidanceMeter({
  guidance,
  fallback = false,
}: {
  guidance: { chars: number; budget: number } | null;
  /** A fallback runbook matches every case, so the investigator is never given it. */
  fallback?: boolean;
}) {
  if (fallback) {
    return <p className="text-sm text-muted-foreground">{FALLBACK_GUIDANCE_TEXT}</p>;
  }
  if (!guidance) {
    return <p className="text-sm text-muted-foreground">Investigator guidance is measured once the runbook checks out.</p>;
  }
  const over = guidance.chars > guidance.budget;
  const pct = Math.min(100, Math.round((guidance.chars / Math.max(1, guidance.budget)) * 100));
  return (
    <div className="space-y-1.5" data-guidance-meter={over ? 'over' : 'ok'}>
      <p className={cn('text-sm', over ? 'font-medium text-critical-text' : 'text-foreground')}>
        Investigator guidance: {guidance.chars.toLocaleString()} of {guidance.budget.toLocaleString()} characters
      </p>
      <div
        role="meter"
        aria-label="Investigator guidance length"
        aria-valuemin={0}
        aria-valuemax={guidance.budget}
        aria-valuenow={Math.min(guidance.chars, guidance.budget)}
        aria-valuetext={`${guidance.chars.toLocaleString()} of ${guidance.budget.toLocaleString()} characters`}
        className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-muted"
      >
        <div className={cn('h-full rounded-full', over ? 'bg-critical' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        {over
          ? OVER_BUDGET_GUIDANCE_TEXT
          : 'The investigator reads the title, summary, use when, and the focus, escalate and benign lines of the Triage and Investigate steps. Instructions are for people only.'}
      </p>
    </div>
  );
}

export function AnalystPreview({ defn, cases, loadCaseValues, guidance, announce, className }: AnalystPreviewProps) {
  const pageAnnounce = useAnnouncer();
  const say = announce ?? pageAnnounce;
  // A read that ends after the preview has gone (another view, another runbook) says nothing.
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [caseId, setCaseId] = React.useState<string>('');
  // The values shown and the case they were read from, kept together: choosing another case
  // in the list does not change whose values the lookups show until "Fill" reads it.
  const [filled, setFilled] = React.useState<{ caseId: string; values: CaseValues } | null>(null);
  const [state, setState] = React.useState<'idle' | 'loading' | 'error'>('idle');
  const chosen = cases.find((c) => c.case_id === caseId) ?? cases[0] ?? null;
  const values = filled?.values ?? null;
  const filledCase = filled ? cases.find((c) => c.case_id === filled.caseId) ?? { case_id: filled.caseId, case_number: '', title: '' } : null;

  const fill = async () => {
    if (!chosen || !loadCaseValues) return;
    const target = chosen.case_id;
    const name = chosen.case_number || chosen.case_id;
    setState('loading');
    try {
      const next = await loadCaseValues(target);
      if (!mounted.current) return;
      setFilled({ caseId: target, values: next });
      setState('idle');
      say(fillAnnouncement(name, templatesUsedBy(defn).filter((t) => !next[t])));
    } catch {
      if (!mounted.current) return;
      setState('error');
      say(FILL_FAILED_TEXT, 'assertive');
    }
  };

  const unfilled = values ? templatesUsedBy(defn).filter((t) => !values[t]) : [];

  let number = 0;
  return (
    <section aria-label="Preview as analyst" className={cn('min-w-0 space-y-4', className)} data-analyst-preview="">
      <div className="surface-panel space-y-4 p-4 xl:p-5">
        <GuidanceMeter guidance={guidance} fallback={defn.applies_when.always} />
        {cases.length && loadCaseValues ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
            <Select value={chosen?.case_id ?? ''} onValueChange={(v) => setCaseId(v)}>
              <SelectTrigger aria-label="Case to fill from" className="h-8 w-auto min-w-[12rem] max-w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cases.slice(0, 20).map((c) => (
                  <SelectItem key={c.case_id} value={c.case_id}>
                    {c.case_number || c.case_id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Soft-disabled while it reads the case: the button keeps focus (WCAG 2.4.3, wrb-07). */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (state !== 'loading') void fill();
              }}
              aria-disabled={state === 'loading' || undefined}
              aria-busy={state === 'loading' || undefined}
              className={cn(state === 'loading' && 'cursor-not-allowed opacity-50')}
              data-fill-case=""
            >
              {`Fill with ${chosen?.case_number || chosen?.case_id || 'a case'}`}
            </Button>
            {filledCase ? (
              <span className="text-sm text-muted-foreground">Values from {filledCase.case_number || filledCase.case_id}.</span>
            ) : null}
            {/* Spoken once through the announcer (above); not a live region of its own, so a
                screen reader does not hear it twice. */}
            {state === 'error' ? <span className="text-sm text-critical-text">{FILL_FAILED_TEXT}</span> : null}
          </div>
        ) : (
          <p className="border-t border-border/70 pt-3 text-sm text-muted-foreground">
            No recent case matches yet, so the lookups show their case values as placeholders.
          </p>
        )}
        {unfilled.length ? (
          <p className="text-sm text-muted-foreground">
            This case has no value for {unfilled.map(templateToken).join(', ')}; those lookups would say so on the case.
          </p>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">How the runbook on the Response tab of a matching case will look before anyone starts.</p>
      {phasesOf(defn).map((phase) => {
        const steps = defn.steps.filter((s) => s.phase === phase);
        return (
          <section key={phase} aria-label={PHASE_LABEL[phase]} className="space-y-1.5" data-preview-phase={phase}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <h3 className="text-sm font-semibold text-foreground">
                {PHASE_LABEL[phase]}{' '}
                <span className="font-normal text-muted-foreground">
                  {steps.length.toLocaleString()} {steps.length === 1 ? 'step' : 'steps'}
                </span>
              </h3>
              <span className="text-xs text-muted-foreground">{phaseFrameworkLine(phase)}</span>
            </div>
            <ol className="divide-y divide-border/70 rounded-lg border border-border bg-card">
              {steps.map((step) => {
                number += 1;
                return (
                  <li key={step.id} className="flex gap-3 px-3 py-2.5" data-preview-step={step.id}>
                    <StatusMark status="todo" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-foreground">
                        <span className="tabular-nums text-muted-foreground">{number.toLocaleString()}</span>
                        <span className="font-medium [overflow-wrap:anywhere]">{step.title || 'Untitled step'}</span>
                        {!step.required ? <span className="text-xs text-muted-foreground">Optional</span> : null}
                      </p>
                      {step.focus ? (
                        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{step.focus}</p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <KindChip kind={step.kind} />
                        {step.kind === 'decision' && step.options.length ? (
                          <span className="text-xs text-muted-foreground">
                            {step.options.map((o) => o.label || o.id).join(' · ')}
                          </span>
                        ) : null}
                      </div>
                      <LookupLine step={step} values={values} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </section>
  );
}
