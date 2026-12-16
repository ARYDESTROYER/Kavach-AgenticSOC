/**
 * Health (Round 20, HEALTH SPEC 6.5): the unit formats of the Health page. Pure and lazy:
 * only the Health chunk imports it.
 *
 * Bytes are binary multiples with the short names the server's own sentences use (KB, MB,
 * GB, TB; one decimal under 10, none above), durations read "3 d 4 h", "12 min", "45 s",
 * and latencies "4 ms" under a second and "1.8 s" above. A value that is not a finite
 * number reads as the shared dash; callers that must say "Not measured" check for `null`
 * first.
 */
import { DASH, fmtNumber } from '@/lib/format';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** "412 MB", "2.0 GB", "512 B". */
export function formatBytes(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  let n = Math.max(0, value);
  for (let i = 0; i < BYTE_UNITS.length; i += 1) {
    const unit = BYTE_UNITS[i];
    if (n < 1024 || i === BYTE_UNITS.length - 1) {
      if (unit === 'B') return `${Math.round(n)} B`;
      return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${unit}`;
    }
    n /= 1024;
  }
  return DASH;
}

/** A count with thousands separators ("1,048,576"). */
export function formatCount(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  return fmtNumber(Math.round(value));
}

/** A compact count for a size line: "12,400", "1.2 M", "210 K". */
export function formatCompactCount(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  const n = Math.max(0, Math.round(value));
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m < 10 ? m.toFixed(1) : Math.round(m)} M`;
  }
  if (n >= 100_000) return `${Math.round(n / 1000)} K`;
  return fmtNumber(n);
}

/** A whole-number percentage of a 0 to 1 fraction: "21%". Under 1% but above 0: "<1%". */
export function formatPercent(fraction: number | null | undefined): string {
  if (!finite(fraction)) return DASH;
  const pct = fraction * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

/** A share with one decimal when small: "0.4%", "7%". */
export function formatShare(fraction: number | null | undefined): string {
  if (!finite(fraction)) return DASH;
  const pct = fraction * 100;
  if (pct === 0) return '0%';
  if (pct < 10) return `${(Math.round(pct * 10) / 10).toString()}%`;
  return `${Math.round(pct)}%`;
}

/** A latency in milliseconds: "4 ms", "265 ms", "1.8 s", "12 s". */
export function formatMs(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  if (value >= 1000) {
    const s = value / 1000;
    return `${s < 10 ? (Math.round(s * 10) / 10).toString() : Math.round(s)} s`;
  }
  if (value < 1) return `${value <= 0 ? 0 : '<1'} ms`;
  return `${Math.round(value)} ms`;
}

/** A duration in seconds: "45 s", "12 min", "3 h 5 min", "3 d 4 h". */
export function formatDuration(seconds: number | null | undefined): string {
  if (!finite(seconds)) return DASH;
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  return h ? `${d} d ${h} h` : `${d} d`;
}

/** A per-minute rate: "0.4 a minute", "312 a minute". */
export function formatRate(perMinute: number | null | undefined): string {
  if (!finite(perMinute)) return DASH;
  const v = perMinute < 10 ? Math.round(perMinute * 10) / 10 : Math.round(perMinute);
  return `${fmtNumber(v)} a minute`;
}

/** One decimal, grouped: "38.2", "0.0". */
export function formatOneDecimal(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  return (Math.round(value * 10) / 10).toLocaleString('en-GB', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** Dollars, as the Budget card shows them: "$3.12". */
export function formatUsd(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  return `$${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** `n` with the singular or the plural noun: "1 source", "3 sources". */
export function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}
