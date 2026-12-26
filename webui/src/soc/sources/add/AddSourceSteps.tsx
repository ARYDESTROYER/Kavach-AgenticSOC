/**
 * Round 19 SRC (sources SPEC 5.4, F1, F2, F7; D40): the stepped Add source flow, shared by
 * the Sources page's task sheet and the setup wizard.
 *
 * Pull: 1 Choose a connector, 2 Connect, 3 Test (runs by itself), 4 Choose data, 5 Map
 * fields, 6 Review and save. Only a key with more access than Agentic SOC allows blocks the
 * way forward (D9); any other failure offers "Save without a passing test", which saves the
 * source turned off. Push: 1 Choose, 2 Configure, 3 Field mapping (optional), 4 Review and
 * save (the address is shown), 5 Check delivery (the receiver checks, a test event, listen
 * for the next event, and a parse preview of a pasted payload with "Use these mappings").
 *
 * One atomic save; a 422 refusal returns to Connect with the server's findings and nothing
 * saved. Every server string is plain text (#9).
 *
 * Round 21 (SRC SPEC 6.2): the first step also lists vendor presets. Choosing one fills the
 * draft from the preset (every value visible and editable before the save, SRC-D1), opens
 * Connect or Configure with "Started from the {name} preset" and the sender's steps, adds the
 * push role control, the syslog port line and the sample preview, and the Review rows. A save
 * the server refuses for a preset key returns to the step that holds the key.
 */
import * as React from 'react';
import { ArrowLeft, ArrowRight, Copy, ExternalLink, Radio, Save, Send } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { parsePreview, runSourceTestGroup, sourceRefusal } from '@/lib/api-sources';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { docsArticleUrl } from '@/lib/docs-url';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';
import type { ConnectorManifest, ConnectorPreset, SourceInstance, SourceRevision } from '@/lib/types';
import type { ReceiverParseResult } from '@/lib/types-sources';
import { LoadingGlyph, LoadingState } from '@/design-system/loading';
import { Callout } from '@/design-system/callout';
import { useTimeFormat } from '@/soc/appearance';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Textarea } from '@/ui/textarea';

import {
  applyFix,
  applySuggestions,
  draftConfig,
  draftFrom,
  draftKey,
  draftProblems,
  draftSecrets,
  emptyFeed,
  manifestDefault,
  manifestIsElasticFamily,
  manifestIsPull,
  MAPPING_KEYS,
  MAPPING_LABEL,
  newSourceId,
  syslogListener,
  syslogPortProblem,
  type FeedRole,
  type MappingKey,
  type SourceDraft,
} from '../draft';
import { applyPreset, evidenceFieldsSentence, plainDraft, presetById, serverHasPresets } from '../presets';
import { saveDraft } from '../save';
import { ConnectionSection, ingestAddress } from '../sections/ConnectionSection';
import { FeedsSection, FEEDS_INTRO, type PatternCheckResult } from '../sections/FeedsSection';
import { applyMappingSuggestions, FieldMappingSection } from '../sections/FieldMappingSection';
import { fieldHintsFrom } from '../sections/hints';
import { SeveritySection } from '../sections/OtherSections';
import { pushRole, PushRoleSection } from '../sections/PushRoleSection';
import { SectionLevelContext } from '../sections/SectionShell';
import { TestPanel, useTestSession } from '../test/TestPanel';
import { runOverall, type TestRunState } from '../test/useSourceTestRun';
import { ConnectorPicker } from '@/soc/components/ConnectorPicker';
import { ParsedEventItem, parsedSummary, ParsePreviewPanel } from './ParsePreviewPanel';
import { PresetSetup } from './PresetSetup';

type PullStep = 'choose' | 'connect' | 'test' | 'data' | 'map' | 'review';
type PushStep = 'choose' | 'configure' | 'mapping' | 'review' | 'delivery';
type Step = PullStep | PushStep;

const PULL_STEPS: { id: PullStep; name: string }[] = [
  { id: 'choose', name: 'Choose a connector' },
  { id: 'connect', name: 'Connect' },
  { id: 'test', name: 'Test' },
  { id: 'data', name: 'Choose data' },
  { id: 'map', name: 'Map fields' },
  { id: 'review', name: 'Review and save' },
];
const PUSH_STEPS: { id: PushStep; name: string }[] = [
  { id: 'choose', name: 'Choose a connector' },
  { id: 'configure', name: 'Configure' },
  { id: 'mapping', name: 'Field mapping' },
  { id: 'review', name: 'Review and save' },
  { id: 'delivery', name: 'Check delivery' },
];

const TOO_POWERFUL = 'more access than Agentic SOC allows';

export interface AddSourceStepsProps {
  connectors: ConnectorManifest[];
  existingIds: string[];
  /** A saved source to edit (the wizard's "Edit"): opens on Connect with its values. */
  existing?: SourceInstance | null;
  defaultPrimary?: boolean;
  /** After a save: the saved id and the server's answer (`demoted`, ruling I47, included). */
  onSaved: (id: string, response: { sources?: SourceInstance[]; demoted?: SourceRevision[] }, forceDisabled: boolean) => void;
  /** Whether the flow holds something unsaved (for the discard prompt). */
  onDirtyChange?: (dirty: boolean) => void;
  /** The step heading level (the sheet uses h2, the wizard h3). */
  headingLevel?: 2 | 3;
  /** Round 21: the saved sources, so two syslog sources never take one port (SRC-D6). */
  sources?: SourceInstance[];
  /** `events_routing.mode`, so the Events help says how this deployment routes (absent: signal). */
  routingMode?: string | null;
}

