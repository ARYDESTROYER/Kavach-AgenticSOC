/**
 * Health view model (HEALTH SPEC 6.4, 6.5, 6.6): the word tables, captions, unit formats, the
 * strip's context lines, the link targets and the grants that open them, the schedule words
 * and the restricted list. Pure: no rendering.
 */
import { describe, expect, it } from 'vitest';

import type { HealthSectionId } from '@/lib/types-health';

import {
  CADENCE_WORDS,
  RESTRICTION_WORDS,
  SECTION_CAPTIONS,
  SECTION_SHORT,
  SECTION_TITLES,
  STATE_WORDS,
  VERDICT_WORDS,
  workerLabel,
} from '../copy';
import {
  formatBytes,
  formatCompactCount,
  formatDuration,
  formatMs,
  formatPercent,
  formatRate,
  formatShare,
  formatUsd,
} from '../format';
import {
  SECTION_ORDER,
  linkTarget,
  openablePage,
  scheduleWords,
  sectionState,
  splitChecks,
  tileContext,
  viewerLink,
} from '../health-view';
import { check, healthySample, realSample, withChecks } from './fixtures';

const allow = () => true;
const deny = () => false;
const sinceText = (iso: string) => `T(${iso})`;

describe('words and captions', () => {
  it('names every verdict and state in words', () => {
    expect(VERDICT_WORDS).toEqual({ healthy: 'Healthy', degraded: 'Degraded', unhealthy: 'Unhealthy' });
    expect(STATE_WORDS).toEqual({
      ok: 'OK',
      attention: 'Needs attention',
      failed: 'Failed',
      not_measured: 'Not measured',
      hidden: 'Hidden',
    });
  });

  it('gives every section a title, a short label and a scope caption', () => {
    expect(SECTION_ORDER).toEqual(['application', 'store', 'sources', 'ai', 'background', 'realtime', 'caches', 'audit']);
    for (const id of SECTION_ORDER) {
      expect(SECTION_TITLES[id]).toBeTruthy();
      expect(SECTION_SHORT[id]).toBeTruthy();
      expect(SECTION_CAPTIONS[id]).toBeTruthy();
    }
    expect(SECTION_CAPTIONS.store).toBe('Shared by every process');
    expect(SECTION_CAPTIONS.application).toBe('This process');
  });

  it('words every restriction', () => {
    expect(Object.values(RESTRICTION_WORDS)).toEqual([
      'Source list',
      'Model providers',
      'AI budget',
      'AI spend',
      'Investigations',
      'Background workers',
      'Audit trail',
      'Interpreter and library versions',
    ]);
  });

  it('labels the known workers and humanises the rest', () => {
    expect(workerLabel('daily_event_review')).toBe('Daily event review');
    expect(workerLabel('baseline_producer')).toBe('Baselines');
    expect(workerLabel('nightly_digest')).toBe('Nightly digest');
  });
});

describe('unit formats', () => {
  it('formats bytes, counts, shares, latencies, durations and money', () => {
    expect(formatBytes(412 * 1024 ** 2)).toBe('412 MB');
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.0 GB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatCompactCount(12_400)).toBe('12,400');
    expect(formatCompactCount(1_200_000)).toBe('1.2 M');
    expect(formatCompactCount(210_000)).toBe('210 K');
    expect(formatPercent(0.21)).toBe('21%');
    expect(formatPercent(0.002)).toBe('<1%');
    expect(formatShare(0.004)).toBe('0.4%');
    expect(formatShare(0)).toBe('0%');
    expect(formatMs(4)).toBe('4 ms');
    expect(formatMs(1800)).toBe('1.8 s');
    expect(formatMs(0.2)).toBe('<1 ms');
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(12 * 60)).toBe('12 min');
    expect(formatDuration(3 * 86_400 + 4 * 3600)).toBe('3 d 4 h');
    expect(formatRate(0.42)).toBe('0.4 a minute');
    expect(formatRate(312.4)).toBe('312 a minute');
    expect(formatUsd(3.12)).toBe('$3.12');
  });
});

