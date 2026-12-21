#!/usr/bin/env node
/**
 * Measure the case Summary's module boxes (Round 17, the case Summary spec's acceptance
 * checks A2 to A4). A Round 17 copy, so the Round 16 script under docs/research stays as it
 * was published.
 *
 * For one case it prints, for each layout, the box of every `[data-summary-module]` (top,
 * bottom, left, width, in CSS pixels from the top left of the window) and the document's
 * `scrollWidth`:
 *
 *   1440x900            queue open, the case facts column shown (A2: the bottoms of the
 *                       Decision and the Detection at or above 900; Decision and Detection
 *                       share one top, two columns)
 *   1440x900-folded     queue folded with `[`, the case facts hidden (A3, as the Round 17
 *                       review laid it out: three columns, every row filled; the Next step
 *                       sits beside the AI summary; three cards share one top, and four
 *                       cards take two rows, one and two columns, then two and one)
 *   390x844             a phone (A4: one column in the fixed order and scrollWidth <= 390)
 *
 * The navigation rail is collapsed first, as the 0.2.0 reference screenshots have it. Each
 * layout runs in light and in dark (`--themes light,dark`), set through the viewer's own
 * preference (`PUT /api/prefs/user`), so the box sizes of both themes are on record.
 *
 * It runs outside the build and the npm dependency graph, against a running Console (the
 * seeded demo is the reference: `DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in
 * Admin / Admin@123). It loads Playwright from the script's resolution path, else
 * `PLAYWRIGHT_MODULE`, else `/opt/node-tools/node_modules/playwright`.
 *
 * Usage:
 *   node docs/research/2026-12-round17/case-summary/measure-case-summary.mjs \
 *     --case <case_id> [--url http://127.0.0.1:5173] [--api http://127.0.0.1:8088] \
 *     [--user Admin] [--password Admin@123] [--themes light,dark] [--json]
 */
import { createRequire } from 'node:module';
import process from 'node:process';

const LAYOUTS = [
  { name: '1440x900', width: 1440, height: 900, folded: false, inspector: true },
  { name: '1440x900-folded', width: 1440, height: 900, folded: true, inspector: false },
  { name: '390x844', width: 390, height: 844, folded: false, inspector: false },
];

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:5173',
    api: 'http://127.0.0.1:8088',
    user: 'Admin',
    password: 'Admin@123',
    case: null,
    themes: ['light', 'dark'],
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    if (arg === '--url') out.url = next().replace(/\/+$/, '');
    else if (arg === '--api') out.api = next().replace(/\/+$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--password') out.password = next();
    else if (arg === '--case') out.case = next();
    else if (arg === '--themes') out.themes = next().split(',').map((t) => t.trim()).filter(Boolean);
    else if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

async function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', process.env.PLAYWRIGHT_MODULE, '/opt/node-tools/node_modules/playwright'].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {
      /* try the next one */
    }
  }
  throw new Error('Playwright not found: install it globally or set PLAYWRIGHT_MODULE to its package folder.');
}

/** Set the viewer's theme preference through the API (the Console reads it on load). */
async function setTheme(args, theme) {
  const login = await fetch(`${args.api}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: args.user, password: args.password }),
  });
  const cookies = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]);
  const csrf = cookies.find((c) => /csrf/i.test(c.split('=')[0]))?.split('=').slice(1).join('=');
  const put = await fetch(`${args.api}/api/prefs/user`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookies.join('; '),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    body: JSON.stringify({ theme_mode: theme }),
  });
  if (!put.ok) throw new Error(`Could not set the theme: ${put.status}`);
}

async function signIn(page, args) {
  await page.goto(`${args.url}/#/case_manager`, { waitUntil: 'domcontentloaded' });
  const ready = page.locator('[data-testid="case-manager"]');
  const username = page.locator('input[autocomplete="username"]:visible').first();
  await Promise.race([ready.waitFor({ timeout: 60_000 }), username.waitFor({ timeout: 60_000 })]);
  if (!(await ready.isVisible().catch(() => false))) {
    await username.fill(args.user);
    const password = page.locator('input[autocomplete="current-password"]:visible').first();
    if (!(await password.isVisible().catch(() => false))) {
      await username.press('Enter');
      await password.waitFor({ timeout: 15_000 });
    }
    await password.fill(args.password);
    await password.press('Enter');
    await ready.waitFor({ timeout: 60_000 });
  }
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  try {
    await dialog.waitFor({ state: 'visible', timeout: 3_000 });
    await dialog.getByRole('button', { name: 'Got it', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
  } catch {
    /* no welcome */
  }
}

async function openSummary(page, args, layout) {
  await page.goto(`${args.url}/#/case_manager?caseId=${encodeURIComponent(args.case)}&tab=summary`, {
    waitUntil: 'domcontentloaded',
  });
  await page.locator('[data-case-title]').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  const collapse = page.getByRole('button', { name: 'Collapse navigation' });
  if (await collapse.isVisible().catch(() => false)) {
    await collapse.click();
    await page.waitForTimeout(500);
  }
  if (layout.folded) {
    await page.locator('[data-case-title]').first().click();
    await page.keyboard.press('[');
    await page.waitForTimeout(800);
  }
  const column = page.locator('[data-testid="case-facts-column"]');
  const shown = await column.isVisible().catch(() => false);
  const toggle = page.locator('[data-testid="case-inspector-toggle"]');
  if (await toggle.isVisible().catch(() => false)) {
    if (layout.inspector && !shown) await toggle.click();
    if (!layout.inspector && shown) await toggle.click();
  }
  await page.mouse.move(1, 1);
  await page.waitForTimeout(800);
}

async function measure(page) {
  return page.evaluate(() => {
    const modules = {};
    for (const el of document.querySelectorAll('[data-summary-module]')) {
      const r = el.getBoundingClientRect();
      modules[el.getAttribute('data-summary-module')] = {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        width: Math.round(r.width),
      };
    }
    const column = document.querySelector('[data-testid="case-facts-column"]');
    return {
      modules,
      order: Object.keys(modules),
      inspectorShown: Boolean(column && column.getBoundingClientRect().width > 0),
      scrollWidth: document.scrollingElement.scrollWidth,
    };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.case) {
    console.log('Usage: measure-case-summary.mjs --case ID [--url URL] [--api URL] [--user NAME] [--password PASSWORD] [--themes light,dark] [--json]');
    return;
  }
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const theme of args.themes) {
      await setTheme(args, theme);
      for (const layout of LAYOUTS) {
        const context = await browser.newContext({
          viewport: { width: layout.width, height: layout.height },
          deviceScaleFactor: 1,
          colorScheme: theme,
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        await signIn(page, args);
        await openSummary(page, args, layout);
        results.push({ theme, layout: layout.name, ...(await measure(page)) });
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }
  for (const r of results) {
    console.log(`${r.theme} ${r.layout}: scrollWidth ${r.scrollWidth}, inspector ${r.inspectorShown ? 'shown' : 'hidden'}`);
    for (const [id, b] of Object.entries(r.modules)) {
      console.log(`  ${id.padEnd(11)} top ${b.top}  bottom ${b.bottom}  left ${b.left}  width ${b.width}`);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
