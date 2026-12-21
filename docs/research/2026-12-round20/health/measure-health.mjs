#!/usr/bin/env node
/**
 * Measure the Health page (Round 20, package HEALTH; HEALTH SPEC section 9.4).
 *
 * Target: a production build, never the Vite dev server. Recipe:
 *
 *   cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=2026-12-16T00:00:00Z npm run build:app
 *   BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
 *
 * against a Demo backend (`DEMO_MODE=seeded ./scripts/run-demo.sh` or the live Demo,
 * sign-in Admin / Admin@123). It runs outside the build and the npm dependency graph: it
 * loads Playwright from the script's resolution path, else `PLAYWRIGHT_MODULE`, else
 * `/opt/node-tools/node_modules/playwright`, and axe-core from `webui/node_modules`.
 *
 * It records, for each theme and width (1440 px and 390 px), `--runs` runs, median and worst:
 *
 *   verdict ms     navigation to `#/settings?s=health` until the verdict word is visible
 *   shift          layout shift (every entry, recent input or not) from navigation through
 *                  three refreshes; a refresh is a `visibilitychange` while visible, the
 *                  page's own "read again when shown" path, so it is not user input
 *   long tasks     tasks over 50 ms during the three refreshes, and the longest of them; the
 *                  refreshes start `--settle` ms (default 3,000) after the verdict, once the
 *                  shell's own after-load work is done
 *   shift 503      layout shift of one refresh that the route answers `503
 *                  health_unavailable` (the page keeps its figures and says the refresh failed)
 *   shift budget   layout shift of one refresh whose answer has `ai.budget` set to null (as
 *                  when the budget read fails once)
 *
 * and once: the route's time over 50 warm reads 0.1 s apart (p50 and p95, measured in Node
 * against the backend with the signed-in session), the payload of `history=none`, `hour`
 * and `day` and of the support summary, axe violations with the page loaded in both themes at
 * both widths, horizontal overflow at 360 px in both themes, and the sizes of the Health
 * lazy chunk and the entry chunk in `webui/dist` when it exists.
 *
 * Options:
 *   --url <console>       default http://127.0.0.1:15643
 *   --api <backend>       default http://127.0.0.1:18642 (for the route timing)
 *   --user, --password    default Admin / Admin@123
 *   --runs 5              runs per theme and width
 *   --themes light,dark
 *   --settle 3000         ms from the verdict to the first refresh
 *   --out <file>          default health-measure-results.json in the system temp folder
 *
 * The backend figures with no browser part (the cold route time with the store sizes cache
 * cold, the sampler tick and the request middleware overhead) are measured by part 1 and
 * recorded in HANDOFF-part2.md section 5; MEASURE.md repeats them.
 */
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');
const HASH = '#/settings?s=health';
/** From the verdict to the first refresh (`--settle`, default 3 s). */
let SETTLE_MS = 3_000;

const BUDGETS = {
  route_p95_ms: 50,
  payload_hour_bytes: 40 * 1024,
  payload_day_bytes: 64 * 1024,
  verdict_ms: 1000,
  shift_refreshes: 0.05,
  shift_503: 0.01,
  shift_budget_null: 0.01,
  long_tasks: 0,
  axe: 0,
  overflow_360: 0,
  health_chunk_bytes: 60 * 1000,
};

function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:15643',
    api: 'http://127.0.0.1:18642',
    user: 'Admin',
    password: 'Admin@123',
    runs: 5,
    themes: ['light', 'dark'],
    out: resolve(tmpdir(), 'health-measure-results.json'),
  };
  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === '--url') args.url = value;
    else if (key === '--api') args.api = value;
    else if (key === '--user') args.user = value;
    else if (key === '--password') args.password = value;
    else if (key === '--runs') args.runs = Math.max(1, Number(value) || 5);
    else if (key === '--themes') args.themes = value.split(',');
    else if (key === '--out') args.out = resolve(value);
    else if (key === '--settle') SETTLE_MS = Math.max(0, Number(value) || 0);
    else continue;
    i += 1;
  }
  return args;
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
  const webui = createRequire(resolve(REPO, 'webui/package.json'));
  return webui('playwright');
}

const axeSource = () => readFileSync(resolve(REPO, 'webui/node_modules/axe-core/axe.min.js'), 'utf8');

