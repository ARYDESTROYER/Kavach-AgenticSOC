/**
 * Small shared parts of the Hunts page (Round 20, HUNT SPEC 6): the outcome mark, an entity
 * in plain monospace text, method badges, a copy button and the readable error of a refused
 * write. Every value read from a log renders as a text node (#9). Lazy only.
 */
import * as React from 'react';
import { Check, Copy } from 'lucide-react';

import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { huntErrorCode, huntErrorMessage } from '@/lib/api-hunts';
import type { HuntEntity } from '@/lib/types-hunts';
import { StatusDot, type StatusTone } from '@/design-system';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/tooltip';

import { DEMO_SENTENCE, ENTITY_KIND_WORDS, REVISION_CONFLICT, methodWord } from './text';

/** A status word with its dot (the status axis tokens). */
export function Mark({ tone, children, className, 'data-testid': testId }: { tone: StatusTone; children: React.ReactNode; className?: string; 'data-testid'?: string }) {
  return (
    <StatusDot tone={tone} className={className} data-testid={testId}>
      {children}
    </StatusDot>
  );
}

/** An entity value: its kind in words, then the value in monospace (untrusted text). */
export function EntityText({ entity, className }: { entity: HuntEntity; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-baseline gap-1.5', className)}>
      <span className="shrink-0 text-xs text-muted-foreground">{ENTITY_KIND_WORDS[entity.kind] ?? 'Value'}</span>
      <span className="min-w-0 break-all font-mono text-sm text-foreground">{entity.value}</span>
      {entity.value_truncated ? <span className="shrink-0 text-xs text-muted-foreground">(shortened)</span> : null}
    </span>
  );
}

/** "rmenon with 203.0.113.0/24": the entity and its pair. */
export function EntityPair({ entity, pair, className }: { entity: HuntEntity; pair?: HuntEntity | null; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5', className)}>
      <EntityText entity={entity} />
      {pair ? (
        <>
          <span className="text-xs text-muted-foreground">with</span>
          <EntityText entity={pair} />
        </>
      ) : null}
    </span>
  );
}

/** The plain words of an entity and its pair, for labels and dialogs. */
export function entityWords(entity: HuntEntity, pair?: HuntEntity | null): string {
  return pair ? `${entity.value} with ${pair.value}` : entity.value;
}

export function MethodBadges({ methods, library }: { methods?: readonly string[]; library?: Record<string, string> }) {
  if (!methods?.length) return null;
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap gap-1">
      {methods.map((m) => (
        <Badge key={m} variant="outline" size="sm" className="block min-w-0 max-w-full truncate font-normal" title={methodWord(m, library)}>
          {methodWord(m, library)}
        </Badge>
      ))}
    </span>
  );
}

/** A small Copy button; says Copied for two seconds. */
export function CopyButton({ text, label, className, idleText = 'Copy' }: { text: string; label: string; className?: string; idleText?: string }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn('h-7 gap-1 px-2 text-xs', className)}
      aria-label={label}
      onClick={() => {
        void copyText(text).then((ok) => setCopied(ok));
      }}
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? 'Copied' : idleText}
    </Button>
  );
}

/**
 * The sentence for a refused or failed write: the server's own sentence, except Demo mode's
 * (the page's Demo sentence) and a revision conflict (the page offers Reload beside it).
 */
export function writeErrorText(error: unknown, fallback: string): string {
  const code = huntErrorCode(error);
  if (code === 'hunt_demo_readonly') return DEMO_SENTENCE;
  if (code === 'hunt_revision_conflict') return REVISION_CONFLICT;
  return huntErrorMessage(error) ?? fallback;
}

/** A labelled figure in a meta line ("Reads 11 of 60"). */
export function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums text-foreground">{children}</span>
    </span>
  );
}

/**
 * An action that may be unavailable for a reason (the title row's, the Schedule tab's save
 * bar's): it stays focusable (aria-disabled) and the reason is its tooltip, never a native
 * title, so a keyboard reaches it too.
 */
export function ReasonButton({
  buttonRef,
  reason,
  tipId,
  onClick,
  disabled,
  children,
  variant,
  size,
  ...rest
}: {
  buttonRef?: React.Ref<HTMLButtonElement>;
  reason: string | null;
  tipId: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  variant?: 'default' | 'outline';
  size?: 'default' | 'sm';
  'data-testid'?: string;
}) {
  const button = (
    <Button
      ref={buttonRef}
      type="button"
      variant={variant}
      size={size}
      onClick={() => (reason ? undefined : onClick())}
      disabled={disabled}
      aria-disabled={reason ? true : undefined}
      aria-describedby={reason ? tipId : undefined}
      className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      {...rest}
    >
      {children}
    </Button>
  );
  if (!reason) return button;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent id={tipId}>{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
