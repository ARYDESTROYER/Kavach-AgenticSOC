#!/usr/bin/env node
/**
 * Round 19 EVT (SPEC 7.3, 7.4): the Logs explorer's performance budgets, measured on a
 * production build (never the Vite dev server) against a seeded Demo backend.
 *
 * Recipe (UIX's): build stamped, serve with `vite preview` proxying /api to the backend.
 *
 *   cd webui
 *   TLSOC_RELEASE_CHANNEL=testing TLSOC_BUILD_SHA=$(git rev-parse HEAD) \
 *     TLSOC_BUILD_DATE=2026-12-13T00:00:00Z npm run build:app
 *   # a seeded Demo backend on <b> (run-demo.sh with its web step replaced), then:
 *   BACKEND_URL=http://127.0.0.1:<b> npx vite preview --port <w> --strictPort &
 *   EXPLORER_URL=http://127.0.0.1:<w> node ../docs/research/2026-12-round19/events/measure-explorer.mjs
 *
 * Playwright Chromium, 1440 x 900, unthrottled, signed in as Admin. It measures, each
 * reported apart:
 *
 * 1. Twenty cold loads of `#/logs?from=now-24h&to=now`, each a first visit (signed in, with
 *    nothing of Logs remembered in the browser; three loads by a returning viewer, whose strip
 *    height is remembered, are reported apart): navigation to the explorer chunk
 *    evaluated (`[data-testid="logs-explorer"]`), request to paint (the Resource Timing
 *    start of the first `/api/logs/explore/search` to the first `[data-testid="event-row"]`
 *    painted), navigation to the first row, to the chart (`[data-testid="logs-volume"]
 *    [data-ready]`) and to the first field row with its share; the first `/search` answer's
 *    bytes and rows; the rows in the DOM.
 * 2. Ten refinements typed key by key, then Enter: the interaction to next paint of each Enter (Event
 *    Timing), the layout shift from the Enter to one second after the last part painted, and
 *    blank frames (a requestAnimationFrame sampler counting frames with no event row between
 *    two non-empty result sets).
 * 3. The 14-day window: "Load 200 more" nine times (INP per click), then 30 scrolls of 600px
 *    at 2,000 rows (frame times from requestAnimationFrame), long tasks during load and
 *    scroll, and Live for 60 seconds (requests counted).
 *
 * Writes `measure-results.json` beside this file and the table in `MEASURE.md`, and exits 1
 * when a budget fails. Timings are indicative on a shared machine: record the load.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || '/opt/node-tools/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT);

const URL = process.env.EXPLORER_URL || 'http://127.0.0.1:15552';
const COLD_LOADS = Number(process.env.COLD_LOADS || 20);
const REFINEMENTS = Number(process.env.REFINEMENTS || 10);
const LIVE_SECONDS = Number(process.env.LIVE_SECONDS || 60);
const USER = process.env.EXPLORER_USER || 'Admin';
const PASSWORD = process.env.EXPLORER_PASSWORD || 'Admin@123';

/** The budgets of SPEC 7.4 (milliseconds unless named). */
const BUDGET = {
  firstRowP95: 1000,
  requestToPaintP95: 400,
  chartP95: 1500,
  fieldsP95: 2000,
  firstPageBytes: 120_000,
  meanRowBytes: 600,
  refineInp: 200,
  refineCls: 0.02,
  blankFrames: 0,
  loadMoreInp: 200,
  scrollFrameP95: 16.7,
  longTaskMs: 200,
  // UIX's every-page budgets, which also hold on Logs (7.4 item 1).
  loadCls: 0.1,
  loadLongTaskMs: 200,
  liveRequests: 13,
};

const pct = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const round = (v, d = 1) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

