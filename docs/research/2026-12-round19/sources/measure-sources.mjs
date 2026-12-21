#!/usr/bin/env node
/**
 * Measure how smooth the Sources page, the source page and the Test panel are
 * (Round 19, package SRC; the sources SPEC section 7.3 item 13).
 *
 * It uses the UIX method (docs/research/2026-12-round19/ui/measure-smoothness.mjs): the
 * same performance observers installed before any page script, unthrottled, a 1440x900
 * viewport, the median of `--runs`. UIX owns its script and ui/MEASURE.md, so SRC keeps
 * this one beside its spec and writes its tables to sources/MEASURE.md.
 *
 * Target: a production build, never the Vite dev server. Recipe:
 *
 *   cd webui && TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=<40 hex> \
 *     TLSOC_BUILD_DATE=2026-12-13T00:00:00Z npm run build:app
 *   BACKEND_URL=http://127.0.0.1:<backend> npx vite preview --port <web> --strictPort
 *
 * against a seeded Demo backend (`DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in
 * Admin / Admin@123). It runs outside the build and the npm dependency graph and loads
 * Playwright from the script's resolution path, else `PLAYWRIGHT_MODULE`, else the
 * global npm folder.
 *
 * Measures (each the median of `--runs`):
 *
 *   cold load      `page.reload()` on `#/sources` and on the source page, to ready;
 *                  CLS (layout shifts without recent input) from navigation to ready plus
 *                  one second; the longest task and total blocking time in that span
 *   route ready    warm (the chunks already loaded): from a settled `#/whats_new` to the
 *                  list ready, and from the settled list to the source page ready
 *   INP            the worst interaction (event entries grouped by interactionId, the
 *                  longest event of each) for: a tab switch on the source page (Test,
 *                  Events, Configuration, Overview), Run test, opening a check row,
 *                  opening the sample viewer, and switching its views (Raw, Normalised,
 *                  Fields)
 *   first checking the time from the Run test click to the first row reading "Checking"
 *   viewer shown   the time from the Sample events click to the viewer in the DOM
 *
 * Ready is all three of: no `[data-loading-layout]` in the DOM, no `[aria-busy="true"]`
 * inside `main`, and the page's selector matching (the list's rows, or the source
 * page's insights). Ten seconds without ready is "not ready".
 *
 * The Demo's Elasticsearch source maps '@timestamp' as a keyword, so its live test
 * stops the data checks at the time field and has no samples. With `--with-dates` (the
 * default) the script answers the indices, data and preview groups of `POST
 * /api/sources/test` from the part 1 fixtures `fixtures/demo-elastic-with-dates-*.json`
 * (the same Demo run with the date line), through `page.route`, so the sample viewer
 * can be measured; the connection and identity groups go to the backend. `--live-data`
 * sends every group to the backend.
 *
 * Options:
 *   --url <console>        default http://127.0.0.1:15543
 *   --user, --password     default Admin / Admin@123
 *   --source <id>          the source page to measure (default demo-elastic)
 *   --themes light,dark    themes to run (default light)
 *   --runs 5               runs per measure
 *   --live-data            do not answer any test group from the fixtures
 *   --markdown <file>      also write the result tables as Markdown
 *   --json                 print the JSON results
 *
 * Exit code 1 when a budget fails or a page is not ready. Budgets (SPEC 7.3 #13): CLS at
 * most 0.02 on both pages, route ready at most 200 ms warm (p50), INP at most 120 ms for
 * every listed interaction.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const READY_TIMEOUT = 10_000;
const BUDGET = { cls: 0.02, routeMs: 200, inpMs: 120 };

const LIST_READY = 'main [data-testid="sources-panel"] tbody tr, main [data-testid="sources-rows"] > li';
const PAGE_READY = 'main [data-testid="source-insights"], main [data-testid="source-insights-unavailable"]';

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:15543',
    user: 'Admin',
    password: 'Admin@123',
    source: 'demo-elastic',
    themes: ['light'],
    runs: 5,
    withDates: true,
    markdown: null,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    if (arg === '--url') out.url = next().replace(/\/$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--password') out.password = next();
    else if (arg === '--source') out.source = next();
    else if (arg === '--themes') out.themes = next().split(',').map((t) => t.trim()).filter(Boolean);
    else if (arg === '--runs') out.runs = Math.max(1, Number(next()) || 5);
    else if (arg === '--live-data') out.withDates = false;
    else if (arg === '--with-dates') out.withDates = true;
    else if (arg === '--markdown') out.markdown = resolve(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', process.env.PLAYWRIGHT_MODULE];
  try {
    candidates.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
  } catch {
    /* no global folder */
  }
  for (const candidate of candidates.filter(Boolean)) {
    try {
      return require(candidate);
    } catch {
      /* the next one */
    }
  }
  throw new Error('Playwright not found: install it or set PLAYWRIGHT_MODULE to its package folder.');
}

