/**
 * Health test fixtures: the part 1 samples (docs/research/2026-12-round20/health/samples), read
 * from disk, and small builders on top of them. Every test starts from a reading the server
 * really produced, so a drift in the wire shape breaks a Console test as well as a backend one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { HealthCheck, HealthSupportSummary, RuntimeHealth } from '@/lib/types-health';

const SAMPLES = path.resolve(__dirname, '../../../../../docs/research/2026-12-round20/health/samples');
const BACKEND = path.resolve(__dirname, '../../../../../backend/app');

export function readSample<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(SAMPLES, name), 'utf8')) as T;
}

/** The real-stack sample: Degraded, four problems, four notes, one unknown, every grant. */
export const realSample = (): RuntimeHealth => readSample<RuntimeHealth>('runtime-health.real.json');
/** The seeded Demo sample: Degraded by `cache_unreachable`, Demo on. */
export const demoSample = (): RuntimeHealth => readSample<RuntimeHealth>('runtime-health.demo.json');
export const supportSample = (): HealthSupportSummary => readSample<HealthSupportSummary>('support.json');

/** A reading with every check, unknown and restriction cleared: Healthy, all OK. */
export function healthySample(): RuntimeHealth {
  const h = realSample();
  h.summary = {
    ...h.summary,
    verdict: 'healthy',
    sentence: 'Every check passed.',
    checks: [],
    unknowns: [],
    sections: h.summary.sections.map((s) => ({ ...s, state: 'ok' })),
  };
  return h;
}

/** `base` with its summary's verdict, sentence and checks replaced. */
export function withChecks(
  base: RuntimeHealth,
  checks: HealthCheck[],
  verdict: RuntimeHealth['summary']['verdict'] = 'degraded',
): RuntimeHealth {
  return { ...base, summary: { ...base.summary, verdict, checks } };
}

export function check(partial: Partial<HealthCheck> & Pick<HealthCheck, 'id'>): HealthCheck {
  return {
    key: partial.id,
    severity: 'degraded',
    section: 'application',
    args: {},
    withheld: false,
    title: 'server title',
    detail: 'server detail',
    since: '2026-12-16T02:04:00+00:00',
    since_basis: 'data',
    link: null,
    ...partial,
  };
}

/** The backend's `CHECK_ARGS` table, read from `engine/health_assess.py` (the source of truth). */
export function backendCheckArgs(): Record<string, Record<string, string>> {
  const text = readFileSync(path.join(BACKEND, 'engine/health_assess.py'), 'utf8');
  const start = text.indexOf('CHECK_ARGS: dict[str, dict[str, str]] = {');
  const end = text.indexOf('\n}', start);
  const body = text.slice(start, end);
  const out: Record<string, Record<string, string>> = {};
  for (const m of body.matchAll(/"([a-z_]+)":\s*\{([^}]*)\}/g)) {
    const args: Record<string, string> = {};
    for (const a of m[2].matchAll(/"([a-z_]+)":\s*"([a-z]+)"/g)) args[a[1]] = a[2];
    out[m[1]] = args;
  }
  return out;
}

/** The members of a `Literal[...]` alias in `models_health.py`, in order. */
export function backendLiteral(name: string): string[] {
  const text = readFileSync(path.join(BACKEND, 'models_health.py'), 'utf8');
  const start = text.indexOf(`${name} = Literal[`);
  if (start < 0) throw new Error(`${name} not found in models_health.py`);
  const end = text.indexOf(']', start);
  return [...text.slice(start, end).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}
