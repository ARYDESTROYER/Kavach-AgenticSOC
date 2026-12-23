/**
 * The fact grammar guard (Round 21, package UIG1, SPEC section 4.7; ui-standard "Fact grammar").
 *
 * A case fact or a system state at rest is a glyph and words, never a chip. The retired fact
 * chips stay exported from `soc/components/badges.tsx` for one release, marked `@deprecated`, so
 * a surface can be reverted by its own commit; this test stops NEW uses. It reads every product
 * `.ts` and `.tsx` file under `webui/src` (the file set of `console-grammar.guard.test.ts`, whose
 * lexer it copies rather than imports or edits), blanks comments, string and template literal
 * bodies and import declarations, then counts every remaining reference to a retired name as a
 * whole identifier: a JSX opening (`<RiskBadge`) and a bare reference (`cell: VerdictBadge`,
 * `React.createElement(RiskBadge, ...)`) alike. `badges.tsx` itself is exempt.
 *
 * The allowance is an exact ratchet: a count above its entry fails as a new use, a count below
 * fails until the entry is lowered, and an entry at 0 must be deleted. Each part 2 surface
 * commit lowers its own entry, so reverting that commit restores the chip and the entry together.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../..');

export const RETIRED_FACT_CHIPS = [
  'OutcomeBadge',
  'AiVerdictChip',
  'RiskBadge',
  'VerdictBadge',
  'DispositionBadge',
  'ConfidenceBadge',
  'UrgencyPill',
  'StatusBadge',
  'AutoClosedBadge',
] as const;
type Retired = (typeof RETIRED_FACT_CHIPS)[number];

/** The file that defines the retired chips (exempt). */
const DEFINING_FILE = 'soc/components/badges.tsx';

/**
 * Today's remaining uses, per file and name (an exact ratchet; SPEC 4.7). Chat's answer blocks
 * keep their own block grammar (CHATUI, SPEC 1.4); Entity investigation is UIG2's file this round
 * (SIGNOFF S14: UIG2 converts it and deletes its entry).
 */
const ALLOWANCE: Readonly<Record<string, Partial<Record<Retired, number>>>> = {
  'soc/chat/blocks/renderers/TableView.tsx': { VerdictBadge: 1 },
  'soc/chat/blocks/renderers/EntityView.tsx': { VerdictBadge: 1 },
  'soc/pages/Investigate.tsx': { VerdictBadge: 2, RiskBadge: 2, ConfidenceBadge: 1 },
};

// ---------------------------------------------------------------------------------------
// Files (the product file set of console-grammar.guard.test.ts)

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === 'node_modules') continue;
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const relative = (file: string) => path.relative(SRC, file).split(path.sep).join('/');
const isTest = (rel: string) =>
  rel.includes('/__tests__/') || /\.(test|spec)\.tsx?$/.test(rel) || rel.startsWith('test/');
const PRODUCT_FILES = walk(SRC)
  .map(relative)
  .filter((rel) => /\.(ts|tsx)$/.test(rel) && !rel.endsWith('.d.ts') && !rel.endsWith('.gen.ts') && !isTest(rel))
  .sort();

// ---------------------------------------------------------------------------------------
// The lexer: a copy of console-grammar.guard.test.ts's, which also blanks string and
// template literal bodies (the `${...}` expressions of a template stay: they are code).

const REGEX_PREFIX = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '>', '~', '^', '']);

interface Lexed {
  /** Comments blanked, strings kept: where import declarations are found. */
  withStrings: string;
  /** Comments and string bodies blanked (same length, so indices hold). */
  code: string;
}

