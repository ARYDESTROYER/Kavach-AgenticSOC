// After screenshots of the Workspace chat from a seeded Demo (CHATUI SPEC 9.5, part 2).
// Env: CONSOLE_URL, CONSOLE_USER, CONSOLE_PASSWORD, PLAYWRIGHT_MODULE (a folder holding
// node_modules/playwright, else /opt/node-tools), OUT (PNG folder), ONLY (a name filter).
// Names follow mockup/NN; the shots past 21 are the SPEC's extra states (27 and 28 the
// Case Manager embed, D20).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const base = process.env.PLAYWRIGHT_MODULE || '/opt/node-tools';
const require = createRequire(`${base}/node_modules/`);
const { chromium } = require('playwright');

const URL = process.env.CONSOLE_URL;
if (!URL) throw new Error('Set CONSOLE_URL to the seeded Demo console');
const OUT = process.env.OUT || 'after-png';
const ONLY = process.env.ONLY || '';
mkdirSync(OUT, { recursive: true });

const Q_CHART = 'Show cases by severity per day for the last 7 days';
const Q_LOGS = 'Investigate all logs from 198.51.100.77';
const Q_BRIEF = 'Write my shift brief for the last 24 hours';

const SLOW = `(() => {
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    const res = await orig(input, init);
    if (!String(url).includes('chat/stream') || !res.body) return res;
    const reader = res.body.getReader();
    const dec = new TextDecoder(); const enc = new TextEncoder();
    let buf = ''; const lines = [];
    const stream = new ReadableStream({
      async pull(ctrl) {
        while (!lines.length) {
          const { done, value } = await reader.read();
          if (done) { if (buf) { lines.push(buf); buf = ''; } if (!lines.length) { ctrl.close(); return; } break; }
          buf += dec.decode(value, { stream: true });
          let i; while ((i = buf.indexOf('\\n')) >= 0) { lines.push(buf.slice(0, i + 1)); buf = buf.slice(i + 1); }
        }
        const line = lines.shift();
        await new Promise((r) => setTimeout(r, 700));
        ctrl.enqueue(enc.encode(line));
      },
    });
    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
})();`;

const browser = await chromium.launch();
/** The conversations that existed before this run: the rest are deleted at the end. */
let before = null;

async function signIn(page) {
  await page.goto(`${URL}/#/whats_new`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  const shell = page.getByTestId('release-badge');
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(process.env.CONSOLE_USER);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(process.env.CONSOLE_PASSWORD);
    await pass.press('Enter');
    await shell.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  if (await dialog.isVisible().catch(() => false)) {
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  }
}

async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    const res = await fetch(path, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json };
  }, { method, path, body });
}

async function session({ theme, width = 1440, height = 900, phone = false, slow = false, prep = null }) {
  const ctx = await browser.newContext(
    phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width, height }, deviceScaleFactor: 1 },
  );
  if (slow) await ctx.addInitScript(SLOW);
  const page = await ctx.newPage();
  await signIn(page);
  await api(page, 'PUT', '/api/prefs/user', { theme_mode: theme });
  if (prep) await prep(page);
  return { ctx, page };
}

