/**
 * Round 19 SRC (sources SPEC 5.5): one manifest field of a connector, driven by the
 * backend manifest so any connector is configured with no per-connector UI (ported from
 * the retired SourceEditor). A secret is write-only: never echoed, shown as "Saved" or,
 * when its value was lost at restart, "Enter again (lost at restart)". A secret shows the
 * manifest's help once (the old doubled sentence is gone, S12).
 *
 * Round 21 (KGD-D4, F4, F5, F16): no help popover in any branch. The help stays under the
 * field; `help_link` is an inline **Learn more** link and `help_code` a closed **Show an
 * example** disclosure with **Copy**, both under the help line, never beside a label or a
 * switch. A field with a ready guide shows **Where do I find this?** in the example's place
 * and carries `data-guide-field`. A receiver's token or shared secret offers **Generate a
 * token** (KGD-D11) unless the form is read-only. A field with a guide or an example spans
 * the Connection grid and stops at 46rem (review KX-3, KX-5).
 */
import * as React from 'react';
import { CheckCircle2, ChevronDown, Copy, ExternalLink, FileUp } from 'lucide-react';
import { toast } from 'sonner';

import { copyText } from '@/lib/clipboard';
import type { AuthField } from '@/lib/types';
import { cn } from '@/lib/cn';
import { findGuide, GeneratedSecret, KeyGuideTrigger, type GuidePatterns } from '@/soc/key-guides';
import { NumberField } from '@/soc/components/NumberField';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Switch } from '@/ui/switch';
import { Textarea } from '@/ui/textarea';

import { SectionLevelContext } from './SectionShell';

const CERT_ACCEPT = '.pem,.crt,.cer,.txt';

export const RequiredMark = () => (
  <span className="text-critical-text" aria-hidden>
    {' '}
    *
  </span>
);

function isCertField(f: AuthField): boolean {
  const k = (f.key || '').toLowerCase();
  return k.includes('ca_cert') || k.endsWith('_pem');
}

function CertFilePicker({ id, onText }: { id: string; onText: (text: string) => void }) {
  const [err, setErr] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const onPick = (files: FileList | null) => {
    setErr(null);
    const file = files && files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onText(String(reader.result || '').trim());
    reader.onerror = () => setErr('Could not read the certificate file.');
    reader.readAsText(file);
  };
  return (
    <div className="space-y-1">
      <input
        ref={inputRef}
        id={`${id}-file`}
        type="file"
        accept={CERT_ACCEPT}
        className="hidden"
        onChange={(e) => onPick(e.target.files)}
        aria-label="Choose a certificate file"
      />
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
        <FileUp className="size-4" aria-hidden /> Choose a .pem or .crt file
      </Button>
      <p className="text-xs text-muted-foreground">The file is read in this browser; only its text is kept.</p>
      {err ? <p className="text-xs text-critical-text">{err}</p> : null}
    </div>
  );
}

/**
 * The field's **Learn more** link (KGD-D4), or nothing for a `help_link` that is not http(s):
 * a manifest can come from a connector plugin, so no other scheme becomes a link.
 */
function LearnMore({ href, label }: { href: string; label: string }) {
  if (!/^https?:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      Learn more<span className="sr-only"> about {label} (opens in a new tab)</span>
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

/**
 * A disclosure summary in the trigger's grammar (review KX-10): the label, then a chevron
 * that turns when it opens, no native marker. Its `details` carries `group`.
 */
export const DISCLOSURE_SUMMARY =
  'flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-medium text-foreground ' +
  '[&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function DisclosureChevron() {
  return (
    <ChevronDown
      className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
      aria-hidden
    />
  );
}

/** The field's example code in a closed **Show an example** disclosure, with **Copy**. */
function FieldExample({ code, language, label }: { code: string; language?: string; label: string }) {
  const copy = async () => {
    if (await copyText(code)) toast.success('Copied');
    else toast.error('The example could not be copied. Select it and copy it instead.');
  };
  return (
    <details className="group rounded-md border border-border bg-muted/30 px-3 py-1.5 text-xs" data-testid="field-example">
      <summary className={DISCLOSURE_SUMMARY}>
        Show an example
        <DisclosureChevron />
      </summary>
      <div className="mt-2 space-y-1.5 pb-1">
        <div className="flex items-center justify-between gap-2">
          {language ? <span className="font-mono text-muted-foreground">{language}</span> : <span />}
          <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => void copy()}>
            <Copy aria-hidden />
            Copy
          </Button>
        </div>
        {/* A named, focusable region, so a long example scrolls from the keyboard (review
            KX-3, axe scrollable-region-focusable), as a key guide's code does. */}
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- a scrollable region must take focus */}
        <pre
          role="region"
          tabIndex={0}
          aria-label={`Example for ${label}`}
          className="overflow-x-auto whitespace-pre rounded bg-card p-2 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {code}
        </pre>
        {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
      </div>
    </details>
  );
}

