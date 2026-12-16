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
 * Measures (part 1 ran M1, M2, M3, M6, M7 and M9; part 2 added M4, M5, M8 and M10 and the
 * answer's one-edge checks in M6):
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
 *   M4  INP-like: the longest Event Timing entry of each interaction (Send with Enter, open
 *       the run log, toggle Report, open a history row, open a follow-up, open the step
 *       inspector) in a restored conversation at 1440 x 900. Budget 120 ms each.
 *   M5  During a Demo answer whose NDJSON stream the page receives one event per 700 ms
 *       (a fetch wrapper installed before the page's scripts), asked in a new chat: the
 *       longest task and the total blocking time from Send until the turn settles. Budgets
 *       150 and 100 ms.
 *   M7  axe-core with colour contrast on the start (hero and docked), a settled answer,
 *       the offline line, the step inspector and the history Sheet, both themes, with every
 *       exchange laid out (a deferred one is audited as a reader meets it). Budget 0.
 *   M8  Reduced motion (`prefers-reduced-motion: reduce`): every element's computed
 *       transform in the chat page, sampled each frame for 400 ms after Send, after opening
 *       the run log and after a block resolves; no transform may animate (change more
 *       than once: a single change is a state drawn at once, such as a chevron turned on a
 *       toggle, and is listed as "switched"). Budget 0 moving transforms.
 *   M9  Chunk sizes from the built `dist/` (the Vite manifest when there is one, else the
 *       chunks' own import statements). The Chat route as the SPEC's "today" column counts
 *       it: the `Chat` chunk plus the shared chat chunk (`useChatContext`, the modules the
 *       page shares with the Case Manager embed), budget 330,000 B; the whole static
 *       closure minus the entry's chunks is reported beside it. The blocks chunks
 *       `AnswerBlocks` and `BlockCard` (131,000 B); the entry (318,986 B).
 *   M10 Placeholder equality: a restored conversation whose newest answer carries a chart,
 *       a table of 4 rows and one of 14, a KPI group, a case list and a Records by kind
 *       panel (the stored answer's blocks replaced in the page's own read of it), with the
 *       blocks chunks held back 2.5 s so the placeholders show; each fixed-geometry
 *       block's box when resolved (laid out in full, not at its content-visibility
 *       intrinsic size) must equal its placeholder's box. Budget 1 px at 1440 x 900; the
 *       phone run is reported, its case list being text-driven there.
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
 *   --only M1,...,M10        the measures to run (default all)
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
  M4: { inp: 120 },
  M5: { longestTask: 150, tbt: 100 },
  M7: { violations: 0 },
  M8: { movingTransforms: 0 },
  M9: { chatRoute: 330_000, blocks: 131_000, entry: 318_986 },
  M10: { px: 1 },
};
const ALL = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10'];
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
  for (const m of out.only) if (!ALL.includes(m)) throw new Error(`Unknown measure: ${m}`);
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
  const s = { shifts: [], composer: [], inputs: [], events: [], longtasks: [] };
  window.__chatPerf = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) s.events.push({ name: e.name, t: e.startTime, d: e.duration }); }).observe({ type: 'event', durationThreshold: 16, buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) s.longtasks.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch {}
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

/** A conversation holding the entity answer (the kind view and Kind cells); its id, or null. */
let entityConversation = null;
async function ensureEntityConversation(browser, args, theme) {
  if (entityConversation) return entityConversation;
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 });
  try {
    const before = await listConversations(page);
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'any', 0);
    const newChat = page.getByRole('button', { name: /^New chat/ }).first();
    if (await newChat.isVisible().catch(() => false)) await newChat.click().catch(() => {});
    await waitReady(page, 'start', 0);
    const ta = page.locator('[data-chat-dock] textarea');
    await ta.fill('Investigate all logs from 198.51.100.77');
    await ta.press('Enter');
    await waitSettled(page, 120_000);
    await page.waitForTimeout(800);
    const after = await listConversations(page);
    const made = after.find((row) => !before.some((b) => b.id === row.id));
    entityConversation = made ? made.id : null;
    return entityConversation;
  } catch {
    return null;
  } finally {
    await context.close();
  }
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
  // The navigation collapsed (64px): a frame of 1216, where the report opens as a split
  // beside the conversation (the rail yields to its strip), SPEC 9.4 M6 (review C3).
  { id: '1280x800 report split', width: 1280, height: 800, report: true, navCollapsed: true },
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
    if (size.navCollapsed) {
      await page.evaluate(() => {
        try {
          localStorage.setItem('soc.nav.collapsed', '1');
        } catch {
          /* layout only */
        }
      });
    }
    if (size.strip) {
      await page.evaluate(() => {
        try {
          localStorage.setItem('soc.chat.railCollapsed', '1');
          localStorage.setItem('soc.chat.laneWidth', 'full');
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
      // A failed click fails the check (it was swallowed before, review C3).
      let clicked = true;
      await page.getByTestId('chat-report-toggle').click({ timeout: 5000 }).catch(() => {
        clicked = false;
      });
      await page.waitForTimeout(600);
      const panel = await page.locator('[data-testid="workspace-chat-page"]').getAttribute('data-panel');
      check('report split open', clicked && panel === 'split', `${clicked ? 'clicked' : 'click failed'}, data-panel ${panel}`);
      const split = await page.evaluate(START_GEOMETRY);
      // The split takes its 369px (360 and the 9px handle) less what the rail yields (264 to 48).
      check('conversation narrowed by the split', split.section.width < g.section.width - 100, `${round(g.section.width)} to ${round(split.section.width)}`);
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
          localStorage.setItem('soc.chat.laneWidth', 'full');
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
      // The prose, not the (hidden) run log that precedes it in the DOM.
      const prose = article ? article.querySelector('[data-chat-markdown] p') : null;
      const page = document.querySelector('[data-testid="workspace-chat-page"]').getBoundingClientRect();
      const s = sec.getBoundingClientRect();
      const doc = document.scrollingElement;
      const arts = [...sec.querySelectorAll('article')];
      const last = arts[arts.length - 1] || null;
      const line = last ? last.querySelector('[data-testid="process-line"]') : null;
      const mark = line ? line.firstElementChild : null;
      const meta = last ? last.querySelector('[data-testid="meta-row"]') : null;
      const label = last ? last.querySelector('[data-testid="follow-ups-label"]') : null;
      // Every block of every answer (a figure, a bare note or a Brief), its own box.
      const blocks = [...sec.querySelectorAll('[data-testid="answer-blocks"] [data-block-type]')]
        .filter((el) => !el.parentElement.closest('[data-block-type]'))
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { type: el.getAttribute('data-block-type'), left: r.left, right: r.right, width: r.width };
        });
      return {
        composer: { left: frame.left, right: frame.right, height: frame.height },
        bubble: bubble ? { right: bubble.getBoundingClientRect().right } : null,
        prose: prose ? { left: prose.getBoundingClientRect().left } : null,
        mark: mark ? { left: mark.getBoundingClientRect().left } : null,
        meta: meta ? { left: meta.getBoundingClientRect().left, right: meta.getBoundingClientRect().right } : null,
        followUpsLabel: label ? { left: label.getBoundingClientRect().left } : null,
        blocks,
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
    // One edge (Round 20 D2, part 2): the mark, the action row and the follow-ups label
    // start on the column's start edge; a block that does not break out starts and ends
    // on the column's edges.
    if (g.mark) check('assistant mark on the column\'s start edge', Math.abs(g.mark.left - g.composer.left) <= 1, round(g.mark.left - g.composer.left));
    if (g.meta) check('action row on the column\'s edges', Math.abs(g.meta.left - g.composer.left) <= 1 && Math.abs(g.meta.right - g.composer.right) <= 1, `${round(g.meta.left - g.composer.left)}, ${round(g.meta.right - g.composer.right)}`);
    if (g.followUpsLabel) check('follow-ups label on the column\'s start edge', Math.abs(g.followUpsLabel.left - g.composer.left) <= 1, round(g.followUpsLabel.left - g.composer.left));
    const column = g.composer.right - g.composer.left;
    for (const [i, b] of g.blocks.entries()) {
      if (b.width > column + 1) continue;
      check(`block ${i + 1} (${b.type}) on the column's edges`, Math.abs(b.left - g.composer.left) <= 1 && Math.abs(b.right - g.composer.right) <= 1, `${round(b.left - g.composer.left)}, ${round(b.right - g.composer.right)}`);
    }
    // The inspector (5.7): beside when 640px stay uncovered, modal otherwise.
    const lookups = page.locator('button[data-testid="process-lead"]').last();
    let inspector = null;
    if (await lookups.count()) {
      await lookups.click();
      const inspect = page.locator('[data-testid="run-log-inspect"]:visible').first();
      if (await inspect.count()) {
        await inspect.click();
        const sheet = page.locator('[data-testid="step-inspector"]');
        await sheet.waitFor({ timeout: 5000 });
        const modal = await sheet.getAttribute('data-sheet-modal');
        const beside = g.frameWidth - 560 - g.railZone >= 640;
        inspector = { modal, expectedModal: String(!beside), frameWidth: round(g.frameWidth), railZone: round(g.railZone) };
        check('inspector modality follows 5.7', modal === String(!beside), `${modal} (expected ${!beside})`);
        if (modal === 'false') {
          // Review X1: beside the conversation, the sheet covers none of the column.
          await page.waitForTimeout(400);
          const cover = await page.evaluate(() => {
            const sheetLeft = document.querySelector('[data-testid="step-inspector"]').getBoundingClientRect().left;
            const sec = document.querySelector('[data-chat-conversation]');
            const right = (el) => (el ? el.getBoundingClientRect().right : null);
            const bubble = right(sec.querySelector('[data-message-id]:not(article)'));
            const prose = [...sec.querySelectorAll('article [data-chat-markdown]')].map((el) => el.getBoundingClientRect().right);
            const send = right(document.querySelector('[data-testid="composer-frame"]'));
            return { sheetLeft, bubble, prose: prose.length ? Math.max(...prose) : null, send };
          });
          const clear = [cover.bubble, cover.prose, cover.send].every((x) => x === null || x <= cover.sheetLeft + 0.5);
          check('inspector beside covers no part of the column', clear, `sheet ${round(cover.sheetLeft)}, bubble ${round(cover.bubble ?? 0)}, prose ${round(cover.prose ?? 0)}, composer ${round(cover.send ?? 0)}`);
        }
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
    for (const size of [SIZES[4], SIZES[6], SIZES[7]]) out.conversation[size.id] = await m6Conversation(browser, args, theme, conv, size);
    out.conversation['1440x900 fan-out table'] = await m6FanOut(browser, args, theme, conv);
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* Part 2 helpers: blocks injected into the page's own read of a stored answer.           */
/* ------------------------------------------------------------------------------------ */

const DAY = 86_400_000;
const DAYS7 = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 11, 9 + i)).toISOString());
const GOLDEN = JSON.parse(readFileSync(resolve(REPO, 'webui/src/soc/chat/blocks/__fixtures__/record-kind.golden.json'), 'utf8'));

/** The M10 answer: every fixed-geometry block kind the placeholders claim. */
function m10Blocks() {
  const table = (id, n) => ({
    id,
    type: 'table',
    title: `Hosts (${n})`,
    caption: 'Last 7 days',
    provenance: 'source',
    artifact_kind: 'table',
    allowed_views: ['table'],
    columns: [
      { key: 'h', label: 'Host', type: 'entity', untrusted: true },
      { key: 'n', label: 'Alerts', type: 'number', unit: 'count' },
      { key: 's', label: 'Severity', type: 'severity' },
    ],
    rows: Array.from({ length: n }, (_, i) => [`web-${String(i + 1).padStart(2, '0')}`, 40 - i, ['critical', 'high', 'medium', 'low'][i % 4]]),
  });
  return [
    {
      id: 'm10-chart',
      type: 'chart',
      kind: 'bar',
      stacked: true,
      title: 'Cases by severity per day',
      caption: 'Last 7 days',
      provenance: 'code',
      artifact_kind: 'series',
      allowed_views: ['bar', 'line', 'table'],
      unit: 'count',
      x: { kind: 'time', bucket: 'day', values: DAYS7 },
      series: ['critical', 'high', 'medium', 'low', 'info'].map((k, j) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), semantic: k, values: DAYS7.map((_, i) => (i + j) % 4) })),
    },
    table('m10-t4', 4),
    table('m10-t14', 14),
    {
      id: 'm10-kpis',
      type: 'kpi_group',
      title: 'Posture now',
      provenance: 'code',
      artifact_kind: 'kpis',
      allowed_views: ['kpi_group', 'table'],
      items: [
        { key: 'open', label: 'Open cases', value: 43, unit: 'count' },
        { key: 'new', label: 'New today', value: 12, unit: 'count' },
        { key: 'fp', label: 'False positive rate', value: 18.4, unit: 'percent' },
        { key: 'mttr', label: 'MTTR', value: 5_400_000, unit: 'ms' },
      ],
    },
    {
      id: 'm10-cases',
      type: 'case_list',
      title: 'Newest open cases',
      provenance: 'code',
      artifact_kind: 'case_list',
      allowed_views: ['case_list', 'table'],
      items: Array.from({ length: 5 }, (_, i) => ({
        case_id: `case-${1050 + i}`,
        title: `Case ${i + 1}`,
        severity: ['high', 'critical', 'medium', 'low', 'high'][i],
        status: 'investigating',
        risk: 40 + i * 9,
        created_at: new Date(Date.UTC(2026, 11, 15, 6 - i)).toISOString(),
      })),
    },
    {
      id: 'm10-kinds',
      type: 'chart',
      kind: 'bar',
      title: 'Records by kind',
      caption: 'Last 7 days',
      provenance: 'source',
      artifact_kind: 'categories',
      allowed_views: ['bar', 'table'],
      unit: 'count',
      x: { kind: 'category', label: 'Record kind', values: ['Alert', 'Event', 'Undeclared'] },
      series: [{ key: 'count', label: 'Records', values: [3, 8, 1] }],
    },
    {
      // A ranked list of ten (the bar list), cut from a longer list: its note shows.
      id: 'm10-barlist',
      type: 'chart',
      kind: 'hbar',
      title: 'Top users',
      caption: 'Last 24 hours',
      provenance: 'source',
      artifact_kind: 'categories',
      allowed_views: ['hbar', 'bar', 'table'],
      unit: 'count',
      truncated: true,
      total: 40,
      x: { kind: 'category', label: 'User', values: Array.from({ length: 10 }, (_, i) => `user-${i + 1}`) },
      series: [{ key: 'value', label: 'Count', values: Array.from({ length: 10 }, (_, i) => 30 - i * 2) }],
    },
    {
      // Twelve rows and two series: the drawn bar chart with its legend.
      id: 'm10-hbar',
      type: 'chart',
      kind: 'hbar',
      title: 'Alerts by rule',
      caption: 'Last 7 days',
      provenance: 'source',
      artifact_kind: 'categories',
      allowed_views: ['hbar', 'bar', 'table'],
      unit: 'count',
      x: { kind: 'category', label: 'Rule', values: Array.from({ length: 12 }, (_, i) => `rule-${i + 1}`) },
      series: [
        { key: 'open', label: 'Open', values: Array.from({ length: 12 }, (_, i) => 12 - i) },
        { key: 'closed', label: 'Closed', values: Array.from({ length: 12 }, (_, i) => i + 1) },
      ],
    },
  ];
}

