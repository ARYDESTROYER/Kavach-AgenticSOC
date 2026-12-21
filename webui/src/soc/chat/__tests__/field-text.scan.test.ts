/**
 * Text fields at 16px on a phone (Round 20 CHATUI D27; acceptance A39).
 *
 * iOS zooms the page when a field under 16px takes focus. Every text field in
 * `soc/chat/**` (a static scan for `<input`, `<textarea`, and the `Input` and `Textarea`
 * primitives) takes `CHAT_FIELD_TEXT` (16px below `sm` and on a coarse pointer), or, for
 * the Workspace composer, `text-lg`. Inputs that hold no typed text (checkbox, radio,
 * file, hidden) are not fields here. The history search keeps `border-input`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { CHAT_FIELD_TEXT } from '../field-text';

const CHAT = path.resolve(__dirname, '..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === '__fixtures__') continue;
      out.push(...sources(full));
    } else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

/** The opening tag starting at `at`: up to its first `/>` or a `>` that ends a line. */
function openingTag(source: string, at: number): string {
  const rest = source.slice(at);
  const end = rest.search(/\/>|^\s*>\s*$/m);
  return end < 0 ? rest.slice(0, 2000) : rest.slice(0, end + 2);
}

const FIELD = /<(input|textarea|Input|Textarea)\b/g;
const NOT_TEXT = /type=["'](checkbox|radio|file|hidden)["']/;

describe('chat text fields (A39)', () => {
  it('CHAT_FIELD_TEXT is 16px on a phone and a coarse pointer, 13px from sm', () => {
    expect(CHAT_FIELD_TEXT.split(/\s+/)).toEqual(['text-lg', 'sm:text-sm', '[@media(pointer:coarse)]:text-lg']);
  });

  it('every text field takes CHAT_FIELD_TEXT, or text-lg for the composer', () => {
    const offenders: string[] = [];
    let fields = 0;
    for (const file of sources(CHAT)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(FIELD)) {
        const tag = openingTag(source, match.index ?? 0);
        if (NOT_TEXT.test(tag)) continue;
        fields += 1;
        const rel = path.relative(CHAT, file);
        const ok = tag.includes('CHAT_FIELD_TEXT') || (rel === path.join('composer', 'Composer.tsx') && /text-lg/.test(source));
        if (!ok) offenders.push(`${rel}: <${match[1]}`);
      }
    }
    expect(fields).toBeGreaterThanOrEqual(12);
    expect(offenders).toEqual([]);
  });

  it('the history search keeps its border at full strength', () => {
    const rail = fs.readFileSync(path.join(CHAT, 'workspace', 'HistoryRail.tsx'), 'utf8');
    const at = rail.lastIndexOf('<Input', rail.indexOf('aria-label="Search chats"'));
    expect(at).toBeGreaterThan(-1);
    expect(openingTag(rail, at)).toMatch(/border-input(?!\/)/);
  });
});
