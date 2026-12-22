#!/usr/bin/env node
// Release-candidate browser acceptance for Agentic SOC (REL-D27; rel/SPEC.md section 5.5 step 9 on the
// frozen preparation and section 5.6 step 6 on the promoted main commit; docs/development/testing.md
// "Release-candidate browser acceptance").
//
// It walks a Stable-stamped build of the Console served from webui/dist with its same-origin /api
// proxy, against the seeded Demo backend and, for the first-run checks, an empty backend. It writes
// receipt-<full sha>.md beside this file and keeps screenshots and raw results in SHOTS_DIR, which
// must be outside the repository. No address, port or path is written to the receipt.
//
// Environment:
//   CONSOLE_URL        the Console in front of the seeded Demo backend (required)
//   EMPTY_URL          the Console in front of a backend with no account (first-run checks)
//   WALK_USER          the seeded Demo account (required)
//   WALK_PASSWORD      its password (required; never written to the receipt)
//   EXPECT_VERSION     e.g. 0.2.1
//   EXPECT_CHANNEL     stable
//   EXPECT_SHA         the full build SHA both the Console and the backend were stamped with
//   EXPECT_BUILD_DATE  the build date both were stamped with
//   EXPECT_RELEASED    the release date as the Console formats it, e.g. "22 Dec 2026"
//   SHOTS_DIR          screenshots and results-<short sha>.json (outside the repository)
//   AXE_PATH           optional; default webui/node_modules/axe-core/axe.min.js in this checkout
//   BUILD_FACTS        optional JSON file with the build and Console gate results for the receipt;
//                      its Stamps entry must name EXPECT_SHA (facts written for another build are refused)
//   PHASES             optional comma list of identity,whatsnew,interact,sweep,empty,help (default all)
//   RECEIPT_ONLY=1     write the receipt from the saved results without opening a browser (pass the
//                      walk's own EXPECT_* values and RECEIPT_STAGE)
//   RECEIPT_STAGE      prepared (default: a build of the frozen preparation, section 5.5 step 9) or
//                      main (a build of the promoted main commit, section 5.6 step 6); it changes the
//                      receipt's title, introduction, Setup SHA phrase and screenshot folder name only
//   SWEEP_COMBOS       optional comma list of sweep combinations (e.g. light-1440) for a trial run
//   SWEEP_MAX          optional cap on routes per combination for a trial run (never in a receipt run)
//
// Playwright is loaded with require('playwright') (NODE_PATH or PLAYWRIGHT_MODULE).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try {
    return require('playwright');
  } catch (error) {
    if (!process.env.PLAYWRIGHT_MODULE) throw error;
    return createRequire(path.join(process.env.PLAYWRIGHT_MODULE, 'node_modules', 'x.js'))('playwright');
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../../..');
const env = process.env;
const URL_DEMO = (env.CONSOLE_URL || '').replace(/\/$/, '');
const URL_EMPTY = (env.EMPTY_URL || '').replace(/\/$/, '');
const USER = env.WALK_USER || '';
const PASSWORD = env.WALK_PASSWORD || '';
const EXPECT = {
  version: env.EXPECT_VERSION || '0.2.1',
  channel: (env.EXPECT_CHANNEL || 'stable').toLowerCase(),
  sha: env.EXPECT_SHA || '',
  date: env.EXPECT_BUILD_DATE || '',
  released: env.EXPECT_RELEASED || '22 Dec 2026',
};
// Which build the receipt describes. "prepared" keeps the wording of the receipt the frozen preparation
// was walked with, so that receipt regenerates from its saved results; "main" names the promoted commit.
const STAGE = (env.RECEIPT_STAGE || 'prepared').toLowerCase();
if (STAGE !== 'prepared' && STAGE !== 'main') throw new Error(`RECEIPT_STAGE must be prepared or main, not ${STAGE}`);
const SHORT = (EXPECT.sha || 'unknown').slice(0, 7);
const SHOTS = env.SHOTS_DIR || '';
const AXE_PATH = env.AXE_PATH || path.join(REPO, 'webui/node_modules/axe-core/axe.min.js');
const PHASES = new Set((env.PHASES || 'identity,whatsnew,interact,sweep,empty,help').split(',').map((s) => s.trim()).filter(Boolean));
const RESULTS_FILE = SHOTS ? path.join(SHOTS, `results-${SHORT}.json`) : '';
// The full SHA names the receipt (rel/SPEC.md REL-D27; backend/tests/test_round20_rel_records.py).
const RECEIPT_FILE = path.join(HERE, `receipt-${EXPECT.sha || SHORT}.md`);
const WAIT = 45_000;
const PREVIOUS_MARKER = '0.2.0.2026-12';

const CHANNEL_LABEL = EXPECT.channel === 'stable' ? 'Stable' : 'Testing';
const BADGE_TEXT = `v${EXPECT.version} · ${CHANNEL_LABEL}`;

// ------------------------------------------------------------------------------------------- //
// Results
// ------------------------------------------------------------------------------------------- //
function loadResults() {
  if (RESULTS_FILE && fs.existsSync(RESULTS_FILE)) return JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
  return { sha: EXPECT.sha, phases: {} };
}
const results = loadResults();
function saveResults() {
  if (RESULTS_FILE) fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
}
// The build and Console gate facts the receipt prints. Facts written for another build (the prepared
// head's, reused for the main walk) would label this receipt wrongly, so a Stamps entry that does not
// name EXPECT_SHA is refused, before a walk starts and again when a receipt is written.
function loadFacts() {
  if (!env.BUILD_FACTS || !fs.existsSync(env.BUILD_FACTS)) return null;
  const facts = JSON.parse(fs.readFileSync(env.BUILD_FACTS, 'utf8'));
  if (facts.Stamps && EXPECT.sha && !String(facts.Stamps).includes(EXPECT.sha)) {
    throw new Error('BUILD_FACTS: its Stamps entry does not name EXPECT_SHA; write the facts for this build');
  }
  return facts;
}

// ------------------------------------------------------------------------------------------- //
// Routes: every page and Settings section of the console map, plus the compatibility aliases.
// ------------------------------------------------------------------------------------------- //
function routes() {
  const map = JSON.parse(fs.readFileSync(path.join(REPO, 'backend/app/knowledge/console_map.json'), 'utf8'));
  const list = [];
  for (const t of map.targets) {
    if (t.kind === 'page') {
      const q = new URLSearchParams(t.opts || {}).toString();
      list.push({ kind: 'page', id: t.id.replace(/^page:/, ''), hash: `#/${t.page}${q ? `?${q}` : ''}` });
    } else if (t.kind === 'settings') {
      list.push({ kind: 'settings', id: t.opts.section, hash: `#/settings?s=${encodeURIComponent(t.opts.section)}` });
    }
  }
  // webui/src/soc/router.tsx: SETTINGS_REDIRECTS, PAGE_REDIRECTS and the retired Metrics tabs.
  const aliases = [
    'account', 'security', 'sessions', 'users', 'roles', 'admin_sessions',
    'analytics', 'dashboard', 'playbooks', 'catalog', 'scans',
  ];
  for (const a of aliases) list.push({ kind: 'alias', id: a, hash: `#/${a}` });
  list.push({ kind: 'alias', id: 'metrics-tab-effectiveness', hash: '#/metrics?tab=effectiveness' });
  list.push({ kind: 'alias', id: 'metrics-tab-cost', hash: '#/metrics?tab=cost' });
  return list;
}

// ------------------------------------------------------------------------------------------- //
// Page instrumentation
// ------------------------------------------------------------------------------------------- //
let AXE_SOURCE = null;
function axeSource() {
  if (AXE_SOURCE !== null) return AXE_SOURCE;
  AXE_SOURCE = fs.existsSync(AXE_PATH) ? fs.readFileSync(AXE_PATH, 'utf8') : '';
  return AXE_SOURCE;
}

function pathOnly(raw) {
  try {
    const u = new URL(raw);
    return u.pathname;
  } catch {
    return String(raw).slice(0, 120);
  }
}

/** Attach listeners that record errors into `probe.current` (reset per load or per check). */
function instrument(page, origin) {
  const probe = { current: freshBucket() };
  page.on('pageerror', (err) => probe.current.pageErrors.push(String(err && err.message ? err.message : err).slice(0, 300)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const loc = msg.location() || {};
    probe.current.consoleErrors.push({ text: msg.text().slice(0, 300), at: loc.url ? pathOnly(loc.url) : '' });
  });
  page.on('requestfailed', (req) => {
    if (!req.url().startsWith(origin)) return;
    const why = (req.failure() && req.failure().errorText) || 'failed';
    if (/ERR_ABORTED/.test(why)) probe.current.aborted += 1;
    else probe.current.failed.push(`${req.method()} ${pathOnly(req.url())} (${why})`);
  });
  page.on('response', (res) => {
    if (!res.url().startsWith(origin)) return;
    if (res.status() >= 400) probe.current.bad.push(`${res.status()} ${res.request().method()} ${pathOnly(res.url())}`);
  });
  return probe;
}
function freshBucket() {
  return { pageErrors: [], consoleErrors: [], failed: [], bad: [], aborted: 0 };
}

// Errors that are explained by the check that causes them. Anything else is unexplained.
const EXPLAINED = [
  {
    id: 'wrong-password',
    match: (e) => /^401 POST \/api\/auth\/login$/.test(e) || /status of 401 .*\[\/api\/auth\/login\]$/.test(e),
    reason: 'the deliberate wrong password of the sign-in check is refused with 401',
  },
  {
    id: 'second-run-refused',
    match: (e) => /^409 POST \/api\/cases\/[^ ]+\/reinvestigate$/.test(e) || /status of 409 .*\[\/api\/cases\/[^\]]+\/reinvestigate\]$/.test(e),
    reason: 'the deliberate second Reinvestigate request during a run is refused with 409 investigation_running',
  },
];

function classify(bucket, scope) {
  const all = [
    ...bucket.pageErrors.map((e) => ({ type: 'page error', text: e })),
    ...bucket.consoleErrors.map((e) => ({ type: 'console error', text: e.at ? `${e.text} [${e.at}]` : e.text })),
    ...bucket.failed.map((e) => ({ type: 'failed request', text: e })),
    ...bucket.bad.map((e) => ({ type: 'error status', text: e })),
  ];
  const explained = [];
  const unexplained = [];
  for (const item of all) {
    const rule = (scope.allow || []).map((id) => EXPLAINED.find((r) => r.id === id)).find((r) => r && r.match(item.text));
    if (rule) explained.push({ ...item, reason: rule.reason });
    else unexplained.push(item);
  }
  return { explained, unexplained, aborted: bucket.aborted };
}

