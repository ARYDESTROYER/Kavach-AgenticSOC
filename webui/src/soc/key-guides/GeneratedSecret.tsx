/**
 * Round 21 (KGD-D11, SPEC 5.9.5, F11): **Generate a token** under a receiver's token or
 * shared secret. A press makes 32 random bytes in this browser, writes them into the field's
 * draft and shows the value once with **Copy**, so it can be given to the sender before the
 * source is saved. The box goes when the field's draft no longer holds that value (an edit,
 * or the save that clears the draft). The value is never logged, put in the address, kept in
 * storage or shown in a toast; focus stays on the button.
 */
import * as React from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { toast } from 'sonner';

import { copyText } from '@/lib/clipboard';
import { Button } from '@/ui/button';

import { generateToken } from './token';

export interface GeneratedSecretProps {
  /** The manifest field key; `shared_secret` reads as a secret, anything else as a token. */
  fieldKey: string;
  /** The field's current draft value. */
  value: string;
  /** A value is already saved for this field (the new one replaces it). */
  saved: boolean;
  /** Writes the new value into the field's draft. */
  onGenerate: (value: string) => void;
  /** The id of the input the value goes into, so the button can name it. */
  inputId?: string;
}

export function GeneratedSecret({ fieldKey, value, saved, onGenerate, inputId }: GeneratedSecretProps) {
  const noun = fieldKey === 'shared_secret' ? 'secret' : 'token';
  const [generated, setGenerated] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState('');
  const announceTimer = React.useRef<number | null>(null);
  const showing = generated !== null && value === generated;
  React.useEffect(
    () => () => {
      if (announceTimer.current !== null) window.clearTimeout(announceTimer.current);
    },
    [],
  );

  const generate = () => {
    const next = generateToken();
    setGenerated(next);
    onGenerate(next);
    // Emptied first, so a second press is announced again.
    setAnnounce('');
    if (announceTimer.current !== null) window.clearTimeout(announceTimer.current);
    announceTimer.current = window.setTimeout(() => {
      announceTimer.current = null;
      setAnnounce(`A new ${noun} is ready. Copy it now.`);
    }, 50);
  };

  const copy = async () => {
    if (!generated) return;
    if (await copyText(generated)) toast.success('Copied');
    else toast.error(`The ${noun} could not be copied. Select it and copy it instead.`);
  };

  return (
    <div className="space-y-2" data-testid={`generate-${fieldKey}`}>
      <Button type="button" variant="outline" size="sm" onClick={generate} aria-controls={inputId}>
        <KeyRound aria-hidden />
        {saved ? `Generate a new ${noun}` : `Generate a ${noun}`}
      </Button>
      {showing ? (
        <div className="space-y-1.5 rounded-md border border-border bg-muted/40 p-3" data-testid="generated-secret">
          <p className="text-xs font-medium text-foreground">{noun === 'secret' ? 'Your new secret' : 'Your new token'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all rounded bg-card px-2 py-1 font-mono text-xs text-foreground">{generated}</code>
            <Button type="button" variant="outline" size="sm" className="h-7 px-2" onClick={() => void copy()}>
              <Copy aria-hidden />
              Copy
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Copy it now and give it to the sender. After you save, it is never shown again.</p>
          {saved ? <p className="text-xs text-muted-foreground">Saving replaces the saved one, so update the sender too.</p> : null}
        </div>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {showing ? announce : ''}
      </span>
    </div>
  );
}

export default GeneratedSecret;
