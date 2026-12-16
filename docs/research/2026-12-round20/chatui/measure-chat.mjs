#!/usr/bin/env node
/**
 * Measure the chat page (Round 20, package CHATUI; the CHATUI SPEC section 9.4).
 *
 * Target: a production build, never the Vite dev server. Recipe:
 *
 *   cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=2026-12-16T00:00:00Z npm run build:app
 *   BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
 *
 * against a seeded Demo backend (`DEMO_MODE=seeded ./scripts/run-demo.sh`). The sign-in
 * name and password are options (or the CHAT_MEASURE_USER and CHAT_MEASURE_PASSWORD
 * environment variables); this file holds no credential. It runs outside the build and the
 * npm dependency graph: Playwright from the script's resolution path, else
 * `PLAYWRIGHT_MODULE`, else `/opt/node-tools/node_modules/playwright`; axe-core from
 * `webui/node_modules`.
 *
 * Measures (part 1 runs M1, M2, M3, M6, M7 and M9; part 2 adds M4, M5, M8 and M10):
 *
 *   M1  CLS from navigation to ready plus one second, in four variants: (a) `#/chat` for a
 *       viewer with no history (the conversation list answered empty), (b) `#/chat` for a
 *       viewer with history (the newest conversation restores), also with the layout hint
 *       cleared, (c) a deep link to a message, (d) an Ask AI arrival from the Cases list.
 *       Each on a warm cache and on a cold cache with the network throttled (CDP, 1.6 Mbps
 *       down, 150 ms latency). The composer frame's box is sampled every animation frame
 *       (once the shell's route enter, a transform that shifts no layout, has come to
 *       rest): once visible it must not move before the first input (A8b). Budget CLS
 *       0.02.
 *   M2  Route header and route ready from a settled `#/whats_new` to `#/chat`. Budgets 100
 *       and 200 ms (medians of `--runs`).
 *   M3  Cold ready (`page.reload()` on `#/chat` to ready). Budget 450 ms; 400 ms is the
 *       target, reported.
 *   M6  Geometry at the SPEC's sizes: the document never scrolls; the layout matches 5.2
 *       (the hero from 652px of section height, 676px below a 45rem conversation); the
 *       column is centred in the section and at most 48rem; the start stack and the
 *       composer share the column's edges; the composer is at most 88px at rest, offline
 *       too, and the same height in the hero and docked; the hero composer's top is the
 *       same before and after the tiles land; the tablet's composer stays in view with a
 *       resizing keyboard; in a conversation the question bubble ends and the answer's
 *       prose starts on the column's edges; the step inspector's modality follows 5.7.
 *   M7  axe-core with colour contrast on the start (hero and docked), a settled answer,
 *       the offline line, the step inspector and the history Sheet, both themes. Budget 0.
 *   M9  Chunk sizes from the built `dist/` (the Vite manifest when there is one, else the
 *       chunks' own import statements). The Chat route as the SPEC's "today" column counts
 *       it: the `Chat` chunk plus the shared chat chunk (`useChatContext`, the modules the
 *       page shares with the Case Manager embed), budget 330,000 B; the whole static
 *       closure minus the entry's chunks is reported beside it. The blocks chunks
 *       `AnswerBlocks` and `BlockCard` (131,000 B); the entry (318,986 B).
 *
 * Ready on the chat page is: the conversation section is not `pending`, no restore loader
 * and no `[data-loading-layout]`, the dock's textarea is visible, and for a start screen
 * the tiles (or their error) have landed, for a conversation an answer is on screen.
 *
 * Options:
 *   --url <console>          default http://127.0.0.1:4173
 *   --user, --password       the sign-in (or CHAT_MEASURE_USER, CHAT_MEASURE_PASSWORD)
 *   --themes light,dark      themes to run (the viewer's theme preference is set by API)
 *   --runs 3                 runs per timing measure (the median is reported)
 *   --only M1,M2,M3,M6,M7,M9 the measures to run
 *   --dist <dir>             the build for M9 (default webui/dist)
 *   --no-throttle            M1 without the throttled cold-cache runs
 *   --label <text>           a label stored in the JSON
 *   --out <file>             where the JSON goes (default measure-chat-results.json here)
 *   --json                   print the JSON to stdout as well
 *
 * The script asks one question (a start tile) when the viewer has no conversation, so
 * (b), (c) and the conversation geometry have one to read; (d) asks one per run. At the end
 * it deletes every conversation the run created (those not listed when it started).
 * Exit code 1 when any budget fails, 2 on an error.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');

const BUDGETS = {
  M1: { cls: 0.02, composerMovesBeforeInput: 0 },
  M2: { routeHeader: 100, routeReady: 200 },
  M3: { coldReady: 450, target: 400 },
  M6: { composerRestPx: 88, edgePx: 1 },
  M7: { violations: 0 },
  M9: { chatRoute: 330_000, blocks: 131_000, entry: 318_986 },
};
const ALL = ['M1', 'M2', 'M3', 'M6', 'M7', 'M9'];
const READY_TIMEOUT = 15_000;
const THROTTLE = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:4173',
    user: process.env.CHAT_MEASURE_USER || '',
    password: process.env.CHAT_MEASURE_PASSWORD || '',
    themes: ['light', 'dark'],
    runs: 3,
    only: ALL,
    dist: resolve(REPO, 'webui/dist'),
    throttle: true,
    label: '',
    out: resolve(HERE, 'measure-chat-results.json'),
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    const list = (v) => v.split(',').map((t) => t.trim()).filter(Boolean);
    if (arg === '--url') out.url = next().replace(/\/+$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--password') out.password = next();
    else if (arg === '--themes') out.themes = list(next());
    else if (arg === '--runs') out.runs = Math.max(1, Number(next()) || 1);
    else if (arg === '--only') out.only = list(next()).map((m) => m.toUpperCase());
    else if (arg === '--dist') out.dist = resolve(next());
    else if (arg === '--no-throttle') out.throttle = false;
    else if (arg === '--label') out.label = next();
    else if (arg === '--out') out.out = resolve(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  for (const m of out.only) if (!ALL.includes(m)) throw new Error(`Unknown or part 2 measure: ${m}`);
  return out;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', process.env.PLAYWRIGHT_MODULE, '/opt/node-tools/node_modules/playwright'].filter(Boolean);
  for (const candidate of candidates) {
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

const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const round = (x, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

/* ------------------------------------------------------------------------------------ */
/* In-page instruments, installed before any page script runs.                           */
/* ------------------------------------------------------------------------------------ */