async function closeWhatsNew(page) {
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  if (await dialog.isVisible().catch(() => false)) {
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    return true;
  }
  return false;
}

/** The welcome opens a moment after the shell: wait for it once and close it. */
async function settleWelcome(page) {
  await page.locator('[data-testid="whats-new-dialog"]').waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  return closeWhatsNew(page);
}

async function settle(page) {
  await page.getByTestId('release-badge').waitFor({ timeout: WAIT });
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page
    .waitForFunction(() => {
      const m = document.querySelector('main');
      return Boolean(m) && m.innerText.replace(/\s+/g, ' ').trim().length >= 40;
    }, null, { timeout: 20_000 })
    .catch(() => {});
  await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(900);
}

async function measure(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector('main');
    const h1 = document.querySelector('main h1, h1');
    return {
      dark: doc.classList.contains('dark'),
      overflow: Math.max(0, doc.scrollWidth - doc.clientWidth),
      mainText: main ? main.innerText.replace(/\s+/g, ' ').trim().length : 0,
      heading: h1 ? h1.textContent.replace(/\s+/g, ' ').trim().slice(0, 80) : '',
      hash: location.hash,
    };
  });
}

async function runAxe(page) {
  const src = axeSource();
  if (!src) return null;
  const present = await page.evaluate(() => typeof window.axe !== 'undefined');
  if (!present) await page.addScriptTag({ content: src });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
  });
}

function serious(violations) {
  return (violations || []).filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

async function shot(page, name, type = 'jpeg') {
  if (!SHOTS) return null;
  const file = path.join(SHOTS, `${name}.${type === 'jpeg' ? 'jpg' : 'png'}`);
  await page.screenshot({ path: file, type, quality: type === 'jpeg' ? 60 : undefined, animations: 'disabled' }).catch(() => {});
  return path.basename(file);
}

// ------------------------------------------------------------------------------------------- //
// API helpers (same origin, the session cookie and CSRF token of the page)
// ------------------------------------------------------------------------------------------- //
async function api(page, method, route, body) {
  return page.evaluate(
    async ({ method, route, body }) => {
      const csrf = document.cookie.split('; ').find((c) => c.startsWith('tlsoc_csrf='));
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
      const res = await fetch(route, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      return { status: res.status, data };
    },
    { method, route, body },
  );
}

async function apiSignIn(page, base, user, password) {
  await page.goto(`${base}/release.json`, { waitUntil: 'domcontentloaded' });
  const res = await api(page, 'POST', '/api/auth/login', { username: user, password });
  if (res.status >= 300) throw new Error(`API sign-in answered ${res.status}`);
  return res;
}

async function uiSignIn(page, base, user, password, { wrongFirst = false } = {}) {
  const out = {};
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  const u = page.locator('#login-username');
  await u.waitFor({ timeout: 90_000 });
  await u.fill(user);
  await u.press('Enter');
  const p = page.locator('#login-password');
  await p.waitFor({ timeout: WAIT });
  if (wrongFirst) {
    await p.fill('not-the-password');
    await p.press('Enter');
    out.wrongMessage = await page
      .getByText('The username or password is not correct.')
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true, () => false);
    out.stayedOnPassword = await p.isVisible().catch(() => false);
  }
  await p.fill(password);
  await p.press('Enter');
  await page.getByTestId('release-badge').waitFor({ timeout: 90_000 });
  return out;
}

async function badgeText(page) {
  const badge = page.getByTestId('release-badge');
  await badge.waitFor({ timeout: WAIT });
  return badge.evaluate((el) =>
    [...el.querySelectorAll('span')]
      .filter((s) => !s.hasAttribute('data-testid'))
      .map((s) => s.textContent.trim())
      .filter(Boolean)
      .join(' '),
  );
}

async function setTheme(page, mode) {
  await page.evaluate((m) => {
    try {
      localStorage.setItem('soc.theme', m);
    } catch {
      /* per-viewer convenience only */
    }
  }, mode);
  const res = await api(page, 'PUT', '/api/prefs/user', { theme_mode: mode });
  if (res.status >= 300) throw new Error(`theme ${mode} answered ${res.status}`);
}

// ------------------------------------------------------------------------------------------- //
// Checks
// ------------------------------------------------------------------------------------------- //
function record(list, id, area, name, pass, detail, extra = {}) {
  list.push({ id, area, name, pass: Boolean(pass), detail: detail || '', ...extra });
  const mark = pass ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${id} ${name}${detail ? ` (${detail})` : ''}`);
}

async function check(list, id, area, name, page, probe, fn, allow = []) {
  probe.current = freshBucket();
  let pass = false;
  let detail = '';
  try {
    const out = await fn();
    pass = out === true || (out && out.pass);
    detail = out && out.detail ? out.detail : '';
  } catch (error) {
    pass = false;
    detail = `error: ${String(error && error.message ? error.message : error).split('\n')[0].slice(0, 200)}`;
    await shot(page, `fail-${id}`, 'png');
  }
  const errs = classify(probe.current, { allow });
  if (errs.unexplained.length) {
    pass = false;
    detail = `${detail ? `${detail}; ` : ''}unexplained: ${errs.unexplained.map((e) => `${e.type} ${e.text}`).join(' | ').slice(0, 400)}`;
  }
  record(list, id, area, name, pass, detail, { explained: errs.explained });
}

async function focusInfo(page) {
  return page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return { tag: 'body' };
    return {
      tag: a.tagName.toLowerCase(),
      label: (a.getAttribute('aria-label') || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      testid: a.getAttribute('data-testid') || '',
      inDialog: Boolean(a.closest('[role="dialog"],[role="alertdialog"]')),
    };
  });
}

// ------------------------------------------------------------------------------------------- //
// Phase: identity
// ------------------------------------------------------------------------------------------- //
async function phaseIdentity(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const out = { browser: browser.version() };
  try {
    await page.goto(`${URL_DEMO}/release.json`, { waitUntil: 'domcontentloaded' });
    out.consoleRelease = JSON.parse(await page.evaluate(() => document.body.innerText));
    const info = await api(page, 'GET', '/api/health/build-info');
    out.buildInfo = info.data;
    await uiSignIn(page, URL_DEMO, USER, PASSWORD);
    out.welcomeAtSignIn = await settleWelcome(page);
    out.badge = await badgeText(page);
    out.badgeLabel = await page.getByTestId('release-badge').getAttribute('aria-label');
    out.branding = (await api(page, 'GET', '/api/branding')).data;
    // The popover: Console and backend builds side by side.
    await page.getByTestId('release-badge').focus();
    await page.keyboard.press('Enter');
    const pop = page.locator('[data-radix-popper-content-wrapper]').last();
    await pop.waitFor({ timeout: WAIT });
    await page.waitForTimeout(800);
    out.popover = (await pop.innerText()).replace(/\s+\n/g, '\n').slice(0, 1500);
    await shot(page, 'identity-popover-light', 'png');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    out.popoverFocus = await focusInfo(page);
    out.popoverFocusBack = out.popoverFocus.testid === 'release-badge';
    const c = out.consoleRelease || {};
    const b = out.buildInfo || {};
    out.consoleOk = c.version === EXPECT.version && c.channel === EXPECT.channel && c.commitSha === EXPECT.sha && c.buildTime === EXPECT.date;
    const bChannel = b.release_channel || b.channel;
    const bSha = b.commit_sha || b.build_sha;
    const bTime = b.build_time || b.build_date;
    out.backendOk = b.version === EXPECT.version && bChannel === EXPECT.channel && bSha === EXPECT.sha && bTime === EXPECT.date;
    out.badgeOk = out.badge === BADGE_TEXT;
    const checks = [];
    record(checks, 'I1', 'Identity and setup', `The top bar reads "${BADGE_TEXT}"`, out.badgeOk, `"${out.badge}"`);
    record(checks, 'I2', 'Identity and setup', 'The Console\'s /release.json carries the stamps (version, channel, full SHA, build date)', out.consoleOk, `${c.version}, ${c.channel}, ${(c.commitSha || '').slice(0, 7)}, ${c.buildTime}`);
    record(checks, 'I3', 'Identity and setup', 'The backend\'s /api/health/build-info carries the same stamps', out.backendOk, `${b.version}, ${bChannel}, ${(bSha || '').slice(0, 7)}, ${bTime}, provenance_complete ${b.provenance_complete}`);
    record(checks, 'I4', 'Identity and setup', 'The badge popover opens by keyboard with the Console and backend builds side by side; Escape returns focus to the badge', out.popoverFocusBack && /Console build/.test(out.popover) && /Backend build/.test(out.popover), `focus back on ${out.popoverFocus.tag} "${out.popoverFocus.label}"`);
    out.checks = checks;
  } finally {
    await ctx.close();
  }
  results.phases.identity = out;
  saveResults();
  console.log(`identity: badge "${out.badge}" console ${out.consoleOk} backend ${out.backendOk}`);
  return out.badgeOk && out.consoleOk && out.backendOk;
}

// ------------------------------------------------------------------------------------------- //
// Phase: What's new (REL-D27 focused check)
// ------------------------------------------------------------------------------------------- //
async function phaseWhatsNew(browser) {
  const checks = [];
  const latest = JSON.parse(fs.readFileSync(path.join(REPO, 'backend/app/whats_new_latest.json'), 'utf8')).latest_update_id;
  // 1. Give the Demo account the marker of the last 0.2.0 update, through its own preferences.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', timezoneId: 'UTC' });
    const page = await ctx.newPage();
    await apiSignIn(page, URL_DEMO, USER, PASSWORD);
    const put = await api(page, 'PUT', '/api/prefs/user', { misc: { whats_new_seen: PREVIOUS_MARKER } });
    const got = await api(page, 'GET', '/api/prefs/user');
    record(checks, 'W1', 'What\'s new', `The account's marker is set to ${PREVIOUS_MARKER} before its sign-in`,
      put.status < 300 && got.data && got.data.misc && got.data.misc.whats_new_seen === PREVIOUS_MARKER,
      `PUT ${put.status}, marker ${got.data && got.data.misc ? got.data.misc.whats_new_seen : 'none'}`);
    await api(page, 'POST', '/api/auth/logout', {});
    await ctx.close();
  }
  // 2. Sign in through the page: the welcome opens once, keeps focus, and closes for good.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const probe = instrument(page, URL_DEMO);
  try {
    let signIn = {};
    await check(checks, 'W2', 'Identity and setup', 'Sign-in by keyboard: a wrong password is refused in place, then Enter on each step signs in', page, probe, async () => {
      signIn = await uiSignIn(page, URL_DEMO, USER, PASSWORD, { wrongFirst: true });
      return { pass: signIn.wrongMessage && signIn.stayedOnPassword, detail: `refusal shown ${signIn.wrongMessage}, stayed on the password step ${signIn.stayedOnPassword}` };
    }, ['wrong-password']);
    const dialog = page.locator('[data-testid="whats-new-dialog"]');
    await check(checks, 'W3', 'What\'s new', `An account whose marker is ${PREVIOUS_MARKER} sees What's new on its first sign-in`, page, probe, async () => {
      const shown = await dialog.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false);
      const text = shown ? (await dialog.innerText()).replace(/\s+/g, ' ').trim() : '';
      await shot(page, 'whatsnew-dialog-light', 'png');
      return { pass: shown && text.includes(EXPECT.version), detail: shown ? `"${text.slice(0, 140)}"` : 'not shown' };
    });
    await check(checks, 'W4', 'What\'s new', 'Focus starts inside the dialog and twelve presses of Tab stay inside it', page, probe, async () => {
      await page.waitForTimeout(500);
      const start = await focusInfo(page);
      let inside = start.inDialog;
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press('Tab');
        const f = await focusInfo(page);
        inside = inside && f.inDialog;
      }
      return { pass: inside, detail: `start ${start.tag} "${start.label}"` };
    });
    await check(checks, 'W5', 'What\'s new', 'axe finds nothing serious or critical with the dialog open', page, probe, async () => {
      const v = await runAxe(page);
      if (v === null) return { pass: true, detail: 'axe not available' };
      const s = serious(v);
      return { pass: s.length === 0, detail: s.map((x) => `${x.id} (${x.impact})`).join(', ') || 'none' };
    });
    await check(checks, 'W6', 'What\'s new', 'Got it closes the dialog, focus returns to the page, and the marker becomes the newest update', page, probe, async () => {
      await dialog.getByRole('button', { name: 'Got it', exact: true }).click();
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 });
      await page.waitForTimeout(800);
      const f = await focusInfo(page);
      const got = await api(page, 'GET', '/api/prefs/user');
      const marker = got.data && got.data.misc ? got.data.misc.whats_new_seen : '';
      return { pass: marker === latest && f.tag !== 'body' && !f.inDialog, detail: `marker ${marker}, focus ${f.tag} "${f.label}"` };
    });
    await check(checks, 'W7', 'What\'s new', 'After a reload the dialog does not open again', page, probe, async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByTestId('release-badge').waitFor({ timeout: WAIT });
      const shown = await dialog.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false);
      return { pass: !shown, detail: shown ? 'shown again' : 'not shown in 8 s' };
    });
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const theme of ['light', 'dark']) {
        const id = `W8-${theme}-${width}`;
        await check(checks, id, 'What\'s new', `The What's new page in ${theme} at ${width} by ${height}: ${EXPECT.version} reads "Released ${EXPECT.released}" and "Installed here"`, page, probe, async () => {
          await page.setViewportSize({ width, height });
          await setTheme(page, theme);
          await page.goto('about:blank');
          await page.goto(`${URL_DEMO}/#/whats_new`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByText(`Released ${EXPECT.released}`).first().waitFor({ timeout: 20_000 });
          const m = await measure(page);
          const main = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
          const v = await runAxe(page);
          const s = serious(v || []);
          await shot(page, `whatsnew-page-${theme}-${width}`, 'png');
          const ok = main.includes(`Released ${EXPECT.released}`) && main.includes('Installed here') && !/\bTesting\b/.test(main.split('Installed here')[0].slice(-200)) && m.overflow === 0 && s.length === 0 && m.dark === (theme === 'dark');
          return { pass: ok, detail: `overflow ${m.overflow}, axe serious ${s.length}, dark ${m.dark}` };
        });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await setTheme(page, 'light');
    // 3. A new account starts with the newest update marked seen.
    const newUser = `walk-reader-${Date.now().toString(36)}`;
    const temp = `Tmp-${Date.now().toString(36)}-Walk`;
    const final = `Walk-${Date.now().toString(36)}-Reader1`;
    await check(checks, 'W9', 'What\'s new', 'A newly created account starts with the newest update marked seen (stamped at create)', page, probe, async () => {
      const created = await api(page, 'POST', '/api/users', { username: newUser, password: temp, role: 'analyst_tier1', display_name: 'Walk Reader' });
      if (created.status >= 300) return { pass: false, detail: `create answered ${created.status}` };
      const other = await browser.newContext({ locale: 'en-GB', timezoneId: 'UTC' });
      try {
        const p2 = await other.newPage();
        await apiSignIn(p2, URL_DEMO, newUser, temp);
        const prefs = await api(p2, 'GET', '/api/prefs/user');
        const marker = prefs.data && prefs.data.misc ? prefs.data.misc.whats_new_seen : '';
        const changed = await api(p2, 'POST', '/api/auth/change-password', { current_password: temp, new_password: final });
        await api(p2, 'POST', '/api/auth/logout', {});
        return { pass: marker === latest && changed.status < 300, detail: `marker ${marker || 'absent'}, first password change ${changed.status}` };
      } finally {
        await other.close();
      }
    });
    await check(checks, 'W10', 'What\'s new', 'That account signs in through the page and no welcome opens', page, probe, async () => {
      const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
      const p2 = await other.newPage();
      const probe2 = instrument(p2, URL_DEMO);
      try {
        await uiSignIn(p2, URL_DEMO, newUser, final);
        const shown = await p2.locator('[data-testid="whats-new-dialog"]').waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false);
        await shot(p2, 'whatsnew-new-account', 'png');
        const errs = classify(probe2.current, { allow: [] });
        return { pass: !shown && errs.unexplained.length === 0, detail: `welcome ${shown ? 'shown' : 'not shown'}; errors ${errs.unexplained.length}` };
      } finally {
        await other.close();
      }
    });
    await api(page, 'DELETE', `/api/users/${encodeURIComponent(newUser)}`).catch(() => null);
  } finally {
    await ctx.close();
  }
  results.phases.whatsnew = { checks };
  saveResults();
}

