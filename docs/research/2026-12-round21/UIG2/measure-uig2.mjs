#!/usr/bin/env node
/**
 * Measure the Round 21 UIG2 acceptance readings (UIG2 SPEC section 11.3) on a production build
 * served against a seeded Demo backend, modelled on the Round 19 `measure-smoothness.mjs`.
 *
 * Recipe (all addresses and the account come from the environment, never from this file):
 *
 *   cd webui && TLSOC_VERSION=<version> TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=<ISO date> npm run build:app
 *   BACKEND_URL=<backend> npx vite preview --port <port> --strictPort
 *   CONSOLE_URL=<console> CONSOLE_USER=<user> CONSOLE_PASSWORD=<password> \
 *     node docs/research/2026-12-round21/UIG2/measure-uig2.mjs --out <file.json> [--shots <dir>]
 *
 * against `DEMO_MODE=seeded ./scripts/run-demo.sh` (the seeded account is in that script). It
 * loads Playwright from its resolution path, else the package folder named by
 * `PLAYWRIGHT_MODULE`, and axe-core from `webui/node_modules`.
 *
 * Readings (each page loaded as a fresh document; ready is no `[data-loading-layout]`, no
 * `[aria-busy="true"]` inside `main` and a `main h1`, then one more second):
 *
 *   cls1440      first-load layout shift (without recent input) per page at 1440 x 900, light
 *   cls390       the same at 390 x 844 on Cases, Standup, Metrics, Cost and Team activity
 *   titleTop     the top of the page's `main h1` at 1440 and at 1920
 *   liveOff      the auto-refresh trigger on Logs and the Overview: its text's scroll width
 *                against its client width at 100% and with the root font size at 200%
 *   settings     per Settings section at 1440 and 1920: the right edges of the title row, the
 *                save note and the active column, and a form section's groups width
 *   logsTable    the Logs table region's scroll width against its client width at 1280, 1440
 *                and 1920, with the Fields sidebar shown and hidden
 *   phone        at 390 and 320: horizontal page scroll, the release badge's width, and on
 *                Cases, Standup, Metrics and Cost the visible KPI figures and the toggle
 *   axe          axe-core (WCAG 2.0 to 2.2 A and AA tags) per page, light and dark
 *   motion       with reduced motion, no running animation that moves a transform after a
 *                route change, per page, light and dark
 *
 * `--shots <dir>` writes screenshots (light and dark, 1440 and 390, device scale factor 2) of
 * the pages UIG2 changed.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');

/** The pages of SPEC 11.3, in its order. */
const PAGES = [
  ['hunts_reports', '#/hunts?tab=reports'],
  ['hunts_leads', '#/hunts?tab=leads'],
  ['hunts_schedule', '#/hunts?tab=schedule'],
  ['logs', '#/logs'],
  ['audit', '#/audit'],
  ['inbox', '#/inbox'],
  ['dashboards', '#/dashboards'],
  ['runbooks', '#/runbooks'],
  ['baseline', '#/baseline'],
  ['investigate', '#/investigate'],
  ['personas', '#/personas'],
  ['models', '#/models'],
  ['knowledge', '#/knowledge'],
  ['team', '#/team'],
  ['settings_data_scope', '#/settings?s=general'],
  ['settings_health', '#/settings?s=health'],
  ['settings_roles', '#/settings?s=roles'],
  ['cases', '#/cases'],
  ['standup', '#/standup'],
  ['metrics', '#/metrics'],
  ['cost', '#/cost'],
  ['chat', '#/chat'],
  ['overview', '#/overview'],
];
const PHONE_CLS = ['cases', 'standup', 'metrics', 'cost', 'team'];
const PHONE_STRIPS = ['cases', 'standup', 'metrics', 'cost'];
const SHOTS = [
  'hunts_reports', 'hunts_leads', 'hunts_schedule', 'logs', 'settings_data_scope', 'runbooks',
  'investigate', 'audit', 'inbox', 'models', 'personas', 'baseline', 'knowledge', 'settings_health',
  'cases', 'overview', 'chat',
];
const READY_TIMEOUT = 15_000;

