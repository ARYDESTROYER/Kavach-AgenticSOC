/**
 * AssistantMark: the assistant's tile (Round 20 CHATUI D13, SPEC 5.3, 6.4, 6.6).
 *
 * The shell's brand-tile recipe (`NavSidebar`'s BrandTile: `bg-primary/10 dark:bg-accent
 * text-primary`) holding lucide `Sparkles`, in three sizes: 24px (`rounded-md`, the glyph
 * 14px) leads every answer's process line, 32px (`rounded-lg`, 16px) heads the docked
 * start, 40px (`rounded-xl`, 20px) the hero. While a turn runs the tile takes the form of
 * its state: the loading arc while it works (a static arc under reduced motion), an
 * hourglass on a neutral tile while it waits for another answer, the arc on a neutral tile
 * while it recovers or stops; once settled, a muted square when the analyst stopped it and
 * a warning glyph on a critical tint when it failed. There is no gutter and no hairline
 * spine at rest. Decorative (`aria-hidden`): the turn's hidden `h3` names it.
 */
import type * as React from 'react';
import { Hourglass, Sparkles, Square, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/cn';
import { LoadingGlyph } from '@/design-system/loading';

export type AssistantMarkSize = 24 | 32 | 40;

export type AssistantMarkState = 'rest' | 'working' | 'waiting' | 'recovering' | 'stopping' | 'stopped' | 'failed';

const TILE: Record<AssistantMarkSize, string> = {
  24: 'size-6 rounded-md',
  32: 'size-8 rounded-lg',
  40: 'size-10 rounded-xl',
};

const GLYPH: Record<AssistantMarkSize, string> = {
  24: 'size-3.5',
  32: 'size-4',
  40: 'size-5',
};

/** The brand tile (rest and working) or a state's tile. */
const TONE: Record<AssistantMarkState, string> = {
  rest: 'bg-primary/10 text-primary dark:bg-accent',
  working: 'bg-primary/10 text-primary dark:bg-accent',
  waiting: 'bg-muted text-muted-foreground',
  recovering: 'bg-muted text-muted-foreground',
  stopping: 'bg-muted text-muted-foreground',
  stopped: 'bg-muted text-muted-foreground',
  failed: 'bg-critical/10 text-critical-text',
};

export interface AssistantMarkProps {
  size?: AssistantMarkSize;
  state?: AssistantMarkState;
  className?: string;
}

export function AssistantMark({ size = 24, state = 'rest', className }: AssistantMarkProps) {
  const glyph = GLYPH[size];
  let icon: React.ReactNode;
  if (state === 'working' || state === 'recovering' || state === 'stopping') {
    icon = <LoadingGlyph size="sm" className={glyph} />;
  } else if (state === 'waiting') {
    icon = <Hourglass className={glyph} />;
  } else if (state === 'stopped') {
    icon = <Square className={cn(glyph, 'fill-current')} />;
  } else if (state === 'failed') {
    icon = <TriangleAlert className={glyph} />;
  } else {
    icon = <Sparkles className={glyph} />;
  }
  return (
    <span
      aria-hidden="true"
      data-assistant-mark={size}
      data-mark-state={state}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        TILE[size],
        TONE[state],
        'forced-colors:border forced-colors:border-[CanvasText]',
        className,
      )}
    >
      {icon}
    </span>
  );
}