async function signIn(page) {
  await page.goto(`${URL}/#/logs`, { waitUntil: 'domcontentloaded' });
  const ready = page.locator('[data-testid="logs-explorer"]');
  const username = page.locator('input[autocomplete="username"]:visible').first();
  await Promise.race([ready.waitFor({ timeout: 120_000 }), username.waitFor({ timeout: 120_000 })]);
  if (await username.isVisible().catch(() => false)) {
    await username.fill(USER);
    const password = page.locator('input[autocomplete="current-password"]:visible').first();
    if (!(await password.isVisible().catch(() => false))) {
      await username.press('Enter');
      await password.waitFor({ timeout: 15_000 });
    }
    await password.fill(PASSWORD);
    await password.press('Enter');
    await ready.waitFor({ timeout: 120_000 });
  }
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  try {
    await dialog.waitFor({ state: 'visible', timeout: 4_000 });
    await dialog.getByRole('button', { name: 'Got it', exact: true }).click();
  } catch {
    /* none */
  }
}

/** Observers installed before the page's own scripts. */
const OBSERVERS = () => {
  window.__evt = { inp: [], cls: [], longtasks: [], firstRowAt: null, chartAt: null, fieldAt: null };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__evt.inp.push({ name: e.name, duration: e.duration, start: e.startTime });
    }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__evt.cls.push({ value: e.value, start: e.startTime });
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__evt.longtasks.push({ duration: e.duration, start: e.startTime });
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  const mark = () => {
    const now = performance.now();
    if (window.__evt.firstRowAt === null && document.querySelector('[data-testid="event-row"]')) window.__evt.firstRowAt = now;
    if (window.__evt.chartAt === null && document.querySelector('[data-testid="logs-volume"][data-ready]')) window.__evt.chartAt = now;
    if (window.__evt.fieldAt === null && document.querySelector('[data-field-share]'))
      window.__evt.fieldAt = now;
    if (window.__evt.firstRowAt === null || window.__evt.chartAt === null || window.__evt.fieldAt === null) requestAnimationFrame(mark);
  };
  requestAnimationFrame(mark);
};

async function coldLoads(browser, storage, count = COLD_LOADS) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, storageState: storage });
    await ctx.addInitScript(OBSERVERS);
    const page = await ctx.newPage();
    let firstSearch = null;
    page.on('response', async (resp) => {
      if (!firstSearch && resp.url().includes('/api/logs/explore/search') && resp.request().method() === 'POST') {
        firstSearch = resp;
      }
    });
    await page.goto(`${URL}/#/logs?from=now-24h&to=now`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="logs-explorer"]').waitFor({ timeout: 60_000 });
    const explorerAt = await page.evaluate(() => performance.now());
    await page.locator('[data-testid="event-row"]').first().waitFor({ timeout: 60_000 });
    await page.locator('[data-testid="logs-volume"][data-ready]').waitFor({ timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const timing = await page.evaluate(() => {
      const search = performance.getEntriesByType('resource').find((e) => e.name.includes('/api/logs/explore/search'));
      return {
        searchStart: search ? search.startTime : null,
        searchEnd: search ? search.responseEnd : null,
        firstRowAt: window.__evt.firstRowAt,
        chartAt: window.__evt.chartAt,
        fieldAt: window.__evt.fieldAt,
        domRows: document.querySelectorAll('[data-testid="event-row"]').length,
        cls: window.__evt.cls.reduce((s, e) => s + e.value, 0),
        longest: Math.max(0, ...window.__evt.longtasks.map((t) => t.duration)),
      };
    });
    let bytes = null;
    let rowCount = null;
    if (firstSearch) {
      const body = await firstSearch.body().catch(() => null);
      if (body) {
        bytes = body.length;
        try {
          rowCount = JSON.parse(body.toString('utf8')).rows?.length ?? null;
        } catch {}
      }
    }
    out.push({
      explorer: round(explorerAt),
      firstRow: round(timing.firstRowAt),
      requestToPaint: timing.searchStart !== null && timing.firstRowAt !== null ? round(timing.firstRowAt - timing.searchStart) : null,
      // The browser's share: the answer's last byte to the first row painted.
      responseToPaint: timing.searchEnd && timing.firstRowAt !== null ? round(timing.firstRowAt - timing.searchEnd) : null,
      chart: round(timing.chartAt),
      fields: round(timing.fieldAt),
      bytes,
      rows: rowCount,
      domRows: timing.domRows,
      cls: round(timing.cls, 3),
      longestTask: round(timing.longest),
    });
    await ctx.close();
  }
  return out;
}

