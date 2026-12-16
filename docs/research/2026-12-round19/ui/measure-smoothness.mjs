#!/usr/bin/env node
/**
 * Measure how smooth the Console is (Round 19, package UIX; the UIX SPEC section 7.3).
 *
 * Target: a production build, never the Vite dev server. Recipe:
 *
 *   cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=2026-12-12T00:00:00Z npm run build:app
 *   BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
 *
 * against a seeded Demo backend (`DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in
 * Admin / Admin@123). It runs outside the build and the npm dependency graph. It loads
 * Playwright from the script's resolution path, else `PLAYWRIGHT_MODULE`, else
 * `/opt/node-tools/node_modules/playwright`, and axe-core from `webui/node_modules`.
 *
 * For every page (the 33 routes of the Round 19 sweep and the Round 20 Hunts page) it
 * records, as medians of `--runs`:
 *
 *   cold ready     `page.reload()` to the moment the page is ready (below)
 *   route header   from a settled `#/whats_new` (`#/memory` for What's new itself), the
 *                  time from `location.hash = '#/<id>'`
 *                  until an `h1` with the page's title exists and the product of its
 *                  ancestors' computed opacity is at least 0.5
 *   route ready    the same start, until the page is ready
 *   CLS            layout-shift values (without recent input) from navigation to ready
 *                  plus one second, on the cold load
 *   longest task   the longest task, and total blocking time (the sum of duration - 50),
 *                  from navigation to ready plus one second, on the cold load
 *   INP            the worst interaction (event entries grouped by interactionId, the
 *                  longest event of each) during the listed interactions (Cases, Case
 *                  Manager, Logs, Audit, and the Hunts page's Leads table: Space on ten
 *                  rows, then the grading key 1); a missing selector reports "not measured"
 *
 * Ready (UIX critique CR-13) is all three of: no `[data-loading-layout]` element in the
 * DOM (visible or not, so a delayed invisible loader still counts as loading), no
 * `[aria-busy="true"]` inside `main`, and the page's ready selector matches (a map
 * below; by default `main table tbody tr, main [data-empty-state], main [role="list"] > li`).
 * The JSON records which signal was last to be satisfied. Ten seconds without ready
 * is "not ready" and fails that page.
 *
 * Options:
 *   --url <console>          default http://127.0.0.1:15571
 *   --user, --password       default Admin / Admin@123
 *   --themes light,dark      themes to run (the viewer's theme preference is set by API)
 *   --runs 5                 runs per measure (the median is reported)
 *   --cpu 1                  CPU throttle through CDP (4 is an informative run, no budget)
 *   --pages <ids>            limit the pages (ids from PAGES below)
 *   --scale                  answer the case list and the audit list from a deterministic
 *                            generator (seed 19, 2,000 cases, 500 audit rows per page)
 *                            through `page.route`; every other request passes through
 *   --axe                    axe-core on every page and the overlays below, both themes
 *   --reduced-motion         a context with `reducedMotion: 'reduce'`: after each route
 *                            change and on opening the Audit inspector, the rule sheet and
 *                            the command palette, the computed transform of the route
 *                            wrapper, the opened sheet and the palette is sampled every
 *                            animation frame for 300 ms and must not change between two
 *                            samples (identity throughout, or a static centring translate
 *                            such as a dialog's `-50%` offset, which is not motion), and no
 *                            running CSS animation may animate `transform`
 *   --no-timing              skip the timing measures (axe or reduced motion only)
 *   --label <text>           a label stored in the JSON (for example "before")
 *   --out <file>             where the JSON goes (default measure-results.json beside this file)
 *   --markdown <file>        also write the result tables as Markdown to this file
 *   --json                   print the JSON to stdout as well
 *   --report <a.json,b.json> no browser: merge earlier results (a later file's pages,
 *                            overlays and surfaces replace an earlier file's), recompute
 *                            the budget failures and write the JSON and the tables
 *
 * Exit code 1 only when a budget of a UIX page fails (Demo or scale column) or a UIX page
 * is not ready. The "every page" budgets are reported and never set the exit code.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');

/**
 * The 33 routes of the sweep and, since Round 20, the Hunts page (HUNT SPEC 6.6): [id, hash,
 * owner]. `UIX` pages carry the UIX budgets.
 */
const PAGES = [
  ['overview', '#/overview', 'UIX'],
  ['dashboards', '#/dashboards', 'UIX'],
  ['standup', '#/standup', 'UIX'],
  ['cases', '#/cases', 'UIX'],
  ['case_manager', '#/case_manager', 'EVR'],
  ['campaigns', '#/campaigns', 'UIX'],
  ['logs', '#/logs', 'EVT'],
  ['chat', '#/chat', 'backlog'],
  ['investigate', '#/investigate', 'UIX'],
  ['reports', '#/reports', 'backlog'],
  ['hunts', '#/hunts', 'HUNT'],
  ['approvals', '#/approvals', 'UIX'],
  ['knowledge', '#/knowledge', 'UIX'],
  ['runbooks', '#/runbooks', 'TRIAL'],
  ['memory', '#/memory', 'UIX'],
  ['personas', '#/personas', 'UIX'],
  ['metrics', '#/metrics', 'UIX'],
  ['team', '#/team', 'UIX'],
  ['effectiveness', '#/effectiveness', 'UIX'],
  ['cost', '#/cost', 'UIX'],
  ['models', '#/models', 'UIX'],
  ['baseline', '#/baseline', 'UIX'],
  ['jobs', '#/batchjobs', 'backlog'],
  ['inbox', '#/inbox', 'UIX'],
  ['whats_new', '#/whats_new', 'UIX'],
  ['sources', '#/sources', 'SRC'],
  ['audit', '#/audit', 'UIX'],
  ['tuning', '#/tuning', 'UIX'],
  ['settings', '#/settings', 'backlog'],
  ['settings_rules', '#/settings?s=detection_rules', 'backlog'],
  ['users', '#/users', 'UIX'],
  ['roles', '#/roles', 'UIX'],
  ['docs', '#/docs', 'UIX'],
  ['account', '#/account', 'backlog'],
];

