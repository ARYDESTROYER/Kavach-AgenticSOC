#!/usr/bin/env node
/**
 * Measure the visual case Summary (Round 18, package SUM; the case Summary SPEC's
 * acceptance checks A1 to A4). Modelled on the Round 17 script beside it under
 * docs/research/2026-12-round17/case-summary/, which stays as it was published.
 *
 * For each case and layout it opens the case's Summary and checks:
 *
 *   A1  every module other than the AI summary holds at least one data graphic: an element
 *       marked `data-summary-graphic` with role="img" and a name inside
 *       `[data-summary-module]` (the Situation band holds three: the gate meter, the risk
 *       composition and, under an SLA policy, the clocks). A provenance tag's icon is
 *       role="img" too and never counts (the design review found the first version of this
 *       script passing a module on its AI, Code or SIEM tag alone);
 *   A2  the Situation band starts within the first 240 CSS pixels of the case pane (the
 *       `@container/case` root, the 118px header included);
 *   A3  no module is a half-empty pane at a pane of about 1100 or 1460px, with the events
 *       read and in its fallback (`--fallback`): the blank space under a module's content
 *       is at most 40% of the module's height (grid rows stretch, so a short module beside
 *       a tall one shows its blank space inside its own panel), and the largest blank band
 *       INSIDE it (no content of any of its parts across it) is at most 25% of its height,
 *       so a link pushed to a panel's foot cannot pass a gap off as content;
 *   A4  no horizontal overflow on a phone: the document's scrollWidth is at most 390;
 *   A6  the risk bar's fill ends at the score (review SUM-R1: parts laid out by flow with
 *       gaps ended past it, so a score under the ceiling crossed the ceiling's tick): the
 *       last part's right edge sits within 0.6 points of the shown score, and never past
 *       the ceiling tick when the shown score is at or below the ceiling;
 *   A7  with `--forced-colors`, every layout runs a third time under forced colours
 *       (Windows High Contrast, Playwright's `forcedColors: 'active'`): every drawn part of
 *       a graphic (`data-summary-fill`) keeps an opaque system colour that differs from its
 *       module's Canvas, every hatch (`data-summary-hatch`) keeps its stripes, and every
 *       track (a ring-outlined `rounded-full` track) draws a solid outline (review A11Y-2).
 *
 * A5, the contrast of the tokens in both themes, is the design gate (`npm run gates`), not
 * this script; the script runs both themes so the boxes of each are on record.
 *
 * Layouts (the navigation rail collapsed first, as the reference screenshots have it):
 *
 *   pane-700    1440x900, queue open, the case facts column shown (a pane of about 700px)
 *   pane-1100   1540x900, queue folded with `[`, the case facts shown (about 1100px; A3)
 *   pane-1460   1600x900, queue folded, the case facts hidden (about 1460px; A3 applies)
 *   phone-390   390x844 (A4 applies)
 *
 * It runs outside the build and the npm dependency graph, against a running Console (the
 * seeded demo is the reference: `DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in
 * Admin / Admin@123). It loads Playwright from the script's resolution path, else
 * `PLAYWRIGHT_MODULE`, else `/opt/node-tools/node_modules/playwright`. The exit code is 1
 * when a check fails.
 *
 * `--forced-colors` adds the forced-colours run (A7) after the others.
 *
 * `--fallback` runs every layout a second time with the case's events read answered as
 * aged out (`available: false`, reason `aged_out`, through Playwright route interception,
 * nothing changes on the server), so the Summary's fallback is measured too.
 *
 * Usage:
 *   node docs/research/2026-12-round18/case-summary/measure-case-summary.mjs \
 *     --case <case_id>[,<case_id>...] [--url http://127.0.0.1:5173] \
 *     [--api http://127.0.0.1:8088] [--user Admin] [--password Admin@123] \
 *     [--themes light,dark] [--layouts pane-700,pane-1100,pane-1460,phone-390] \
 *     [--fallback] [--forced-colors] [--json]
 */
import { createRequire } from 'node:module';
import process from 'node:process';

const LAYOUTS = {
  'pane-700': { width: 1440, height: 900, folded: false, inspector: true },
  'pane-1100': { width: 1540, height: 900, folded: true, inspector: true, a3: true },
  'pane-1460': { width: 1600, height: 900, folded: true, inspector: false, a3: true },
  'phone-390': { width: 390, height: 844, folded: false, inspector: false, a4: true },
};

