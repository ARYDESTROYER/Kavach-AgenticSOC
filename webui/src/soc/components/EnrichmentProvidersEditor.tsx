/**
 * EnrichmentProvidersEditor: the multi-provider threat-intel control surface
 * (Group 6 / Feature 7 / Round 3 Wave 2).
 *
 * Lists every registered enrichment provider (GET /api/enrichment/providers) with:
 *   - a per-provider ENABLE toggle (flips the enrichment setting named by the
 *     manifest's `config_key` through PUT /api/enrichment/config),
 *   - a per-provider write-only SECRET entry (POST .../{name}/secrets; the console
 *     only ever shows a configured BOOLEAN, never a value: #10),
 *   - a "try a lookup" box (GET /api/enrichment/lookup) rendering the fused result +
 *     the per-provider rows inside escaped CodeBlocks (#9).
 *
 * Self-contained: it fetches the provider manifests itself and writes the enrichment
 * settings through PUT /api/enrichment/config, so it works BOTH mounted inside the
 * Settings "enrichment" section AND as a standalone reachable surface. RBAC is enforced
 * server-side (enrichment:read / enrichment:manage); the UI additionally gates the
 * mutating controls behind `useCan('enrichment', 'manage')`.
 *
 * Demo Mode (Round 14, wro-01): the listing and the save use the same settings, those of
 * the active stack, so a switch always shows what its save changes. While Demo Mode is on
 * they are the Demo sandbox's own copy: a "Demo Mode is on" note says that no provider is
 * queried, that a switch or cache lifetime change is discarded when Demo Mode ends or is
 * reset, and that provider keys are saved for real (they are never part of the Demo copy;
 * the provider sheet repeats it above the key fields). It replaces the "Enrichment is off"
 * note, which would describe the wrong cause. When Demo Mode is turned on, turned off or
 * reset while the editor is open (a new Demo run), it reads the settings again, and only
 * the newest read is shown (an older answer that lands late is dropped).
 *
 * The settings lock (`readOnly`, the Settings page's `read_only_settings_mode`): every
 * switch and key field is disabled and the Lookups caption says why; the server refuses
 * a switch save while the lock is on.
 *
 * Round 14 (SE6, F13): the editor lays out its own Settings groups ("Lookups" with the
 * two master switches as setting rows, "Providers" as a `ListRows` list with one switch
 * per row and an icon Refresh, "Try a lookup"); a provider opens a detail sheet with its
 * example, setup steps, links and write-only keys, instead of 38 bordered cards. Only
 * an exception ("Needs key" on an enabled provider) gets a status; no text under 12px.
 *
 * Round 21 (KGD): a provider with a key guide opens its sheet at the wide size, chosen
 * before the sheet opens so its width never changes while it is open, and shows **Where do
 * I find this?** under each key field and its Save; its **How to set up** list is then
 * hidden. Saving a key one provider shares with others (the abuse.ch Auth-Key) marks every
 * provider that uses it. A lookup abuse.ch did not answer says so under its result.
 *
 * Security: secrets are write-only (#10); every provider-returned string in a lookup
 * is FENCED UNTRUSTED by the backend and shown in a CodeBlock (#9); the lookup is
 * advisory and never feeds the deterministic decision (#3).
 */
import * as React from 'react';
import { AlertCircle, ExternalLink, Globe, Search, ShieldAlert } from 'lucide-react';
import { LoadingGlyph } from '@/design-system/loading';
import { toast } from 'sonner';

import { cn } from '@/lib/cn';
import { DASH, humanizeToken } from '@/lib/format';
import {
  enrichmentApi,
  INDICATOR_KINDS,
  type EnrichmentLookupResult,
  type EnrichmentConfigSaved,
  type EnrichmentProviderManifest,
} from './EnrichmentProviders.api';

import { useDemo } from '@/soc/demo';

import { useCan } from './Can';
import { CodeBlock } from './CodeBlock';
import { EmptyState } from './EmptyState';
import { LoadError } from './LoadError';
import { RefreshButton } from './RefreshButton';
import { SecretField } from './SecretField';
import { ListRow, ListRows, StatusDot } from '@/design-system';
import { Callout } from '@/design-system/callout';
import { SettingRow, SettingsGroup } from '@/soc/pages/settings/primitives';
import { useReturnFocus } from '@/soc/hooks/useReturnFocus';
import { findGuide, KeyGuideTrigger } from '@/soc/key-guides';