const DEFAULT_READY = 'main table tbody tr, main [data-empty-state], main [role="list"] > li';
/**
 * Per-page ready selectors: what a reader sees once the page's data has landed. A page
 * without a table or a list names its own content here.
 */
const READY = {
  overview: 'main [data-kpi-tile], main [data-testid="kpi-tile"], main section',
  dashboards: 'main a[href*="dashboards"], main [data-dashboard-card], main section',
  standup: 'main section',
  case_manager: '[data-testid="case-queue-row"], main [data-empty-state]',
  chat: 'main textarea, main [contenteditable="true"]',
  investigate: 'main input',
  personas: 'main section, ' + DEFAULT_READY,
  metrics: 'main section',
  team: '[data-testid="team-kpis"], main [data-empty-state]',
  effectiveness: 'main section',
  cost: 'main section',
  baseline: 'main section, ' + DEFAULT_READY,
  whats_new: 'main article, main section',
  tuning: 'main [data-rule-link], main section, ' + DEFAULT_READY,
  settings: 'main form, main section, main [role="tabpanel"]',
  settings_rules: 'main section, ' + DEFAULT_READY,
  docs: 'main a[href]',
  account: 'main form, main section',
  inbox: 'main [role="list"] > li, main [data-empty-state], main ul > li, main section',
  knowledge: 'main section, ' + DEFAULT_READY,
  memory: 'main section, ' + DEFAULT_READY,
  runbooks: 'main section, ' + DEFAULT_READY,
  approvals: 'main section, ' + DEFAULT_READY,
  // Round 20 (HUNT): the newest report's lead cards, or the never-run state.
  hunts: 'main [data-testid="lead-card"], main [data-empty-state]',
};