/** A2: the band's top, from the case pane's top, in CSS pixels. */
const BAND_TOP_MAX = 240;
/** A3: the largest share of a module's height that may be blank under its content. */
const BLANK_MAX = 0.4;
/** A3: the largest share of a module's height a blank band inside it may take. */
const GAP_MAX = 0.25;
/** A4: the phone's width. */
const PHONE_WIDTH = 390;

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:5173',
    api: 'http://127.0.0.1:8088',
    user: 'Admin',
    password: 'Admin@123',
    cases: [],
    themes: ['light', 'dark'],
    layouts: Object.keys(LAYOUTS),
    fallback: false,
    forced: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    const list = (value) => value.split(',').map((t) => t.trim()).filter(Boolean);
    if (arg === '--url') out.url = next().replace(/\/+$/, '');
    else if (arg === '--api') out.api = next().replace(/\/+$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--password') out.password = next();
    else if (arg === '--case') out.cases.push(...list(next()));
    else if (arg === '--themes') out.themes = list(next());
    else if (arg === '--layouts') out.layouts = list(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--fallback') out.fallback = true;
    else if (arg === '--forced-colors') out.forced = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  for (const name of out.layouts) if (!LAYOUTS[name]) throw new Error(`Unknown layout: ${name}`);
  return out;
}

async function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', process.env.PLAYWRIGHT_MODULE, '/opt/node-tools/node_modules/playwright'].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      /* try the next one */
    }
  }
  throw new Error('Playwright not found: install it globally or set PLAYWRIGHT_MODULE to its package folder.');
}

/** Set the viewer's theme preference through the API (the Console reads it on load). */
async function setTheme(args, theme) {
  const login = await fetch(`${args.api}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: args.user, password: args.password }),
  });
  const cookies = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
  const csrf = cookies.find((c) => /csrf/i.test(c.split('=')[0]))?.split('=').slice(1).join('=');
  const put = await fetch(`${args.api}/api/prefs/user`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookies.join('; '),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: JSON.stringify({ theme_mode: theme }),
  });
  if (!put.ok) throw new Error(`Could not set the theme: ${put.status}`);
}

async function signIn(page, args) {
  await page.goto(`${args.url}/#/case_manager`, { waitUntil: 'domcontentloaded' });
  const ready = page.locator('[data-testid="case-manager"]');
  const username = page.locator('input[autocomplete="username"]:visible').first();
  await Promise.race([ready.waitFor({ timeout: 90_000 }), username.waitFor({ timeout: 90_000 })]);
  if (!(await ready.isVisible().catch(() => false))) {
    await username.fill(args.user);
    const password = page.locator('input[autocomplete="current-password"]:visible').first();
    if (!(await password.isVisible().catch(() => false))) {
      await username.press('Enter');
      await password.waitFor({ timeout: 15_000 });
    }
    await password.fill(args.password);
    await password.press('Enter');
    await ready.waitFor({ timeout: 90_000 });
  }
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  try {
    await dialog.waitFor({ state: 'visible', timeout: 3_000 });
    await dialog.getByRole('button', { name: 'Got it', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
  } catch {
    /* no welcome */
  }
}

async function openSummary(page, args, caseId, layout) {
  await page.goto(`${args.url}/#/case_manager?caseId=${encodeURIComponent(caseId)}&tab=summary`, {
    waitUntil: 'domcontentloaded',
  });
  await page.locator('[data-case-title]').first().waitFor({ timeout: 60_000 });
  await page.locator('[data-summary-module="situation"]').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  const collapse = page.getByRole('button', { name: 'Collapse navigation' });
  if (await collapse.isVisible().catch(() => false)) {
    await collapse.click();
    await page.waitForTimeout(500);
  }
  if (layout.folded) {
    await page.locator('[data-case-title]').first().click();
    await page.keyboard.press('[');
    await page.waitForTimeout(800);
  }
  const column = page.locator('[data-testid="case-facts-column"]');
  const shown = await column.isVisible().catch(() => false);
  const toggle = page.locator('[data-testid="case-inspector-toggle"]');
  if (layout.width > 600 && (await toggle.isVisible().catch(() => false))) {
    if (layout.inspector && !shown) await toggle.click();
    if (!layout.inspector && shown) await toggle.click();
  }
  await page.mouse.move(1, 1);
  // The Summary's own events read lands after first paint; give it time to draw.
  await page.waitForTimeout(1_500);
}

/** Answer the case's events read as aged out (the Summary's fallback), in this page only. */
async function interceptEvents(page) {
  await page.route(/\/api\/cases\/[^/]+\/events/, async (route) => {
    const match = /\/api\/cases\/([^/?]+)\/events/.exec(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        case_id: decodeURIComponent(match ? match[1] : ''),
        available: false,
        reason: 'aged_out',
        returned: 0,
        expected: 0,
        truncated: false,
        limit: 50,
        next_cursor: null,
        rows: [],
      }),
    });
  });
}

