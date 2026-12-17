/**
 * The block column's placement as the browser applies it (Round 20 CHATUI D2, D3, D6;
 * it replaces the Round 13 hang of BLOCKS amendment 32, chat-revamp A66, SPEC-chat T7):
 * every block that is not WIDE, and the shared scope line, is the column's width on the
 * column's start edge; a model-written `markdown` block is prose, at the prose measure
 * from the same edge; a WIDE block takes the whole data lane where the lane is at least
 * the column plus 8rem, else the column like any other block. No block hangs. Without a
 * host (the Case Manager embed, D20) the fallbacks keep today's geometry.
 *
 * jsdom does not run the cascade (no specificity order, no custom properties), so this
 * compiles the column's real class strings with the app's own Tailwind config and
 * resolves the winning `max-width` and `margin-inline-start` for each child by hand:
 * matching rules, then specificity and source order, then the host's variables
 * (`laneVars`) with their fallbacks. A class string that reads right but loses the
 * cascade fails here.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import postcss, { type AtRule, type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';

import { BLOCK_PLACEMENT, COLUMN_PX, EMBED_COLUMN_PX, PROSE_PX, WIDE_COL, lanePx, laneVars } from '../lane';

const WEBUI_ROOT = path.resolve(__dirname, '../../../../..');
const REM = 16;

interface Declared {
  prop: string;
  value: string;
  selector: string;
  minWidthPx: number | null;
  order: number;
}

let declared: Declared[] = [];

beforeAll(async () => {
  const configUrl = pathToFileURL(path.join(WEBUI_ROOT, 'tailwind.config.js')).href;
  const config = (await import(/* @vite-ignore */ configUrl)).default;
  const result = await postcss([
    tailwindcss({
      ...config,
      content: [{ raw: `<div class="${WIDE_COL}"></div>`, extension: 'html' }],
      corePlugins: { preflight: false },
    }),
  ]).process('@tailwind utilities;', { from: undefined });
  const out: Declared[] = [];
  result.root.walkRules((rule: Rule) => {
    if (rule.parent?.type === 'atrule' && (rule.parent as AtRule).name.endsWith('keyframes')) return;
    let minWidthPx: number | null = null;
    for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
      if (node.type !== 'atrule') continue;
      const at = node as AtRule;
      const match = /^\(min-width:\s*([\d.]+)rem\)$/.exec(at.params.trim());
      // Any other condition is new to this test: fail loudly rather than guess.
      if (at.name !== 'container' || !match) throw new Error(`unhandled @${at.name} ${at.params}`);
      minWidthPx = Number(match[1]) * REM;
    }
    rule.walkDecls((decl) => {
      // jsdom's selector engine does not read the hex escape Tailwind writes for a comma
      // inside a class name (`\2c `); the plain escape means the same.
      for (const selector of rule.selectors.map((sel) => sel.replace(/\\2c /g, '\\,'))) {
        out.push({ prop: decl.prop, value: decl.value, selector, minWidthPx, order: out.length });
      }
    });
  });
  declared = out;
}, 30_000);

/** Selector specificity [ids, classes/attributes/pseudo-classes, types], `:not()` by its argument. */
function specificity(selector: string): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0];
  const skipIdent = (i: number): number => {
    let j = i;
    while (j < selector.length) {
      if (selector[j] === '\\') j += 2;
      else if (/[\w-]/.test(selector[j])) j += 1;
      else break;
    }
    return j;
  };
  const closing = (i: number, open: string, close: string): number => {
    let depth = 0;
    for (let j = i; j < selector.length; j += 1) {
      if (selector[j] === '\\') j += 1;
      else if (selector[j] === open) depth += 1;
      else if (selector[j] === close && --depth === 0) return j;
    }
    throw new Error(`unbalanced ${open} in ${selector}`);
  };
  let i = 0;
  while (i < selector.length) {
    const ch = selector[i];
    if (ch === '.') {
      total[1] += 1;
      i = skipIdent(i + 1);
    } else if (ch === '#') {
      total[0] += 1;
      i = skipIdent(i + 1);
    } else if (ch === '[') {
      total[1] += 1;
      i = closing(i, '[', ']') + 1;
    } else if (selector.startsWith('::', i)) {
      total[2] += 1;
      i = skipIdent(i + 2);
    } else if (selector.startsWith(':not(', i)) {
      const end = closing(i + 4, '(', ')');
      const inner = specificity(selector.slice(i + 5, end));
      total[0] += inner[0];
      total[1] += inner[1];
      total[2] += inner[2];
      i = end + 1;
    } else if (ch === ':') {
      total[1] += 1;
      i = skipIdent(i + 1);
      if (selector[i] === '(') i = closing(i, '(', ')') + 1;
    } else if (/[a-zA-Z]/.test(ch)) {
      total[2] += 1;
      i = skipIdent(i);
    } else {
      i += 1; // `*`, combinators and whitespace add nothing
    }
  }
  return total;
}

