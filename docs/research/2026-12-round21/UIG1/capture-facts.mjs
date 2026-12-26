#!/usr/bin/env node
/**
 * Before and after captures for R21-UIG1 (SPEC section 10.1): the case fact surfaces and the
 * system rows, in both themes, with a DOM audit of every row and header.
 *
 * Never shipped and never run by CI. It reads everything it needs from the environment, never
 * from this file:
 *
 *   BASE           the Console address (a production build served by `vite preview`, or the
 *                  dev server), for example the one `scripts/run-demo.sh` prints
 *   DEMO_USER      the seeded Demo account
 *   DEMO_PASSWORD  its password
 *   OUT            the folder the pictures and the JSON go to (outside the repository)
 *
 *   PLAYWRIGHT_MODULE  the Playwright package folder, when it is not resolvable from here
 *
 * Options:
 *   --label <before|after>   the file name prefix and the label stored in the JSON
 *   --fixture <file>         first write the seeded Demo's open queue, reduced to the fields
 *                            `queueRail` reads, to this JSON file, then stop
 *   --no-acknowledge         do not acknowledge the five held cases first (SPEC 10.3)
 *   --only <ids>             a comma separated subset of the capture ids below, and
 *                            `hover`, `dashboard-recent`, `forced` and `header`
 *   --themes light,dark      the themes to capture (default both)
 *
 * SPEC 10.3 "Otherwise" branch (SIGNOFF S12: the Demo seed change is not built): before the
 * captures it acknowledges the five open On hold cases owned by a seeded analyst, chosen by
 * that rule, so the queue at rest holds rows with and without the rail. The Console offers
 * Resume, not Acknowledge, on an On hold case, so the script sends the request the Console's
 * Acknowledge action sends (`POST /api/cases/{id}/action`, `{action: "acknowledge"}`) from the
 * signed-in page. Run it on your own freshly seeded Demo only: a run that writes stops unless
 * `GET /api/demo/status` reports a seeded Demo that is on.
 *
 * The theme is presented by rewriting the `GET /api/prefs/effective` and `prefs/user`
 * responses in the browser (as the UIL measurement does), with the device's stored choice and
 * the colour scheme; the run stops unless the page draws the theme it captures. The Cases
 * capture with the optional columns shown rewrites the stored column state in the same
 * responses, so nothing is written.
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const SEEDED_ANALYSTS = new Set(['asha.iyer', 'farhan.qureshi', 'meera.pillai']);
const FIXTURE_FIELDS = [
  'case_id',
  'case_number',
  'status',
  'severity_band',
  'risk_score',
  'origin_role',
  'verdict',
  'decision_by',
  'assignee',
  'awaiting_reason',
  'routing',
  'acknowledged_at',
  'first_response_at',
];

function parseArgs(argv) {
  const out = { label: 'run', fixture: null, acknowledge: true, only: null, themes: ['light', 'dark'] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--label') out.label = next();
    else if (arg === '--fixture') out.fixture = next();
    else if (arg === '--no-acknowledge') out.acknowledge = false;
    else if (arg === '--only') out.only = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--themes') out.themes = next().split(',').map((s) => s.trim()).filter(Boolean);
    else throw new Error(`unknown option ${arg}`);
  }
  return out;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const candidate of ['playwright', process.env.PLAYWRIGHT_MODULE].filter(Boolean)) {
    try {
      return require(candidate);
    } catch {
      /* the next one */
    }
  }
  throw new Error('Playwright not found: install it or set PLAYWRIGHT_MODULE to its package folder.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function signIn(page, env) {
  await page.goto(`${env.base}/#/whats_new`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  const shell = page.getByTestId('release-badge');
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(env.user);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(env.password);
    await pass.press('Enter');
    await shell.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  await dismissWelcome(page);
}

/** The route state a capture can change: extra Cases columns, a rewritten case. */
function routeState() {
  return { casesColumns: null, caseRewrite: null };
}

async function installRoutes(context, theme, state) {
  await context.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'GET' && /\/api\/prefs\/(user|effective)$/.test(url)) {
      const res = await route.fetch();
      let body = await res.text();
      try {
        const json = JSON.parse(body);
        const prefs = json && typeof json === 'object' && json.prefs && typeof json.prefs === 'object' ? json.prefs : json;
        prefs.theme_mode = theme;
        if (state.casesColumns) prefs.tables = { ...(prefs.tables || {}), cases: state.casesColumns };
        body = JSON.stringify(json);
      } catch {
        /* keep the body */
      }
      await route.fulfill({ response: res, body });
      return;
    }
    const rewrite = state.caseRewrite;
    if (rewrite && req.method() === 'GET' && url.includes('/api/cases')) {
      const res = await route.fetch();
      let body = await res.text();
      try {
        const json = JSON.parse(body);
        const fix = (c) => (c && c.case_id === rewrite.caseId ? rewrite.apply(c) : c);
        if (Array.isArray(json)) body = JSON.stringify(json.map(fix));
        else if (json && Array.isArray(json.cases)) body = JSON.stringify({ ...json, cases: json.cases.map(fix) });
        else if (json && json.case_id === rewrite.caseId) body = JSON.stringify(fix(json));
        else if (json && json.case && json.case.case_id === rewrite.caseId) body = JSON.stringify({ ...json, case: fix(json.case) });
      } catch {
        /* keep the body */
      }
      await route.fulfill({ response: res, body });
      return;
    }
    await route.continue().catch(() => {});
  });
}

