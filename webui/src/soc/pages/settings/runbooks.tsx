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
 */
import * as React from 'react';

import { listRunbookLibrary } from '@/lib/api-runbooks';
import type { Preferences } from '@/lib/types';
import { useOptionalAuth } from '@/soc/auth';

import {
  NumPref,
  SettingRow,
  SettingsGroup,
  SettingsSection,
  type SecProps,
} from './primitives';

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

export function RunbooksSection({ prefs, update }: SecProps) {
  const cfg = runbooksConfig(prefs);
  const stored = ((prefs as { runbooks?: unknown }).runbooks ?? {}) as Record<string, unknown>;
  // Merge onto the stored block so a key this editor does not know is kept as it is.
  const set = (patch: Partial<RunbookSettings>) =>
    update({ runbooks: { ...stored, ...cfg, ...patch } } as Partial<Preferences>);
  const off = !cfg.enabled;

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
        <SettingsGroup
          id="runbooks-cases"
          title="Runbooks on cases"
          caption="Matching is deterministic, and each case says why its runbook was attached."
        >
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
      </div>
    </SettingsSection>
  );
}
