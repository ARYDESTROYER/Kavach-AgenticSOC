/**
 * First-run setup workspace.
 *
 * The wizard deliberately keeps account bootstrap in Login (POST /setup/account),
 * then guides an authenticated operator through four optional-but-honest stages:
 * workspace mode, data sources, AI runtime, and a readiness review. Secrets remain
 * write-only; all source/provider values render as plain text.
 */
import * as React from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Check,
  Circle,
  ClipboardCheck,
  Database,
  FlaskConical,
  KeyRound,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  ServerCog,
  ShieldCheck,
  Star,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import type {
  ConfiguredStatus,
  ConnectorManifest,
  ModelConfig,
  SecretsUpdate,
  SetupStatus,
  SourceInstance,
} from '@/lib/types';
import type { SourceSaveRequest } from '@/lib/api-sources';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { properName } from '@/lib/proper-names';

import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { Progress } from '@/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';

import { LoadingGlyph, LoadingState } from '@/design-system/loading';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { EmptyState } from '@/soc/components/EmptyState';
import { LoadError } from '@/soc/components/LoadError';
import type { SourceEditorProps } from '@/soc/sources/add/WizardSourceFlow';
import { useAuth } from '@/soc/auth';
import { isDemoActive, useDemo } from '@/soc/demo';
import { headingOf, useReturnFocus } from '@/soc/hooks/useReturnFocus';
import { prefetchChunks, retryingLoader } from '@/soc/lazy-retry';
import { skipToTarget } from '@/soc/skip-link';

import { canBePrimary, DEMO_MANAGED_REASON, PRIMARY_PULL_ONLY, primaryConfirmed } from './sources-primary';
import type { RuntimeReviewStageProps } from './wizard/RuntimeReviewSteps';
import { StepHeading } from './wizard/StepHeading';

/**
 * The Add a source flow is a large manifest-driven form that only an operator who opens it on
 * the Data sources stage ever sees, so it loads on demand instead of shipping with first
 * paint (this page is eager). The import fails soft: the wizard renders outside every
 * error boundary, so a chunk that cannot load (a redeploy, a proxy, going offline) shows
 * a reload notice instead of throwing.
 */
const SourceFlow = React.lazy(
  (): Promise<{ default: React.ComponentType<SourceEditorProps> }> =>
    import('@/soc/sources/add/WizardSourceFlow').then(
      (module) => ({ default: module.WizardSourceFlow }),
      () => ({ default: SourceFlowUnavailable }),
    ),
);

function SourceFlowUnavailable(_props: SourceEditorProps) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <span>The Add a source step could not load. Reload the page to try again.</span>
      <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}

/**
 * The AI runtime and review stages (their key fields, provider table and readiness rows)
 * load on demand too (Round 15, SPEC §3.1): first paint is the workspace stage. Once the
 * browser is idle after the wizard mounts, their chunk is prefetched into the HTTP cache
 * (a prefetch, never an import, as soc/lazy-retry.ts requires), so reaching either stage
 * normally shows no wait. All their state stays here; they only render it. One lazy
 * component serves both stages, so the second one reached renders at once. The open
 * retries a failed chunk once under a fresh URL (`retryingLoader`), and a chunk that
 * still cannot load shows a reload notice in both stages instead of throwing (a failed
 * module stays failed until a reload, as with the Add a source flow).
 */
const loadLaterSteps = retryingLoader(() => import('./wizard/RuntimeReviewSteps'));

/** The two stages' chunks, written in by the build (vite.config.ts `chunkListPlugin`). */
const LATER_STEP_CHUNKS = '__CHUNK_LIST:src/soc/pages/wizard/RuntimeReviewSteps.tsx__';

type StageRef = { headingRef: React.RefObject<HTMLHeadingElement> };

const LaterStage = React.lazy(
  (): Promise<{ default: React.ComponentType<RuntimeReviewStageProps> }> =>
    loadLaterSteps().then(
      (module) => ({ default: module.RuntimeReviewStage }),
      () => ({ default: StepUnavailable }),
    ),
);

function StepUnavailable({ headingRef }: StageRef) {
  return (
    <div>
      <StepHeading
        headingRef={headingRef}
        title="This step could not load"
        description="Reload the page to try again."
      />
      <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}

/**
 * Hosts a stage that loads on demand. When its chunk is not loaded yet, its heading mounts
 * after the fallback, once the step change's focus effect has found no heading, so it
 * takes focus here as it mounts (just as that effect focuses it when the chunk is loaded).
 */
function LazyStep({ headingRef, children }: StageRef & { children: React.ReactNode }) {
  return (
    <React.Suspense fallback={<LoadingState label="Loading this step" layout="panel" />}>
      <FocusOnMount headingRef={headingRef}>{children}</FocusOnMount>
    </React.Suspense>
  );
}

function FocusOnMount({ headingRef, children }: StageRef & { children: React.ReactNode }) {
  React.useLayoutEffect(() => {
    headingRef.current?.focus();
  }, [headingRef]);
  return <>{children}</>;
}

type StepState = 'current' | 'ready' | 'attention' | 'available';
type PendingNavigation = { kind: 'step'; step: number } | { kind: 'exit' };

const STEPS: Array<{
  key: string;
  title: string;
  shortTitle: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    key: 'workspace',
    title: 'Choose your workspace',
    shortTitle: 'Workspace',
    description: 'Start with isolated sample activity or connect a live environment.',
    icon: ShieldCheck,
  },
  {
    key: 'sources',
    title: 'Connect data sources',
    shortTitle: 'Data sources',
    description: 'Add the systems that produce the security telemetry you want to triage.',
    icon: Database,
  },
  {
    key: 'runtime',
    title: 'Connect an AI runtime',
    shortTitle: 'AI runtime',
    description: 'Add a provider key so the AI agent can investigate cases.',
    icon: KeyRound,
  },
  {
    key: 'review',
    title: 'Review and launch',
    shortTitle: 'Review & launch',
    description: 'See what is ready now and what can be configured after launch.',
    icon: ClipboardCheck,
  },
];