export function lexFacts(text: string): Lexed {
  const noComments = text.split('');
  const out = text.split('');
  let i = 0;
  let lastSignificant = '';
  const blank = (target: string[], from: number, to: number) => {
    for (let k = from; k < to; k += 1) if (target[k] !== '\n') target[k] = ' ';
  };
  const readQuoted = (quote: string): number => {
    let j = i + 1;
    while (j < text.length && text[j] !== quote && text[j] !== '\n') {
      j += text[j] === '\\' ? 2 : 1;
    }
    blank(out, i + 1, Math.min(j, text.length));
    return j + 1;
  };
  const readTemplate = (): number => {
    let j = i + 1;
    let start = j;
    while (j < text.length && text[j] !== '`') {
      if (text[j] === '\\') {
        j += 2;
      } else if (text[j] === '$' && text[j + 1] === '{') {
        blank(out, start, j);
        let depth = 1;
        j += 2;
        while (j < text.length && depth > 0) {
          if (text[j] === '{') depth += 1;
          else if (text[j] === '}') depth -= 1;
          j += 1;
        }
        start = j;
      } else {
        j += 1;
      }
    }
    blank(out, start, Math.min(j, text.length));
    return j + 1;
  };
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      blank(noComments, i, stop);
      blank(out, i, stop);
      i = stop;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(noComments, i, stop);
      blank(out, i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = readQuoted(ch);
      lastSignificant = ch;
      continue;
    }
    if (ch === '`') {
      i = readTemplate();
      lastSignificant = '`';
      continue;
    }
    if (ch === '/' && next !== '>' && REGEX_PREFIX.has(lastSignificant)) {
      let j = i + 1;
      let inClass = false;
      while (j < text.length && text[j] !== '\n') {
        if (text[j] === '\\') j += 1;
        else if (text[j] === '[') inClass = true;
        else if (text[j] === ']') inClass = false;
        else if (text[j] === '/' && !inClass) break;
        j += 1;
      }
      blank(out, i, Math.min(j + 1, text.length));
      i = j + 1;
      lastSignificant = '/';
      continue;
    }
    if (!/\s/.test(ch)) lastSignificant = /[A-Za-z0-9_$)\]]/.test(ch) ? 'x' : ch;
    i += 1;
  }
  return { withStrings: noComments.join(''), code: out.join('') };
}