function alertShareWhy(state: TestRunState, feedId: string, role: FeedRole): string | null {
  const ev = state.checks.C14?.evidence as { feeds?: { feed_id: string; total?: number; kinds?: Record<string, number> }[] } | undefined;
  const feed = ev?.feeds?.find((f) => f.feed_id === feedId) ?? ev?.feeds?.[0];
  if (!feed || !feed.total) return null;
  const kinds = feed.kinds ?? {};
  const pct = Math.round((((Number(kinds.alert) || 0) + (Number(kinds.signal) || 0)) / feed.total) * 100);
  const word = role === 'alerts' ? 'Alerts' : role === 'events' ? 'Events' : 'Ignore';
  return `Suggested: ${word}, because ${pct}% of documents are event.kind: alert.`;
}

/**
 * What the flow's conflict alert says when a save is refused as `source_changed`: someone changed
 * the source after the flow opened or saved it, or (ruling I48) removed it, which a save never
 * undoes.
 */
function conflictSentence(removed: boolean): string {
  return removed
    ? 'Someone removed this source after you opened it, so nothing was saved.'
    : 'Someone changed this source after you opened it. Close this and open it again.';
}

/**
 * SRC-D6, section 10: a syslog source receives nothing until the backend publishes its port,
 * which a Compose override does (the frozen base publishes none of the preset ports).
 */