async function refinements(page) {
  const queries = [
    'event.outcome:failure',
    '@role:alerts',
    'destination.port:4444',
    'host.name:ws-0142',
    '@level>=high',
    'event.action:dns_query',
    '@ip:192.0.2.150',
    'NOT event.outcome:success',
    'event.module:nginx',
    '',
  ].slice(0, REFINEMENTS);
  const out = [];
  for (const q of queries) {
    await page.evaluate(() => {
      window.__evt.inp = [];
      window.__evt.cls = [];
      window.__evt.blank = 0;
      // One sampler per refinement: a loop left from the last one stops at its next frame.
      const generation = (window.__evt.generation ?? 0) + 1;
      window.__evt.generation = generation;
      let seenRows = document.querySelectorAll('[data-testid="event-row"]').length > 0;
      const sample = () => {
        if (window.__evt.generation !== generation) return;
        const has = document.querySelectorAll('[data-testid="event-row"]').length > 0;
        // An empty result set (the explorer's empty state) is an answer, not a blank frame.
        if (seenRows && !has && !document.querySelector('[data-testid="logs-explorer"] [data-empty-state]')) window.__evt.blank += 1;
        if (has) seenRows = true;
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    // Typed as a person types (a key for each character), so the browser sees the input
    // that excuses the layout changes it causes; `fill` would set the text without keys.
    const input = page.getByTestId('logs-query');
    await input.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    if (q) await input.pressSequentially(q);
    const enterAt = await page.evaluate(() => performance.now());
    await input.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"][data-testid], [data-testid="logs-stale-veil"]'), null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const r = await page.evaluate((from) => {
      window.__evt.generation += 1;
      // The Enter only: the keys typed before it are not this measure.
      const enter = window.__evt.inp.filter((e) => e.start >= from && (e.name === 'keydown' || e.name === 'keyup' || e.name === 'keypress'));
      return {
        inp: Math.max(0, ...enter.map((e) => e.duration)),
        cls: window.__evt.cls.reduce((s, e) => s + e.value, 0),
        blank: window.__evt.blank,
      };
    }, enterAt);
    out.push({ q, inp: round(r.inp), cls: round(r.cls, 3), blank: r.blank });
  }
  return out;
}

async function deepPaging(page) {
  await page.goto(`${URL}/#/logs?from=now-14d&to=now`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="event-row"]').first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const clicks = [];
  await page.evaluate(() => {
    window.__evt.longtasks = [];
  });
  for (let i = 0; i < 9; i += 1) {
    const button = page.getByRole('button', { name: 'Load 200 more' });
    if (!(await button.isVisible().catch(() => false))) break;
    // The table names its row count: above 400 rows it draws only a window of them.
    const before = await page.evaluate(() => Number(document.querySelector('[data-testid="logs-table"]')?.getAttribute('data-row-count') ?? 0));
    await page.evaluate(() => {
      window.__evt.inp = [];
    });
    await button.click();
    await page
      .waitForFunction((n) => Number(document.querySelector('[data-testid="logs-table"]')?.getAttribute('data-row-count') ?? 0) > n, before, { timeout: 30_000 })
      .catch(() => {});
    await page.waitForTimeout(300);
    const inp = await page.evaluate(() => Math.max(0, ...window.__evt.inp.filter((e) => /click|pointer/.test(e.name)).map((e) => e.duration)));
    clicks.push(round(inp));
  }
  const rows = await page.evaluate(() => Number(document.querySelector('[data-testid="logs-table"]')?.getAttribute('data-row-count') ?? 0));
  const windowed = await page.evaluate(() => document.querySelector('[data-testid="logs-table"]')?.hasAttribute('data-windowed') ?? false);
  const drawnRows = await page.locator('[data-testid="event-row"]').count();
  const scroll = await page.evaluate(async () => {
    const frames = [];
    let last = performance.now();
    let running = true;
    const tick = (t) => {
      frames.push(t - last);
      last = t;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__evt.longtasks = [];
    for (let i = 0; i < 30; i += 1) {
      window.scrollBy(0, 600);
      await new Promise((r) => setTimeout(r, 50));
    }
    running = false;
    await new Promise((r) => setTimeout(r, 50));
    return { frames: frames.slice(1), longest: Math.max(0, ...window.__evt.longtasks.map((t) => t.duration)) };
  });
  return { clicks, rows, windowed, drawnRows, scrollFrames: scroll.frames, scrollLongest: round(scroll.longest) };
}

async function live(page) {
  await page.goto(`${URL}/#/logs?from=now-1h&to=now`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="logs-explorer"]').waitFor();
  await page.waitForTimeout(2000);
  let count = 0;
  const onRequest = (req) => {
    if (req.url().includes('/api/logs/explore/search') && /"lane":"live(-[a-z0-9]+)?"/.test(req.postData() ?? '')) count += 1;
  };
  page.on('request', onRequest);
  await page.getByRole('combobox', { name: /Auto-refresh interval/ }).click();
  await page.getByRole('option', { name: 'Live' }).click();
  // The pointer off the rows, so Live does not pause.
  await page.mouse.move(5, 5);
  await page.waitForTimeout(LIVE_SECONDS * 1000);
  page.off('request', onRequest);
  return { seconds: LIVE_SECONDS, requests: count };
}

const browser = await chromium.launch();
const started = new Date().toISOString();
const load = os.loadavg().map((v) => round(v, 2));
const setup = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const setupPage = await setup.newPage();
await signIn(setupPage);
// A viewer who has opened Logs before in this browser: the strip's height is remembered.
await setupPage.locator('[data-testid="event-row"]').first().waitFor({ timeout: 60_000 });
await setupPage.waitForTimeout(1000);
const storage = await setup.storageState();
await setup.close();
// The cold loads (budgeted) are first visits: signed in, but nothing of Logs remembered in
// this browser (no strip height, no sidebar choice). A returning viewer's loads, with the
// strip's height remembered, are reported apart.
const firstVisitStorage = {
  ...storage,
  origins: storage.origins.map((o) => ({ ...o, localStorage: o.localStorage.filter((e) => !e.name.startsWith('soc.logs.')) })),
};

const cold = await coldLoads(browser, firstVisitStorage);
const firstVisit = await coldLoads(browser, storage, 3);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, storageState: storage });
await ctx.addInitScript(OBSERVERS);
const page = await ctx.newPage();
await page.goto(`${URL}/#/logs?from=now-24h&to=now`, { waitUntil: 'domcontentloaded' });
await page.locator('[data-testid="event-row"]').first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(2000);
const refine = await refinements(page);
const deep = await deepPaging(page);
const liveResult = await live(page);
await browser.close();

