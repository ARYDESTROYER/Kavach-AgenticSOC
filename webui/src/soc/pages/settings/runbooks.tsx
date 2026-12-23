/**
 * Runbooks settings section (Round 14, SPEC §4.9.6 and §4.10.19).
 *
 * Every key of `Preferences.runbooks` (backend `RunbookConfig`): the feature switch, how
 * runbooks reach cases (auto-attach and the Generic incident fallback), what the agent
 * and the AI help may use, and the publishing rules. The migration marker
 * `runbooks_config_version` is carried through untouched. A runbook, a run and these
 * switches never feed the close or escalate decision (#3); AI help is offered as clicks,
 * each one gateway call in the cost ledger (#6); only Published runbook text is trusted
 * by the agent (#9).
 *
 * Round 17: the investigator guidance limit (`investigator_guidance_max_chars`, 3,000 to
 * 30,000 characters, default 6,000) sits under the guidance switch, with the count of
 * Published runbooks the entered value leaves to people only. The server counts them from
 * each version's stored length (`GET /api/runbooks?guidance_budget=`); nothing is rendered.
 *
 * Round 17: the Trials group (`runbooks.trial`, backend `RunbookTrialConfig`): whether
 * trials may run, the sample, the daily caps and spend limits, what a new trial aims for,
 * the Lookup dry run, the blind disagreement reviews and whether an operator version may be
 * published only from a trial. The settings a trial snapshots when it starts (sample, cases
 * per trial per day, target, minimum days, max days, lookup dry run, disagreement review)
 * apply to new trials; the switch and the other limits apply to running trials at once.
 * Trial spend counts inside the daily AI budget (#6); a trial never changes a case or what
 * Agentic SOC decides (#3).
 */
import * as React from 'react';

import { listRunbookLibrary } from '@/lib/api-runbooks';
import type { Preferences } from '@/lib/types';
import type { RunbookSelectionMethod } from '@/lib/types-runbooks';
import { useOptionalAuth } from '@/soc/auth';
import {
  fieldsFor,
  RUNBOOK_SELECTION_BOUNDS,
  runbookSelectionConfig,
  storedSelectionBlock,
  type RunbookSelectionSettings,
} from '@/soc/runbooks/selection/config';
import {
  COMPARE_ROW,
  FIELD_AI_CLOSE_CALLS,
  FIELD_AI_SHORTLIST,
  FIELD_MIN_SCORE,
  FIELD_SIMILAR_MARGIN,
  FIELD_SIMILAR_MIN,
  FIELD_SOURCE_TECHNIQUES,
  GROUP_CAPTION,
} from '@/soc/runbooks/selection/method-words';
import { SelectionCards, useSelectionAvailability } from '@/soc/runbooks/selection/SelectionCards';
import { Button } from '@/ui/button';

import {
  NumPref,
  SettingRow,
  SettingsGroup,
  SettingsSection,
  SettingsSectionContext,
  type SecProps,
} from './primitives';

// Round 21 (R21-RBS SPEC 8.3): the Compare methods sheet is its own chunk, fetched when the
// Compare button is pointed at or focused, so it is usually there by the click.
const loadCompareSheet = () => import('@/soc/runbooks/selection/CompareMethodsSheet');
const CompareMethodsSheet = React.lazy(loadCompareSheet);

/** `Preferences.runbooks`, mirrored from backend `RunbookConfig`. */
export interface RunbookSettings {
  enabled: boolean;
  auto_attach: boolean;
  fallback: boolean;
  investigator_guidance: boolean;
  rag_corpus: boolean;
  ai_suggest: boolean;
  ai_step_drafts: boolean;
  require_distinct_approver: boolean;
  step_approvals: boolean;
  review_every_days_default: number;
  investigator_guidance_max_chars: number;
  runbooks_config_version?: number;
}