/**
 * The script writes (the five acknowledgements and the Recent cases board), so before any write
 * it asks the signed-in page whether this is a seeded Demo, and stops unless it is.
 */
async function requireSeededDemo(page) {
  const status = await page.evaluate(async () => {
    try {
      const res = await fetch('/api/demo/status', { credentials: 'include' });
      return res.ok ? await res.json() : { http: res.status };
    } catch (err) {
      return { error: String(err) };
    }
  });
  if (!status || status.active !== true || status.mode !== 'seeded') {
    throw new Error(
      `this run writes to the Console it signs in to, and that is not a seeded Demo (demo status ${JSON.stringify({ active: status && status.active, mode: status && status.mode, http: status && status.http })}); start your own seeded Demo, or pass --no-acknowledge with --only and no dashboard-recent for a read-only run`,
    );
  }
}

/** Read the open cases through the signed-in page. */
async function openCases(page) {
  return page.evaluate(async () => {
    const res = await fetch('/api/cases?limit=200', { credentials: 'include' });
    const json = await res.json();
    const all = Array.isArray(json) ? json : json.cases || [];
    return all;
  });
}

function reduceForFixture(cases) {
  return cases
    .filter((c) => !['closed', 'resolved'].includes(String(c.status || '').toLowerCase()))
    .sort((a, b) => String(a.case_number).localeCompare(String(b.case_number)))
    .map((c) => {
      const row = {};
      for (const key of FIXTURE_FIELDS) row[key] = c[key] ?? null;
      row.status_history = (c.status_history || []).map((h) => ({ to_status: h.to_status ?? null, by: h.by ?? null, at: h.at ?? null }));
      return row;
    });
}

/** SPEC 10.3, the "Otherwise" branch: the five held cases a seeded analyst owns. */
function heldBySeededAnalyst(cases) {
  return cases
    .filter((c) => String(c.status).toLowerCase() === 'on_hold' && SEEDED_ANALYSTS.has(String(c.assignee || '').trim()))
    .sort((a, b) => String(a.case_number).localeCompare(String(b.case_number)));
}

async function acknowledge(page, caseIds) {
  return page.evaluate(async (ids) => {
    const done = [];
    for (const id of ids) {
      const res = await fetch(`/api/cases/${encodeURIComponent(id)}/action`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'acknowledge' }),
      });
      done.push({ id, status: res.status });
    }
    return done;
  }, caseIds);
}

/* ------------------------------------------------------------------------------------ */
/* The DOM audit (runs in the page).                                                     */