function parseArgs(argv) {
  const out = {
    url: process.env.CONSOLE_URL || '',
    user: process.env.CONSOLE_USER || '',
    password: process.env.CONSOLE_PASSWORD || '',
    out: null,
    shots: null,
    only: null,
    skip: new Set(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--out') out.out = resolve(next());
    else if (arg === '--shots') out.shots = resolve(next());
    else if (arg === '--only') out.only = new Set(next().split(','));
    else if (arg === '--skip') out.skip = new Set(next().split(','));
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!out.url || !out.user || !out.password) {
    throw new Error('Set CONSOLE_URL, CONSOLE_USER and CONSOLE_PASSWORD in the environment.');
  }
  return out;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', process.env.PLAYWRIGHT_MODULE].filter(Boolean);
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

const want = (args, kind) => (!args.only || args.only.has(kind)) && !args.skip.has(kind);
const hashOf = (id) => PAGES.find(([p]) => p === id)[1];

/** Layout shifts, recorded from the first byte of every document. */
const PERF_INIT = () => {
  window.__uig2Shifts = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__uig2Shifts.push({ t: e.startTime, v: e.value });
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    /* no layout-shift support */
  }
};

async function setTheme(page, theme) {
  const status = await page.evaluate(async (t) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    const res = await fetch('/api/prefs/user', { method: 'PUT', credentials: 'include', headers, body: JSON.stringify({ theme_mode: t }) });
    return res.status;
  }, theme);
  if (status < 200 || status >= 300) throw new Error(`setting the ${theme} theme failed (HTTP ${status})`);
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
    await user.fill(args.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(args.password);
    await pass.press('Enter');
    await page.getByTestId('release-badge').waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  await dismissWelcome(page);
}

let fresh = 0;
/** A fresh document at `hash`, then ready (see the header). */
async function load(page, args, hash) {
  fresh += 1;
  await page.goto(`${args.url}/?m=${fresh}${hash}`, { waitUntil: 'domcontentloaded' });
  const ready = await page
    .waitForFunction(
      () =>
        !document.querySelector('[data-loading-layout]') &&
        !document.querySelector('main [aria-busy="true"]') &&
        Boolean(document.querySelector('main h1')),
      null,
      { timeout: READY_TIMEOUT, polling: 'raf' },
    )
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(1000);
  return ready;
}

const clsNow = (page) => page.evaluate(() => (window.__uig2Shifts || []).reduce((a, x) => a + x.v, 0));

async function newPage(browser, viewport, opts = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: opts.scale || 1, reducedMotion: opts.reducedMotion || 'no-preference' });
  await context.addInitScript(PERF_INIT);
  const page = await context.newPage();
  return { context, page };
}

async function measureCls(browser, args, ids, viewport) {
  const { context, page } = await newPage(browser, viewport);
  await signIn(page, args);
  await setTheme(page, 'light');
  const out = {};
  for (const id of ids) {
    const ready = await load(page, args, hashOf(id));
    out[id] = { ready, cls: Number((await clsNow(page)).toFixed(4)) };
  }
  await context.close();
  return out;
}

async function measureTitleTop(browser, args) {
  const out = {};
  for (const width of [1440, 1920]) {
    const { context, page } = await newPage(browser, { width, height: 900 });
    await signIn(page, args);
    await setTheme(page, 'light');
    out[width] = {};
    for (const [id, hash] of PAGES) {
      await load(page, args, hash);
      out[width][id] = await page.evaluate(() => {
        const h1 = document.querySelector('main h1');
        return h1 ? Math.round(h1.getBoundingClientRect().top * 10) / 10 : null;
      });
    }
    await context.close();
  }
  return out;
}