async function measure(page) {
  return page.evaluate(() => {
    const band = document.querySelector('[data-summary-module="situation"]');
    const pane = band?.closest('[class~="@container/case"]') ?? null;
    const paneBox = pane?.getBoundingClientRect() ?? null;
    const modules = [];
    for (const el of document.querySelectorAll('[data-summary-module]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const style = getComputedStyle(el);
      const padTop = parseFloat(style.paddingTop) || 0;
      const padBottom = parseFloat(style.paddingBottom) || 0;
      let contentBottom = r.top + padTop;
      // The vertical extent of every visible leaf (an element without element children,
      // or a graphic), so a box that only wraps others never hides a gap between them.
      const spans = [];
      for (const child of el.querySelectorAll('*')) {
        const c = child.getBoundingClientRect();
        if (c.width === 0 || c.height === 0) continue;
        const cs = getComputedStyle(child);
        if (cs.visibility === 'hidden') continue;
        if (child.closest('.sr-only')) continue;
        if (cs.position !== 'absolute') contentBottom = Math.max(contentBottom, c.bottom);
        if (child.children.length === 0 || child.hasAttribute('data-summary-graphic')) spans.push([c.top, c.bottom]);
      }
      const blank = Math.max(0, r.bottom - padBottom - contentBottom);
      // The largest band inside the module (under the title, above the last content) that
      // no part of the module covers.
      spans.sort((a, b) => a[0] - b[0]);
      let gap = 0;
      let reach = null;
      for (const [top, bottom] of spans) {
        if (reach !== null && top > reach) gap = Math.max(gap, top - reach);
        reach = reach === null ? bottom : Math.max(reach, bottom);
      }
      const graphics = [...el.querySelectorAll('[data-summary-graphic]')].filter((g) => {
        const b = g.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && g.getAttribute('role') === 'img' && !g.hasAttribute('data-provenance');
      });
      modules.push({
        id: el.getAttribute('data-summary-module'),
        top: Math.round(r.top),
        left: Math.round(r.left),
        width: Math.round(r.width),
        height: Math.round(r.height),
        blank: Math.round(blank),
        blankShare: r.height ? Math.round((blank / r.height) * 100) / 100 : 0,
        gap: Math.round(gap),
        gapShare: r.height ? Math.round((gap / r.height) * 100) / 100 : 0,
        graphics: graphics.length,
        graphicNames: graphics.map((g) => (g.getAttribute('aria-label') || '').slice(0, 80)),
      });
    }
    // A6: where the risk fill ends against the shown score and the ceiling tick.
    let risk = null;
    const bar = document.querySelector('[data-testid="summary-risk-bar"]');
    const parts = bar ? [...bar.querySelectorAll('[data-factor]')] : [];
    if (bar && parts.length) {
      const box = bar.getBoundingClientRect();
      const end = Math.max(...parts.map((p) => p.getBoundingClientRect().right)) - box.left;
      const tick = document.querySelector('[data-testid="summary-risk-ceiling"]');
      const t = tick ? tick.getBoundingClientRect() : null;
      risk = {
        endPct: box.width ? (100 * end) / box.width : 0,
        score: Number(document.querySelector('[data-testid="summary-risk-score"]')?.textContent ?? NaN),
        ceilingPct: t && box.width ? (100 * (t.left + t.width / 2 - box.left)) / box.width : null,
        ceiling: t ? Number((t.textContent || '').replace(/[^0-9.]/g, '')) : null,
      };
    }
    // A7: under forced colours, every drawn part keeps a visible system colour.
    const forced = matchMedia('(forced-colors: active)').matches;
    const lost = [];
    if (forced) {
      const opaque = (c) => c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
      for (const el of document.querySelectorAll('[data-summary-module] [data-summary-fill]')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const bg = getComputedStyle(el).backgroundColor;
        const canvas = getComputedStyle(el.closest('[data-summary-module]')).backgroundColor;
        if (!opaque(bg) || bg === canvas) lost.push(`fill ${el.closest('[data-summary-module]').getAttribute('data-summary-module')} ${bg}`);
      }
      for (const el of document.querySelectorAll('[data-summary-module] [data-summary-hatch]')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (getComputedStyle(el).backgroundImage === 'none') lost.push(`hatch ${el.closest('[data-summary-module]').getAttribute('data-summary-module')}`);
      }
      for (const el of document.querySelectorAll('[data-summary-module] .ring-inset.rounded-full')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (getComputedStyle(el).outlineStyle !== 'solid') lost.push(`track ${el.closest('[data-summary-module]').getAttribute('data-summary-module')}`);
      }
    }
    return {
      paneWidth: paneBox ? Math.round(paneBox.width) : null,
      bandTop: band && paneBox ? Math.round(band.getBoundingClientRect().top - paneBox.top) : null,
      modules,
      scrollWidth: document.scrollingElement.scrollWidth,
      risk,
      forced,
      lost,
    };
  });
}

/** The checks for one measured layout: a list of failures in words (empty when it passes). */
function check(result, layout) {
  const failures = [];
  for (const m of result.modules) {
    if (m.id !== 'ai-summary' && m.graphics < 1) failures.push(`A1: ${m.id} has no data graphic`);
  }
  if (result.bandTop === null) failures.push('A2: no Situation band');
  else if (result.bandTop > BAND_TOP_MAX) failures.push(`A2: the Situation band starts ${result.bandTop}px into the pane`);
  if (layout.a3) {
    for (const m of result.modules) {
      if (m.blankShare > BLANK_MAX) failures.push(`A3: ${m.id} is ${Math.round(m.blankShare * 100)}% blank under its content`);
      if (m.gapShare > GAP_MAX) failures.push(`A3: ${m.id} has a blank band of ${m.gap}px inside it (${Math.round(m.gapShare * 100)}%)`);
    }
  }
  if (layout.a4 && result.scrollWidth > PHONE_WIDTH) failures.push(`A4: scrollWidth ${result.scrollWidth} on a phone`);
  if (result.risk) {
    const { endPct, score, ceilingPct, ceiling } = result.risk;
    if (Number.isFinite(score) && Math.abs(endPct - score) > 0.6) failures.push(`A6: the risk fill ends at ${endPct.toFixed(2)}% for a score of ${score}`);
    if (ceilingPct !== null && Number.isFinite(score) && ceiling !== null && score <= ceiling && endPct > ceilingPct + 0.05) {
      failures.push(`A6: the risk fill (${endPct.toFixed(2)}%) crosses the ceiling tick (${ceilingPct.toFixed(2)}%) for ${score} at or below ${ceiling}`);
    }
  }
  for (const what of result.lost ?? []) failures.push(`A7: under forced colours the ${what} is not drawn`);
  return failures;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.cases.length) {
    console.log(
      'Usage: measure-case-summary.mjs --case ID[,ID] [--url URL] [--api URL] [--user NAME] [--password PASSWORD] [--themes light,dark] [--layouts pane-700,pane-1100,pane-1460,phone-390] [--fallback] [--forced-colors] [--json]',
    );
    return;
  }
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const theme of args.themes) {
      await setTheme(args, theme);
      for (const caseId of args.cases) {
        for (const variant of ['events', ...(args.fallback ? ['fallback'] : []), ...(args.forced ? ['forced'] : [])]) {
          for (const name of args.layouts) {
            const layout = LAYOUTS[name];
            const context = await browser.newContext({
              viewport: { width: layout.width, height: layout.height },
              deviceScaleFactor: 1,
              colorScheme: theme,
              reducedMotion: 'reduce',
              ...(variant === 'forced' ? { forcedColors: 'active' } : {}),
            });
            const page = await context.newPage();
            if (variant === 'fallback') await interceptEvents(page);
            await signIn(page, args);
            await openSummary(page, args, caseId, layout);
            const measured = await measure(page);
            results.push({ theme, case: caseId, layout: name, variant, ...measured, failures: check(measured, layout) });
            await context.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => r.failures.length);
  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const r of results) {
      console.log(
        `${r.failures.length ? 'FAIL' : 'pass'} ${r.theme} ${r.case} ${r.layout}${r.variant !== 'events' ? ` (${r.variant})` : ''}: pane ${r.paneWidth}px, band at ${r.bandTop}px, scrollWidth ${r.scrollWidth}${
          r.risk ? `, risk fill ${r.risk.endPct.toFixed(2)}% for ${r.risk.score}` : ''
        }`,
      );
      for (const m of r.modules) {
        console.log(
          `  ${m.id.padEnd(12)} ${String(m.width).padStart(5)}x${String(m.height).padEnd(5)} graphics ${m.graphics}  blank ${Math.round(m.blankShare * 100)}%  inner gap ${Math.round(m.gapShare * 100)}%`,
        );
      }
      for (const f of r.failures) console.log(`  ${f}`);
    }
    console.log(`${results.length - failed.length} of ${results.length} layouts pass.`);
  }
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
