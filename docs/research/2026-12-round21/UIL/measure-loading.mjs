#!/usr/bin/env node
/**
 * Measure the Console's loading language (Round 21, package UIL; the UIL SPEC section 13.4).
 *
 * Target: a production build served with `vite preview` in front of a seeded Demo backend,
 * never the Vite dev server. It runs outside the build and the npm dependency graph, like
 * the Round 19 smoothness script beside it in the round 19 folder, and loads Playwright from
 * its resolution path, else `PLAYWRIGHT_MODULE`, else the shared node tools folder.
 *
 *   node measure-loading.mjs --url <console> --user <account> [options]
 *
 * The password is read from `MEASURE_PASSWORD`; the script exits with a message when it, the
 * address or the account is missing (UIL-D22). Nothing is written to the backend: the theme
 * is set by rewriting the preferences responses in the browser (`prefs/effective`, which the
 * Console's colour mode follows, and `prefs/user`), with the device's stored choice and the
 * colour scheme set to match, and the run stops unless the page draws that theme; the
 * `no-trials` scenario answers the trials read with an empty list in the browser.
 *
 * For every page it navigates from a settled page by a hash change, with every API response
 * held for `--api-delay` ms and every lazy script chunk for `--chunk-delay` ms, and samples
 * each animation frame until the page is ready plus 500 ms (at most 8 s):
 *
 *   marks     moving loading marks visible in one frame: `[data-testid=console-loading-glyph]`,
 *             `[data-testid=loading-bar-indicator]` and elements with `animate-spin`,
 *             `console-spin`, `animate-pulse` or `motion-safe:animate-pulse`, excluding
 *             anything inside or carrying `[data-live-marker]`, `[data-motion=pulse]`,
 *             `.chat-activity` or `.chat-brand-ring`
 *   words     visible text nodes starting with "Loading" in one frame
 *   chain     the `layout="page"` loaders seen, in order: a route fallback by its page id
 *             (`route` on a build that predates the id), any other one as `inner`
 *   CLS       layout shifts without recent input from the hash change to 5 s
 *
 * Visible: a box at least 2 px wide and tall, not clipped below that (by `clip`, `clip-path`
 * or `sr-only` on it or an ancestor), computed visibility visible, and the product of its own
 * and its ancestors' opacity at least 0.05.
 *
 * Budgets (exit code 1 when one fails): marks at most 1, words at most 2, only the route
 * fallback of the page navigated to in the chain, CLS at most 0.05.
 *
 * Options:
 *   --url <console>          required
 *   --user <account>         required (password from MEASURE_PASSWORD)
 *   --pages <ids>            limit the pages (ids from PAGES below)
 *   --themes light,dark      themes to run
 *   --api-delay 1400         ms each API response is held
 *   --chunk-delay 700        ms each lazy script chunk is held
 *   --viewport 1440x900      or 390x844
 *   --scenario default       or no-trials (the trials read answers an empty list)
 *   --label <text>           a label for the run ("before", "after")
 *   --out <file.json>        write the JSON report
 *   --markdown <file.md>     write the markdown tables
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const PAGES = [
  ['overview', '#/overview'],
  ['dashboards', '#/dashboards'],
  ['standup', '#/standup'],
  ['cases', '#/cases'],
  ['case_manager', '#/case_manager'],
  ['campaigns', '#/campaigns'],
  ['logs', '#/logs'],
  ['chat', '#/chat'],
  ['investigate', '#/investigate'],
  ['reports', '#/reports'],
  ['hunts', '#/hunts'],
  ['approvals', '#/approvals'],
  ['knowledge', '#/knowledge'],
  ['runbooks', '#/runbooks'],
  ['memory', '#/memory'],
  ['personas', '#/personas'],
  ['metrics', '#/metrics'],
  ['team', '#/team'],
  ['effectiveness', '#/effectiveness'],
  ['cost', '#/cost'],
  ['models', '#/models'],
  ['baseline', '#/baseline'],
  ['batchjobs', '#/batchjobs'],
  ['inbox', '#/inbox'],
  ['whats_new', '#/whats_new'],
  ['sources', '#/sources'],
  // A source page opened by its address (integration review EXP-2): its route outline is the
  // Sources route's, so the chain check takes `sources` as this page's own route fallback.
  ['source_page', '#/sources?sourceId=demo-elastic&tab=overview', 'sources'],
  ['audit', '#/audit'],
  ['tuning', '#/tuning'],
  ['settings', '#/settings'],
  ['users', '#/users'],
  ['roles', '#/roles'],
  ['account', '#/account'],
];

const BUDGETS = { marks: 1, words: 2, cls: 0.05 };

function parseArgs(argv) {
  const out = {
    url: null,
    user: null,
    pages: null,
    themes: ['light', 'dark'],
    apiDelay: 1400,
    chunkDelay: 700,
    viewport: { width: 1440, height: 900 },
    scenario: 'default',
    label: 'run',
    out: null,
    markdown: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--url') out.url = next().replace(/\/$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--pages') out.pages = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--themes') out.themes = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--api-delay') out.apiDelay = Number(next());
    else if (arg === '--chunk-delay') out.chunkDelay = Number(next());
    else if (arg === '--viewport') {
      const [w, h] = next().split('x').map(Number);
      out.viewport = { width: w, height: h };
    } else if (arg === '--scenario') out.scenario = next();
    else if (arg === '--label') out.label = next();
    else if (arg === '--out') out.out = next();
    else if (arg === '--markdown') out.markdown = next();
    else throw new Error(`unknown option ${arg}`);
  }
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

/** The sampler, installed before any page script runs. */
const INIT = `(() => {
  const s = { shifts: [], frames: [], chain: [], worstWords: [], start: 0, running: false };
  window.__uilMeasure = s;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) s.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  const LIVE = '[data-live-marker], [data-motion="pulse"], .chat-activity, .chat-brand-ring';
  const MARKS = '[data-testid="console-loading-glyph"], [data-testid="loading-bar-indicator"], .animate-spin, .console-spin, .animate-pulse, [class*="motion-safe:animate-pulse"]';
  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    let opacity = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (n === el && cs.visibility !== 'visible') return false;
      if (cs.display === 'none') return false;
      if (n.classList && n.classList.contains('sr-only')) return false;
      if (cs.clipPath && cs.clipPath !== 'none' && n !== document.documentElement) {
        const cr = n.getBoundingClientRect();
        if (cr.width < 2 || cr.height < 2) return false;
      }
      if (cs.clip && cs.clip !== 'auto') return false;
      opacity *= Number(cs.opacity || 1);
    }
    return opacity >= 0.05;
  }
  function sample() {
    const marks = Array.from(document.querySelectorAll(MARKS)).filter((el) => !el.closest(LIVE) && visible(el));
    const texts = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent || '').trim();
      if (!text.startsWith('Loading')) continue;
      if (visible(n.parentElement)) texts.push(text.slice(0, 60));
    }
    const words = texts.length;
    if (words > s.worstWords.length) s.worstWords = texts;
    for (const el of document.querySelectorAll('[data-loading-layout="page"]')) {
      // A build before Round 21 marks its route fallback by test id only.
      const host = el.closest('[data-route-fallback], [data-testid="route-loading-fallback"]');
      const id = host ? host.getAttribute('data-route-fallback') || 'route' : 'inner';
      const last = s.chain[s.chain.length - 1];
      if (last !== id) s.chain.push(id);
    }
    s.frames.push({ t: performance.now() - s.start, marks: marks.length, words });
    if (s.running) requestAnimationFrame(sample);
  }
  window.__uilStart = () => {
    s.frames = []; s.chain = []; s.worstWords = []; s.start = performance.now(); s.running = true;
    requestAnimationFrame(sample);
  };
  window.__uilStop = () => {
    s.running = false;
    const cls = s.shifts.filter((x) => x.t >= s.start && x.t <= s.start + 5000).reduce((a, x) => a + x.v, 0);
    return {
      marks: s.frames.reduce((m, f) => Math.max(m, f.marks), 0),
      words: s.frames.reduce((m, f) => Math.max(m, f.words), 0),
      chain: s.chain.slice(),
      wordTexts: s.worstWords.slice(),
      cls,
      frames: s.frames.length,
    };
  };
  window.__uilReady = () => {
    const main = document.querySelector('main') || document.body;
    return !document.querySelector('[data-loading-layout]') && !main.querySelector('[aria-busy="true"]');
  };
})();`;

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