export interface WizardProps {
  onComplete: () => void;
  /** Present only when Settings re-runs the wizard. */
  onExit?: () => void;
}

export default function Wizard({ onComplete, onExit }: WizardProps) {
  const [step, setStep] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [bootError, setBootError] = React.useState<unknown>(null);
  const [finishError, setFinishError] = React.useState<unknown>(null);
  const [finishing, setFinishing] = React.useState(false);
  const [status, setStatus] = React.useState<SetupStatus | null>(null);
  // The default investigation provider (authenticated settings read), for "Add a key for".
  const [defaultProvider, setDefaultProvider] = React.useState<string>();
  const [connectors, setConnectors] = React.useState<ConnectorManifest[]>([]);
  const [sources, setSources] = React.useState<SourceInstance[]>([]);
  const [sourceEditorOpen, setSourceEditorOpen] = React.useState(false);
  // The source whose Make primary is in flight on the Data sources step. It lives here, not in
  // the step, so a step left and opened again while the save runs still knows (NP-SRC-P10-V1-1).
  const [primaryBusyId, setPrimaryBusyId] = React.useState<string | null>(null);
  const [pendingNavigation, setPendingNavigation] = React.useState<PendingNavigation | null>(
    null,
  );
  const [confirmLiveMode, setConfirmLiveMode] = React.useState(false);
  const [transitionBusy, setTransitionBusy] = React.useState(false);

  const [keyValues, setKeyValues] = React.useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = React.useState(false);
  const [keysError, setKeysError] = React.useState<unknown>(null);
  const [keysNotice, setKeysNotice] = React.useState<string | null>(null);

  const { authEnabled, hasPermission } = useAuth();
  const { status: demoStatus, refresh: refreshDemo } = useDemo();
  const canManageDemo = !authEnabled || hasPermission('demo', 'manage');

  const [demoMode, setDemoMode] = React.useState(false);
  const [demoBusy, setDemoBusy] = React.useState(false);
  const [demoError, setDemoError] = React.useState<unknown>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  // The two confirmations open from state, not from a Radix trigger, so each hands focus
  // back to what opened it when cancelled (SPEC §3.3, WCAG 2.4.3). A confirmed step change
  // hands it to the new stage's heading instead.
  const navigationOpener = useReturnFocus();
  const liveModeOpener = useReturnFocus();
  const modeGroupRef = React.useRef<HTMLDivElement>(null);
  const completedRef = React.useRef(false);
  const transitionLockRef = React.useRef(false);

  const runTransition = React.useCallback(async (work: () => Promise<void>) => {
    if (transitionLockRef.current) return;
    transitionLockRef.current = true;
    setTransitionBusy(true);
    try {
      await work();
    } finally {
      transitionLockRef.current = false;
      setTransitionBusy(false);
    }
  }, []);

  React.useEffect(() => {
    setDemoMode(isDemoActive(demoStatus));
  }, [demoStatus]);

  const loadWizard = React.useCallback(async () => {
    setLoading(true);
    setBootError(null);
    try {
      const [nextStatus, nextConnectors, nextSources] = await Promise.all([
        api.setupStatus(),
        api.listConnectors(),
        api.listSources(),
      ]);
      setStatus(nextStatus);
      setConnectors(nextConnectors.connectors);
      setSources(nextSources.sources);
    } catch (error) {
      setBootError(error);
    } finally {
      setLoading(false);
    }
    // Optional: without it the key notice leaves out the provider sentence. Named only
    // when the router and the investigator use the same provider: otherwise it may name
    // one whose key is already set while the other role is the one that cannot be called.
    Promise.resolve()
      .then(() => api.getSettings())
      .then(({ prefs: p }) => {
        const a = (p.investigator_model as ModelConfig).provider;
        setDefaultProvider(a === (p.router_model as ModelConfig).provider ? a : undefined);
      })
      .catch(() => undefined);
  }, []);

  React.useEffect(() => {
    void loadWizard();
  }, [loadWizard]);

  // Warm the AI runtime and review stages once the browser is idle (`loadLaterSteps`).
  // Offline, or without `requestIdleCallback`, the stage loads when it is reached.
  React.useEffect(() => {
    const idle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idle.requestIdleCallback !== 'function') return undefined;
    const handle = idle.requestIdleCallback(
      () => {
        if (navigator.onLine !== false) prefetchChunks(LATER_STEP_CHUNKS, import.meta.url);
      },
      { timeout: 15_000 },
    );
    return () => idle.cancelIdleCallback?.(handle);
  }, []);

  React.useLayoutEffect(() => {
    if (loading || bootError) return;
    headingRef.current?.focus();
  }, [step, loading, bootError]);

  const refreshStatus = React.useCallback(async () => {
    const [nextStatus, nextSources] = await Promise.all([
      api.setupStatus(),
      api.listSources(),
    ]);
    setStatus(nextStatus);
    setSources(nextSources.sources);
  }, []);

  const applyDemoMode = React.useCallback(
    (nextOn: boolean) => {
      if (!canManageDemo || nextOn === demoMode) return;
      void runTransition(async () => {
        setDemoBusy(true);
        setDemoError(null);
        setDemoMode(nextOn);
        try {
          const nextStatus = nextOn
            ? await api.demo.enable({ mode: 'live' })
            : await api.demo.disable();
          setDemoMode(isDemoActive(nextStatus));
        } catch (error) {
          setDemoMode(!nextOn);
          setDemoError(error);
        } finally {
          setDemoBusy(false);
          void refreshDemo();
          // The sources and the AI readiness both follow Demo Mode (the Demo sources;
          // the mock runtime is usable only in Demo), so read them again before the
          // review can show the other mode's answer.
          await refreshStatus().catch(() => undefined);
        }
      });
    },
    [canManageDemo, demoMode, refreshDemo, refreshStatus, runTransition],
  );

  const requestDemoMode = React.useCallback(
    (nextOn: boolean) => {
      if (transitionLockRef.current || nextOn === demoMode) return;
      if (!nextOn && demoMode) {
        if (canManageDemo) {
          // Resolved when the confirmation closes: the checked mode (Synthetic demo after
          // Cancel), or the stage heading while the switch keeps the choices disabled.
          liveModeOpener.remember(() => {
            const checked = modeGroupRef.current?.querySelector<HTMLElement>(
              '[role="radio"][aria-checked="true"]:not(:disabled)',
            );
            return checked ?? headingRef.current;
          });
          setConfirmLiveMode(true);
        }
        return;
      }
      applyDemoMode(nextOn);
    },
    [applyDemoMode, canManageDemo, demoMode, liveModeOpener],
  );

  const configured: ConfiguredStatus = status?.configured ?? {};
  // Round 15 (SPEC D2.1): whether the default investigation models can be called, from
  // the server, never from which keys happen to be set.
  const hasProvider = Boolean(status && status.ai_runtime_ready);
  const provider = (status && status.ai_runtime_provider) || defaultProvider;
  const hasKeyDraft = Object.values(keyValues).some((value) => value.trim());
  const enabledSources = sources.filter((source) => source.enabled !== false);

  const saveKeys = React.useCallback(async (): Promise<boolean> => {
    // Only the AI runtime stage's key fields write `keyValues`, so these are its keys.
    const body: SecretsUpdate = {};
    for (const [key, typed] of Object.entries(keyValues)) {
      const value = typed.trim();
      if (value) (body as Record<string, string>)[key] = value;
    }
    if (!Object.keys(body).length) return true;

    setSavingKeys(true);
    setKeysError(null);
    setKeysNotice(null);
    try {
      const result = await api.updateSecrets(body);
      // The write answer is authoritative (configured booleans and, since Round 15, the
      // readiness of the default models): applied now and again after the status read,
      // which can be eventually consistent and briefly return the old values.
      const { configured: saved, ai_runtime_ready, ai_runtime_provider } = result;
      const patch = (previous: SetupStatus | null): SetupStatus => ({
        ...(previous || { setup_complete: false }),
        configured: { ...(previous && previous.configured), ...saved },
        ...(ai_runtime_ready == null ? null : { ai_runtime_ready, ai_runtime_provider }),
      });
      setStatus(patch);
      setKeyValues({});
      try {
        await refreshStatus();
      } catch {
        setKeysNotice('Keys were saved. Live status will refresh after setup.');
      }
      setStatus(patch);
      return true;
    } catch (error) {
      setKeysError(error);
      return false;
    } finally {
      setSavingKeys(false);
    }
  }, [keyValues, refreshStatus]);

  const finishOnce = React.useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  }, [onComplete]);

  const finish = React.useCallback(() => {
    // Finishing unmounts the wizard and its Make primary flag (NP-SRC-P12-V1-1).
    if (primaryBusyId !== null) return;
    void runTransition(async () => {
      setFinishing(true);
      setFinishError(null);
      try {
        if (hasKeyDraft) {
          const saved = await saveKeys();
          if (!saved) {
            setStep(2);
            return;
          }
        }

        try {
          await api.completeSetup();
          finishOnce();
        } catch (error) {
          // A dropped response after a successful write must not strand the operator on
          // setup. Reconcile once against the authoritative public status endpoint.
          try {
            const reconciled = await api.setupStatus();
            if (reconciled.setup_complete) {
              setStatus(reconciled);
              finishOnce();
              return;
            }
          } catch {
            // Preserve the original completion error below.
          }
          setFinishError(error);
        }
      } finally {
        setFinishing(false);
      }
    });
  }, [finishOnce, hasKeyDraft, primaryBusyId, runTransition, saveKeys]);

  const performNavigation = React.useCallback(
    (navigation: PendingNavigation) => {
      if (navigation.kind === 'exit' && primaryBusyId !== null) return;
      void runTransition(async () => {
        if (step === 2 && hasKeyDraft) {
          const saved = await saveKeys();
          if (!saved) return;
        }
        if (navigation.kind === 'exit') onExit?.();
        else setStep(navigation.step);
      });
    },
    [hasKeyDraft, onExit, primaryBusyId, runTransition, saveKeys, step],
  );

  const requestNavigation = React.useCallback(
    (navigation: PendingNavigation, opener?: HTMLElement) => {
      if (transitionLockRef.current) return;
      if (navigation.kind === 'step' && navigation.step === step) return;
      if (step === 1 && sourceEditorOpen) {
        navigationOpener.remember(opener);
        setPendingNavigation(navigation);
        return;
      }
      performNavigation(navigation);
    },
    [navigationOpener, performNavigation, sourceEditorOpen, step],
  );

  const stepStates: StepState[] = [
    step === 0 ? 'current' : 'ready',
    step === 1 ? 'current' : enabledSources.length > 0 || demoMode ? 'ready' : 'attention',
    step === 2 ? 'current' : hasProvider || demoMode ? 'ready' : 'attention',
    step === 3 ? 'current' : 'available',
  ];
  const isLast = step === STEPS.length - 1;
  // Closing or finishing unmounts the wizard and its Make primary flag with it, so Close, Apply
  // changes, Launch and the finish error's Try again wait while a Make primary saves
  // (NP-SRC-P11-V1-1, NP-SRC-P12-V1-1).
  const leaveBusy = loading || transitionBusy || primaryBusyId !== null;
  const continueLabel =
    (step === 1 && !enabledSources.length && !demoMode) ||
    (step === 2 && !hasProvider && !hasKeyDraft)
      ? 'Skip for now'
      : 'Continue';
  // Round 20 (REL): one filled primary action per step. On Data sources the step's own
  // action is the stepped source flow's (Test connection, Continue, Save source) or, with
  // no source yet, Add your first source; the footer's forward button is then secondary.
  const sourcesOwnPrimary =
    step === 1 && (sourceEditorOpen || (connectors.length > 0 && sources.length === 0));

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-foreground">
      <a
        href="#setup-main"
        onClick={skipToTarget}
        className="sr-only z-50 rounded-md bg-canvas px-3 py-2 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:ring-2 focus:ring-ring"
      >
        Skip to setup content
      </a>

      <header className="shrink-0 border-b border-border bg-canvas">
        <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-primary">
              <ShieldCheck className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">Agentic SOC</div>
              <div className="text-xs text-muted-foreground">Setup workspace</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="hidden sm:inline-flex">
              Step {step + 1} of {STEPS.length}
            </Badge>
            {onExit ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={(event) => requestNavigation({ kind: 'exit' }, event.currentTarget)}
                disabled={leaveBusy}
              >
                <X className="h-4 w-4" aria-hidden /> Close
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside className="hidden min-h-0 border-r border-border bg-surface/30 lg:flex lg:flex-col">
          <div className="shrink-0 px-6 pb-5 pt-8">
            <p className="text-sm font-semibold text-foreground">Get operational</p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Configure the minimum needed to explore or begin live triage. Every choice
              can be changed later.
            </p>
          </div>
          <nav
            aria-label="Setup progress"
            className="min-h-0 flex-1 overflow-y-auto px-3 pb-4"
          >
            <ol className="space-y-1">
              {STEPS.map((item, index) => (
                <li key={item.key}>
                  <StepButton
                    item={item}
                    index={index}
                    state={stepStates[index]}
                    onClick={(event) => requestNavigation({ kind: 'step', step: index }, event.currentTarget)}
                    disabled={loading || transitionBusy}
                  />
                </li>
              ))}
            </ol>
          </nav>
          <div className="shrink-0 border-t border-border px-6 py-5">
            <div className="flex items-start gap-3 text-xs leading-relaxed text-muted-foreground">
              <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                Provider and connector secrets are write-only. The Console only reports
                whether each secret is configured.
              </span>
            </div>
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="shrink-0 border-b border-border px-4 py-4 lg:hidden">
            <div className="mb-2 flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-foreground">{STEPS[step].shortTitle}</span>
              <span className="text-muted-foreground">
                {step + 1} / {STEPS.length}
              </span>
            </div>
            <Progress
              value={((step + 1) / STEPS.length) * 100}
              className="h-1"
              aria-label="Setup progress"
              aria-valuetext={`Step ${step + 1} of ${STEPS.length}`}
            />
          </div>

          <main id="setup-main" className="min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
            <div className="mx-auto w-full max-w-[960px] px-5 py-8 sm:px-8 lg:px-12 lg:py-10">
              <div className="sr-only" aria-live="polite">
                {STEPS[step].shortTitle}, step {step + 1} of {STEPS.length}
              </div>

              {loading ? (
                <LoadingState label="Loading setup" layout="panel" shape="panel" />
              ) : bootError ? (
                <LoadError
                  error={bootError}
                  title="Couldn’t load setup"
                  fallback="The Console could not load setup state."
                  onRetry={() => void loadWizard()}
                />
              ) : (
                <>
                  {step === 0 ? (
                    <WorkspaceStep
                      headingRef={headingRef}
                      modeGroupRef={modeGroupRef}
                      demoMode={demoMode}
                      demoBusy={demoBusy}
                      demoError={demoError}
                      canManageDemo={canManageDemo}
                      transitionBusy={transitionBusy}
                      onDemoMode={requestDemoMode}
                    />
                  ) : null}
                  {step === 1 ? (
                    <SourcesStep
                      headingRef={headingRef}
                      connectors={connectors}
                      sources={sources}
                      setSources={setSources}
                      demoMode={demoMode}
                      onChanged={refreshStatus}
                      onEditorStateChange={setSourceEditorOpen}
                      onRetryCatalog={loadWizard}
                      busyId={primaryBusyId}
                      setBusyId={setPrimaryBusyId}
                      transitionBusy={transitionBusy}
                    />
                  ) : null}
                  {step === 2 ? (
                    <LazyStep headingRef={headingRef}>
                      <LaterStage
                        stage="runtime"
                        headingRef={headingRef}
                        configured={configured}
                        ready={hasProvider}
                        provider={provider}
                        values={keyValues}
                        demoMode={demoMode}
                        error={keysError}
                        notice={keysNotice}
                        onChange={(key, value) =>
                          setKeyValues((previous) => ({ ...previous, [key]: value }))
                        }
                      />
                    </LazyStep>
                  ) : null}
                  {step === 3 ? (
                    <LazyStep headingRef={headingRef}>
                      <LaterStage
                        stage="review"
                        headingRef={headingRef}
                        demoMode={demoMode}
                        sources={sources}
                        configured={configured}
                        ready={hasProvider}
                        provider={provider}
                      />
                    </LazyStep>
                  ) : null}

                  {finishError ? (
                    <LoadError
                      error={finishError}
                      title="Couldn’t complete setup"
                      fallback="Setup was not marked complete. Review the connection and try again."
                      className="mt-8"
                      onRetry={finish}
                      retryDisabled={leaveBusy}
                      retryLabel="Try again"
                    />
                  ) : null}
                </>
              )}
            </div>
          </main>

          <footer className="shrink-0 border-t border-border bg-canvas">
            <div className="mx-auto flex w-full max-w-[960px] items-center justify-between gap-3 px-5 py-4 sm:px-8 lg:px-12">
              <Button
                variant="ghost"
                onClick={(event) =>
                  requestNavigation({ kind: 'step', step: Math.max(0, step - 1) }, event.currentTarget)
                }
                disabled={loading || step === 0 || transitionBusy}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden /> Back
              </Button>
              {isLast ? (
                <Button size="lg" onClick={finish} disabled={leaveBusy}>
                  {finishing ? (
                    <LoadingGlyph size="xs" />
                  ) : (
                    <Rocket className="h-4 w-4" aria-hidden />
                  )}
                  {onExit ? 'Apply changes' : 'Launch Agentic SOC'}
                </Button>
              ) : (
                <Button
                  variant={sourcesOwnPrimary ? 'outline' : 'default'}
                  onClick={(event) => requestNavigation({ kind: 'step', step: step + 1 }, event.currentTarget)}
                  disabled={loading || transitionBusy}
                >
                  {savingKeys ? <LoadingGlyph size="xs" /> : null}
                  {continueLabel} <ArrowRight className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>
          </footer>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingNavigation)}
        onOpenChange={(open) => {
          if (!open) setPendingNavigation(null);
        }}
        title="Discard this source draft?"
        description="This source has not been saved. Leaving this step discards it."
        confirmLabel="Discard and continue"
        destructive
        returnFocusRef={navigationOpener.ref}
        onConfirm={() => {
          // The dialog still traps focus while the next stage renders, so its heading
          // takes focus when the dialog has closed.
          navigationOpener.remember(() => headingRef.current);
          const navigation = pendingNavigation;
          setPendingNavigation(null);
          setSourceEditorOpen(false);
          if (navigation) performNavigation(navigation);
        }}
      />

      <ConfirmDialog
        open={confirmLiveMode}
        onOpenChange={setConfirmLiveMode}
        returnFocusRef={liveModeOpener.ref}
        title="Switch to a live workspace?"
        description="This disables Synthetic demo and removes its isolated sample activity. Configured live sources and provider credentials remain in place."
        confirmLabel="Disable demo and switch"
        destructive
        onConfirm={() => {
          setConfirmLiveMode(false);
          applyDemoMode(false);
        }}
      />
    </div>
  );
}

