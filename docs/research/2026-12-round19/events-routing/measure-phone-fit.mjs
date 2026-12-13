#!/usr/bin/env node
/**
 * Measure the Case Manager queue band with the Event activity scope offered (Round 19, package
 * EVR; the events routing SPEC 5.2 and its section 7.3 phone-fit check).
 *
 * The scope control gains a fifth segment, "Event activity", while the scope holds cases or is
 * open. This script checks, for each layout and theme, in the Active scope (five segments
 * offered) and in the Event activity scope:
 *
 *   F1  the band's first row fits: `[data-testid="case-queue-band-row"]` has a scrollWidth no
 *       larger than its clientWidth (no segment, the live dot or the view menu is cut off);
 *   F2  the page does not scroll sideways on a phone: the document's scrollWidth is at most
 *       the viewport's width;
 *   F3  the scope's name is whole for assistive technology: the Event activity radio is named
 *       "Event activity, {n} not investigated" whatever the glyph, word or badge on screen;
 *   F4  every Event activity row shows its event count: each row's count ("312 events") sits
 *       inside its row, never cut by the row's edge (the word "Event activity" may give way);
 *   F5  the scope segment shows how many wait to a sighted user at every layout (its count is on
 *       screen beside the glyph), and its word "Event activity" from a 40rem (640px) queue, the
 *       width where the word fits beside Live, Refresh and the sort control (the EVR fix round,
 *       findings RC-3 and X3).
 *
 * Layouts:
 *
 *   desktop-wide   2560x1440 with the queue dragged to its widest (680px, stored before load)
 *   desktop-2560   2560x1440, a wide desktop (the queue grows with the window)
 *   desktop-1920   1920x1080
 *   desktop-1440   1440x900, the queue at its default width beside the case
 *   desktop-1280   1280x800, the split's narrowest width
 *   phone-390      390x844
 *   phone-360      360x780
 *
 * The seeded Demo has no Event activity until the events corpus (package EVT) is merged, so the
 * script answers the queue's reads through Playwright route interception: the Event activity
 * read (`activity=only`) returns four of the Demo's own active cases marked as Event activity,
 * the Active read (`activity=exclude`) leaves them out. Nothing changes on the server.
 *
 * It runs outside the build and the npm dependency graph, against a running Console (the seeded
 * demo is the reference: `DEMO_MODE=seeded ./scripts/run-demo.sh`, sign-in Admin / Admin@123).
 * It loads Playwright from the script's resolution path, else `PLAYWRIGHT_MODULE`, else
 * `/opt/node-tools/node_modules/playwright`. The exit code is 1 when a check fails.
 *
 * Usage:
 *   node docs/research/2026-12-round19/events-routing/measure-phone-fit.mjs \
 *     [--url http://127.0.0.1:5173] [--api http://127.0.0.1:8088] [--user Admin] \
 *     [--password Admin@123] [--themes light,dark] \
 *     [--layouts desktop-wide,desktop-2560,desktop-1920,desktop-1440,desktop-1280,phone-390,phone-360] [--json]
 */
import { createRequire } from 'node:module';
import process from 'node:process';

const LAYOUTS = {
  'desktop-wide': { width: 2560, height: 1440, phone: false, queuePx: 680 },
  'desktop-2560': { width: 2560, height: 1440, phone: false },
  'desktop-1920': { width: 1920, height: 1080, phone: false },
  'desktop-1440': { width: 1440, height: 900, phone: false },
  'desktop-1280': { width: 1280, height: 800, phone: false },
  'phone-390': { width: 390, height: 844, phone: true },
  'phone-360': { width: 360, height: 780, phone: true },
};

const NO_SIGNAL = 'no routing signal: event clusters go to an investigation on a signal, not on volume';
const EVENT_COUNTS = [1204, 312, 48, 7];

