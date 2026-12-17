/**
 * The first exchange's fade after the glide from the hero (Round 20 CHATUI D7, D17, SPEC 5.1
 * item 5), compiled with the app's own Tailwind config (integration review TAILWIND).
 *
 * The class once used the delay shorthand with an arbitrary 350ms value, which matches both Tailwind's
 * `transition-delay` and the animate plugin's `animation-delay`: the build warned that it was
 * ambiguous and emitted no rule, so the fade never waited for the glide. The class must now
 * compile, without a warning, to an `animation-delay` of the glide's `--motion-pane` with a
 * backwards fill (hidden while it waits), all under `prefers-reduced-motion: no-preference`.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import postcss, { type AtRule, type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_EXCHANGE_FADE } from '../useDockGlide';

const WEBUI_ROOT = path.resolve(__dirname, '../../../../..');

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

async function compile(classes: string): Promise<Array<{ prop: string; value: string; media: string }>> {
  const configUrl = pathToFileURL(path.join(WEBUI_ROOT, 'tailwind.config.js')).href;
  const config = (await import(/* @vite-ignore */ configUrl)).default;
  const result = await postcss([
    tailwindcss({
      ...config,
      content: [{ raw: `<div class="${classes}"></div>`, extension: 'html' }],
      corePlugins: { preflight: false },
    }),
  ]).process('@tailwind utilities;', { from: undefined });
  const out: Array<{ prop: string; value: string; media: string }> = [];
  result.root.walkRules((rule: Rule) => {
    const parent = rule.parent?.type === 'atrule' ? (rule.parent as AtRule) : null;
    if (parent?.name.endsWith('keyframes')) return;
    const media = parent?.name === 'media' ? parent.params.trim() : '';
    rule.walkDecls((decl) => out.push({ prop: decl.prop, value: decl.value, media }));
  });
  return out;
}

describe('the first exchange fade after the glide', () => {
  it('compiles, with no ambiguous-class warning, to a delayed fade that waits hidden', async () => {
    const decls = await compile(FIRST_EXCHANGE_FADE);
    const motionSafe = decls.filter((d) => d.media === '(prefers-reduced-motion: no-preference)');
    expect(motionSafe.find((d) => d.prop === 'animation-delay')?.value).toBe('var(--motion-pane,350ms)');
    expect(motionSafe.find((d) => d.prop === 'animation-fill-mode')?.value).toBe('backwards');
    expect(motionSafe.find((d) => d.prop === 'animation-duration')?.value).toBe('150ms');
    expect(motionSafe.some((d) => d.prop === 'animation-name' && d.value === 'enter')).toBe(true);
    // Nothing outside the reduced-motion guard, and no transition delay (it would delay nothing).
    expect(decls.every((d) => d.media === '(prefers-reduced-motion: no-preference)')).toBe(true);
    expect(decls.some((d) => d.prop === 'transition-delay')).toBe(false);
    const messages = warn.mock.calls.map((call: unknown[]) => call.map(String).join(' '));
    expect(messages.filter((m: string) => /ambiguous/.test(m))).toEqual([]);
  });
});
