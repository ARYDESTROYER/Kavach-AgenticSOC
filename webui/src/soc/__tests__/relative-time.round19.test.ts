/**
 * Relative times in the Round 19 UIX files (UIX SPEC 5.0, 7.2; critique CR-27).
 *
 * A relative reading ("5m ago") on its own never says when: every one in these files is a
 * `TimeText kind="relative"`, which carries the full instant in the viewer's zone as screen
 * reader text (and, with `detail`, in the shared tooltip). So `humanizeAge(` never appears,
 * and a string built with `formatRelative(` appears only where the element that shows it
 * also carries the full instant, listed here by file and count with the reason.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { UIX_FILES } from './uix-files';

const SRC = path.resolve(__dirname, '..', '..');

/** `formatRelative(` uses allowed, each beside the full instant. */
const FORMAT_RELATIVE_EXCEPTIONS: Readonly<Record<string, number>> = {
  // The freshness stamp: its trigger's hidden text carries the oldest slice's full time.
  'soc/pages/Overview.tsx': 1,
  // The people table's Last active column text (sorting and copy); its cell is a TimeText.
  'soc/pages/TeamActivity.tsx': 1,
};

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

/** The source without comments, so a note about the old helper is not a use of it. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('relative times carry their full instant (UIX)', () => {
  const files = UIX_FILES.flatMap(listFiles);

  it('never calls humanizeAge in a UIX file', () => {
    const hits = files.filter((f) => /\bhumanizeAge\(/.test(code(readFileSync(path.join(SRC, f), 'utf8'))));
    expect(hits).toEqual([]);
  });

  it('builds a relative string only where its element also carries the full instant', () => {
    const counts: Record<string, number> = {};
    for (const f of files) {
      const n = (code(readFileSync(path.join(SRC, f), 'utf8')).match(/\bformatRelative\(/g) ?? []).length;
      if (n) counts[f] = n;
    }
    expect(counts).toEqual(FORMAT_RELATIVE_EXCEPTIONS);
  });
});
