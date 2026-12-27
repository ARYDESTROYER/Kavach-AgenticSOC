/**
 * The loading language's stylesheet contract (Round 21, UIL L2, L3, L7, L10, UIL-D2,
 * UIL-D12): the route outlines name routable pages, the reveal holds 200ms and survives
 * the reduced-motion reset, and every infinite loading animation runs at one period.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { PAGE_IDS } from '@/soc/nav';

const STYLES = path.resolve(__dirname, '..', '..', 'styles');
const theme = readFileSync(path.join(STYLES, 'theme.css'), 'utf8');
const activity = readFileSync(path.join(STYLES, 'activity.css'), 'utf8');

/** The page ids every `[data-route-fallback='…']` selector names. */
function outlineIds(css: string): string[] {
  return [...css.matchAll(/\[data-route-fallback='([a-z_]+)'\]/g)].map((m) => m[1]);
}

/** The selector list of the rule that shows the strip frame. */
function stripRule(css: string): string {
  const at = css.indexOf('.route-frame__strip {\n    display: block;');
  expect(at, 'the strip outline rule').toBeGreaterThan(-1);
  const open = css.lastIndexOf(':is(', at);
  return css.slice(open, at);
}

describe('route outlines (UIL-D2)', () => {
  it('every page id the outlines name is a routable page', () => {
    const ids = outlineIds(theme);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(PAGE_IDS, id).toContain(id);
  });

  it('the strip outline names exactly the pages with a strip', () => {
    expect(new Set(outlineIds(stripRule(theme)))).toEqual(
      new Set([
        'overview',
        'standup',
        'cases',
        'knowledge',
        'runbooks',
        'memory',
        'metrics',
        'team',
        'cost',
        'models',
        'baseline',
        'sources',
        'tuning',
      ]),
    );
  });

  it('the workspace outline has no title and the settings outline a rail', () => {
    expect(theme).toMatch(
      /:is\(\[data-route-fallback='case_manager'\], \[data-route-fallback='chat'\]\) \.route-frame__title \{\s*display: none;/,
    );
    expect(theme).toMatch(/\[data-route-fallback='settings'\] \.route-frame__rail \{\s*display: block;/);
  });

  it('the settings outline is the Settings page grid: a hairline row, the content unpanelled, the ring where the page puts it', () => {
    // Settings.tsx's first-load grid: `border-t`, the rail, then `py-6 lg:pl-6` around a
    // 16rem panel region (min-h-64), so the outline's content is 19rem with 1.5rem padding.
    expect(theme).toMatch(
      /\[data-route-fallback='settings'\] \.route-frame__main \{\s*min-height: 19rem;\s*padding-block: 1\.5rem;\s*border-top: 1px solid hsl\(var\(--border\)\);\s*border-radius: 0;\s*background: transparent;/,
    );
    expect(theme).toMatch(/\[data-route-fallback='settings'\] \.route-frame__main \{\s*padding-left: 1\.5rem;/);
    const settings = readFileSync(path.resolve(__dirname, '..', 'pages', 'Settings.tsx'), 'utf8');
    expect(settings).toContain('className="grid border-t border-border lg:grid-cols-[248px_minmax(0,1fr)]" data-testid="settings-loading"');
    expect(settings).toContain('<div className="min-w-0 py-6 lg:pl-6">');
  });
});

describe('the reveal and the period (L3, L7, L10)', () => {
  it('the reveal holds 200ms, a status without a wait resets its elapsed time, and the reduced-motion block keeps the hold', () => {
    expect(theme).toMatch(
      /\.loading-reveal \{\s*animation: loading-reveal 120ms var\(--motion-ease-standard, ease-out\)\s*calc\(200ms - var\(--loading-elapsed, 0ms\)\) backwards;/,
    );
    expect(theme).toMatch(/\[data-loading-status\]:not\(\[data-loading-continued\]\) \{\s*--loading-elapsed: 0ms;/);
    // The hold survives the global reduced-motion reset: unlayered, after it, !important.
    const reset = theme.indexOf('/* Respect reduced-motion globally. */');
    const hold = theme.indexOf('animation: loading-hold calc(200ms - var(--loading-elapsed, 0ms)) linear !important;');
    expect(reset).toBeGreaterThan(-1);
    expect(hold).toBeGreaterThan(reset);
    expect(theme.slice(reset, hold)).toContain('@media (prefers-reduced-motion: reduce)');
    // loading-hold only changes visibility (it is not motion).
    expect(theme).toMatch(/@keyframes loading-hold \{\s*from,\s*to \{\s*visibility: hidden;\s*\}\s*\}/);
    // A continued ring keeps its phase.
    expect(theme).toMatch(/\[data-loading-continued\] \.console-progress-ring,\s*\[data-loading-continued\] \.console-progress-ring__arc \{\s*animation-delay: calc\(-1 \* var\(--loading-elapsed, 0ms\)\);/);
  });

  it('every infinite loading animation runs at 1.35s', () => {
    const infinite = [...`${theme}\n${activity}`.matchAll(/animation:\s*([a-z-]+)\s+([0-9.]+m?s)[^;]*infinite/g)];
    const loading = infinite.filter(([, name]) =>
      ['console-progress-ring-rotate', 'console-progress-ring-dash', 'console-spin', 'chat-activity-spin'].includes(name),
    );
    expect(loading.map(([, name]) => name)).toEqual(
      expect.arrayContaining(['console-progress-ring-rotate', 'console-progress-ring-dash', 'console-spin', 'chat-activity-spin']),
    );
    for (const [, name, period] of loading) expect(period, name).toBe('1.35s');
    // Both chat activity rules (the glyph and the brand ring).
    expect(loading.filter(([, name]) => name === 'chat-activity-spin')).toHaveLength(2);
  });
});
