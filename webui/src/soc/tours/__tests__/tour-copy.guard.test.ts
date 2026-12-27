/**
 * The tour copy rules (Round 21 TOUR SPEC 9, 12.3) over the seven definitions, the engine copy
 * (`copy.ts`) and the catalogue, and the label check: every Console label a step quotes is in
 * one of its copies and verbatim in the file that draws it (`tour-labels.ts`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { GUIDANCE_SENTENCE } from '../../runbooks/selection/method-words';
import { TOUR_DEFS } from '../defs';
import type { StepCopy, TourDef, TourStepDef } from '../types';
import { TOUR_LABELS } from './tour-labels';

const SRC = path.resolve(__dirname, '..', '..', '..');
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8');

const DEFS = Object.values(TOUR_DEFS) as TourDef[];

function copiesOf(step: TourStepDef): StepCopy[] {
  const v = step.variants ?? {};
  return [step.copy, v.fallback, v.demo, v.phone, v.grant?.copy, v.noGrant?.copy].filter((c): c is StepCopy => Boolean(c));
}

/** Every sentence a person can read in a tour: each step's copies, then the catalogue's words. */
function allText(): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  for (const def of DEFS) {
    for (const step of def.steps) {
      for (const copy of copiesOf(step)) out.push({ where: step.id, text: `${copy.title}\n${copy.body}` });
    }
  }
  const catalog = JSON.parse(read('soc/tours/catalog.json')) as { tours: { id: string; title: string; summary: string }[] };
  for (const tour of catalog.tours) out.push({ where: `catalog.${tour.id}`, text: `${tour.title}\n${tour.summary}` });
  return out;
}

/** The string literals of `copy.ts` (its engine copy), template literals included. */
function engineStrings(): string[] {
  const source = read('soc/tours/copy.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return Array.from(source.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g), (m) =>
    (m[1] ?? m[2] ?? '').replace(/\\u([0-9a-fA-F]{4})/g, (_e, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  );
}

/** Figures a tour may show (SPEC 9): key names, 06:00 and 24 hours; placeholders come from the plan. */
const ALLOWED_FIGURES = /Ctrl\+[BK]|Cmd\+[BK]|Alt\+[16]|06:00|24 hours|\$\{n\}|\$\{total\}|About 1 minute/g;

describe('the tour copy rules (SPEC 9)', () => {
  it('writes no em or en dash, never the retired word, and the product name only as Agentic SOC', () => {
    for (const { where, text } of [...allText(), ...engineStrings().map((text) => ({ where: 'copy.ts', text }))]) {
      expect(text, where).not.toMatch(/[\u2013\u2014]/);
      expect(text, where).not.toMatch(/playbook/i);
      expect(text, where).not.toMatch(/tlsoc|kavach|trustlab/i);
    }
  });

  it('writes Demo mode, never Demo Mode, and the apostrophe as U+2019', () => {
    for (const { where, text } of allText()) {
      expect(text, where).not.toContain('Demo Mode');
      expect(text, where).not.toContain("'");
    }
    for (const text of engineStrings()) expect(text).not.toContain('Demo Mode');
  });

  it('shows no figure except key names, 06:00 and 24 hours', () => {
    for (const { where, text } of allText()) {
      expect(text.replace(ALLOWED_FIGURES, ''), where).not.toMatch(/\d/);
    }
    for (const text of engineStrings()) expect(text.replace(ALLOWED_FIGURES, '')).not.toMatch(/\d/);
  });

  it('names the zone of its one time, and no stale count', () => {
    for (const { where, text } of allText()) {
      if (text.includes('06:00')) expect(text, where).toContain('06:00 by default, in the review\u2019s time zone');
      expect(text, where).not.toMatch(/\b(?:three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:tabs|tours|checks|steps|methods|groups|pages)\b/i);
    }
  });

  it('never says the AI closes a case', () => {
    for (const { where, text } of allText()) {
      expect(text, where).not.toMatch(/\bAI (?:closes|closed|will close)\b/i);
      expect(text, where).not.toMatch(/\bagent (?:closes|closed|will close)\b/i);
    }
  });

  it('calls log rows records in the Logs tour, keeping event only inside the Kind values', () => {
    for (const step of TOUR_DEFS.logs!.steps) {
      for (const copy of copiesOf(step)) {
        const text = `${copy.title} ${copy.body}`.replace('(alert, event or undeclared)', '');
        expect(text, step.id).not.toMatch(/\bevents?\b/i);
      }
    }
  });

  it('quotes the RBS-D24 guidance sentence verbatim on the runs step', () => {
    const runs = TOUR_DEFS.runbooks!.steps.find((step) => step.id === 'runbooks.runs')!;
    expect(runs.copy.body).toContain(GUIDANCE_SENTENCE);
  });

  it('uses only the plan and catalogue placeholders in the engine copy', () => {
    for (const text of engineStrings()) {
      for (const m of text.matchAll(/\$\{([^}]*)\}/g)) expect(['title', 'n', 'total', 'page']).toContain(m[1]);
    }
  });
});

/** True when `text` is in `source` outside a comment: in a string literal or JSX text. */
function quotedIn(source: string, text: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (code.includes(`'${text}'`) || code.includes(`"${text}"`) || code.includes(`\`${text}\``)) return true;
  // JSX text (between tags, maybe with an icon before it) and longer literals that hold it.
  const lines = code.split('\n');
  return lines.some((line) => {
    if (!line.includes(text)) return false;
    const at = line.indexOf(text);
    const before = line.slice(0, at);
    const after = line.slice(at + text.length);
    const inLiteral = /['"`][^'"`]*$/.test(before) && /^[^'"`]*['"`]/.test(after);
    const jsxText = /(^|>)\s*$|\/>\s*$/.test(before) && /^\s*($|<|\{)/.test(after);
    return inLiteral || jsxText;
  });
}

describe('the quoted Console labels (tour-labels.ts)', () => {
  const steps = new Map(DEFS.flatMap((def) => def.steps.map((step) => [step.id, step] as const)));

  it('names only steps that exist', () => {
    for (const id of Object.keys(TOUR_LABELS)) expect(steps.has(id), id).toBe(true);
  });

  it.each(Object.entries(TOUR_LABELS))('%s', (id, labels) => {
    const step = steps.get(id)!;
    const copies = copiesOf(step).map((copy) => `${copy.title} ${copy.body}`);
    for (const { text, file } of labels) {
      expect(copies.some((copy) => copy.includes(text)), `${id}: "${text}" in the step's copy`).toBe(true);
      const source = read(file);
      const found = file.endsWith('.json') ? source.includes(`"${text}"`) : quotedIn(source, text);
      expect(found, `${id}: "${text}" drawn by ${file}`).toBe(true);
    }
  });
});