/** Replace the newest stored answer's blocks in the page's own read of the conversation. */
async function injectBlocks(page, convId, blocks) {
  const re = new RegExp(`/api/chat/conversations/${convId.replace(/[^\w-]/g, '')}(\\?[^/]*)?$`);
  await page.route(re, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    const messages = body.messages || [];
    const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.response);
    if (last) last.response = { ...last.response, blocks };
    return route.fulfill({ response: res, json: body });
  });
}

/** Hold the blocks chunks back so the placeholders show. */
async function delayBlocksChunks(page, ms) {
  await page.route(/\/assets\/(AnswerBlocks|BlockCard)-[\w-]+\.js$/, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    return route.continue();
  });
}

/** The longest Event Timing entry since `since` (an INP-like reading of one interaction). */
async function longestEvent(page, since) {
  return page.evaluate((since) => {
    const xs = window.__chatPerf.events.filter((e) => e.t >= since);
    return xs.length ? Math.max(...xs.map((e) => e.d)) : null;
  }, since);
}

/** Wait until the newest answer settles. */
async function waitSettled(page, timeout = 90_000) {
  await page.waitForFunction(
    () => {
      const arts = document.querySelectorAll('[data-chat-conversation] article');
      const last = arts[arts.length - 1];
      return !!last && last.getAttribute('aria-busy') !== 'true' && !!last.querySelector('[data-testid="meta-row"], [role="note"]');
    },
    null,
    { timeout },
  );
}