const INIT = `(() => {
  const s = { shifts: [], composer: [], inputs: [] };
  window.__chatPerf = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(type, () => s.inputs.push(performance.now()), { capture: true, passive: true });
  }
  const visible = (el) => {
    if (!el) return false;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  let last = null;
  const sample = () => {
    const el = document.querySelector('[data-testid="composer-frame"]');
    // The shell's route enter (a 4px rise on a transform, UIX) moves every page alike and
    // shifts no layout: the composer is sampled once the route surface is at rest.
    const route = el ? el.closest('[data-route-transition]') : null;
    const moving = route ? !/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/.test(getComputedStyle(route).transform) : false;
    if (visible(el) && !moving) {
      const r = el.getBoundingClientRect();
      const key = Math.round(r.left * 2) + ':' + Math.round(r.top * 2) + ':' + Math.round(r.height * 2);
      if (key !== last) {
        last = key;
        s.composer.push({ t: performance.now(), left: r.left, top: r.top, width: r.width, height: r.height });
      }
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  window.__chatReadyState = (want) => {
    const sec = document.querySelector('[data-chat-conversation]');
    if (!sec) return { ready: false, why: 'section' };
    const layout = sec.getAttribute('data-layout');
    if (layout === 'pending') return { ready: false, why: 'pending', layout };
    if (document.querySelector('[data-testid="restore-reveal"]')) return { ready: false, why: 'reveal', layout };
    if (document.querySelector('[data-loading-layout]')) return { ready: false, why: 'loader', layout };
    const ta = sec.querySelector('[data-chat-dock] textarea');
    if (!visible(ta)) return { ready: false, why: 'composer', layout };
    if (want === 'start') {
      if (layout !== 'hero' && layout !== 'docked') return { ready: false, why: 'layout', layout };
      const landed = sec.querySelector('[data-testid="starter-card"], [data-testid="starters-error"]');
      const waiting = sec.querySelector('[data-testid="starter-grid-reserve"], [data-testid="starter-skeletons"]');
      if (!landed || waiting) return { ready: false, why: 'tiles', layout };
    }
    if (want === 'conversation') {
      if (layout !== 'conversation') return { ready: false, why: 'layout', layout };
      if (!sec.querySelector('article')) return { ready: false, why: 'answer', layout };
    }
    if (want === 'arrival') {
      if (layout !== 'conversation') return { ready: false, why: 'layout', layout };
      if (!sec.querySelector('[data-message-id], article')) return { ready: false, why: 'question', layout };
    }
    return { ready: true, layout };
  };
  window.__chatHeaderShown = () => {
    const bar = document.querySelector('[data-testid="chat-thread-toolbar"]');
    if (!bar) return false;
    let o = 1;
    for (let el = bar; el; el = el.parentElement) o *= Number(getComputedStyle(el).opacity || 1);
    return o >= 0.5;
  };
})();`;

/* ------------------------------------------------------------------------------------ */
/* Session helpers.                                                                       */
/* ------------------------------------------------------------------------------------ */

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

async function setTheme(page, theme) {
  const res = await api(page, 'PUT', '/api/prefs/user', { theme_mode: theme });
  if (res.status < 200 || res.status >= 300) throw new Error(`setting the ${theme} theme failed (HTTP ${res.status})`);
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
  await page.goto(`${args.url}/#/whats_new`, { waitUntil: 'domcontentloaded' });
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
  await page.waitForTimeout(600);
  await dismissWelcome(page);
}

/** A signed-in context at a viewport, in a theme. */
async function session(browser, args, theme, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  await signIn(page, args);
  await setTheme(page, theme);
  return { context, page };
}

let freshCounter = 0;
const fresh = (args, hash) => {
  freshCounter += 1;
  return `${args.url}/?m=${freshCounter}${hash}`;
};