/** Budgets (unthrottled `--cpu 1`), UIX SPEC 7.3. `uix` gates; `all` is reported. */
const BUDGETS = {
  routeHeader: { uix: 100, all: 150 },
  routeReady: { uix: 200, all: 350, overview: 250 },
  coldReady: { uix: 400, all: 600, overview: 500 },
  cls: { uix: 0.02, all: 0.1 },
  longTask: { uix: 150, all: 200 },
  tbt: { uix: 100, all: 150 },
  inp: { uix: 120, all: 200 },
};
const READY_TIMEOUT = 10_000;

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:15571',
    user: 'Admin',
    password: 'Admin@123',
    themes: ['light', 'dark'],
    runs: 5,
    cpu: 1,
    pages: PAGES.map(([id]) => id),
    scale: false,
    axe: false,
    reducedMotion: false,
    timing: true,
    label: '',
    out: resolve(HERE, 'measure-results.json'),
    markdown: '',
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
    else if (arg === '--cpu') out.cpu = Math.max(1, Number(next()) || 1);
    else if (arg === '--pages') out.pages = list(next());
    else if (arg === '--scale') out.scale = true;
    else if (arg === '--axe') out.axe = true;
    else if (arg === '--reduced-motion') out.reducedMotion = true;
    else if (arg === '--no-timing') out.timing = false;
    else if (arg === '--label') out.label = next();
    else if (arg === '--out') out.out = resolve(next());
    else if (arg === '--markdown') out.markdown = resolve(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--report') out.report = list(next()).map((f) => resolve(f));
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  const known = new Set(PAGES.map(([id]) => id));
  for (const id of out.pages) if (!known.has(id)) throw new Error(`Unknown page: ${id}`);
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

/** The observers and the ready check, installed before any page script runs. */
const INIT = `(() => {
  const s = { shifts: [], long: [], events: [] };
  window.__uixPerf = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) s.events.push({ n: e.name, id: e.interactionId, d: e.duration, t: e.startTime }); }).observe({ type: 'event', durationThreshold: 16, buffered: true }); } catch {}
  window.__uixReadyState = (selector) => {
    const main = document.querySelector('main') || document.body;
    const loader = !!document.querySelector('[data-loading-layout]');
    const busy = !!main.querySelector('[aria-busy="true"]');
    let content = false;
    try { content = !!document.querySelector(selector); } catch { content = false; }
    return { loader, busy, content, ready: !loader && !busy && content };
  };
  window.__uixHeaderShown = (title) => {
    const h = [...document.querySelectorAll('main h1, h1')].find((el) => (el.textContent || '').trim() === title);
    if (!h) return false;
    let o = 1;
    for (let el = h; el; el = el.parentElement) o *= Number(getComputedStyle(el).opacity || 1);
    return o >= 0.5;
  };
})();`;

/** A deterministic PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2,000 cases cloned from the Demo's own cases with seed 19 (statuses, severities, sizes). */
function scaleCases(templates, now) {
  const r = rng(19);
  const statuses = ['new', 'open', 'investigating', 'needs_human', 'escalated', 'on_hold', 'resolved', 'closed'];
  const weights = [0.12, 0.18, 0.12, 0.1, 0.06, 0.04, 0.13, 0.25];
  const bands = ['critical', 'high', 'medium', 'low', 'info'];
  const pick = (xs, ws) => {
    let x = r();
    for (let i = 0; i < xs.length; i += 1) {
      x -= ws[i];
      if (x <= 0) return xs[i];
    }
    return xs[xs.length - 1];
  };
  const out = [];
  for (let i = 0; i < 2000; i += 1) {
    const base = templates[i % templates.length];
    const status = pick(statuses, weights);
    const created = new Date(now - Math.floor(r() * 30 * 86_400_000)).toISOString();
    const members = 1 + Math.floor(r() * r() * 400);
    const id = `scale-${String(i + 1).padStart(5, '0')}`;
    out.push({
      ...base,
      case_id: id,
      case_number: `CASE-9${String(i + 1).padStart(5, '0')}`,
      cluster_signature: `scale-sig-${i}`,
      status,
      severity_band: bands[Math.floor(r() * bands.length)],
      risk_score: Math.round(r() * 1000) / 10,
      member_event_ids: Array.from({ length: Math.min(members, 50) }, (_, k) => `${id}-e${k}`),
      created_at: created,
      updated_at: created,
      status_history: [],
      title: `${base.title || 'Synthetic case'} (${i + 1})`,
    });
  }
  out.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return out;
}

function scaleAudit(template, cursorIndex) {
  const rows = [];
  const r = rng(19 + cursorIndex);
  for (let i = 0; i < 500; i += 1) {
    const n = cursorIndex * 500 + i;
    rows.push({
      ...template,
      record_id: `scale:audit:${n}`,
      ts: new Date(Date.UTC(2026, 11, 12, 12) - n * 37_000).toISOString(),
      actor: r() < 0.6 ? 'agent' : 'Admin',
      result_summary: `synthetic row ${n}`,
    });
  }
  return rows;
}

async function installScale(context, args) {
  const state = { cases: null, auditTemplate: null };
  await context.route(/\/api\/cases(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    if (!state.cases) {
      const resp = await route.fetch();
      const body = await resp.json();
      state.cases = scaleCases((body.cases || []).length ? body.cases : [{ title: 'Synthetic case' }], Date.now());
    }
    const url = new URL(route.request().url());
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') || 50)));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ cases: state.cases.slice(offset, offset + limit), total: state.cases.length, window_total_exact: null }),
    });
  });
  await context.route(/\/api\/cases\/scale-\d+(\?.*)?$/, async (route) => {
    const id = /\/api\/cases\/(scale-\d+)/.exec(route.request().url())[1];
    const hit = (state.cases || []).find((c) => c.case_id === id);
    if (!hit) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"not found"}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hit) });
  });
  await context.route(/\/api\/audit(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    if (!state.auditTemplate) {
      const resp = await route.fetch();
      const body = await resp.json();
      state.auditTemplate = (body.records || [])[0] || {};
    }
    const url = new URL(route.request().url());
    const cursor = Number(url.searchParams.get('cursor') || 0) || 0;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        records: scaleAudit(state.auditTemplate, cursor),
        total: 20_000,
        total_relation: 'eq',
        next_cursor: cursor < 39 ? String(cursor + 1) : null,
        run_totals: {},
        retention: { hot_days: null, warm_days: null, volatile: true },
      }),
    });
  });
  void args;
}

async function setTheme(page, theme) {
  const status = await page.evaluate(async (t) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    const res = await fetch('/api/prefs/user', { method: 'PUT', credentials: 'include', headers, body: JSON.stringify({ theme_mode: t }) });
    return res.status;
  }, theme);
  // A theme column measured under the wrong theme would be silently mislabelled.
  if (status < 200 || status >= 300) throw new Error(`setting the ${theme} theme failed (HTTP ${status})`);
}

/** Close the What's new welcome with "Got it" (which records it as seen), else Escape. */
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
  const shell = page.locator('main h1').first();
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(args.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(args.password);
    await pass.press('Enter');
    // The sign-in page has its own `main h1`: wait for the shell's release chip, which only
    // a signed-in Console draws, so the theme write that follows is authenticated.
    await page.getByTestId('release-badge').waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  await dismissWelcome(page);
}

let freshCounter = 0;
/** Load `hash` as a fresh document (never a same-document hash change), then wait ready. */
async function freshGoto(page, args, id, hash) {
  freshCounter += 1;
  await page.goto(`${args.url}/?m=${freshCounter}${hash}`, { waitUntil: 'domcontentloaded' });
  return waitReady(page, id);
}

function selectorFor(id) {
  return READY[id] || DEFAULT_READY;
}