/* ------------------------------------------------------------------------------------ */
/* M4: interaction latency.                                                                */
/* ------------------------------------------------------------------------------------ */

async function runM4(browser, args, theme, conv) {
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 });
  const out = {};
  const measure = async (name, act) => {
    const since = await page.evaluate(() => performance.now());
    let ok;
    try {
      ok = await act();
    } catch (err) {
      out[name] = { measured: false, why: String(err).split('\n')[0].slice(0, 160) };
      return;
    }
    await page.waitForTimeout(700);
    out[name] = ok === false ? { measured: false } : { measured: true, ms: round(await longestEvent(page, since)) };
  };
  try {
    await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'conversation', 0);
    await page.waitForTimeout(800);
    await measure('open the run log', async () => {
      const lead = page.locator('button[data-testid="process-lead"]').last();
      if (!(await lead.count())) return false;
      await lead.click();
      return true;
    });
    await measure('open the inspector', async () => {
      const inspect = page.locator('[data-testid="run-log-inspect"]:visible').first();
      if (!(await inspect.count())) return false;
      await inspect.click();
      await page.locator('[data-testid="step-inspector"]').waitFor({ timeout: 5000 });
      return true;
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await measure('toggle Report', async () => {
      const toggle = page.getByTestId('chat-report-toggle');
      if (!(await toggle.count())) return false;
      await toggle.click();
      return true;
    });
    await page.getByTestId('chat-report-toggle').click().catch(() => {});
    await page.waitForTimeout(400);
    await measure('Send (Enter)', async () => {
      const ta = page.locator('[data-chat-dock] textarea');
      await ta.fill('How many cases are open right now?');
      await ta.press('Enter');
      return true;
    });
    await waitSettled(page).catch(() => {});
    await page.waitForTimeout(600);
    await measure('open a follow-up', async () => {
      const row = page.locator('[data-answer-row="follow"]').first();
      if (!(await row.count())) return false;
      await row.click();
      return true;
    });
    await waitSettled(page).catch(() => {});
    await page.waitForTimeout(600);
    await measure('open a history row', async () => {
      const rows = page.locator('[data-testid="rail-row-title"]');
      const n = await rows.count();
      if (n < 2) return false;
      await rows.nth(1).click();
      return true;
    });
    await page.waitForTimeout(800);
  } finally {
    await context.close();
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* M5: main-thread work during a slowed answer.                                            */
/* ------------------------------------------------------------------------------------ */

/** One NDJSON event per `ms` from the chat stream (a fetch wrapper, before the page). */
const SLOW_STREAM = (ms) => `(() => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input && input.url;
    const res = await real(input, init);
    if (!url || !/\\/api\\/chat\\/stream/.test(url) || !res.body) return res;
    const reader = res.body.getReader();
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    let buf = '';
    let done = false;
    const body = new ReadableStream({
      async pull(controller) {
        while (true) {
          const nl = buf.indexOf('\\n');
          if (nl >= 0) {
            const line = buf.slice(0, nl + 1);
            buf = buf.slice(nl + 1);
            await new Promise((r) => setTimeout(r, ${ms}));
            controller.enqueue(enc.encode(line));
            return;
          }
          if (done) {
            if (buf) controller.enqueue(enc.encode(buf));
            buf = '';
            controller.close();
            return;
          }
          const chunk = await reader.read();
          if (chunk.done) done = true;
          else buf += dec.decode(chunk.value, { stream: true });
        }
      },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
})();`;

async function runM5(browser, args, theme, conv) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(INIT);
  await context.addInitScript(SLOW_STREAM(700));
  const page = await context.newPage();
  try {
    await signIn(page, args);
    await setTheme(page, theme);
    // A new chat: the answer's own cost, not the cost of a history the earlier measures
    // grew (the shared conversation gains a turn each run).
    await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'any', 0);
    const newChat = page.getByRole('button', { name: /^New chat/ }).first();
    if (await newChat.isVisible().catch(() => false)) await newChat.click().catch(() => {});
    await waitReady(page, 'start', 0);
    await page.waitForTimeout(1000);
    const since = await page.evaluate(() => performance.now());
    const ta = page.locator('[data-chat-dock] textarea');
    await ta.fill('Show cases by severity per day for the last 7 days');
    await ta.press('Enter');
    await waitSettled(page, 180_000);
    await page.waitForTimeout(1000);
    // Awaited here, so the context closes only after the reading (a returned promise
    // would let `finally` close the page under it).
    return await page.evaluate((since) => {
      const xs = window.__chatPerf.longtasks.filter((x) => x.t >= since);
      const longest = xs.length ? Math.max(...xs.map((x) => x.d)) : 0;
      const tbt = xs.reduce((a, x) => a + Math.max(0, x.d - 50), 0);
      return { measured: true, longestTask: Math.round(longest), tbt: Math.round(tbt), tasks: xs.length, windowMs: Math.round(performance.now() - since) };
    }, since);
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------------------------------ */
/* M8: reduced motion.                                                                     */
/* ------------------------------------------------------------------------------------ */

/**
 * Sample every chat element's transform each frame for `ms`; count those that MOVE: a
 * transform that changes more than once (an animation passes through in-between values).
 * A single change is a state switch drawn at once (a chevron turned on toggle), which
 * reduced motion allows; those are listed as `switched`, not counted.
 */
async function movingTransforms(page, ms = 400) {
  return page.evaluate(
    (ms) =>
      new Promise((done) => {
        const root = document.querySelector('[data-testid="workspace-chat-page"]') || document.body;
        const seen = new Map();
        const changes = new Map();
        const start = performance.now();
        const describe = (el) =>
          `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}.${String(el.getAttribute('class') || '').slice(0, 60)} in ${el.closest('[data-testid]')?.getAttribute('data-testid') || '?'}`;
        const tick = () => {
          for (const el of root.querySelectorAll('*')) {
            const t = getComputedStyle(el).transform;
            const prev = seen.get(el);
            if (prev !== undefined && prev !== t) changes.set(el, (changes.get(el) || 0) + 1);
            seen.set(el, t);
          }
          if (performance.now() - start < ms) requestAnimationFrame(tick);
          else {
            const moving = [...changes].filter(([, n]) => n > 1).map(([el]) => el);
            const switched = [...changes].filter(([, n]) => n === 1).map(([el]) => el);
            done({ moving: moving.length, examples: moving.slice(0, 3).map(describe), switched: switched.length, switchedExamples: switched.slice(0, 3).map(describe) });
          }
        };
        tick();
      }),
    ms,
  );
}

async function runM8(browser, args, theme, conv) {
  const out = {};
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 }, { reducedMotion: 'reduce' });
  try {
    await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'conversation', 0);
    await page.waitForTimeout(800);
    const lead = page.locator('button[data-testid="process-lead"]').last();
    if (await lead.count()) {
      await lead.click();
      out['after opening the run log'] = await movingTransforms(page);
      await lead.click();
    } else out['after opening the run log'] = { measured: false };
    const ta = page.locator('[data-chat-dock] textarea');
    await ta.fill('How many cases are open right now?');
    await ta.press('Enter');
    out['after Send'] = await movingTransforms(page);
    await waitSettled(page).catch(() => {});
  } finally {
    await context.close();
  }
  // A block resolving: the blocks chunks held back so the card replaces its placeholder.
  const second = await session(browser, args, theme, { width: 1440, height: 900 }, { reducedMotion: 'reduce' });
  try {
    await injectBlocks(second.page, conv.id, m10Blocks());
    await delayBlocksChunks(second.page, 1500);
    await second.page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    await second.page.locator('[data-testid="blocks-loading"]').first().waitFor({ timeout: 15_000 }).catch(() => {});
    await second.page.waitForFunction(() => !document.querySelector('[data-testid="blocks-loading"]') && !!document.querySelector('[data-testid="answer-blocks"]'), null, { timeout: 20_000 });
    out['after a block resolves'] = await movingTransforms(second.page);
  } catch (err) {
    out['after a block resolves'] = { measured: false, why: String(err).slice(0, 120) };
  } finally {
    await second.context.close();
  }
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* M10: placeholder equality.                                                              */
/* ------------------------------------------------------------------------------------ */