const AUDIT = `(() => {
  const alpha = (c) => {
    const m = c && c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return 0;
    const p = m[1].split(/[ ,\\/]+/).filter(Boolean);
    return p.length > 3 ? Number(p[3]) : 1;
  };
  const rgb = (c) => {
    const m = c && c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);
    return p.slice(0, 3);
  };
  const chroma = (c) => {
    const v = rgb(c);
    if (!v) return 0;
    return Math.max(...v) - Math.min(...v);
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  const isControl = (el) => el.closest('button[role="checkbox"], input, [data-reveal]') && el.matches('button[role="checkbox"], input, [data-reveal], [data-reveal] *');
  /** A bordered or filled box inside a row (a chip): not the row, not a control, not a glyph. */
  const boxes = (root) => {
    const out = [];
    for (const el of root.querySelectorAll('*')) {
      if (el === root || el.tagName === 'svg' || el.closest('svg') || !visible(el) || isControl(el)) continue;
      const s = getComputedStyle(el);
      const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s['border' + side + 'Width']) > 0 && s['border' + side + 'Style'] !== 'none' && alpha(s['border' + side + 'Color']) > 0.05);
      const fill = alpha(s.backgroundColor) > 0.05;
      if ((border || fill) && el.textContent.trim()) out.push((el.getAttribute('data-testid') || el.textContent.trim()).slice(0, 40));
    }
    return out;
  };
  const colours = (root) => {
    const set = new Set();
    for (const el of root.querySelectorAll('*')) {
      if (!visible(el) || el.closest('svg')) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const c = getComputedStyle(el).color;
      if (chroma(c) > 24) set.add(c);
    }
    return [...set];
  };
  const cut = (root) => {
    const out = [];
    for (const el of root.querySelectorAll('*')) {
      if (!visible(el) || el.closest('svg')) continue;
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible' && el.textContent.trim()) {
        out.push(el.textContent.trim().slice(0, 40));
      }
    }
    return out;
  };
  const row = (el) => ({ height: Math.round(el.getBoundingClientRect().height * 10) / 10, boxes: boxes(el), colours: colours(el).length, cut: cut(el) });
  window.__uig1Audit = (kind) => {
    if (kind === 'table') {
      const rows = [...document.querySelectorAll('main table tbody tr')].filter(visible);
      return { rows: rows.length, perRow: rows.slice(0, 40).map(row) };
    }
    if (kind === 'phone-list') {
      const rows = [...document.querySelectorAll('main [role="list"] > li, main ul > li')].filter(visible);
      return { rows: rows.length, perRow: rows.slice(0, 30).map(row) };
    }
    if (kind === 'queue') {
      const rows = [...document.querySelectorAll('[data-testid="case-queue-row"]')].filter(visible);
      const railed = rows.filter((r) => {
        const rail = r.querySelector('[data-testid="case-queue-severity-rail"]');
        if (!rail) return false;
        const s = getComputedStyle(rail);
        return alpha(s.backgroundColor) > 0.05 || (s.backgroundImage && s.backgroundImage !== 'none');
      });
      const header = [...document.querySelectorAll('[data-meta-item]')].filter(visible).map((el) => ({
        item: el.getAttribute('data-meta-item'),
        width: Math.round(el.getBoundingClientRect().width * 10) / 10,
        text: el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 60),
        boxes: boxes(el).length + ((() => { const s = getComputedStyle(el); return alpha(s.backgroundColor) > 0.05 || parseFloat(s.borderTopWidth) > 0 ? 1 : 0; })()),
        cut: cut(el),
      }));
      return {
        rows: rows.length,
        withRail: railed.length,
        withoutRail: rows.length - railed.length,
        railed: railed.map((r) => (r.querySelector('[data-testid="case-queue-id"]') || {}).textContent || ''),
        perRow: rows.slice(0, 20).map(row),
        header,
      };
    }
    if (kind === 'tuning') {
      // Auto-tuning's rule rows are not a table: each row holds its absolutely placed inspect button.
      const rows = [...document.querySelectorAll('[data-rule-inspect]')].map((b) => b.parentElement).filter((el) => el && visible(el));
      return { rows: rows.length, perRow: rows.slice(0, 30).map(row) };
    }
    if (kind === 'standup') {
      const groups = [...document.querySelectorAll('main li, main [role="listitem"]')].filter(visible);
      return { rows: groups.length, perRow: groups.slice(0, 30).map(row) };
    }
    if (kind === 'hover') {
      const card = [...document.querySelectorAll('[data-radix-popper-content-wrapper]')].find(visible);
      return card ? { rows: 1, perRow: [row(card)] } : { rows: 0, perRow: [] };
    }
    const lists = [...document.querySelectorAll('main table tbody tr, main li')].filter(visible);
    return { rows: lists.length, perRow: lists.slice(0, 30).map(row) };
  };
})();`;

function summarise(audit) {
  const per = audit.perRow || [];
  const sum = (f) => per.reduce((n, r) => n + f(r), 0);
  return {
    rows: audit.rows,
    boxesPerRow: per.length ? Math.round((sum((r) => r.boxes.length) / per.length) * 100) / 100 : 0,
    colouredWordsPerRow: per.length ? Math.round((sum((r) => r.colours) / per.length) * 100) / 100 : 0,
    rowHeights: [...new Set(per.map((r) => r.height))].sort((a, b) => a - b),
    cut: [...new Set(per.flatMap((r) => r.cut))].slice(0, 20),
    ...(audit.withRail !== undefined ? { withRail: audit.withRail, withoutRail: audit.withoutRail, railed: audit.railed } : {}),
    ...(audit.header ? { header: audit.header } : {}),
  };
}

