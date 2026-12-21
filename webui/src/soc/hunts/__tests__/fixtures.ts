/**
 * Fixtures for the Hunts page tests: the answers part 2 captured from the seeded Demo
 * (`docs/research/2026-12-round20/hunt/samples/*.json`), read once and cloned per call so a
 * test can change its copy, and small builders for the states the Demo does not show.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type {
  HuntLead,
  HuntLeadsPage,
  HuntLibraryEntry,
  HuntMetrics,
  HuntPlanPreview,
  HuntReport,
  HuntReportRows,
  HuntReportsPage,
  HuntScheduleState,
  HuntSuppressionsPage,
} from '@/lib/types-hunts';

const DIR = path.resolve(process.cwd(), '..', 'docs', 'research', '2026-12-round20', 'hunt', 'samples');
const cache = new Map<string, unknown>();

function body<T>(name: string): T {
  if (!cache.has(name)) cache.set(name, JSON.parse(readFileSync(path.join(DIR, `${name}.json`), 'utf8')).body);
  return structuredClone(cache.get(name)) as T;
}

export const scheduleSample = () => body<HuntScheduleState>('schedule');
export const reportsSample = () => body<HuntReportsPage>('reports');
export const reportSample = () => body<HuntReport>('report');
export const leadsSample = () => body<HuntLeadsPage>('leads');
export const metricsSample = () => body<HuntMetrics>('metrics');
export const librarySample = () => body<{ items: HuntLibraryEntry[] }>('library');
export const previewSample = () => body<HuntPlanPreview>('plan-preview');
export const suppressionsSample = () => body<HuntSuppressionsPage>('suppressions');
export const rowsSample = () => body<HuntReportRows>('report-rows-lead');
/** The `detail` of a Demo write refusal (`409 hunt_demo_readonly`). */
export const demoRefusal = () => body<{ detail: { code: string; message: string } }>('demo-write-grade');

/** A deployment's schedule that was never turned on (no reports, no owner). */
export function neverOnSchedule(): HuntScheduleState {
  const s = scheduleSample();
  return {
    ...s,
    state: 'off',
    owner: null,
    owner_display: null,
    generation: 0,
    enabled_at: null,
    next_fire: null,
    last_attempt: null,
    last_success: null,
    days: [],
    active_run: null,
  };
}

/** A lead of the sample report, with changes. */
export function lead(change: Partial<HuntLead> = {}, index = 0): HuntLead {
  const leads = reportSample().leads ?? [];
  return { ...leads[index], ...change };
}

/** An error the shared request helper throws for a refused call. */
export function refused(status: number, code: string, message = 'Refused.'): Error & { status: number; body: unknown } {
  const error = new Error(message) as Error & { status: number; body: unknown };
  error.status = status;
  error.body = { detail: { code, message } };
  return error;
}