/** Wait (rAF polling) for ready; returns the time and the last signal satisfied. */
async function waitReady(page, id, { since = null } = {}) {
  const selector = selectorFor(id);
  return page.evaluate(
    ({ selector, timeout, since }) =>
      new Promise((resolveReady) => {
        const start = since ?? performance.now();
        const seen = { loader: null, busy: null, content: null };
        const tick = () => {
          const now = performance.now();
          const s = window.__uixReadyState(selector);
          if (!s.loader && seen.loader == null) seen.loader = now;
          if (!s.busy && seen.busy == null) seen.busy = now;
          if (s.content && seen.content == null) seen.content = now;
          if (s.loader) seen.loader = null;
          if (s.busy) seen.busy = null;
          if (!s.content) seen.content = null;
          if (s.ready) {
            const last = Object.entries(seen).sort((a, b) => b[1] - a[1])[0][0];
            resolveReady({ ready: true, at: now, ms: now - start, last });
            return;
          }
          if (now - start > timeout) {
            resolveReady({ ready: false, at: now, ms: now - start, last: s.loader ? 'loader' : s.busy ? 'busy' : 'content' });
            return;
          }
          requestAnimationFrame(tick);
        };
        tick();
      }),
    { selector, timeout: READY_TIMEOUT, since },
  );
}

async function learnTitle(page, args, id, hash) {
  await freshGoto(page, args, id, hash);
  await page.waitForTimeout(300);
  return page.evaluate(() => (document.querySelector('main h1')?.textContent || document.querySelector('h1')?.textContent || '').trim());
}

