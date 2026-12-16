/**
 * Round 20 (HUNT SPEC 4.10.4, HUNT-D13): the hunt promptbooks are plain data the chat prompt
 * library maps later. Six promptbooks, unique slugs, the library's hunt ids, the shared report
 * step, tool lists that fail closed, and no import from the chat package.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { HUNT_PROMPTS, HUNT_REPORT_STEP } from '../hunt-prompts';

/** The built-in hunt library's ids (`backend/app/hunts/library/*.toml`). */
const LIBRARY_IDS = [
  'hunt-auth-fail-then-success',
  'hunt-auth-spray',
  'hunt-multi-technique-source',
  'hunt-new-signin-source',
  'hunt-web-exploit-then-upload',
  'hunt-web-tier-scan',
];
/** The chat tools a hunt promptbook may name. */
const KNOWN_TOOLS = ['run_hunt', 'hunt_analyze', 'hunt_library', 'investigate_entity', 'search_logs', 'log_stats'];

describe('hunt promptbooks', () => {
  it('ships the six promptbooks with unique slugs and titles', () => {
    expect(HUNT_PROMPTS).toHaveLength(6);
    expect(new Set(HUNT_PROMPTS.map((p) => p.slug)).size).toBe(6);
    expect(new Set(HUNT_PROMPTS.map((p) => p.title)).size).toBe(6);
    expect(HUNT_PROMPTS.map((p) => p.title)).toEqual([
      'Password spraying this week',
      'New sign-in sources',
      'Web exploitation then upload',
      'One source, several attacks',
      'Is a scan of our web servers a compromise?',
      'Rare processes on one host',
    ]);
  });

  it('runs a library hunt by its id in the first step of five promptbooks', () => {
    const named = HUNT_PROMPTS.map((p) => /^Run the hunt (hunt-[a-z0-9-]+) over the last 7 days\.$/.exec(p.steps[0])?.[1]);
    expect(named.slice(0, 5)).toEqual([
      'hunt-auth-spray',
      'hunt-new-signin-source',
      'hunt-web-exploit-then-upload',
      'hunt-multi-technique-source',
      'hunt-web-tier-scan',
    ]);
    for (const id of named.filter(Boolean)) expect(LIBRARY_IDS).toContain(id);
    expect(HUNT_PROMPTS[5].steps[0]).toBe('Which process names ran on at most two hosts in the last 7 days?');
  });

  it('ends every promptbook with the hunt report step', () => {
    for (const p of HUNT_PROMPTS) {
      expect(p.steps.length).toBeGreaterThanOrEqual(2);
      expect(p.steps[p.steps.length - 1]).toBe(HUNT_REPORT_STEP);
    }
    expect(HUNT_REPORT_STEP).toContain('Hypothesis, Scope and data, Queries run, Findings, Outcome, Recommendations, Data gaps');
  });

  it('names every tool its steps need, from the hunt and log tools only', () => {
    for (const p of HUNT_PROMPTS) {
      expect(p.tools.length, p.slug).toBeGreaterThan(0);
      for (const tool of p.tools) expect(KNOWN_TOOLS, `${p.slug}: ${tool}`).toContain(tool);
      if (p.steps[0].startsWith('Run the hunt')) expect(p.tools).toContain('run_hunt');
    }
  });

  it('holds no placeholders, no retired words and no long dashes', () => {
    for (const p of HUNT_PROMPTS) {
      for (const text of [p.title, ...p.steps]) {
        expect(text, text).not.toMatch(/[{}]/);
        expect(text.toLowerCase(), text).not.toContain('playbook');
        expect(text, text).not.toMatch(/[\u2013\u2014]/);
      }
    }
  });

  it('is plain data: it imports nothing', () => {
    const source = readFileSync(resolve(__dirname, '../hunt-prompts.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
  });
});