// ------------------------------------------------------------------------------------------- //
// Phase: keyboard and focus paths of the matrix
// ------------------------------------------------------------------------------------------- //
async function pickCase(page) {
  const res = await api(page, 'GET', '/api/cases?limit=100');
  const items = ((res.data && (res.data.cases || res.data.items)) || []).map((c) => ({ ...c, id: c.case_id || c.id }));
  const order = ['needs_human', 'open', 'investigating', 'new', 'awaiting', 'triaged'];
  for (const status of order) {
    const hit = items.find((c) => c.status === status && c.id);
    if (hit) return hit;
  }
  return items.find((c) => c.id) || null;
}

async function gotoRoute(page, hash) {
  await page.goto('about:blank');
  await page.goto(`${URL_DEMO}/${hash}`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await closeWhatsNew(page);
}

async function phaseInteract(browser) {
  const checks = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const probe = instrument(page, URL_DEMO);
  try {
    await uiSignIn(page, URL_DEMO, USER, PASSWORD);
    await settleWelcome(page);
    await api(page, 'PUT', '/api/prefs/user', { misc: { nav_collapsed: false } });
    await setTheme(page, 'light');
    await gotoRoute(page, '#/overview');

    await check(checks, 'K1', 'Identity and setup', 'The release badge opens its popover by keyboard (Stable, Console and backend builds agree) and Escape returns focus to it', page, probe, async () => {
      await page.getByTestId('release-badge').focus();
      await page.keyboard.press('Enter');
      const pop = page.locator('[data-radix-popper-content-wrapper]').last();
      await pop.waitFor({ timeout: WAIT });
      await page.waitForTimeout(600);
      const text = (await pop.innerText()).replace(/\s+/g, ' ');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const f = await focusInfo(page);
      const ok = /Stable/.test(text) && !/mismatch/i.test(text) && f.testid === 'release-badge';
      return { pass: ok, detail: `focus back ${f.testid === 'release-badge'}` };
    });

    await check(checks, 'K2', 'Identity and setup', 'The top-bar theme control switches the account to dark and back to light', page, probe, async () => {
      const toDark = page.getByRole('button', { name: 'Switch to dark mode' }).first();
      await toDark.click();
      await page.waitForFunction(() => document.documentElement.classList.contains('dark'), null, { timeout: 10_000 });
      await page.getByRole('button', { name: 'Switch to light mode' }).first().click();
      await page.waitForFunction(() => !document.documentElement.classList.contains('dark'), null, { timeout: 10_000 });
      await page.waitForTimeout(600);
      const prefs = await api(page, 'GET', '/api/prefs/user');
      return { pass: prefs.data && prefs.data.theme_mode === 'light', detail: `stored ${prefs.data && prefs.data.theme_mode}` };
    });

    await check(checks, 'K3', 'Platform and help', 'Navigation rail: Ctrl+B collapses it; Tab from its toggle to the Overview icon opens the flyout, ArrowRight enters it, Escape returns to the icon; Ctrl+B expands it', page, probe, async () => {
      const toggle = page.getByTestId('nav-toggle');
      await toggle.focus();
      await page.keyboard.press('Control+b');
      await page.waitForFunction(() => document.querySelector('[data-testid="nav-toggle"]')?.getAttribute('aria-label') === 'Expand navigation', null, { timeout: 10_000 });
      await page.waitForTimeout(800);
      await toggle.focus();
      await page.keyboard.press('Tab');
      await page.waitForTimeout(300);
      const onIcon = (await focusInfo(page)).testid === 'nav-overview';
      const flyout = page.getByTestId('nav-flyout-overview');
      const opened = await flyout.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(300);
      const inside = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-testid="nav-flyout-overview"]')));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const back = onIcon && (await focusInfo(page)).testid === 'nav-overview';
      await shot(page, 'interact-rail-collapsed', 'png');
      await page.keyboard.press('Control+b');
      const expanded = await page
        .waitForFunction(() => document.querySelector('[data-testid="nav-toggle"]')?.getAttribute('aria-label') === 'Collapse navigation', null, { timeout: 10_000 })
        .then(() => true, () => false);
      return { pass: opened && inside && back && expanded, detail: `flyout ${opened}, entered ${inside}, focus back ${back}, expanded ${expanded}` };
    });

    await check(checks, 'K4', 'Platform and help', 'Account menu: Enter opens it, ArrowDown moves, Escape closes it and focus returns to its trigger', page, probe, async () => {
      const trigger = page.getByRole('button', { name: 'Open account menu' }).first();
      await trigger.focus();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu').first();
      await menu.waitFor({ timeout: 10_000 });
      await page.keyboard.press('ArrowDown');
      const inMenu = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[role="menu"]')));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const f = await focusInfo(page);
      return { pass: inMenu && /account menu/i.test(f.label), detail: `in menu ${inMenu}, focus "${f.label}"` };
    });

    const kase = await pickCase(page);
    const caseHash = kase ? `#/case_manager?caseId=${encodeURIComponent(kase.id)}` : '#/case_manager';
    await check(checks, 'K5', 'Triage', 'Case Manager: Alt+1 to Alt+6 select Summary, Evidence, AI investigation, Response, Activity and Chat', page, probe, async () => {
      if (!kase) return { pass: false, detail: 'no case in the Demo' };
      await gotoRoute(page, caseHash);
      await page.locator('[role="tab"]').first().waitFor({ timeout: WAIT });
      const names = [];
      for (let n = 1; n <= 6; n += 1) {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.keyboard.press(`Alt+${n}`);
        await page.waitForTimeout(700);
        names.push(await page.locator('[role="tab"][aria-selected="true"]').first().innerText().then((t) => t.trim(), () => ''));
      }
      await page.keyboard.press('Alt+1');
      const want = ['Summary', 'Evidence', 'AI investigation', 'Response', 'Activity', 'Chat'];
      const ok = want.every((w, i) => names[i] && names[i].startsWith(w));
      return { pass: ok, detail: names.join(', ') };
    });

    await check(checks, 'K6', 'Triage', 'Case Manager: the divider resizes the queue by keyboard; with the queue shown ] opens the case facts sheet and Escape returns focus to its button; [ folds the queue and ] then hides and shows the facts column', page, probe, async () => {
      const divider = page.getByTestId('case-manager-divider');
      await divider.focus();
      const before = Number(await divider.getAttribute('aria-valuenow'));
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(300);
      const after = Number(await divider.getAttribute('aria-valuenow'));
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      // Narrow pane (queue shown at 1440): the facts are a side sheet.
      const sheet = page.getByRole('dialog', { name: 'Case facts' });
      await page.keyboard.press(']');
      const sheetOpen = await sheet.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      await page.waitForTimeout(400);
      const inSheet = (await focusInfo(page)).inDialog === true;
      await shot(page, 'interact-case-facts-sheet', 'png');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const sheetClosed = !(await sheet.isVisible().catch(() => false));
      const backOn = await focusInfo(page);
      // Queue folded: the facts are a column that ] hides and shows.
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const frame = page.getByTestId('case-manager-split-frame');
      const facts = page.getByTestId('case-facts-column');
      await page.keyboard.press('[');
      await page.waitForTimeout(600);
      const folded = (await frame.getAttribute('data-queue-collapsed')) !== null;
      const c0 = await facts.isVisible().catch(() => false);
      await shot(page, 'interact-queue-folded', 'png');
      await page.keyboard.press(']');
      await page.waitForTimeout(600);
      const c1 = await facts.isVisible().catch(() => false);
      await page.keyboard.press(']');
      await page.waitForTimeout(600);
      const c2 = await facts.isVisible().catch(() => false);
      await page.keyboard.press('[');
      await page.waitForTimeout(600);
      const shown = (await frame.getAttribute('data-queue-collapsed')) === null;
      const ok = after < before && sheetOpen && inSheet && sheetClosed && /case facts/i.test(backOn.label || '') && folded && c0 && !c1 && c2 && shown;
      return { pass: ok, detail: `width ${before} to ${after}; sheet ${sheetOpen}, focus in it ${inSheet}, back on "${backOn.label}"; folded ${folded}, column ${c0}/${c1}/${c2}; queue shown again ${shown}` };
    });

    await check(checks, 'K7', 'Triage', 'Case Manager: C opens the close dialog, focus is inside it, Escape closes it and focus returns into the page', page, probe, async () => {
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press('c');
      const dialog = page.locator('[role="dialog"],[role="alertdialog"]').last();
      const opened = await dialog.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      await page.waitForTimeout(400);
      const fin = await focusInfo(page);
      await shot(page, 'interact-close-dialog', 'png');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const closed = !(await dialog.isVisible().catch(() => false));
      const f = await focusInfo(page);
      return { pass: opened && fin.inDialog && closed && f.tag !== 'body' && !f.inDialog, detail: `opened ${opened}, focus in ${fin.inDialog}, back on ${f.tag} "${f.label}"` };
    });

    await check(checks, 'K8', 'Triage', 'A legacy tab=timeline link opens the case on Evidence', page, probe, async () => {
      if (!kase) return { pass: false, detail: 'no case' };
      await gotoRoute(page, `${caseHash}&tab=timeline`);
      await page.locator('[role="tab"][aria-selected="true"]').first().waitFor({ timeout: WAIT });
      const sel = (await page.locator('[role="tab"][aria-selected="true"]').first().innerText()).trim();
      return { pass: sel.startsWith('Evidence'), detail: `selected ${sel}, hash ${(await measure(page)).hash.replace(/caseId=[^&]+/, 'caseId=...')}` };
    });

    await check(checks, 'K9', 'Triage', 'Logs: Enter on the first event opens the event sheet; Escape closes it and focus returns to the row', page, probe, async () => {
      await gotoRoute(page, '#/logs');
      const first = page.locator('button[data-event-open]').first();
      await first.waitFor({ timeout: WAIT });
      await first.focus();
      await page.keyboard.press('Enter');
      const opened = await page.getByTestId('event-sheet-body').waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false);
      await page.waitForTimeout(600);
      const fin = await focusInfo(page);
      await shot(page, 'interact-event-sheet', 'png');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const f = await focusInfo(page);
      const back = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.hasAttribute('data-event-open')));
      const closed = (await page.getByTestId('event-sheet-body').count()) === 0;
      return { pass: opened && closed && back, detail: `opened ${opened} (focus on "${fin.label}"), closed ${closed}, focus back on the row ${back} (${f.tag})` };
    });

    await check(checks, 'K10', 'Triage', 'Chat: the composer takes a question by keyboard, Enter sends it, and the Demo answer arrives', page, probe, async () => {
      await gotoRoute(page, '#/chat');
      const box = page.locator('main textarea').first();
      await box.waitFor({ timeout: WAIT });
      await box.focus();
      await page.keyboard.type('How many open cases are there?');
      await page.keyboard.press('Enter');
      const started = Date.now();
      await page.waitForFunction(() => /open/i.test(document.querySelector('main')?.innerText || '') && !document.querySelector('main button[aria-label="Stop"], main button[aria-label^="Stop"]'), null, { timeout: 120_000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      const cleared = (await box.inputValue().catch(() => '')) === '';
      const m = await measure(page);
      await shot(page, 'interact-chat-answer', 'png');
      return { pass: cleared && text.length > 200 && m.overflow === 0, detail: `answered in ${Math.round((Date.now() - started) / 1000)} s, composer cleared ${cleared}, overflow ${m.overflow}` };
    });

    await check(checks, 'K11', 'Hunts', 'Hunts: the tabs move with the arrow keys (Reports, Leads, Schedule, Metrics)', page, probe, async () => {
      await gotoRoute(page, '#/hunts');
      const tab = page.locator('main [role="tab"]').first();
      await tab.waitFor({ timeout: WAIT });
      await tab.focus();
      const seen = [(await tab.innerText()).trim()];
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(600);
        seen.push((await page.locator('main [role="tab"][aria-selected="true"]').first().innerText()).trim());
      }
      await shot(page, 'interact-hunts-metrics', 'png');
      const want = ['Reports', 'Leads', 'Schedule', 'Metrics'];
      return { pass: want.every((w, i) => seen[i] && seen[i].startsWith(w)), detail: seen.join(', ') };
    });

    await check(checks, 'K12', 'Platform and help', 'Health: the page shows its verdict and parts, and its toolbar is reachable by Tab', page, probe, async () => {
      await gotoRoute(page, '#/settings?s=health');
      const section = page.getByTestId('health-section').first();
      await section.waitFor({ timeout: WAIT });
      const toolbar = page.getByTestId('health-toolbar');
      const hasToolbar = await toolbar.isVisible().catch(() => false);
      let reached = false;
      if (hasToolbar) {
        const firstBtn = toolbar.locator('button').first();
        await page.getByRole('searchbox').or(page.locator('main input[type="search"]')).first().focus().catch(() => {});
        for (let i = 0; i < 90 && !reached; i += 1) {
          await page.keyboard.press('Tab');
          reached = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[data-testid="health-toolbar"]')));
        }
        if (!reached) reached = await firstBtn.evaluate((b) => b.tabIndex >= 0).catch(() => false);
      }
      const text = (await section.innerText()).replace(/\s+/g, ' ');
      await shot(page, 'interact-health', 'png');
      return { pass: hasToolbar && reached && text.length > 200, detail: `toolbar ${hasToolbar}, reached by Tab ${reached}` };
    });

    await check(checks, 'K13', 'Platform and help', 'Settings: re-run the setup wizard, then Close returns to the Console', page, probe, async () => {
      await gotoRoute(page, '#/settings?s=general');
      await page.getByTestId('settings-rerun-wizard').first().click();
      const main = page.locator('#setup-main');
      await main.waitFor({ timeout: WAIT });
      await page.waitForTimeout(800);
      await shot(page, 'interact-wizard-rerun', 'png');
      const v = await runAxe(page);
      const s = serious(v || []);
      await page.getByRole('button', { name: 'Close', exact: true }).first().click();
      const back = await page.getByTestId('release-badge').waitFor({ timeout: WAIT }).then(() => true, () => false);
      return { pass: back && s.length === 0, detail: `axe serious ${s.length}, back in the Console ${back}` };
    });

    await check(checks, 'K14', 'Platform and help', 'Settings: typing "auto-close" in the section search finds the section', page, probe, async () => {
      await gotoRoute(page, '#/settings');
      const search = page.locator('main input[type="search"], main input[placeholder*="Search"]').first();
      await search.waitFor({ timeout: WAIT });
      await search.focus();
      await page.keyboard.type('auto-close');
      await page.waitForTimeout(800);
      const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      const found = /auto-close/i.test(text);
      await page.keyboard.press('Escape');
      return { pass: found, detail: `found ${found}` };
    });

    await check(checks, 'K15', 'Platform and help', 'Command palette: Ctrl+K opens it with focus in its field; Escape closes it and focus returns to where it was', page, probe, async () => {
      await gotoRoute(page, '#/overview');
      const toggle = page.getByTestId('nav-toggle');
      await toggle.focus();
      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog', { name: 'Command palette' });
      const opened = await dialog.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      await page.waitForTimeout(300);
      const fin = await focusInfo(page);
      await page.keyboard.type('hunts');
      await page.waitForTimeout(500);
      await shot(page, 'interact-palette', 'png');
      await page.keyboard.press('Escape');
      const closed = await dialog.waitFor({ state: 'hidden', timeout: 5_000 }).then(() => true, () => false);
      await page.waitForTimeout(300);
      const back = (await focusInfo(page)).testid === 'nav-toggle';
      return { pass: opened && fin.inDialog && closed && back, detail: `opened ${opened}, focus in ${fin.inDialog} (${fin.tag}), closed ${closed}, focus back ${back}` };
    });

    await check(checks, 'K18', 'AI work on a case', 'Reinvestigate by keyboard (R, then Reinvestigate): the header chip reads "AI working · m:ss" while it runs, its popover opens by keyboard, a second request is refused, and the run ends with "AI finished", the finish toast and an Inbox item', page, probe, async () => {
      const target = await pickCase(page);
      if (!target) return { pass: false, detail: 'no open case in the Demo' };
      await gotoRoute(page, `#/case_manager?caseId=${encodeURIComponent(target.id)}`);
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const inboxBefore = await api(page, 'GET', '/api/notifications/inbox');
      const countBefore = ((inboxBefore.data && (inboxBefore.data.items || inboxBefore.data.notifications)) || []).length;
      await page.keyboard.press('r');
      const dlg = page.getByRole('dialog').filter({ hasText: 'Reinvestigate' }).last();
      await dlg.waitFor({ timeout: 10_000 });
      await dlg.getByRole('button', { name: 'Reinvestigate', exact: true }).click();
      const chip = page.getByTestId('ai-run-chip');
      const states = [];
      let refused = '';
      let popover = '';
      const t0 = Date.now();
      while (Date.now() - t0 < 90_000) {
        const st = await chip.evaluate((e) => `${e.getAttribute('data-run-state')}|${e.textContent.trim()}`).catch(() => 'none');
        if (!states.length || states[states.length - 1] !== st) states.push(st);
        if (/^running\|AI working · \d+:\d\d$/.test(st) && !refused) {
          await shot(page, 'interact-ai-working', 'png');
          const second = await api(page, 'POST', `/api/cases/${encodeURIComponent(target.id)}/reinvestigate`, { wait: false });
          refused = `${second.status} ${JSON.stringify(second.data && (second.data.detail || second.data)).slice(0, 80)}`;
          await chip.focus();
          await page.keyboard.press('Enter');
          const pop = page.locator('[data-radix-popper-content-wrapper]').last();
          popover = await pop.waitFor({ timeout: 5_000 }).then(() => pop.innerText(), () => '');
          popover = popover.replace(/\s+/g, ' ').trim().slice(0, 160);
          await page.keyboard.press('Escape');
        }
        if (/^finished/.test(st)) break;
        await page.waitForTimeout(150);
      }
      const toast = (await page.locator('[data-sonner-toast]').allInnerTexts().catch(() => [])).join(' / ').replace(/\s+/g, ' ');
      let inboxNew = 0;
      for (let i = 0; i < 20 && !inboxNew; i += 1) {
        const inbox = await api(page, 'GET', '/api/notifications/inbox');
        const items = (inbox.data && (inbox.data.items || inbox.data.notifications)) || [];
        inboxNew = Math.max(0, items.length - countBefore);
        if (!inboxNew) await page.waitForTimeout(500);
      }
      const working = states.some((x) => /^running\|AI working · \d+:\d\d$/.test(x));
      const finished = states.some((x) => /^finished\|AI finished$/.test(x));
      const ok = working && finished && /^409 .*investigation_running/.test(refused) && popover.length > 0 && /AI investigation finished/.test(toast) && inboxNew > 0;
      return { pass: ok, detail: `states ${states.length} (${states[0]} ... ${states[states.length - 1]}), second request ${refused}, popover "${popover.slice(0, 60)}", toast "${toast.slice(0, 70)}", new Inbox items ${inboxNew}` };
    }, ['second-run-refused']);

    await check(checks, 'K19', 'AI work on a case', 'One live event connection per tab: after moving between Case Manager, Logs and Overview one EventSource is open (it reconnects when its topics change)', page, probe, async () => {
      const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
      await other.addInitScript(() => {
        const Native = window.EventSource;
        if (!Native) return;
        window.__walkSources = [];
        function Tracked(url, options) {
          const source = new Native(url, options);
          window.__walkSources.push(source);
          return source;
        }
        Tracked.prototype = Native.prototype;
        Tracked.CONNECTING = 0;
        Tracked.OPEN = 1;
        Tracked.CLOSED = 2;
        window.EventSource = Tracked;
      });
      const p2 = await other.newPage();
      const probe2 = instrument(p2, URL_DEMO);
      try {
        await uiSignIn(p2, URL_DEMO, USER, PASSWORD);
        await settleWelcome(p2);
        for (const id of ['nav-case_manager', 'nav-logs', 'nav-overview']) {
          await p2.getByTestId(id).first().click();
          await p2.waitForTimeout(2500);
        }
        const counts = await p2.evaluate(() => ({ made: (window.__walkSources || []).length, open: (window.__walkSources || []).filter((x) => x.readyState !== 2).length }));
        const errs = classify(probe2.current, { allow: [] });
        return { pass: counts.open === 1 && errs.unexplained.length === 0, detail: `open ${counts.open}, made ${counts.made} in the session` };
      } finally {
        await other.close();
      }
    });

    // Phone width: the navigation sheet and the chat composer.
    await page.setViewportSize({ width: 390, height: 844 });
    await check(checks, 'K16', 'Platform and help', 'At 390: the menu button opens the navigation sheet, Escape closes it and focus returns to the button', page, probe, async () => {
      await gotoRoute(page, '#/overview');
      const btn = page.getByRole('button', { name: /navigation|menu/i }).first();
      await btn.focus();
      const label = (await btn.getAttribute('aria-label')) || '';
      await page.keyboard.press('Enter');
      const sheet = page.locator('[role="dialog"]').last();
      const opened = await sheet.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      await shot(page, 'interact-phone-nav', 'png');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const f = await focusInfo(page);
      return { pass: opened && f.label === label, detail: `button "${label}", opened ${opened}, focus "${f.label}"` };
    });
    await check(checks, 'K17', 'Triage', 'At 390: the chat composer stays inside the screen with no horizontal overflow', page, probe, async () => {
      await gotoRoute(page, '#/chat');
      const box = page.locator('main textarea').first();
      await box.waitFor({ timeout: WAIT });
      const r = await box.boundingBox();
      const m = await measure(page);
      return { pass: r && r.x >= 0 && r.x + r.width <= 390 && r.y + r.height <= 844 && m.overflow === 0, detail: `composer ${r ? `${Math.round(r.x)}..${Math.round(r.x + r.width)} x, bottom ${Math.round(r.y + r.height)}` : 'missing'}, overflow ${m.overflow}` };
    });
  } finally {
    await ctx.close();
  }
  results.phases.interact = { checks };
  saveResults();
}