async function signIn(page, args, password) {
  await page.goto(`${args.url}/#/whats_new`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  const shell = page.getByTestId('release-badge');
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(args.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(password);
    await pass.press('Enter');
    await shell.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  await dismissWelcome(page);
}

/** Hold API responses and lazy chunks; rewrite the theme; the no-trials scenario. */
async function installRoutes(context, args, theme) {
  const state = { delaying: false };
  await context.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (args.scenario === 'no-trials' && /\/api\/runbook-trials(\?|$)/.test(url)) {
      if (state.delaying) await new Promise((r) => setTimeout(r, args.apiDelay));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ trials: [], running: 0, max_active_trials: 3, cost_withheld: false }),
      });
      return;
    }
    // The Console reads the resolved cascade (`prefs/effective`) for its colour mode; the
    // account preferences (`prefs/user`) feed the Appearance picker. Both carry the theme.
    if (/\/api\/prefs\/(user|effective)$/.test(url) && route.request().method() === 'GET') {
      const res = await route.fetch();
      let body = await res.text();
      try {
        const json = JSON.parse(body);
        if (json && typeof json === 'object') {
          if (json.prefs && typeof json.prefs === 'object') json.prefs.theme_mode = theme;
          else json.theme_mode = theme;
          body = JSON.stringify(json);
        }
      } catch {
        /* keep the body */
      }
      await route.fulfill({ response: res, body });
      return;
    }
    if (state.delaying && !/\/api\/(events|auth\/)/.test(url)) await new Promise((r) => setTimeout(r, args.apiDelay));
    await route.continue().catch(() => {});
  });
  await context.route('**/assets/*.js', async (route) => {
    if (state.delaying) await new Promise((r) => setTimeout(r, args.chunkDelay));
    await route.continue().catch(() => {});
  });
  return state;
}