/** Backend defaults (`config.RunbookConfig`). */
export const RUNBOOK_SETTINGS_DEFAULTS: Readonly<Omit<RunbookSettings, 'runbooks_config_version'>> = Object.freeze({
  enabled: true,
  auto_attach: true,
  fallback: true,
  investigator_guidance: true,
  rag_corpus: true,
  ai_suggest: true,
  ai_step_drafts: true,
  require_distinct_approver: false,
  step_approvals: false,
  review_every_days_default: 180,
  investigator_guidance_max_chars: 6_000,
});

/** `Preferences.runbooks.trial`, mirrored from backend `RunbookTrialConfig` (Round 17). */
export interface RunbookTrialSettingsBlock {
  enabled: boolean;
  /** `null` is automatic: aimed at the per-trial daily cap from yesterday's matched cases. */
  sample_rate: number | null;
  max_cases_per_trial_per_day: number;
  max_shadow_runs_per_day: number;
  daily_spend_usd: number;
  budget_headroom: number;
  max_active_trials: number;
  target_pairs_default: number;
  min_days_default: number;
  max_days: number;
  lookup_dry_run: boolean;
  disagreement_review: boolean;
  max_disagreement_reviews_per_day: number;
  require_trial_before_publish: boolean;
}

/** Backend defaults (`config.RunbookTrialConfig`). */
export const RUNBOOK_TRIAL_DEFAULTS: Readonly<RunbookTrialSettingsBlock> = Object.freeze({
  enabled: true,
  sample_rate: null,
  max_cases_per_trial_per_day: 20,
  max_shadow_runs_per_day: 100,
  daily_spend_usd: 1,
  budget_headroom: 0.8,
  max_active_trials: 5,
  target_pairs_default: 100,
  min_days_default: 14,
  max_days: 90,
  lookup_dry_run: true,
  disagreement_review: true,
  max_disagreement_reviews_per_day: 5,
  require_trial_before_publish: false,
});

/** `RUNBOOK_TRIAL_BOUNDS` (backend): `[low, high, integer]` per numeric field. */
export const RUNBOOK_TRIAL_BOUNDS: Readonly<Record<string, readonly [number, number, boolean]>> = Object.freeze({
  sample_rate: [0.0005, 1, false],
  max_cases_per_trial_per_day: [1, 500, true],
  max_shadow_runs_per_day: [1, 2_000, true],
  daily_spend_usd: [0.01, 1_000, false],
  budget_headroom: [0.1, 0.9, false],
  max_active_trials: [1, 20, true],
  target_pairs_default: [30, 2_000, true],
  min_days_default: [1, 90, true],
  max_days: [7, 365, true],
  max_disagreement_reviews_per_day: [0, 50, true],
});

const TRIAL_SWITCH_KEYS = ['enabled', 'lookup_dry_run', 'disagreement_review', 'require_trial_before_publish'] as const;

/** The trial block as the editor shows it: stored values over the defaults, repaired as the backend repairs them. */
export function runbookTrialConfig(prefs: Pick<Preferences, 'runbooks'> | Preferences): RunbookTrialSettingsBlock {
  const raw = (prefs as { runbooks?: { trial?: unknown } }).runbooks?.trial;
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: RunbookTrialSettingsBlock = { ...RUNBOOK_TRIAL_DEFAULTS };
  for (const key of TRIAL_SWITCH_KEYS) {
    if (typeof stored[key] === 'boolean') out[key] = stored[key] as boolean;
  }
  for (const [key, [lo, hi, integer]] of Object.entries(RUNBOOK_TRIAL_BOUNDS)) {
    const value = stored[key];
    if (key === 'sample_rate' && value === null) {
      out.sample_rate = null;
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const clamped = Math.min(hi, Math.max(lo, value));
    // The backend repair truncates (`int(clamped)`); the editor shows what it will store.
    (out as unknown as Record<string, number>)[key] = integer ? Math.trunc(clamped) : clamped;
  }
  return out;
}

/** The sample choices: automatic, or a fixed share of the matching cases. */
export const TRIAL_SAMPLE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: '1', label: 'Every matching case' },
  { value: '0.5', label: 'Half of matching cases' },
  { value: '0.25', label: 'A quarter of matching cases' },
  { value: '0.1', label: '10% of matching cases' },
  { value: '0.05', label: '5% of matching cases' },
  { value: '0.01', label: '1% of matching cases' },
];