/** Import and re-export declarations (`import ... from '...'`, `export { ... } from '...'`). */
const DECLARATION = /^[ \t]*(?:import|export)\b[^;'"`]*?\bfrom\s*(['"])[^'"\n]*\1\s*;?|^[ \t]*import\s*(['"])[^'"\n]*\2\s*;?/gm;

/**
 * Count every whole-identifier reference to each retired name, imports and declarations out.
 * A declaration that imports or re-exports a retired name under another name (`RiskBadge as
 * Risk`) counts as one use of it, since the uses that follow carry the alias, not the name.
 */
export function countRetired(text: string): Partial<Record<Retired, number>> {
  const { withStrings, code } = lexFacts(text);
  const chars = code.split('');
  const aliased: Partial<Record<Retired, number>> = {};
  for (const match of withStrings.matchAll(DECLARATION)) {
    const from = match.index ?? 0;
    for (const name of RETIRED_FACT_CHIPS) {
      const renames = match[0].matchAll(new RegExp(`(?<![A-Za-z0-9_$])${name}\\s+as\\s+([A-Za-z0-9_$]+)`, 'g'));
      for (const rename of renames) if (rename[1] !== name) aliased[name] = (aliased[name] ?? 0) + 1;
    }
    for (let k = from; k < from + match[0].length; k += 1) if (chars[k] !== '\n') chars[k] = ' ';
  }
  const body = chars.join('');
  const counts: Partial<Record<Retired, number>> = {};
  for (const name of RETIRED_FACT_CHIPS) {
    const n = (body.match(new RegExp(`(?<![A-Za-z0-9_$])${name}(?![A-Za-z0-9_$])`, 'g')) ?? []).length + (aliased[name] ?? 0);
    if (n > 0) counts[name] = n;
  }
  return counts;
}

function actualCounts(): Record<string, Partial<Record<Retired, number>>> {
  const out: Record<string, Partial<Record<Retired, number>>> = {};
  for (const rel of PRODUCT_FILES) {
    if (rel === DEFINING_FILE) continue;
    const counts = countRetired(readFileSync(path.join(SRC, rel), 'utf8'));
    if (Object.keys(counts).length) out[rel] = counts;
  }
  return out;
}

describe('fact grammar guard (Round 21, UIG1)', () => {
  it('no product file references a retired fact chip outside its allowance', () => {
    const actual = actualCounts();
    const over: string[] = [];
    for (const [rel, counts] of Object.entries(actual)) {
      for (const [name, n] of Object.entries(counts)) {
        const allowed = ALLOWANCE[rel]?.[name as Retired] ?? 0;
        if ((n ?? 0) > allowed) over.push(`${rel}: ${name} ${n} (allowed ${allowed}); draw the fact with fact-words.tsx`);
      }
    }
    expect(over).toEqual([]);
  });

  it('every allowance is still needed (the ratchet only goes down)', () => {
    const actual = actualCounts();
    const stale: string[] = [];
    for (const [rel, counts] of Object.entries(ALLOWANCE)) {
      for (const [name, allowed] of Object.entries(counts)) {
        const n = actual[rel]?.[name as Retired] ?? 0;
        if (allowed === 0) stale.push(`${rel}: ${name} is 0, delete the entry`);
        else if (n < (allowed ?? 0)) stale.push(`${rel}: ${name} ${n} below its allowance ${allowed}; lower it`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('a retired name in a comment or a string is not counted', () => {
    const text = [
      "import { RiskBadge, OutcomeBadge } from '@/soc/components/badges';",
      "export { VerdictBadge } from './badges';",
      '// RiskBadge in a line comment',
      '/* OutcomeBadge in a block comment */',
      "const a = 'VerdictBadge in a string';",
      'const b = "ConfidenceBadge";',
      'const c = `UrgencyPill in a template ${1}`;',
      "const url = 'https://example.invalid//RiskBadge';",
      'const d = MyRiskBadges + RiskBadgeX;',
    ].join('\n');
    expect(countRetired(text)).toEqual({});
    const used = [
      "import { RiskBadge } from './badges';",
      'const cell = VerdictBadge;',
      'const el = <RiskBadge score={1} />;',
      'React.createElement(OutcomeBadge, {});',
      'const t = `${AiVerdictChip}`;',
    ].join('\n');
    expect(countRetired(used)).toEqual({ VerdictBadge: 1, RiskBadge: 1, OutcomeBadge: 1, AiVerdictChip: 1 });
  });

  it('an aliased import or re-export of a retired chip counts as a use', () => {
    const aliased = [
      "import { RiskBadge as Risk, OutcomeBadge as Out } from '@/soc/components/badges';",
      'const el = <><Risk score={1} /><Out outcome={o} /></>;',
    ].join('\n');
    expect(countRetired(aliased)).toEqual({ RiskBadge: 1, OutcomeBadge: 1 });
    const reexported = [
      'export {',
      '  VerdictBadge as Verdict,',
      '  ConfidenceBadge,',
      "} from './badges';",
    ].join('\n');
    expect(countRetired(reexported)).toEqual({ VerdictBadge: 1 });
  });

  it('badges.tsx keeps the retired chips exported and marked deprecated', () => {
    const text = readFileSync(path.join(SRC, DEFINING_FILE), 'utf8');
    for (const name of RETIRED_FACT_CHIPS) {
      const at = text.indexOf(`export function ${name}(`);
      expect(at, `${name} is exported`).toBeGreaterThan(-1);
      // The JSDoc block that closes right before the export says @deprecated.
      const before = text.slice(0, at).trimEnd();
      expect(before.endsWith('*/'), `${name} has a doc comment`).toBe(true);
      const doc = before.slice(before.lastIndexOf('/**'));
      expect(doc, `${name} is marked deprecated`).toContain('@deprecated');
    }
  });
});