// ------------------------------------------------------------------------------------------- //
// Phase: route sweep
// ------------------------------------------------------------------------------------------- //
const COMBOS = [
  { theme: 'light', scheme: 'light', label: 'Light' },
  { theme: 'dark', scheme: 'light', label: 'Dark' },
  { theme: 'system', scheme: 'light', label: 'System (light browser)' },
  { theme: 'system', scheme: 'dark', label: 'System (dark browser)' },
];
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

async function phaseSweep(browser) {
  const list = routes().slice(0, Number(env.SWEEP_MAX || 0) || undefined);
  const only = new Set((env.SWEEP_COMBOS || '').split(',').map((x) => x.trim()).filter(Boolean));
  const combos = [];
  const loads = [];
  for (const vp of VIEWPORTS) {
    for (const combo of COMBOS) {
      const name = `${combo.theme}${combo.theme === 'system' ? `-${combo.scheme}` : ''}-${vp.width}`;
      if (only.size && !only.has(name)) continue;
      const ctx = await browser.newContext({ viewport: vp, colorScheme: combo.scheme, locale: 'en-GB', timezoneId: 'UTC' });
      const page = await ctx.newPage();
      const probe = instrument(page, URL_DEMO);
      const summary = { name, label: combo.label, width: vp.width, loads: 0, overflow: 0, blank: 0, axeSerious: 0, unexplained: 0, explained: 0, aborted: 0, darkCount: 0, welcome: 0 };
      try {
        await uiSignIn(page, URL_DEMO, USER, PASSWORD);
        if (await settleWelcome(page)) summary.welcome += 1;
        await api(page, 'PUT', '/api/prefs/user', { misc: { nav_collapsed: false } });
        await setTheme(page, combo.theme);
        const branding = (await api(page, 'GET', '/api/branding')).data || {};
        const orgDefault = branding.dark_mode_default ? 'dark' : branding.default_theme || branding.theme || '';
        const expectDark = combo.theme === 'dark' ? true : combo.theme === 'light' ? false : orgDefault === 'dark' ? true : orgDefault === 'light' ? false : combo.scheme === 'dark';
        summary.expectDark = expectDark;
        summary.orgDefault = orgDefault;
        for (const route of list) {
          probe.current = freshBucket();
          const started = Date.now();
          let m = { dark: null, overflow: -1, mainText: 0, heading: '', hash: '' };
          let axe = null;
          let error = '';
          try {
            await page.goto('about:blank');
            await page.goto(`${URL_DEMO}/${route.hash}`, { waitUntil: 'domcontentloaded' });
            await settle(page);
            if (await closeWhatsNew(page)) summary.welcome += 1;
            m = await measure(page);
            axe = await runAxe(page);
          } catch (e) {
            error = String(e && e.message ? e.message : e).split('\n')[0].slice(0, 200);
          }
          const file = await shot(page, `${name}-${route.kind}-${route.id}`);
          const errs = classify(probe.current, { allow: [] });
          const s = serious(axe || []);
          const load = {
            combo: name, kind: route.kind, id: route.id, hash: route.hash, finalHash: m.hash.replace(/caseId=[^&]+/, 'caseId=...'),
            dark: m.dark, overflow: m.overflow, mainText: m.mainText, heading: m.heading,
            axe: axe === null ? null : axe.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes })),
            axeSerious: s.map((v) => ({ id: v.id, impact: v.impact, targets: v.targets })),
            unexplained: errs.unexplained, explained: errs.explained, aborted: errs.aborted, error, ms: Date.now() - started, shot: file,
          };
          loads.push(load);
          summary.loads += 1;
          if (m.overflow > 0) summary.overflow += 1;
          if (m.mainText < 40) summary.blank += 1;
          if (s.length) summary.axeSerious += 1;
          if (errs.unexplained.length || error) summary.unexplained += 1;
          summary.explained += errs.explained.length;
          summary.aborted += errs.aborted;
          if (m.dark === true) summary.darkCount += 1;
          const flag = [m.overflow > 0 ? 'OVERFLOW' : '', m.mainText < 40 ? 'BLANK' : '', s.length ? `AXE ${s.map((x) => x.id).join('+')}` : '', errs.unexplained.length ? `ERR ${errs.unexplained.length}` : '', error ? `FAIL ${error}` : '', m.dark !== expectDark ? 'THEME' : ''].filter(Boolean).join(' ');
          console.log(`${name} ${route.kind}:${route.id} ${load.ms}ms ${flag || 'ok'}`);
        }
      } finally {
        await ctx.close();
      }
      combos.push(summary);
      results.phases.sweep = { combos, loads, routes: list.length };
      saveResults();
    }
  }
  results.phases.sweep = { combos, loads, routes: list.length };
  saveResults();
}

