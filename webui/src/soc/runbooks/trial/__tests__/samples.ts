/**
 * Round 19 TRIAL part 2: the seeded Demo's JSON samples captured by part 1
 * (`docs/research/2026-12-round19/runbook-trials/samples/`), read as test fixtures so the
 * Console is tested against the shapes the server really sends.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(__dirname, '../../../../../../docs/research/2026-12-round19/runbook-trials/samples');

export function sample<T>(name: string): T {
  return JSON.parse(readFileSync(resolve(DIR, name), 'utf8')) as T;
}
