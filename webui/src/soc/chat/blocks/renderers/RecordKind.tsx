/**
 * The Kind cell (Round 20 CHATUI D18, SPEC 6.9): a log record's kind as LOGS's word with its
 * 14px glyph, no chip and no hue. The glyph is the Console's one glyph set
 * (`@/soc/components/logs/RecordKindGlyph`: Alert `BellRing`, Event `Activity`, Undeclared
 * `CircleDashed`, the shape carrying the meaning), and the word LOGS's `recordKindWord`. Alert
 * reads in the foreground at 500, Event and Undeclared muted. Shared by the table cell, the
 * phone event list and the Records by kind entries: the one place the chat draws a kind. The
 * word is code-built text, never a log value.
 */
import { cn } from '@/lib/cn';
import { recordKindWord, type RecordKind } from '@/lib/record-kind';
import { RecordKindGlyph } from '@/soc/components/logs/RecordKindGlyph';

export function RecordKindCell({ kind, size = 'sm', className }: { kind: RecordKind; size?: 'sm' | 'xs'; className?: string }) {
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
      <RecordKindGlyph kind={kind} className="forced-colors:text-[CanvasText]" />
      {recordKindWord(kind)}
    </span>
  );
}
