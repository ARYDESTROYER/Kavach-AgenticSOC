/**
 * Round 19 (EVT SPEC 5.7, D43): a log row's level. It renders the one row severity
 * grammar, `SeverityWord` (the band's glyph and word in the band's text colour), and keeps
 * the source's own reading in its tooltip: "Severity 12 on this source's 0 to 15 scale."
 * The level comes from the row (the server names it on the source's scale), else from the
 * raw severity and the source's ceiling. Meaning is never colour alone: the word carries it.
 */
import { cn } from '@/lib/cn';
import type { LogLevel } from '@/lib/types-logs';

import { SeverityWord } from '@/soc/components/SeverityWord';

export interface LogLevelBadgeProps {
  level?: LogLevel | null;
  severity?: number | string | null;
  /** The source's severity ceiling (default the one 0 to 100 ladder). */
  scaleMax?: number;
  className?: string;
}

/** The tooltip: the raw reading on the source's own scale, when there is one. */
export function levelTooltip(severity: number | string | null | undefined, scaleMax = 100): string | undefined {
  if (severity === null || severity === undefined || severity === '') return undefined;
  const raw = typeof severity === 'number' ? String(Math.round(severity * 100) / 100) : String(severity).slice(0, 40);
  return `Severity ${raw} on this source's 0 to ${Math.round(scaleMax * 100) / 100} scale.`;
}

export function LogLevelBadge({ level, severity, scaleMax = 100, className }: LogLevelBadgeProps) {
  // The named level first (already on the source's scale), else the raw value.
  const value = level ?? severity ?? null;
  return (
    <span className={cn('inline-flex min-w-0 max-w-full', className)} title={levelTooltip(severity, scaleMax)}>
      {/* The word ignores the pointer, so the wrapper's tooltip is the one that shows. */}
      <SeverityWord severity={value} scaleMax={level ? 100 : scaleMax} className="pointer-events-none" />
    </span>
  );
}

export default LogLevelBadge;