async function newChat(page) {
  await page.goto(`${URL}/?s=${Date.now()}#/chat`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-chat-dock] textarea').waitFor({ timeout: 30_000 });
  const btn = page.getByRole('button', { name: /^New chat/ }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
  await page.waitForTimeout(2200);
}

async function ask(page, text, { wait = true } = {}) {
  const ta = page.locator('[data-chat-dock] textarea');
  await ta.fill(text);
  await ta.press('Enter');
  if (!wait) return;
  await page.waitForFunction(
    () => !document.querySelector('[data-turn-status="running"]') && document.querySelectorAll('article[data-turn-status]').length > 0,
    null,
    { timeout: 90_000 },
  );
  await page.waitForTimeout(2200);
}

const lane = (page) => page.locator('[data-chat-scroll-lane]');
async function scrollTo(page, selector, block = 'start') {
  await page.evaluate(({ selector, block }) => {
    const els = document.querySelectorAll(selector);
    const el = els[els.length - 1];
    if (el) el.scrollIntoView({ block });
  }, { selector, block });
  await page.waitForTimeout(600);
}

/** Scroll the lane to its top (a new chat holds one exchange: the question first). */
async function toTop(page) {
  await lane(page).evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(600);
}

/** Scroll the last block whose title reads `title` into view. */
async function toBlock(page, title, block = 'start') {
  await page.evaluate(({ title, block }) => {
    const heads = [...document.querySelectorAll('[data-testid="answer-blocks"] figure h4, [data-testid="answer-blocks"] figure [data-block-title]')];
    const hit = heads.filter((h) => (h.textContent || '').trim().startsWith(title)).pop();
    const fig = hit ? hit.closest('figure') : null;
    if (fig) fig.scrollIntoView({ block });
  }, { title, block });
  await page.waitForTimeout(600);
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
}

const want = (name) => !ONLY || name.includes(ONLY);

{
  const { ctx, page } = await session({ theme: 'light' });
  const list = await api(page, 'GET', '/api/chat/conversations?limit=60');
  before = new Set((list.json?.conversations ?? []).map((row) => row.id));
  await ctx.close();
}

try {
  for (const theme of ['light', 'dark']) {
    const n = theme === 'light' ? ['01', '03', '09', '11', '14', '17', '19'] : ['02', '04', '10', '12', '15', '18', '20'];
    if (want('start-desktop')) {
      const { ctx, page } = await session({ theme });
      await newChat(page);
      await shot(page, `${n[0]}-start-desktop-${theme}`);
      await ctx.close();
    }
    if (want('answer-desktop') || want('answer-tall')) {
      const { ctx, page } = await session({ theme });
      await newChat(page);
      await ask(page, Q_CHART);
      await toTop(page);
      await shot(page, `${n[1]}-answer-desktop-${theme}`);
      await page.setViewportSize({ width: 1440, height: 1480 });
      await page.waitForTimeout(800);
      await toTop(page);
      await shot(page, `${n[5]}-answer-tall-desktop-${theme}`);
      await ctx.close();
    }
    if (want('running-desktop')) {
      const { ctx, page } = await session({ theme, slow: true });
      await newChat(page);
      await ask(page, Q_LOGS, { wait: false });
      await page.waitForTimeout(3600);
      await shot(page, `${n[2]}-running-desktop-${theme}`);
      await page.waitForFunction(() => !document.querySelector('[data-turn-status="running"]'), null, { timeout: 120_000 }).catch(() => {});
      await ctx.close();
    }
    if (want('logs-desktop') || want('logs-tall')) {
      const { ctx, page } = await session({ theme });
      await newChat(page);
      await ask(page, Q_LOGS);
      await toBlock(page, 'Matching', 'start');
      await shot(page, `${n[3]}-logs-desktop-${theme}`);
      await page.setViewportSize({ width: 1440, height: 1600 });
      await page.waitForTimeout(800);
      await toTop(page);
      await shot(page, `${n[6]}-logs-tall-desktop-${theme}`);
      await ctx.close();
    }
    if (want('brief-desktop') || want('brief-tall')) {
      const { ctx, page } = await session({ theme });
      await newChat(page);
      await ask(page, Q_BRIEF);
      await scrollTo(page, '[data-block-type="report"]', 'start');
      await shot(page, `${n[4]}-brief-desktop-${theme}`);
      if (theme === 'light') {
        await page.setViewportSize({ width: 1440, height: 1640 });
        await page.waitForTimeout(800);
        await toTop(page);
        await shot(page, '21-brief-tall-desktop-light');
      }
      await ctx.close();
    }
    if (want('start-phone')) {
      const { ctx, page } = await session({ theme, phone: true });
      await newChat(page);
      await shot(page, `${theme === 'light' ? '05' : '06'}-start-phone-${theme}`);
      await ctx.close();
    }
    if (want('answer-phone')) {
      const { ctx, page } = await session({ theme, phone: true });
      await newChat(page);
      await ask(page, Q_CHART);
      if (theme === 'light') {
        await toTop(page);
        await shot(page, '07-answer-phone-light');
      } else {
        await scrollTo(page, '[data-testid="meta-row"]', 'center');
        await shot(page, '08-answer-phone-dark');
      }
      await ctx.close();
    }
  }
  if (want('running-phone')) {
    const { ctx, page } = await session({ theme: 'light', phone: true, slow: true });
    await newChat(page);
    await ask(page, Q_LOGS, { wait: false });
    await page.waitForTimeout(3600);
    await shot(page, '16-running-phone-light');
    await page.waitForFunction(() => !document.querySelector('[data-turn-status="running"]'), null, { timeout: 120_000 }).catch(() => {});
    await ctx.close();
  }
  if (want('logs-phone')) {
    const { ctx, page } = await session({ theme: 'light', phone: true });
    await newChat(page);
    await ask(page, Q_LOGS);
    await toBlock(page, 'Matching', 'start');
    await shot(page, '13-logs-phone-light');
    await ctx.close();
  }
  if (want('report-desktop')) {
    const { ctx, page } = await session({ theme: 'light' });
    await newChat(page);
    await ask(page, Q_CHART);
    await page.getByTestId('answer-more-actions').last().click();
    await page.getByRole('menuitem', { name: /Add answer to report/ }).click().catch(() => {});
    await page.waitForTimeout(2500);
    if (!(await page.locator('[data-panel="split"]').count())) {
      await page.getByTestId('chat-report-toggle').click().catch(() => {});
      await page.waitForTimeout(1500);
    }
    await shot(page, '22-report-desktop-light');
    await ctx.close();
  }
  if (want('inspector')) {
    for (const [name, theme, width, height, collapse] of [
      ['23-inspector-beside-1920-dark', 'dark', 1920, 1080, true],
      ['24-inspector-modal-1440-light', 'light', 1440, 900, false],
    ]) {
      const { ctx, page } = await session({
        theme,
        width,
        height,
        prep: async (p) => {
          if (collapse) await p.evaluate(() => { try { localStorage.setItem('soc.nav.collapsed', '1'); } catch {} });
        },
      });
      await newChat(page);
      await ask(page, Q_LOGS);
      await page.locator('button[data-testid="process-lead"]').last().click();
      await page.waitForTimeout(500);
      await page.locator('[data-testid="run-log-inspect"]:visible').first().click();
      await page.locator('[data-testid="step-inspector"]').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(1200);
      await shot(page, name);
      await ctx.close();
    }
  }
  if (want('breakout')) {
    const { ctx, page } = await session({
      theme: 'light',
      width: 1920,
      height: 1080,
      prep: async (p) => {
        await p.evaluate(() => { try { localStorage.setItem('soc.chat.railCollapsed', '1'); localStorage.setItem('soc.chat.laneWidth', 'full'); } catch {} });
      },
    });
    await newChat(page);
    await ask(page, Q_CHART);
    await scrollTo(page, '[data-testid="answer-blocks"] [data-block-type]', 'center');
    await shot(page, '25-breakout-1920-light');
    await ctx.close();
  }
  if (want('offline')) {
    const { ctx, page } = await session({ theme: 'light' });
    await newChat(page);
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.waitForTimeout(800);
    await shot(page, '26-offline-desktop-light');
    await ctx.setOffline(false);
    await ctx.close();
  }
  if (want('embed')) {
    // The Case Manager embed (D20): its own 42rem start-aligned column, the process line,
    // the panel-framed blocks and the one list, at a desktop and a phone width.
    for (const [name, phone] of [['27-embed-desktop-light', false], ['28-embed-phone-light', true]]) {
      const { ctx, page } = await session({ theme: 'light', phone });
      await page.goto(`${URL}/?e=${Date.now()}#/case_manager`, { waitUntil: 'domcontentloaded' });
      const row = page.locator('[data-testid="case-queue-row"]').first();
      await row.waitFor({ timeout: 30_000 });
      await row.click();
      await page.waitForTimeout(1500);
      await page.keyboard.press('Alt+6');
      const box = page.locator('[data-chat-presentation] textarea').first();
      await box.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1200);
      await box.fill('What happened in this case?');
      await box.press('Enter');
      await page.waitForFunction(
        () => !document.querySelector('[data-chat-presentation] [data-turn-status="running"]') && document.querySelectorAll('[data-chat-presentation] article[data-turn-status]').length > 0,
        null,
        { timeout: 90_000 },
      );
      await page.waitForTimeout(2200);
      await shot(page, name);
      await ctx.close();
    }
  }
} finally {
  // Delete the conversations this run made.
  const { ctx, page } = await session({ theme: 'light' });
  const list = await api(page, 'GET', '/api/chat/conversations?limit=60');
  for (const row of list.json?.conversations ?? []) {
    if (before && !before.has(row.id)) await api(page, 'DELETE', `/api/chat/conversations/${encodeURIComponent(row.id)}`);
  }
  await ctx.close();
  await browser.close();
}