/* ------------------------------------------------------------------------------------ */
/* Captures.                                                                              */

async function settle(page, ms = 900) {
  await page.waitForFunction(() => !document.querySelector('[data-loading-layout]'), null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

async function go(page, env, hash) {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
  await settle(page);
}

function captures(ctx) {
  const { ids } = ctx;
  return [
    { id: 'cases', hash: '#/cases', widths: ['1440x900', '1280x800', '390x844'], audit: (w) => (w.startsWith('390') ? 'phone-list' : 'table') },
    {
      id: 'cases-columns',
      hash: '#/cases',
      widths: ['1440x900'],
      audit: () => 'table',
      before: (state) => {
        state.casesColumns = { hidden: ['entity', 'category', 'alerts', 'enrichments'] };
      },
      after: (state) => {
        state.casesColumns = null;
      },
      reload: true,
    },
    { id: 'standup', hash: '#/standup', widths: ['1440x900', '390x844'], audit: () => 'standup', fullPage: true },
    { id: 'case-manager', hash: `#/case_manager?caseId=${encodeURIComponent(ids.c46)}`, widths: ['1440x900', '1024x768', '390x844'], audit: () => 'queue' },
    { id: 'overview', hash: '#/overview', widths: ['1440x900', '1280x800'], audit: () => 'other', fullPage: true },
    { id: 'dashboard-ops', hash: '#/dashboards?board=builtin%3Asoc-operations', widths: ['1440x900'], audit: () => 'other', fullPage: true },
    { id: 'jobs', hash: '#/batchjobs', widths: ['1440x900', '390x844'], audit: () => 'other', fullPage: true },
    { id: 'tuning', hash: '#/tuning', widths: ['1440x900', '390x844'], audit: () => 'tuning', fullPage: true },
    { id: 'approvals', hash: '#/approvals', widths: ['1440x900', '390x844'], audit: () => 'other', fullPage: true },
    { id: 'inbox', hash: '#/inbox', widths: ['1440x900', '390x844'], audit: () => 'other', fullPage: true },
  ];
}

async function setViewport(page, size) {
  const [width, height] = size.split('x').map(Number);
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(250);
}

/**
 * Hover a case's number on Cases and capture its hover card. `number` names the case; null
 * takes the first row on the page whose outcome is an automatic close (both the retired chip
 * and the outcome words carry `data-outcome-source`), so the capture never depends on a
 * case number the first page may not show.
 */
async function captureHover(page, env, out, label, theme, number) {
  await setViewport(page, '1440x900');
  await go(page, env, '#/cases');
  const rows = page.locator('main table tbody tr');
  const row = number
    ? rows.filter({ hasText: number })
    : rows.filter({ has: page.locator('[data-outcome-source="agent_auto"]') });
  const trigger = row.locator('[data-testid="case-id-cell"] button').first();
  if (!(await trigger.count())) return { missing: number || 'an automatic close' };
  if (!number) number = ((await row.first().locator('[data-testid="case-id-cell"]').textContent()) || 'auto').trim().split(/\s+/)[0];
  await trigger.hover();
  const card = page.locator('[data-radix-popper-content-wrapper]').first();
  await card.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(400);
  const audit = summarise(await page.evaluate(() => window.__uig1Audit('hover')));
  const box = await card.boundingBox().catch(() => null);
  const file = join(out, `${label}-hover-${number.toLowerCase()}-${theme}-1440.png`);
  if (box) await page.screenshot({ path: file, clip: { x: Math.max(0, box.x - 12), y: Math.max(0, box.y - 12), width: box.width + 24, height: box.height + 24 } });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  return { number, file, audit };
}

/**
 * SPEC 10.1: the Recent cases widget on a personal board. The board is created on your own
 * Demo for the capture (`POST /api/dashboards`, the request the board editor's Save sends)
 * and deleted after it, so nothing stays behind.
 */
const RECENT_BOARD_ID = 'uig1-capture-recent-cases';

async function boardRequest(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const csrf = (document.cookie.match(/(?:^|; )tlsoc_csrf=([^;]+)/) || [])[1];
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf);
      const res = await fetch(path, { method, credentials: 'include', headers, body: body ? JSON.stringify(body) : undefined });
      return res.status;
    },
    { method, path, body },
  );
}