async function measureLiveOff(browser, args) {
  const { context, page } = await newPage(browser, { width: 1440, height: 900 });
  await signIn(page, args);
  await setTheme(page, 'light');
  const out = {};
  for (const id of ['logs', 'overview']) {
    out[id] = {};
    for (const zoom of ['100%', '200%']) {
      await load(page, args, hashOf(id));
      out[id][zoom] = await page.evaluate((z) => {
        document.documentElement.style.fontSize = z === '100%' ? '' : '200%';
        const trigger = Array.from(document.querySelectorAll('[role="combobox"]')).find((el) =>
          /auto-refresh/.test(el.getAttribute('aria-label') || ''),
        );
        if (!trigger) return { found: false };
        const text = trigger.querySelector('span') || trigger;
        const r = { found: true, label: trigger.textContent.trim(), name: trigger.getAttribute('aria-label') };
        r.clipped = text.scrollWidth > text.clientWidth + 0.5 || trigger.scrollWidth > trigger.clientWidth + 0.5;
        r.textScroll = text.scrollWidth;
        r.textClient = text.clientWidth;
        document.documentElement.style.fontSize = '';
        return r;
      }, zoom);
    }
  }
  await context.close();
  return out;
}

async function measureSettings(browser, args) {
  const out = {};
  for (const width of [1440, 1920]) {
    const { context, page } = await newPage(browser, { width, height: 1000 });
    await signIn(page, args);
    await setTheme(page, 'light');
    await load(page, args, '#/settings?s=general');
    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid^="settings-section-"]'))
        .map((el) => el.getAttribute('data-testid').slice('settings-section-'.length))
        .filter((id) => !['restricted', 'unavailable'].includes(id)),
    );
    out[width] = {};
    for (const id of ids) {
      await load(page, args, `#/settings?s=${id}`);
      out[width][id] = await page.evaluate(() => {
        const right = (el) => (el ? Math.round(el.getBoundingClientRect().right) : null);
        const column = document.querySelector('[data-testid="settings-active-section"]');
        const section = column?.querySelector('[data-settings-section]');
        const groups = section?.querySelector('[data-settings-groups]');
        const pad = column ? parseFloat(getComputedStyle(column).paddingRight) || 0 : 0;
        return {
          measure: section?.getAttribute('data-settings-section') ?? null,
          column: column ? right(column) - pad : null,
          titleRow: right(section?.querySelector('[data-settings-section-title]')),
          saveNote: right(document.querySelector('[data-testid="settings-save-note"]')),
          viewOnly: right(document.querySelector('[data-testid="settings-view-only"]')),
          groupsWidth: groups ? Math.round(groups.getBoundingClientRect().width) : null,
        };
      });
    }
    await context.close();
  }
  return out;
}

async function measureLogsTable(browser, args) {
  const out = {};
  for (const width of [1280, 1440, 1920]) {
    out[width] = {};
    for (const fields of ['shown', 'hidden']) {
      const { context, page } = await newPage(browser, { width, height: 900 });
      await context.addInitScript((choice) => {
        try {
          window.localStorage.setItem('soc.logs.fields', choice);
        } catch {
          /* storage off */
        }
      }, fields);
      await signIn(page, args);
      await setTheme(page, 'light');
      await load(page, args, '#/logs');
      await page.locator('[data-testid="logs-table"] tbody tr').first().waitFor({ timeout: 15_000 }).catch(() => {});
      out[width][fields] = await page.evaluate(() => {
        const table = document.querySelector('[data-testid="logs-table"]');
        const region = table?.parentElement;
        if (!table || !region) return { found: false };
        return {
          found: true,
          sidebar: (() => {
            const aside = document.querySelector('[data-testid="logs-sidebar"]');
            return Boolean(aside && aside.getBoundingClientRect().width > 0);
          })(),
          overflow: region.scrollWidth > region.clientWidth + 1,
          scroll: region.scrollWidth,
          client: region.clientWidth,
          pageScroll: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      await context.close();
    }
  }
  return out;
}

async function measurePhone(browser, args) {
  const out = {};
  for (const width of [390, 320]) {
    const { context, page } = await newPage(browser, { width, height: 844 });
    await signIn(page, args);
    await setTheme(page, 'light');
    out[width] = {};
    for (const [id, hash] of PAGES) {
      await load(page, args, hash);
      out[width][id] = await page.evaluate((strip) => {
        const r = { pageScroll: document.documentElement.scrollWidth > window.innerWidth };
        const badge = document.querySelector('[data-testid="release-badge"]');
        r.badge = badge ? Math.round(badge.getBoundingClientRect().width) : null;
        r.badgeText = badge ? badge.textContent.trim() : null;
        if (strip) {
          const grid = document.querySelector('main [data-kpi-strip-wrap] [id]') || document.querySelector('main [data-kpi-strip-wrap] > * > *');
          const tiles = grid ? Array.from(grid.children) : [];
          r.figures = tiles.filter((el) => el.getBoundingClientRect().height > 0).length;
          r.figuresAll = tiles.length;
          const more = document.querySelector('main [data-kpi-strip-more]');
          r.toggle = more ? more.textContent.trim() : null;
        }
        return r;
      }, PHONE_STRIPS.includes(id));
    }
    await context.close();
  }
  return out;
}

async function measureAxe(browser, args) {
  const source = axeSource();
  const out = {};
  for (const theme of ['light', 'dark']) {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 });
    await signIn(page, args);
    await setTheme(page, theme);
    out[theme] = {};
    for (const [id, hash] of PAGES) {
      await load(page, args, hash);
      await page.addScriptTag({ content: source });
      out[theme][id] = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.length, target: v.nodes[0]?.target?.join(' ') }));
      });
    }
    await context.close();
  }
  return out;
}