function parseArgs(argv) {
  const out = {
    url: 'http://127.0.0.1:5173',
    api: 'http://127.0.0.1:8088',
    user: 'Admin',
    password: 'Admin@123',
    themes: ['light', 'dark'],
    layouts: Object.keys(LAYOUTS),
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    const list = (value) => value.split(',').map((t) => t.trim()).filter(Boolean);
    if (arg === '--url') out.url = next().replace(/\/+$/, '');
    else if (arg === '--api') out.api = next().replace(/\/+$/, '');
    else if (arg === '--user') out.user = next();
    else if (arg === '--password') out.password = next();
    else if (arg === '--themes') out.themes = list(next());
    else if (arg === '--layouts') out.layouts = list(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  for (const name of out.layouts) if (!LAYOUTS[name]) throw new Error(`Unknown layout: ${name}`);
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
  await Promise.race([ready.waitFor({ timeout: 90_000 }), username.waitFor({ timeout: 90_000 })]);
  if (!(await ready.isVisible().catch(() => false))) {
    await username.fill(args.user);
    const password = page.locator('input[autocomplete="current-password"]:visible').first();
    if (!(await password.isVisible().catch(() => false))) {
      await username.press('Enter');
      await password.waitFor({ timeout: 15_000 });
    }
    await password.fill(args.password);
    await password.press('Enter');
    await ready.waitFor({ timeout: 90_000 });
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

/** Four of the Demo's active cases, marked as Event activity (route interception only). */
async function eventActivityCases(page) {
  const rows = await page.evaluate(async () => {
    const response = await fetch('/api/cases?status_group=active&limit=4&sort_field=updated_at&sort_order=desc&compact=true');
    return (await response.json()).cases ?? [];
  });
  return rows.slice(0, 4).map((c, i) => ({
    ...c,
    origin_role: 'event',
    verdict: null,
    decision_by: null,
    assignee: '',
    status: 'new',
    awaiting_reason: NO_SIGNAL,
    member_count: EVENT_COUNTS[i],
  }));
}

async function intercept(page, cases) {
  const ids = new Set(cases.map((c) => c.case_id));
  await page.route(/\/api\/cases(\?|$)/, async (route) => {
    const url = new globalThis.URL(route.request().url());
    const activity = url.searchParams.get('activity');
    const response = await route.fetch();
    const body = await response.json();
    if (activity === 'only') {
      const limit = Number(url.searchParams.get('limit') || 50);
      body.cases = [...cases].sort((a, b) => b.member_count - a.member_count).slice(0, limit);
      body.total = cases.length;
    } else if (activity === 'exclude') {
      body.cases = (body.cases ?? []).filter((c) => !ids.has(c.case_id));
      body.total = Math.max(0, (body.total ?? 0) - cases.length);
    }
    await route.fulfill({ response, json: body });
  });
}

async function measureBand(page, layout) {
  return page.evaluate((viewport) => {
    const row = document.querySelector('[data-testid="case-queue-band-row"]');
    const doc = document.scrollingElement ?? document.documentElement;
    // The room left between the scope control and the live dot and view menu after it.
    const scope = row?.querySelector('[role="radiogroup"]');
    const after = scope?.nextElementSibling;
    const free = scope && after ? Math.round(after.getBoundingClientRect().left - scope.getBoundingClientRect().right - 6) : null;
    const queue = document.querySelector('[data-testid="case-queue-content"]');
    const label = document.querySelector('[data-testid="case-queue-events-scope"]');
    const badge = label?.querySelector('[data-testid="case-queue-events-badge"]');
    const word = label ? [...label.querySelectorAll('span')].find((s) => s.textContent === 'Event activity' && !s.classList.contains('sr-only')) : null;
    const shown = (el) => Boolean(el) && el.getBoundingClientRect().width > 0;
    return {
      bandScroll: row ? row.scrollWidth : null,
      bandClient: row ? row.clientWidth : null,
      free,
      docScroll: doc.scrollWidth,
      viewport,
      queue: queue ? Math.round(queue.getBoundingClientRect().width) : null,
      badgeShown: shown(badge),
      wordShown: shown(word),
    };
  }, layout.width);
}

async function measureRows(page) {
  return page.evaluate(() => {
    const out = [];
    for (const row of document.querySelectorAll('[data-testid="case-queue-row"]')) {
      const words = row.querySelector('[data-testid="case-queue-status-words"]');
      if (!words) continue;
      const count = [...words.querySelectorAll('span')].find((s) => /\d events?$/.test(s.textContent ?? ''));
      if (!count) {
        out.push({ caseId: row.getAttribute('data-case-id'), fits: false, reason: 'no count element' });
        continue;
      }
      const box = count.getBoundingClientRect();
      const meta = words.closest('[data-testid="case-queue-status"]')?.parentElement ?? row;
      const limit = meta.getBoundingClientRect();
      const fits = box.width > 0 && box.right <= limit.right + 0.5 && box.left >= limit.left - 0.5;
      out.push({ caseId: row.getAttribute('data-case-id'), text: count.textContent, fits });
    }
    return out;
  });
}

async function run(args) {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const theme of args.themes) {
      await setTheme(args, theme);
      for (const name of args.layouts) {
        const layout = LAYOUTS[name];
        const context = await browser.newContext({
          viewport: { width: layout.width, height: layout.height },
          deviceScaleFactor: 1,
          colorScheme: theme,
        });
        if (layout.queuePx) {
          await context.addInitScript((px) => {
            try {
              window.localStorage.setItem('soc.caseManager.queueWidth', String(px));
            } catch {
              /* storage off: the default width */
            }
          }, layout.queuePx);
        }
        const page = await context.newPage();
        const result = { theme, layout: name, checks: {} };
        try {
          await signIn(page, args);
          const cases = await eventActivityCases(page);
          await intercept(page, cases);
          await page.reload({ waitUntil: 'domcontentloaded' });
          const radio = page.getByRole('radio', { name: /^Event activity/ });
          await radio.waitFor({ timeout: 30_000 });
          await page.waitForTimeout(800);
          const active = await measureBand(page, layout);
          // The accessible name as the browser computes it (the visible parts are aria-hidden).
          const snapshot = await radio.ariaSnapshot().catch(() => '');
          const accessible = /"([^"]*)"/.exec(snapshot)?.[1] ?? '';
          const named = await page.getByRole('radio', { name: /^Event activity, \d[\d,]* not investigated$/ }).count();
          await radio.click();
          await page.locator('[data-testid="case-queue-row"]').first().waitFor({ timeout: 15_000 });
          await page.waitForTimeout(800);
          const events = await measureBand(page, layout);
          const rows = await measureRows(page);
          result.checks.F1 = {
            pass: active.bandScroll <= active.bandClient && events.bandScroll <= events.bandClient,
            active: `${active.bandScroll}/${active.bandClient}, ${active.free}px free`,
            events: `${events.bandScroll}/${events.bandClient}, ${events.free}px free`,
          };
          result.checks.F2 = layout.phone
            ? { pass: active.docScroll <= layout.width && events.docScroll <= layout.width, active: active.docScroll, events: events.docScroll }
            : { pass: true, skipped: 'not a phone layout' };
          result.checks.F3 = { pass: named === 1, name: accessible };
          result.checks.F4 = { pass: rows.length > 0 && rows.every((r) => r.fits), rows };
          const wantWord = (active.queue ?? 0) >= 640;
          result.checks.F5 = {
            pass: active.badgeShown && events.badgeShown && active.wordShown === wantWord && events.wordShown === wantWord,
            queue: active.queue,
            shows: `${active.wordShown ? 'word and count' : 'glyph and count'}${active.badgeShown ? '' : ' (count hidden)'}`,
          };
        } catch (error) {
          result.error = String(error?.message ?? error).split('\n')[0];
        }
        await context.close();
        results.push(result);
      }
    }
  } finally {
    await browser.close();
  }
  return results;
}

