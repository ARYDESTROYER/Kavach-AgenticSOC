/**
 * Source guard for the sign-in page's motion (Round 16 WP04, SPEC §3.6 and [login] R2;
 * Round 17 restored the identity canvas).
 *
 * Reads styles/theme.css as text and holds the restored page to its recorded contract:
 *
 *  - every `@keyframes login-*` rule sits inside `@media (prefers-reduced-motion:
 *    no-preference)` and animates only `opacity` and `transform`;
 *  - the page's own motion (the entrance, the step transition, the error fade and the
 *    spinner reveal) runs once, fills `backwards` and lasts at most 300ms;
 *  - the shine button's sweep runs once per hover or focus, for at most one second;
 *  - the drifting tiles move by transitions only (no keyframe, nothing infinite) and are
 *    removed under `prefers-reduced-motion: reduce`, where the lattice stays still;
 *  - the shine button's translucent layers are dropped under reduced transparency and
 *    forced colours, and the code entry's caret blinks only under no-preference.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const THEME_CSS = path.resolve(__dirname, '..', '..', 'styles', 'theme.css');
const css = fs.readFileSync(THEME_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the block whose opening brace follows `index`, braces matched. */
function blockAt(source: string, index: number): { body: string; end: number } {
  const open = source.indexOf('{', index);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return { body: source.slice(open + 1, i), end: i };
    }
  }
  throw new Error(`unbalanced block at ${index}`);
}

/** Every block that starts at `pattern` (a header such as `@keyframes login-`). */
function blocks(source: string, pattern: RegExp): Array<{ header: string; body: string; start: number; end: number }> {
  const out: Array<{ header: string; body: string; start: number; end: number }> = [];
  const re = new RegExp(pattern.source, 'g');
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const { body, end } = blockAt(source, m.index);
    out.push({ header: source.slice(m.index, source.indexOf('{', m.index)).trim(), body, start: m.index, end });
  }
  return out;
}

