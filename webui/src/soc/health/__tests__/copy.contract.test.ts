/**
 * Health copy contract (HEALTH SPEC A34, A35, HEALTH-D26): the Console builds every check's
 * title and detail itself, from `id` and `args`, in the viewer's zone.
 *
 * - every check id the server can send (`CHECK_ARGS` in `engine/health_assess.py`, read
 *   from source) has a title and a detail builder, and the builders read every argument
 *   the server names for it;
 * - every unknown id (`HealthUnknownId` in `models_health.py`) has a label;
 * - a withheld problem keeps its section's neutral title and no figures;
 * The viewer-zone half of the contract (A34) is `copy.zone.tz.test.ts`: it pins its own zone,
 * so it runs in a process of its own.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { bindTimeFormat } from '@/soc/appearance';
import type { HealthArg, HealthCheckId, HealthUnknownId } from '@/lib/types-health';

import {
  NEUTRAL_TITLES,
  STEP_LABELS,
  UNKNOWN_LABELS,
  checkDetail,
  checkTitle,
  hasCheckCopy,
  nextUtcMidnight,
  reasonClause,
} from '../copy';
import { backendCheckArgs, backendLiteral, check } from './fixtures';

const SERVER_ARGS = backendCheckArgs();
const t = bindTimeFormat('utc');

/** A value of each argument type that walks the builder's fullest path. */
function sampleValue(name: string, type: string): HealthArg {
  switch (type) {
    case 'time':
      return '2026-12-16T09:31:00+00:00';
    case 'bytes':
      return 412 * 1024 * 1024;
    case 'fraction':
      return 0.85;
    case 'seconds':
      return 720;
    case 'float':
      return 1800;
    case 'token':
      return name === 'form' ? 'errors' : name === 'worker' ? 'threshold_tuner' : name === 'channel' ? 'completion' : 'openai';
    case 'text':
      return 'The key was rejected (HTTP 401).';
    default:
      return 7;
  }
}