const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

/** The UIX observers and ready check, installed before any page script runs. */
const INIT = `(() => {
  const s = { shifts: [], long: [], events: [] };
  window.__srcPerf = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) s.events.push({ n: e.name, id: e.interactionId, d: e.duration, t: e.startTime }); }).observe({ type: 'event', durationThreshold: 16, buffered: true }); } catch {}
  window.__srcReady = (selector) => {
    const main = document.querySelector('main') || document.body;
    const loader = !!document.querySelector('[data-loading-layout]');
    const busy = !!main.querySelector('[aria-busy="true"]');
    let content = false;
    try { content = !!document.querySelector(selector); } catch { content = false; }
    return { loader, busy, content, ready: !loader && !busy && content };
  };
})();`;

/** Answer a test group from the with-dates fixtures, keeping the request's run id. */
async function installFixtures(context, args) {
  const groups = {};
  for (const g of ['indices', 'data', 'preview']) {
    const file = join(FIXTURES, `demo-elastic-with-dates-${g}.json`);
    if (existsSync(file)) groups[g] = JSON.parse(readFileSync(file, 'utf8'));
  }
  await context.route('**/api/sources/test', async (route) => {
    const req = route.request();
    let body = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = null;
    }
    const fixture = body && body.source_id === args.source && !body.check ? groups[body.group] : null;
    if (req.method() !== 'POST' || !fixture) return route.continue();
    const now = new Date().toISOString();
    const answer = { ...fixture, run_id: body.run_id, started_at: now, finished_at: now, stored: false };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
  });
}

async function setTheme(page, theme) {
  await page.evaluate(async (t) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    await fetch('/api/prefs/user', { method: 'PUT', credentials: 'include', headers, body: JSON.stringify({ theme_mode: t }) });
  }, theme);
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
  const shell = page.locator('main h1').first();
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(args.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(args.password);
    await pass.press('Enter');
    await shell.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  await dismissWelcome(page);
}

async function waitReady(page, selector, since = null) {
  return page.evaluate(
    ({ selector, timeout, since }) =>
      new Promise((done) => {
        const start = since ?? performance.now();
        const tick = () => {
          const now = performance.now();
          const s = window.__srcReady(selector);
          if (s.ready) return done({ ready: true, at: now, ms: now - start });
          if (now - start > timeout) return done({ ready: false, at: now, ms: now - start });
          requestAnimationFrame(tick);
        };
        tick();
      }),
    { selector, timeout: READY_TIMEOUT, since },
  );
}