/** `RUNBOOK_REVIEW_DAYS_MIN` and `RUNBOOK_REVIEW_DAYS_MAX` (backend). */
export const RUNBOOK_REVIEW_DAYS_BOUNDS = [30, 730] as const;

/** `RUNBOOK_GUIDANCE_CHARS_MIN` and `RUNBOOK_GUIDANCE_CHARS_MAX` (backend, Round 17). */
export const RUNBOOK_GUIDANCE_CHARS_BOUNDS = [3_000, 30_000] as const;

/** How long the count waits after the value changes before it asks the server. */
export const GUIDANCE_COUNT_DEBOUNCE_MS = 400;

const SWITCH_KEYS = [
  'enabled',
  'auto_attach',
  'fallback',
  'investigator_guidance',
  'rag_corpus',
  'ai_suggest',
  'ai_step_drafts',
  'require_distinct_approver',
  'step_approvals',
] as const;

/**
 * The block as the editor shows it: stored values over the defaults, with the same
 * repair the backend applies on load (`RunbookConfig._repair`): a switch that is not a
 * boolean takes its default, the review cadence is clamped into 30 to 730 days and the
 * investigator guidance limit into 3,000 to 30,000 characters.
 */
export function runbooksConfig(prefs: Pick<Preferences, 'runbooks'> | Preferences): RunbookSettings {
  const raw = (prefs as { runbooks?: unknown }).runbooks;
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: RunbookSettings = { ...RUNBOOK_SETTINGS_DEFAULTS };
  for (const key of SWITCH_KEYS) {
    if (typeof stored[key] === 'boolean') out[key] = stored[key] as boolean;
  }
  const days = Number(stored.review_every_days_default);
  if (Number.isFinite(days)) {
    const [lo, hi] = RUNBOOK_REVIEW_DAYS_BOUNDS;
    out.review_every_days_default = Math.min(hi, Math.max(lo, Math.round(days)));
  }
  const chars = Number(stored.investigator_guidance_max_chars);
  if (typeof stored.investigator_guidance_max_chars !== 'boolean' && Number.isFinite(chars)) {
    const [lo, hi] = RUNBOOK_GUIDANCE_CHARS_BOUNDS;
    out.investigator_guidance_max_chars = Math.min(hi, Math.max(lo, Math.round(chars)));
  }
  if (typeof stored.runbooks_config_version === 'number') {
    out.runbooks_config_version = stored.runbooks_config_version;
  }
  return out;
}

/** The count line under the limit: how many Published runbooks the value leaves to people. */
export function guidanceOverCountText(count: number): string {
  if (count === 0) return 'No Published runbook is over this limit.';
  if (count === 1) return '1 Published runbook is over this limit and guides people only.';
  return `${count.toLocaleString()} Published runbooks are over this limit and guide people only.`;
}

/**
 * How many Published runbooks are over `value`, counted by the server from each version's
 * stored investigator guidance length. Asked once the value has settled; shown only to a
 * viewer who may read the library, and not at all when the count cannot be read.
 */
export function GuidanceOverCount({ value, disabled = false }: { value: number; disabled?: boolean }) {
  // Outside a signed-in console (a standalone render) there is no one to ask for.
  const auth = useOptionalAuth();
  const canRead = auth ? auth.hasPermission('runbooks', 'read') : false;
  const [count, setCount] = React.useState<{ value: number; count: number } | null>(null);
  React.useEffect(() => {
    if (!canRead || disabled) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      listRunbookLibrary({ guidance_budget: value }, controller.signal)
        .then((library) => {
          const over = library.over_guidance_budget;
          setCount(over && typeof over.count === 'number' ? { value, count: over.count } : null);
        })
        .catch(() => {
          if (!controller.signal.aborted) setCount(null);
        });
    }, GUIDANCE_COUNT_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [canRead, disabled, value]);
  if (!canRead || disabled) return null;
  return (
    <p className="text-sm text-muted-foreground" aria-live="polite" data-guidance-over-count="">
      {count && count.value === value ? guidanceOverCountText(count.count) : ''}
    </p>
  );
}

