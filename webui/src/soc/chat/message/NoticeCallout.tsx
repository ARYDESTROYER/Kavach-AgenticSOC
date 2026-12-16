/**
 * NoticeCallout — the one callout at the top of an answer that explains why it is
 * partial, refused, stopped or failed (chat revamp SPEC §4.5, §10.3 notice placement;
 * Round 12 copy in `notice-copy.ts`).
 *
 * `not_saved` is the quiet "Not saved · Run again to save" line under the meta row (see
 * `MemoryLine`) and `compacted` is a quiet run-log row, so neither is a callout. Chat
 * has no Continue chip (Round 12 SPEC D2/D3): a capped answer in the operator's bounded
 * mode says so here, without an action. The callout is `role="note"`, never a live
 * region: the page announces errors once through the shell announcer (SPEC §10.9).
 *
 * Round 20 (CHATUI D15): it shares the design-system `Callout`'s LOOK (copied classes, never
 * the component, whose error and warning intents carry `role="alert"` and `role="status"`):
 * `rounded-lg border px-4 py-3`, a 16px icon, no accent bar. The error look for failures,
 * the warning look for partial, denied, limited, budget and stopped-repeating answers, the
 * neutral look (the Callout intro's) for a stopped or unsupported one. A restored thread
 * with a failed turn therefore never announces itself.
 */
import * as React from 'react';
import { CircleAlert, CircleStop, RotateCcw, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/cn';
import type { TurnNoticeKind } from '@/lib/types';
import { Button } from '@/ui/button';
import { CALLOUT_NOTICE_KINDS, NOTICE_TITLE, NOTICE_TONE, noticeBody, type NoticeTone } from './notice-copy';

export { CALLOUT_NOTICE_KINDS };

/** The three Callout looks (D15). */
export type NoticeLook = 'error' | 'warning' | 'neutral';

const LOOK_CLASS: Record<NoticeLook, { box: string; ink: string; Icon: React.ComponentType<{ className?: string }> }> = {
  error: { box: 'border-critical/40 bg-critical/10', ink: 'text-critical-text', Icon: CircleAlert },
  warning: { box: 'border-warning/40 bg-warning/10', ink: 'text-warning-text', Icon: TriangleAlert },
  neutral: { box: 'border-border bg-muted/60', ink: 'text-muted-foreground', Icon: CircleStop },
};

/** Kinds that read as neutral facts, not problems: a stopped or unsupported answer. */
const NEUTRAL_KINDS: ReadonlySet<TurnNoticeKind> = new Set<TurnNoticeKind>(['cancelled', 'unsupported']);

/** A notice's look: failures error, stopped and unsupported neutral, the rest warning (D15). */
export function noticeLook(kind: TurnNoticeKind, tone: NoticeTone): NoticeLook {
  if (tone === 'critical') return 'error';
  if (tone === 'neutral' || NEUTRAL_KINDS.has(kind)) return 'neutral';
  return 'warning';
}

export interface NoticeCalloutProps {
  /** The bold first line; defaults to the notice kind's title. */
  title?: string;
  /** The engine-template message (display text). */
  message: string;
  /**
   * The sentence under the title. Default: `message` without a repeat of the title
   * (`noticeBody`); `null` shows the title alone.
   */
  body?: string | null;
  kind?: TurnNoticeKind;
  /** Force a tone (an error turn without a notice reads as critical). */
  tone?: NoticeTone;
  /** Shown only when the notice (or failure) is retryable. */
  actionLabel?: string;
  onAction?: () => void;
  /** The action's icon (default: the retry arrow). */
  actionIcon?: React.ReactNode;
  actionDisabled?: boolean;
  /** A second, quieter action (e.g. "Ask again" on a non-retryable failure). */
  secondaryLabel?: string;
  onSecondary?: () => void;
  className?: string;
}

export function NoticeCallout({
  title,
  message,
  body,
  kind = 'partial',
  tone,
  actionLabel,
  onAction,
  actionIcon,
  actionDisabled = false,
  secondaryLabel,
  onSecondary,
  className,
}: NoticeCalloutProps) {
  const look = noticeLook(kind, tone ?? NOTICE_TONE[kind]);
  const style = LOOK_CLASS[look];
  const heading = title ?? NOTICE_TITLE[kind];
  const text = body === undefined ? noticeBody(heading, message) : body;
  const Icon = style.Icon;
  return (
    <div
      role="note"
      aria-label={heading}
      className={cn('flex items-start gap-3 rounded-lg border px-4 py-3', style.box, className)}
      data-notice-kind={kind}
      data-notice-look={look}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', style.ink)} aria-hidden />
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <p className={cn('font-medium', look === 'neutral' ? 'text-foreground' : style.ink)}>{heading}</p>
        {text ? <p className="text-foreground">{text}</p> : null}
        {(actionLabel && onAction) || (secondaryLabel && onSecondary) ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {actionLabel && onAction ? (
              <Button type="button" size="sm" variant="outline" className="h-7" onClick={onAction} disabled={actionDisabled}>
                {actionIcon ?? <RotateCcw aria-hidden />}
                {actionLabel}
              </Button>
            ) : null}
            {secondaryLabel && onSecondary ? (
              <Button type="button" size="sm" variant="ghost" className="h-7" onClick={onSecondary} disabled={actionDisabled}>
                {secondaryLabel}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
