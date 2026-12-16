/**
 * The Kind cell (Round 20 CHATUI D18, SPEC 6.9): a log record's kind as LOGS's word with a
 * 14px glyph whose SHAPE carries the meaning, no chip and no hue. Alert: `BellRing` (the
 * Logs explorer's alert glyph) and the word in the foreground at 500; Event: `Activity`,
 * muted; Undeclared: `CircleDashed`, muted. Shared by the table cell, the phone event list
 * and the Records by kind entries. The word is LOGS's code-built text, never a log value.
 */
import { Activity, BellRing, CircleDashed, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/cn';
import { recordKindWord, type RecordKind } from '../../record-kind-words';

export const RECORD_KIND_GLYPH: Record<RecordKind, LucideIcon> = {
  alert: BellRing,
  event: Activity,
  undeclared: CircleDashed,
};

export function RecordKindCell({ kind, size = 'sm', className }: { kind: RecordKind; size?: 'sm' | 'xs'; className?: string }) {
  const Icon = RECORD_KIND_GLYPH[kind];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        size === 'xs' ? 'text-xs' : 'text-sm',
        kind === 'alert' ? 'font-medium text-foreground' : 'text-muted-foreground',
        className,
      )}
      data-record-kind={kind}
    >
      <Icon className="size-3.5 shrink-0 forced-colors:text-[CanvasText]" aria-hidden />
      {recordKindWord(kind)}
    </span>
  );
}
