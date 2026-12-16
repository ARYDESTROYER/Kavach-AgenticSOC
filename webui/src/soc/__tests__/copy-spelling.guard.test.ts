/**
 * British spelling in the copy of the Round 19 UIX files (DECISIONS D26, UIX SPEC 7.2).
 *
 * The test parses each file with the TypeScript compiler and reads only what a person sees:
 * JSX text (one word or more), string literals in the copy attributes (`label`, `title`,
 * `description`, `help`, `caption`, `placeholder`, `aria-label`, `emptyHint`, `fallback`),
 * and any other string or template text that holds a space. Class names are not copy: a
 * `className` value and a string whose every word is a Tailwind-like token are skipped, and
 * so are comments, import paths and identifiers (API values and CSS names stay as they are).
 *
 * It fails on an American stem (`customiz`, `normaliz`, `organiz`, `authoriz`, ...), on
 * `color` or `behavior`, and on the retired "Demo Mode" spelling (the interface says "Demo
 * mode").
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { UIX_FILES } from './uix-files';

const SRC = path.resolve(__dirname, '..', '..');

const COPY_ATTRIBUTES = new Set([
  'label',
  'title',
  'description',
  'help',
  'caption',
  'placeholder',
  'aria-label',
  'emptyHint',
  'fallback',
]);

const AMERICAN = [
  /\b(customiz|normaliz|summariz|prioritiz|organiz|recogniz|analyz|authoriz|visualiz|standardiz|optimiz)(e|es|ed|ing|ation|ations)\b/i,
  /\bcolor(s|ed|ing)?\b/i,
  /\bbehavior(s|al)?\b/i,
  /Demo Mode/,
];

/** A Tailwind-like utility token: lower case, digits and the punctuation class names use. */
const CLASS_TOKEN = /^!?-?[a-z0-9]+(?:[a-z0-9:[\]/\-_.&>()%#=,'"*+@~]*)$/;

function isClassList(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  return words.every((w) => CLASS_TOKEN.test(w)) && words.some((w) => /[-:[]/.test(w));
}

function listFiles(entry: string): string[] {
  const full = path.join(SRC, entry);
  if (!existsSync(full)) return [];
  if (!entry.endsWith('/')) return [entry];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name !== '__tests__') walk(p);
      } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
        out.push(path.relative(SRC, p).split(path.sep).join('/'));
      }
    }
  };
  walk(full);
  return out;
}

interface Copy {
  file: string;
  line: number;
  text: string;
}

/** The copy of one file: what a person reads, never class names, comments or imports. */
export function copyOf(file: string, source: string): Copy[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Copy[] = [];
  const push = (node: ts.Node, text: string) => {
    out.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, text });
  };
  const attributeName = (node: ts.Node): string | null => {
    let p: ts.Node | undefined = node.parent;
    while (p && !ts.isJsxAttribute(p) && !ts.isJsxElement(p) && !ts.isJsxSelfClosingElement(p) && !ts.isSourceFile(p)) {
      p = p.parent;
    }
    return p && ts.isJsxAttribute(p) ? p.name.getText(sf) : null;
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim();
      if (text) push(node, text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const text = (node as ts.LiteralLikeNode).text;
      const attribute = attributeName(node);
      if (attribute === 'className' || attribute?.startsWith('data-')) return;
      if (ts.isCallExpression(node.parent) && /^(cn|clsx|cva)$/.test(node.parent.expression.getText(sf))) return;
      if (attribute && COPY_ATTRIBUTES.has(attribute)) {
        if (!isClassList(text)) push(node, text);
      } else if (/\s/.test(text.trim()) && !isClassList(text)) {
        push(node, text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe('British spelling in the UIX copy (D26)', () => {
  const files = UIX_FILES.flatMap(listFiles);

  it('reads every listed file', () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it('finds no American spelling and no "Demo Mode" in what a person reads', () => {
    const hits: string[] = [];
    for (const file of files) {
      const source = readFileSync(path.join(SRC, file), 'utf8');
      for (const copy of copyOf(file, source)) {
        if (AMERICAN.some((re) => re.test(copy.text))) hits.push(`${copy.file}:${copy.line}: ${copy.text.slice(0, 120)}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('catches copy and leaves class names, identifiers and comments alone (self-test)', () => {
    const sample = [
      "import { colorFor } from './palette';",
      '// the color of the band',
      "const a = <p className=\"text-foreground bg-panel\" title=\"Organization settings\">Customize the color</p>;",
      "const b = cn('flex items-center', 'border-color');",
      "const c = 'Authorized operators only';",
      "const d = 'normalized';",
      "const e = <Badge label=\"Demo Mode\" />;",
    ].join('\n');
    const texts = copyOf('sample.tsx', sample).map((c) => c.text);
    expect(texts).toEqual(['Organization settings', 'Customize the color', 'Authorized operators only', 'Demo Mode']);
    expect(texts.filter((t) => AMERICAN.some((re) => re.test(t)))).toHaveLength(4);
  });
});

/**
 * Round 20 REL (SPEC section 6, acceptance 19): the What's new copy. The generated notes
 * (`whats-new/release-notes.gen.json`) are not a source file the guard above parses, so
 * every string a person reads in them (titles, summaries, details, alt texts, captions) is
 * read here against the same list. Published releases are history and never change (REL-D8),
 * so only a release that is not yet published is read.
 */
const NOTES_FILE = path.join(SRC, 'soc', 'whats-new', 'release-notes.gen.json');
/** Keys whose values are identifiers, paths or enumerations, never copy. */
const NOTES_NON_COPY = new Set(['id', 'help', 'docs', 'light', 'dark', 'page', 'requires', 'kind', 'area', 'version', 'status', 'date', 'schema', 'generated_by', 'latest']);

/** Every copy string of the releases not yet published, with its JSON path. */
export function notesCopy(notes: unknown): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const walk = (value: unknown, where: string, key: string) => {
    if (typeof value === 'string') {
      if (!NOTES_NON_COPY.has(key)) out.push({ where, text: value });
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${where}[${i}]`, key));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, `${where}.${k}`, k);
    }
  };
  const releases = (notes as { releases?: { status?: string; version?: string }[] }).releases ?? [];
  for (const release of releases) {
    if (release.status === 'released') continue;
    walk(release, `releases(${release.version})`, '');
  }
  return out;
}

describe("British spelling in the What's new notes (REL acceptance 19)", () => {
  const notes = JSON.parse(readFileSync(NOTES_FILE, 'utf8')) as unknown;

  it('reads the copy of every release not yet published', () => {
    expect(notesCopy(notes).length).toBeGreaterThan(40);
  });

  it('finds no American spelling and no "Demo Mode" in the notes a person reads', () => {
    const hits = notesCopy(notes)
      .filter((copy) => AMERICAN.some((re) => re.test(copy.text)))
      .map((copy) => `${copy.where}: ${copy.text.slice(0, 120)}`);
    expect(hits).toEqual([]);
  });

  it('fails a planted American spelling in a copy of the notes (self-test)', () => {
    const planted = JSON.parse(JSON.stringify(notes)) as {
      releases: { status: string; updates: { highlights: { summary: string; help: string }[] }[] }[];
    };
    const open = planted.releases.find((r) => r.status !== 'released');
    expect(open).toBeDefined();
    open!.updates[0].highlights[0].summary = 'Customize the color of each panel.';
    open!.updates[0].highlights[0].help = 'administration/customization/';
    const hits = notesCopy(planted).filter((copy) => AMERICAN.some((re) => re.test(copy.text)));
    expect(hits.map((h) => h.text)).toEqual(['Customize the color of each panel.']);
  });
});
