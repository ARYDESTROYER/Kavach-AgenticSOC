#!/usr/bin/env node
/**
 * The guided tours' browser pass (Round 21 TOUR SPEC 12.6), on a production build against a
 * fresh seeded Demo of its own (it finishes tours, which writes audited `tours_seen` rows, and it
 * consumes offers). Recipe:
 *
 *   cd webui && TLSOC_VERSION=0.2.2 TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=<ISO date> npm run build
 *   BACKEND_URL=<the Demo backend's URL> npx vite preview --port <web port> --strictPort
 *   TOUR_MEASURE_USER=<name> TOUR_MEASURE_PASSWORD=<password> \
 *     node docs/research/2026-12-round21/TOUR/measure-tours.mjs --url <the preview's URL> \
 *     --shots <folder> --out <results.json>
 *
 * The sign-in name and password are options or environment variables; this file holds none.
 * Playwright comes from the script's resolution path, else `PLAYWRIGHT_MODULE`; Chromium from
 * Playwright, else `CHROME_PATH`; axe-core from `webui/node_modules`.
 *
 * Before each tour it resets the account's tour keys with one `PUT /api/prefs/user`
 * (`tours_seen: []`, `tours_offer: null`, `tours_auto: true`) and clears the browser's storage.
 * For each tour at 1440 by 900 and 390 by 844, light and dark, it starts the tour from the Help
 * Center panel and, for every step:
 *
 *   axe     axe-core with colour contrast over the page; violations inside the step (or the
 *           spotlight) must be 0, and violations elsewhere on the page are listed apart;
 *   ring    the spotlight is within 2px of a tour anchor's target rect grown by the ring's
 *           4px (a `data-tour` element, a Panel's title row, or a shell alias);
 *   edges   with `pointer-events: auto` forced on the spotlight for the check only,
 *           `document.elementFromPoint` at the midpoint of each ring edge returns the spotlight
 *           (no shell layer covers it, the navigation included, and neither does the step);
 *   cover   the step's box never intersects the ring's (the step covers nothing it points
 *           at), and on desktop a card for a target below the top bar stays below the bar;
 *   shift   layout shifts whose sources are tour elements: 0;
 *   focus   the step's title holds focus;
 *   shot    a screenshot.
 *
 * Then: Alt+2 and `]` with a triage step shown (desktop), Escape in the chat composer with a
 * chat step shown, reduced motion (no animation or transition on the step or the ring), forced
 * colours (Chromium emulation) for the Console and triage tours, 320 by 256 and 1280 by 450 for
 * the step layout, the offer toast reached with Alt+T on Overview, and at 390 by 844 no offer on
 * Chat. Exit code 1 when a budget fails, 2 on an error.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');
const CATALOG = JSON.parse(readFileSync(join(REPO, 'webui/src/soc/tours/catalog.json'), 'utf8')).tours;

function parseArgs(argv) {
  const out = {
    url: process.env.TOUR_MEASURE_URL || '',
    user: process.env.TOUR_MEASURE_USER || '',
    password: process.env.TOUR_MEASURE_PASSWORD || '',
    themes: ['light', 'dark'],
    sizes: ['desktop', 'phone'],
    tours: CATALOG.map((t) => t.id),
    shots: join(HERE, 'shots'),
    out: join(HERE, 'measure-tours-results.json'),
    extras: true,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--url') out.url = next();
    else if (a === '--user') out.user = next();
    else if (a === '--password') out.password = next();
    else if (a === '--themes') out.themes = next().split(',');
    else if (a === '--sizes') out.sizes = next().split(',');
    else if (a === '--tours') out.tours = next().split(',');
    else if (a === '--shots') out.shots = next();
    else if (a === '--out') out.out = next();
    else if (a === '--no-extras') out.extras = false;
  }
  return out;
}

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const candidate of ['playwright', process.env.PLAYWRIGHT_MODULE].filter(Boolean)) {
    try {
      return require(candidate);
    } catch {
      /* the next one */
    }
  }
  throw new Error('Playwright not found: install it or set PLAYWRIGHT_MODULE to its package folder.');
}

