/**
 * Round 21 (SRC SPEC 6.6, SRC-D11): a source started from a preset says so above the sections
 * ("Started from the {name} preset on {day}."); a push source has its role control; Severity
 * shows a push source's severity values; a syslog port another enabled source listens on is
 * refused before the save.
 *
 * Round 19 SRC (sources SPEC 5.2 Configuration, 5.5, F5, F6): a saved source's settings as
 * page sections with a sticky bar: "Discard changes", "Test changes" (a draft test, never
 * stored) and "Save". One atomic save with the `updated_at` the draft started from (ruling
 * I30); a change someone else saved first answers 409 and the draft stays until "Reload",
 * which starts the draft again from their source; a key with more
 * access than Agentic SOC allows is refused in place with the server's findings (D9) and
 * nothing is saved. The draft lives in the page, so switching tabs keeps it and a fix from
 * the Test tab lands here unsaved.
 */
import * as React from 'react';
import { AlertTriangle, Beaker, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';

import { sourceRefusal } from '@/lib/api-sources';
import type { ConnectorManifest, SourceHealthRow, SourceInstance, SourceRevision } from '@/lib/types';
import { LoadingGlyph } from '@/design-system/loading';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { useToastClearance } from '@/soc/hooks/useToastClearance';
import { canBePrimary } from '@/soc/pages/sources-primary';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { Button } from '@/ui/button';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

import {
  applyFix,
  draftConfig,
  draftProblems,
  draftSecrets,
  manifestDefault,
  manifestIsPull,
  MAPPING_KEYS,
  type MappingKey,
  type SourceDraft,
} from '../draft';
import { saveDraft } from '../save';
import { ConnectionSection } from '../sections/ConnectionSection';
import { FeedsSection, type PatternCheckResult } from '../sections/FeedsSection';
import { FieldMappingSection } from '../sections/FieldMappingSection';
import type { FieldHints } from '../sections/hints';
import { CorrelationSection, DisplaySection, SeveritySection } from '../sections/OtherSections';
import { PushRoleSection } from '../sections/PushRoleSection';
import { useTimeFormat } from '@/soc/appearance';
import { TestPanel } from '../test/TestPanel';

export interface ConfigurationTabProps {
  source: SourceInstance;
  manifest: ConnectorManifest;
  health?: SourceHealthRow;
  draft: SourceDraft;
  setDraft: (next: SourceDraft) => void;
  dirty: boolean;
  /**
   * Ruling I30: the revision (`updated_at`) of the source the draft started from, read when Save
   * is pressed and sent as `expected_updated_at`, so a change someone else saved while the draft
   * was edited is refused as a conflict. Without it the save sends the revision of `source`.
   */
  expectedRevision?: () => string | null;
  onDiscard: () => void;
  /**
   * After a save: the source the save returned (`null` when the response did not carry it). The
   * page reads it as the stored source at once, until its list reload lands (ruling I19), and
   * marks the draft saved. `demoted` (ruling I47): the sources the save demoted from primary, with
   * the revisions it gave them, from the save's answer.
   */
  onSaved: (updated: SourceInstance | null, demoted?: readonly SourceRevision[]) => void;
  /** Reload after a 409 (drops the draft). */
  onReload: () => void;
  canManage: boolean;
  demo: boolean;
  hints: FieldHints;
  routingMode?: string | null;
  onCheckPattern?: (pattern: string) => Promise<PatternCheckResult>;
  typeLabel: string;
  /** Round 21: the saved sources (a syslog port another enabled source listens on is refused). */
  sources?: SourceInstance[];
}

export function ConfigurationTab({
  source,
  manifest,
  health,
  draft,
  setDraft,
  dirty,
  expectedRevision,
  onDiscard,
  onSaved,
  onReload,
  canManage,
  demo,
  hints,
  routingMode,
  onCheckPattern,
  typeLabel,
  sources,
}: ConfigurationTabProps) {
  const t = useTimeFormat();
  const readOnly = demo || !canManage || source.demo === true;
  const presetId = typeof source.config?.preset_id === 'string' ? source.config.preset_id : null;
  // SRC-D2: only a preset of this source's own type is named.
  const preset = presetId ? manifest.presets?.find((p) => p.id === presetId && p.base_type === source.source_type) ?? null : null;
  const pull = manifestIsPull(manifest, source);
  const [showValidation, setShowValidation] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  // Someone else's change (`changed`) or removal (`removed`, ruling I48) refused the save.
  const [conflict, setConflict] = React.useState<'changed' | 'removed' | null>(null);
  const [refusal, setRefusal] = React.useState<{ message: string; findings: string[]; remediation: string | null } | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [testOpen, setTestOpen] = React.useState(false);
  // Ruling I34: the bottom toasts (and the tour offer, a toast too) stack above the save bar
  // instead of covering Discard changes, Test changes and Save, as every StickySaveBar does.
  const saveBarRef = React.useRef<HTMLDivElement>(null);
  useToastClearance(saveBarRef, !readOnly);
  const problems = draftProblems(draft, manifest, source.configured_secrets ?? [], source.config, sources);
  const portError = showValidation ? problems.find((p) => p.field === 'port')?.sentence ?? null : null;
  const primaryAllowed = canBePrimary(source, manifest);
  const defaults = React.useMemo(() => {
    const d: Partial<Record<MappingKey, string>> = {};
    for (const key of MAPPING_KEYS) d[key] = manifestDefault(manifest, key);
    return d;
  }, [manifest]);

  const save = async () => {
    setFailure(null);
    setRefusal(null);
    if (problems.length) {
      setShowValidation(true);
      return;
    }
    setSaving(true);
    try {
      // The revision the draft started from (I30); the source the page reads otherwise.
      const started = expectedRevision ? expectedRevision() : source.updated_at ?? null;
      const existing = started === (source.updated_at ?? null) ? source : { ...source, updated_at: started ?? undefined };
      const response = await saveDraft(draft, manifest, { existing });
      const updated = response.sources?.find((s) => s.id === source.id) ?? null;
      // Ruling I34: the name the source was saved with (after a rename, the new one).
      const label = updated?.display_name || draft.displayName.trim() || manifest.display_name || source.id;
      toast.success(response.key_check?.sentence ? `'${label}' saved. ${response.key_check.sentence}` : `'${label}' saved`);
      setShowValidation(false);
      onSaved(updated, response.demoted);
    } catch (error) {
      const r = sourceRefusal(error);
      if (r?.code === 'source_changed') setConflict(r.removed ? 'removed' : 'changed');
      else if (r?.code === 'source_key_too_powerful') setRefusal({ message: r.message, findings: r.findings, remediation: r.remediation });
      else setFailure(r?.message ?? (error instanceof Error ? error.message : 'The source could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const draftTarget = React.useMemo(
    () =>
      testOpen
        ? {
            kind: 'draft' as const,
            push: !pull,
            sourceId: source.id,
            sourceType: source.source_type,
            config: draftConfig(draft, manifest),
            secrets: draftSecrets(draft),
            useDeployment: draft.useDeployment,
          }
        : null,
    // The draft test reads the draft as it is when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [testOpen],
  );

  return (
    <div className="space-y-6" data-testid="source-configuration">
      {demo || source.demo ? <DemoNotice>This source is managed for you. Its settings cannot be changed.</DemoNotice> : null}
      {!canManage && !demo ? (
        <p className="text-sm text-muted-foreground">You can read this source&apos;s settings. Changing them needs the Manage sources permission.</p>
      ) : null}

      {conflict ? (
        <Alert variant="warning">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>{conflict === 'removed' ? 'Someone removed this source after you opened it.' : 'Someone changed this source after you opened it.'}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              {conflict === 'removed'
                ? 'Nothing was saved. Your changes are kept below until you reload, which shows that the source is gone.'
                : 'Your changes are kept below until you reload. Reloading shows their changes and drops yours.'}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => { setConflict(null); onReload(); }}>
              Reload
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {refusal ? (
        <Alert variant="destructive" role="alert">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>{refusal.message}</AlertTitle>
          <AlertDescription className="space-y-1">
            {refusal.findings.map((f) => (
              <p key={f}>{f}</p>
            ))}
            {refusal.remediation ? <p>{refusal.remediation}</p> : null}
            <p>Nothing was saved.</p>
          </AlertDescription>
        </Alert>
      ) : null}
      {failure ? (
        <Alert variant="destructive" role="alert">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>The source could not be saved.</AlertTitle>
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}
      {showValidation && problems.length ? (
        <Alert variant="warning" role="alert">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertTitle>Fix these before saving</AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-0.5 pl-4">
              {problems.map((p) => (
                <li key={p.field}>{p.sentence}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {preset ? (
        <p className="text-sm text-muted-foreground" data-testid="config-started-from">
          Started from the {preset.name} preset{source.created_at ? ` on ${t.day(source.created_at, { year: 'always' })}` : ''}.
        </p>
      ) : null}
      <div className="space-y-8 rounded-lg border border-border bg-card p-4 sm:p-5">
        <DisplaySection draft={draft} onChange={setDraft} readOnly={readOnly} primaryAllowed={primaryAllowed} showId />
        <ConnectionSection
          manifest={manifest}
          draft={draft}
          onChange={setDraft}
          configuredSecrets={source.configured_secrets ?? []}
          secretLost={health?.secret_lost ?? []}
          showValidation={showValidation}
          savedId={source.id}
          deploymentAvailable={false}
          readOnly={readOnly}
          // SRC-D6: a taken syslog port is said under the Port field too, once a save is tried.
          fieldErrors={portError ? { port: portError } : undefined}
        />
        {!pull ? <PushRoleSection draft={draft} onChange={setDraft} readOnly={readOnly} routingMode={routingMode} /> : null}
        {pull ? (
          <FeedsSection
            draft={draft}
            onChange={setDraft}
            showValidation={showValidation}
            routingMode={routingMode}
            onCheckPattern={readOnly ? undefined : onCheckPattern}
            readOnly={readOnly}
          />
        ) : null}
        <FieldMappingSection draft={draft} onChange={setDraft} hints={hints} defaults={defaults} readOnly={readOnly} push={!pull} />
        <CorrelationSection draft={draft} onChange={setDraft} readOnly={readOnly} />
        {/* `source` is the stored source: straight after a save, the one the save returned (the
            page reads it until its list reload lands, ruling I19; NEW-SEV-2). */}
        <SeveritySection draft={draft} onChange={setDraft} readOnly={readOnly} push={!pull} saved={source} />
      </div>

      {!readOnly ? (
        // The save bar is one sticky, opaque hairline bar (ui-standard "Forms"), as Settings' is.
        <div
          ref={saveBarRef}
          data-testid="source-save-bar"
          className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-2 rounded-lg border border-border bg-card px-3 py-2.5 shadow-sm"
        >
          <p className="mr-auto text-sm text-muted-foreground" aria-live="polite">
            {dirty ? 'Unsaved changes' : 'No unsaved changes'}
          </p>
          <Button type="button" variant="ghost" onClick={onDiscard} disabled={!dirty || saving}>
            <RotateCcw className="size-4" aria-hidden />
            Discard changes
          </Button>
          <Button type="button" variant="outline" onClick={() => setTestOpen(true)} disabled={saving}>
            <Beaker className="size-4" aria-hidden />
            Test changes
          </Button>
          <Button type="button" onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? <LoadingGlyph size="sm" className="size-4" /> : <Save className="size-4" aria-hidden />}
            Save
          </Button>
        </div>
      ) : null}

      <SideSheet kind="task" open={testOpen} onOpenChange={setTestOpen}>
        <SideSheetContent width="xl" className="flex flex-col gap-0 overflow-hidden p-0">
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle>Test changes</SheetTitle>
            <SheetDescription>
              Tests these settings as they are now, before saving. A draft test is never stored. Fixes change the draft.
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {draftTarget ? (
              <TestPanel
                target={draftTarget}
                name={draft.displayName || source.id}
                typeLabel={typeLabel}
                sourceType={source.source_type}
                canManage={canManage}
                autoRun
                feeds={draft.feeds.map((f) => ({ id: f.id, label: f.label || f.pattern }))}
                onFix={(fix) => {
                  setDraft(applyFix(draft, fix));
                  toast.success(`${fix.label}: applied to the draft. Save to keep it.`);
                }}
              />
            ) : null}
          </div>
        </SideSheetContent>
      </SideSheet>
    </div>
  );
}

export default ConfigurationTab;