import { Button } from '@/ui/button';
import { Badge, type BadgeProps } from '@/ui/badge';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Switch } from '@/ui/switch';
import { Skeleton } from '@/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select';
import { LoadingBar } from '@/design-system/loading-bar';

/* ---------------------------------------------------------------- helpers --- */

function errMsg(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Reputation score (0..100) → a calm badge variant. */
function repVariant(score?: number | null): BadgeProps['variant'] {
  if (typeof score !== 'number') return 'secondary';
  if (score >= 75) return 'critical';
  if (score >= 40) return 'high';
  if (score > 0) return 'warning';
  return 'success';
}

/* ----------------------------------------------------------- secret entry --- */

/**
 * A write-only secret field for one provider key, built on the SHARED `SecretField`
 * primitive (uniform reveal toggle + boolean status pill + explicit clear across every
 * secret surface). The console NEVER shows the value: only a "Configured" / "Not set"
 * boolean (#10). Saving posts the new value (via the Save button); clearing posts null
 * (via the primitive's "Remove stored value" affordance). An empty Save is blocked so a
 * stored secret can never be clobbered with a blank value.
 */
const ProviderSecretField: React.FC<{
  providerName: string;
  field: { key: string; label: string; required: boolean; help?: string | null; configured: boolean };
  canManage: boolean;
  /** The settings lock is on: the field shows its state but cannot be changed. */
  disabled?: boolean;
  onConfigured: (key: string, configured: boolean, keyPresent: boolean) => void;
  /**
   * The field's key guide (KGD), under the field and its Save, so an open guide never puts
   * Save out of reach of the field it saves (review KX-4).
   */
  guide?: React.ReactNode;
}> = ({ providerName, field, canManage, disabled = false, onConfigured, guide }) => {
  const [draft, setDraft] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const save = async (clear: boolean) => {
    const value = clear ? null : draft.trim();
    if (!clear && !value) {
      toast.message('Enter a value first.');
      return;
    }
    setSaving(true);
    try {
      const res = await enrichmentApi.setSecrets(providerName, { [field.key]: value });
      onConfigured(field.key, Boolean(res.configured[field.key]), res.key_present);
      setDraft('');
      toast.success(clear ? `${field.label} cleared.` : `${field.label} saved.`);
    } catch (e) {
      toast.error(errMsg(e, 'Could not update the secret.'));
    } finally {
      setSaving(false);
    }
  };

  if (!canManage) {
    return (
      <div className="space-y-1.5">
        <Label className="text-xs">{field.label}</Label>
        <p className="text-xs text-muted-foreground">
          You do not have permission to edit provider keys.
        </p>
        {guide}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <SecretField
        label={field.label}
        description={field.help ?? undefined}
        configured={field.configured}
        required={field.required}
        value={draft}
        onChange={setDraft}
        disabled={saving || disabled}
        placeholder={field.configured ? '•••••••• (enter a new value to replace)' : 'Enter a value'}
        onClear={field.configured && !disabled ? () => void save(true) : undefined}
        configuredLabel="Configured"
      />
      <Button size="sm" variant="outline" disabled={saving || disabled} onClick={() => void save(false)}>
        {saving ? (
          <>
            <LoadingGlyph size="xs" />
            Save
          </>
        ) : (
          'Save'
        )}
      </Button>
      {guide}
    </div>
  );
};

/* ----------------------------------------------------------- provider row --- */

/** Whether a failed save was refused because Demo Mode was turned on or off meanwhile. */
function isDemoModeChanged(error: unknown): boolean {
  // The `ApiError` body shape (`{ detail: { code } }`), read structurally so the check
  // needs no runtime import from the API module.
  if (!error || typeof error !== 'object') return false;
  const body = (error as { body?: { detail?: { code?: unknown } } }).body;
  return body?.detail?.code === 'demo_mode_changed';
}

/** A key-gated provider that is enabled but has no key cannot actually run. */
function providerNeedsKey(provider: EnrichmentProviderManifest): boolean {
  return provider.enabled_by_config && !provider.keyless && !provider.key_present;
}

/** The provider's key state in words: "Free", "Key set" or "Needs key". */
function keyStateLabel(provider: EnrichmentProviderManifest): string {
  if (provider.keyless) return 'Free';
  return provider.key_present ? 'Key set' : 'Needs key';
}

/**
 * Round 21 (KGD SPEC 5.10): a saved or cleared key updates every provider that uses it
 * (the abuse.ch Auth-Key serves URLhaus, ThreatFox and MalwareBazaar). Each such provider's
 * field takes the saved state; its `key_present` takes the server's answer only when its
 * other required keys are configured, and the provider that saved keeps the answer as is.
 */
export function sharedKeyUpdate(
  providers: EnrichmentProviderManifest[],
  name: string,
  key: string,
  configured: boolean,
  keyPresent: boolean,
): EnrichmentProviderManifest[] {
  return providers.map((p) => {
    if (p.name !== name && !p.secret_fields.some((f) => f.key === key)) return p;
    const secret_fields = p.secret_fields.map((f) => (f.key === key ? { ...f, configured } : f));
    if (p.name === name) return { ...p, key_present: keyPresent, secret_fields };
    const othersConfigured = secret_fields.every((f) => f.key === key || !f.required || f.configured);
    return { ...p, secret_fields, key_present: othersConfigured ? keyPresent : p.key_present };
  });
}

/** The abuse.ch lookups, whose unanswered calls are marked `no_answer` (KGD-D8). */
const ABUSECH_PROVIDERS = new Set(['urlhaus', 'threatfox', 'malwarebazaar']);

/**
 * Whether a lookup result is an abuse.ch call that got no answer. The status arrives
 * fenced (#9), so its last line of text is read, never parsed as markup.
 */
export function lookupGotNoAnswer(result: { provider?: unknown; raw?: unknown }): boolean {
  if (typeof result.provider !== 'string' || !ABUSECH_PROVIDERS.has(result.provider)) return false;
  const raw = result.raw;
  if (!raw || typeof raw !== 'object') return false;
  const status = (raw as Record<string, unknown>).query_status;
  if (typeof status !== 'string') return false;
  const lines = status.split('\n').map((line) => line.trim()).filter(Boolean);
  // A fenced value is the open marker line, the value, then the close marker line.
  const value = lines.length >= 3 ? lines[lines.length - 2] : lines[lines.length - 1];
  return value === 'no_answer';
}

/**
 * One provider as a list row: its name opens the detail sheet, its description is the
 * muted line, the switch turns it on or off. "Needs key" is a warning status only when
 * the provider is on without its key (the exception); otherwise the key state is muted
 * meta ("Free", "Key set", "Needs key").
 */
const ProviderRow: React.FC<{
  provider: EnrichmentProviderManifest;
  canManage: boolean;
  /** The settings lock is on (the switch shows its state but cannot be changed). */
  readOnly: boolean;
  toggling: boolean;
  onToggle: (provider: EnrichmentProviderManifest, on: boolean) => void;
  onOpen: (provider: EnrichmentProviderManifest) => void;
}> = ({ provider, canManage, readOnly, toggling, onToggle, onOpen }) => {
  const needsKey = providerNeedsKey(provider);
  return (
    <ListRow
      // display_name + description are fixed manifest strings (trusted UI), plain text.
      title={provider.display_name}
      description={provider.description || undefined}
      status={needsKey ? <StatusDot tone="warning">Needs key</StatusDot> : undefined}
      meta={needsKey ? undefined : keyStateLabel(provider)}
      onOpen={() => onOpen(provider)}
      data-testid={`enrichment-provider-${provider.name}`}
      control={
        <span className="flex items-center gap-2">
          {toggling ? <LoadingGlyph size="xs" /> : null}
          <Switch
            checked={provider.enabled_by_config}
            disabled={!canManage || readOnly || toggling}
            onCheckedChange={(v) => onToggle(provider, v)}
            aria-label={`Enable ${provider.display_name}`}
          />
        </span>
      }
    />
  );
};

/**
 * The provider's detail sheet: what it does, an example, the indicator kinds, the free
 * tier, its docs link, the setup steps as an ordered list, and the write-only keys.
 * setup_steps/example are FIXED manifest strings (trusted UI copy), still rendered
 * defensively as plain text only (never markup).
 */
const ProviderSheet: React.FC<{
  provider: EnrichmentProviderManifest | null;
  canManage: boolean;
  /** Demo Mode is on: keys are still saved for real, so the sheet says so. */
  demoActive: boolean;
  /** The settings lock is on: the key fields cannot be changed. */
  readOnly: boolean;
  onClose: () => void;
  onSecretConfigured: (name: string, key: string, configured: boolean, keyPresent: boolean) => void;
  /** Hands focus back to the provider row that opened the sheet (SPEC §3.3). */
  onCloseAutoFocus?: (event: Event) => void;
}> = ({ provider, canManage, demoActive, readOnly, onClose, onSecretConfigured, onCloseAutoFocus }) => {
  const setupSteps = (provider?.setup_steps ?? []).filter(
    (step): step is string => typeof step === 'string' && step.length > 0,
  );
  // A key field shows its guide when the provider has one (KGD-D12); the How to set up
  // list is hidden only when a rendered key field shows a trigger (an older server that
  // sends no key field keeps its steps).
  const guidedKeys = (provider?.secret_fields ?? []).filter((f) => findGuide('enrichment', provider?.name ?? '', f.key));
  const hideSetupSteps = guidedKeys.length > 0;
  // The size is chosen when a provider opens and kept while the sheet closes, so the
  // width never changes on screen (KGD-D14).
  const lastSize = React.useRef<'default' | 'wide'>('default');
  if (provider) lastSize.current = findGuide('enrichment', provider.name) ? 'wide' : 'default';
  const size = lastSize.current;
  return (
    <Sheet open={provider !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent side="right" size={size} className="flex flex-col p-0" onCloseAutoFocus={onCloseAutoFocus}>
        {provider ? (
          <>
            <SheetHeader>
              <SheetTitle className="pr-8">{provider.display_name}</SheetTitle>
              {provider.description ? (
                <SheetDescription>{provider.description}</SheetDescription>
              ) : null}
            </SheetHeader>
            <div className="flex-1 space-y-6 overflow-y-auto px-6 pb-6" data-testid="enrichment-provider-sheet">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">State</dt>
                <dd className="text-foreground">
                  {provider.enabled_by_config ? 'On' : 'Off'}
                  {provider.default_enabled ? ' (on by default)' : ''}
                </dd>
                <dt className="text-muted-foreground">Key</dt>
                <dd className="text-foreground">
                  {providerNeedsKey(provider) ? (
                    <StatusDot tone="warning">Needs key</StatusDot>
                  ) : (
                    keyStateLabel(provider)
                  )}
                </dd>
                <dt className="text-muted-foreground">Looks up</dt>
                <dd className="text-foreground">
                  {provider.indicator_kinds.map((k) => humanizeToken(k)).join(', ') || DASH}
                </dd>
                {provider.free_tier ? (
                  <>
                    <dt className="text-muted-foreground">Free tier</dt>
                    <dd className="text-foreground">{provider.free_tier}</dd>
                  </>
                ) : null}
              </dl>

              {provider.example ? (
                <p className="text-sm text-muted-foreground">{provider.example}</p>
              ) : null}

              {providerNeedsKey(provider) ? (
                <p className="text-sm text-warning-text">
                  This provider is on but has no API key. Add the key below so it can run.
                </p>
              ) : null}

              {setupSteps.length > 0 && !hideSetupSteps ? (
                <section aria-labelledby={`setup-${provider.name}`} className="space-y-2">
                  <h3 id={`setup-${provider.name}`} className="text-sm font-semibold text-foreground">
                    How to set up
                  </h3>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                    {setupSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </section>
              ) : null}

              {provider.docs_url ? (
                <a
                  href={provider.docs_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-sm text-sm text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Provider docs
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              ) : null}

              {provider.secret_fields.length > 0 ? (
                <section
                  aria-labelledby={`keys-${provider.name}`}
                  className="space-y-4"
                  data-testid="enrichment-provider-keys"
                >
                  <h3 id={`keys-${provider.name}`} className="text-sm font-semibold text-foreground">
                    {provider.secret_fields.length === 1 ? 'Key' : 'Keys'}
                  </h3>
                  {/* Keys are real secrets in both stacks: the Demo note above the switches
                      says changes there are discarded, so the sheet states the exception
                      where the keys are entered. */}
                  {demoActive && canManage ? (
                    <p className="text-sm text-muted-foreground" data-testid="enrichment-demo-key-note">
                      Keys are saved for real, also in Demo Mode, and stay after it ends.
                    </p>
                  ) : null}
                  {readOnly && canManage ? (
                    <p className="text-sm text-muted-foreground" data-testid="enrichment-locked-key-note">
                      Keys cannot be changed while the settings lock is on.
                    </p>
                  ) : null}
                  {provider.secret_fields.map((f) => (
                    <ProviderSecretField
                      key={f.key}
                      providerName={provider.name}
                      field={f}
                      canManage={canManage}
                      disabled={readOnly}
                      onConfigured={(key, configured, keyPresent) =>
                        onSecretConfigured(provider.name, key, configured, keyPresent)
                      }
                      guide={<KeyGuideTrigger surface="enrichment" id={provider.name} field={f.key} />}
                    />
                  ))}
                </section>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
};

/* ------------------------------------------------------------- lookup box --- */

/** The empty result's words: why nothing was queried, or that nothing answered. */
export function lookupEmptyCopy(
  notQueried: EnrichmentLookupResult['not_queried'],
): { title: string; description: string } {
  if (notQueried === 'demo_mode') {
    return {
      title: 'No provider was queried',
      description: 'Lookups do not run in Demo Mode, so the result is always empty.',
    };
  }
  if (notQueried === 'disabled') {
    return {
      title: 'No provider was queried',
      description: 'Enrichment is off. Turn it on above to query the enabled providers.',
    };
  }
  return {
    title: 'No provider returned data',
    description:
      'No enabled, capable provider returned a result for this indicator. Enable more providers or add their keys above.',
  };
}

const LookupBox: React.FC = () => {
  const [indicator, setIndicator] = React.useState('');
  // 'auto' is the auto-detect sentinel (Radix Select needs a non-empty value).
  const [kind, setKind] = React.useState('auto');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [result, setResult] = React.useState<EnrichmentLookupResult | null>(null);

  const run = React.useCallback(async () => {
    const value = indicator.trim();
    if (!value) return;
    setLoading(true);
    setError(null);
    try {
      const res = await enrichmentApi.lookup(value, kind && kind !== 'auto' ? kind : undefined);
      setResult(res);
    } catch (e) {
      setError(e);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [indicator, kind]);

  return (
    <div className="space-y-4" data-testid="enrichment-lookup">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="enr-indicator">Indicator</Label>
          <Input
            id="enr-indicator"
            placeholder="For example 8.8.8.8, evil.example.com or a SHA-256"
            value={indicator}
            onChange={(e) => setIndicator(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void run();
              }
            }}
            className="font-mono"
            aria-label="Indicator to enrich"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="enr-kind">Kind</Label>
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger id="enr-kind" className="w-44" aria-label="Indicator kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INDICATOR_KINDS.map((k) => (
                <SelectItem key={k.value || 'auto'} value={k.value}>
                  {k.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => void run()} disabled={!indicator.trim() || loading}>
          {loading ? <LoadingGlyph size="xs" /> : <Search className="size-4" aria-hidden />}
          Look up
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertTitle>Lookup failed</AlertTitle>
          <AlertDescription>{errMsg(error, 'Request failed.')}</AlertDescription>
        </Alert>
      ) : loading ? (
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : result ? (
        <div className="space-y-3">
          {/* fused summary: values are backend-derived, rendered as plain badges */}
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2.5">
            <Badge variant="outline" className="font-mono">
              {humanizeToken(result.kind)}
            </Badge>
            <Badge variant={repVariant(result.reputation_score)}>
              reputation {typeof result.reputation_score === 'number' ? result.reputation_score : DASH}
            </Badge>
            {result.is_malicious ? (
              <Badge variant="critical" className="gap-1">
                {/* Threat-signaling icon (ShieldAlert), not ShieldCheck: a check-shield
                    reads as "safe/verified" and contradicts a malicious verdict (G9
                    non-color signaling). */}
                <ShieldAlert className="size-3" aria-hidden />
                flagged malicious
              </Badge>
            ) : (
              <Badge variant="success">no malicious verdict</Badge>
            )}
            {result.country ? (
              <Badge variant="secondary">{humanizeToken(result.country)}</Badge>
            ) : null}
            <span className="ml-auto text-sm text-muted-foreground">
              {result.queried} provider{result.queried === 1 ? '' : 's'} queried
            </span>
          </div>

          {result.providers.length === 0 ? (
            <EmptyState
              icon={Search}
              compact
              {...lookupEmptyCopy(result.not_queried)}
            />
          ) : (
            <div className="space-y-2">
              {result.providers.map((p, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="default">
                      {/* provider name is fenced/escaped backend data → plain text */}
                      {String(p.provider ?? `provider ${i + 1}`)}
                    </Badge>
                    {typeof p.reputation_score === 'number' ? (
                      <Badge variant={repVariant(p.reputation_score)}>
                        score {p.reputation_score}
                      </Badge>
                    ) : null}
                  </div>
                  {lookupGotNoAnswer(p) ? (
                    <p className="text-sm text-muted-foreground" data-testid="lookup-no-answer">
                      abuse.ch did not answer this lookup.
                    </p>
                  ) : null}
                  {/* Whole result object is UNTRUSTED: render fenced (#9). */}
                  <CodeBlock value={p} wrap maxHeightClassName="max-h-60" />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Enter an indicator and run a lookup to preview the enrichment result. Results
          are cached and treated as untrusted evidence.
        </p>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------- panel - */

/** The enrichment settings the editor read, for a host field outside it. */
export interface EnrichmentSettingsLoaded {
  /** The cache lifetime, in seconds, of the settings the editor writes. */
  cacheTtlSeconds?: number;
  /** True while those settings are the Demo sandbox's copy. */
  demoActive: boolean;
}

/**
 * What a host field that saves the same settings (the cache lifetime) hands back to the
 * editor, so the editor reads the settings again when that save went to another stack
 * than the one it read, or was refused because Demo Mode moved meanwhile.
 */
export interface EnrichmentProvidersEditorHandle {
  /** Report a save's answer, or its error: the editor re-reads when the stack moved. */
  afterSave: (saved: EnrichmentConfigSaved | null, error?: unknown) => void;
}

export interface EnrichmentProvidersEditorProps {
  className?: string;
  /** Suppress the panel's own heading (when hosted inside a Settings section). */
  embedded?: boolean;
  /**
   * The settings lock is on (Settings' `read_only_settings_mode`): every switch and key
   * field is disabled, since the server refuses the save.
   */
  readOnly?: boolean;
  /**
   * Called each time the editor reads the settings (on mount, on Refresh, and when Demo
   * Mode is turned on, turned off or reset), so a host field such as the cache lifetime
   * shows the same settings, of the same stack, that the editor's switches save.
   */
  onSettingsLoaded?: (settings: EnrichmentSettingsLoaded) => void;
  /** A host field that saves the same settings reports its saves here (see the handle). */
  handleRef?: React.Ref<EnrichmentProvidersEditorHandle>;
}

export function EnrichmentProvidersEditor({
  className,
  embedded = false,
  readOnly = false,
  onSettingsLoaded,
  handleRef,
}: EnrichmentProvidersEditorProps) {
  const [providers, setProviders] = React.useState<EnrichmentProviderManifest[]>([]);
  const [enrichmentEnabled, setEnrichmentEnabled] = React.useState(true);
  const [fusionEnabled, setFusionEnabled] = React.useState(false);
  // Whether the settings shown are the Demo sandbox's copy, and of which Demo run (from
  // the listing itself, so the note always describes the stack the switches were read
  // from, and a save can tell when it landed in another one).
  const [demoActive, setDemoActive] = React.useState(false);
  const shownStackRef = React.useRef<{ demoActive: boolean; runId: string | null }>({
    demoActive: false,
    runId: null,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  // provider name with an in-flight enable/disable toggle (disables its switch).
  const [togglingName, setTogglingName] = React.useState<string | null>(null);
  const [savingFlag, setSavingFlag] = React.useState(false);
  // The provider whose detail sheet is open (by name, so it follows refreshed data).
  const [openName, setOpenName] = React.useState<string | null>(null);

  const canManage = useCan('enrichment', 'manage');
  // The host's callback, read through a ref so a new function each render never reloads.
  const onSettingsLoadedRef = React.useRef(onSettingsLoaded);
  onSettingsLoadedRef.current = onSettingsLoaded;

  // Each read is numbered; only the newest one may change what the editor shows. A read
  // sent before Demo Mode moved (the mount read, a slow Refresh) can answer after the
  // read sent because it moved, and would otherwise show the other stack's settings.
  const loadSeqRef = React.useRef(0);
  const load = React.useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await enrichmentApi.providers();
      if (seq !== loadSeqRef.current) return;
      const inDemo = res.demo_active === true;
      setProviders(res.providers ?? []);
      setEnrichmentEnabled(res.enrichment_enabled);
      setFusionEnabled(res.fusion_enabled);
      shownStackRef.current = { demoActive: inDemo, runId: res.demo_run_id ?? null };
      setDemoActive(inDemo);
      onSettingsLoadedRef.current?.({
        cacheTtlSeconds: typeof res.cache_ttl_seconds === 'number' ? res.cache_ttl_seconds : undefined,
        demoActive: inDemo,
      });
    } catch (e) {
      if (seq === loadSeqRef.current) setError(e);
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Demo Mode turned on, turned off or reset (a new run with a fresh copy) while the
  // editor is open: the switches would describe another stack's settings, so read them
  // again. The identity is the Demo flag with the run id, so a reset counts too. The OFF
  // stand-in before the first status read and after a failed one (`confirmed === false`)
  // is no answer and changes nothing.
  const demo = useDemo();
  const demoKey =
    demo.confirmed === false ? null : `${demo.active ? 'demo' : 'off'}:${demo.status.run_id ?? ''}`;
  const demoSeenRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (demoKey === null) return;
    const previous = demoSeenRef.current;
    demoSeenRef.current = demoKey;
    if (previous !== null && previous !== demoKey) void load();
  }, [demoKey, load]);

  /**
   * After a save: when it went to another stack than the one the switches were read from
   * (Demo Mode was turned on, turned off or reset in between), read the settings again so
   * the page shows the stack it now edits. A refused save for that reason reads them
   * again too.
   */
  const afterSave = React.useCallback(
    (saved: Pick<EnrichmentConfigSaved, 'demo_active' | 'demo_run_id'> | null, error?: unknown) => {
      const shown = shownStackRef.current;
      const moved =
        (saved !== null &&
          ((typeof saved.demo_active === 'boolean' && saved.demo_active !== shown.demoActive) ||
            (saved.demo_run_id !== undefined && (saved.demo_run_id ?? null) !== shown.runId))) ||
        isDemoModeChanged(error);
      if (moved) void load();
    },
    [load],
  );
  React.useImperativeHandle(handleRef, () => ({ afterSave }), [afterSave]);

  /** Flip one provider's `use_*` toggle (optimistic, reverted on failure). */
  const toggleProvider = React.useCallback(
    async (provider: EnrichmentProviderManifest, on: boolean) => {
      setTogglingName(provider.name);
      // optimistic
      setProviders((prev) =>
        prev.map((p) => (p.name === provider.name ? { ...p, enabled_by_config: on } : p)),
      );
      try {
        const saved = await enrichmentApi.setEnrichmentConfig({ [provider.config_key]: on });
        toast.success(`${provider.display_name} ${on ? 'enabled' : 'disabled'}.`);
        afterSave(saved);
      } catch (e) {
        // revert on failure
        setProviders((prev) =>
          prev.map((p) => (p.name === provider.name ? { ...p, enabled_by_config: !on } : p)),
        );
        toast.error(errMsg(e, 'Could not update the provider.'));
        afterSave(null, e);
      } finally {
        setTogglingName(null);
      }
    },
    [afterSave],
  );

  const setMasterFlag = React.useCallback(
    async (field: 'enabled' | 'fusion_enabled', value: boolean) => {
      setSavingFlag(true);
      if (field === 'enabled') setEnrichmentEnabled(value);
      else setFusionEnabled(value);
      try {
        const saved = await enrichmentApi.setEnrichmentConfig({ [field]: value });
        toast.success('Enrichment settings saved.');
        afterSave(saved);
      } catch (e) {
        if (field === 'enabled') setEnrichmentEnabled(!value);
        else setFusionEnabled(!value);
        toast.error(errMsg(e, 'Could not save the setting.'));
        afterSave(null, e);
      } finally {
        setSavingFlag(false);
      }
    },
    [afterSave],
  );

  const onSecretConfigured = React.useCallback(
    (name: string, key: string, configured: boolean, keyPresent: boolean) => {
      setProviders((prev) => sharedKeyUpdate(prev, name, key, configured, keyPresent));
    },
    [],
  );

  /* ---- derived ---- */
  const enabledCount = React.useMemo(
    () => providers.filter((p) => p.enabled_by_config).length,
    [providers],
  );

  const openProvider = React.useMemo(
    () => providers.find((p) => p.name === openName) ?? null,
    [providers, openName],
  );
  // The sheet opens from a provider row (no Radix trigger): focus returns to that row's
  // name when it closes, so a keyboard user keeps their place in the list (SPEC §3.3).
  const sheetOpener = useReturnFocus();

  return (
    <div className={cn('space-y-10', className)}>
      {!embedded ? (
        <div className="space-y-1">
          <h2 className="text-md font-semibold text-foreground">Enrichment providers</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Threat-intel providers the investigator queries for IOC reputation, geo and
            context (cached in Redis). Keys are stored write-only; enrichment is advisory
            and never changes a case decision.
          </p>
        </div>
      ) : null}

      {/* On a providers-load failure, replace the config body (master flags + list) with
          the shared LoadError so we never show contradictory "no providers registered"
          copy alongside live, writable master switches. */}
      {error ? (
        <LoadError
          error={error}
          title="Could not load enrichment providers"
          onRetry={() => void load()}
        />
      ) : (
        <>
          <SettingsGroup
            title="Lookups"
            caption={
              readOnly
                ? 'Read-only while the settings lock is on.'
                : 'Saved as soon as you change a switch.'
            }
          >
            <SettingRow
              variant="switch"
              label="Enrichment enabled"
              help="Master switch for all provider lookups."
              checked={enrichmentEnabled}
              disabled={!canManage || readOnly || savingFlag || loading}
              onCheckedChange={(v) => void setMasterFlag('enabled', v)}
            />
            {/* Off is a live condition, stated in words; the provider list below stays at
                full contrast because it remains editable (WCAG 1.4.3, no dimming). Between
                two switches it takes their form row width, so the group keeps one right
                edge in this full-width section. In Demo Mode the cause is Demo Mode, not
                the switch, so the Demo note replaces the off note. */}
            {demoActive && !loading ? (
              <SettingRow variant="block" width="form">
                <Callout intent="warning" title="Demo Mode is on" data-testid="enrichment-demo-callout">
                  No provider is queried in Demo Mode. Changes to these switches and the cache
                  lifetime apply to the demo only and are discarded when Demo Mode ends or is
                  reset. Provider keys you save are saved for real.
                </Callout>
              </SettingRow>
            ) : !enrichmentEnabled && !loading ? (
              <SettingRow variant="block" width="form">
                <Callout intent="warning" data-testid="enrichment-off-callout">
                  Enrichment is off. No provider is queried until you turn it on.
                </Callout>
              </SettingRow>
            ) : null}
            <SettingRow
              variant="switch"
              label="Fuse provider scores"
              help="Combine providers into one normalised reputation score."
              checked={fusionEnabled}
              disabled={!canManage || readOnly || savingFlag || loading}
              onCheckedChange={(v) => void setMasterFlag('fusion_enabled', v)}
            />
          </SettingsGroup>

          <SettingsGroup
            title="Providers"
            caption={loading ? undefined : `${enabledCount} of ${providers.length} on`}
            action={
              <RefreshButton
                onClick={() => void load()}
                refreshing={loading}
                label="Refresh providers"
                display="icon"
              />
            }
          >
            {/* A reload with providers on screen (Round 21, UIL 7.7): a slim bar on top
                while the list stays; only a first load draws the static rows. */}
            {loading && providers.length > 0 ? (
              <div className="relative">
                <LoadingBar size="sm" label="Loading providers" className="absolute inset-x-0 -top-1.5 z-10" />
              </div>
            ) : null}
            {loading && providers.length === 0 ? (
              <SettingRow variant="block">
                <div className="space-y-3">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              </SettingRow>
            ) : providers.length === 0 ? (
              <SettingRow variant="block">
                <EmptyState
                  icon={Globe}
                  title="No enrichment providers"
                  description="No providers are registered. Check the backend enrichment configuration."
                />
              </SettingRow>
            ) : (
              // A list on the panel's full width: each provider's long description needs
              // the room, and its status and switch sit on the row's end like a table's
              // last column (only labelled setting rows cap their content).
              <SettingRow variant="block" bleed>
                <ListRows aria-label="Enrichment providers">
                  {providers.map((p) => (
                    <ProviderRow
                      key={p.name}
                      provider={p}
                      canManage={canManage}
                      readOnly={readOnly}
                      toggling={togglingName === p.name}
                      onToggle={(prov, on) => void toggleProvider(prov, on)}
                      onOpen={(prov) => {
                        sheetOpener.remember();
                        setOpenName(prov.name);
                      }}
                    />
                  ))}
                </ListRows>
              </SettingRow>
            )}
            {!canManage && !loading ? (
              <SettingRow variant="block">
                <p className="text-sm text-muted-foreground">
                  You have read-only access to enrichment settings. Provider toggles and keys
                  need the enrichment:manage permission.
                </p>
              </SettingRow>
            ) : null}
          </SettingsGroup>
        </>
      )}

      {/* try a lookup: read-only; the server enforces enrichment:read */}
      <SettingsGroup
        title="Try a lookup"
        caption="Enrich one observable across the enabled providers, exactly as the investigator sees it."
      >
        <SettingRow variant="block">
          <LookupBox />
        </SettingRow>
      </SettingsGroup>

      <ProviderSheet
        provider={openProvider}
        canManage={canManage}
        demoActive={demoActive}
        readOnly={readOnly}
        onClose={() => setOpenName(null)}
        onCloseAutoFocus={sheetOpener.onCloseAutoFocus}
        onSecretConfigured={onSecretConfigured}
      />
    </div>
  );
}

export default EnrichmentProvidersEditor;