async function coldLoad(page, args, id, hash) {
  await page.goto(`${args.url}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const ready = await waitReady(page, id, { since: 0 });
  await page.waitForTimeout(1000);
  const end = (ready.at ?? 0) + 1000;
  const perf = await page.evaluate((endAt) => {
    const s = window.__uixPerf;
    const cls = s.shifts.filter((x) => x.t <= endAt).reduce((a, x) => a + x.v, 0);
    const tasks = s.long.filter((x) => x.t <= endAt);
    return {
      cls,
      longest: tasks.reduce((m, x) => Math.max(m, x.d), 0),
      tbt: tasks.reduce((a, x) => a + Math.max(0, x.d - 50), 0),
    };
  }, end);
  return { ready: ready.ready, ms: ready.ms, last: ready.last, ...perf };
}

/** The settled page a route change starts from (What's new, or Memory for What's new itself). */
const routeOrigin = (id) => (id === 'whats_new' ? ['memory', '#/memory'] : ['whats_new', '#/whats_new']);

async function routeChange(page, args, id, hash, title) {
  const [originId, originHash] = routeOrigin(id);
  await page.evaluate((h) => {
    location.hash = h;
  }, originHash);
  await waitReady(page, originId);
  await page.waitForTimeout(500);
  const header = page.evaluate(
    ({ hash, title, timeout }) =>
      new Promise((resolveHeader) => {
        const t0 = performance.now();
        window.__uixRouteStart = t0;
        location.hash = hash;
        const tick = () => {
          const now = performance.now();
          if (window.__uixHeaderShown(title)) return resolveHeader(now - t0);
          if (now - t0 > timeout) return resolveHeader(null);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { hash, title, timeout: READY_TIMEOUT },
  );
  const headerMs = await header;
  const start = await page.evaluate(() => window.__uixRouteStart);
  const ready = await waitReady(page, id, { since: start });
  return { headerMs, readyMs: ready.ready ? ready.ms : null, ready: ready.ready, last: ready.last };
}

/** Interactions per page: each returns false when a selector is missing. */
const INTERACTIONS = {
  async cases(page) {
    const search = page.locator('main input[type="search"], main input[placeholder*="Search" i]').first();
    if (!(await search.count())) return false;
    await search.click();
    for (const ch of 'demo') {
      await page.keyboard.type(ch);
      await page.waitForTimeout(120);
    }
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(400);
    const sort = page.locator('main table thead th button, main table thead th[aria-sort] button').first();
    if (!(await sort.count())) return false;
    await sort.click();
    await page.waitForTimeout(400);
    await sort.click();
    await page.waitForTimeout(400);
    const box = page.locator('main table tbody tr [role="checkbox"], main table tbody tr input[type="checkbox"]').first();
    if (!(await box.count())) return false;
    await box.click();
    await page.waitForTimeout(300);
    await box.click();
    await page.waitForTimeout(300);
    const title = page.locator('main table tbody tr [data-case-title], main table tbody tr [data-testid="case-id-cell"] button, main table tbody tr a').first();
    if (!(await title.count())) return false;
    await title.click();
    await page.waitForTimeout(800);
    return true;
  },
  async case_manager(page) {
    const rows = page.locator('[data-testid="case-queue-row"]');
    if ((await rows.count()) < 2) return false;
    await rows.first().click();
    await page.waitForTimeout(500);
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('j');
      await page.waitForTimeout(500);
    }
    for (const k of ['Alt+2', 'Alt+3', 'Alt+1']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(500);
    }
    await rows.nth(1).click();
    await page.waitForTimeout(800);
    return true;
  },
  async logs(page) {
    const search = page.locator('main input[type="search"], main input[placeholder*="Search" i], main input[aria-label*="query" i]').first();
    if (!(await search.count())) return false;
    await search.click();
    await page.keyboard.type('demo', { delay: 60 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    const row = page.locator('[data-testid="event-row"], main table tbody tr').first();
    if (!(await row.count())) return false;
    await row.click();
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    return true;
  },
  /**
   * Round 20 (HUNT SPEC 6.6): the Leads table. Space selects ten rows one after another
   * (each a re-render of the table and its selection bar), then the grading key 1 grades
   * them (in the Demo the grade is refused and the key changes nothing, so the measure is
   * the selection's).
   */
  async hunts(page) {
    await page.evaluate(() => {
      location.hash = '#/hunts?tab=leads';
    });
    const rows = page.locator('[data-testid="hunt-lead-row"]');
    try {
      await rows.first().waitFor({ timeout: 15_000 });
    } catch {
      return false;
    }
    if ((await rows.count()) < 10) return false;
    await rows.first().focus();
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press(' ');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
    }
    await page.keyboard.press('1');
    await page.waitForTimeout(800);
    return true;
  },
  async audit(page, args) {
    if (!args.scale) return null; // the Audit interaction runs in the scale column only
    const row = page.locator('main table tbody tr').first();
    if (!(await row.count())) return false;
    await row.click();
    await page.waitForTimeout(600);
    if (!(await page.locator('[data-audit-inspector]').count())) return false;
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('j');
      await page.waitForTimeout(400);
    }
    return true;
  },
};

async function measureInp(page, args, id, hash) {
  const fn = INTERACTIONS[id];
  if (!fn) return null;
  await freshGoto(page, args, id, hash);
  await page.waitForTimeout(500);
  const from = await page.evaluate(() => performance.now());
  const ok = await fn(page, args);
  if (ok === null) return null;
  if (!ok) return { measured: false };
  const worst = await page.evaluate((t0) => {
    const by = new Map();
    for (const e of window.__uixPerf.events) if (e.t >= t0) by.set(e.id, Math.max(by.get(e.id) || 0, e.d));
    return { inp: Math.max(0, ...by.values()), interactions: by.size };
  }, from);
  return { measured: true, inp: worst.inp, underThreshold: worst.interactions === 0 };
}

/**
 * Sample the computed transform of the moving surfaces every frame for 300 ms. With
 * `hash`, the route change happens inside the same task as the first sample, so the
 * routed page's first frame is sampled too (it is the frame an initial offset shows on).
 */
async function sampleTransforms(page, hash) {
  return page.evaluate(
    (h) =>
      new Promise((done) => {
        if (h) location.hash = h;
        const t0 = performance.now();
        const bad = [];
        const seen = new Map();
        let samples = 0;
        const identity = (v) => v === 'none' || v === 'matrix(1, 0, 0, 1, 0, 0)' || /^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1\)$/.test(v);
        const tick = () => {
          const els = document.querySelectorAll('[data-route-transition], [data-sheet-kind], [data-testid="rule-sheet"], [cmdk-dialog], [role="dialog"]');
          for (const el of els) {
            const v = getComputedStyle(el).transform;
            samples += 1;
            // A surface moves when its transform differs between frames. A transform
            // that never changes (identity, or a static centring translate on a
            // dialog) is not motion.
            const prev = seen.get(el);
            // The routed page itself must sit at identity on every sample, its first included.
            if (el.hasAttribute('data-route-transition') && !identity(v)) {
              bad.push({ el: 'data-route-transition', from: prev ?? null, to: v });
            } else if (prev !== undefined && prev !== v && !(identity(prev) && identity(v))) {
              bad.push({ el: el.getAttribute('data-testid') || el.getAttribute('role') || el.tagName, from: prev, to: v });
            }
            seen.set(el, v);
          }
          if (performance.now() - t0 < 300) requestAnimationFrame(tick);
          else {
            const css = document
              .getAnimations()
              .filter((a) => a.playState === 'running')
              .filter((a) => {
                try {
                  return a.effect?.getKeyframes?.().some((k) => 'transform' in k);
                } catch {
                  return false;
                }
              }).length;
            done({ samples, bad: bad.slice(0, 5), badCount: bad.length, cssTransformAnimations: css });
          }
        };
        if (h) tick();
        else requestAnimationFrame(tick);
      }),
    hash ?? null,
  );
}

async function openAuditInspector(page, args) {
  await freshGoto(page, args, 'audit', '#/audit');
  const row = page.locator('main table tbody tr').first();
  if (!(await row.count())) return false;
  await row.click();
  return page.locator('[data-audit-inspector]').first().waitFor({ timeout: 4000 }).then(() => true, () => false);
}

async function openRuleSheet(page, args) {
  for (const [id, hash] of [['tuning', '#/tuning'], ['cases', '#/cases']]) {
    await freshGoto(page, args, id, hash);
    const link = page.locator('main [data-rule-link]').first();
    if (await link.count()) {
      await link.click();
      const ok = await page.locator('[data-testid="rule-sheet"]').first().waitFor({ timeout: 6000 }).then(() => true, () => false);
      if (ok) return true;
    }
  }
  return false;
}

async function openPalette(page, args) {
  await freshGoto(page, args, 'overview', '#/overview');
  await page.keyboard.press('Control+k');
  return page.locator('[role="dialog"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false);
}

async function runReducedMotion(browser, args, theme, pages) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  await signIn(page, args);
  await setTheme(page, theme);
  const out = { routes: {}, overlays: {} };
  for (const [id, hash] of pages) {
    await page.evaluate(() => {
      location.hash = '#/whats_new';
    });
    await waitReady(page, 'whats_new');
    await page.waitForTimeout(300);
    out.routes[id] = await sampleTransforms(page, hash);
  }
  const overlays = { audit_inspector: openAuditInspector, rule_sheet: openRuleSheet, command_palette: openPalette };
  for (const [name, open] of Object.entries(overlays)) {
    // Start the sampling as the overlay opens: open, then sample immediately.
    const opened = await open(page, args).catch(() => false);
    out.overlays[name] = opened ? await sampleTransforms(page) : { measured: false };
    await page.keyboard.press('Escape').catch(() => {});
  }
  await context.close();
  return out;
}

/** Overlays checked by axe besides the routes. Each returns true when it opened. */
const AXE_OVERLAYS = [
  ['audit_inspector', { width: 1440 }, openAuditInspector],
  ['rule_sheet', { width: 1440 }, openRuleSheet],
  [
    'team_person_sheet',
    { width: 1440 },
    async (page, args) => {
      await freshGoto(page, args, 'team', '#/team');
      const row = page.locator('main table tbody tr td').nth(1);
      if (!(await row.count())) return false;
      await row.click();
      return page.locator('[data-testid="team-person-sheet"]').first().waitFor({ timeout: 4000 }).then(() => true, () => false);
    },
  ],
  [
    'metric_samples_sheet',
    { width: 1440 },
    async (page, args) => {
      await freshGoto(page, args, 'overview', '#/overview');
      const triggers = page.locator('[data-timing-explain] [data-explain-trigger]');
      const n = await triggers.count();
      for (let i = 0; i < n; i += 1) {
        await triggers.nth(i).click();
        const show = page.getByRole('button', { name: /^Show (all|\d)/ }).first();
        if (await show.waitFor({ timeout: 2500 }).then(() => true, () => false)) {
          await show.click();
          return page.locator('[data-testid="metric-samples-sheet"]').first().waitFor({ timeout: 4000 }).then(() => true, () => false);
        }
        await page.keyboard.press('Escape');
      }
      return false;
    },
  ],
  [
    'range_custom',
    { width: 1440 },
    async (page, args) => {
      await freshGoto(page, args, 'audit', '#/audit');
      const trigger = page.locator('main button[aria-label$=", time range"]').first();
      if (!(await trigger.count())) return false;
      await trigger.click();
      // The shared picker shows its Custom range form in the panel (Round 19 UIF); an
      // older control opens it from a Custom item.
      const zone = page.locator('[data-testid="custom-range-zone"]').first();
      if (await zone.waitFor({ timeout: 1500 }).then(() => true, () => false)) return true;
      const custom = page.getByRole('menuitem', { name: /^Custom/ }).or(page.getByRole('button', { name: /^Custom/ })).first();
      if (!(await custom.count())) return false;
      await custom.click();
      return zone.waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ],
  [
    'range_custom_error',
    { width: 1440 },
    async (page, args) => {
      const opened = await AXE_OVERLAYS.find(([n]) => n === 'range_custom')[2](page, args);
      if (!opened) return false;
      const fromDate = page.locator('input[aria-label="From date"]').first();
      const toDate = page.locator('input[aria-label="To date"]').first();
      if (!(await fromDate.count()) || !(await toDate.count())) return false;
      await fromDate.fill('2026-12-12');
      await toDate.fill('2026-12-10');
      await page.getByRole('button', { name: 'Apply' }).first().click();
      return page.getByText(/The start must be/).first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ],
  [
    'release_popover',
    { width: 1440 },
    async (page, args) => {
      await freshGoto(page, args, 'overview', '#/overview');
      const badge = page.locator('[data-testid="release-badge"]').first();
      if (!(await badge.count())) return false;
      await badge.click();
      return page.locator('[role="dialog"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ],
  ...['whats_new', 'tuning', 'models'].map((id) => [
    `filter_sheet_${id}`,
    { width: 390, height: 844 },
    async (page, args) => {
      await freshGoto(page, args, id, PAGES.find(([p]) => p === id)[1]);
      const more = page.locator('main [role="group"] button', { hasText: /Filters|More filters/ }).first();
      if (!(await more.count())) return false;
      await more.click();
      return page.locator('[role="dialog"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ]),
  [
    'approvals_group_open',
    { width: 1440 },
    async (page, args) => {
      await freshGoto(page, args, 'approvals', '#/approvals');
      const group = page.getByRole('combobox', { name: /Group/ }).first();
      if (!(await group.count())) return false;
      await group.click();
      return page.locator('[role="listbox"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ],
  [
    'phone_controls_sheet',
    { width: 390, height: 844 },
    async (page, args) => {
      await freshGoto(page, args, 'overview', '#/overview');
      const trigger = page.getByRole('button', { name: /^Open console controls/ }).first();
      if (!(await trigger.count())) return false;
      await trigger.click();
      return page.locator('[data-testid="compact-console-controls"]').first().waitFor({ timeout: 3000 }).then(() => true, () => false);
    },
  ],
];

async function runAxe(page) {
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

async function runAxeAll(browser, args, theme, pages) {
  const source = axeSource();
  const out = { routes: {}, overlays: {} };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  await signIn(page, args);
  await setTheme(page, theme);
  for (const [id, hash] of pages) {
    const ready = await freshGoto(page, args, id, hash);
    await page.waitForTimeout(600);
    await page.addScriptTag({ content: source });
    out.routes[id] = { ready: ready.ready, violations: await runAxe(page) };
  }
  for (const [name, size, open] of AXE_OVERLAYS) {
    await page.setViewportSize({ width: size.width, height: size.height || 900 });
    const opened = await open(page, args).catch(() => false);
    if (!opened) {
      out.overlays[name] = { measured: false };
    } else {
      await page.waitForTimeout(500);
      await page.addScriptTag({ content: source });
      out.overlays[name] = { measured: true, violations: await runAxe(page) };
    }
    await page.keyboard.press('Escape').catch(() => {});
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await context.close();
  return out;
}

async function runTiming(browser, args, theme, pages) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(INIT);
  if (args.scale) await installScale(context, args);
  const page = await context.newPage();
  if (args.cpu > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.cpu });
  }
  await signIn(page, args);
  await setTheme(page, theme);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await dismissWelcome(page);
  const out = {};
  for (const [id, hash, owner] of pages) {
    const title = await learnTitle(page, args, id, hash);
    const cold = [];
    const route = [];
    for (let i = 0; i < args.runs; i += 1) cold.push(await coldLoad(page, args, id, hash));
    for (let i = 0; i < args.runs; i += 1) route.push(await routeChange(page, args, id, hash, title));
    const inps = [];
    if (INTERACTIONS[id]) for (let i = 0; i < args.runs; i += 1) inps.push(await measureInp(page, args, id, hash));
    const lastSignals = {};
    for (const c of cold) lastSignals[c.last] = (lastSignals[c.last] || 0) + 1;
    const inpMeasured = inps.filter((x) => x && x.measured);
    out[id] = {
      owner,
      title,
      notReady: cold.some((c) => !c.ready) || route.some((r) => !r.ready),
      coldReady: median(cold.map((c) => c.ms)),
      routeHeader: median(route.map((r) => r.headerMs)),
      routeReady: median(route.map((r) => r.readyMs)),
      cls: median(cold.map((c) => c.cls)),
      longTask: median(cold.map((c) => c.longest)),
      tbt: median(cold.map((c) => c.tbt)),
      inp: inps.length === 0 || inps.every((x) => x === null) ? null : inpMeasured.length ? median(inpMeasured.map((x) => x.inp)) : 'not measured',
      inpUnderThreshold: inpMeasured.length > 0 && inpMeasured.every((x) => x.underThreshold),
      readySignals: lastSignals,
      runs: { cold, route, inp: inps },
    };
    process.stderr.write(`  ${theme} ${id}: cold ${fmt(out[id].coldReady)} header ${fmt(out[id].routeHeader)} ready ${fmt(out[id].routeReady)} cls ${fmt(out[id].cls, 3)}\n`);
  }
  await context.close();
  return out;
}

function fmt(v, digits = 0) {
  if (v === null || v === undefined) return 'n/a';
  if (typeof v === 'string') return v;
  return digits ? v.toFixed(digits) : String(Math.round(v));
}

function budgetFor(measure, id, uix) {
  const b = BUDGETS[measure];
  if (b[id] !== undefined && uix) return b[id];
  return uix ? b.uix : b.all;
}

/** The budget failures of one theme's timing results. */
function checkBudgets(results, column) {
  const failures = [];
  for (const [id, r] of Object.entries(results)) {
    const uix = r.owner === 'UIX';
    if (uix && r.notReady) failures.push({ id, column, measure: 'ready', value: 'not ready', budget: `${READY_TIMEOUT} ms`, uix });
    for (const measure of ['routeHeader', 'routeReady', 'coldReady', 'cls', 'longTask', 'tbt', 'inp']) {
      const v = r[measure];
      if (v === null || v === undefined) continue;
      if (v === 'not measured') {
        failures.push({ id, column, measure, value: v, budget: 'measured', uix });
        continue;
      }
      const limit = budgetFor(measure, id, uix);
      if (v > limit) failures.push({ id, column, measure, value: v, budget: limit, uix });
    }
  }
  return failures;
}

function markdown(report) {
  const lines = [];
  lines.push(`Measured ${report.at} (${report.label || 'unlabelled'}), ${report.cpu}x CPU, ${report.runs} runs, ${report.scale ? 'scale column (2,000 cases, 500 audit rows per page)' : 'Demo column'}.`, '');
  for (const [theme, res] of Object.entries(report.timing || {})) {
    lines.push(`#### ${theme}`, '');
    lines.push('| Page | Owner | Cold ready | Route header | Route ready | CLS | Longest task | TBT | INP | Last ready signal |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const [id, r] of Object.entries(res)) {
      const inp = r.inp === null ? '' : r.inpUnderThreshold ? 'under 16' : fmt(r.inp);
      const sig = Object.entries(r.readySignals || {}).map(([k, n]) => `${k} ${n}`).join(', ');
      lines.push(`| ${id}${r.notReady ? ' (not ready)' : ''} | ${r.owner} | ${fmt(r.coldReady)} | ${fmt(r.routeHeader)} | ${fmt(r.routeReady)} | ${fmt(r.cls, 3)} | ${fmt(r.longTask)} | ${fmt(r.tbt)} | ${inp} | ${sig} |`);
    }
    lines.push('');
  }
  for (const [theme, res] of Object.entries(report.axe || {})) {
    lines.push(`#### axe, ${theme}`, '');
    lines.push('| Surface | Violations (nodes) |', '|---|---|');
    const rows = [...Object.entries(res.routes).map(([k, v]) => [k, v]), ...Object.entries(res.overlays).map(([k, v]) => [`overlay: ${k}`, v])];
    for (const [name, v] of rows) {
      const text = v.measured === false ? 'not measured (overlay not found)' : v.violations.length ? v.violations.map((x) => `${x.id} (${x.nodes})`).join(', ') : '0';
      lines.push(`| ${name} | ${text} |`);
    }
    lines.push('');
  }
  for (const [theme, res] of Object.entries(report.reducedMotion || {})) {
    lines.push(`#### Reduced motion, ${theme}`, '');
    lines.push('| Surface | Samples | Non-identity samples | CSS transform animations |', '|---|---|---|---|');
    const rows = [...Object.entries(res.routes), ...Object.entries(res.overlays).map(([k, v]) => [`overlay: ${k}`, v])];
    for (const [name, v] of rows) {
      if (v.measured === false) lines.push(`| ${name} | not measured | | |`);
      else lines.push(`| ${name} | ${v.samples} | ${v.badCount} | ${v.cssTransformAnimations} |`);
    }
    lines.push('');
  }
  if (report.failures?.length) {
    lines.push('#### Budget failures', '', '| Page | Column | Measure | Value | Budget | UIX page |', '|---|---|---|---|---|---|');
    for (const f of report.failures) lines.push(`| ${f.id} | ${f.column} | ${f.measure} | ${typeof f.value === 'number' ? fmt(f.value, f.measure === 'cls' ? 3 : 0) : f.value} | ${f.budget} | ${f.uix ? 'yes' : 'no'} |`);
    lines.push('');
  }
  return lines.join('\n');
}

