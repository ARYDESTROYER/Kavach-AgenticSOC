#!/usr/bin/env node
/**
 * Round 20 (LOGS SPEC 6.5): smoothness, axe and reduced motion for the screens LOGS part 2 adds:
 * the AI investigation tab with "What the investigator read" and Settings, Advanced,
 * "Investigator log access". It reuses the Round 19 measures and budgets
 * (`docs/research/2026-12-round19/ui/measure-smoothness.mjs`, the "every page" column): layout
 * shift, the longest task and total blocking time on a cold load, and interaction to next paint
 * on the run picker, the row disclosure and the Settings switch.
 *
 * Run it against a production build served with `vite preview` in front of a seeded Demo, after
 * at least one investigation of the case has read all sources (the Demo's cross-source case,
 * reinvestigated), so the run picker has two runs:
 *
 *   node docs/research/2026-12-round20/logs/measure-reads.mjs \
 *     --url http://127.0.0.1:4173 --case demo-00000539-0036 --runs 5 --out reads.json
 *
 * Playwright comes from `/opt/node-tools/node_modules/playwright` (or `PLAYWRIGHT`), axe-core
 * from `webui/node_modules`. It signs in as the Demo's Admin. It writes nothing to the product:
 * the Settings switch is turned on and off again without saving.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright');
const AXE = readFileSync(resolve(ROOT, 'webui/node_modules/axe-core/axe.min.js'), 'utf8');

/** The Round 19 "every page" budgets (unthrottled). */
const BUDGETS = { cls: 0.1, longTask: 200, tbt: 150, inp: 200 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

function parseArgs(argv) {
  const out = { url: 'http://127.0.0.1:4173', caseId: 'demo-00000539-0036', runs: 5, out: null, user: 'Admin', password: 'Admin@123' };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url') out.url = argv[++i];
    else if (arg === '--case') out.caseId = argv[++i];
    else if (arg === '--runs') out.runs = Number(argv[++i]);
    else if (arg === '--out') out.out = argv[++i];
    else if (arg === '--user') out.user = argv[++i];
    else if (arg === '--password') out.password = argv[++i];
  }
  return out;
}

const INIT = `(() => {
  const s = { shifts: [], long: [], events: [] };
  window.__perf = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) s.events.push({ id: e.interactionId, d: e.duration, t: e.startTime }); }).observe({ type: 'event', durationThreshold: 16, buffered: true }); } catch {}
  // When the reads module first appears, so the shift during its load is told apart.
  s.readsAt = null;
  const watch = new MutationObserver(() => {
    if (s.readsAt === null && document.querySelector('[data-testid="investigation-reads"]')) {
      s.readsAt = performance.now();
      watch.disconnect();
    }
  });
  document.addEventListener('DOMContentLoaded', () => watch.observe(document.body, { childList: true, subtree: true }));
})();`;

const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

async function signIn(browser, args) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${args.url}/#/whats_new`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  await user.waitFor({ timeout: 60_000 });
  await user.fill(args.user);
  await user.press('Enter');
  const pass = page.locator('input[type="password"]:visible').first();
  await pass.waitFor({ timeout: 15_000 });
  await pass.fill(args.password);
  await pass.press('Enter');
  await page.locator('main h1').first().waitFor({ timeout: 60_000 });
  await dismissWhatsNew(page, 6000);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function dismissWhatsNew(page, wait = 1500) {
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  await dialog.waitFor({ timeout: wait }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
  }
}

async function freshPage(browser, state, theme, reducedMotion = 'no-preference') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: state, colorScheme: theme, reducedMotion });
  await ctx.addInitScript(`try { localStorage.setItem('soc.theme', ${JSON.stringify(theme)}); } catch {}`);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  return { ctx, page };
}

/** Layout shift, the longest task and total blocking time since navigation start. */
async function loadFigures(page) {
  return page.evaluate(() => {
    const s = window.__perf;
    const cls = s.shifts.reduce((a, x) => a + x.v, 0);
    const readsCls = s.readsAt === null ? null : s.shifts.filter((x) => x.t >= s.readsAt).reduce((a, x) => a + x.v, 0);
    const longTask = s.long.reduce((a, x) => Math.max(a, x.d), 0);
    const tbt = s.long.reduce((a, x) => a + Math.max(0, x.d - 50), 0);
    return { cls, readsCls, longTask, tbt };
  });
}

async function inpSince(page, t0) {
  return page.evaluate((from) => {
    const by = new Map();
    for (const e of window.__perf.events) if (e.t >= from) by.set(e.id, Math.max(by.get(e.id) || 0, e.d));
    return by.size ? Math.max(...by.values()) : 0;
  }, t0);
}