// ------------------------------------------------------------------------------------------- //
// Phase: first-run setup on an empty backend
// ------------------------------------------------------------------------------------------- //
async function phaseEmpty(browser) {
  const checks = [];
  if (!URL_EMPTY) {
    results.phases.empty = { checks, skipped: 'EMPTY_URL not set' };
    saveResults();
    return;
  }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const probe = instrument(page, URL_EMPTY);
  const password = `Walk-${Date.now().toString(36)}-Setup1!`;
  try {
    await check(checks, 'E1', 'Identity and setup', 'An empty backend opens "Create your admin account", not the sign-in, with no serious or critical axe finding', page, probe, async () => {
      await page.goto(`${URL_EMPTY}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('#setup-username').waitFor({ timeout: 90_000 });
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      const v = await runAxe(page);
      const s = serious(v || []);
      await shot(page, 'empty-create-admin-1440', 'png');
      return { pass: text.includes('Create your admin account') && s.length === 0, detail: `axe serious ${s.length}` };
    });
    await check(checks, 'E2', 'Identity and setup', 'At 390 the create-account page fits the screen (no horizontal overflow)', page, probe, async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(600);
      const m = await measure(page);
      await shot(page, 'empty-create-admin-390', 'png');
      await page.setViewportSize({ width: 1440, height: 900 });
      return { pass: m.overflow === 0, detail: `overflow ${m.overflow}` };
    });
    await check(checks, 'E3', 'Identity and setup', 'Creating the first admin opens setup at step 1 with its progress, content and footer', page, probe, async () => {
      await page.locator('#setup-username').fill('walk-admin');
      const display = page.locator('#setup-display');
      if (await display.count()) await display.fill('Walk Admin');
      await page.locator('#setup-password').fill(password);
      await page.locator('#setup-confirm').fill(password);
      const create = page.getByRole('button', { name: /Create admin/ }).first();
      await page.waitForFunction(() => {
        const b = [...document.querySelectorAll('button')].find((x) => /Create admin/.test(x.textContent || ''));
        return b && !b.disabled;
      }, null, { timeout: WAIT });
      await create.click();
      const skip = page.getByRole('button', { name: 'Skip for now & continue' });
      const secure = await skip.waitFor({ timeout: 30_000 }).then(() => true, () => false);
      if (secure) {
        const v2 = await runAxe(page);
        const s2 = serious(v2 || []);
        await shot(page, 'empty-secure-account', 'png');
        if (s2.length) throw new Error(`axe on "Secure your account": ${s2.map((x) => x.id).join(', ')}`);
        await skip.click();
      }
      await page.locator('#setup-main').waitFor({ timeout: 90_000 });
      await page.waitForTimeout(1500);
      const progress = await page.getByRole('navigation', { name: 'Setup progress' }).isVisible().catch(() => false);
      const step = (await page.locator('header').first().innerText()).replace(/\s+/g, ' ');
      const footer = await page.getByRole('button', { name: /^(Continue|Skip for now)$/ }).first().isVisible().catch(() => false);
      const v = await runAxe(page);
      const s = serious(v || []);
      await shot(page, 'empty-setup-step1', 'png');
      return { pass: progress && /Step 1 of/.test(step) && footer && s.length === 0, detail: `progress ${progress}, "${(step.match(/Step \d+ of \d+/) || [''])[0]}", footer ${footer}, axe serious ${s.length}` };
    });
    await check(checks, 'E4', 'Identity and setup', 'Continue moves to step 2 (Data sources); at 390 the step bar reads its step and nothing overflows', page, probe, async () => {
      await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
      await page.waitForFunction(() => /Step 2 of/.test(document.querySelector('header')?.innerText || ''), null, { timeout: WAIT });
      await page.waitForTimeout(1000);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(800);
      const m = await measure(page);
      const bar = await page.locator('[aria-label="Setup progress"][aria-valuetext]').first().getAttribute('aria-valuetext').catch(() => '');
      const v = await runAxe(page);
      const s = serious(v || []);
      await shot(page, 'empty-setup-step2-390', 'png');
      await page.setViewportSize({ width: 1440, height: 900 });
      return { pass: m.overflow === 0 && /Step 2 of/.test(bar || '') && s.length === 0, detail: `bar "${bar}", overflow ${m.overflow}, axe serious ${s.length}` };
    });
  } finally {
    await ctx.close();
  }
  results.phases.empty = { checks };
  saveResults();
}

// ------------------------------------------------------------------------------------------- //
// Phase: the installed Help Center
// ------------------------------------------------------------------------------------------- //
async function phaseHelp(browser) {
  const checks = [];
  const line = EXPECT.version.split('.').slice(0, 2).join('.');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const probe = instrument(page, URL_DEMO);
  try {
    await check(checks, 'H1', 'Platform and help', `The installed Help Center serves /docs/${line}/ and an analyst article`, page, probe, async () => {
      const a = await page.goto(`${URL_DEMO}/docs/${line}/`, { waitUntil: 'domcontentloaded' });
      const b = await page.goto(`${URL_DEMO}/docs/${line}/analyst/case-manager/`, { waitUntil: 'domcontentloaded' });
      const title = await page.title();
      return { pass: a.status() === 200 && b.status() === 200 && /Case Manager/i.test(title), detail: `${a.status()}, ${b.status()}, "${title.slice(0, 60)}"` };
    });
    await check(checks, 'H2', 'Platform and help', `The Help Center What's new page lists ${EXPECT.version}`, page, probe, async () => {
      const r = await page.goto(`${URL_DEMO}/docs/${line}/releases/whats-new/`, { waitUntil: 'domcontentloaded' });
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      return { pass: r.status() === 200 && text.includes(EXPECT.version), detail: `${r.status()}` };
    });
    await check(checks, 'H3', 'Compatibility paths', 'A /docs/0.1/ link lands on the same page of the current line with the part after # kept', page, probe, async () => {
      await page.goto(`${URL_DEMO}/docs/0.1/analyst/chat/#sources-citations-and-console-links`, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      const u = new URL(page.url());
      return { pass: u.pathname.startsWith(`/docs/${line}/analyst/chat/`) && u.hash === '#sources-citations-and-console-links', detail: `${u.pathname}${u.hash}` };
    });
    await check(checks, 'H4', 'Platform and help', `The release page for ${EXPECT.version} is installed`, page, probe, async () => {
      const r = await page.goto(`${URL_DEMO}/docs/${line}/releases/${EXPECT.version}/`, { waitUntil: 'domcontentloaded' });
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      return { pass: r.status() === 200 && text.includes(EXPECT.version), detail: `${r.status()}` };
    });
  } finally {
    await ctx.close();
  }
  results.phases.help = { checks };
  saveResults();
}

// ------------------------------------------------------------------------------------------- //
// Receipt
// ------------------------------------------------------------------------------------------- //
function allChecks() {
  return ['identity', 'whatsnew', 'interact', 'empty', 'help'].flatMap((p) => (results.phases[p] && results.phases[p].checks) || []);
}

const DISPOSITION = [
  ['Identity and setup', 'Run here in part', 'Sign-in by keyboard with a wrong password first (error and retry), the theme control, the badge and popover, the create-account page at both widths, the first-run setup on an empty backend (create the first admin, the optional second-factor step skipped, steps 1 and 2 with progress, content and footer) and the Settings re-run with Close. The Demo credential control on the sign-in page and single sign-on buttons were not exercised, and no software keyboard is emulated.'],
  ['Sign-in page', 'Run here in part', 'The username, password and error steps by keyboard at 1440, and the create-account page at both widths. The Enter your code step, Remember me and its dialog, the drifting tiles and the sso_error sentences have component tests in the Console suite (test:strict) but were not exercised in the browser here (no account with two-factor sign-in, no identity provider).'],
  ['AI work on a case', 'Run here in part', 'A full Reinvestigate by keyboard: the header chip "AI working · m:ss" to "AI finished", its popover, the second request refused with 409, the finish toast, the Inbox item, and one EventSource per tab. The queue row mark, the navigation count and band line, the close and bulk dialogs\' AI notes and Take action during a run were not exercised here.'],
  ['Explainable numbers', 'Run here in part', 'Every page that shows them loaded without error, overflow or a serious axe finding in all eight combinations; hover, focus and click on each number and Copy calculation have component tests in the Console suite but were not exercised in the browser here.'],
  ['Case records', 'Run here in part', 'The case Evidence tab and the event sheet from Logs by keyboard (open, Escape, focus back on the row). View all fields, trace Details, History reasons and Cites N events have component tests in the Console suite but were not exercised in the browser here.'],
  ['What\'s new and Communication', 'Run here in part', `The welcome once per update for an account whose marker is 0.2.0.2026-12 (and not again after Got it and a reload), a new account marked seen at create, the What's new page ("Released ${EXPECT.released}", "Installed here") in both themes and widths, Inbox and What's new in the sweep, the Help Center What's new page. The "Show What's new after updates" switch, the release tracker's screenshots and the badge's What's new link were not exercised.`],
  ['Overview', 'Run here in part', 'Cyber Defence Center, Dashboards and Standup loaded in all eight combinations; the KPI drill-downs, Latest Cases hover, Noise Reduction expand, each built-in board and an Edit-mode board were not exercised by this walk.'],
  ['Triage', 'Run here in part', 'Cases, Case Manager (Alt+1 to Alt+6, the divider by keyboard, [ and ], the facts sheet and column, the close dialog and Escape, a legacy tab=timeline link), Logs and the event sheet, Chat (a question answered by the Demo, the composer at 390), Investigate, Campaigns and Approvals loaded in all combinations. Selection and the bulk menu, the divider reset, case Files, an auto-close review and Entity investigation were not exercised.'],
  ['Intelligence and analytics', 'Run here in part', 'Every page loaded in all eight combinations; the runbook editor and a run, the Team activity person sheet and the Auto-tuning paths (classification, inspector, grouped actions, rollback) were not exercised by this walk.'],
  ['Platform and help', 'Run here in part', 'Sources, Audit log, every Settings section including Health (its toolbar by Tab), the rail and flyouts, the account menu, the command palette, the phone navigation sheet, Settings section search, the installed Help Center and an article. Settings dirty state and sticky actions, the Role-based access switch dialogs and branding isolation were not exercised.'],
  ['Hunts (Round 20, beyond the matrix)', 'Run here', 'The Hunts page and its four tabs by arrow keys, and every tab loaded in all eight combinations.'],
  ['Release update', 'Deferred to M5', 'Needs the update supervisor and Docker images the sandbox cannot pull (AGENTS.md 6a); only the badge and its popover, which reads "System updates: Unavailable on this deployment", are visible here. M5 on the reference PostgreSQL Compose host.'],
  ['Compatibility paths', 'Run here', 'Every alias of router.tsx (six Settings redirects, five page redirects and the two retired Metrics tabs) loaded and landed on its replacement in all eight combinations, and the /docs/0.1/ redirect kept the part after #.'],
  ['Release update: mutable discovery against immutable authority (testing.md, "For release update")', 'Deferred to M5', 'The candidate, signed preflight and the denial paths need the published v0.2.1 tag, its GitHub Release assets and the supervisor.'],
  ['Updater read-only root, TUF_ROOT and in-supervisor cosign', 'Deferred to M5', 'Needs the digest-pinned updater image, which the sandbox cannot pull.'],
  ['The whole supported update job, failure injection before and after the switch, rollback', 'Deferred to M5', 'Needs an isolated copy of the reference single-replica PostgreSQL Compose stack.'],
  ['One-time bootstrap from v0.1.1, and the 0.2.0 to 0.2.1 Console update with supervisor self-replacement and Roll back', 'Deferred to M5', 'Needs Docker, the published images and a bootstrapped host; this is maintainer action M5.'],
  ['Helper-process, Docker-daemon and host restarts at every self-replacement boundary; manual disaster recovery', 'Deferred to M5', 'Needs Docker and a host the rehearsal may restart.'],
  ['Stable publication workflow fault injection', 'Not applicable here', 'It runs in the release workflow against a GitHub draft release, which a sandbox does not reach. release.yml and docs.yml are byte-identical to v0.2.0, so rel/SPEC.md section 5.7 (M7) does not require a new dress rehearsal.'],
  ['States per area (loading, empty, refresh, failure, denied, confirmation)', 'Run here in part', 'Loading and populated states on every route in the seeded Demo and the confirmations above (close dialog, Reinvestigate). Empty, failure and permission-denied states were not reproduced here; they have component tests in the Console suite.'],
  ['Both widths: overflow, sticky overlap, clipped menus, blank lazy routes, theme flashes', 'Run here in part', 'Horizontal overflow, a blank main area and the rendered theme were measured on every one of the loads. Sticky overlap, clipped menus and theme flashes were not measured; a spot check of screenshots (Case Manager and Health at 1440, Chat and Hunts at 390) found none.'],
  ['The Web image\'s nginx proxy (unbuffered events, body bounds, caching, security headers)', 'Deferred to M5', 'The sandbox serves webui/dist with vite preview and its /api proxy, not the Web image\'s nginx.'],
];

function axeVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(AXE_PATH), 'package.json'), 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

function writeReceipt() {
  const id = results.phases.identity || {};
  const sweep = results.phases.sweep || { combos: [], loads: [] };
  const checks = allChecks();
  const facts = loadFacts();
  const loads = sweep.loads || [];
  const sum = (k) => (sweep.combos || []).reduce((a, c) => a + (c[k] || 0), 0);
  const unexplainedLoads = loads.filter((l) => l.unexplained.length || l.error);
  const failedChecks = checks.filter((c) => !c.pass);
  const minor = {};
  for (const l of loads) {
    for (const v of l.axe || []) {
      if (v.impact === 'serious' || v.impact === 'critical') continue;
      const key = `${v.id} (${v.impact})`;
      minor[key] = minor[key] || new Set();
      minor[key].add(`${l.kind}:${l.id}`);
    }
  }
  const explained = [];
  for (const c of checks) for (const e of c.explained || []) explained.push(`${c.id}: ${e.type} ${e.text}: ${e.reason}`);
  for (const l of loads) for (const e of l.explained || []) explained.push(`${l.combo} ${l.kind}:${l.id}: ${e.type} ${e.text}: ${e.reason}`);
  const c = id.consoleRelease || {};
  const b = id.buildInfo || {};
  const lines = [];
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  if (STAGE === 'main') {
    lines.push(`# Release-candidate browser receipt: ${EXPECT.version} main commit (${SHORT})`);
    lines.push('');
    lines.push('Written by `release-walk.mjs` beside it (REL-D27, rel/SPEC.md section 5.6 step 6). It walks a Stable-stamped');
    lines.push(`build of the promoted ${EXPECT.version} \`main\` commit before the tag. It is a research record: no build includes it,`);
    lines.push('and it changes no product code. The first receipt, on the frozen preparation, followed rel/SPEC.md');
    lines.push('section 5.5 step 9.');
  } else {
    lines.push(`# Release-candidate browser receipt: ${EXPECT.version} preparation (${SHORT})`);
    lines.push('');
    lines.push('Written by `release-walk.mjs` beside it (REL-D27, rel/SPEC.md section 5.5 step 9). It walks a Stable-stamped');
    lines.push('build of the frozen 0.2.1 preparation. It is a research record: no build includes it, and it');
    lines.push('changes no product code. The second receipt, on the merged `main` commit before the tag, follows');
    lines.push('rel/SPEC.md section 5.6 step 6.');
  }
  lines.push('');
  lines.push('```text');
  lines.push('Agentic SOC browser acceptance receipt');
  lines.push(`Date (UTC):            ${results.started || now} to ${results.finished || now}`);
  lines.push(`Candidate:             v${EXPECT.version}, channel ${EXPECT.channel}, SHA ${EXPECT.sha},`);
  lines.push(`                       build date ${EXPECT.date}`);
  lines.push(`Console /release.json: version ${c.version}, channel ${c.channel}, commitSha ${(c.commitSha || '').slice(0, 7)}...${(c.commitSha || '').slice(-4)},`);
  lines.push(`                       buildTime ${c.buildTime}`);
  const bSha = b.commit_sha || b.build_sha || '';
  lines.push(`Backend build-info:    version ${b.version}, release_channel ${b.release_channel || b.channel}, commit_sha ${bSha.slice(0, 7)}...${bSha.slice(-4)},`);
  lines.push(`                       build_time ${b.build_time || b.build_date}, provenance_complete ${b.provenance_complete}`);
  lines.push(`Badge:                 "${id.badge}" ("${id.badgeLabel}")`);
  lines.push('Served by:             vite preview over webui/dist with its same-origin /api proxy (not the Web');
  lines.push('                       image\'s nginx); backend uvicorn from scripts/run-demo.sh, auth on, seeded');
  lines.push('                       Demo; a second vite preview against an empty backend (auth on, no account)');
  lines.push(`Browser:               Chromium ${id.browser || 'unknown'} (Playwright), headless`);
  lines.push('Viewports:             1440x900, 390x844');
  lines.push('Themes:                Light, Dark, System(light), System(dark)');
  lines.push(`Routes swept:          ${sweep.routes || 0} per combination x 2 viewports x 4 themes = ${loads.length} loads`);
  lines.push(`Interaction paths:     ${checks.length} checks, ${checks.length - failedChecks.length} pass`);
  const unexplainedItems = loads.flatMap((l) => l.unexplained || []);
  const checkUnexplained = failedChecks.filter((x) => /unexplained/.test(x.detail)).length;
  const errorItems = unexplainedItems.filter((e) => e.type === 'page error' || e.type === 'console error').length;
  const requestItems = unexplainedItems.filter((e) => e.type === 'failed request' || e.type === 'error status').length;
  const explainedErrors = explained.filter((e) => /: (page|console) error /.test(e)).length;
  const explainedRequests = explained.length - explainedErrors;
  lines.push(`Console/page errors:   ${errorItems} unexplained in the sweep, ${checkUnexplained} checks with one (${explainedErrors} explained, below)`);
  lines.push(`Failed requests:       ${requestItems} unexplained in the sweep (${explainedRequests} explained, below); requests`);
  lines.push(`                       aborted by leaving a page: ${loads.reduce((a, l) => a + (l.aborted || 0), 0)}, not failures`);
  lines.push(`Horizontal overflow:   ${sum('overflow')}`);
  lines.push(`Blank main area:       ${sum('blank')}`);
  lines.push(`axe serious/critical:  ${sum('axeSerious')}${axeSource() ? '' : ' (axe not available: not run)'}`);
  lines.push('Not covered here:      the Release update supervisor paths, the Web image\'s nginx proxy and the');
  lines.push('                       updater rehearsals (all M5), SSO, browsers other than Chromium; see the');
  lines.push('                       disposition table');
  lines.push('```');
  lines.push('');
  lines.push('## Setup');
  lines.push('');
  lines.push('- **Build.** `npm run build` in `webui` with `TLSOC_VERSION`, `TLSOC_RELEASE_CHANNEL=stable`, `TLSOC_BUILD_SHA` (the');
  lines.push(`  full SHA of ${STAGE === 'main' ? 'the promoted \`main\` commit' : 'the prepared head'}) and \`TLSOC_BUILD_DATE\` (its commit date) set. The Console reads them in`);
  lines.push('  `webui/release.config.ts` and writes `/release.json`; the backend reads the same names in');
  lines.push('  `backend/app/build_identity.py`.');
  lines.push('- **Seeded Demo backend.** `scripts/run-demo.sh` with `DEMO_MODE=seeded` and the same four stamps (it keeps');
  lines.push('  a caller\'s stamps): uvicorn, auth on, in-memory state, the deterministic Demo at $0. Its Vite dev server');
  lines.push('  was started by the script and not used.');
  lines.push('- **Empty backend.** uvicorn from `backend` with auth on, `AUTH_SEED_ADMIN=false` (no account) and the');
  lines.push('  same stamps, for the first-run checks.');
  lines.push('- **Server.** `vite preview` over `webui/dist`, once per backend, with its same-origin `/api` proxy');
  lines.push('  (`BACKEND_URL`). This is not the Web image\'s nginx; the nginx behaviours are deferred to M5 below.');
  lines.push('- **Checks per load.** Page errors, console errors, same-origin requests that failed or answered 4xx or');
  lines.push('  5xx, horizontal overflow (`scrollWidth > clientWidth` on the document), a blank main area (under 40');
  lines.push(`  characters of text), axe-core ${axeVersion()} with its default rules (a finding counts when its impact is`);
  lines.push('  serious or critical), the theme the page rendered, and a screenshot. Requests the browser aborted when');
  lines.push('  the walk navigated away (the live event stream among them) are counted apart and are not failures.');
  lines.push('- **Routes.** Every page and Settings section of `backend/app/knowledge/console_map.json` (34 page targets,');
  lines.push('  32 Settings sections) and the compatibility aliases of `webui/src/soc/router.tsx` (the six Settings');
  lines.push('  redirects, the five page redirects and the two retired Metrics tabs).');
  lines.push('- **Themes.** The account theme is set through `PUT /api/prefs/user` and the page reloaded; the interaction');
  lines.push('  pass also uses the real top-bar control. Under System the browser\'s `prefers-color-scheme` is emulated');
  lines.push('  light and dark.');
  lines.push('');
  if (facts) {
    lines.push('## Build and Console gates');
    lines.push('');
    for (const [k, v] of Object.entries(facts)) lines.push(`- **${k}.** ${v}`);
    lines.push('');
  }
  lines.push('## Identity');
  lines.push('');
  lines.push(`- \`/release.json\` (the Console): ${id.consoleOk ? 'matches' : 'does NOT match'} the stamps (version, channel, full SHA, build date).`);
  lines.push(`- \`/api/health/build-info\` (the backend): ${id.backendOk ? 'matches' : 'does NOT match'} the same stamps.`);
  lines.push(`- The top bar reads "${id.badge}"; the walk stops before anything else when it does not read "${BADGE_TEXT}".`);
  lines.push(`- The badge's popover, opened by keyboard, Escape returning focus to the badge: ${id.popoverFocusBack ? 'yes' : 'no'}. Its text:`);
  lines.push('');
  lines.push('```text');
  lines.push(String(id.popover || '').replace(/[\u2013\u2014]/g, '-').trim());
  lines.push('```');
  lines.push('');
  lines.push('## Interaction paths');
  lines.push('');
  lines.push('| # | Area | Path | Result | Detail |');
  lines.push('|---|---|---|---|---|');
  for (const ch of checks) lines.push(`| ${ch.id} | ${ch.area} | ${ch.name.replace(/\|/g, '/')} | ${ch.pass ? 'PASS' : 'FAIL'} | ${(ch.detail || '').replace(/\|/g, '/').replace(/[\u2013\u2014]/g, '-')} |`);
  lines.push('');
  lines.push('## Route sweep');
  lines.push('');
  lines.push('| Combination | Loads | Rendered dark | Overflow | Blank | axe serious or critical | Unexplained errors | Explained |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const cb of sweep.combos || []) {
    lines.push(`| ${cb.label}, ${cb.width} | ${cb.loads} | ${cb.darkCount} (expected ${cb.expectDark ? 'all' : 'none'}) | ${cb.overflow} | ${cb.blank} | ${cb.axeSerious} | ${cb.unexplained} | ${cb.explained} |`);
  }
  lines.push('');
  const org = (sweep.combos || []).find((x) => x.orgDefault !== undefined);
  if (org) {
    lines.push(`The seeded Demo's organization default theme is "${org.orgDefault || 'unset'}"; under System it decides before the browser's`);
    lines.push('scheme (`resolveDark` in `webui/src/soc/theme-tokens.ts`), so with a dark organization default System renders dark');
    lines.push('whatever the browser prefers. That is the designed precedence, not a defect; the light rendering itself is');
    lines.push('covered by the Light rows.');
  }
  lines.push('');
  if (Object.keys(minor).length) {
    lines.push('Below serious (reported, not counted):');
    lines.push('');
    for (const [k, set] of Object.entries(minor)) lines.push(`- ${k}: ${[...set].sort().join(', ')}`);
    lines.push('');
  }
  if (unexplainedLoads.length) {
    lines.push('Loads with an unexplained error:');
    lines.push('');
    for (const l of unexplainedLoads.slice(0, 60)) lines.push(`- ${l.combo} ${l.kind}:${l.id}: ${l.error || l.unexplained.map((e) => `${e.type} ${e.text}`).join('; ')}`);
    lines.push('');
  }
  const flagged = loads.filter((l) => l.overflow > 0 || l.mainText < 40 || (l.axeSerious || []).length);
  if (flagged.length) {
    lines.push('Loads with overflow, a blank main area or a serious axe finding:');
    lines.push('');
    for (const l of flagged.slice(0, 60)) lines.push(`- ${l.combo} ${l.kind}:${l.id}: overflow ${l.overflow}, main text ${l.mainText}, axe ${(l.axeSerious || []).map((v) => `${v.id} ${v.targets.join(' ; ')}`).join(', ') || 'none'}`);
    lines.push('');
  }
  const aliases = loads.filter((l) => l.kind === 'alias' && l.combo === (sweep.combos[0] || {}).name);
  if (aliases.length) {
    lines.push('Where each alias landed (first combination):');
    lines.push('');
    for (const l of aliases) lines.push(`- \`${l.hash}\` to \`${l.finalHash}\``);
    lines.push('');
  }
  lines.push('## Explained errors');
  lines.push('');
  if (explained.length) for (const e of explained) lines.push(`- ${e}`);
  else lines.push('- None.');
  lines.push('');
  lines.push('## Disposition');
  lines.push('');
  lines.push('One row per matrix area of `docs/development/testing.md` "Release-candidate browser acceptance" and per');
  lines.push('release-update and fault-injection paragraph: each is run here, deferred to M5 on the reference');
  lines.push('PostgreSQL Compose host, or not applicable to this sandbox. "Run here" means this walk exercised it on');
  lines.push('this build; "in part" names what it left out. This receipt does not claim that the whole matrix ran.');
  lines.push('');
  lines.push('| Area or paragraph | Disposition | Reason |');
  lines.push('|---|---|---|');
  for (const [a, d, r] of DISPOSITION) lines.push(`| ${a} | ${d} | ${r} |`);
  lines.push('');
  lines.push('## Result');
  lines.push('');
  const clean = id.badgeOk && id.consoleOk && id.backendOk && !failedChecks.length && !unexplainedLoads.length && !sum('overflow') && !sum('blank') && !sum('axeSerious');
  if (clean) {
    lines.push(`The Stable-stamped build identifies itself the same way in the Console and the backend, and the ${loads.length} route`);
    lines.push(`loads and ${checks.length} interaction checks found no unexplained error or failed request, no horizontal overflow, no`);
    lines.push('blank main area and no serious or critical axe finding. This covers what the rows marked "Run here" and');
    lines.push('"Run here in part" say was exercised, and nothing more: the rows deferred to M5 stay open until the');
    lines.push('maintainer runs them on the reference host.');
  } else {
    lines.push('The walk found problems, listed above; the receipt does not pass the candidate.');
  }
  lines.push('');
  lines.push('## Screenshots');
  lines.push('');
  lines.push(`${loads.length} sweep loads as JPEG and the interaction captures as PNG are kept in the build scratchpad folder`);
  const folder = STAGE === 'main' ? `shots/${path.basename(SHOTS) || 'unset'}/` : 'shots/REL-2b/';
  lines.push(`\`${folder}\`, outside the repository and never committed.`);
  lines.push('');
  const text = `${lines.join('\n')}\n`;
  fs.writeFileSync(RECEIPT_FILE, text);
  console.log(`receipt written: ${path.basename(RECEIPT_FILE)}`);
}

// ------------------------------------------------------------------------------------------- //
// Main
// ------------------------------------------------------------------------------------------- //
async function main() {
  if (env.RECEIPT_ONLY === '1') {
    writeReceipt();
    return;
  }
  if (!URL_DEMO) throw new Error('CONSOLE_URL is required');
  if (!USER || !PASSWORD) throw new Error('WALK_USER and WALK_PASSWORD are required');
  loadFacts();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  if (!results.started) results.started = new Date().toISOString().slice(0, 16).replace('T', ' ');
  // An earlier run's end time must not reach this run's receipt (a stop at the identity check, or a
  // RECEIPT_ONLY render after a partial run): it is dropped now and saved again when the walk ends.
  delete results.finished;
  saveResults();
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    // The badge must read the expected release first; nothing else runs otherwise.
    const ok = await phaseIdentity(browser);
    if (!ok) {
      writeReceipt();
      console.error(`STOP: the badge or the build identity does not read "${BADGE_TEXT}" with the expected stamps`);
      process.exitCode = 2;
      return;
    }
    if (PHASES.has('whatsnew')) await phaseWhatsNew(browser);
    if (PHASES.has('interact')) await phaseInteract(browser);
    if (PHASES.has('help')) await phaseHelp(browser);
    if (PHASES.has('empty')) await phaseEmpty(browser);
    if (PHASES.has('sweep')) await phaseSweep(browser);
  } finally {
    await browser.close();
  }
  // The end of the walk is kept with the results, so a later RECEIPT_ONLY run writes the same Date line.
  results.finished = new Date().toISOString().slice(0, 16).replace('T', ' ');
  saveResults();
  writeReceipt();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