async function runM10(browser, args, theme, conv, viewport = { width: 1440, height: 900 }) {
  const { context, page } = await session(browser, args, theme, viewport);
  try {
    await injectBlocks(page, conv.id, m10Blocks());
    await delayBlocksChunks(page, 2500);
    await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    const loading = page.locator('[data-testid="blocks-loading"]').last();
    await loading.waitFor({ timeout: 20_000 });
    await page.waitForTimeout(300);
    const boxes = (sel) =>
      page.evaluate((sel) => {
        const arts = document.querySelectorAll('[data-chat-conversation] article');
        const art = arts[arts.length - 1];
        const top = art.getBoundingClientRect().top;
        return [...art.querySelectorAll(sel)]
          .filter((el) => !el.parentElement.closest('[data-block-type]'))
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { type: el.getAttribute('data-block-type'), top: r.top - top, height: r.height, width: r.width };
          });
      }, sel);
    // The placeholder's outer box (its wrapper carries the block's type and placement).
    const before = await boxes('[data-testid="blocks-loading"] [data-block-type]');
    await page.waitForFunction(() => {
      const arts = document.querySelectorAll('[data-chat-conversation] article');
      const art = arts[arts.length - 1];
      return !!art && !art.querySelector('[data-testid="blocks-loading"]') && !!art.querySelector('[data-testid="answer-blocks"]');
    }, null, { timeout: 20_000 });
    // A card off screen is laid out at its `contain-intrinsic-size` (content-visibility:
    // auto, Round 13) until it is first seen; its true box is what the placeholder claims.
    await page.addStyleTag({ content: '[data-testid="answer-blocks"] [data-block-type] { content-visibility: visible !important; }' });
    await page.waitForTimeout(400);
    const after = await boxes('[data-testid="answer-blocks"] [data-block-type]');
    // What each resolved card's box holds: its padding, its header and the body below it.
    const anatomy = await page.evaluate(() => {
      const arts = document.querySelectorAll('[data-chat-conversation] article');
      const art = arts[arts.length - 1];
      return [...art.querySelectorAll('[data-testid="answer-blocks"] figure')]
        .filter((el) => !el.parentElement.closest('figure'))
        .map((fig) => {
          const r = fig.getBoundingClientRect();
          const cs = getComputedStyle(fig);
          const cap = fig.querySelector('figcaption');
          const c = cap ? cap.getBoundingClientRect() : null;
          return {
            type: fig.getAttribute('data-block-type'),
            height: Math.round(r.height * 10) / 10,
            width: Math.round(r.width),
            padTop: parseFloat(cs.paddingTop),
            padBottom: parseFloat(cs.paddingBottom),
            header: c ? Math.round(c.height * 10) / 10 : null,
            headerGap: c ? parseFloat(getComputedStyle(cap).marginBottom) : null,
            body: c ? Math.round((r.bottom - parseFloat(cs.paddingBottom) - c.bottom - parseFloat(getComputedStyle(cap).marginBottom)) * 10) / 10 : null,
          };
        });
    });
    const ids = ['chart', 'table of 4', 'table of 14', 'KPI group', 'case list', 'Records by kind', 'bar list (cut)', 'bar chart of 12'];
    const pairs = ids.map((id, i) => {
      const a = before[i];
      const b = after[i];
      if (!a || !b) return { id, measured: false };
      return { id, measured: true, placeholder: { top: round(a.top), height: round(a.height) }, resolved: { top: round(b.top), height: round(b.height) }, dHeight: round(b.height - a.height), dTop: round(b.top - a.top) };
    });
    return { viewport, placeholders: before.length, resolved: after.length, pairs, anatomy };
  } finally {
    await context.close();
  }
}