function compare(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Substitute `var(--name, fallback)` from the host's variables (innermost first). */
function resolveVars(value: string, vars: Record<string, string>): string {
  let out = value;
  for (let guard = 0; guard < 20 && out.includes('var('); guard += 1) {
    out = out.replace(/var\((--[\w-]+)(?:,([^()]*(?:\([^()]*\))?[^()]*))?\)/, (_, name: string, fallback?: string) =>
      vars[name] ?? (fallback ?? '').trim(),
    );
  }
  return out;
}

/** A length (rem, px, %, calc, max) in px, with `100%` the data lane's width. */
function px(value: string, lane: number): number {
  const expr = value
    .replace(/calc\(/g, '(')
    .replace(/max\(/g, 'Math.max(')
    .replace(/([\d.]+)rem/g, (_, n: string) => String(Number(n) * REM))
    .replace(/([\d.]+)px/g, '$1')
    .replace(/([\d.]+)%/g, (_, n: string) => String((Number(n) / 100) * lane));
  if (!/^(Math\.max|[\d.\s()+*/,-])+$/.test(expr)) throw new Error(`unhandled length ${value}`);
  return Function(`"use strict"; return (${expr});`)() as number;
}

/** The block column as AnswerBlocks renders it: column > answer-blocks root > blocks. */
function column(): { root: HTMLElement; blocks: Record<string, HTMLElement> } {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.className = WIDE_COL;
  const list = document.createElement('div');
  root.appendChild(list);
  const make = (name: string, attrs: Record<string, string>): HTMLElement => {
    const el = document.createElement('div');
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    el.dataset.probe = name;
    list.appendChild(el);
    return el;
  };
  const blocks = {
    // BlockCard's bare branch: prose and notes, marked compact by blocks/layout.ts.
    markdown: make('markdown', { 'data-block-type': 'markdown', 'data-block-width': 'compact' }),
    callout: make('callout', { 'data-block-type': 'callout', 'data-block-width': 'compact' }),
    // A framed compact card, a framed wide card and the shared scope line.
    table: make('table', { 'data-block-type': 'table', 'data-block-width': 'compact' }),
    chart: make('chart', { 'data-block-type': 'chart', 'data-block-width': 'wide' }),
    scope: make('scope', { 'data-scope-line': '' }),
    // The motionless placeholders while the blocks chunk loads (Message.tsx).
    prosePlaceholder: make('prosePlaceholder', { 'data-block-type': 'markdown', 'data-block-width': 'compact' }),
    framedPlaceholder: make('framedPlaceholder', { 'data-block-type': 'placeholder', 'data-block-width': 'compact' }),
    widePlaceholder: make('widePlaceholder', { 'data-block-type': 'placeholder', 'data-block-width': 'wide' }),
  };
  document.body.appendChild(root);
  return { root, blocks };
}

/** The winning value of a property for an element, resolved against the host's variables, in px. */
function computed(el: HTMLElement, prop: string, vars: Record<string, string>, lane: number): number | null {
  let best: Declared | null = null;
  let bestSpec: [number, number, number] = [0, 0, 0];
  for (const decl of declared) {
    if (decl.prop !== prop) continue;
    if (!el.matches(decl.selector)) continue;
    const spec = specificity(decl.selector);
    if (!best || compare(spec, bestSpec) > 0 || (compare(spec, bestSpec) === 0 && decl.order > best.order)) {
      best = decl;
      bestSpec = spec;
    }
  }
  return best ? px(resolveVars(best.value, vars), lane) : null;
}

/** The box a block takes: [start, end] from the data lane's start edge. */
function box(el: HTMLElement, vars: Record<string, string>, lane: number): [number, number] {
  const start = computed(el, 'margin-inline-start', vars, lane) ?? 0;
  const max = computed(el, 'max-width', vars, lane) ?? lane;
  return [start, start + Math.min(max, lane - start)];
}

describe('the block column places every block on the one column (Round 20 D2, D3, D6)', () => {
  it('compiles every placement rule the column carries, and no hang', () => {
    expect(WIDE_COL).toContain(BLOCK_PLACEMENT);
    const { root } = column();
    // Each class string produced a rule (none was dropped by Tailwind).
    const placed = declared.filter((d) => d.prop === 'max-width' || d.prop === 'margin-inline-start');
    expect(placed.length).toBe(BLOCK_PLACEMENT.split(' ').length);
    expect(declared.some((d) => d.prop === 'margin-left')).toBe(false);
    expect(root.querySelectorAll(':scope > * > *').length).toBe(8);
    expect(specificity('.a>*>*[x][y]')).toEqual([0, 3, 0]);
    expect(specificity('.a>*>*[x]')).toEqual([0, 2, 0]);
  });

  // The Workspace (Full width) at its reference conversations: 1,111 px (1440, navigation
  // collapsed: the lane breaks out), 935 px (1440, navigation open: it does not), 1,807 px
  // (1920 with the strip) and 390 px (a phone).
  for (const conversation of [1111, 935, 1807, 390]) {
    it(`shares the column's edges in a ${conversation}px conversation, a wide block breaking out only from the column plus 8rem`, () => {
      const vars = laneVars('full', conversation);
      const lane = lanePx(conversation, 'full');
      const col = Math.min(COLUMN_PX, lane);
      const start = Math.max(0, (lane - COLUMN_PX) / 2);
      const { blocks } = column();
      // Every block that does not break out starts and ends on the column's edges.
      for (const card of [blocks.callout, blocks.table, blocks.scope, blocks.framedPlaceholder]) {
        expect(box(card, vars, lane)).toEqual([start, start + col]);
      }
      // Prose starts on the column's edge, at the 40rem prose measure.
      for (const prose of [blocks.markdown, blocks.prosePlaceholder]) {
        expect(box(prose, vars, lane)).toEqual([start, start + Math.min(PROSE_PX, col)]);
      }
      // A wide block: the whole data lane from a lane of the column plus 8rem, else the column.
      const breaks = lane >= COLUMN_PX + 128;
      for (const wide of [blocks.chart, blocks.widePlaceholder]) {
        expect(box(wide, vars, lane)).toEqual(breaks ? [0, lane] : [start, start + col]);
      }
    });
  }

  it('keeps Comfortable\'s data in the column at any width (D3)', () => {
    const vars = laneVars('comfortable', 1807);
    const lane = lanePx(1807, 'comfortable');
    expect(lane).toBe(COLUMN_PX);
    const { blocks } = column();
    expect(box(blocks.chart, vars, lane)).toEqual([0, COLUMN_PX]);
    expect(box(blocks.table, vars, lane)).toEqual([0, COLUMN_PX]);
  });

  it('keeps the Case Manager embed\'s geometry without a host (D20): 42rem on the start edge, wide blocks the lane', () => {
    const lane = 900;
    const { blocks } = column();
    expect(box(blocks.table, {}, lane)).toEqual([0, EMBED_COLUMN_PX]);
    expect(box(blocks.scope, {}, lane)).toEqual([0, EMBED_COLUMN_PX]);
    expect(box(blocks.chart, {}, lane)).toEqual([0, lane]);
    expect(box(blocks.markdown, {}, lane)).toEqual([0, 38 * REM]);
  });
});