function StepButton({
  item,
  index,
  state,
  onClick,
  disabled,
}: {
  item: (typeof STEPS)[number];
  index: number;
  state: StepState;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled: boolean;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={state === 'current' ? 'step' : undefined}
      aria-label={`Step ${index + 1}: ${item.shortTitle}`}
      className={cn(
        'group flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-wait disabled:opacity-60',
        state === 'current' ? 'bg-primary/10 text-foreground' : 'hover:bg-muted/70',
      )}
    >
      <span
        className={cn(
          'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border',
          state === 'current'
            ? 'border-primary/30 bg-primary/10 text-primary'
            : state === 'ready'
              ? 'border-success/25 bg-success/10 text-success-text'
              : state === 'attention'
                ? 'border-warning/25 bg-warning/10 text-warning-text'
                : 'border-border bg-canvas text-muted-foreground',
        )}
      >
        {state === 'ready' ? (
          <Check className="h-4 w-4" aria-hidden />
        ) : state === 'attention' ? (
          <TriangleAlert className="h-4 w-4" aria-hidden />
        ) : state === 'available' ? (
          <Circle className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <Icon className="h-4 w-4" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{item.shortTitle}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
          {item.description}
        </span>
      </span>
    </button>
  );
}

function WorkspaceStep({
  headingRef,
  modeGroupRef,
  demoMode,
  demoBusy,
  demoError,
  canManageDemo,
  transitionBusy,
  onDemoMode,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  /** The workspace-mode radio group: the live-mode confirmation returns focus into it. */
  modeGroupRef: React.RefObject<HTMLDivElement>;
  demoMode: boolean;
  demoBusy: boolean;
  demoError: unknown;
  canManageDemo: boolean;
  transitionBusy: boolean;
  onDemoMode: (next: boolean) => void;
}) {
  const mode = demoMode ? 'demo' : 'live';
  return (
    <div>
      <StepHeading
        headingRef={headingRef}
        title="How do you want to start?"
        description="Use realistic synthetic activity to learn the Console, or connect your own systems for live triage. Demo data stays isolated and can be removed at any time."
      />

      <RadioGroup
        ref={modeGroupRef}
        value={mode}
        onValueChange={(value) => void onDemoMode(value === 'demo')}
        disabled={transitionBusy}
        className="divide-y divide-border border-y border-border"
        aria-label="Workspace mode"
      >
        <WorkspaceChoice
          id="workspace-live"
          value="live"
          title="Live environment"
          description="Connect your security data and an AI provider. The Console starts processing once setup is launched."
          icon={ServerCog}
          selected={!demoMode}
          busy={demoBusy}
          disabled={demoMode && !canManageDemo}
          detail={
            demoMode && !canManageDemo
              ? 'Requires demo management permission to disable the active demo'
              : 'Best for production and integration testing'
          }
        />
        <WorkspaceChoice
          id="workspace-demo"
          value="demo"
          title="Synthetic demo"
          description="Seed sample cases, metrics, and activity without touching a real SIEM or incurring model cost."
          icon={FlaskConical}
          selected={demoMode}
          busy={demoBusy}
          disabled={!canManageDemo}
          detail={canManageDemo ? 'Isolated · reversible · $0 inference' : 'Requires demo management permission'}
        />
      </RadioGroup>

      <div className="mt-6 flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
        <Activity className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <p>
          {demoMode
            ? 'Demo is active. The next two steps are optional; sample activity and the mock AI runtime are already available.'
            : 'Live mode is selected. Add at least one source and provider key for full triage capability.'}
        </p>
      </div>

      {demoError ? (
        <LoadError
          error={demoError}
          title="Couldn’t switch workspace mode"
          fallback="The workspace mode was not changed."
          className="mt-6"
        />
      ) : null}
    </div>
  );
}

function WorkspaceChoice({
  id,
  value,
  title,
  description,
  detail,
  icon: Icon,
  selected,
  busy,
  disabled,
}: {
  id: string;
  value: string;
  title: string;
  description: string;
  detail: string;
  icon: LucideIcon;
  selected: boolean;
  busy: boolean;
  disabled?: boolean;
}) {
  return (
    <Label
      htmlFor={id}
      className={cn(
        'flex cursor-pointer items-start gap-4 px-1 py-6 text-left transition-colors sm:px-3',
        'hover:bg-muted/30',
        selected && 'bg-primary/[0.04]',
        disabled && 'cursor-not-allowed opacity-55',
      )}
    >
      <span
        className={cn(
          'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border',
          selected
            ? 'border-primary/30 bg-primary/10 text-primary'
            : 'border-border bg-surface text-muted-foreground',
        )}
      >
        {busy && selected ? (
          <LoadingGlyph size="sm" />
        ) : (
          <Icon className="h-5 w-5" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold text-foreground">{title}</span>
          {selected ? <Badge variant="info">Selected</Badge> : null}
        </span>
        <span className="mt-1 block max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {description}
        </span>
        <span className="mt-2 block text-xs font-medium text-muted-foreground">{detail}</span>
      </span>
      <RadioGroupItem id={id} value={value} disabled={disabled || busy} className="mt-1" />
    </Label>
  );
}

function SourcesStep({
  headingRef,
  connectors,
  sources,
  setSources,
  demoMode,
  onChanged,
  onEditorStateChange,
  onRetryCatalog,
  busyId,
  setBusyId,
  transitionBusy,
}: {
  headingRef: React.RefObject<HTMLHeadingElement>;
  connectors: ConnectorManifest[];
  sources: SourceInstance[];
  setSources: React.Dispatch<React.SetStateAction<SourceInstance[]>>;
  demoMode: boolean;
  onChanged: () => Promise<void> | void;
  onEditorStateChange: (open: boolean) => void;
  onRetryCatalog: () => Promise<void> | void;
  busyId: string | null;
  setBusyId: (id: string | null) => void;
  transitionBusy: boolean;
}) {
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<SourceInstance | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  // `busyId` is the row whose Make primary is in flight (its Remove waits for it: see the row's
  // Remove). Ruling I89: one runs at a time, so every row's Make primary is disabled while it
  // runs and the flag never moves to another row while this one saves. The wizard holds it, so
  // the step opened again while the save runs reads it too (NP-SRC-P10-V1-1).
  const [pendingDelete, setPendingDelete] = React.useState<SourceInstance | null>(null);
  // The remove confirmation is an async confirm (ConfirmDialog `busy`): it stays open while
  // the source is deleted and closes once the delete is done; a failed delete stays in it.
  const [removing, setRemoving] = React.useState(false);
  const [removeError, setRemoveError] = React.useState<unknown>(null);
  // A removal or Make primary that went through while the list read after it failed: the
  // page says what happened, never that the change was not applied, and offers to reload
  // the list. The title names the change.
  const [changedListError, setChangedListError] = React.useState<unknown>(null);
  const [changedListTitle, setChangedListTitle] = React.useState('');
  // Sources the server has confirmed removed, against the list they were removed from.
  // Their rows leave with the dialog instead of when the list reloads (or never, if that
  // read fails), so the list never offers a source that is gone. The next list replaces it.
  const [removed, setRemoved] = React.useState<{
    from: SourceInstance[];
    ids: ReadonlySet<string>;
  } | null>(null);
  const sourcesRef = React.useRef(sources);
  sourcesRef.current = sources;
  // Says a removal worked: the dialog closes and focus moves on, which says nothing itself.
  const [removedNote, setRemovedNote] = React.useState('');
  // The remove confirmation opens from a row's Remove button. Cancel hands focus back to
  // it; a removal takes the row away as the dialog closes, and focus then moves to the
  // next row's Remove, else the list heading (SPEC §3.3).
  const removeOpener = useReturnFocus();
  const listRef = React.useRef<HTMLDivElement>(null);
  const editorOpen = adding || Boolean(editing);
  // When the Add a source flow opened (Round 21, UIL 7.4): its loaders continue one wait.
  const flowOpenedAt = React.useRef<number | undefined>(undefined);
  if (!editorOpen) flowOpenedAt.current = undefined;
  else flowOpenedAt.current ??= Date.now();
  const listed = React.useMemo(
    () =>
      removed && removed.from === sources
        ? sources.filter((source) => !removed.ids.has(source.id))
        : sources,
    [removed, sources],
  );
  const enabledSourceCount = listed.filter((source) => source.enabled !== false).length;
  const disabledSourceCount = listed.length - enabledSourceCount;

  React.useEffect(() => {
    onEditorStateChange(editorOpen);
    return () => onEditorStateChange(false);
  }, [editorOpen, onEditorStateChange]);

  // Read the list again. A read that works answers any earlier list error.
  const refreshList = async () => {
    await onChanged();
    setChangedListError(null);
  };

  /** Retry the list read from an error panel: it clears when the list loads. */
  const retryList = async (show: (nextError: unknown) => void) => {
    try {
      await refreshList();
      show(null);
    } catch (nextError) {
      show(nextError);
    }
  };

  const reload = async () => {
    setAdding(false);
    setEditing(null);
    setError(null);
    try {
      await refreshList();
    } catch (nextError) {
      setError(nextError);
    }
  };

  const setPrimary = async (source: SourceInstance) => {
    // A Demo overlay row is read-only (B43); its row offers no Make primary. None starts while the
    // wizard changes step, completes setup or closes: finishing would unmount it mid-save
    // (NP-SRC-P13-V1-1).
    if (source.demo || transitionBusy) return;
    setBusyId(source.id);
    setError(null);
    try {
      // Ruling I41: the write is built on the source as the list read it, so it sends that
      // revision (a source without one sends none: JSON leaves out an undefined value); a change
      // someone else saved since is refused (409 `source_changed`) instead of written over.
      const body: SourceSaveRequest = {
        id: source.id,
        source_type: source.source_type,
        display_name: source.display_name,
        enabled: source.enabled,
        is_primary: true,
        ingest_mode: source.ingest_mode ?? null,
        config: (source.config as Record<string, unknown>) || {},
        expected_updated_at: source.updated_at,
      };
      const name = source.display_name || properName(source.source_type);
      // Ruling I41 (NP-LIST-V1-3): a refusal saved nothing. The Sources list's sentence names the
      // source (and says when someone removed it, I48) and the answer is `null`, so the list is
      // read again below, the row shows their change and the next Make primary is built on it; no
      // error stays on the step asking for a reload already done. Any other failure, or a chunk
      // that cannot load, is the step's error and the answer is `undefined`. Ruling I51: the
      // check and the sentence load on this path only, so they stay out of the entry chunk.
      const saved = await api.upsertSource(body).catch((nextError: unknown) =>
        import('./sources-refusal').then(
          (m) => m.primaryFailed(nextError, name, setError),
          () => setError(nextError),
        ),
      );
      // A failed write says the change was not applied; nothing was saved.
      if (saved === undefined) return;
      // The server answers 200 even when it keeps the source non-primary (B46), so the
      // returned list decides what the toast says.
      if (saved) {
        if (primaryConfirmed(saved, source.id)) toast.success(`${name} is now the primary source`);
        else toast.warning(PRIMARY_PULL_ONLY);
      }
      try {
        await refreshList();
      } catch (nextError) {
        // The write went through, or was refused and saved nothing: say only that the list did
        // not reload.
        setChangedListTitle('The list didn’t refresh');
        setChangedListError(nextError);
      }
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (source: SourceInstance) => {
    if (source.demo) return;
    setRemoving(true);
    setRemoveError(null);
    setError(null);
    try {
      await api.deleteSource(source.id);
    } catch (nextError) {
      // Nothing was removed: the confirmation stays open with the reason, so Remove
      // source tries again and Cancel keeps the source.
      setRemoveError(nextError);
      setRemoving(false);
      return;
    }
    // The delete is done, so the confirmation closes now and the row leaves with it; the
    // list then reloads outside the dialog, which a slow read cannot hold open.
    // `expectRemoval` is the backstop for a row that leaves only when the list reloads (a
    // list read from before the delete lands after it and still holds the row): focus that
    // fell to the page body then moves to the next row's Remove, else the list heading.
    removeOpener.expectRemoval();
    const from = sourcesRef.current;
    setRemoved((previous) => ({
      from,
      ids: new Set([...(previous && previous.from === from ? previous.ids : []), source.id]),
    }));
    setRemovedNote(`${source.display_name || properName(source.source_type)} removed.`);
    setRemoving(false);
    setPendingDelete(null);
    try {
      await refreshList();
    } catch (nextError) {
      setChangedListTitle('The source was removed, but the list didn’t refresh');
      setChangedListError(nextError);
    }
  };

  return (
    <div>
      <StepHeading
        headingRef={headingRef}
        title="Connect the systems you already use"
        description="Add pull, push, queue, or object-store sources. Agentic SOC normalises each record into the same internal event model before correlation and triage."
      />

      {demoMode ? (
        <p className="mb-6 flex items-start gap-2 text-sm text-muted-foreground">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Optional in Demo mode: sample activity is already seeded. Add a real source when
            you are ready to test an integration.
          </span>
        </p>
      ) : null}

      {/* An explicit aria-live keeps this line exposed while the confirmation's exit
          animation runs: the modal's aria-hidden pass spares only [aria-live] nodes. */}
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {removedNote}
      </p>

      {changedListError ? (
        <LoadError
          error={changedListError}
          title={changedListTitle}
          fallback="Reload the list to see the current sources."
          retryLabel="Reload list"
          className="mb-6"
          onRetry={() => void retryList(setChangedListError)}
        />
      ) : null}

      {error ? (
        <LoadError
          error={error}
          title="Couldn’t update data sources"
          fallback="The source change was not applied."
          className="mb-6"
          onRetry={() => void retryList(setError)}
        />
      ) : null}

      {!connectors.length ? (
        <EmptyState
          icon={Database}
          title="Connector catalog unavailable"
          description="No connector definitions were returned. Retry the catalog before adding a source."
          action={
            <Button variant="outline" onClick={() => void onRetryCatalog()}>
              <RefreshCw className="h-4 w-4" aria-hidden /> Retry catalog
            </Button>
          }
        />
      ) : null}

      {connectors.length && !editorOpen ? (
        <div ref={listRef}>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {listed.length
                  ? `${enabledSourceCount} enabled${
                      disabledSourceCount ? ` · ${disabledSourceCount} disabled` : ''
                    }`
                  : 'No sources configured'}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Secrets stay write-only and are never returned to this screen.
              </p>
            </div>
            {/* Secondary: the step's primary is the footer's Continue, or Add your first source. */}
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Add source
            </Button>
          </div>

          {listed.length ? (
            <div className="divide-y divide-border border-y border-border">
              {listed.map((source) => {
                const manifest = connectors.find(
                  (connector) => connector.source_type === source.source_type,
                );
                const secretCount = source.configured_secrets?.length || 0;
                // Only a pull source can be primary, read from the source's own mode, not
                // from what its connector could do (B46), and never a receiver: a manifest
                // that lists its ingest modes must list pull (I80).
                const offerPrimary = !source.is_primary && canBePrimary(source, manifest);
                return (
                  <div
                    key={source.id}
                    className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
                  >
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-primary">
                      <Database className="h-5 w-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-foreground">
                          {source.display_name || manifest?.display_name || properName(source.source_type)}
                        </span>
                        {source.is_primary ? <Badge variant="info">Primary</Badge> : null}
                        {source.enabled === false ? <Badge variant="outline">Disabled</Badge> : null}
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {properName(source.source_type)}
                        {source.ingest_mode ? ` · ${properName(source.ingest_mode)}` : ''}
                        {secretCount ? ` · ${secretCount} secret${secretCount === 1 ? '' : 's'} configured` : ''}
                      </p>
                    </div>
                    {source.demo ? (
                      // A Demo overlay row is read-only (B43): Demo Mode owns it, and a
                      // write to it would land in the live configuration.
                      <p className="inline-flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        <ShieldCheck className="h-4 w-4" aria-hidden /> {DEMO_MANAGED_REASON}
                      </p>
                    ) : (
                      <div className="flex shrink-0 flex-wrap items-center gap-1">
                        {offerPrimary ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void setPrimary(source)}
                            disabled={busyId !== null || transitionBusy}
                          >
                            {busyId === source.id ? (
                              <LoadingGlyph size="xs" />
                            ) : (
                              <Star className="h-4 w-4" aria-hidden />
                            )}
                            Make primary
                          </Button>
                        ) : null}
                        {/* Ruling I47: while a Make primary runs (until its list read lands) no editor
                            opens on the list from before it, whose source it may have demoted. */}
                        <Button variant="ghost" size="sm" onClick={() => setEditing(source)} disabled={busyId !== null}>
                          <Pencil className="h-4 w-4" aria-hidden /> Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          // Neutral at rest; red only on hover, focus and in the confirm dialog.
                          className="hover:text-critical-text focus-visible:text-critical-text aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                          onClick={(event) => {
                            // Make primary on this row writes the whole source, and that write
                            // creates a source that is missing: a removal racing it could be
                            // undone. Remove waits for it; the open dialog covers the removal.
                            if (busyId === source.id) return;
                            removeOpener.remember(event.currentTarget, {
                              peers: () => listRef.current?.querySelectorAll('[data-wizard-source-remove]') ?? [],
                              empty: () => headingOf(listRef.current),
                            });
                            setRemoveError(null);
                            setPendingDelete(source);
                          }}
                          // Busy, not disabled, like the confirm's buttons: it stays in the tab
                          // order while Make primary runs.
                          aria-disabled={busyId === source.id || undefined}
                          data-wizard-source-remove=""
                        >
                          <Trash2 className="h-4 w-4" aria-hidden /> Remove
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="border-y border-border py-10">
              <EmptyState
                compact
                icon={Database}
                title="Start with one data source"
                description="Choose from the connector catalog, test the draft, then save it. You can add more later."
                action={
                  <Button onClick={() => setAdding(true)}>
                    <Plus className="h-4 w-4" aria-hidden /> Add your first source
                  </Button>
                }
              />
            </div>
          )}
        </div>
      ) : null}

      {/* No rule of its own: the list is hidden while the flow is open, so the stage
          heading's rule is the one above it (a second framed an empty band, REL 2a). */}
      {connectors.length && editorOpen ? (
        <section aria-label={editing ? 'Edit source' : 'Add a source'}>
          <div className="mb-6">
            <p className="text-sm text-muted-foreground">{editing ? 'Edit source' : 'New source'}</p>
            <h2 className="mt-1 text-lg font-semibold text-foreground">
              {editing
                ? editing.display_name || properName(editing.source_type)
                : 'Choose and configure a connector'}
            </h2>
          </div>
          {/* One wait from the moment the flow opens: this fallback and the flow's own
              (WizardSourceFlow) share its start (Round 21, UIL 7.4). */}
          <React.Suspense
            fallback={<LoadingState label="Loading the Add a source step" layout="panel" startedAt={flowOpenedAt.current} />}
          >
            {/* Ruling I65: the flow puts the sources its save demoted in the wizard's list; it
                reads the list itself for its checks (NP-SRC-P7-V1-3). */}
            <SourceFlow
              startedAt={flowOpenedAt.current}
              connectors={connectors}
              setSources={setSources}
              existing={editing || undefined}
              defaultPrimary={listed.length === 0}
              onSaved={(notice) => {
                // What the server confirmed; a real source saved in Demo Mode is not listed.
                if (notice.tone === 'warning') toast.warning(notice.text);
                else toast.success(notice.text);
                void reload();
              }}
              onCancel={() => void reload()}
            />
          </React.Suspense>
        </section>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (open) return;
          setPendingDelete(null);
          setRemoveError(null);
        }}
        busy={removing}
        title="Remove this source?"
        returnFocusRef={removeOpener.ref}
        description={
          pendingDelete
            ? `“${pendingDelete.display_name || properName(pendingDelete.source_type)}” and its configuration${
                pendingDelete.configured_secrets?.length ? ', including stored secrets,' : ''
              } will be deleted. This can’t be undone.`
            : ''
        }
        destructive
        confirmLabel={removing ? 'Removing source' : 'Remove source'}
        onConfirm={() => {
          if (pendingDelete) void remove(pendingDelete);
        }}
      >
        {removeError ? (
          <LoadError
            error={removeError}
            title="Couldn’t remove the source"
            fallback="The source was not removed."
          />
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