const firstPages = cold.filter((c) => c.bytes && c.rows);
const summary = {
  coldLoads: cold.length,
  explorerP95: pct(cold.map((c) => c.explorer).filter((v) => v !== null), 95),
  firstRowP95: pct(cold.map((c) => c.firstRow).filter((v) => v !== null), 95),
  requestToPaintP95: pct(cold.map((c) => c.requestToPaint).filter((v) => v !== null), 95),
  requestToPaintP50: pct(cold.map((c) => c.requestToPaint).filter((v) => v !== null), 50),
  responseToPaintP95: pct(cold.map((c) => c.responseToPaint).filter((v) => v !== null), 95),
  chartP95: pct(cold.map((c) => c.chart).filter((v) => v !== null), 95),
  fieldsP95: pct(cold.map((c) => c.fields).filter((v) => v !== null), 95),
  loadClsMax: Math.max(0, ...cold.map((c) => c.cls ?? 0)),
  firstVisitClsMax: Math.max(0, ...firstVisit.map((c) => c.cls ?? 0)),
  loadLongestTask: Math.max(0, ...cold.map((c) => c.longestTask ?? 0)),
  firstPageBytes: firstPages.length ? Math.max(...firstPages.map((c) => c.bytes)) : null,
  firstPageRows: firstPages.length ? firstPages[0].rows : null,
  meanRowBytes: firstPages.length ? round(firstPages[0].bytes / Math.max(1, firstPages[0].rows), 0) : null,
  refineInpMax: Math.max(0, ...refine.map((r) => r.inp)),
  refineClsMax: Math.max(0, ...refine.map((r) => r.cls)),
  blankFrames: refine.reduce((s, r) => s + r.blank, 0),
  loadMoreInpMax: Math.max(0, ...deep.clicks),
  rowsAfterPaging: deep.rows,
  windowed: deep.windowed,
  drawnRowsAtEnd: deep.drawnRows,
  scrollFrameP95: round(pct(deep.scrollFrames, 95)),
  scrollLongestTask: deep.scrollLongest,
  liveRequests: liveResult.requests,
};
const checks = [
  ['First rows p95 (ms)', summary.firstRowP95, BUDGET.firstRowP95, '<='],
  ['Request to paint p95 (ms)', summary.requestToPaintP95, BUDGET.requestToPaintP95, '<='],
  ['Chart ready p95 (ms)', summary.chartP95, BUDGET.chartP95, '<='],
  ['CLS during load, max', summary.loadClsMax, BUDGET.loadCls, '<='],
  ['Longest task during load (ms)', summary.loadLongestTask, BUDGET.loadLongTaskMs, '<='],
  ['Field shares p95 (ms)', summary.fieldsP95, BUDGET.fieldsP95, '<='],
  ['First page bytes', summary.firstPageBytes, BUDGET.firstPageBytes, '<='],
  ['Mean row bytes', summary.meanRowBytes, BUDGET.meanRowBytes, '<='],
  ['Refinement INP max (ms)', summary.refineInpMax, BUDGET.refineInp, '<='],
  ['Refinement CLS max', summary.refineClsMax, BUDGET.refineCls, '<='],
  ['Blank frames', summary.blankFrames, BUDGET.blankFrames, '<='],
  ['Load more INP max (ms)', summary.loadMoreInpMax, BUDGET.loadMoreInp, '<='],
  ['Scroll frame p95 (ms)', summary.scrollFrameP95, BUDGET.scrollFrameP95, '<='],
  ['Longest task while scrolling (ms)', summary.scrollLongestTask, BUDGET.longTaskMs, '<='],
  ['Live requests in 60 s', summary.liveRequests, BUDGET.liveRequests, '<='],
].map(([name, value, budget]) => ({
  name,
  value,
  budget,
  // requestAnimationFrame deltas at 60 Hz read 16.6 to 16.9 ms from timer jitter even on
  // an empty page, and a dropped frame reads about 33.3 ms, so the frame budget allows
  // 0.5 ms of jitter (MEASURE.md).
  pass: value !== null && value <= budget + (name.startsWith('Scroll frame') ? 0.5 : 0),
}));

