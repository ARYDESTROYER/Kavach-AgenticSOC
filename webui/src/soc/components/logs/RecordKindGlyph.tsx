/**
 * Round 20 (LOGS SPEC 6.3, CHATUI request 7): the ONE glyph set of a record's kind across
 * the Console. Alert: `BellRing`; Event: `Activity`; Undeclared: `CircleDashed`. The shape
 * carries the meaning (no chip, no hue): an alert reads in the foreground, the others muted.
 * Used by the Kind column of the event tables, the event sheet and the investigator's read
 * list; the chat's Kind cell draws the same three. The words come from `@/lib/record-kind`.
 */
import { Activity, BellRing, CircleDashed, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/cn';
import { recordKindWord, type RecordKind } from '@/lib/record-kind';

export const RECORD_KIND_GLYPH: Readonly<Record<RecordKind, LucideIcon>> = {
  alert: BellRing,
  event: Activity,
  undeclared: CircleDashed,
};

/** The glyph alone (decorative: the word or a screen reader text says the kind). */
export function RecordKindGlyph({ kind, className }: { kind: RecordKind; className?: string }) {
  const Icon = RECORD_KIND_GLYPH[kind];
  return <Icon className={cn('size-3.5 shrink-0', className)} aria-hidden data-record-kind-glyph={kind} />;
}

/** The glyph and the kind's word ("Alert", "Event", "Undeclared"). */
export function RecordKindLabel({
  kind,
  title,
  label,
  className,
}: {
  kind: RecordKind;
  /** A tooltip (where the row's feed is named). */
  title?: string;
  /** Other words than the kind's own (for example a filter word). */
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1',
        kind === 'alert' ? 'font-medium text-foreground' : 'text-muted-foreground',
        className,
      )}
      title={title}
      data-record-kind={kind}
    >
      <RecordKindGlyph kind={kind} />
      <span className="truncate">{label ?? recordKindWord(kind)}</span>
    </span>
  );
}
