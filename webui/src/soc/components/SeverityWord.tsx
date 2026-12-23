/**
 * Round 19: `SeverityWord`, the one way a severity reads in a table or list row (Cases,
 * Logs, case Evidence and chat): the band's glyph and the band word ("Critical", "High",
 * "Medium", "Low", "Info") in the band's text colour, with no border and no fill. Summary
 * badges (a campaign's rollup) keep the filled `SeverityBadge`; a record header's meta strip
 * uses this word, with `suffix` ("Critical severity", Round 21 UIG1). An absent or unknown
 * severity reads as the dash.
 *
 * Meaning is never colour alone (WCAG 1.4.1): the word carries it and the glyph repeats it
 * (decorative, `aria-hidden`). Sizes follow `CaseStatus`.
 */
import { cn } from '@/lib/cn';
import { DASH } from '@/lib/format';
import { severityBand } from './badges';
import { SEMANTIC_ICON } from './palette';
import { SEVERITY_LABEL, type SeverityBand } from './semantic-labels';

const BAND_TEXT: Readonly<Record<SeverityBand, string>> = {
  critical: 'text-critical-text',
  high: 'text-high-text',
  medium: 'text-medium-text',
  low: 'text-low-text',
  info: 'text-info-text',
};

export interface SeverityWordProps {
  severity: number | string | null | undefined;
  /** The maximum of a numeric severity scale (default the one 0 to 100 ladder). */
  scaleMax?: number;
  size?: 'sm' | 'md';
  /** Words after the band, in the same colour and title ("Critical severity"). */
  suffix?: string;
  className?: string;
}

export function SeverityWord({ severity, scaleMax = 100, size = 'sm', suffix, className }: SeverityWordProps) {
  const band = severityBand(severity, scaleMax);
  const words = size === 'md' ? 'text-sm' : 'text-xs';
  if (!band) {
    return (
      <span data-severity="" className={cn('inline-flex items-center text-muted-foreground', words, className)}>
        {DASH}
      </span>
    );
  }
  const Icon = SEMANTIC_ICON[band];
  const label = suffix ? `${SEVERITY_LABEL[band]} ${suffix}` : SEVERITY_LABEL[band];
  return (
    <span
      data-severity={band}
      className={cn('inline-flex min-w-0 items-center gap-1 font-medium', BAND_TEXT[band], words, className)}
    >
      {Icon ? <Icon className={cn('shrink-0', size === 'md' ? 'size-3.5' : 'size-3')} aria-hidden /> : null}
      <span className="truncate" title={label}>
        {label}
      </span>
    </span>
  );
}