async function measurePage(page, state, args, id, hash) {
  const start = id === 'whats_new' ? '#/memory' : '#/whats_new';
  state.delaying = false;
  await page.evaluate((h) => {
    window.location.hash = h;
  }, start);
  await page.waitForFunction(() => window.__uilReady(), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  state.delaying = true;
  await page.evaluate((h) => {
    window.__uilStart();
    window.location.hash = h;
  }, hash);
  const t0 = Date.now();
  await page.waitForTimeout(300);
  while (Date.now() - t0 < 8_000) {
    if (await page.evaluate(() => window.__uilReady()).catch(() => false)) break;
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(500);
  const remaining = 5_000 - (Date.now() - t0);
  if (remaining > 0) await page.waitForTimeout(remaining);
  const out = await page.evaluate(() => window.__uilStop());
  state.delaying = false;
  return out;
}

function failuresOf(id, res, route = id) {
  const out = [];
  if (res.marks > BUDGETS.marks) out.push(`${id}: ${res.marks} moving marks in one frame`);
  if (res.words > BUDGETS.words) out.push(`${id}: ${res.words} Loading words in one frame`);
  const foreign = res.chain.filter((c) => c !== route && c !== 'route');
  if (foreign.length) out.push(`${id}: page loaders ${res.chain.join(' then ')}`);
  if (res.cls > BUDGETS.cls) out.push(`${id}: CLS ${res.cls.toFixed(3)}`);
  return out;
}

function markdown(report) {
  const lines = [`## ${report.label} (${report.viewport}, ${report.scenario})`, ''];
  for (const [theme, rows] of Object.entries(report.results)) {
    lines.push(`### ${theme}`, '', '| Page | Marks | Words | Page loaders | CLS |', '|---|---|---|---|---|');
    for (const [id, r] of Object.entries(rows)) {
      lines.push(`| ${id} | ${r.marks} | ${r.words} | ${r.chain.join(', ') || 'none'} | ${r.cls.toFixed(3)} |`);
    }
    lines.push('');
  }
  lines.push(report.failures.length ? `Failures: ${report.failures.join('; ')}.` : 'Every budget passes.', '');
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const password = process.env.MEASURE_PASSWORD;
  if (!args.url || !args.user || !password) {
    process.stderr.write('Pass --url and --user, and set MEASURE_PASSWORD.\n');
    process.exit(2);
  }
  const pages = args.pages ? PAGES.filter(([id]) => args.pages.includes(id)) : PAGES;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const report = {
    at: new Date().toISOString(),
    label: args.label,
    viewport: `${args.viewport.width}x${args.viewport.height}`,
    scenario: args.scenario,
    apiDelay: args.apiDelay,
    chunkDelay: args.chunkDelay,
    budgets: BUDGETS,
    results: {},
    failures: [],
  };
  try {
    for (const theme of args.themes) {
      const context = await browser.newContext({ viewport: args.viewport, colorScheme: theme });
      await context.addInitScript(INIT);
      // The device's stored choice, before the first paint, as the theme picker writes it.
      await context.addInitScript((mode) => {
        try {
          window.localStorage.setItem('soc.theme', mode);
        } catch {
          /* storage may be blocked */
        }
      }, theme);
      const state = await installRoutes(context, args, theme);
      const page = await context.newPage();
      await signIn(page, args, password);
      // Measure the theme asked for, or stop: a light run drawn dark would read as light.
      const themed = await page
        .waitForFunction((mode) => document.documentElement.classList.contains('dark') === (mode === 'dark'), theme, {
          timeout: 15_000,
        })
        .then(() => true)
        .catch(() => false);
      if (!themed) {
        await context.close();
        throw new Error(`the Console did not render the ${theme} theme; no ${theme} reading was taken`);
      }
      report.results[theme] = {};
      for (const [id, hash, route] of pages) {
        const res = await measurePage(page, state, args, id, hash);
        report.results[theme][id] = res;
        for (const f of failuresOf(id, res, route)) report.failures.push(`${theme} ${f}`);
        process.stderr.write(
          `  ${theme} ${id}: marks ${res.marks} words ${res.words} chain ${res.chain.join('>') || '-'} cls ${res.cls.toFixed(3)}${res.words > BUDGETS.words ? ` (${res.wordTexts.join(' | ')})` : ''}\n`,
        );
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (args.out) writeFileSync(args.out, JSON.stringify(report, null, 2));
  if (args.markdown) writeFileSync(args.markdown, markdown(report));
  process.stdout.write(markdown(report));
  process.exit(report.failures.length ? 1 : 0);
}

main().catch((err) => {
  process.stderr.write(`${err?.stack || err}\n`);
  process.exit(2);
});
