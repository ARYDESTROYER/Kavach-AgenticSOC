/**
 * Round 19 SRC (sources SPEC 5.5): one manifest field of a connector, driven by the
 * backend manifest so any connector is configured with no per-connector UI (ported from
 * the retired SourceEditor). A secret is write-only: never echoed, shown as "Saved" or,
 * when its value was lost at restart, "Enter again (lost at restart)". A secret shows the
 * manifest's help once (the old doubled sentence is gone, S12).
 */
import * as React from 'react';
import { CheckCircle2, FileUp } from 'lucide-react';

import type { AuthField } from '@/lib/types';
import { cn } from '@/lib/cn';
import { ConnectorFieldHelp } from '@/soc/components/HelpTip';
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
}: FieldRowProps) {
  const id = `${idBase}-${f.key}`;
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
      <NumberField
        label={
          <>
            {f.label}
            {f.required ? <RequiredMark /> : null}
          </>
        }
        labelAction={<ConnectorFieldHelp field={f} />}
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
    );
  }

  if (f.type === 'bool') {
    const checked = config[f.key] === undefined ? Boolean(f.default) : Boolean(config[f.key]);
    return (
      <div className="space-y-1.5">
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
          <ConnectorFieldHelp field={f} />
        </div>
        {help}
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

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Label htmlFor={id}>
          {f.label}
          {f.required && f.default == null ? <RequiredMark /> : null}
        </Label>
        <ConnectorFieldHelp field={f} />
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
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-critical-text">
          {error}
        </p>
      ) : null}
      {invalid && !error ? <p className="text-xs text-critical-text">{f.label} is required.</p> : null}
    </div>
  );
}