async function waitReady(page, want, since = null) {
  return page.evaluate(
    ({ want, timeout, since }) =>
      new Promise((done) => {
        const start = since ?? performance.now();
        const tick = () => {
          const now = performance.now();
          const s = window.__chatReadyState(want);
          if (s.ready) return done({ ready: true, at: now, ms: now - start, layout: s.layout });
          if (now - start > timeout) return done({ ready: false, at: now, ms: now - start, why: s.why, layout: s.layout });
          requestAnimationFrame(tick);
        };
        tick();
      }),
    { want, timeout: READY_TIMEOUT, since },
  );
}

/** The CLS and the composer's movement before the first input, up to `endAt`. */
async function stability(page, endAt) {
  return page.evaluate((endAt) => {
    const s = window.__chatPerf;
    const cls = s.shifts.filter((x) => x.t <= endAt).reduce((a, x) => a + x.v, 0);
    const firstInput = s.inputs.length ? Math.min(...s.inputs) : Infinity;
    const samples = s.composer.filter((x) => x.t <= Math.min(endAt, firstInput));
    let moves = 0;
    for (let i = 1; i < samples.length; i += 1) {
      const a = samples[i - 1];
      const b = samples[i];
      if (Math.abs(a.top - b.top) > 0.5 || Math.abs(a.left - b.left) > 0.5) moves += 1;
    }
    return { cls, composerMoves: moves, composerSamples: samples.length };
  }, endAt);
}

/** Answer the conversation list empty (a viewer with no history). */
async function routeEmptyList(page) {
  await page.route(/\/api\/chat\/conversations(\?[^/]*)?$/, (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversations: [], total: 0, limit: 60 }) });
  });
}

async function listConversations(page) {
  const res = await api(page, 'GET', '/api/chat/conversations?limit=60');
  return res.json?.conversations ?? [];
}

/** Make sure the viewer has one settled conversation with lookups; returns its ids. */
async function ensureConversation(page, args) {
  const before = await listConversations(page);
  if (before.length) {
    const detail = await api(page, 'GET', `/api/chat/conversations/${encodeURIComponent(before[0].id)}`);
    const messages = detail.json?.messages ?? [];
    const assistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (assistant) return { id: before[0].id, messageId: assistant.id, created: false };
  }
  await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
  await waitReady(page, 'start');
  await page.locator('[data-testid="starter-card"] button[data-starter]').first().click();
  await page.waitForFunction(() => {
    const art = document.querySelector('[data-chat-conversation] article');
    return !!art && art.getAttribute('aria-busy') !== 'true' && !!document.querySelector('[data-testid="meta-row"]');
  }, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
  const after = await listConversations(page);
  const made = after.find((row) => !before.some((b) => b.id === row.id)) ?? after[0];
  const detail = await api(page, 'GET', `/api/chat/conversations/${encodeURIComponent(made.id)}`);
  const assistant = [...(detail.json?.messages ?? [])].reverse().find((m) => m.role === 'assistant');
  return { id: made.id, messageId: assistant?.id ?? null, created: true };
}

/* ------------------------------------------------------------------------------------ */
/* M1: layout stability.                                                                 */
/* ------------------------------------------------------------------------------------ */

async function m1Variant(browser, args, theme, variant, conv, { throttled, hint }) {
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 });
  try {
    const cdp = await context.newCDPSession(page);
    if (variant === 'a') await routeEmptyList(page);
    // The layout hint as the variant wants it (layout only).
    await page.evaluate((hint) => {
      try {
        if (hint === null) localStorage.removeItem('soc.chat.start-hint');
        else localStorage.setItem('soc.chat.start-hint', hint);
      } catch {
        /* layout only */
      }
    }, hint);
    if (throttled) {
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', THROTTLE);
    }
    let ready;
    let since = 0;
    if (variant === 'd') {
      // An Ask AI chip on the Cases list: the arrival is an in-app navigation.
      await page.goto(fresh(args, '#/cases'), { waitUntil: 'domcontentloaded' });
      const chip = page.locator('main button[aria-label^="Ask AI about"]').first();
      await chip.waitFor({ state: 'attached', timeout: READY_TIMEOUT });
      since = await page.evaluate(() => performance.now());
      await chip.dispatchEvent('click');
      ready = await waitReady(page, 'arrival', since);
    } else {
      const hash = variant === 'c' ? `#/chat?conversationId=${encodeURIComponent(conv.id)}&messageId=${encodeURIComponent(conv.messageId)}` : '#/chat';
      await page.goto(fresh(args, hash), { waitUntil: 'domcontentloaded' });
      ready = await waitReady(page, variant === 'a' ? 'start' : 'conversation', 0);
    }
    await page.waitForTimeout(1000);
    const end = (ready.at ?? 0) + 1000;
    const stable = await stability(page, end);
    // The shifts before an in-app arrival belong to the page it left.
    if (variant === 'd') {
      const after = await page.evaluate(
        ({ since, end }) => window.__chatPerf.shifts.filter((x) => x.t >= since && x.t <= end).reduce((a, x) => a + x.v, 0),
        { since, end },
      );
      stable.cls = after;
    }
    return { ready: ready.ready, readyMs: round(ready.ms), layout: ready.layout, why: ready.why ?? null, cls: round(stable.cls, 4), composerMoves: stable.composerMoves, composerSamples: stable.composerSamples };
  } finally {
    await context.close();
  }
}