/**
 * What follows a field's help line: **Learn more** and the field's guide trigger on one line
 * (review KX-13) or, without a guide, **Learn more** and then its example (KGD-D4). The guide's
 * title is one level under the section that holds the field (integration review EXP-1): h3 on
 * the source page, h4 in the Add a source flow, h5 in the setup wizard's step.
 */
function FieldAfterHelp({
  field: f,
  sourceType,
  patterns,
}: {
  field: AuthField;
  sourceType?: string;
  patterns?: GuidePatterns;
}) {
  const level = React.useContext(SectionLevelContext);
  const hasGuide = fieldHasGuide(sourceType, f);
  const link = f.help_link && /^https?:\/\//i.test(f.help_link) ? f.help_link : '';
  const code = f.help_code || '';
  if (!link && !hasGuide && !code) return null;
  const learn = link ? <LearnMore href={link} label={f.label} /> : null;
  if (hasGuide && sourceType) {
    return (
      <KeyGuideTrigger
        surface="source"
        id={sourceType}
        field={f.key}
        patterns={patterns}
        lead={learn}
        headingLevel={(level + 1) as 3 | 4 | 5}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      {learn ? <p className="text-xs">{learn}</p> : null}
      {code ? <FieldExample code={code} language={f.help_code_language} label={f.label} /> : null}
    </div>
  );
}

/** Whether this field of this connector has a ready guide (it then spans the grid, KGD-D16). */
export function fieldHasGuide(sourceType: string | undefined, f: AuthField): boolean {
  if (!sourceType) return false;
  const guide = findGuide('source', sourceType, f.key);
  return Boolean(guide && guide.field === f.key);
}

/**
 * Whether the field spans the Connection grid: a guide (KGD-D16) or an example (review KX-3)
 * needs the room, so a long command is not cut to half the form.
 */
export function fieldSpansGrid(sourceType: string | undefined, f: AuthField): boolean {
  return fieldHasGuide(sourceType, f) || Boolean(f.help_code);
}

/**
 * A field that spans the grid keeps one readable column (review KX-5): its input, help and
 * guide stop at the measure Settings rows keep (46rem holds the 38rem picture viewer).
 */
export const WIDE_FIELD_MAX = 'max-w-[46rem]';

export interface FieldRowProps {
  field: AuthField;
  idBase: string;
  config: Record<string, unknown>;
  secrets: Record<string, string>;
  configuredSecrets: string[];
  /** Secret names whose values were lost at restart. */
  secretLost: string[];
  showValidation: boolean;
  setConfig: (key: string, v: unknown) => void;
  setSecret: (key: string, v: string) => void;
  disabled?: boolean;
  /** A problem with this field's value from outside it (a syslog port another source listens on). */
  error?: string | null;
  /** The connector's `source_type`: guides are looked up by it (KGD-D12). */
  sourceType?: string;
  /** The index patterns the Elasticsearch key guide may write in (KGD-D15). */
  patterns?: GuidePatterns;
}

export function FieldRow({
  field: f,
  idBase,
  config,
  secrets,
  configuredSecrets,
  secretLost,
  showValidation,
  setConfig,
  setSecret,
  disabled,
  error,
  sourceType,
  patterns,
}: FieldRowProps) {
  const id = `${idBase}-${f.key}`;
  const guided = fieldHasGuide(sourceType, f);
  const wide = fieldSpansGrid(sourceType, f) ? WIDE_FIELD_MAX : undefined;
  const after = <FieldAfterHelp field={f} sourceType={sourceType} patterns={patterns} />;
  const helpId = `${id}-help`;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [f.help ? helpId : null, errorId].filter(Boolean).join(' ') || undefined;
  const lost = Boolean(f.secret) && secretLost.includes(f.key);
  const saved = Boolean(f.secret) && configuredSecrets.includes(f.key) && !lost;
  const invalid =
    showValidation &&
    Boolean(f.required) &&
    f.default == null &&
    (f.secret ? !secrets[f.key] && !saved : config[f.key] === undefined || config[f.key] === null || config[f.key] === '');
  const help = f.help ? (
    <p id={helpId} className="text-xs text-muted-foreground">
      {f.help}
    </p>
  ) : null;

  if (f.type === 'number') {
    const stored = config[f.key];
    const fallback = typeof f.default === 'number' ? f.default : undefined;
    const current =
      typeof stored === 'number' && Number.isFinite(stored)
        ? stored
        : typeof stored === 'string' && stored.trim() !== '' && Number.isFinite(Number(stored))
          ? Number(stored)
          : fallback ?? null;
    return (
      <div className={cn('space-y-1.5', wide)} data-guide-field={guided ? f.key : undefined}>
      <NumberField
        label={
          <>
            {f.label}
            {f.required ? <RequiredMark /> : null}
          </>
        }
        description={f.help}
        error={error || (invalid ? `${f.label} is required.` : undefined)}
        value={current}
        onChange={(next) => setConfig(f.key, next)}
        step="any"
        defaultValue={fallback}
        empty={fallback === undefined ? 'keep' : 'default'}
        placeholder={f.placeholder || undefined}
        required={f.required}
        disabled={disabled}
      />
      {after}
      </div>
    );
  }

  if (f.type === 'bool') {
    const checked = config[f.key] === undefined ? Boolean(f.default) : Boolean(config[f.key]);
    return (
      <div className={cn('space-y-1.5', wide)} data-guide-field={guided ? f.key : undefined}>
        <div className="flex items-center gap-2">
          <Switch
            id={id}
            checked={checked}
            onCheckedChange={(c) => setConfig(f.key, c)}
            aria-describedby={f.help ? helpId : undefined}
            disabled={disabled}
          />
          <Label htmlFor={id} className="cursor-pointer">
            {f.label}
          </Label>
        </div>
        {help}
        {after}
      </div>
    );
  }

  let control: React.ReactNode;
  const common = {
    id,
    'aria-invalid': invalid || Boolean(error) || undefined,
    'aria-required': (Boolean(f.required) && f.default == null) || undefined,
    'aria-describedby': describedBy,
    disabled,
  };
  switch (f.type) {
    case 'password':
      control = (
        <Input
          {...common}
          type="password"
          autoComplete="off"
          placeholder={saved ? 'Saved. Type to replace it' : lost ? 'Enter it again' : f.placeholder || ''}
          value={secrets[f.key] || ''}
          onChange={(e) => setSecret(f.key, e.target.value)}
          className={cn(invalid && 'border-critical')}
        />
      );
      break;
    case 'textarea': {
      const area = f.secret ? (
        <Textarea
          {...common}
          placeholder={saved ? 'Saved. Paste to replace it' : f.placeholder || ''}
          value={secrets[f.key] || ''}
          onChange={(e) => setSecret(f.key, e.target.value)}
          className={cn('min-h-[6rem] font-mono text-xs', invalid && 'border-critical')}
        />
      ) : (
        <Textarea
          {...common}
          placeholder={f.placeholder || ''}
          value={String(config[f.key] ?? f.default ?? '')}
          onChange={(e) => setConfig(f.key, e.target.value)}
          className={cn('min-h-[6rem] font-mono text-xs', invalid && 'border-critical')}
        />
      );
      control = isCertField(f) && !f.secret && !disabled ? (
        <div className="space-y-2">
          {area}
          <CertFilePicker id={id} onText={(value) => setConfig(f.key, value)} />
        </div>
      ) : (
        area
      );
      break;
    }
    case 'select': {
      const current = String(config[f.key] ?? f.default ?? '');
      control = (
        <Select value={current || undefined} onValueChange={(v) => setConfig(f.key, v)} disabled={disabled}>
          <SelectTrigger {...common} className={cn(invalid && 'border-critical')}>
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {(f.options || []).map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
      break;
    }
    case 'multiselect': {
      const selected = Array.isArray(config[f.key])
        ? (config[f.key] as string[])
        : Array.isArray(f.default)
          ? (f.default as string[])
          : [];
      control = (
        <Input
          {...common}
          placeholder={f.placeholder || 'Values separated by commas'}
          value={selected.join(', ')}
          onChange={(e) =>
            setConfig(
              f.key,
              e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
          className={cn(invalid && 'border-critical')}
        />
      );
      break;
    }
    default:
      control = (
        <Input
          {...common}
          placeholder={f.placeholder || ''}
          value={String(config[f.key] ?? f.default ?? '')}
          onChange={(e) => setConfig(f.key, e.target.value)}
          className={cn(invalid && 'border-critical')}
        />
      );
  }

  // A receiver's token or shared secret the person makes in the browser (KGD-D11).
  const offersToken = f.generate === 'token' && !disabled && (f.type === 'password' || (f.type === 'textarea' && Boolean(f.secret)));

  // The field reads top down (review KX-9): the input, its help, then Generate and the new
  // token, the error, and last the field's guide.
  return (
    <div className={cn('space-y-1.5', wide)} data-guide-field={guided ? f.key : undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Label htmlFor={id}>
          {f.label}
          {f.required && f.default == null ? <RequiredMark /> : null}
        </Label>
        {saved ? (
          <span className="inline-flex items-center gap-1 text-xs font-normal text-success-text">
            <CheckCircle2 className="size-3.5" aria-hidden /> Saved
          </span>
        ) : lost ? (
          <span className="text-xs font-normal text-critical-text">Enter again (lost at restart)</span>
        ) : null}
      </div>
      {control}
      {help}
      {offersToken ? (
        <GeneratedSecret
          fieldKey={f.key}
          value={secrets[f.key] || ''}
          saved={saved}
          onGenerate={(value) => setSecret(f.key, value)}
          inputId={id}
        />
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-critical-text">
          {error}
        </p>
      ) : null}
      {invalid && !error ? <p className="text-xs text-critical-text">{f.label} is required.</p> : null}
      {after}
    </div>
  );
}
