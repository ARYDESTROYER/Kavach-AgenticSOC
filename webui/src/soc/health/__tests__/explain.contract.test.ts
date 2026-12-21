/**
 * The Health explanations (Round 20, the review's HX-3): every threshold an explanation
 * quotes is the server's own constant in `engine/health_assess.py`, read from source, so a
 * change on either side fails here; and the explanations name their window, threshold and
 * rounding with the reading's real numbers.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  HEALTH_THRESHOLDS,
  SECTION_RULES,
  explainApi,
  explainCacheHits,
  explainDisk,
  explainLoop,
  explainMemory,
  explainSection,
  explainStoreLatency,
  explainVerdict,
} from '../explain';
import { realSample } from './fixtures';

const SOURCE = readFileSync(path.resolve(__dirname, '../../../../../backend/app/engine/health_assess.py'), 'utf8');

/** A module-level `NAME = <number>` or `NAME = <a> * <b> ** <c>` of the server's file. */
function serverConstant(name: string): number {
  const m = new RegExp(`^${name} = ([0-9_.]+)(?: \\* ([0-9_]+) \\*\\* ([0-9_]+))?$`, 'm').exec(SOURCE);
  if (!m) throw new Error(`${name} not found in health_assess.py`);
  const n = (t: string) => Number(t.replace(/_/g, ''));
  return m[2] ? n(m[1]) * n(m[2]) ** n(m[3]) : n(m[1]);
}

describe('the thresholds are the server constants', () => {
  it.each(Object.entries(HEALTH_THRESHOLDS))('%s', (name, value) => {
    expect(value).toBe(serverConstant(name));
  });
});

describe('the explanations', () => {
  it('the verdict counts the problems and says notes never move it', () => {
    const e = explainVerdict(realSample());
    expect(e.display).toBe('Degraded');
    expect(e.inputs.map((i) => [i.key, i.value])).toEqual([
      ['unhealthy', '0'],
      ['degraded', '4'],
      ['notes', '4'],
      ['unknowns', '1'],
    ]);
    expect(e.summary).toContain('notes never change it');
  });

  it('a section names what fails it and what needs attention, with the thresholds', () => {
    const e = explainSection(realSample(), 'application', 'ok');
    expect(e.summary).toContain('Failed when memory at or over 90% of its limit');
    expect(e.summary).toContain('Needs attention when memory at or over 80% of its limit');
    expect(e.summary).toContain('the event loop p99 at or over 250 ms in two separate minutes');
    expect(Object.keys(SECTION_RULES)).toHaveLength(8);
  });

  it('the row figures carry their window, threshold and inputs', () => {
    const h = realSample();
    const loop = explainLoop({ available: true, p99_ms: 5, worst_ms: 6, samples: 600, window_seconds: 60, reason: '' }, 'p99 5 ms');
    expect(loop.summary).toContain('over the last 60 s (600 samples)');
    expect(loop.summary).toContain('Needs attention at 250 ms in two separate minutes; 2 s fails it.');
    const api = explainApi(
      { ...h.application.api, window_minutes: 15, requests: 300, server_errors: 3, per_minute: 20, server_error_fraction: 0.01 },
      '20 a minute',
    );
    expect(api.steps.map((s) => s.result)).toEqual(['20 a minute', '1%']);
    expect(api.summary).toContain('Needs attention at 5% server errors once there are 20 requests.');
    expect(explainStoreLatency(h.store, 'p95').summary).toContain('Needs attention at 3 slow of the last 10');
    expect(explainCacheHits({ ...h.caches.cache, hits_15m: 30, reads_15m: 40, hit_rate: 0.75 }, '75%').steps[0]).toEqual({
      label: 'Hit rate',
      expression: '30 / 40',
      result: '75%',
    });
    expect(explainMemory(h.application.memory, 'm').summary).toContain('Needs attention at 80%, fails at 90%');
    const disk = h.application.data_volume;
    expect(disk).not.toBeNull();
    expect(explainDisk(disk!, 'd').summary).toContain('under 10% and under 5.0 GB free');
  });
});