describe('the subsystem strip (HEALTH SPEC 6.4)', () => {
  it('reads every state from summary.sections', () => {
    const h = realSample();
    expect(SECTION_ORDER.map((s) => sectionState(h, s))).toEqual([
      'not_measured',
      'attention',
      'attention',
      'attention',
      'attention',
      'ok',
      'ok',
      'ok',
    ]);
  });

  it('gives each healthy section its telling figure', () => {
    const h = healthySample();
    h.application.uptime_seconds = 3 * 86_400 + 4 * 3600;
    h.store.persistent = true;
    h.store.backend = 'postgres';
    h.store.latency_p95_ms_5m = 4;
    h.sources = { ...h.sources, total: 6, enabled: 6, failing: 0, silent: 0, retrying: 0 };
    h.ai.calls = { ...h.ai.calls, calls: 128, errors: 2 };
    h.realtime = { ...h.realtime, enabled: true, subscribers: 7 };
    h.caches.cache = { ...h.caches.cache, configured: true, reads_15m: 1204, hit_rate: 0.82 };
    h.audit = { ...(h.audit as NonNullable<typeof h.audit>), writes_15m: 340 };
    const line = (s: HealthSectionId) => tileContext(h, s, sinceText);
    expect(line('application')).toBe('Up 3 d 4 h');
    expect(line('store')).toBe('PostgreSQL, p95 4 ms');
    expect(line('sources')).toBe('6 of 6 collecting');
    expect(line('ai')).toBe('128 calls, 2 failed');
    expect(line('realtime')).toBe('7 browsers connected');
    expect(line('caches')).toBe('Hit rate 82%');
    expect(line('audit')).toBe('340 rows in 15 min');
  });

  it('says what is quiet when nothing has happened yet', () => {
    const h = healthySample();
    h.sources = { ...h.sources, total: 0, enabled: 0 };
    h.ai.calls = { ...h.ai.calls, calls: 0, errors: 0 };
    h.caches.cache = { ...h.caches.cache, configured: false };
    h.application.background_started = false;
    expect(tileContext(h, 'sources', sinceText)).toBe('No sources yet');
    expect(tileContext(h, 'ai', sinceText)).toBe('No model calls this hour');
    expect(tileContext(h, 'caches', sinceText)).toBe('Memory only');
    expect(tileContext(h, 'background', sinceText)).toBe('Background work off');
  });

  it('names the first problem of a section', () => {
    const h = realSample();
    expect(tileContext(h, 'sources', sinceText)).toBe('1 of 2 failing');
    expect(tileContext(h, 'store', sinceText)).toBe('Kept in memory');
    expect(tileContext(h, 'ai', sinceText)).toBe('No usable key');
    expect(tileContext(h, 'background', sinceText)).toBe('Threshold tuning failing');
    expect(tileContext(h, 'application', sinceText)).toBe('Some figures not measured');
  });

  it('keeps a withheld problem neutral, and says Hidden for a hidden section', () => {
    const h = withChecks(realSample(), [check({ id: 'worker_failing', section: 'background', withheld: true, args: {} })]);
    h.summary.sections = h.summary.sections.map((s) => (s.id === 'audit' ? { ...s, state: 'hidden' } : s));
    expect(tileContext(h, 'background', sinceText)).toBe('A worker needs attention');
    expect(tileContext(h, 'audit', sinceText)).toBe('Not shown to your role');
  });

  it('dates an unreachable store from its last answer', () => {
    const h = withChecks(realSample(), [check({ id: 'store_unreachable', section: 'store', severity: 'unhealthy' })], 'unhealthy');
    h.summary.sections = h.summary.sections.map((s) => (s.id === 'store' ? { ...s, state: 'failed' } : s));
    h.store.last_ok_at = '2026-12-16T09:31:00+00:00';
    expect(tileContext(h, 'store', sinceText)).toBe('Not answering since T(2026-12-16T09:31:00+00:00)');
  });
});

describe('links (HEALTH SPEC 4.8.1)', () => {
  it('reads anchors, pages and Settings sections', () => {
    expect(linkTarget('#/settings?s=health&a=health-store')).toMatchObject({
      kind: 'anchor',
      section: 'store',
      label: 'View',
      groupTitle: 'State store',
    });
    expect(linkTarget('#/sources')).toMatchObject({ kind: 'page', label: 'Open Sources', perm: { resource: 'sources', action: 'read' } });
    expect(linkTarget('#/tuning')).toMatchObject({ kind: 'page', label: 'Open Auto-tuning' });
    expect(linkTarget('#/hunts')).toMatchObject({ kind: 'page', page: 'Hunts', label: 'Open Hunts' });
    expect(linkTarget('#/settings?s=keys')).toMatchObject({ kind: 'page', label: 'Open Secret keys' });
    expect(linkTarget('#/nowhere')).toBeNull();
  });

  it('falls back to the group anchor when the viewer may not open the page', () => {
    const c = check({ id: 'sources_failing', section: 'sources', link: '#/sources' });
    expect(viewerLink(c, allow, new Set())).toMatchObject({ kind: 'page', href: '#/sources' });
    expect(viewerLink(c, deny, new Set())).toMatchObject({ kind: 'anchor', section: 'sources' });
  });

  it('offers no link into a hidden group', () => {
    const c = check({ id: 'audit_failing', section: 'audit', link: '#/settings?s=health&a=health-audit', withheld: true });
    expect(viewerLink(c, deny, new Set<HealthSectionId>(['audit']))).toBeNull();
  });

  it('names the page a withheld detail points at, only when the viewer may open it', () => {
    expect(openablePage('#/cost', allow)).toBe('Cost');
    expect(openablePage('#/cost', deny)).toBeNull();
    expect(openablePage('#/settings?s=health&a=health-ai', allow)).toBeNull();
    expect(openablePage(null, allow)).toBeNull();
  });
});

describe('checks and schedules', () => {
  it('splits problems from notes in the server order', () => {
    const { problems, notes } = splitChecks(realSample().summary.checks);
    expect(problems.map((c) => c.id)).toEqual(['store_in_memory', 'ai_not_ready', 'sources_failing', 'worker_failing']);
    expect(notes.map((c) => c.id)).toEqual(['cache_memory_only', 'build_unstamped', 'breaker_open', 'source_reads_refused']);
  });

  it('words a daily schedule with its time and zone, and never prints a raw cadence', () => {
    expect(scheduleWords({ cadence: 'daily', local_time: '06:00', zone: 'Europe/London' })).toBe(
      'Daily at 06:00 Europe/London',
    );
    expect(scheduleWords({ cadence: 'other' })).toBe('Custom schedule');
    expect(scheduleWords({ cadence: 'on_ingest' })).toBe('With each collection pass');
    expect(Object.keys(CADENCE_WORDS)).toHaveLength(8);
  });
});