describe('the check catalogue (A35)', () => {
  it('reads 46 check ids from the server', () => {
    expect(Object.keys(SERVER_ARGS)).toHaveLength(46);
    expect(Object.keys(SERVER_ARGS)).toEqual(backendLiteral('HealthCheckId'));
  });

  it('names the same skipped steps, with the same labels, as the server (Round 21, FIX-D13)', () => {
    const names = Object.keys(SERVER_ARGS.steps_skipped).filter((name) => name !== 'count');
    expect(Object.keys(STEP_LABELS)).toEqual(names);
    const source = readFileSync(path.resolve(__dirname, '../../../../../backend/app/engine/fail_open.py'), 'utf8');
    const block = source.slice(source.indexOf('LABELS: dict[str, str] = {'), source.indexOf('\n}', source.indexOf('LABELS')));
    const server = Object.fromEntries(
      [...block.matchAll(/"([a-z_]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]),
    );
    expect(server).toEqual(STEP_LABELS);
  });

  it('has a title and a detail builder for every id', () => {
    const missing = Object.keys(SERVER_ARGS).filter((id) => !hasCheckCopy(id));
    expect(missing).toEqual([]);
  });

  it.each(Object.entries(SERVER_ARGS))('%s: its sentences read every argument the server sends', (id, types) => {
    const read = new Set<string>();
    const values: Record<string, HealthArg> = {};
    for (const [name, type] of Object.entries(types)) values[name] = sampleValue(name, type);
    const args = new Proxy(values, {
      get(target, key: string) {
        read.add(key);
        return target[key];
      },
    });
    const c = { id: id as HealthCheckId, args, withheld: false };
    const title = checkTitle(c, { t, now: Date.parse('2026-12-16T10:00:00Z') });
    const detail = checkDetail(c, { t, now: Date.parse('2026-12-16T10:00:00Z') });
    expect(title.length).toBeGreaterThan(0);
    expect(detail.length).toBeGreaterThan(0);
    expect([...read].sort()).toEqual(expect.arrayContaining(Object.keys(types).sort()));
    // No raw ISO time ever reaches a sentence (HEALTH-D26).
    expect(`${title} ${detail}`).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it('has a label for every unknown id', () => {
    const ids = backendLiteral('HealthUnknownId') as HealthUnknownId[];
    expect(ids.length).toBe(20);
    for (const id of ids) expect(UNKNOWN_LABELS[id], id).toBeTruthy();
  });
});

describe('withheld checks (HEALTH-D9)', () => {
  it('a withheld problem shows its neutral title and no figures', () => {
    for (const id of Object.keys(NEUTRAL_TITLES) as HealthCheckId[]) {
      const c = check({ id, withheld: true, args: {} });
      expect(checkTitle(c, { t })).toBe(NEUTRAL_TITLES[id]);
      expect(checkDetail(c, { t }, null)).toBe('');
      expect(checkDetail(c, { t }, 'Cost')).toBe('Open Cost for the detail.');
    }
  });

  it('a check withheld by its arguments keeps its counted title', () => {
    const c = check({ id: 'sources_failing', withheld: true, args: { count: 2 } });
    expect(checkTitle(c, { t })).toBe('2 sources are failing to collect');
    expect(checkDetail(c, { t }, 'Sources')).toBe('Open Sources for the detail.');
  });
});

describe('plurals and wording', () => {
  it('uses the singular for one', () => {
    expect(checkTitle(check({ id: 'sources_silent', args: { count: 1 } }), { t })).toBe('1 source has gone quiet');
    expect(checkTitle(check({ id: 'jobs_failed', args: { count: 3 } }), { t })).toBe(
      '3 background jobs failed in the last 24 hours',
    );
    expect(checkTitle(check({ id: 'chat_busy', args: { refused: 0, limit: 48 } }), { t })).toBe('Chat is at capacity');
    expect(checkTitle(check({ id: 'chat_busy', args: { refused: 2, limit: 48 } }), { t })).toBe(
      '2 chat questions were turned away',
    );
  });

  it('names a worker by its label, and humanises one it does not know', () => {
    expect(checkTitle(check({ id: 'worker_failing', args: { worker: 'threshold_tuner' } }), { t })).toBe(
      'Threshold tuning is failing',
    );
    expect(checkTitle(check({ id: 'worker_failing', args: { worker: 'hunt_digest' } }), { t })).toBe(
      'Hunt digest is failing',
    );
  });

  it('formats bytes, latencies and durations', () => {
    expect(checkDetail(check({ id: 'memory_high', args: { rss_bytes: 412 * 1024 ** 2, limit_bytes: 2 * 1024 ** 3 } }), { t })).toBe(
      'This server uses 412 MB of its 2.0 GB limit.',
    );
    expect(checkDetail(check({ id: 'store_slow', args: { slow: 3, probes: 10, slowest_ms: 1800 } }), { t })).toBe(
      '3 of its last 10 answers took over 1 s; the slowest took 1.8 s.',
    );
    expect(
      checkDetail(check({ id: 'investigations_waiting', args: { wait_seconds: 720, in_use: 3, cap: 3 } }), { t }),
    ).toBe('The oldest has waited 12 min. 3 of 3 slots are in use.');
  });

  it('the budget resets at the next 00:00 UTC, in the viewer zone', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(nextUtcMidnight(now)).toBe(Date.parse('2026-12-17T00:00:00Z'));
    expect(checkDetail(check({ id: 'budget_reached', args: { cap_usd: 10 } }), { t, now })).toBe(
      'The daily budget is $10.00. New investigations go to a person until it resets at 00:00 UTC. Chat is outside the budget.',
    );
  });

  it('names a provider by its display name, as Models does (review CX-10)', () => {
    expect(checkDetail(check({ id: 'ai_not_ready', args: { provider: 'openai' } }), { t })).toBe(
      'There is no usable key for OpenAI. Cases go to a person until one is added.',
    );
    expect(checkDetail(check({ id: 'ai_not_ready', args: {} }), { t })).toBe(
      'There is no usable key for the investigation model. Cases go to a person until one is added.',
    );
    expect(
      checkDetail(check({ id: 'provider_unauthenticated', args: { provider: 'anthropic', channel: 'completion', failures: 3 } }), { t }),
    ).toMatch(/^Anthropic /);
    expect(
      checkDetail(check({ id: 'provider_quota', args: { provider: 'openai_compatible', failures: 4 } }), { t }),
    ).toBe('OpenAI-compatible refused the last 4 calls for quota or rate limits.');
    expect(checkDetail(check({ id: 'provider_unavailable', args: { provider: 'azure_openai', failures: 3 } }), { t })).toBe(
      'Azure OpenAI failed the last 3 calls.',
    );
    expect(checkDetail(check({ id: 'provider_unavailable', args: { failures: 3 } }), { t })).toBe(
      'A provider failed the last 3 calls.',
    );
  });

  it('the provider label module is written in British spelling, comments included (review N3)', () => {
    const source = readFileSync(path.resolve(__dirname, '../../../lib/provider-labels.ts'), 'utf8');
    // Identifiers (`humanizeToken`) stay as they are; the prose around them is British.
    const prose = source.replace(/`[^`]*`/g, '');
    expect(prose).not.toMatch(/\b(humaniz|normaliz|customiz|organiz|recogniz|summariz)(e|es|ed|ing|ation)\b/i);
  });

  it('an unknown reason reads as a clause', () => {
    expect(reasonClause('Did not answer within 3 seconds.')).toBe('did not answer within 3 seconds');
    expect(reasonClause('UTC drift.')).toBe('UTC drift');
  });
});