const sorted = (xs) => xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
const median = (xs) => {
  const v = sorted(xs);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};
const worst = (xs) => {
  const v = sorted(xs);
  return v.length ? v[v.length - 1] : null;
};
const percentile = (xs, p) => {
  const v = sorted(xs);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.ceil((p / 100) * v.length) - 1)];
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Layout shifts and long tasks, recorded from the first paint on. */
const OBSERVE = () => {
  window.__health = { shifts: [], tasks: [] };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__health.shifts.push({ t: e.startTime, v: e.value, input: e.hadRecentInput });
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__health.tasks.push({ t: e.startTime, d: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* an engine without these entries reports nothing */
  }
};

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
    await page.getByTestId('release-badge').waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  if (await dialog.isVisible().catch(() => false)) {
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
  }
}

async function setTheme(page, theme) {
  await page.evaluate(async (mode) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    await fetch('/api/prefs/user', { method: 'PUT', credentials: 'include', headers, body: JSON.stringify({ theme_mode: mode }) });
  }, theme);
}

/** One refresh through the page's own "read again when shown" path; resolves once read. */
async function refresh(page) {
  const answered = page.waitForResponse((r) => r.url().includes('/api/health/runtime?') || r.url().endsWith('/api/health/runtime'), {
    timeout: 15_000,
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await answered.catch(() => {});
  await page.waitForTimeout(600);
}

const shiftSince = (page, since) =>
  page.evaluate((t) => window.__health.shifts.filter((s) => s.t >= t).reduce((sum, s) => sum + s.v, 0), since);
const now = (page) => page.evaluate(() => performance.now());

async function oneRun(context, args, theme) {
  const page = await context.newPage();
  await page.addInitScript(OBSERVE);
  await page.goto(`${args.url}/?m=${Date.now()}${HASH}`, { waitUntil: 'domcontentloaded' });
  const verdictMs = await page
    .waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="health-verdict"]');
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? performance.now() : false;
      },
      null,
      { timeout: 30_000, polling: 'raf' },
    )
    .then((h) => h.jsonValue())
    .catch(() => null);
  // Let the shell's own after-load work finish (deferred chunks, the first live frames), so
  // the long-task window holds the refreshes only. The layout shift sum still starts at 0.
  await page.waitForTimeout(SETTLE_MS);
  const refreshStart = await now(page);
  for (let i = 0; i < 3; i += 1) await refresh(page);
  const shift = await shiftSince(page, 0);
  const [longTasks, longestTask] = await page.evaluate((t) => {
    const tasks = window.__health.tasks.filter((x) => x.t >= t && x.d > 50);
    return [tasks.length, tasks.reduce((most, x) => Math.max(most, x.d), 0)];
  }, refreshStart);

  // One refresh the route answers 503.
  let failedOnce = false;
  await page.route('**/api/health/runtime?**', async (route) => {
    if (failedOnce) return route.continue();
    failedOnce = true;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: { code: 'health_unavailable' } }) });
  });
  let t = await now(page);
  await refresh(page);
  const shift503 = await shiftSince(page, t);
  const failedShown = await page.getByTestId('health-checked').innerText().catch(() => '');
  await page.unroute('**/api/health/runtime?**');
  await refresh(page);

  // One refresh whose budget is null.
  let nulledOnce = false;
  await page.route('**/api/health/runtime?**', async (route) => {
    if (nulledOnce) return route.continue();
    nulledOnce = true;
    const response = await route.fetch();
    const body = await response.json();
    if (body?.ai) body.ai.budget = null;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  t = await now(page);
  await refresh(page);
  const shiftBudget = await shiftSince(page, t);
  await page.unroute('**/api/health/runtime?**');
  await page.close();
  return { theme, verdictMs, shift, longTasks, longestTask, shift503, shiftBudget, failedShown: /Refresh failed/.test(failedShown) };
}

async function axeAndOverflow(browser, args, viewport, theme) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await signIn(page, args);
  await setTheme(page, theme);
  await page.goto(`${args.url}/?a=${Date.now()}${HASH}`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('health-verdict').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await page.addScriptTag({ content: axeSource() });
  const violations = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
  });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await context.close();
  return { violations, overflow };
}

