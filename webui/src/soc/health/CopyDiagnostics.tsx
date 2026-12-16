/**
 * Health › Copy diagnostics (HEALTH SPEC 6.7, HEALTH-D10, HEALTH-D11): reads the server's
 * secret-free support summary (which records one coalesced "Health diagnostics copied" audit
 * row) and copies it as JSON. Copied: the label reads "Copied" for 1.5 s and a polite status
 * says so. A refused clipboard opens a dialog with the JSON selected, to copy by keyboard;
 * focus returns to the button when it closes. A failed read says so beside the button.
 */
import * as React from 'react';
import { Copy } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { copyText } from '@/lib/clipboard';
import { getHealthSupport } from '@/lib/api-health';
import type { HealthSupportSummary } from '@/lib/types-health';

import { HEALTH_COPY } from './copy';

export interface CopyDiagnosticsProps {
  disabled?: boolean;
  /** The read (injectable for tests). */
  read?: (signal?: AbortSignal) => Promise<HealthSupportSummary>;
  /** The clipboard (injectable for tests). */
  copy?: (text: string) => Promise<boolean>;
  className?: string;
}

export function CopyDiagnostics({ disabled, read = getHealthSupport, copy = copyText, className }: CopyDiagnosticsProps) {
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [status, setStatus] = React.useState('');
  const [fallbackText, setFallbackText] = React.useState<string | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const areaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setStatus('');
    try {
      const summary = await read();
      const text = JSON.stringify(summary, null, 2);
      const ok = await copy(text);
      if (ok) {
        setCopied(true);
        setStatus(HEALTH_COPY.copiedStatus);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1500);
      } else {
        setFallbackText(text);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={cn('flex min-w-0 flex-col', className)} data-testid="health-copy">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          ref={buttonRef}
          type="button"
          variant="outline"
          size="sm"
          // Busy stays focusable (`aria-disabled`, a second press is ignored): disabling
          // the focused button would drop a keyboard user to the top of the page.
          disabled={disabled}
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => void run()}
          className="w-full sm:w-auto"
        >
          <Copy aria-hidden />
          {copied ? HEALTH_COPY.copied : HEALTH_COPY.copyDiagnostics}
        </Button>
        {failed ? (
          <span className="text-sm text-critical-text" data-testid="health-copy-failed">
            {HEALTH_COPY.copyFailed}
          </span>
        ) : null}
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {status}
      </span>
      <Dialog
        open={fallbackText !== null}
        onOpenChange={(open) => {
          if (!open) setFallbackText(null);
        }}
      >
        <DialogContent
          hideClose
          className="sm:max-w-2xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const area = areaRef.current;
            if (area) {
              area.focus();
              area.select();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            buttonRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{HEALTH_COPY.copyDiagnostics}</DialogTitle>
            <DialogDescription>{HEALTH_COPY.copyDialogHelp}</DialogDescription>
          </DialogHeader>
          <textarea
            ref={areaRef}
            readOnly
            rows={16}
            value={fallbackText ?? ''}
            aria-label="Diagnostics summary"
            className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setFallbackText(null)}>
              {HEALTH_COPY.close}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
