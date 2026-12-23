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
 * token** (KGD-D11) unless the form is read-only.
 */
import * as React from 'react';
import { CheckCircle2, Copy, ExternalLink, FileUp } from 'lucide-react';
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

/** The field's **Learn more** link, under its help line (KGD-D4). */
function LearnMore({ href, label }: { href: string; label: string }) {
  if (!/^https?:\/\//i.test(href)) return null;
  return (
    <p className="text-xs">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
        className="inline-flex items-center gap-1 rounded-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Learn more<span className="sr-only"> about {label} (opens in a new tab)</span>
        <ExternalLink className="size-3" aria-hidden />
      </a>
    </p>
  );
}

/** The field's example code in a closed **Show an example** disclosure, with **Copy**. */
function FieldExample({ code, language }: { code: string; language?: string }) {
  const copy = async () => {
    if (await copyText(code)) toast.success('Copied');
    else toast.error('The example could not be copied. Select it and copy it instead.');
  };
  return (
    <details className="rounded-md border border-border bg-muted/30 px-3 py-1.5 text-xs" data-testid="field-example">
      <summary className="cursor-pointer rounded-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Show an example
      </summary>
      <div className="mt-2 space-y-1.5 pb-1">
        <div className="flex items-center justify-between gap-2">
          {language ? <span className="font-mono text-muted-foreground">{language}</span> : <span />}
          <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => void copy()}>
            <Copy aria-hidden />
            Copy
          </Button>
        </div>
        <pre className="overflow-x-auto whitespace-pre rounded bg-card p-2 font-mono text-xs leading-relaxed text-foreground">
          {code}
        </pre>
      </div>
    </details>
  );
}

/**
 * What follows a field's help line: **Learn more**, then the field's guide trigger or,
 * without a guide, its example (KGD-D4).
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
  const guide = sourceType ? findGuide('source', sourceType, f.key) : null;
  const hasGuide = Boolean(guide && guide.field === f.key);
  const link = f.help_link || '';
  const code = f.help_code || '';
  if (!link && !hasGuide && !code) return null;
  return (
    <div className="space-y-1.5">
      {link ? <LearnMore href={link} label={f.label} /> : null}
      {hasGuide && sourceType ? (
        <KeyGuideTrigger surface="source" id={sourceType} field={f.key} patterns={patterns} />
      ) : code ? (
        <FieldExample code={code} language={f.help_code_language} />
      ) : null}
    </div>
  );
}

/** Whether this field of this connector has a ready guide (it then spans the grid, KGD-D16). */
export function fieldHasGuide(sourceType: string | undefined, f: AuthField): boolean {
  if (!sourceType) return false;
  const guide = findGuide('source', sourceType, f.key);
  return Boolean(guide && guide.field === f.key);
}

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
  sourceType,
  patterns,
}: FieldRowProps) {
  const id = `${idBase}-${f.key}`;
  const guided = fieldHasGuide(sourceType, f);
  const after = <FieldAfterHelp field={f} sourceType={sourceType} patterns={patterns} />;
  const helpId = `${id}-help`;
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
      <div className="space-y-1.5" data-guide-field={guided ? f.key : undefined}>
      <NumberField
        label={
          <>
            {f.label}
            {f.required ? <RequiredMark /> : null}
          </>
        }
        description={f.help}
        error={invalid ? `${f.label} is required.` : undefined}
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
      <div className="space-y-1.5" data-guide-field={guided ? f.key : undefined}>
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
    'aria-invalid': invalid || undefined,
    'aria-required': (Boolean(f.required) && f.default == null) || undefined,
    'aria-describedby': f.help ? helpId : undefined,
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

  return (
    <div className="space-y-1.5" data-guide-field={guided ? f.key : undefined}>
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
      {offersToken ? (
        <GeneratedSecret
          fieldKey={f.key}
          value={secrets[f.key] || ''}
          saved={saved}
          onGenerate={(value) => setSecret(f.key, value)}
          inputId={id}
        />
      ) : null}
      {help}
      {invalid ? <p className="text-xs text-critical-text">{f.label} is required.</p> : null}
      {after}
    </div>
  );
}