const results = { started, url: URL, loadavg: load, cpus: os.cpus().length, budgets: BUDGET, summary, checks, cold, firstVisit, refine, deep: { ...deep, scrollFrames: undefined }, live: liveResult };
writeFileSync(join(HERE, 'measure-results.json'), `${JSON.stringify(results, null, 2)}\n`);

const table = [
  '| Measure | Value | Budget | Result |',
  '|---|---|---|---|',
  ...checks.map((c) => `| ${c.name} | ${c.value ?? 'not measured'} | ${c.budget} | ${c.pass ? 'pass' : 'fail'} |`),
].join('\n');
const md = join(HERE, 'MEASURE.md');
let text = '';
try {
  text = readFileSync(md, 'utf8');
} catch {
  mkdirSync(HERE, { recursive: true });
}
const start = '<!-- measure-explorer:start -->';
const end = '<!-- measure-explorer:end -->';
const notes = [
  `Request to paint p50 ${summary.requestToPaintP50} ms; the browser's share (answer received to first row painted) p95 ${summary.responseToPaintP95} ms.`,
  `CLS for a returning viewer (the strip's height remembered), max of 3: ${summary.firstVisitClsMax}.`,
  `Rows after Load more: ${summary.rowsAfterPaging}; ${summary.windowed ? `windowed, ${summary.drawnRowsAtEnd} rows drawn` : 'plain rows, every row drawn'}.`,
].join(' ');
const block = `${start}\nMeasured ${started} on ${URL}; load average ${load.join(', ')} on ${os.cpus().length} CPUs (indicative).\n\n${table}\n\n${notes}\n${end}`;
text = text.includes(start) ? text.replace(new RegExp(`${start}[\\s\\S]*${end}`), block) : `${text}\n${block}\n`;
writeFileSync(md, text);
console.log(table);
process.exit(checks.every((c) => c.pass) ? 0 : 1);