async function runM1(browser, args, theme, conv) {
  const out = {};
  const plan = [
    ['a', { hint: 'empty' }],
    ['b', { hint: 'history' }],
    ['b-no-hint', { hint: null }],
    ['c', { hint: 'history' }],
    ['d', { hint: 'history' }],
  ];
  for (const [name, opts] of plan) {
    const variant = name.startsWith('b') ? 'b' : name;
    out[`${name} warm`] = await m1Variant(browser, args, theme, variant, conv, { ...opts, throttled: false });
    if (args.throttle) out[`${name} cold throttled`] = await m1Variant(browser, args, theme, variant, conv, { ...opts, throttled: true });
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* M2 and M3: route and cold timing.                                                     */
/* ------------------------------------------------------------------------------------ */

async function runTiming(browser, args, theme) {
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 });
  try {
    const header = [];
    const ready = [];
    const cold = [];
    // One uncounted warm-up of each (the chunks compiled and cached once, as a reader who
    // has opened the Console before has them), as the Round 19 script's title pass does.
    for (let i = -1; i < args.runs; i += 1) {
      await page.goto(fresh(args, '#/whats_new'), { waitUntil: 'domcontentloaded' });
      await page.locator('main article, main section').first().waitFor({ timeout: READY_TIMEOUT });
      await page.waitForTimeout(600);
      const t = await page.evaluate(
        ({ timeout }) =>
          new Promise((done) => {
            const t0 = performance.now();
            window.__chatRouteStart = t0;
            location.hash = '#/chat';
            const tick = () => {
              const now = performance.now();
              if (window.__chatHeaderShown()) return done(now - t0);
              if (now - t0 > timeout) return done(null);
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
        { timeout: READY_TIMEOUT },
      );
      const start = await page.evaluate(() => window.__chatRouteStart);
      const r = await waitReady(page, 'any', start);
      if (i < 0) continue;
      header.push(t);
      ready.push(r.ready ? r.ms : null);
    }
    for (let i = -1; i < args.runs; i += 1) {
      await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
      await waitReady(page, 'any', 0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const r = await waitReady(page, 'any', 0);
      if (i >= 0) cold.push(r.ready ? r.ms : null);
    }
    return {
      M2: { routeHeader: round(median(header)), routeReady: round(median(ready)), runs: { header: header.map((x) => round(x)), ready: ready.map((x) => round(x)) } },
      M3: { coldReady: round(median(cold)), runs: cold.map((x) => round(x)) },
    };
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------------------------------ */
/* M6: geometry.                                                                          */
/* ------------------------------------------------------------------------------------ */

const SIZES = [
  { id: '1280x560', width: 1280, height: 560 },
  { id: '1280x600', width: 1280, height: 600 },
  { id: '1280x800 report split', width: 1280, height: 800, report: true },
  { id: '1366x657', width: 1366, height: 657 },
  { id: '1440x900', width: 1440, height: 900, offline: true },
  { id: '1536x864', width: 1536, height: 864 },
  { id: '1920x1080 strip full', width: 1920, height: 1080, strip: true },
  { id: '390x844', width: 390, height: 844 },
  { id: '768x1024 tablet', width: 768, height: 1024, tablet: true },
];

/** The start screen's geometry in the page. */
const START_GEOMETRY = () => {
  const sec = document.querySelector('[data-chat-conversation]');
  const frame = document.querySelector('[data-testid="composer-frame"]');
  const s = sec.getBoundingClientRect();
  const f = frame.getBoundingClientRect();
  const start = document.querySelector('[data-testid="chat-start-body"]') || document.querySelector('[data-testid="chat-start"]');
  const b = start ? start.getBoundingClientRect() : null;
  const doc = document.scrollingElement;
  return {
    layout: sec.getAttribute('data-layout'),
    section: { left: s.left, width: s.width, height: s.height },
    composer: { left: f.left, right: f.right, top: f.top, bottom: f.bottom, width: f.width, height: f.height },
    start: b ? { left: b.left, right: b.right, width: b.width } : null,
    docScrolls: doc.scrollHeight > window.innerHeight + 1 || doc.scrollWidth > window.innerWidth + 1,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
};

function expectLayout(section) {
  const fit = section.width < 720 ? 676 : 652;
  return section.width >= 560 && section.height >= fit ? 'hero' : 'docked';
}

async function m6Start(browser, args, theme, size) {
  const { context, page } = await session(browser, args, theme, { width: size.width, height: size.height });
  try {
    await routeEmptyList(page);
    if (size.strip) {
      await page.evaluate(() => {
        try {
          localStorage.setItem('soc.chat.railCollapsed', '1');
          localStorage.setItem('soc.chat.width', 'full');
        } catch {
          /* layout only */
        }
      });
    }
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    const ready = await waitReady(page, 'start', 0);
    await page.waitForTimeout(1200);
    const g = await page.evaluate(START_GEOMETRY);
    const firstTop = await page.evaluate(() => window.__chatPerf.composer[0]?.top ?? null);
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
    check('ready', ready.ready, ready.why ?? null);
    check('document does not scroll', !g.docScrolls, null);
    const want = expectLayout(g.section);
    check('layout matches 5.2', g.layout === want, `${g.layout} (expected ${want} at ${Math.round(g.section.width)}x${Math.round(g.section.height)})`);
    check('composer at most 88px at rest', g.composer.height <= BUDGETS.M6.composerRestPx + 0.5, round(g.composer.height));
    check('column at most 48rem', g.composer.width <= 768.5, round(g.composer.width));
    const centre = g.section.left + g.section.width / 2;
    const composerCentre = (g.composer.left + g.composer.right) / 2;
    // The dock reserves the scrollbar gutter on both edges, so the column stays centred.
    check('column centred in the section', Math.abs(centre - composerCentre) <= 1.5, round(composerCentre - centre));
    if (g.start) {
      check('start stack on the column\'s start edge', Math.abs(g.start.left - g.composer.left) <= 1, round(g.start.left - g.composer.left));
      check('start stack on the column\'s end edge', Math.abs(g.start.right - g.composer.right) <= 1, round(g.start.right - g.composer.right));
    }
    if (g.layout === 'hero') check('hero composer top unchanged as the tiles land', firstTop === null || Math.abs(firstTop - g.composer.top) <= 0.5, round((g.composer.top ?? 0) - (firstTop ?? 0)));
    const result = { geometry: g, checks };
    if (size.offline) {
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.waitForTimeout(300);
      const off = await page.evaluate(START_GEOMETRY);
      check('offline line shown', await page.locator('[data-testid="chat-offline-line"]').isVisible(), null);
      check('composer at most 88px offline', off.composer.height <= BUDGETS.M6.composerRestPx + 0.5, round(off.composer.height));
      check('document does not scroll offline', !off.docScrolls, null);
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
    if (size.report) {
      await page.getByTestId('chat-report-toggle').click().catch(() => {});
      await page.waitForTimeout(600);
      const split = await page.evaluate(START_GEOMETRY);
      check('document does not scroll with the report split', !split.docScrolls, null);
      const c = split.section.left + split.section.width / 2;
      check('column centred beside the report split', Math.abs(c - (split.composer.left + split.composer.right) / 2) <= 1.5, null);
      check('composer at most 88px with the report split', split.composer.height <= BUDGETS.M6.composerRestPx + 0.5, round(split.composer.height));
    }
    if (size.tablet) {
      await page.locator('[data-chat-dock] textarea').focus();
      await page.setViewportSize({ width: 768, height: 600 });
      await page.waitForTimeout(500);
      const kb = await page.evaluate(START_GEOMETRY);
      check('tablet composer in view with the keyboard', kb.composer.top >= 0 && kb.composer.bottom <= kb.viewport.height + 0.5, `${round(kb.composer.top)} to ${round(kb.composer.bottom)} of ${kb.viewport.height}`);
      check('tablet document does not scroll with the keyboard', !kb.docScrolls, null);
      check('tablet layout kept on a height change', kb.layout === g.layout, `${g.layout} to ${kb.layout}`);
    }
    return result;
  } finally {
    await context.close();
  }
}

/** One conversation's edges and the inspector's modality. */
async function m6Conversation(browser, args, theme, conv, size) {
  const { context, page } = await session(browser, args, theme, { width: size.width, height: size.height });
  try {
    if (size.strip) {
      await page.evaluate(() => {
        try {
          localStorage.setItem('soc.chat.railCollapsed', '1');
          localStorage.setItem('soc.chat.width', 'full');
        } catch {
          /* layout only */
        }
      });
    }
    await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    const ready = await waitReady(page, 'conversation', 0);
    await page.waitForTimeout(800);
    const g = await page.evaluate(() => {
      const sec = document.querySelector('[data-chat-conversation]');
      const frame = document.querySelector('[data-testid="composer-frame"]').getBoundingClientRect();
      const bubble = sec.querySelector('[data-message-id]:not(article)');
      const article = sec.querySelector('article');
      const prose = article ? article.querySelector('p') : null;
      const page = document.querySelector('[data-testid="workspace-chat-page"]').getBoundingClientRect();
      const s = sec.getBoundingClientRect();
      const doc = document.scrollingElement;
      return {
        composer: { left: frame.left, right: frame.right, height: frame.height },
        bubble: bubble ? { right: bubble.getBoundingClientRect().right } : null,
        prose: prose ? { left: prose.getBoundingClientRect().left } : null,
        frameWidth: page.width,
        railZone: s.left - page.left,
        docScrolls: doc.scrollHeight > window.innerHeight + 1 || doc.scrollWidth > window.innerWidth + 1,
        wideMax: getComputedStyle(sec).getPropertyValue('--chat-wide-max').trim(),
      };
    });
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
    check('ready', ready.ready, ready.why ?? null);
    check('document does not scroll', !g.docScrolls, null);
    check('composer at most 88px docked', g.composer.height <= BUDGETS.M6.composerRestPx + 0.5, round(g.composer.height));
    if (g.bubble) check('question bubble ends on the column\'s end edge', Math.abs(g.bubble.right - g.composer.right) <= 1, round(g.bubble.right - g.composer.right));
    if (g.prose) check('answer prose starts on the column\'s start edge', Math.abs(g.prose.left - g.composer.left) <= 1, round(g.prose.left - g.composer.left));
    // The inspector (5.7): beside when 640px stay uncovered, modal otherwise.
    const lookups = page.locator('[data-testid="meta-row"] button').filter({ hasText: /lookup/ }).last();
    let inspector = null;
    if (await lookups.count()) {
      await lookups.click();
      const inspect = page.locator('[data-testid="run-log-inspect"]').first();
      if (await inspect.count()) {
        await inspect.click();
        const sheet = page.locator('[data-testid="step-inspector"]');
        await sheet.waitFor({ timeout: 5000 });
        const modal = await sheet.getAttribute('data-sheet-modal');
        const beside = g.frameWidth - 560 - g.railZone >= 640;
        inspector = { modal, expectedModal: String(!beside), frameWidth: round(g.frameWidth), railZone: round(g.railZone) };
        check('inspector modality follows 5.7', modal === String(!beside), `${modal} (expected ${!beside})`);
        await page.keyboard.press('Escape');
      }
    }
    return { geometry: g, inspector, checks };
  } finally {
    await context.close();
  }
}

async function runM6(browser, args, theme, conv) {
  const out = { start: {}, conversation: {} };
  for (const size of SIZES) out.start[size.id] = await m6Start(browser, args, theme, size);
  // The same composer height in the hero and docked.
  const heights = Object.values(out.start).map((r) => r.geometry.composer.height);
  out.sameHeight = { ok: Math.max(...heights) - Math.min(...heights) <= 0.5, heights: heights.map((h) => round(h)) };
  if (conv) {
    for (const size of [SIZES[4], SIZES[6]]) out.conversation[size.id] = await m6Conversation(browser, args, theme, conv, size);
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* M7: axe with colour contrast.                                                          */
/* ------------------------------------------------------------------------------------ */

async function runAxe(page, source) {
  await page.addScriptTag({ content: source });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      examples: v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} :: ${(n.failureSummary || '').replace(/\s+/g, ' ').slice(0, 200)}`),
    }));
  });
}

async function runM7(browser, args, theme, conv) {
  const source = axeSource();
  const out = {};
  const state = async (name, viewport, prepare) => {
    const { context, page } = await session(browser, args, theme, viewport);
    try {
      const ok = await prepare(page);
      await page.waitForTimeout(400);
      out[name] = ok === false ? { measured: false } : { measured: true, violations: await runAxe(page, source) };
    } finally {
      await context.close();
    }
  };
  await state('start hero', { width: 1440, height: 900 }, async (page) => {
    await routeEmptyList(page);
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    return (await waitReady(page, 'start', 0)).ready;
  });
  await state('start docked phone', { width: 390, height: 844 }, async (page) => {
    await routeEmptyList(page);
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    return (await waitReady(page, 'start', 0)).ready;
  });
  await state('offline line', { width: 1440, height: 900 }, async (page) => {
    await routeEmptyList(page);
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'start', 0);
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    return page.locator('[data-testid="chat-offline-line"]').isVisible();
  });
  if (conv) {
    await state('settled answer', { width: 1440, height: 900 }, async (page) => {
      await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
      return (await waitReady(page, 'conversation', 0)).ready;
    });
    await state('step inspector', { width: 1440, height: 900 }, async (page) => {
      await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
      await waitReady(page, 'conversation', 0);
      const lookups = page.locator('[data-testid="meta-row"] button').filter({ hasText: /lookup/ }).last();
      if (!(await lookups.count())) return false;
      await lookups.click();
      const inspect = page.locator('[data-testid="run-log-inspect"]').first();
      if (!(await inspect.count())) return false;
      await inspect.click();
      await page.locator('[data-testid="step-inspector"]').waitFor({ timeout: 5000 });
      return true;
    });
    await state('history sheet phone', { width: 390, height: 844 }, async (page) => {
      await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
      await waitReady(page, 'conversation', 0);
      const open = page.getByRole('button', { name: /^History/ }).first();
      if (!(await open.count())) return false;
      await open.click();
      await page.getByRole('dialog').first().waitFor({ timeout: 5000 });
      return true;
    });
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* M9: chunk sizes.                                                                       */
/* ------------------------------------------------------------------------------------ */

function chunkGraph(dist) {
  const assets = join(dist, 'assets');
  const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
  const size = (f) => statSync(join(assets, f)).size;
  const manifestPath = join(dist, '.vite', 'manifest.json');
  const imports = new Map();
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const byFile = new Map(Object.values(manifest).map((m) => [m.file.replace(/^assets\//, ''), m]));
    for (const [file, m] of byFile) imports.set(file, (m.imports || []).map((k) => manifest[k]?.file.replace(/^assets\//, '')).filter(Boolean));
  } else {
    // The chunks' own static imports: `import ... from "./x.js"` and `import "./x.js"`.
    const re = /(?:import|export)\s*(?:[\w$*{}\s,]+from\s*)?["']\.\/([\w.-]+\.js)["']/g;
    for (const f of files) {
      const text = readFileSync(join(assets, f), 'utf8');
      imports.set(f, [...new Set([...text.matchAll(re)].map((m) => m[1]))]);
    }
  }
  const closure = (roots) => {
    const seen = new Set();
    const stack = [...roots];
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      for (const g of imports.get(f) || []) stack.push(g);
    }
    return seen;
  };
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entryFile = /<script[^>]+type="module"[^>]+src="\/?assets\/([^"]+\.js)"/.exec(html)?.[1];
  const preloads = [...html.matchAll(/rel="modulepreload"[^>]+href="\/?assets\/([^"]+\.js)"/g)].map((m) => m[1]);
  const entryClosure = closure([entryFile, ...preloads]);
  const pick = (prefix) => files.find((f) => f.startsWith(`${prefix}-`) && /^[\w]+-[\w-]{6,}\.js$/.test(f) && f.split('-')[0] === prefix);
  return { files, size, closure, entryFile, entryClosure, pick };
}

function runM9(dist) {
  if (!existsSync(join(dist, 'index.html'))) return { measured: false, reason: `no build at ${dist}` };
  const g = chunkGraph(dist);
  const chat = g.pick('Chat');
  const shared = g.pick('useChatContext');
  const chatClosure = [...g.closure([chat])].filter((f) => !g.entryClosure.has(f));
  const routeChunks = [chat, shared].filter(Boolean);
  const chatBytes = routeChunks.reduce((a, f) => a + g.size(f), 0);
  const blocks = ['AnswerBlocks', 'BlockCard'].map((p) => g.pick(p)).filter(Boolean);
  const blocksBytes = blocks.reduce((a, f) => a + g.size(f), 0);
  const entryBytes = g.size(g.entryFile);
  const promptbooks = chatClosure.filter((f) => /prompt/i.test(f)).map((f) => ({ file: f, bytes: g.size(f) }));
  return {
    measured: true,
    chatRoute: { bytes: chatBytes, chunks: routeChunks.map((f) => ({ file: f, bytes: g.size(f) })) },
    chatRouteClosure: {
      bytes: chatClosure.reduce((a, f) => a + g.size(f), 0),
      chunks: chatClosure.map((f) => ({ file: f, bytes: g.size(f) })).sort((a, b) => b.bytes - a.bytes),
    },
    promptbooks,
    blocks: { bytes: blocksBytes, chunks: blocks.map((f) => ({ file: f, bytes: g.size(f) })) },
    entry: { file: g.entryFile, bytes: entryBytes },
  };
}

/* ------------------------------------------------------------------------------------ */
/* Budgets and the run.                                                                   */
/* ------------------------------------------------------------------------------------ */

function collectFailures(report) {
  const failures = [];
  const fail = (measure, where, value, budget) => failures.push({ measure, where, value, budget });
  for (const [theme, m1] of Object.entries(report.M1 || {})) {
    for (const [variant, r] of Object.entries(m1)) {
      if (!r.ready) fail('M1', `${theme} ${variant}`, `not ready (${r.why})`, 'ready');
      if (r.cls > BUDGETS.M1.cls) fail('M1', `${theme} ${variant}`, r.cls, BUDGETS.M1.cls);
      if (r.composerMoves > 0) fail('M1', `${theme} ${variant}`, `composer moved ${r.composerMoves} times before input`, 0);
    }
  }
  for (const [theme, t] of Object.entries(report.timing || {})) {
    if (t.M2 && !(t.M2.routeHeader <= BUDGETS.M2.routeHeader)) fail('M2', `${theme} route header`, t.M2.routeHeader, BUDGETS.M2.routeHeader);
    if (t.M2 && !(t.M2.routeReady <= BUDGETS.M2.routeReady)) fail('M2', `${theme} route ready`, t.M2.routeReady, BUDGETS.M2.routeReady);
    if (t.M3 && !(t.M3.coldReady <= BUDGETS.M3.coldReady)) fail('M3', `${theme} cold ready`, t.M3.coldReady, BUDGETS.M3.coldReady);
  }
  for (const [theme, m6] of Object.entries(report.M6 || {})) {
    for (const group of ['start', 'conversation']) {
      for (const [size, r] of Object.entries(m6[group] || {})) {
        for (const c of r.checks) if (!c.ok) fail('M6', `${theme} ${group} ${size}: ${c.name}`, c.detail, 'exact');
      }
    }
    if (m6.sameHeight && !m6.sameHeight.ok) fail('M6', `${theme} composer height in every layout`, m6.sameHeight.heights.join(', '), 'one height');
  }
  for (const [theme, m7] of Object.entries(report.M7 || {})) {
    for (const [name, r] of Object.entries(m7)) {
      if (r.measured === false) fail('M7', `${theme} ${name}`, 'not measured', 'measured');
      else if (r.violations.length) fail('M7', `${theme} ${name}`, r.violations.map((v) => `${v.id} (${v.nodes})`).join(', '), 0);
    }
  }
  if (report.M9?.measured) {
    if (report.M9.chatRoute.bytes > BUDGETS.M9.chatRoute) fail('M9', 'chat route', report.M9.chatRoute.bytes, BUDGETS.M9.chatRoute);
    if (report.M9.blocks.bytes > BUDGETS.M9.blocks) fail('M9', 'blocks', report.M9.blocks.bytes, BUDGETS.M9.blocks);
    if (report.M9.entry.bytes > BUDGETS.M9.entry) fail('M9', 'entry', report.M9.entry.bytes, BUDGETS.M9.entry);
  } else if (report.M9) fail('M9', 'chunks', report.M9.reason, 'measured');
  return failures;
}

function summary(report) {
  const lines = [`measure-chat ${report.label || ''} at ${report.at}`.trim()];
  for (const [theme, m1] of Object.entries(report.M1 || {})) {
    for (const [variant, r] of Object.entries(m1)) lines.push(`M1 ${theme} ${variant}: CLS ${r.cls}, composer moves ${r.composerMoves}, ready ${r.readyMs} ms (${r.layout})`);
  }
  for (const [theme, t] of Object.entries(report.timing || {})) {
    if (t.M2) lines.push(`M2 ${theme}: route header ${t.M2.routeHeader} ms, route ready ${t.M2.routeReady} ms`);
    if (t.M3) lines.push(`M3 ${theme}: cold ready ${t.M3.coldReady} ms`);
  }
  for (const [theme, m6] of Object.entries(report.M6 || {})) {
    const all = [...Object.values(m6.start || {}), ...Object.values(m6.conversation || {})].flatMap((r) => r.checks);
    lines.push(`M6 ${theme}: ${all.filter((c) => c.ok).length} of ${all.length} checks pass; composer heights ${m6.sameHeight?.heights.join(', ')}`);
  }
  for (const [theme, m7] of Object.entries(report.M7 || {})) {
    lines.push(`M7 ${theme}: ${Object.entries(m7).map(([n, r]) => `${n} ${r.measured === false ? 'not measured' : r.violations.length}`).join('; ')}`);
  }
  if (report.M9?.measured) lines.push(`M9: chat route ${report.M9.chatRoute.bytes} B (closure ${report.M9.chatRouteClosure.bytes} B), blocks ${report.M9.blocks.bytes} B, entry ${report.M9.entry.bytes} B`);
  lines.push(report.failures.length ? `FAILURES (${report.failures.length}):` : 'All budgets pass.');
  for (const f of report.failures) lines.push(`  ${f.measure} ${f.where}: ${typeof f.value === 'object' ? JSON.stringify(f.value) : f.value} (budget ${f.budget})`);
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0] + '*/\n');
    return 0;
  }
  const report = {
    at: new Date().toISOString(),
    label: args.label,
    url: args.url,
    runs: args.runs,
    measures: args.only,
    throttle: args.throttle ? THROTTLE : null,
    machine: { cpus: os.cpus().length, loadavg: os.loadavg().map((x) => round(x, 2)) },
    budgets: BUDGETS,
    failures: [],
  };
  if (args.only.includes('M9')) report.M9 = runM9(args.dist);
  const browserMeasures = args.only.filter((m) => m !== 'M9');
  if (browserMeasures.length) {
    const { chromium } = loadPlaywright();
    const browser = await chromium.launch();
    let conv = null;
    let setup = null;
    let before = null;
    try {
      setup = await session(browser, args, args.themes[0] || 'light', { width: 1440, height: 900 });
      before = new Set((await listConversations(setup.page)).map((row) => row.id));
      conv = await ensureConversation(setup.page, args);
      for (const theme of args.themes) {
        if (args.only.includes('M1')) {
          process.stderr.write(`M1, ${theme}\n`);
          (report.M1 ||= {})[theme] = await runM1(browser, args, theme, conv);
        }
        if (args.only.includes('M2') || args.only.includes('M3')) {
          process.stderr.write(`M2 and M3, ${theme}\n`);
          (report.timing ||= {})[theme] = await runTiming(browser, args, theme);
        }
        if (args.only.includes('M6')) {
          process.stderr.write(`M6, ${theme}\n`);
          (report.M6 ||= {})[theme] = await runM6(browser, args, theme, conv);
        }
        if (args.only.includes('M7')) {
          process.stderr.write(`M7, ${theme}\n`);
          (report.M7 ||= {})[theme] = await runM7(browser, args, theme, conv);
        }
      }
    } finally {
      if (setup) {
        // Everything this run created (the setup question and each Ask AI arrival) goes.
        if (before) {
          const after = await listConversations(setup.page).catch(() => []);
          for (const row of after) {
            if (!before.has(row.id)) await api(setup.page, 'DELETE', `/api/chat/conversations/${encodeURIComponent(row.id)}`).catch(() => {});
          }
        }
        await setup.context.close();
      }
      await browser.close();
    }
  }
  report.machine.loadavgAfter = os.loadavg().map((x) => round(x, 2));
  report.failures = collectFailures(report);
  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${summary(report)}\n`);
  return report.failures.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`${err?.stack || err}\n`);
    process.exit(2);
  },
);