/** R15: a 12-column fan-out event table at 1440 x 900 wraps its last text column, then scrolls in its panel. */
async function m6FanOut(browser, args, theme, conv) {
  const { context, page } = await session(browser, args, theme, { width: 1440, height: 900 });
  try {
    // R15 asks for a 12-column table; the golden rows leave three columns blank (the
    // table hides an all-blank column), so the copy fills them with plausible values.
    const FILL = { matched_as: 'source.ip', user: 'svc-backup', host: 'srv-web03', rule: 'Inbound connection' };
    const wide = JSON.parse(JSON.stringify(GOLDEN.entity_table)).map((b) => {
      if (b.type !== 'table') return b;
      b.rows = b.rows.map((row) => row.map((cell, i) => (cell === null || cell === '' ? FILL[b.columns[i].key] ?? '-' : cell)));
      return b;
    });
    await injectBlocks(page, conv.id, wide);
    await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
    await waitReady(page, 'conversation', 0);
    await page.locator('[data-testid="answer-blocks"] table').last().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    const g = await page.evaluate(() => {
      const tables = document.querySelectorAll('[data-testid="answer-blocks"] table');
      const table = tables[tables.length - 1];
      let scroller = table.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
      // The slack column: at least 8.5rem (review X2 dropped its w-full).
      const slack = table.querySelector('td.min-w-\\[8\\.5rem\\]');
      const doc = document.scrollingElement;
      return {
        columns: table.querySelectorAll('thead th').length,
        slackWidth: slack ? slack.getBoundingClientRect().width : null,
        slackClamped: slack ? !!slack.querySelector('.line-clamp-2') : false,
        scrollsInPanel: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false,
        docScrolls: doc.scrollWidth > window.innerWidth + 1,
      };
    });
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
    check('fan-out table has its 12 columns', g.columns >= 12, g.columns);
    check('last text column wraps at 8.5rem or more', g.slackClamped && (g.slackWidth ?? 0) >= 135, round(g.slackWidth));
    check('table scrolls inside its panel', g.scrollsInPanel, null);
    check('document does not scroll sideways', !g.docScrolls, null);
    return { geometry: g, checks };
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------------------------------ */
/* M7: axe with colour contrast.                                                          */
/* ------------------------------------------------------------------------------------ */

async function runAxe(page, source) {
  // An older exchange and its cards skip layout (`content-visibility: auto`) until they are
  // scrolled near; axe reads the boxes of a skipped subtree as they are not drawn (targets
  // overlapping, chips a few pixels apart), so the audit lays them out first, as a reader
  // scrolling up meets them.
  await page.addStyleTag({ content: '[data-exchange], [data-block-type] { content-visibility: visible !important; }' });
  await page.waitForTimeout(200);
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
      const lookups = page.locator('button[data-testid="process-lead"]').last();
      if (!(await lookups.count())) return false;
      await lookups.click();
      const inspect = page.locator('[data-testid="run-log-inspect"]:visible').first();
      if (!(await inspect.count())) return false;
      await inspect.click();
      await page.locator('[data-testid="step-inspector"]').waitFor({ timeout: 5000 });
      return true;
    });
    // Review C4: the rest of 6.14's states. An entity answer (the kind view, the Kind cells
    // and, on a phone, the event list), the report split and overlay, the inspector beside
    // the conversation, the prompt library and a running turn.
    const entity = await ensureEntityConversation(browser, args, theme);
    if (entity) {
      await state('entity answer', { width: 1440, height: 900 }, async (page) => {
        await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(entity)}`), { waitUntil: 'domcontentloaded' });
        await waitReady(page, 'conversation', 0);
        return (await page.locator('[data-record-kind]').count()) > 0;
      });
      await state('entity answer phone (event list)', { width: 390, height: 844 }, async (page) => {
        await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(entity)}`), { waitUntil: 'domcontentloaded' });
        await waitReady(page, 'conversation', 0);
        return (await page.locator('[data-testid="event-list"]').count()) > 0;
      });
      await state('inspector beside', { width: 1920, height: 1080 }, async (page) => {
        await page.evaluate(() => {
          try {
            localStorage.setItem('soc.nav.collapsed', '1');
          } catch {
            /* layout only */
          }
        });
        await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(entity)}`), { waitUntil: 'domcontentloaded' });
        await waitReady(page, 'conversation', 0);
        await page.locator('button[data-testid="process-lead"]').last().click();
        await page.locator('[data-testid="run-log-inspect"]:visible').first().click();
        await page.locator('[data-testid="step-inspector"][data-sheet-modal="false"]').waitFor({ timeout: 5000 });
        return true;
      });
    }
    for (const [name, viewport, collapse] of [
      ['report split', { width: 1440, height: 900 }, true],
      ['report overlay', { width: 1280, height: 800 }, false],
    ]) {
      await state(name, viewport, async (page) => {
        if (collapse) {
          await page.evaluate(() => {
            try {
              localStorage.setItem('soc.nav.collapsed', '1');
            } catch {
              /* layout only */
            }
          });
        }
        await page.goto(fresh(args, `#/chat?conversationId=${encodeURIComponent(conv.id)}`), { waitUntil: 'domcontentloaded' });
        await waitReady(page, 'conversation', 0);
        await page.getByTestId('chat-report-toggle').click();
        await page.locator('[data-testid="report-panel"]').waitFor({ timeout: 5000 });
        const panel = await page.locator('[data-testid="workspace-chat-page"]').getAttribute('data-panel');
        return panel === (collapse ? 'split' : 'overlay');
      });
    }
    await state('prompt library', { width: 1440, height: 900 }, async (page) => {
      await routeEmptyList(page);
      await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
      await waitReady(page, 'start', 0);
      await page.getByRole('button', { name: 'All prompts' }).first().click();
      await page.locator('[data-testid="prompt-library-list"]').waitFor({ timeout: 5000 });
      return true;
    });
    await state('running turn', { width: 1440, height: 900 }, async (page) => {
      await page.context().addInitScript(SLOW_STREAM(700));
      await page.goto(fresh(args, '#/chat'), { waitUntil: 'domcontentloaded' });
      await waitReady(page, 'any', 0);
      const newChat = page.getByRole('button', { name: /^New chat/ }).first();
      if (await newChat.isVisible().catch(() => false)) await newChat.click().catch(() => {});
      await waitReady(page, 'start', 0);
      const ta = page.locator('[data-chat-dock] textarea');
      await ta.fill('Investigate all logs from 198.51.100.77');
      await ta.press('Enter');
      await page.locator('[data-turn-status="running"]').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(2500);
      return (await page.locator('[data-turn-status="running"]').count()) > 0;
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
  for (const [theme, m4] of Object.entries(report.M4 || {})) {
    for (const [name, r] of Object.entries(m4)) if (r.measured && r.ms !== null && r.ms > BUDGETS.M4.inp) fail('M4', `${theme} ${name}`, r.ms, BUDGETS.M4.inp);
  }
  for (const [theme, r] of Object.entries(report.M5 || {})) {
    if (r.longestTask > BUDGETS.M5.longestTask) fail('M5', `${theme} longest task`, r.longestTask, BUDGETS.M5.longestTask);
    if (r.tbt > BUDGETS.M5.tbt) fail('M5', `${theme} total blocking time`, r.tbt, BUDGETS.M5.tbt);
  }
  for (const [theme, m8] of Object.entries(report.M8 || {})) {
    for (const [name, r] of Object.entries(m8)) if (r.measured !== false && r.moving > BUDGETS.M8.movingTransforms) fail('M8', `${theme} ${name}`, `${r.moving} moving: ${r.examples.join(' | ')}`, 0);
  }
  for (const [theme, m10] of Object.entries(report.M10 || {})) {
    for (const [where, run] of Object.entries(m10)) {
      // On a phone a case list's rows wrap with their text (outside the claim), and the
      // blocks after it move with it: the phone run checks each other block's height.
      const phone = where === 'phone';
      for (const p of run.pairs) {
        if (phone && p.id === 'case list') continue;
        if (!p.measured) fail('M10', `${theme} ${where} ${p.id}`, 'not measured', 'measured');
        else if (Math.abs(p.dHeight) > BUDGETS.M10.px || (!phone && Math.abs(p.dTop) > BUDGETS.M10.px)) fail('M10', `${theme} ${where} ${p.id}`, `height ${p.dHeight}, top ${p.dTop}`, `${BUDGETS.M10.px} px`);
      }
    }
  }
  for (const e of report.errors || []) fail(e.measure, `${e.theme} error`, e.error, 'measured');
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
  for (const [theme, m4] of Object.entries(report.M4 || {})) {
    lines.push(`M4 ${theme}: ${Object.entries(m4).map(([n, r]) => `${n} ${r.measured ? `${r.ms} ms` : 'not measured'}`).join('; ')}`);
  }
  for (const [theme, r] of Object.entries(report.M5 || {})) lines.push(`M5 ${theme}: longest task ${r.longestTask} ms, TBT ${r.tbt} ms over ${r.windowMs} ms (${r.tasks} long tasks)`);
  for (const [theme, m8] of Object.entries(report.M8 || {})) {
    lines.push(`M8 ${theme}: ${Object.entries(m8).map(([n, r]) => `${n} ${r.measured === false ? 'not measured' : `${r.moving} moving`}`).join('; ')}`);
  }
  for (const [theme, m10] of Object.entries(report.M10 || {})) {
    for (const [where, run] of Object.entries(m10)) {
      lines.push(`M10 ${theme} ${where}: ${run.pairs.map((p) => (p.measured ? `${p.id} ${p.dHeight >= 0 ? '+' : ''}${p.dHeight}/${p.dTop >= 0 ? '+' : ''}${p.dTop}` : `${p.id} n/a`)).join('; ')}`);
    }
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
    errors: [],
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
      // One measure's error is recorded (and fails the gate) without losing the others;
      // the JSON is written after every step, so a crash keeps what was measured.
      const step = async (measure, theme, label, fn) => {
        process.stderr.write(`${label}, ${theme}\n`);
        try {
          await fn();
        } catch (err) {
          report.errors.push({ measure, theme, error: String(err?.message || err).split('\n')[0] });
        }
        writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
      };
      for (const theme of args.themes) {
        if (args.only.includes('M1')) await step('M1', theme, 'M1', async () => ((report.M1 ||= {})[theme] = await runM1(browser, args, theme, conv)));
        if (args.only.includes('M2') || args.only.includes('M3')) await step('M2', theme, 'M2 and M3', async () => ((report.timing ||= {})[theme] = await runTiming(browser, args, theme)));
        if (args.only.includes('M6')) await step('M6', theme, 'M6', async () => ((report.M6 ||= {})[theme] = await runM6(browser, args, theme, conv)));
        if (args.only.includes('M7')) await step('M7', theme, 'M7', async () => ((report.M7 ||= {})[theme] = await runM7(browser, args, theme, conv)));
        if (args.only.includes('M10')) {
          await step('M10', theme, 'M10', async () => {
            (report.M10 ||= {})[theme] = { desktop: await runM10(browser, args, theme, conv), phone: await runM10(browser, args, theme, conv, { width: 390, height: 844 }) };
          });
        }
        if (args.only.includes('M8')) await step('M8', theme, 'M8', async () => ((report.M8 ||= {})[theme] = await runM8(browser, args, theme, conv)));
        if (args.only.includes('M4')) await step('M4', theme, 'M4', async () => ((report.M4 ||= {})[theme] = await runM4(browser, args, theme, conv)));
        if (args.only.includes('M5')) await step('M5', theme, 'M5', async () => ((report.M5 ||= {})[theme] = await runM5(browser, args, theme, conv)));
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
