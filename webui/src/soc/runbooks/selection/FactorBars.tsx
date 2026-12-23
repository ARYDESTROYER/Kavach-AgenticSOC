/**
 * Factor and closeness bars (Round 21, R21-RBS SPEC 8.4 and 10): one row per factor, a bar
 * scaled to the largest value and the number. The bar is `aria-hidden`; the row's text carries
 * the label and the value, so nothing depends on the bar or its colour. Forced colours draw the
 * bar with a border. No motion.
 *
 * Labels are built by the caller from recorded case data (rule names, technique ids) and render
 * as text (#9).
 */
import { cn } from '@/lib/cn';

export interface FactorBarRow {
  key: string;
  label: string;
  value: number;
  /** The value as it is shown (the caller's rounding). */
  text: string;
}

export function FactorBars({ rows, label, className }: { rows: readonly FactorBarRow[]; label: string; className?: string }) {
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  if (!rows.length) return null;
  return (
    <ul aria-label={label} className={cn('space-y-1.5', className)} data-factor-bars="">
      {rows.map((row) => {
        const share = max > 0 ? Math.max(0, Math.min(1, row.value / max)) : 0;
        return (
          <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(4rem,1fr)_auto]">
            <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{row.label}</span>
            <span
              aria-hidden
              className="col-span-2 row-start-2 h-2 rounded-sm bg-muted forced-colors:border forced-colors:border-[CanvasText] sm:col-span-1 sm:row-start-auto"
            >
              <span
                className="block h-full rounded-sm bg-primary forced-colors:bg-[CanvasText]"
                style={{ width: `${Math.round(share * 1000) / 10}%` }}
              />
            </span>
            <span className="text-right font-mono text-xs tabular-nums text-foreground">{row.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default FactorBars;