function axeSource() {
  const path = resolve(REPO, 'webui/node_modules/axe-core/axe.min.js');
  if (!existsSync(path)) throw new Error(`axe-core not found at ${path}`);
  return readFileSync(path, 'utf8');
}

/** Layout shifts with their source nodes marked when they are tour elements. */
const INIT = `(() => {
  const s = { shifts: [] };
  window.__tourPerf = s;
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (e.hadRecentInput) continue;
        const tour = (e.sources || []).some((src) => src.node && src.node.closest && src.node.closest('[data-tour-step], [data-tour-spotlight]'));
        s.shifts.push({ t: e.startTime, v: e.value, tour });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
})();`;

async function api(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
      const res = await fetch(path, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) });
      let json = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json };
    },
    { method, path, body },
  );
}

async function dismissWelcome(page) {
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  try {
    await dialog.waitFor({ state: 'visible', timeout: 2_500 });
  } catch {
    return;
  }
  const done = dialog.getByRole('button', { name: 'Got it', exact: true });
  if (await done.count()) await done.click().catch(() => {});
  else await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
}

async function signIn(page, args) {
  await page.goto(`${args.url}/#/docs`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  const shell = page.getByTestId('release-badge');
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    if (!args.user || !args.password) throw new Error('Sign-in needed: pass --user and --password (or the environment variables).');
    await user.fill(args.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(args.password);
    await pass.press('Enter');
    await page.getByTestId('release-badge').waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(500);
  await dismissWelcome(page);
}

/** The account's tour keys back to a new account's, minus the offer; the browser's storage cleared. */
async function resetTours(page, theme, offer = null) {
  const res = await api(page, 'PUT', '/api/prefs/user', {
    theme_mode: theme,
    misc: { tours_seen: [], tours_offer: offer, tours_auto: true },
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`resetting the tour keys failed (HTTP ${res.status})`);
  await page.evaluate(() => {
    try {
      window.sessionStorage.clear();
      for (const key of Object.keys(window.localStorage)) if (key.startsWith('soc.tour')) window.localStorage.removeItem(key);
    } catch {
      /* storage blocked */
    }
  });
}

let counter = 0;
const fresh = (args, hash) => `${args.url}/?t=${(counter += 1)}${hash}`;

async function session(browser, args, theme, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  await signIn(page, args);
  return { context, page };
}

/** The step's facts in the page: title, progress, ring, edges, focus. */
async function readStep(page) {
  return page.evaluate(() => {
    const step = document.querySelector('[data-tour-step]');
    if (!step) return null;
    const title = step.querySelector('h2')?.textContent ?? '';
    const progress = step.querySelector('[id$="-progress"]')?.textContent ?? '';
    const focus = step.contains(document.activeElement) && document.activeElement?.tagName === 'H2';
    const spot = document.querySelector('[data-tour-spotlight]');
    let ring = { present: false, matched: null, edges: null };
    if (spot) {
      const s = spot.getBoundingClientRect();
      const targetOf = (el) => {
        if (el.hasAttribute('data-panel')) return el.querySelector('[data-panel-title-row]') || el;
        return el;
      };
      const selectors = [
        '[data-tour]',
        'aside[aria-label="Primary navigation"] .nav-clip',
        'button[aria-label="Open navigation"]',
        '[data-testid="nav-case_manager"]',
        '[data-testid="top-bar-search"]',
        'button[aria-label="Open search"]',
        '[data-testid="demo-indicator"]',
        '[data-testid="nav-docs"]',
        '#socMain [data-page-header="page"] [data-page-header-title-row]',
      ];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let best = null;
      for (const el of document.querySelectorAll(selectors.join(','))) {
        const r = targetOf(el).getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        const grown = {
          left: Math.max(2, r.left - 4),
          top: Math.max(2, r.top - 4),
          right: Math.min(vw - 2, r.right + 4),
          bottom: Math.min(vh - 2, r.bottom + 4),
        };
        const d = Math.max(
          Math.abs(grown.left - s.left),
          Math.abs(grown.top - s.top),
          Math.abs(grown.right - s.right),
          Math.abs(grown.bottom - s.bottom),
        );
        if (!best || d < best.d) best = { d, anchor: el.getAttribute('data-tour') || el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.className };
      }
      const prior = spot.style.pointerEvents;
      spot.style.pointerEvents = 'auto';
      const mids = [
        [s.left + s.width / 2, s.top + 1],
        [s.right - 1, s.top + s.height / 2],
        [s.left + s.width / 2, s.bottom - 1],
        [s.left + 1, s.top + s.height / 2],
      ];
      const edges = mids.map(([x, y]) => {
        const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, x)), Math.min(vh - 1, Math.max(0, y)));
        // The step itself covering the ring counts: it would hide what it points at.
        return hit === spot;
      });
      spot.style.pointerEvents = prior;
      ring = { present: true, matched: best, edges, box: { left: s.left, top: s.top, width: s.width, height: s.height } };
    }
    const cs = getComputedStyle(step);
    const anim = { transition: cs.transitionDuration, animation: cs.animationName };
    const box = step.getBoundingClientRect();
    const inView = box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth + 0.5 && box.bottom <= window.innerHeight + 0.5;
    // The step over its own target: the overlap of the two boxes, in square pixels.
    let cover = 0;
    let overBar = false;
    if (ring.present && ring.box) {
      const r = ring.box;
      const w = Math.min(box.right, r.left + r.width) - Math.max(box.left, r.left);
      const h = Math.min(box.bottom, r.top + r.height) - Math.max(box.top, r.top);
      cover = w > 0 && h > 0 ? Math.round(w * h) : 0;
      // The desktop card (not the sheet, which docks under the bar) for a target below the bar.
      overBar = step.getAttribute('data-tour-dock') === null && r.top >= 56 && box.top < 56;
    }
    return { title, progress, focus, ring, anim, inView, cover, overBar, dock: step.getAttribute('data-tour-dock') };
  });
}