export function PublishPortLine({ draft, manifest }: { draft: SourceDraft; manifest: ConnectorManifest }) {
  if (manifest.source_type !== 'syslog') return null;
  const listener = syslogListener(draft.config, manifest);
  return (
    <p className="text-sm text-foreground" data-testid="publish-port-line">
      Senders reach this source only once the Agentic SOC backend publishes {listener.socket === 'udp' ? 'UDP' : 'TCP'} port{' '}
      {listener.port}.{' '}
      <a
        href={docsArticleUrl('sources/http-syslog/#publish-the-port', CONSOLE_RELEASE_IDENTITY.version)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        How to publish the port
        <ExternalLink className="size-3.5" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </p>
  );
}

export function AddSourceSteps({
  connectors,
  existingIds,
  existing,
  defaultPrimary,
  onSaved,
  onDirtyChange,
  headingLevel = 2,
  sources,
  routingMode,
}: AddSourceStepsProps) {
  const initialManifest = existing ? connectors.find((c) => c.source_type === existing.source_type) ?? null : null;
  const [manifest, setManifest] = React.useState<ConnectorManifest | null>(initialManifest);
  const [draft, setDraftState] = React.useState<SourceDraft | null>(() =>
    initialManifest ? { ...draftFrom(initialManifest, existing), isPrimary: existing?.is_primary ?? Boolean(defaultPrimary) } : null,
  );
  const [step, setStep] = React.useState<Step>(existing ? (manifestIsPull(initialManifest, existing) ? 'connect' : 'configure') : 'choose');
  const [idEdited, setIdEdited] = React.useState(Boolean(existing));
  const [showValidation, setShowValidation] = React.useState(false);
  const [refusal, setRefusal] = React.useState<{ message: string; findings: string[]; remediation: string | null } | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [forceDisabled, setForceDisabled] = React.useState(false);
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const [savedResponse, setSavedResponse] = React.useState<{ sources?: SourceInstance[]; demoted?: SourceRevision[] }>({});
  // Ruling I49: the source as this flow's own last save stored it, so Save mappings sends the
  // revision that save returned and a change someone else saved since is refused.
  const [savedSource, setSavedSource] = React.useState<SourceInstance | null>(null);
  const [deploymentAvailable, setDeploymentAvailable] = React.useState(false);
  const [runState, setRunState] = React.useState<TestRunState | null>(null);
  // Round 21: the preset a new source started from (a saved source shows its own, closed).
  const [preset, setPreset] = React.useState<ConnectorPreset | null>(() =>
    existing ? presetById(connectors, existing.source_type, existing.config?.preset_id) : null,
  );
  const [presetError, setPresetError] = React.useState<string | null>(null);
  const [recordsError, setRecordsError] = React.useState<string | null>(null);
  const [mapError, setMapError] = React.useState<string | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  // NP-SRC-V1-1: the flow's failure alert sits at the top of the step, and Save source and
  // Save mappings at the bottom, so each failure shown brings the alert into view and moves
  // focus to it (a count, so the same sentence a second time does so again).
  const failureRef = React.useRef<HTMLDivElement>(null);
  const [failureShown, setFailureShown] = React.useState(0);
  const showFailure = React.useCallback((sentence: string) => {
    setFailure(sentence);
    setFailureShown((n) => n + 1);
  }, []);
  React.useEffect(() => {
    if (!failureShown) return;
    failureRef.current?.scrollIntoView?.({ block: 'nearest' });
    failureRef.current?.focus({ preventScroll: true });
  }, [failureShown]);
  const sendCeiling = serverHasPresets(connectors);
  const Heading = headingLevel === 2 ? 'h2' : 'h3';

  const pull = manifestIsPull(manifest, existing ?? undefined);
  const steps: { id: Step; name: string }[] = pull ? PULL_STEPS : PUSH_STEPS;
  const index = Math.max(0, steps.findIndex((s) => s.id === step));
  const initialKey = React.useRef('');

  const setDraft = React.useCallback((next: SourceDraft) => setDraftState(next), []);
  React.useEffect(() => {
    onDirtyChange?.(Boolean(manifest) && draftKey(draft) !== initialKey.current && !savedId);
  }, [draft, manifest, savedId, onDirtyChange]);

  React.useEffect(() => {
    let live = true;
    api
      .setupStatus()
      .then((s) => {
        if (live) setDeploymentAvailable(Boolean(s?.configured?.es_api_key));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Move focus to the step heading on each step change (never on first paint).
  const firstStep = React.useRef(true);
  React.useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const start = (m: ConnectorManifest, next: SourceDraft, chosen: ConnectorPreset | null) => {
    initialKey.current = draftKey(next);
    setManifest(m);
    setDraftState(next);
    setPreset(chosen);
    setIdEdited(false);
    setShowValidation(false);
    setRefusal(null);
    setFailure(null);
    setPresetError(null);
    setRecordsError(null);
    setMapError(null);
    setStep(manifestIsPull(m) ? 'connect' : 'configure');
  };
  const choose = (m: ConnectorManifest) => {
    const fresh = draftFrom(m, null);
    start(m, { ...fresh, id: newSourceId(m.display_name), isPrimary: Boolean(defaultPrimary) && manifestIsPull(m) }, null);
  };
  // Round 21 (SRC-D1): the preset's seeds go into the draft, where the person sees them all.
  const choosePreset = (p: ConnectorPreset, m: ConnectorManifest) => {
    const fresh = { ...draftFrom(m, null), isPrimary: Boolean(defaultPrimary) && manifestIsPull(m) };
    start(m, { ...applyPreset(fresh, p, m), id: newSourceId(p.name) }, p);
  };
  // "Use the plain connector instead": the bare connector, the id kept.
  const usePlain = () => {
    if (!manifest || !draft || !preset) return;
    setDraftState(plainDraft(draft, preset, manifest));
    setPreset(null);
    // The button leaves with its callout: focus goes to the step heading, not the sheet (SRC2 X6).
    window.requestAnimationFrame(() => headingRef.current?.focus());
  };

  // A refused records list field takes focus where the person fixes it (SRC SPEC 6.2).
  React.useEffect(() => {
    if (!recordsError || (step !== 'connect' && step !== 'configure')) return;
    rootRef.current?.querySelector<HTMLElement>('[id$="-records_path"]')?.focus();
  }, [recordsError, step]);

  // The draft test (the Test step, Check pattern and Test again).
  const testTarget = React.useMemo(() => {
    if (!manifest || !draft || !pull) return null;
    return {
      kind: 'draft' as const,
      push: false,
      sourceId: existing?.id ?? null,
      sourceType: manifest.source_type,
      config: draftConfig(draft, manifest),
      secrets: draftSecrets(draft),
      useDeployment: draft.useDeployment,
    };
    // Every run reads the draft as it is now (SRC-X3): a fix applied in the Test step, or
    // an edit in Choose data or Map fields, is what "Test again" sends.
  }, [manifest, draft, pull, existing?.id]);
  const session = useTestSession(testTarget);
  const hints = React.useMemo(() => fieldHintsFrom(session.controller.state.checks), [session.controller.state.checks]);

  const checkPattern = async (pattern: string): Promise<PatternCheckResult> => {
    if (!manifest || !draft) return { ok: false, sentence: '' };
    try {
      const res = await runSourceTestGroup({
        group: 'indices',
        check: 'C6',
        source_id: existing?.id ?? null,
        source_type: manifest.source_type,
        config: draftConfig(draft, manifest),
        secrets: draftSecrets(draft),
        options: { patterns: [pattern], use_deployment: draft.useDeployment },
      });
      const c6 = res.checks.find((c) => c.id === 'C6');
      return c6 ? { ok: c6.status !== 'fail', sentence: c6.summary } : { ok: false, sentence: 'The pattern could not be checked.' };
    } catch (e) {
      const r = sourceRefusal(e);
      return { ok: false, sentence: r?.message ?? 'The pattern could not be checked.' };
    }
  };

  const toData = () => {
    if (!draft) return;
    const st = session.controller.state;
    let next = applySuggestions(draft, st.suggestions);
    if (!next.feeds.length) {
      const tested = (st.suggestions?.roles?.[''] as FeedRole | undefined) ?? null;
      // Round 21: with no suggestion from the test, a pull preset's role is pre-selected.
      const fromPreset = !tested && preset && manifestIsPull(manifest) ? (preset.role as FeedRole) : null;
      const role = tested ?? fromPreset;
      const feed = emptyFeed(next.pattern.trim(), role);
      const why = tested ? alertShareWhy(st, '', tested) : fromPreset && preset ? `Suggested by the ${preset.name} preset.` : null;
      next = {
        ...next,
        feeds: [{ ...feed, suggested: role, suggestedWhy: why }],
      };
    }
    setDraftState(next);
    setStep('data');
  };

  const save = async () => {
    if (!manifest || !draft) return;
    setFailure(null);
    setRefusal(null);
    setPresetError(null);
    setRecordsError(null);
    setMapError(null);
    const problems = draftProblems(draft, manifest, existing?.configured_secrets ?? [], existing?.config, sources);
    if (problems.length) {
      setShowValidation(true);
      return;
    }
    setSaving(true);
    try {
      const response = await saveDraft(draft, manifest, { existing: existing ?? null, forceDisabled });
      // The key check names the source it is about (SRC-X18).
      if (response.key_check?.sentence) {
        toast.message(`'${draft.displayName.trim() || manifest.display_name}' saved. ${response.key_check.sentence}`);
      }
      initialKey.current = draftKey(draft);
      if (pull) {
        onSaved(draft.id, response, forceDisabled);
      } else {
        setSavedId(draft.id);
        setSavedResponse(response);
        setSavedSource(response.sources?.find((s) => s.id === draft.id) ?? null);
        setStep('delivery');
      }
    } catch (error) {
      const r = sourceRefusal(error);
      if (r?.code === 'source_key_too_powerful') {
        setRefusal({ message: r.message, findings: r.findings, remediation: r.remediation });
        setStep(pull ? 'connect' : 'configure');
      } else if (r?.code === 'source_changed') {
        showFailure(conflictSentence(r.removed));
      } else if (r?.code === 'source_preset_unknown') {
        // The catalogue's error line (SRC SPEC 6.2): choose again.
        setPresetError(r.message);
        setStep('choose');
      } else if (r?.code === 'source_records_path_invalid') {
        setRecordsError(r.message);
        setStep(pull ? 'connect' : 'configure');
      } else if (r?.code === 'source_severity_map_invalid') {
        setMapError(r.message);
        setStep(pull ? 'map' : 'mapping');
      } else {
        showFailure(r?.message ?? (error instanceof Error ? error.message : 'The source could not be saved.'));
      }
    } finally {
      setSaving(false);
    }
  };

  if (!connectors.length) {
    return <LoadingState layout="panel" shape="rows" shapeRows={6} label="Loading the connector catalogue" />;
  }

  const stepName = steps[index]?.name ?? '';
  const problems = manifest && draft ? draftProblems(draft, manifest, existing?.configured_secrets ?? [], existing?.config, sources) : [];
  const portProblem = manifest && draft ? syslogPortProblem(draft, manifest, sources) : null;
  const idTaken = Boolean(draft && !existing && existingIds.includes(draft.id));
  const idInvalid = Boolean(draft && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(draft.id));

  /* ---------------------------------------------------------- the footer --- */
  const back = () => {
    if (index <= 0) return;
    if (existing && index <= 1) return;
    setStep(steps[index - 1].id);
  };
  let primary: React.ReactNode = null;
  let secondary: React.ReactNode = null;
  const testDone = runState && runState.status !== 'running' && runState.status !== 'idle';
  const overall = runState && testDone ? runOverall(runState, false) : null;
  const d9 = Boolean(runState?.stopReason?.includes(TOO_POWERFUL));
  if (step === 'connect' || step === 'configure') {
    const blocked = !draft || idTaken || idInvalid || !draft.displayName.trim() || Boolean(portProblem);
    // A blocked step says where: a taken port moves focus to the Port field, whose error is read out.
    const stop = () => {
      setShowValidation(true);
      if (portProblem) rootRef.current?.querySelector<HTMLElement>('[data-field-key="port"] input')?.focus();
    };
    primary =
      step === 'connect' ? (
        <Button type="button" onClick={() => (blocked ? stop() : setStep('test'))}>
          Test connection
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : (
        <Button type="button" onClick={() => (blocked ? stop() : setStep('mapping'))}>
          Continue
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      );
  } else if (step === 'test') {
    if (!testDone) primary = <Button type="button" disabled>Testing</Button>;
    else if (d9) primary = <p className="text-sm font-medium text-critical-text">Replace the key before continuing.</p>;
    else if (overall === 'ready')
      primary = (
        <Button type="button" onClick={toData}>
          Continue
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      );
    else if (overall === 'warnings')
      primary = (
        <Button type="button" onClick={toData}>
          Continue with warnings
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      );
    else {
      primary = (
        <Button type="button" onClick={() => void session.controller.run()}>
          Test again
        </Button>
      );
      secondary = (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            // Saved turned off, as entered: no feeds yet, so no role is guessed (D40).
            setForceDisabled(true);
            setStep('review');
          }}
        >
          Save without a passing test
        </Button>
      );
    }
  } else if (step === 'data') {
    primary = (
      <Button
        type="button"
        onClick={() => {
          const missing = draft?.feeds.some((f) => f.enabled && f.pattern.trim() && f.role == null);
          if (missing || !draft?.feeds.some((f) => f.pattern.trim())) setShowValidation(true);
          else setStep('map');
        }}
      >
        Continue
        <ArrowRight className="size-4" aria-hidden />
      </Button>
    );
  } else if (step === 'map' || step === 'mapping') {
    primary = (
      <Button type="button" onClick={() => setStep('review')}>
        Continue
        <ArrowRight className="size-4" aria-hidden />
      </Button>
    );
    if (step === 'map')
      secondary = (
        <Button type="button" variant="outline" onClick={() => void session.controller.rerunGroups(['indices', 'data'])} disabled={session.controller.state.status === 'running'}>
          Test again
        </Button>
      );
  } else if (step === 'review') {
    primary = (
      <Button type="button" onClick={() => void save()} disabled={saving}>
        {saving ? <LoadingGlyph size="sm" className="size-4" /> : <Save className="size-4" aria-hidden />}
        Save source
      </Button>
    );
  } else if (step === 'delivery' && savedId) {
    primary = (
      <Button type="button" onClick={() => onSaved(savedId, savedResponse, false)}>
        Done
      </Button>
    );
  }

  return (
    <SectionLevelContext.Provider value={headingLevel === 2 ? 3 : 4}>
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {manifest ? (
          // Round 21 (KGD review KX-6): nested under a host's own steps (the setup wizard,
          // heading level 3), the flow names its step in line and leaves its rail out, so its
          // form keeps the width a key guide's picture viewer needs (KGD-D14).
          <ol className={cn('hidden w-56 shrink-0 space-y-1 border-r border-border p-4', headingLevel === 2 && 'lg:block')} aria-label="Steps">
            {steps.map((s, i) => (
              <li
                key={s.id}
                aria-current={i === index ? 'step' : undefined}
                className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm', i === index ? 'bg-muted font-medium text-foreground' : i < index ? 'text-foreground' : 'text-muted-foreground')}
              >
                <span className={cn('inline-flex size-5 items-center justify-center rounded-full border text-xs tabular-nums', i <= index ? 'border-primary text-primary' : 'border-border')}>
                  {i + 1}
                </span>
                {s.name}
              </li>
            ))}
          </ol>
        ) : null}
        <div ref={rootRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          <div className="space-y-1">
            {manifest ? (
              <p className="text-xs text-muted-foreground">
                Step {index + 1} of {steps.length}
                <span className={headingLevel === 2 ? 'lg:hidden' : undefined}>: {stepName}</span>
              </p>
            ) : null}
            <Heading ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-foreground focus-visible:outline-none">
              {stepName}
            </Heading>
          </div>

          {refusal ? (
            <Alert variant="destructive" role="alert">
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
            <Alert ref={failureRef} tabIndex={-1} variant="destructive" role="alert" className="scroll-mt-4 focus-visible:outline-none">
              <AlertTitle>The source could not be saved.</AlertTitle>
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          ) : null}

          {step === 'choose' ? (
            <div className="space-y-4">
              {presetError ? (
                <Callout intent="error" title="That preset could not be used.">
                  {presetError}
                </Callout>
              ) : null}
              <ConnectorPicker
                connectors={connectors}
                onSelect={choose}
                onSelectPreset={choosePreset}
                headingLevel={headingLevel === 2 ? 3 : 4}
              />
            </div>
          ) : null}

          {(step === 'connect' || step === 'configure') && manifest && draft ? (
            <div className="space-y-5">
              {preset ? (
                <PresetSetup
                  preset={preset}
                  saved={Boolean(existing)}
                  onPlain={existing ? undefined : usePlain}
                  headingLevel={headingLevel === 2 ? 3 : 4}
                />
              ) : null}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="add-name">Display name</Label>
                  <Input
                    id="add-name"
                    value={draft.displayName}
                    onChange={(e) => {
                      const displayName = e.target.value;
                      setDraftState({ ...draft, displayName, id: idEdited ? draft.id : newSourceId(displayName || manifest.display_name) });
                    }}
                    aria-invalid={(showValidation && !draft.displayName.trim()) || undefined}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="add-id">Source ID</Label>
                  <Input
                    id="add-id"
                    className="font-mono text-sm"
                    value={draft.id}
                    disabled={Boolean(existing)}
                    onChange={(e) => {
                      setIdEdited(true);
                      setDraftState({ ...draft, id: e.target.value.trim().toLowerCase() });
                    }}
                    aria-describedby="add-id-help"
                    aria-invalid={idTaken || idInvalid || undefined}
                  />
                  <p id="add-id-help" className={cn('text-xs', idTaken || idInvalid ? 'text-critical-text' : 'text-muted-foreground')}>
                    {idTaken
                      ? 'Another source already uses this ID.'
                      : idInvalid
                        ? 'Use lower-case letters, digits, hyphens and underscores, up to 64 characters.'
                        : 'Used in links and the API. It cannot be changed later.'}
                  </p>
                </div>
              </div>
              <ConnectionSection
                manifest={manifest}
                draft={draft}
                onChange={setDraft}
                configuredSecrets={existing?.configured_secrets ?? []}
                secretLost={[]}
                showValidation={showValidation}
                deploymentAvailable={deploymentAvailable && manifestIsElasticFamily(manifest)}
                savedId={existing?.id ?? null}
                // SRC-D6: the taken port is said under the Port field, which it marks invalid.
                fieldErrors={portProblem ? { port: portProblem.sentence } : undefined}
              />
              {recordsError ? (
                <Callout intent="error" title="Records list field">
                  {recordsError}
                </Callout>
              ) : null}
              <PublishPortLine draft={draft} manifest={manifest} />
              {!pull ? <PushRoleSection draft={draft} onChange={setDraft} routingMode={routingMode} /> : null}
              {pull ? (
                <div className="space-y-1.5">
                  <Label htmlFor="add-pattern">Index pattern to test</Label>
                  <Input
                    id="add-pattern"
                    className="font-mono text-sm"
                    value={draft.feeds.length ? draft.feeds.map((f) => f.pattern).join(',') : draft.pattern}
                    disabled={draft.feeds.length > 0}
                    placeholder={manifestDefault(manifest, 'data_view_pattern') || 'logs-*'}
                    onChange={(e) => setDraftState({ ...draft, pattern: e.target.value })}
                    aria-describedby="add-pattern-help"
                  />
                  <p id="add-pattern-help" className="text-xs text-muted-foreground">
                    The indices the test reads. You choose feeds and their roles after the test.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 'test' && manifest && draft ? (
            <TestPanel
              session={session}
              target={testTarget}
              name={draft.displayName || manifest.display_name}
              typeLabel={manifest.display_name}
              sourceType={manifest.source_type}
              canManage
              compact
              autoRun
              headingLevel={headingLevel === 2 ? 3 : 4}
              hideRun
              onStateChange={setRunState}
              onFix={(fix) => {
                setDraftState((d) => (d ? applyFix(d, fix) : d));
                toast.success(`${fix.label}: applied. It is saved with the source.`);
              }}
            />
          ) : null}
          {step === 'test' && testDone && !d9 && overall === 'problems' ? (
            <p className="text-sm text-muted-foreground">
              You can save the source turned off and test it again when the cluster is reachable.
            </p>
          ) : null}

          {step === 'data' && draft ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{FEEDS_INTRO}. Each feed needs a role.</p>
              <FeedsSection
                draft={draft}
                onChange={setDraft}
                showValidation={showValidation}
                routingMode={routingMode}
                onCheckPattern={checkPattern}
                bare
              />
            </div>
          ) : null}

          {(step === 'map' || step === 'mapping') && draft && manifest ? (
            <div className="space-y-5">
              {step === 'mapping' ? (
                <p className="text-sm text-muted-foreground">Optional. Blank fields use the defaults. You can paste a sample record to fill them.</p>
              ) : null}
              <FieldMappingSection
                draft={draft}
                onChange={setDraft}
                hints={hints}
                defaults={Object.fromEntries(MAPPING_KEYS.map((k) => [k, manifestDefault(manifest, k)])) as Partial<Record<MappingKey, string>>}
                bare
                push={!pull}
              />
              <SeveritySection
                draft={draft}
                onChange={setDraft}
                suggested={session.controller.state.suggestions?.severity_scale_max ?? null}
                push={!pull}
                mapError={mapError}
              />
              {step === 'mapping' ? (
                <ParsePreviewPanel
                  manifest={manifest}
                  draft={draft}
                  preset={preset}
                  sendCeiling={sendCeiling}
                  headingLevel={headingLevel === 2 ? 3 : 4}
                  onUseSuggestions={(suggestions) => {
                    const { draft: next, filled } = applyMappingSuggestions(draft, suggestions);
                    setDraftState(next);
                    toast.success(filled.length ? `Filled ${filled.length} mappings.` : 'No empty mapping matched this payload.');
                  }}
                />
              ) : null}
            </div>
          ) : null}

          {step === 'review' && draft && manifest ? (
            <ReviewStep
              draft={draft}
              manifest={manifest}
              runState={runState}
              forceDisabled={forceDisabled}
              problems={showValidation ? problems.map((p) => p.sentence) : []}
              preset={existing ? null : preset}
            />
          ) : null}

          {step === 'delivery' && savedId && manifest && draft ? (
            <DeliveryStep
              sourceId={savedId}
              manifest={manifest}
              draft={draft}
              setDraft={setDraft}
              preset={preset}
              saved={savedSource}
              onMappingsSaved={(source) => {
                setFailure(null);
                if (source) setSavedSource(source);
              }}
              onRefused={(removed) => showFailure(conflictSentence(removed))}
            />
          ) : null}
        </div>
      </div>

      {manifest ? (
        // A sheet is solid (ui-standard "Materials"): its sticky footer is the sheet's own
        // opaque fill, never a translucent blur.
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-3 sm:px-5">
          <Button type="button" variant="ghost" onClick={back} disabled={index === 0 || (Boolean(existing) && index <= 1) || step === 'delivery'}>
            <ArrowLeft className="size-4" aria-hidden />
            Back
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {secondary}
            {primary}
          </div>
        </div>
      ) : null}
    </div>
    </SectionLevelContext.Provider>
  );
}

function ReviewStep({
  draft,
  manifest,
  runState,
  forceDisabled,
  problems,
  preset,
}: {
  draft: SourceDraft;
  manifest: ConnectorManifest;
  runState: TestRunState | null;
  forceDisabled: boolean;
  problems: string[];
  /** The preset a new source started from (its Review rows, SRC SPEC 6.2). */
  preset: ConnectorPreset | null;
}) {
  // The Windows preset's evidence row reads the global list it copies (SRC-D16); without the
  // settings read, the row still says what is copied.
  const extra = preset?.evidence_fields_extra ?? [];
  const [globalFields, setGlobalFields] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    if (!extra.length) return undefined;
    let live = true;
    api
      .getSettings()
      .then((res) => {
        const list: unknown = res?.prefs?.evidence_fields;
        if (live && Array.isArray(list)) setGlobalFields(list.filter((x): x is string => typeof x === 'string'));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [extra.length]);
  const pull = manifestIsPull(manifest);
  const overall = runState && runState.status !== 'idle' && runState.status !== 'running' ? runOverall(runState, false) : null;
  const url = typeof draft.config.es_url === 'string' ? draft.config.es_url : '';
  const mapped = MAPPING_KEYS.filter((k) => draft.mappings[k]);
  const rows: [string, React.ReactNode][] = [
    ['Name', draft.displayName || manifest.display_name],
    ['Source ID', <span key="id" className="font-mono text-xs">{draft.id}</span>],
    ['Connector', manifest.display_name],
  ];
  if (preset && draft.config.preset_id === preset.id) rows.push(['Started from', preset.name]);
  if (!pull) {
    const role = pushRole(draft);
    rows.push(['Records are', role === 'alerts' ? 'Alerts' : role === 'events' ? 'Events' : role === 'ignore' ? 'Ignored' : 'Not chosen']);
  }
  if (draft.severityScaleMax.trim()) rows.push(['Severity ladder maximum', draft.severityScaleMax.trim()]);
  if (preset && draft.config.preset_id === preset.id && extra.length) {
    const sentence = evidenceFieldsSentence(extra, globalFields);
    if (sentence) rows.push(['Evidence fields', sentence]);
  }
  if (manifestIsElasticFamily(manifest)) rows.push(['Address', draft.useDeployment ? "This deployment's Elasticsearch connection" : url || 'not set']);
  if (!pull && (manifest.source_type === 'webhook' || manifest.source_type === 'hec')) rows.push(['Address', <span key="a" className="break-all font-mono text-xs">{ingestAddress(draft.id)}</span>]);
  if (pull)
    rows.push([
      'Feeds',
      draft.feeds.length ? (
        <ul key="f" className="space-y-0.5">
          {draft.feeds.map((f) => (
            <li key={f.uid}>
              <span className="font-mono text-xs">{f.pattern}</span>: {f.role ? f.role[0].toUpperCase() + f.role.slice(1) : 'no role'}
              {f.enabled ? '' : ', turned off'}
            </li>
          ))}
        </ul>
      ) : (
        <span key="f" className="font-mono text-xs">{draft.pattern}</span>
      ),
    ]);
  rows.push(['Field mapping', mapped.length ? mapped.map((k) => `${MAPPING_LABEL[k]}: ${draft.mappings[k]}`).join(', ') : 'The defaults']);
  if (pull) rows.push(['Test', overall === 'ready' ? 'Ready' : overall === 'warnings' ? 'Works, with warnings' : overall === 'problems' ? 'Not ready' : 'Not run']);
  rows.push(['Saved', forceDisabled ? 'Turned off' : draft.enabled ? 'Turned on' : 'Turned off']);
  return (
    <div className="space-y-4">
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words text-foreground">{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      {forceDisabled ? (
        <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
          The source is saved turned off. Test it again when the cluster is reachable.
        </p>
      ) : null}
      {problems.length ? (
        <Alert variant="warning" role="alert">
          <AlertTitle>Fix these before saving</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------- Check delivery --- */

function DeliveryStep({
  sourceId,
  manifest,
  draft,
  setDraft,
  preset,
  saved,
  onMappingsSaved,
  onRefused,
}: {
  sourceId: string;
  manifest: ConnectorManifest;
  draft: SourceDraft;
  setDraft: (next: SourceDraft) => void;
  /** A preset source: its sample starts the payload box (SRC SPEC 6.2). */
  preset?: ConnectorPreset | null;
  /** Ruling I49: the source as the flow's own last save stored it (its revision guards Save mappings). */
  saved: SourceInstance | null;
  /** After Save mappings: the source that save stored (`null` when the answer did not carry it). */
  onMappingsSaved: (source: SourceInstance | null) => void;
  /** Save mappings refused as `source_changed`: the flow's conflict alert says so. */
  onRefused: (removed: boolean) => void;
}) {
  const t = useTimeFormat();
  const http = manifest.source_type === 'webhook' || manifest.source_type === 'hec';
  const target = React.useMemo(() => ({ kind: 'saved' as const, sourceId, push: true }), [sourceId]);
  const session = useTestSession(target);
  const [listening, setListening] = React.useState<{ left: number; result: string | null } | null>(null);
  const [payload, setPayload] = React.useState(preset?.sample ?? '');
  const [parsed, setParsed] = React.useState<ReceiverParseResult | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const [savingMappings, setSavingMappings] = React.useState(false);

  const listen = async () => {
    const start = (await api.sourcesHealth()).sources.find((r) => r.source_id === sourceId);
    const before = start?.last_event_millis ?? 0;
    for (let left = 60; left > 0; left -= 5) {
      setListening({ left, result: null });
      await new Promise((r) => window.setTimeout(r, 5000));
      const row = (await api.sourcesHealth()).sources.find((r) => r.source_id === sourceId);
      if ((row?.last_event_millis ?? 0) > before) {
        setListening({ left: 0, result: 'An event arrived.' });
        return;
      }
    }
    setListening({ left: 0, result: 'Nothing arrived in 60 seconds.' });
  };

  const preview = async () => {
    setParsing(true);
    try {
      setParsed(
        await parsePreview({
          source_id: sourceId,
          config: draftConfig(draft, manifest),
          payload,
          ...(preset?.sample_content_type && payload === preset.sample ? { content_type: preset.sample_content_type } : {}),
        }),
      );
    } catch (e) {
      const r = sourceRefusal(e);
      setParsed({ format: '', records: 0, events: [], suggestions: {}, truncated: false, error: r?.message ?? 'The payload could not be parsed.' });
    } finally {
      setParsing(false);
    }
  };

  const useMappings = () => {
    if (!parsed) return;
    const { draft: next, filled } = applyMappingSuggestions(draft, parsed.suggestions);
    setDraft(next);
    toast.success(filled.length ? `Filled ${filled.length} mappings. Save them to keep them.` : 'No empty mapping matched this payload.');
  };
  const saveMappings = async () => {
    setSavingMappings(true);
    try {
      // Ruling I49: built on the source as this flow's own last save stored it, never on one read
      // just now, so a change someone else saved to it since is refused instead of written over.
      const response = await saveDraft(draft, manifest, { existing: saved });
      onMappingsSaved(response.sources?.find((s) => s.id === sourceId) ?? null);
      toast.success('Mappings saved');
    } catch (e) {
      const r = sourceRefusal(e);
      if (r?.code === 'source_changed') onRefused(r.removed);
      else toast.error(r?.message ?? 'The mappings could not be saved.');
    } finally {
      setSavingMappings(false);
    }
  };

  const curl = exampleRequest(ingestAddress(sourceId), manifest.source_type, draft.config);
  const port = draft.config.port ?? 514;
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this host';
  return (
    <div className="space-y-5">
      {http ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Senders POST events to:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-muted px-2 py-1 font-mono text-xs">{ingestAddress(sourceId)}</code>
            <Button type="button" size="sm" variant="outline" onClick={async () => (await copyText(ingestAddress(sourceId))) && toast.success('Address copied')}>
              <Copy className="size-3.5" aria-hidden /> Copy
            </Button>
          </div>
          <CodeBlock value={curl} caption="Example request (placeholders, no secret)" wrap />
        </div>
      ) : manifest.source_type === 'syslog' ? (
        <div className="space-y-1">
          <p className="text-sm text-foreground">
            Senders send to {host}:{String(port)} over {String(draft.config.protocol ?? 'udp').toUpperCase()}.
          </p>
          <PublishPortLine draft={draft} manifest={manifest} />
        </div>
      ) : null}

      <TestPanel session={session} target={target} name={draft.displayName} typeLabel={manifest.display_name} sourceType={manifest.source_type} canManage autoRun compact headingLevel={3} />

      <div className="flex flex-wrap gap-2">
        {http ? (
          <Button type="button" variant="outline" onClick={() => void session.controller.rerunCheck('receiver', 'R3')}>
            <Send className="size-4" aria-hidden /> Send a test event
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={() => void listen()} disabled={Boolean(listening && listening.left > 0)}>
          <Radio className="size-4" aria-hidden /> Listen for the next event
        </Button>
      </div>
      {listening ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {listening.result ?? `Waiting for the next event, ${listening.left} s`}
        </p>
      ) : null}

      <div className="space-y-2 rounded-lg border border-border p-4">
        <Label htmlFor="parse-payload">Paste a sample payload</Label>
        <Textarea id="parse-payload" className="min-h-[7rem] font-mono text-xs" value={payload} onChange={(e) => setPayload(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void preview()} disabled={!payload.trim() || parsing}>
            Preview parse
          </Button>
          {parsed && Object.keys(parsed.suggestions).length ? (
            <Button type="button" variant="outline" onClick={useMappings}>
              Use these mappings
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={() => void saveMappings()} disabled={savingMappings}>
            Save mappings
          </Button>
        </div>
        {parsed ? (
          parsed.error ? (
            <p className="text-sm text-critical-text">{parsed.error}</p>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground">{parsedSummary(parsed)}</p>
              <ul className="space-y-1">
                {parsed.events.map((e, i) => (
                  <ParsedEventItem key={i} event={e} formatTime={t.eventTime} />
                ))}
              </ul>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

/**
 * The example request on Check delivery (SRC-X13): the header the receiver expects for its
 * authentication (none, Bearer, Splunk for HEC, or the HMAC signature header), with
 * placeholders and never a secret. HEC wraps the event in `{"event": ...}`.
 */
export function exampleRequest(address: string, sourceType: string, config: Record<string, unknown>): string {
  const mode = String(config.auth_mode ?? 'none').toLowerCase();
  const event = '{"message": "test", "event": {"kind": "alert"}}';
  const body = sourceType === 'hec' ? `{"event": ${event}}` : event;
  let auth = '';
  if (mode === 'bearer') auth = ` -H 'Authorization: ${sourceType === 'hec' ? 'Splunk' : 'Bearer'} <your token>'`;
  else if (mode === 'hmac') {
    const header = String(config.signature_header ?? '').trim() || 'X-Signature';
    auth = ` -H '${header}: <HMAC SHA-256 of the body, in hex>'`;
  }
  return `curl -X POST '${address}' -H 'Content-Type: application/json'${auth} -d '${body}'`;
}

export default AddSourceSteps;