async function routeTiming(context, args) {
  const cookies = await context.cookies();
  const header = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const read = async (path) => {
    const started = performance.now();
    const response = await fetch(`${args.api}${path}`, { headers: { cookie: header } });
    const body = await response.arrayBuffer();
    return { ms: performance.now() - started, bytes: body.byteLength, status: response.status };
  };
  const warm = [];
  await read('/api/health/runtime?history=hour');
  for (let i = 0; i < 50; i += 1) {
    warm.push((await read('/api/health/runtime?history=hour')).ms);
    await sleep(100);
  }
  const payload = {};
  for (const history of ['none', 'hour', 'day']) payload[history] = (await read(`/api/health/runtime?history=${history}`)).bytes;
  const support = await read('/api/health/runtime/support');
  payload.support = support.bytes;
  return { warm_p50_ms: percentile(warm, 50), warm_p95_ms: percentile(warm, 95), payload };
}

function chunkSizes() {
  const dir = resolve(REPO, 'webui/dist/assets');
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const size = (re) => {
    const name = files.find((f) => re.test(f));
    return name ? { file: name, bytes: statSync(resolve(dir, name)).size } : null;
  };
  return { health: size(/^HealthSection-.*\.js$/), entry: size(/^index-.*\.js$/) };
}

async function main() {
  const args = parseArgs(process.argv);
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const report = { at: new Date().toISOString(), url: args.url, runs: args.runs, budgets: BUDGETS, widths: {}, axe: {}, overflow360: {} };

  for (const [name, viewport] of [
    ['1440', { width: 1440, height: 900 }],
    ['390', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await signIn(page, args);
    if (!report.route) report.route = await routeTiming(context, args);
    for (const theme of args.themes) {
      await setTheme(page, theme);
      const runs = [];
      for (let i = 0; i < args.runs; i += 1) runs.push(await oneRun(context, args, theme));
      const pick = (k) => runs.map((r) => r[k]);
      report.widths[`${name}-${theme}`] = {
        runs,
        verdict_ms: { median: median(pick('verdictMs')), worst: worst(pick('verdictMs')) },
        shift: { median: median(pick('shift')), worst: worst(pick('shift')) },
        long_tasks: { median: median(pick('longTasks')), worst: worst(pick('longTasks')), longest_ms: worst(pick('longestTask')) },
        shift_503: { median: median(pick('shift503')), worst: worst(pick('shift503')) },
        shift_budget_null: { median: median(pick('shiftBudget')), worst: worst(pick('shiftBudget')) },
        failed_refresh_shown: runs.every((r) => r.failedShown),
      };
      report.axe[`${name}-${theme}`] = await axeAndOverflow(browser, args, viewport, theme);
    }
    await page.close();
    await context.close();
  }
  for (const theme of args.themes) {
    report.overflow360[theme] = (await axeAndOverflow(browser, args, { width: 360, height: 780 }, theme)).overflow;
  }
  report.chunks = chunkSizes();
  await browser.close();
  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);

  const round = (v, d = 1) => (v == null ? 'n/a' : Number(v).toFixed(d));
  console.log(`route warm p50 ${round(report.route.warm_p50_ms)} ms, p95 ${round(report.route.warm_p95_ms)} ms`);
  console.log(`payload ${JSON.stringify(report.route.payload)}`);
  for (const [key, w] of Object.entries(report.widths)) {
    console.log(
      `${key}: verdict ${round(w.verdict_ms.median, 0)} / ${round(w.verdict_ms.worst, 0)} ms, shift ${round(w.shift.median, 4)} / ${round(w.shift.worst, 4)}, ` +
        `long tasks ${w.long_tasks.median} / ${w.long_tasks.worst} (longest ${round(w.long_tasks.longest_ms, 0)} ms), 503 ${round(w.shift_503.worst, 4)}, budget null ${round(w.shift_budget_null.worst, 4)}, ` +
        `failed refresh shown ${w.failed_refresh_shown}, axe ${report.axe[key].violations.length}, overflow ${report.axe[key].overflow}`,
    );
  }
  console.log(`overflow at 360 px ${JSON.stringify(report.overflow360)}`);
  if (report.chunks) console.log(`chunks ${JSON.stringify(report.chunks)}`);
  console.log(`wrote ${args.out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
