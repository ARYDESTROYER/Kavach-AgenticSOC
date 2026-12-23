/**
 * Settings, Integrations, Runbooks, Runbooks on cases: "How a runbook is chosen" (Round 21,
 * R21-RBS SPEC 8.1). The method cards, the fields of the method on the page and Compare
 * methods, as the first rows of the group. Its own lazy chunk inside Settings: the Settings
 * section renders it under a frame that holds its height, so the selection kit is reached only
 * from lazy chunks and the entry chunk stays as it was (zero entry bytes).
 *
 * Nothing here writes: the page's Save does, and a refused save shows at the cards.
 */
import * as React from 'react';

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
} from '@/soc/runbooks/selection/method-words';
import { SelectionCards, useSelectionAvailability } from '@/soc/runbooks/selection/SelectionCards';
import { Button } from '@/ui/button';

import { NumPref, SettingRow, SettingsSectionContext } from './primitives';

// The Compare methods sheet is its own chunk, fetched when the Compare button is pointed at or
// focused, so it is usually there by the click (SPEC 8.3).
const loadCompareSheet = () => import('@/soc/runbooks/selection/CompareMethodsSheet');
const CompareMethodsSheet = React.lazy(loadCompareSheet);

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
export function SelectionRows({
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

export default SelectionRows;