async function measureMotion(browser, args) {
  const out = {};
  for (const theme of ['light', 'dark']) {
    const { context, page } = await newPage(browser, { width: 1440, height: 900 }, { reducedMotion: 'reduce' });
    await signIn(page, args);
    await setTheme(page, theme);
    await load(page, args, '#/whats_new');
    out[theme] = {};
    for (const [id, hash] of PAGES) {
      await page.evaluate((h) => {
        window.location.hash = h.slice(1);
      }, hash);
      out[theme][id] = await page.evaluate(
        () =>
          new Promise((done) => {
            const moving = new Set();
            const start = performance.now();
            const tick = () => {
              for (const a of document.getAnimations()) {
                if (a.playState !== 'running') continue;
                const frames = a.effect?.getKeyframes?.() || [];
                if (frames.some((f) => f.transform && f.transform !== 'none')) moving.add(a.animationName || a.id || 'transform');
              }
              if (performance.now() - start > 300) done(Array.from(moving));
              else requestAnimationFrame(tick);
            };
            tick();
          }),
      );
      await page.waitForTimeout(400);
    }
    await context.close();
  }
  return out;
}

async function takeShots(browser, args) {
  mkdirSync(args.shots, { recursive: true });
  const taken = [];
  for (const theme of ['light', 'dark']) {
    for (const [label, viewport] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]]) {
      const { context, page } = await newPage(browser, viewport, { scale: 2 });
      await signIn(page, args);
      await setTheme(page, theme);
      for (const id of SHOTS) {
        await load(page, args, hashOf(id));
        const file = resolve(args.shots, `${id}-${theme}-${label}.png`);
        await page.screenshot({ path: file, fullPage: false });
        taken.push(file);
      }
      await context.close();
    }
  }
  return taken;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const report = { at: new Date().toISOString() };
  try {
    if (want(args, 'cls1440')) report.cls1440 = await measureCls(browser, args, PAGES.map(([id]) => id), { width: 1440, height: 900 });
    if (want(args, 'cls390')) report.cls390 = await measureCls(browser, args, PHONE_CLS, { width: 390, height: 844 });
    if (want(args, 'titleTop')) report.titleTop = await measureTitleTop(browser, args);
    if (want(args, 'liveOff')) report.liveOff = await measureLiveOff(browser, args);
    if (want(args, 'settings')) report.settings = await measureSettings(browser, args);
    if (want(args, 'logsTable')) report.logsTable = await measureLogsTable(browser, args);
    if (want(args, 'phone')) report.phone = await measurePhone(browser, args);
    if (want(args, 'axe')) report.axe = await measureAxe(browser, args);
    if (want(args, 'motion')) report.motion = await measureMotion(browser, args);
    if (args.shots && want(args, 'shots')) report.shots = (await takeShots(browser, args)).length;
  } finally {
    await browser.close();
  }
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (args.out) writeFileSync(args.out, text);
  else process.stdout.write(text);
}

main().catch((err) => {
  process.stderr.write(`${err.stack || err}\n`);
  process.exit(1);
});