/** The refused save that names the selection block (the server's words), or null. */
function useSelectionSaveError(): string | null {
  const message = React.useContext(SettingsSectionContext).saveError;
  if (!message) return null;
  const text = message.replace(/^Invalid settings:\s*/i, '');
  return text.startsWith('runbooks.selection') ? text : null;
}

/**
 * Round 21 (R21-RBS SPEC 8.1): "How a runbook is chosen", the first rows of Runbooks on cases:
 * the method cards, the fields of the chosen method and Compare methods.
 */
function SelectionRows({
  prefs,
  persistedPrefs,
  off,
  onChange,
}: {
  prefs: Preferences;
  persistedPrefs: Preferences;
  off: boolean;
  onChange: (patch: Partial<RunbookSelectionSettings>) => void;
}) {
  const { available } = useSelectionAvailability();
  const sel = runbookSelectionConfig(prefs, available);
  const saved = runbookSelectionConfig(persistedPrefs, available).mode;
  const fields = fieldsFor(sel.mode);
  const auth = useOptionalAuth();
  const canCompare = auth ? auth.hasPermission('runbooks', 'read') && auth.hasPermission('cases', 'read') : true;
  const [compareOpen, setCompareOpen] = React.useState(false);
  const compareRef = React.useRef<HTMLButtonElement | null>(null);
  const compareHintId = React.useId();
  const error = useSelectionSaveError();
  const [lo, hi] = RUNBOOK_SELECTION_BOUNDS.min_score;
  const [simLo, simHi] = RUNBOOK_SELECTION_BOUNDS.similar_min_score;
  const [marLo, marHi] = RUNBOOK_SELECTION_BOUNDS.similar_margin;
  const [listLo, listHi] = RUNBOOK_SELECTION_BOUNDS.ai_shortlist_size;
  const shortlistOptions = Array.from({ length: listHi - listLo + 1 }, (_, i) => {
    const n = listLo + i;
    return { value: String(n), label: `${n.toLocaleString()} runbooks` };
  });
  return (
    <>
      <SettingRow variant="block" width="form">
        <div id="runbooks-selection" className="scroll-mt-24">
          <SelectionCards
            value={sel.mode}
            saved={saved}
            shortlistSize={sel.ai_shortlist_size}
            available={available}
            disabled={off}
            error={error}
            onChange={(mode: RunbookSelectionMethod) => onChange({ mode })}
          />
        </div>
      </SettingRow>
      {fields.minScore ? (
        <SettingRow variant="field">
          <NumPref
            label={FIELD_MIN_SCORE.label}
            help={FIELD_MIN_SCORE.help}
            value={sel.min_score}
            min={lo}
            max={hi}
            step={0.05}
            disabled={off}
            onChange={(v) => onChange({ min_score: Math.round(v * 100) / 100 })}
          />
        </SettingRow>
      ) : null}
      {fields.similar ? (
        <>
          <SettingRow variant="field">
            <NumPref
              label={FIELD_SIMILAR_MIN.label}
              help={FIELD_SIMILAR_MIN.help}
              value={sel.similar_min_score}
              min={simLo}
              max={simHi}
              step={0.5}
              disabled={off}
              onChange={(v) => onChange({ similar_min_score: Math.round(v * 100) / 100 })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label={FIELD_SIMILAR_MARGIN.label}
              help={FIELD_SIMILAR_MARGIN.help}
              unit="%"
              value={Math.round(sel.similar_margin * 100)}
              min={Math.round(marLo * 100)}
              max={Math.round(marHi * 100)}
              step={5}
              disabled={off}
              onChange={(v) => onChange({ similar_margin: Math.round(v) / 100 })}
            />
          </SettingRow>
        </>
      ) : null}
      {fields.ai ? (
        <>
          <SettingRow
            variant="switch"
            label={FIELD_AI_CLOSE_CALLS.label}
            help={FIELD_AI_CLOSE_CALLS.help}
            checked={sel.ai_close_calls_only}
            disabled={off}
            onCheckedChange={(v) => onChange({ ai_close_calls_only: v })}
          />
          <SettingRow
            variant="select"
            label={FIELD_AI_SHORTLIST.label}
            help={FIELD_AI_SHORTLIST.help}
            value={String(sel.ai_shortlist_size)}
            options={shortlistOptions}
            disabled={off}
            onValueChange={(v) => onChange({ ai_shortlist_size: Number(v) })}
          />
        </>
      ) : null}
      {fields.sourceTechniques ? (
        <SettingRow
          variant="switch"
          label={FIELD_SOURCE_TECHNIQUES.label}
          help={FIELD_SOURCE_TECHNIQUES.help}
          checked={sel.use_source_techniques}
          disabled={off}
          onCheckedChange={(v) => onChange({ use_source_techniques: v })}
        />
      ) : null}
      <SettingRow
        variant="action"
        label={COMPARE_ROW.label}
        help={
          canCompare ? (
            COMPARE_ROW.help
          ) : (
            <>
              {COMPARE_ROW.help} <span id={compareHintId}>{COMPARE_ROW.disabledHint}</span>
            </>
          )
        }
        action={
          <Button
            ref={compareRef}
            type="button"
            variant="outline"
            size="sm"
            disabled={off || !canCompare}
            aria-describedby={canCompare ? undefined : compareHintId}
            onPointerEnter={() => void loadCompareSheet()}
            onFocus={() => void loadCompareSheet()}
            onClick={() => setCompareOpen(true)}
            data-testid="selection-compare"
          >
            {COMPARE_ROW.button}
          </Button>
        }
      />
      {compareOpen ? (
        <React.Suspense fallback={null}>
          <CompareMethodsSheet
            open={compareOpen}
            onOpenChange={setCompareOpen}
            draft={{ ...storedSelectionBlock(prefs), ...sel }}
          />
        </React.Suspense>
      ) : null}
    </>
  );
}

export function RunbooksSection({ prefs, update, persistedPrefs }: SecProps & { persistedPrefs?: Preferences }) {
  const cfg = runbooksConfig(prefs);
  const stored = ((prefs as { runbooks?: unknown }).runbooks ?? {}) as Record<string, unknown>;
  // Merge onto the stored block so a key this editor does not know is kept as it is.
  const set = (patch: Partial<RunbookSettings>) =>
    update({ runbooks: { ...stored, ...cfg, ...patch } } as Partial<Preferences>);
  const off = !cfg.enabled;
  // Round 21 (R21-RBS): the selection block, merged onto the stored one so a key this editor
  // does not know is kept.
  const setSelection = (patch: Partial<RunbookSelectionSettings>) =>
    update({
      runbooks: {
        ...stored,
        ...cfg,
        selection: { ...storedSelectionBlock(prefs), ...runbookSelectionConfig(prefs), ...patch },
      },
    } as Partial<Preferences>);
  const selectionMode = runbookSelectionConfig(prefs).mode;
  // Round 17: the trial block, merged onto the stored one so a key this editor does not know is kept.
  const trial = runbookTrialConfig(prefs);
  const storedTrial = (stored.trial && typeof stored.trial === 'object' ? stored.trial : {}) as Record<string, unknown>;
  const setTrial = (patch: Partial<RunbookTrialSettingsBlock>) =>
    update({ runbooks: { ...stored, ...cfg, trial: { ...storedTrial, ...trial, ...patch } } } as Partial<Preferences>);
  const trialsOff = off || !cfg.investigator_guidance || !trial.enabled;
  const sampleValue =
    trial.sample_rate == null
      ? 'auto'
      : TRIAL_SAMPLE_OPTIONS.find((o) => o.value !== 'auto' && Number(o.value) === trial.sample_rate)?.value ?? String(trial.sample_rate);
  const sampleOptions = TRIAL_SAMPLE_OPTIONS.some((o) => o.value === sampleValue)
    ? TRIAL_SAMPLE_OPTIONS
    : [...TRIAL_SAMPLE_OPTIONS, { value: sampleValue, label: `${Math.round(Number(sampleValue) * 10_000) / 100}% of matching cases` }];

  return (
    <SettingsSection title="Runbooks">
      <SettingsGroup title="Library" caption="The library, the checklist on each case and the guidance the agent reads.">
        <SettingRow
          variant="switch"
          label="Runbooks enabled"
          help={
            off
              ? 'Off: no runbook is attached, run or given to the agent. Turn it on to change the settings below.'
              : 'When off, no runbook is attached, run or given to the agent.'
          }
          checked={cfg.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
        />
        <SettingRow
          variant="link"
          label="Runbook library"
          help="Write, review and publish runbooks."
          href="#/runbooks"
        />
      </SettingsGroup>

      {/* With runbooks off, every control below is disabled and dims itself; the group
          titles, captions and help stay at full contrast. */}
      <div className="space-y-10">
        <SettingsGroup id="runbooks-cases" title="Runbooks on cases" caption={GROUP_CAPTION[selectionMode]}>
          <SelectionRows prefs={prefs} persistedPrefs={persistedPrefs ?? prefs} off={off} onChange={setSelection} />
          <SettingRow
            variant="switch"
            label="Attach the matching runbook"
            help="Attach the best matching Published runbook to each case that needs a person."
            checked={cfg.auto_attach}
            disabled={off}
            onCheckedChange={(v) => set({ auto_attach: v })}
          />
          <SettingRow
            variant="switch"
            label="Attach Generic incident when nothing matches"
            help="The NIST 800-61 based runbook, shown on the case as Fallback. It is a checklist for people; the agent is not given it as guidance, although the knowledge search can still find its steps."
            checked={cfg.fallback}
            disabled={off || !cfg.auto_attach}
            onCheckedChange={(v) => set({ fallback: v })}
          />
        </SettingsGroup>

        <SettingsGroup
          title="Agent and AI help"
          caption="AI help is offered as a click; each use is one model call, counted in the cost ledger."
        >
          <SettingRow
            variant="switch"
            label="Guide the agent with the matching runbook"
            help="Give the investigator the Published runbook that specifically matches a case, never the Generic incident fallback. It can change the verdict the agent returns; code still makes the close decision."
            checked={cfg.investigator_guidance}
            disabled={off}
            onCheckedChange={(v) => set({ investigator_guidance: v })}
          />
          <SettingRow variant="field">
            <div className="space-y-1.5">
              <NumPref
                label="Investigator guidance limit"
                help="How much of a Published runbook the investigator may read, from 3,000 to 30,000 characters. A runbook over it guides people only. A higher limit uses more tokens on every investigation step, so raise the per-case token cap with it."
                unit="characters"
                value={cfg.investigator_guidance_max_chars}
                min={RUNBOOK_GUIDANCE_CHARS_BOUNDS[0]}
                max={RUNBOOK_GUIDANCE_CHARS_BOUNDS[1]}
                step={1_000}
                disabled={off || !cfg.investigator_guidance}
                // The server takes a whole number only (422 otherwise): round what is typed.
                onChange={(v) => set({ investigator_guidance_max_chars: Math.round(v) })}
              />
              <GuidanceOverCount
                value={cfg.investigator_guidance_max_chars}
                disabled={off || !cfg.investigator_guidance}
              />
            </div>
          </SettingRow>
          <SettingRow
            variant="switch"
            label="Use Published runbooks in retrieval"
            help="Index Published runbooks so the agent and chat can find relevant steps."
            checked={cfg.rag_corpus}
            disabled={off}
            onCheckedChange={(v) => set({ rag_corpus: v })}
          />
          <SettingRow
            variant="switch"
            label="Offer Suggest a runbook"
            help="On a case with no runbook, a person can ask the AI which one fits."
            checked={cfg.ai_suggest}
            disabled={off}
            onCheckedChange={(v) => set({ ai_suggest: v })}
          />
          <SettingRow
            variant="switch"
            label="Offer Draft note on Check steps"
            help="A person can ask the AI to draft the note for a Check step, then edit it."
            checked={cfg.ai_step_drafts}
            disabled={off}
            onCheckedChange={(v) => set({ ai_step_drafts: v })}
          />
        </SettingsGroup>

        <SettingsGroup
          id="runbooks-publishing"
          title="Publishing and review"
          caption="Publishing needs the publish permission. Edits create a Draft; only Published text is used."
        >
          <SettingRow
            variant="switch"
            label="The publisher must differ from the author"
            help="Off by default. When on, nobody can publish a version they wrote."
            checked={cfg.require_distinct_approver}
            disabled={off}
            onCheckedChange={(v) => set({ require_distinct_approver: v })}
          />
          <SettingRow
            variant="switch"
            label="Honour step approvals"
            help="Off by default. When on, a step that names an approval role waits for someone with that role."
            checked={cfg.step_approvals}
            disabled={off}
            onCheckedChange={(v) => set({ step_approvals: v })}
          />
          {/* No narrow control column: three digits, "days" and the steppers need the
              field's own 12rem, and a narrower column would clip the value. */}
          <SettingRow variant="field">
            <NumPref
              label="Review new runbooks every"
              help="The review date given to a new runbook; each runbook can change its own. From 30 to 730 days."
              unit="days"
              value={cfg.review_every_days_default}
              min={RUNBOOK_REVIEW_DAYS_BOUNDS[0]}
              max={RUNBOOK_REVIEW_DAYS_BOUNDS[1]}
              step={30}
              disabled={off}
              onChange={(v) => set({ review_every_days_default: v })}
            />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup
          id="runbooks-trials"
          title="Trials"
          caption="A trial runs a version in review in a separate investigation beside the normal one, on the same new cases, and compares what Agentic SOC would do. It never changes a case or a decision. The sample, the cases per trial per day, the target, the minimum days, Stop sampling after, the lookup dry run and the disagreement reviews are copied onto a trial when it starts. The switch and every other limit here apply to running trials at once."
        >
          <SettingRow
            variant="switch"
            label="Runbook trials"
            help={
              off || !cfg.investigator_guidance
                ? 'A trial measures the investigator guidance, so it needs runbooks and the guidance switch above on.'
                : 'Off pauses every running trial at once; nothing is sampled or spent until it is back on.'
            }
            checked={trial.enabled}
            disabled={off || !cfg.investigator_guidance}
            onCheckedChange={(v) => setTrial({ enabled: v })}
          />
          <h4 className="px-4 pb-1 pt-3 text-sm font-semibold text-foreground xl:px-5" data-settings-subheading="">
            Each trial
          </h4>
          <SettingRow
            variant="select"
            label="Sample"
            help="Automatic aims each trial at its daily cap from yesterday's matching cases, so the cap does not fill by mid-morning. A fixed share samples that share of the matching new cases. Copied onto a trial when it starts, so a change applies to new trials."
            value={sampleValue}
            options={sampleOptions}
            disabled={trialsOff}
            onValueChange={(v) => setTrial({ sample_rate: v === 'auto' ? null : Number(v) })}
          />
          <SettingRow variant="field">
            <NumPref
              label="Cases per trial per day"
              help="The most cases one trial investigates separately in a day, from 1 to 500. Copied onto a trial when it starts, so a change applies to new trials."
              unit="cases"
              value={trial.max_cases_per_trial_per_day}
              min={1}
              max={500}
              disabled={trialsOff}
              onChange={(v) => setTrial({ max_cases_per_trial_per_day: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Target paired cases"
              help="What a new trial aims for; the publisher can change it when starting. Until it is reached, the reading uses a stricter threshold. From 30 to 2,000. Copied onto a trial when it starts, so a change applies to new trials."
              unit="cases"
              value={trial.target_pairs_default}
              min={30}
              max={2_000}
              step={10}
              disabled={trialsOff}
              onChange={(v) => setTrial({ target_pairs_default: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Minimum days"
              help="A new trial gives no reading other than Trial behind before this many days. From 1 to 90. Copied onto a trial when it starts, so a change applies to new trials."
              unit="days"
              value={trial.min_days_default}
              min={1}
              max={90}
              disabled={trialsOff}
              onChange={(v) => setTrial({ min_days_default: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Stop sampling after"
              help="A trial stops sampling after this many days and waits for a decision. From 7 to 365. Copied onto a trial when it starts, so a change applies to new trials."
              unit="days"
              value={trial.max_days}
              min={7}
              max={365}
              disabled={trialsOff}
              onChange={(v) => setTrial({ max_days: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow
            variant="switch"
            label="Lookup dry run"
            help="Run the version's read-only lookups on sampled cases the normal investigation sent to a person, and keep only how many returned data. Copied onto a trial when it starts, so a change applies to new trials."
            checked={trial.lookup_dry_run}
            disabled={trialsOff}
            onCheckedChange={(v) => setTrial({ lookup_dry_run: v })}
          />
          <SettingRow
            variant="switch"
            label="Ask a person to review disagreements"
            help="When the trial would not have closed a case that was closed automatically, ask a person in the auto-close review to classify it. The request looks like any other review. Copied onto a trial when it starts, so a change applies to new trials."
            checked={trial.disagreement_review}
            disabled={trialsOff}
            onCheckedChange={(v) => setTrial({ disagreement_review: v })}
          />
          <h4 className="px-4 pb-1 pt-3 text-sm font-semibold text-foreground xl:px-5" data-settings-subheading="">
            All trials
          </h4>
          <SettingRow variant="field">
            <NumPref
              label="Separate investigations per day"
              help="The most all trials run in a day together, from 1 to 2,000. Applies to running trials at once."
              unit="runs"
              value={trial.max_shadow_runs_per_day}
              min={1}
              max={2_000}
              step={10}
              disabled={trialsOff}
              onChange={(v) => setTrial({ max_shadow_runs_per_day: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Daily trial spend cap (UTC day)"
              help="The most all trials may spend in a UTC day, inside the daily AI budget, from $0.01 to $1,000. Applies to running trials at once."
              unit="USD"
              value={trial.daily_spend_usd}
              min={0.01}
              max={1_000}
              step={0.5}
              disabled={trialsOff}
              onChange={(v) => setTrial({ daily_spend_usd: v })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Stop trials at this share of the daily budget"
              help="No separate investigation starts once the day's AI spend reaches this share of the daily budget, so live investigations keep the rest. From 10% to 90%. Applies to running trials at once."
              unit="%"
              value={Math.round(trial.budget_headroom * 100)}
              min={10}
              max={90}
              step={5}
              disabled={trialsOff}
              onChange={(v) => setTrial({ budget_headroom: Math.round(v) / 100 })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Trials running at once"
              help="From 1 to 20. Checked when a trial starts; running trials are never stopped by it."
              unit="trials"
              value={trial.max_active_trials}
              min={1}
              max={20}
              disabled={trialsOff}
              onChange={(v) => setTrial({ max_active_trials: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow variant="field">
            <NumPref
              label="Reviews per day"
              help="The most review requests all trials make in a day, apart from the random sample's caps. From 0 to 50. Applies to running trials at once."
              unit="reviews"
              value={trial.max_disagreement_reviews_per_day}
              min={0}
              max={50}
              disabled={trialsOff || !trial.disagreement_review}
              onChange={(v) => setTrial({ max_disagreement_reviews_per_day: Math.round(v) })}
            />
          </SettingRow>
          <SettingRow
            variant="switch"
            label="Require a trial before publishing"
            help="Off by default, so an urgent fix can still be published at once. When on, a version you write can be published only from a trial; built-in runbooks are unaffected. Checked at each publish."
            checked={trial.require_trial_before_publish}
            disabled={off}
            onCheckedChange={(v) => setTrial({ require_trial_before_publish: v })}
          />
        </SettingsGroup>
      </div>
    </SettingsSection>
  );
}