const noPreference = blocks(css, /@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
const reduce = blocks(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
const keyframes = blocks(css, /@keyframes\s+login-[\w-]+/);
const inside = (at: number, within: Array<{ start: number; end: number }>) =>
  within.some((m) => at > m.start && at < m.end);

function durationMs(token: string): number | null {
  const m = /^([\d.]+)(ms|s)$/.exec(token);
  if (!m) return null;
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
}

/** Every `animation:` declaration that uses one of the login keyframes. */
function uses(): Array<{ selector: string; value: string; name: string }> {
  const names = keyframes.map((k) => k.header.replace(/^@keyframes\s+/, ''));
  return Array.from(css.matchAll(/([^{};]+)\{[^{}]*?animation\s*:\s*([^;]+);/g))
    .map((m) => ({ selector: m[1].trim(), value: m[2].trim() }))
    .map((u) => ({ ...u, name: names.find((name) => new RegExp(`\\b${name}\\b`).test(u.value)) ?? '' }))
    .filter((u) => u.name);
}

describe('the sign-in page motion contract (theme.css)', () => {
  it('declares its keyframes, and only inside prefers-reduced-motion: no-preference', () => {
    expect(keyframes.length).toBeGreaterThanOrEqual(5);
    for (const k of keyframes) expect(inside(k.start, noPreference), k.header).toBe(true);
  });

  it('animates only opacity and transform in every login keyframe', () => {
    for (const k of keyframes) {
      const properties = Array.from(k.body.matchAll(/([a-z-]+)\s*:/g), (m) => m[1]).filter(
        // A step's easing is not an animated property.
        (p) => p !== 'animation-timing-function',
      );
      expect(properties.length, k.header).toBeGreaterThan(0);
      for (const property of properties) expect(['opacity', 'transform'], `${k.header}: ${property}`).toContain(property);
    }
  });

  it('runs the page motion once, filled backwards, at most 300ms', () => {
    const page = uses().filter((u) => u.name !== 'login-shine-sweep');
    expect(page.length).toBeGreaterThanOrEqual(5);
    for (const { selector, value } of page) {
      expect(value, selector).not.toMatch(/\binfinite\b/);
      expect(value, selector).toMatch(/\bbackwards\b/);
      expect(value, selector).not.toMatch(/\bboth\b|\bforwards\b/);
      // The first time value is the duration (any second one is a delay).
      const duration = value.split(/\s+/).map(durationMs).find((ms) => ms !== null) ?? null;
      expect(duration, selector).not.toBeNull();
      expect(duration!, selector).toBeLessThanOrEqual(300);
      expect(inside(css.indexOf(value), noPreference), selector).toBe(true);
    }
  });

  it('sweeps the shine button once per hover or focus, for at most one second', () => {
    const sweep = uses().filter((u) => u.name === 'login-shine-sweep');
    expect(sweep).toHaveLength(1);
    const { selector, value } = sweep[0];
    expect(selector).toMatch(/:hover/);
    expect(selector).toMatch(/:focus-visible/);
    expect(value).not.toMatch(/\binfinite\b/);
    expect(value).toMatch(/\s1\s/);
    const duration = value.split(/\s+/).map(durationMs).find((ms) => ms !== null) ?? 0;
    expect(duration).toBeLessThanOrEqual(1000);
    expect(inside(css.indexOf(value), noPreference)).toBe(true);
  });

  it('holds the spinners back for 300ms, so a fast load never flashes one', () => {
    const rule = /\.login-delayed-reveal\s*\{[^}]*animation\s*:\s*([^;]+);/.exec(css);
    expect(rule, '.login-delayed-reveal has no animation').not.toBeNull();
    const times = rule![1].trim().split(/\s+/).map(durationMs).filter((ms): ms is number => ms !== null);
    // Duration first, then the delay: the glyph stays hidden (backwards fill) until 300ms.
    expect(times).toHaveLength(2);
    expect(times[1]).toBe(300);
    expect(rule![1]).toMatch(/\bbackwards\b/);
  });

  it('moves the tiles by transitions only, and removes them under reduced motion', () => {
    const cell = /\.login-auth-cell\s*\{([^}]*)\}/.exec(css);
    expect(cell, '.login-auth-cell is missing').not.toBeNull();
    expect(cell![1]).toMatch(/transition-property/);
    expect(cell![1]).not.toMatch(/animation/);
    const still = reduce.find((b) => /\.login-auth-cell,\s*\.login-auth-trail\s*\{\s*display:\s*none\s*!important/.test(b.body));
    expect(still, 'reduced motion must remove the tiles and trails').toBeDefined();
    // The lattice guides are static lines: they never animate.
    expect(css).not.toMatch(/\.login-auth-guide[^{]*\{[^}]*(animation|transition)/);
  });

  it('clips the tiles at the canvas, so they never add a scroll range', () => {
    // `clip` makes no scroll container: a focus or a click can never scroll the page into
    // empty canvas below the slab. `hidden` stays as the fallback where `clip` is unknown.
    expect(css).toMatch(/\.login-auth-canvas\s*\{[^}]*overflow:\s*hidden;/);
    const supports = blocks(css, /@supports\s*\(overflow:\s*clip\)/);
    expect(supports.some((b) => /\.login-auth-canvas\s*\{\s*overflow:\s*clip;/.test(b.body))).toBe(true);
  });

  it('drops the shine layers under reduced transparency and forced colours', () => {
    const transparency = blocks(css, /@media\s*\(prefers-reduced-transparency:\s*reduce\)/);
    expect(
      transparency.some((b) => /\.login-shine-button__sweep[\s\S]*display:\s*none\s*!important/.test(b.body)),
    ).toBe(true);
    const forced = blocks(css, /@media\s*\(forced-colors:\s*active\)/);
    expect(forced.some((b) => /\.login-shine-button__label[\s\S]*ButtonText/.test(b.body))).toBe(true);
  });

  it('keeps the code entry legible under forced colours (review item 4)', () => {
    // Forced colours paint the field's own text and caret (it is transparent otherwise)
    // and drop the boxes' and the square's fills, so the boxes give way to the field.
    const forced = blocks(css, /@media\s*\(forced-colors:\s*active\)/);
    const rule = forced.find((b) => /\[data-otp-boxes\]/.test(b.body));
    expect(rule, 'no forced-colours rule for the code entry').toBeDefined();
    expect(rule!.body).toMatch(/\[data-otp-boxes\]\s*\{[^}]*visibility:\s*hidden/);
    expect(rule!.body).toMatch(/\.otp-code-input\s*\{[^}]*caret-color:\s*auto/);
    expect(rule!.body).toMatch(/\.otp-code-input\s*\{[^}]*border:[^;]*CanvasText/);
  });

  it('snaps the fields and the appearance buttons with the tiles on a theme change (review item 11)', () => {
    const settling = /\[data-login-theme-palette-settling='true'\]/;
    const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g)).filter((m) => settling.test(m[1]));
    const snap = rules.find((m) => /\.login-auth-control/.test(m[1]) && /\[data-login-theme-control\]/.test(m[1]));
    expect(snap, 'the fields and the appearance buttons must snap too').toBeDefined();
    expect(snap![2]).toMatch(/transition:\s*none/);
  });

  it('blinks the code entry caret only when motion is allowed', () => {
    const blink = /\.otp-caret\s*\{[^}]*animation\s*:\s*([^;]+);/.exec(css);
    expect(blink).not.toBeNull();
    expect(inside(blink!.index, noPreference)).toBe(true);
    // A few blinks, then a steady caret (WCAG 2.2.2): never an endless blink.
    expect(blink![1]).not.toMatch(/\binfinite\b/);
  });
});