async function openCase(page, args) {
  await page.goto(`${args.url}/#/case_manager?caseId=${encodeURIComponent(args.caseId)}&tab=investigation`, { waitUntil: 'domcontentloaded' });
  await dismissWhatsNew(page);
  await page.locator('[data-testid="investigation-reads"] [data-testid="read-row"]').first().waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="investigation-reads"] [aria-busy="true"]'), null, { timeout: 15_000 });
  await page.waitForTimeout(1500);
}

async function openSettings(page, args) {
  await page.goto(`${args.url}/#/settings?s=advanced&a=advanced-investigator-logs`, { waitUntil: 'domcontentloaded' });
  await dismissWhatsNew(page);
  await page.locator('#advanced-investigator-logs').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
}

async function runAxe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async (tags) => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
  }, AXE_TAGS);
}

async function measureTheme(browser, state, args, theme) {
  const out = { caseLoad: [], settingsLoad: [], inpPicker: [], inpDisclosure: [], inpSwitch: [] };
  for (let run = 0; run < args.runs; run += 1) {
    // The AI investigation tab: cold load, then the row disclosure, then the run picker.
    {
      const { ctx, page } = await freshPage(browser, state, theme);
      await openCase(page, args);
      out.caseLoad.push(await loadFigures(page));
      const row = page.locator('[data-testid="read-row"]').first();
      const toggle = row.getByRole('button', { name: /Query|Details/ });
      let t0 = await page.evaluate(() => performance.now());
      await toggle.click();
      await page.locator('[data-testid="read-details"]').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(400);
      out.inpDisclosure.push(await inpSince(page, t0));
      const picker = page.getByRole('combobox', { name: 'Investigation run' });
      if (await picker.count()) {
        t0 = await page.evaluate(() => performance.now());
        await picker.click();
        const options = page.getByRole('option');
        await options.first().waitFor({ timeout: 10_000 });
        await options.nth(1).click();
        await page.waitForFunction(() => !document.querySelector('[data-testid="investigation-reads"] [aria-busy="true"]'), null, { timeout: 15_000 });
        await page.waitForTimeout(600);
        out.inpPicker.push(await inpSince(page, t0));
      }
      await ctx.close();
    }
    // Settings, Advanced: cold load, then the switch (turned back off; nothing is saved).
    {
      const { ctx, page } = await freshPage(browser, state, theme);
      await openSettings(page, args);
      out.settingsLoad.push(await loadFigures(page));
      const sw = page.getByRole('switch', { name: /Read all log sources during investigations/ });
      const t0 = await page.evaluate(() => performance.now());
      await sw.click();
      await page.waitForTimeout(500);
      out.inpSwitch.push(await inpSince(page, t0));
      await sw.click();
      await ctx.close();
    }
  }
  const pick = (xs, key) => median(xs.map((x) => (key ? x[key] : x)));
  return {
    caseLoad: { cls: pick(out.caseLoad, 'cls'), readsCls: pick(out.caseLoad, 'readsCls'), longTask: pick(out.caseLoad, 'longTask'), tbt: pick(out.caseLoad, 'tbt') },
    settingsLoad: { cls: pick(out.settingsLoad, 'cls'), longTask: pick(out.settingsLoad, 'longTask'), tbt: pick(out.settingsLoad, 'tbt') },
    inp: { picker: pick(out.inpPicker), disclosure: pick(out.inpDisclosure), settingsSwitch: pick(out.inpSwitch) },
    runs: out,
  };
}

async function axeTheme(browser, state, args, theme) {
  const out = {};
  const { ctx, page } = await freshPage(browser, state, theme);
  await openCase(page, args);
  out.caseV2 = await runAxe(page);
  await page.locator('[data-testid="read-row"]').first().getByRole('button', { name: /Query|Details/ }).click();
  await page.waitForTimeout(400);
  out.caseV2Open = await runAxe(page);
  const picker = page.getByRole('combobox', { name: 'Investigation run' });
  if (await picker.count()) {
    await picker.click();
    await page.getByRole('option').nth(1).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="investigation-reads"] [aria-busy="true"]'), null, { timeout: 15_000 });
    await page.waitForTimeout(600);
    out.caseV1 = await runAxe(page);
  }
  await openSettings(page, args);
  out.settingsOff = await runAxe(page);
  await page.getByRole('switch', { name: /Read all log sources during investigations/ }).click();
  await page.waitForTimeout(500);
  out.settingsOn = await runAxe(page);
  await ctx.close();
  return out;
}