/** Merge earlier reports: a later file's entries replace an earlier file's. */
function mergeReports(files) {
  const merged = { timing: {}, axe: {}, reducedMotion: {}, failures: [], sources: files };
  for (const file of files) {
    const r = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of ['at', 'label', 'url', 'cpu', 'runs', 'scale', 'budgets']) merged[key] = r[key];
    for (const [theme, pages] of Object.entries(r.timing || {})) Object.assign((merged.timing[theme] ??= {}), pages);
    for (const kind of ['axe', 'reducedMotion']) {
      for (const [theme, res] of Object.entries(r[kind] || {})) {
        const into = (merged[kind][theme] ??= { routes: {}, overlays: {} });
        Object.assign(into.routes, res.routes);
        Object.assign(into.overlays, res.overlays);
      }
    }
  }
  return merged;
}

/** The budget, axe and motion failures of a report. */
function collectFailures(report) {
  const failures = [];
  for (const [theme, res] of Object.entries(report.timing || {})) {
    if (report.cpu === 1) failures.push(...checkBudgets(res, `${report.scale ? 'scale' : 'Demo'} ${theme}`));
  }
  for (const [theme, res] of Object.entries(report.axe || {})) {
    for (const [id, v] of Object.entries(res.routes)) {
      const owner = PAGES.find(([p]) => p === id)?.[2];
      for (const viol of v.violations) failures.push({ id, column: `axe ${theme}`, measure: viol.id, value: viol.nodes, budget: 0, uix: owner === 'UIX' });
    }
    for (const [name, v] of Object.entries(res.overlays)) {
      if (v.measured) for (const viol of v.violations) failures.push({ id: `overlay: ${name}`, column: `axe ${theme}`, measure: viol.id, value: viol.nodes, budget: 0, uix: true });
    }
  }
  for (const [theme, res] of Object.entries(report.reducedMotion || {})) {
    for (const [name, v] of [...Object.entries(res.routes), ...Object.entries(res.overlays)]) {
      if (v.measured === false) continue;
      if (v.badCount || v.cssTransformAnimations) failures.push({ id: name, column: `reduced motion ${theme}`, measure: 'transform', value: v.badCount + v.cssTransformAnimations, budget: 0, uix: true });
    }
  }
  return failures;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0] + '*/\n');
    return 0;
  }
  if (args.report) {
    const merged = mergeReports(args.report);
    merged.failures = collectFailures(merged);
    writeFileSync(args.out, `${JSON.stringify(merged, null, 2)}\n`);
    const md = markdown(merged);
    if (args.markdown) writeFileSync(args.markdown, `${md}\n`);
    process.stdout.write(`${md}\n`);
    return merged.failures.some((f) => f.uix) ? 1 : 0;
  }
  const { chromium } = loadPlaywright();
  const pages = PAGES.filter(([id]) => args.pages.includes(id));
  const browser = await chromium.launch();
  const report = {
    at: new Date().toISOString(),
    label: args.label,
    url: args.url,
    cpu: args.cpu,
    runs: args.runs,
    scale: args.scale,
    budgets: BUDGETS,
    timing: {},
    axe: {},
    reducedMotion: {},
    failures: [],
  };
  try {
    for (const theme of args.themes) {
      if (args.timing) {
        process.stderr.write(`timing, ${theme}\n`);
        report.timing[theme] = await runTiming(browser, args, theme, pages);
      }
      if (args.axe) {
        process.stderr.write(`axe, ${theme}\n`);
        report.axe[theme] = await runAxeAll(browser, args, theme, pages);
      }
      if (args.reducedMotion) {
        process.stderr.write(`reduced motion, ${theme}\n`);
        report.reducedMotion[theme] = await runReducedMotion(browser, args, theme, pages);
      }
    }
    report.failures = collectFailures(report);
  } finally {
    await browser.close();
  }
  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
  const md = markdown(report);
  if (args.markdown) writeFileSync(args.markdown, `${md}\n`);
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else process.stdout.write(`${md}\n`);
  const gating = report.failures.filter((f) => f.uix);
  return gating.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`${err?.stack || err}\n`);
    process.exit(2);
  },
);