function report(results) {
  const lines = ['| Theme | Layout | F1 band, scroll/client and room left (Active; Event activity) | F2 page | F3 name | F4 counts | F5 segment (queue width) |', '|---|---|---|---|---|---|---|'];
  for (const r of results) {
    if (r.error) {
      lines.push(`| ${r.theme} | ${r.layout} | error: ${r.error} | | | | |`);
      continue;
    }
    const { F1, F2, F3, F4, F5 } = r.checks;
    const mark = (check) => (check.pass ? 'pass' : 'FAIL');
    lines.push(
      `| ${r.theme} | ${r.layout} | ${mark(F1)} (${F1.active}; ${F1.events}) | ${F2.skipped ? 'n/a' : `${mark(F2)} (${F2.active}, ${F2.events})`} | ${mark(F3)} "${F3.name}" | ${mark(F4)} (${F4.rows.length} rows) | ${mark(F5)} ${F5.shows} (${F5.queue}px) |`,
    );
  }
  return lines.join('\n');
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write('See the header of this file for usage.\n');
  process.exit(0);
}
const results = await run(args);
if (args.json) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
else process.stdout.write(`${report(results)}\n`);
const failed = results.some((r) => r.error || Object.values(r.checks).some((c) => !c.pass));
process.exit(failed ? 1 : 0);