/** With reduced motion, nothing in the reads module animates a transform: every element's
 *  transform is sampled each frame for 400 ms from the click that opens a row's disclosure, and
 *  an element that shows a value between its first and its last one was moving. */
async function reducedMotion(browser, state, args, preference = 'reduce') {
  const { ctx, page } = await freshPage(browser, state, 'light', preference);
  await openCase(page, args);
  const toggle = page.locator('[data-testid="read-row"]').first().getByRole('button', { name: /Query|Details/ });
  await page.evaluate(() => {
    const root = document.querySelector('[data-testid="investigation-reads"]');
    const seen = new Map();
    const sample = () => {
      for (const el of root.querySelectorAll('*')) {
        const v = getComputedStyle(el).transform;
        const list = seen.get(el) || [];
        if (list[list.length - 1] !== v) list.push(v);
        seen.set(el, list);
      }
    };
    window.__motion = { seen, sample, until: 0 };
    const loop = () => {
      sample();
      if (performance.now() < window.__motion.until) requestAnimationFrame(loop);
    };
    window.__motion.start = () => {
      window.__motion.until = performance.now() + 400;
      requestAnimationFrame(loop);
    };
  });
  await page.evaluate(() => window.__motion.start());
  await toggle.click();
  await page.waitForTimeout(600);
  const moving = await page.evaluate(() => [...window.__motion.seen.values()].filter((list) => list.length > 2).length);
  await ctx.close();
  return { transformTransitions: moving };
}

async function main() {
  const args = parseArgs(process.argv);
  const browser = await chromium.launch();
  const state = await signIn(browser, args);
  const report = { at: new Date().toISOString(), url: args.url, caseId: args.caseId, runs: args.runs, budgets: BUDGETS, timing: {}, axe: {}, reducedMotion: null };
  for (const theme of ['light', 'dark']) {
    report.timing[theme] = await measureTheme(browser, state, args, theme);
    report.axe[theme] = await axeTheme(browser, state, args, theme);
  }
  report.reducedMotion = await reducedMotion(browser, state, args);
  // The control: without the preference the chevron turns, so the sampler must see it move.
  report.reducedMotion.control = (await reducedMotion(browser, state, args, 'no-preference')).transformTransitions;
  await browser.close();
  const failures = [];
  for (const [theme, t] of Object.entries(report.timing)) {
    for (const [where, f] of [['case', t.caseLoad], ['settings', t.settingsLoad]]) {
      for (const k of ['cls', 'readsCls', 'longTask', 'tbt']) if (f[k] != null && f[k] > BUDGETS[k === 'readsCls' ? 'cls' : k]) failures.push(`${theme} ${where} ${k} ${f[k]}`);
    }
    for (const [k, v] of Object.entries(t.inp)) if (v !== null && v > BUDGETS.inp) failures.push(`${theme} inp ${k} ${v}`);
  }
  for (const [theme, screens] of Object.entries(report.axe)) {
    for (const [screen, violations] of Object.entries(screens)) {
      for (const v of violations) failures.push(`${theme} axe ${screen} ${v.id} (${v.impact}, ${v.nodes})`);
    }
  }
  if (report.reducedMotion.transformTransitions) failures.push(`reduced motion: ${report.reducedMotion.transformTransitions} moving elements`);
  if (!report.reducedMotion.control) failures.push('reduced motion control saw no motion: the sampler did not run');
  report.failures = failures;
  const text = JSON.stringify(report, null, 2);
  if (args.out) writeFileSync(args.out, text);
  for (const [theme, t] of Object.entries(report.timing)) {
    const f = (x, d = 0) => (x === null ? 'n/a' : x.toFixed(d));
    console.log(`${theme}: case CLS ${f(t.caseLoad.cls, 3)} (during the reads load ${f(t.caseLoad.readsCls, 3)}) longest task ${f(t.caseLoad.longTask)} TBT ${f(t.caseLoad.tbt)} | settings CLS ${f(t.settingsLoad.cls, 3)} longest task ${f(t.settingsLoad.longTask)} TBT ${f(t.settingsLoad.tbt)} | INP picker ${f(t.inp.picker)} disclosure ${f(t.inp.disclosure)} switch ${f(t.inp.settingsSwitch)}`);
  }
  for (const [theme, screens] of Object.entries(report.axe)) {
    console.log(`axe ${theme}: ${Object.entries(screens).map(([s, v]) => `${s} ${v.length}`).join(', ')}`);
  }
  console.log(`reduced motion: ${report.reducedMotion.transformTransitions} moving elements (control without the preference: ${report.reducedMotion.control})`);
  console.log(failures.length ? `FAIL\n${failures.join('\n')}` : 'all within budget, axe 0');
  process.exit(failures.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