async function coldLoad(page, args, hash, selector) {
  await page.goto(`${args.url}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const ready = await waitReady(page, selector, 0);
  await page.waitForTimeout(1000);
  const end = (ready.at ?? 0) + 1000;
  const perf = await page.evaluate((endAt) => {
    const s = window.__srcPerf;
    const tasks = s.long.filter((x) => x.t <= endAt);
    return {
      cls: s.shifts.filter((x) => x.t <= endAt).reduce((a, x) => a + x.v, 0),
      longest: tasks.reduce((m, x) => Math.max(m, x.d), 0),
      tbt: tasks.reduce((a, x) => a + Math.max(0, x.d - 50), 0),
    };
  }, end);
  return { ready: ready.ready, ms: ready.ms, ...perf };
}

/**
 * A same-document hash change from a settled origin, timed to ready. `mounted` is the
 * first frame whose `main h1` differs from the origin's: the time before it is the
 * shell's route swap (on this branch an exit then enter cross-fade, which UIX's 5.15
 * replaces with an enter-only transition), the time after it is the page's own work.
 */
async function routeChange(page, originHash, originSelector, hash, selector) {
  await page.evaluate((h) => {
    location.hash = h;
  }, originHash);
  await waitReady(page, originSelector);
  await page.waitForTimeout(500);
  const r = await page.evaluate(
    ({ hash, selector, timeout }) =>
      new Promise((done) => {
        const h1 = () => (document.querySelector('main h1')?.textContent || '').trim();
        const origin = h1();
        const t0 = performance.now();
        let mounted = null;
        location.hash = hash;
        const tick = () => {
          const now = performance.now();
          const title = h1();
          if (mounted == null && title && title !== origin) mounted = now - t0;
          if (window.__srcReady(selector).ready && mounted != null) return done({ ready: now - t0, mounted });
          if (now - t0 > timeout) return done({ ready: null, mounted });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { hash, selector, timeout: READY_TIMEOUT },
  );
  return { ready: r.ready, mounted: r.mounted, own: r.ready != null && r.mounted != null ? r.ready - r.mounted : null };
}

/** The worst interaction since `from` (null when every event stayed under 16 ms). */
async function worstSince(page, from) {
  return page.evaluate((t0) => {
    const by = new Map();
    for (const e of window.__srcPerf.events) if (e.t >= t0) by.set(e.id, Math.max(by.get(e.id) || 0, e.d));
    return by.size ? Math.max(...by.values()) : 0;
  }, from);
}

async function timed(page, action) {
  const from = await page.evaluate(() => performance.now());
  await action();
  await page.waitForTimeout(400);
  return worstSince(page, from);
}

async function pageHash(args, tab) {
  return `#/sources?sourceId=${encodeURIComponent(args.source)}${tab ? `&tab=${tab}` : ''}`;
}

async function tabSwitch(page, args) {
  await page.goto(`${args.url}/${await pageHash(args)}`, { waitUntil: 'domcontentloaded' });
  await waitReady(page, PAGE_READY);
  await page.waitForTimeout(500);
  let worst = 0;
  for (const name of ['Test', 'Events', 'Configuration', 'Overview']) {
    const tab = page.getByRole('tab', { name, exact: true });
    if (!(await tab.count())) return null;
    worst = Math.max(worst, await timed(page, () => tab.click()));
  }
  return worst;
}

/** Run test, open a check row, open the sample viewer and switch its views. */
async function testFlow(page, args) {
  await page.goto(`${args.url}/${await pageHash(args, 'test')}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="test-summary"]').waitFor({ timeout: READY_TIMEOUT });
  await page.waitForTimeout(500);
  const out = { runInp: null, firstChecking: null, rowInp: null, viewerInp: null, viewerShown: null, viewsInp: null };
  const run = page.getByRole('button', { name: /^(Run test|Run again)$/ }).first();
  if (!(await run.count())) return out;
  const from = await page.evaluate(() => performance.now());
  const first = page.evaluate(
    (timeout) =>
      new Promise((done) => {
        const t0 = performance.now();
        const tick = () => {
          if (document.querySelector('li[data-check-status="checking"]')) return done(performance.now() - t0);
          if (performance.now() - t0 > timeout) return done(null);
          requestAnimationFrame(tick);
        };
        tick();
      }),
    READY_TIMEOUT,
  );
  await run.click();
  out.firstChecking = await first;
  await page.getByRole('button', { name: 'Stop', exact: true }).waitFor({ state: 'detached', timeout: 40_000 }).catch(() => {});
  await page.waitForTimeout(600);
  out.runInp = await worstSince(page, from);
  // Close whatever the panel opened by itself (the first failure), then open another row.
  const opened = page.locator('li[data-check-id] > button[aria-expanded="true"]');
  for (let i = 0; i < (await opened.count()); i += 1) await opened.nth(0).click();
  const row = page.locator('li[data-check-id]:not([data-check-id="C18"]) > button[aria-expanded="false"]').first();
  if (await row.count()) {
    out.rowInp = await timed(page, () => row.click());
    await row.click();
  }
  const sample = page.locator('li[data-check-id="C18"] > button');
  if (await sample.count()) {
    const t = await page.evaluate(() => performance.now());
    const shown = page.evaluate(
      (timeout) =>
        new Promise((done) => {
          const t0 = performance.now();
          const tick = () => {
            if (document.querySelector('[data-testid="sample-viewer"]')) return done(performance.now() - t0);
            if (performance.now() - t0 > timeout) return done(null);
            requestAnimationFrame(tick);
          };
          tick();
        }),
      READY_TIMEOUT,
    );
    await sample.click();
    out.viewerShown = await shown;
    await page.waitForTimeout(400);
    out.viewerInp = await worstSince(page, t);
    if (out.viewerShown != null) {
      let worst = 0;
      for (const name of ['Raw', 'Normalised', 'Fields']) {
        const seg = page.locator('[data-testid="sample-viewer"]').getByRole('radio', { name, exact: true });
        const alt = page.locator('[data-testid="sample-viewer"]').getByRole('button', { name, exact: true });
        const target = (await seg.count()) ? seg.first() : alt.first();
        if (!(await target.count())) continue;
        worst = Math.max(worst, await timed(page, () => target.click()));
      }
      out.viewsInp = worst;
    }
  }
  return out;
}

async function runTheme(browser, args, theme) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: theme });
  await context.addInitScript(INIT);
  if (args.withDates) await installFixtures(context, args);
  const page = await context.newPage();
  await signIn(page, args);
  await setTheme(page, theme);
  const listHash = '#/sources';
  const srcHash = await pageHash(args);
  // Warm the chunks once (not counted).
  await page.goto(`${args.url}/${listHash}`, { waitUntil: 'domcontentloaded' });
  await waitReady(page, LIST_READY);
  await page.goto(`${args.url}/${srcHash}`, { waitUntil: 'domcontentloaded' });
  await waitReady(page, PAGE_READY);

  const raw = { coldList: [], coldPage: [], routeList: [], routePage: [], tab: [], tests: [] };
  for (let i = 0; i < args.runs; i += 1) {
    raw.coldList.push(await coldLoad(page, args, listHash, LIST_READY));
    raw.coldPage.push(await coldLoad(page, args, srcHash, PAGE_READY));
    raw.routeList.push(await routeChange(page, '#/whats_new', 'main h1', listHash, LIST_READY));
    raw.routePage.push(await routeChange(page, listHash, LIST_READY, srcHash, PAGE_READY));
    raw.tab.push(await tabSwitch(page, args));
    raw.tests.push(await testFlow(page, args));
  }
  await context.close();
  const pick = (xs, k) => median(xs.map((x) => (x ? x[k] : null)));
  return {
    theme,
    notReady: [...raw.coldList, ...raw.coldPage].filter((x) => !x.ready).length + raw.routeList.filter((x) => x.ready == null).length + raw.routePage.filter((x) => x.ready == null).length,
    cold: {
      list: { ready: pick(raw.coldList, 'ms'), cls: pick(raw.coldList, 'cls'), longest: pick(raw.coldList, 'longest'), tbt: pick(raw.coldList, 'tbt') },
      page: { ready: pick(raw.coldPage, 'ms'), cls: pick(raw.coldPage, 'cls'), longest: pick(raw.coldPage, 'longest'), tbt: pick(raw.coldPage, 'tbt') },
    },
    route: {
      list: pick(raw.routeList, 'ready'),
      listOwn: pick(raw.routeList, 'own'),
      listMounted: pick(raw.routeList, 'mounted'),
      page: pick(raw.routePage, 'ready'),
      pageOwn: pick(raw.routePage, 'own'),
    },
    inp: {
      tabSwitch: median(raw.tab),
      runTest: pick(raw.tests, 'runInp'),
      openRow: pick(raw.tests, 'rowInp'),
      openViewer: pick(raw.tests, 'viewerInp'),
      switchViews: pick(raw.tests, 'viewsInp'),
    },
    firstChecking: pick(raw.tests, 'firstChecking'),
    viewerShown: pick(raw.tests, 'viewerShown'),
  };
}

function failures(r) {
  const out = [];
  if (r.notReady) out.push(`${r.theme}: ${r.notReady} loads not ready within 10 s`);
  for (const k of ['list', 'page']) if ((r.cold[k].cls ?? 0) > BUDGET.cls) out.push(`${r.theme}: CLS on ${k} ${r.cold[k].cls.toFixed(3)}`);
  for (const k of ['list', 'page']) if (r.route[k] == null || r.route[k] > BUDGET.routeMs) out.push(`${r.theme}: route ready ${k} ${r.route[k]}`);
  for (const [k, v] of Object.entries(r.inp)) if (v == null) out.push(`${r.theme}: INP ${k} not measured`);
  else if (v > BUDGET.inpMs) out.push(`${r.theme}: INP ${k} ${Math.round(v)} ms`);
  return out;
}

const ms = (v) => (v == null ? 'not measured' : v === 0 ? 'under 16 ms' : `${Math.round(v)} ms`);
const plainMs = (v) => (v == null ? 'not measured' : `${Math.round(v)} ms`);
const cls = (v) => (v == null ? 'not measured' : v.toFixed(3));

function markdown(results, args) {
  const lines = [];
  const themes = results.map((r) => r.theme);
  const row = (label, budget, get) => `| ${label} | ${budget} | ${results.map(get).join(' | ')} |`;
  lines.push(`| Measure | Budget | ${themes.join(' | ')} |`);
  lines.push(`|---|---|${themes.map(() => '---').join('|')}|`);
  lines.push(row('CLS, `#/sources` cold load', 'at most 0.02', (r) => cls(r.cold.list.cls)));
  lines.push(row('CLS, source page cold load', 'at most 0.02', (r) => cls(r.cold.page.cls)));
  lines.push(row('Route ready, Sources from What\'s new (warm, p50)', 'at most 200 ms', (r) => plainMs(r.route.list)));
  lines.push(row('  of which the shell\'s route swap, to the Sources title', 'reported', (r) => plainMs(r.route.listMounted)));
  lines.push(row('  of which the Sources page, title to ready', 'reported', (r) => plainMs(r.route.listOwn)));
  lines.push(row('Route ready, source page from Sources (warm, p50)', 'at most 200 ms', (r) => plainMs(r.route.page)));
  lines.push(row('INP, tab switch', 'at most 120 ms', (r) => ms(r.inp.tabSwitch)));
  lines.push(row('INP, Run test', 'at most 120 ms', (r) => ms(r.inp.runTest)));
  lines.push(row('INP, open a check row', 'at most 120 ms', (r) => ms(r.inp.openRow)));
  lines.push(row('INP, open the sample viewer', 'at most 120 ms', (r) => ms(r.inp.openViewer)));
  lines.push(row('INP, switch sample views', 'at most 120 ms', (r) => ms(r.inp.switchViews)));
  lines.push(row('Run test to the first "Checking" row', 'reported', (r) => plainMs(r.firstChecking)));
  lines.push(row('Sample events click to the viewer', 'reported', (r) => plainMs(r.viewerShown)));
  lines.push(row('Cold ready, `#/sources`', 'reported', (r) => plainMs(r.cold.list.ready)));
  lines.push(row('Cold ready, source page', 'reported', (r) => plainMs(r.cold.page.ready)));
  lines.push(row('Longest task, `#/sources` cold', 'reported', (r) => plainMs(r.cold.list.longest)));
  lines.push(row('Longest task, source page cold', 'reported', (r) => plainMs(r.cold.page.longest)));
  lines.push(row('Total blocking time, `#/sources` cold', 'reported', (r) => plainMs(r.cold.list.tbt)));
  lines.push(row('Total blocking time, source page cold', 'reported', (r) => plainMs(r.cold.page.tbt)));
  lines.push('');
  lines.push(`Median of ${args.runs} runs, 1440x900, unthrottled, source \`${args.source}\`, ${args.withDates ? 'indices, data and preview groups from the with-dates fixtures' : 'every group from the backend'}.`);
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    return;
  }
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const theme of args.themes) results.push(await runTheme(browser, args, theme));
  } finally {
    await browser.close();
  }
  const md = markdown(results, args);
  process.stdout.write(`${md}\n`);
  if (args.json) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  if (args.markdown) writeFileSync(args.markdown, `${md}\n`);
  const failed = results.flatMap(failures);
  if (failed.length) {
    process.stdout.write(`\nBudget failures:\n${failed.map((f) => `- ${f}`).join('\n')}\n`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  process.stderr.write(`${err?.stack || err}\n`);
  process.exitCode = 2;
});