async function runAxe(page, axe) {
  return page.evaluate(async (source) => {
    if (!window.axe) {
      // eslint-disable-next-line no-new-func
      new Function(source)();
    }
    const result = await window.axe.run(document, { resultTypes: ['violations'] });
    const inTour = [];
    const elsewhere = [];
    for (const v of result.violations) {
      for (const node of v.nodes) {
        const el = document.querySelector(node.target[0]);
        const tour = el && el.closest && el.closest('[data-tour-step], [data-tour-spotlight]');
        (tour ? inTour : elsewhere).push(`${v.id}: ${node.target.join(' ')}`);
      }
    }
    return { inTour, elsewhere };
  }, axe);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

async function waitStep(page, previousTitle) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const step = document.querySelector('[data-tour-step]');
      if (!step) return { shown: false };
      const hidden = step.style.visibility === 'hidden';
      return { shown: !hidden, opening: Boolean(step.querySelector('[data-tour-opening]')), title: step.querySelector('h2')?.textContent ?? '' };
    });
    if (state.shown && !state.opening && state.title && state.title !== previousTitle) {
      await page.waitForTimeout(450);
      return true;
    }
    await page.waitForTimeout(100);
  }
  return false;
}

async function startFromHelpCenter(page, args, tour) {
  await page.goto(fresh(args, '#/docs'), { waitUntil: 'domcontentloaded' });
  await dismissWelcome(page);
  const button = page.locator(`[data-tour-row="${tour}"] button`).first();
  await button.waitFor({ timeout: 20_000 });
  await button.click();
}