async function captureRecentCasesBoard(page, env, out, label, theme) {
  const created = await boardRequest(page, 'POST', '/api/dashboards', {
    id: RECENT_BOARD_ID,
    name: 'Recent cases capture',
    widgets: [{ i: 'recent', type: 'table.recent_cases', x: 0, y: 0, w: 12, h: 8 }],
  });
  const result = { created };
  try {
    if (created >= 300) return result;
    await setViewport(page, '1440x900');
    await page.goto(`${env.base}/#/dashboards?board=${encodeURIComponent(RECENT_BOARD_ID)}`, { waitUntil: 'domcontentloaded' });
    await dismissWelcome(page);
    await settle(page, 1500);
    const audit = summarise(await page.evaluate(() => window.__uig1Audit('other')));
    const file = join(out, `${label}-dashboard-recent-${theme}-1440.png`);
    await page.screenshot({ path: file, fullPage: true });
    Object.assign(result, { file, audit });
  } finally {
    result.deleted = await boardRequest(page, 'DELETE', `/api/dashboards/${encodeURIComponent(RECENT_BOARD_ID)}`);
  }
  return result;
}

/** SPEC 10.1: the header strip at fixed pane widths, with a rewritten case. */
async function captureHeaderFixture(page, env, out, label, state, ids) {
  const results = {};
  const variants = {
    critical: (c) => ({
      ...c,
      risk_score: 100,
      severity_band: 'critical',
      status: 'needs_human',
      verdict: 'NEEDS_HUMAN',
    }),
    'closed-high-suspicious': (c) => ({
      ...c,
      risk_score: 100,
      severity_band: 'high',
      status: 'closed',
      decision_by: 'analyst',
      disposition: 'suspicious',
      verdict: 'NEEDS_HUMAN',
      history: [
        ...(Array.isArray(c.history) ? c.history : []),
        { event: 'analyst_action', action: 'set_disposition', classified_disposition: 'suspicious', analyst: 'meera.pillai', ts: new Date().toISOString() },
      ],
    }),
  };
  for (const [name, apply] of Object.entries(variants)) {
    state.caseRewrite = { caseId: ids.c46, apply };
    results[name] = {};
    await setViewport(page, '1440x900');
    await page.goto(`${env.base}/#/case_manager?caseId=${encodeURIComponent(ids.c46)}`, { waitUntil: 'domcontentloaded' });
    // The same address only changes the hash, and the Console keeps the case it already read,
    // so reload: each variant's rewrite then reaches the page (the first run drew the first
    // variant twice).
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page, 1500);
    // Fold the queue so the case pane follows the viewport.
    await page.locator('body').press('[').catch(() => {});
    await page.waitForTimeout(500);
    for (const rem of [30, 36, 40, 44, 48, 52, 64]) {
      const target = rem * 16;
      let width = target + 140;
      for (let step = 0; step < 6; step += 1) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(250);
        const pane = await page.evaluate(() => {
          const el = document.querySelector('[class*="@container/case"]');
          return el ? el.getBoundingClientRect().width : null;
        });
        if (pane === null) break;
        if (Math.abs(pane - target) < 1) break;
        width = Math.round(width + (target - pane));
      }
      const audit = summarise(await page.evaluate(() => window.__uig1Audit('queue')));
      const strip = page.locator('[data-meta-item="severity"]').first();
      const box = await strip.boundingBox().catch(() => null);
      const file = join(out, `${label}-header-${name}-${rem}rem-light.png`);
      if (box) await page.screenshot({ path: file, clip: { x: 0, y: Math.max(0, box.y - 60), width: (await page.viewportSize()).width, height: 120 } });
      results[name][`${rem}rem`] = audit.header;
    }
  }
  state.caseRewrite = null;
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = { base: (process.env.BASE || '').replace(/\/$/, ''), user: process.env.DEMO_USER, password: process.env.DEMO_PASSWORD, out: process.env.OUT };
  if (!env.base || !env.user || !env.password || (!env.out && !args.fixture)) {
    process.stderr.write('Set BASE, DEMO_USER, DEMO_PASSWORD and OUT.\n');
    process.exit(2);
  }
  if (env.out) mkdirSync(env.out, { recursive: true });
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const report = { at: new Date().toISOString(), label: args.label, acknowledged: [], captures: {} };
  try {
    let ids = null;
    for (const [index, theme] of args.themes.entries()) {
      const state = routeState();
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
      await context.addInitScript(AUDIT);
      await context.addInitScript((mode) => {
        try {
          window.localStorage.setItem('soc.theme', mode);
        } catch {
          /* storage may be blocked */
        }
      }, theme);
      await installRoutes(context, theme, state);
      const page = await context.newPage();
      await signIn(page, env);
      if (index === 0) {
        const writes = !args.fixture && (args.acknowledge || !args.only || args.only.includes('dashboard-recent'));
        if (writes) await requireSeededDemo(page);
        const cases = await openCases(page);
        if (args.fixture) {
          const rows = reduceForFixture(cases);
          writeFileSync(args.fixture, `${JSON.stringify({ note: 'The seeded Demo open queue, reduced to the fields queueRail reads (R21 UIG1, capture-facts.mjs --fixture).', cases: rows }, null, 2)}\n`);
          process.stderr.write(`wrote ${rows.length} open cases to the fixture\n`);
          await context.close();
          return;
        }
        const byNumber = new Map(cases.map((c) => [c.case_number, c.case_id]));
        ids = { c46: byNumber.get('CASE-000046'), c42: byNumber.get('CASE-000042') };
        if (args.acknowledge) {
          const held = heldBySeededAnalyst(cases);
          report.acknowledged = (await acknowledge(page, held.map((c) => c.case_id))).map((r, i) => ({ number: held[i].case_number, status: r.status }));
          process.stderr.write(`acknowledged ${report.acknowledged.map((r) => `${r.number} ${r.status}`).join(', ')}\n`);
          await page.waitForTimeout(800);
        }
      }
      const themed = await page
        .waitForFunction((mode) => document.documentElement.classList.contains('dark') === (mode === 'dark'), theme, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      if (!themed) throw new Error(`the Console did not render the ${theme} theme`);
      report.captures[theme] = {};
      for (const cap of captures({ ids })) {
        if (args.only && !args.only.includes(cap.id)) continue;
        if (cap.before) cap.before(state);
        for (const size of cap.widths) {
          await setViewport(page, size);
          if (cap.reload) {
            await page.goto(`${env.base}/${cap.hash}`, { waitUntil: 'domcontentloaded' });
            await dismissWelcome(page);
          }
          await go(page, env, cap.hash);
          const kind = cap.audit(size);
          const audit = summarise(await page.evaluate((k) => window.__uig1Audit(k), kind));
          const width = size.split('x')[0];
          const file = join(env.out, `${args.label}-${cap.id}-${theme}-${width}.png`);
          await page.screenshot({ path: file, fullPage: Boolean(cap.fullPage && width !== '390') });
          report.captures[theme][`${cap.id}@${width}`] = { file, audit };
          process.stderr.write(`  ${theme} ${cap.id} ${width}: rows ${audit.rows} boxes/row ${audit.boxesPerRow}${audit.withRail !== undefined ? ` rail ${audit.withRail}/${audit.rows}` : ''}\n`);
        }
        if (cap.after) {
          cap.after(state);
          await page.goto(`${env.base}/#/whats_new`, { waitUntil: 'domcontentloaded' });
          await dismissWelcome(page);
        }
      }
      if (!args.only || args.only.includes('hover')) {
        report.captures[theme].hover = {
          analystClosed: await captureHover(page, env, env.out, args.label, theme, 'CASE-000042'),
          autoClosed: await captureHover(page, env, env.out, args.label, theme, null),
        };
      }
      if (!args.only || args.only.includes('dashboard-recent')) {
        report.captures[theme].dashboardRecent = await captureRecentCasesBoard(page, env, env.out, args.label, theme);
      }
      if (theme === 'light' && (!args.only || args.only.includes('forced'))) {
        const forced = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light', forcedColors: 'active' });
        await forced.addInitScript(AUDIT);
        await installRoutes(forced, 'light', routeState());
        const fp = await forced.newPage();
        await signIn(fp, env);
        await go(fp, env, `#/case_manager?caseId=${encodeURIComponent(ids.c46)}`);
        const file = join(env.out, `${args.label}-case-manager-forced-colours-light-1440.png`);
        await fp.screenshot({ path: file });
        report.captures[theme].forced = { file, audit: summarise(await fp.evaluate(() => window.__uig1Audit('queue'))) };
        await forced.close();
      }
      if (theme === 'light' && (!args.only || args.only.includes('header'))) {
        report.captures[theme].headerFixture = await captureHeaderFixture(page, env, env.out, args.label, state, ids);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(env.out, `${args.label}-audit.json`), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ label: report.label, acknowledged: report.acknowledged }, null, 2)}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err && err.stack ? err.stack : err}\n`);
  process.exit(1);
});