async function walkTour(page, args, axe, label, tour, results, shotsDir) {
  const steps = [];
  await startFromHelpCenter(page, args, tour);
  let previous = '';
  for (let i = 0; i < 10; i += 1) {
    if (!(await waitStep(page, previous))) {
      steps.push({ error: 'no step within 15 s', after: previous });
      break;
    }
    // Rest the pointer on the step, as a person reading it would: left where the last Next
    // was, it can hover a page control under it and open that control's tip over the step.
    await page.locator('[data-tour-step] h2').hover().catch(() => {});
    await page.waitForTimeout(300);
    const facts = await readStep(page);
    const axeResult = await runAxe(page, axe);
    const n = i + 1;
    const file = join(shotsDir, `${label}-${tour}-${String(n).padStart(2, '0')}-${slug(facts.title)}.png`);
    await page.screenshot({ path: file });
    const tourShifts = await page.evaluate(() => window.__tourPerf.shifts.filter((s) => s.tour).length);
    steps.push({ n, ...facts, axe: axeResult, tourShifts, shot: file });
    previous = facts.title;
    const step = page.locator('[data-tour-step]');
    const done = step.getByRole('button', { name: 'Done', exact: true });
    if (await done.count()) {
      await done.click();
      break;
    }
    await step.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.waitForTimeout(400);
  const ended = (await page.locator('[data-tour-step]').count()) === 0;
  results.push({ label, tour, steps, ended });
  return steps;
}

/** Budgets over one tour's steps; returns failure strings. */
function failuresOf(run) {
  const out = [];
  for (const s of run.steps) {
    if (s.error) {
      out.push(`${run.label} ${run.tour}: ${s.error}`);
      continue;
    }
    if (s.axe.inTour.length) out.push(`${run.label} ${run.tour} step ${s.n}: axe ${s.axe.inTour.join('; ')}`);
    if (s.ring.present && (!s.ring.matched || s.ring.matched.d > 2)) out.push(`${run.label} ${run.tour} step ${s.n}: ring off its anchor by ${s.ring.matched ? s.ring.matched.d.toFixed(1) : '?'} px`);
    if (s.ring.present && s.ring.edges && s.ring.edges.some((e) => !e)) out.push(`${run.label} ${run.tour} step ${s.n}: a ring edge is covered (${s.ring.edges.join(',')})`);
    if (s.tourShifts) out.push(`${run.label} ${run.tour} step ${s.n}: ${s.tourShifts} layout shifts from the tour`);
    if (!s.focus) out.push(`${run.label} ${run.tour} step ${s.n}: focus is not on the step title`);
    if (!s.inView) out.push(`${run.label} ${run.tour} step ${s.n}: the step is not inside the viewport`);
    if (s.cover) out.push(`${run.label} ${run.tour} step ${s.n}: the step covers ${s.cover} px\u00b2 of its target`);
    if (s.overBar) out.push(`${run.label} ${run.tour} step ${s.n}: the card covers the top bar`);
  }
  if (!run.ended) out.push(`${run.label} ${run.tour}: the tour did not end on Done`);
  return out;
}

async function extras(browser, args, axe, shotsDir) {
  const out = {};
  // Alt+2 and ] with a triage step shown, focus in the step.
  {
    const { context, page } = await session(browser, args, 'light', SIZES.desktop);
    await resetTours(page, 'light');
    await startFromHelpCenter(page, args, 'case-manager');
    let prev = '';
    let reached = false;
    for (let i = 0; i < 6; i += 1) {
      await waitStep(page, prev);
      const t = await page.locator('[data-tour-step] h2').textContent();
      if (t === 'Views of one case') {
        reached = true;
        break;
      }
      prev = t;
      await page.locator('[data-tour-step]').getByRole('button', { name: 'Next', exact: true }).click();
    }
    let alt2 = false;
    let bracket = null;
    if (reached) {
      await page.locator('[data-tour-step] h2').focus();
      await page.keyboard.press('Alt+2');
      await page.waitForTimeout(400);
      alt2 = await page.evaluate(() => /^Evidence/.test(document.querySelector('[role="tab"][data-state="active"]')?.textContent ?? ''));
      const pressed = () =>
        page.evaluate(() => {
          const toggle = document.querySelector('[data-testid="case-inspector-toggle"]');
          const nameOf = (d) => {
            const by = d.getAttribute('aria-labelledby');
            return (d.getAttribute('aria-label') || (by ? document.getElementById(by)?.textContent : '') || '').trim();
          };
          const sheet = Array.from(document.querySelectorAll('[role="dialog"]')).some((d) => nameOf(d) === 'Case facts');
          return `${toggle?.getAttribute('aria-pressed')}|${sheet}`;
        });
      const before = await pressed();
      await page.locator('[data-tour-step] h2').focus();
      await page.keyboard.press(']');
      await page.waitForTimeout(400);
      const after = await pressed();
      bracket = { before, after, changed: before !== after };
      await page.screenshot({ path: join(shotsDir, 'extra-triage-alt2-bracket.png') });
    }
    const stepStill = (await page.locator('[data-tour-step]').count()) > 0;
    out.triageKeys = { reached, alt2, bracket, stepStill };
    await context.close();
  }
  // Escape in the chat composer with a chat step shown: the step stays, the composer keeps its key.
  {
    const { context, page } = await session(browser, args, 'light', SIZES.desktop);
    await resetTours(page, 'light');
    await startFromHelpCenter(page, args, 'chat');
    await waitStep(page, '');
    const textarea = page.locator('[data-chat-dock] textarea').first();
    let stays = null;
    if (await textarea.count()) {
      await textarea.click();
      await textarea.fill('draft text');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      stays = (await page.locator('[data-tour-step]').count()) > 0;
    }
    out.chatEscape = { stepStaysAfterComposerEscape: stays };
    await context.close();
  }
  // Reduced motion: no transition or animation on the step and the ring.
  {
    const { context, page } = await session(browser, args, 'light', SIZES.desktop, { reducedMotion: 'reduce' });
    await resetTours(page, 'light');
    await startFromHelpCenter(page, args, 'console');
    await waitStep(page, '');
    await page.locator('[data-tour-step]').getByRole('button', { name: 'Next', exact: true }).click();
    await waitStep(page, 'Welcome to Agentic SOC');
    const motion = await page.evaluate(() => {
      const read = (el) => (el ? { t: getComputedStyle(el).transitionDuration, a: getComputedStyle(el).animationName } : null);
      return { step: read(document.querySelector('[data-tour-step]')), ring: read(document.querySelector('[data-tour-spotlight]')) };
    });
    out.reducedMotion = motion;
    await context.close();
  }
  // Forced colours: the Console and triage tours, axe in the step.
  out.forcedColours = [];
  for (const tour of ['console', 'case-manager']) {
    const { context, page } = await session(browser, args, 'light', SIZES.desktop, { forcedColors: 'active' });
    await resetTours(page, 'light');
    const runs = [];
    await walkTour(page, args, axe, 'forced-light-1440', tour, runs, shotsDir);
    out.forcedColours.push({ tour, steps: runs[0].steps.length, failures: failuresOf(runs[0]) });
    await context.close();
  }
  // Short viewports: the step stays inside the viewport.
  out.short = [];
  for (const viewport of [{ width: 320, height: 256 }, { width: 1280, height: 450 }]) {
    const { context, page } = await session(browser, args, 'light', viewport);
    await resetTours(page, 'light');
    await startFromHelpCenter(page, args, 'console');
    await waitStep(page, '');
    await page.locator('[data-tour-step]').getByRole('button', { name: 'Next', exact: true }).click();
    await waitStep(page, 'Welcome to Agentic SOC');
    const facts = await readStep(page);
    await page.screenshot({ path: join(shotsDir, `extra-short-${viewport.width}x${viewport.height}.png`) });
    out.short.push({ viewport, title: facts?.title, inView: facts?.inView });
    await context.close();
  }
  // The offer on Overview, reached with Alt+T; and none on Chat at 390.
  {
    const { context, page } = await session(browser, args, 'light', SIZES.desktop);
    await resetTours(page, 'light', 'console:3');
    await page.goto(fresh(args, '#/overview'), { waitUntil: 'domcontentloaded' });
    await dismissWelcome(page);
    const offer = page.getByTestId('tour-offer');
    let shown = false;
    try {
      await offer.waitFor({ timeout: 15_000 });
      shown = true;
    } catch {
      shown = false;
    }
    let altT = null;
    if (shown) {
      await page.keyboard.press('Alt+T');
      await page.waitForTimeout(300);
      altT = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-sonner-toaster]')));
      await page.screenshot({ path: join(shotsDir, 'extra-offer-overview.png') });
    }
    out.offerOverview = { shown, altT };
    await context.close();
  }
  {
    const { context, page } = await session(browser, args, 'light', SIZES.phone);
    await resetTours(page, 'light', 'console:3');
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    await dismissWelcome(page);
    await page.waitForTimeout(4_000);
    out.offerChatPhone = { shown: (await page.getByTestId('tour-offer').count()) > 0 };
    await page.screenshot({ path: join(shotsDir, 'extra-offer-chat-390.png') });
    await context.close();
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.url) throw new Error('Pass --url (or TOUR_MEASURE_URL): the Console served by vite preview.');
  mkdirSync(args.shots, { recursive: true });
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const axe = axeSource();
  const runs = [];
  try {
    for (const theme of args.themes) {
      for (const size of args.sizes) {
        const viewport = SIZES[size];
        for (const tour of args.tours) {
          const { context, page } = await session(browser, args, theme, viewport);
          await resetTours(page, theme);
          await walkTour(page, args, axe, `${theme}-${viewport.width}`, tour, runs, args.shots);
          await context.close();
        }
      }
    }
    const extra = args.extras ? await extras(browser, args, axe, args.shots) : null;
    const failures = runs.flatMap(failuresOf);
    if (extra) {
      if (extra.triageKeys && (!extra.triageKeys.reached || !extra.triageKeys.alt2 || !extra.triageKeys.bracket?.changed || !extra.triageKeys.stepStill)) failures.push(`triage keys: ${JSON.stringify(extra.triageKeys)}`);
      if (extra.chatEscape && extra.chatEscape.stepStaysAfterComposerEscape === false) failures.push('chat: Escape in the composer closed the tour');
      for (const f of extra.forcedColours) failures.push(...f.failures);
      for (const s of extra.short) if (!s.inView) failures.push(`short ${s.viewport.width}x${s.viewport.height}: the step is not inside the viewport`);
      if (!extra.offerOverview.shown) failures.push('offer: not shown on Overview');
      if (extra.offerChatPhone.shown) failures.push('offer: shown on Chat at 390');
      // The reduced-motion rule sets durations to a millionth of a second: nothing moves.
      const moving = (m) => m && (m.a !== 'none' || m.t.split(',').some((d) => parseFloat(d) >= 0.01));
      if (moving(extra.reducedMotion.step) || moving(extra.reducedMotion.ring)) failures.push(`reduced motion: ${JSON.stringify(extra.reducedMotion)}`);
    }
    const summary = {
      runs: runs.map((r) => ({ label: r.label, tour: r.tour, ended: r.ended, steps: r.steps.map((s) => (s.error ? { error: s.error } : { n: s.n, title: s.title, progress: s.progress, ring: s.ring.present ? s.ring.matched?.anchor ?? null : 'centred', ringOff: s.ring.matched ? Math.round(s.ring.matched.d * 10) / 10 : null, axeInTour: s.axe.inTour.length, axeElsewhere: s.axe.elsewhere.length, elsewhere: s.axe.elsewhere.slice(0, 5) })) })),
      extra,
      failures,
    };
    writeFileSync(args.out, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify({ runs: runs.length, steps: runs.reduce((n, r) => n + r.steps.length, 0), failures }, null, 2));
    process.exitCode = failures.length ? 1 : 0;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 2;
});
