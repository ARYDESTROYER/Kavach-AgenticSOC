// Before screenshots of the Workspace chat from a seeded Demo (CHATUI spec, part b).
// Env: CONSOLE_URL, CONSOLE_USER, CONSOLE_PASSWORD, PLAYWRIGHT_MODULE, OUT; STEP=start|answer|stream|report|phone.
// Before screenshots of the current Workspace chat (CHATUI spec, part b).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire((process.env.PLAYWRIGHT_MODULE || '.') + '/node_modules/');
const { chromium } = require('playwright');

const URL = process.env.CONSOLE_URL; if (!URL) throw new Error('Set CONSOLE_URL to the seeded Demo console');
const OUT = process.env.OUT || 'before-png';
const STEP = process.env.STEP || 'all';
mkdirSync(OUT, { recursive: true });

async function signIn(page) {
  await page.goto(`${URL}/#/whats_new`, { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  const shell = page.locator('main h1').first();
  await Promise.race([user.waitFor({ timeout: 60_000 }), shell.waitFor({ timeout: 60_000 })]).catch(() => {});
  if (await user.isVisible().catch(() => false)) {
    await user.fill(process.env.CONSOLE_USER);
    await user.press('Enter');
    const pass = page.locator('input[type="password"]:visible').first();
    await pass.waitFor({ timeout: 15_000 });
    await pass.fill(process.env.CONSOLE_PASSWORD);
    await pass.press('Enter');
    await page.getByTestId('release-badge').waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  try {
    await dialog.waitFor({ state: 'visible', timeout: 2_500 });
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  } catch {}
}

async function setTheme(page, t) {
  const status = await page.evaluate(async (t) => {
    const csrf = document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0]));
    const headers = { 'Content-Type': 'application/json' };
    if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
    const res = await fetch('/api/prefs/user', { method: 'PUT', credentials: 'include', headers, body: JSON.stringify({ theme_mode: t }) });
    return res.status;
  }, t);
  if (status >= 300) throw new Error('theme ' + status);
}

async function openChat(page) {
  await page.goto(`${URL}/#/chat`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('main textarea').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2500);
}

async function newChat(page) {
  const btn = page.getByRole('button', { name: /^New chat/ }).first();
  if (await btn.count()) await btn.click().catch(() => {});
  await page.waitForTimeout(2000);
}

async function ask(page, text, { waitDone = true } = {}) {
  const ta = page.locator('main textarea').first();
  await ta.fill(text);
  await ta.press('Enter');
  if (!waitDone) return;
  // Wait until no running turn.
  await page.waitForFunction(() => !document.querySelector('[data-turn-status="running"], [data-turn-status="pending"]') && document.querySelectorAll('article[data-turn-status]').length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
}

const browser = await chromium.launch();

async function desktop(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await signIn(page);
  await setTheme(page, theme);
  await openChat(page);
  await newChat(page);
  await page.screenshot({ path: `${OUT}/desktop-${theme}-start.png` });
  if (theme === 'light') {
    const cards = await page.locator('[data-testid*="starter"], ul[aria-label="Suggested questions"] li').allInnerTexts();
    console.log('CARDS', JSON.stringify(cards.slice(0, 8)));
  }
  return { ctx, page };
}

if (STEP === 'all' || STEP === 'start') {
  for (const theme of ['light', 'dark']) {
    const { ctx } = await desktop(theme);
    await ctx.close();
  }
}

if (STEP === 'all' || STEP === 'answer') {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await signIn(page);
    await setTheme(page, theme);
    await openChat(page);
    await newChat(page);
    // Streaming capture: send and take shots while it runs.
    const ta = page.locator('main textarea').first();
    await ta.fill(process.env.Q || 'Show alerts by severity for the last 3 days');
    await ta.press('Enter');
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(150);
      const running = await page.locator('[data-turn-status="running"]').count();
      if (running) {
        await page.screenshot({ path: `${OUT}/desktop-${theme}-streaming-${i}.png` });
      }
    }
    await page.waitForFunction(() => !document.querySelector('[data-turn-status="running"]'), null, { timeout: 60_000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}/desktop-${theme}-answer.png` });
    // full transcript scroll top
    await page.locator('[data-chat-scroll-lane]').evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/desktop-${theme}-answer-top.png` });
    await ctx.close();
  }
}

const SLOW = `(() => {
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    const res = await orig(input, init);
    if (!String(url).includes('chat/stream') || !res.body) return res;
    const reader = res.body.getReader();
    const dec = new TextDecoder(); const enc = new TextEncoder();
    let buf = '';
    const lines = [];
    const stream = new ReadableStream({
      async pull(ctrl) {
        while (!lines.length) {
          const { done, value } = await reader.read();
          if (done) { if (buf) { lines.push(buf); buf=''; } if (!lines.length) { ctrl.close(); return; } break; }
          buf += dec.decode(value, { stream: true });
          let i; while ((i = buf.indexOf('\\n')) >= 0) { lines.push(buf.slice(0, i + 1)); buf = buf.slice(i + 1); }
        }
        const line = lines.shift();
        await new Promise((r) => setTimeout(r, window.__chatDelay || 700));
        ctrl.enqueue(enc.encode(line));
      },
    });
    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
})();`;

if (STEP === 'stream') {
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(SLOW);
    const page = await ctx.newPage();
    await signIn(page);
    await setTheme(page, theme);
    await openChat(page);
    await newChat(page);
    const ta = page.locator('main textarea').first();
    await ta.fill(process.env.Q || 'Investigate all logs from 198.51.100.77');
    await ta.press('Enter');
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/stream-${theme}-${String(i).padStart(2,'0')}.png` });
      const running = await page.locator('[data-turn-status="running"]').count();
      if (!running && i > 4) break;
    }
    await ctx.close();
  }
}

if (STEP === 'report') {
  const theme = process.env.THEME || 'light';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await signIn(page);
  await setTheme(page, theme);
  await openChat(page);
  await newChat(page);
  await ask(page, process.env.Q || 'Show cases by severity per day for the last 7 days');
  await ask(page, 'Which detection rules created the most cases in the last 7 days?');
  // Add the latest answer to the report.
  const more = page.getByTestId('answer-more-actions').last();
  await more.click();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: /Add answer to report/ }).click().catch(()=>{});
  await page.waitForTimeout(2500);
  const toggle = page.getByTestId('chat-report-toggle');
  const panel = await page.locator('[data-panel="split"]').count();
  if (!panel) { await toggle.click().catch(()=>{}); await page.waitForTimeout(1500); }
  await page.screenshot({ path: `${OUT}/desktop-${theme}-report.png` });
  // history rail with several conversations
  await newChat(page);
  await ask(page, 'What is simulated in Demo Mode, and what is real?');
  await newChat(page);
  await ask(page, 'Write my shift brief for the last 24 hours');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/desktop-${theme}-brief.png` });
  await page.locator('[data-chat-scroll-lane]').evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/desktop-${theme}-brief-top.png` });
  await ctx.close();
}

if (STEP === 'phone') {
  const theme = process.env.THEME || 'light';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await signIn(page);
  await setTheme(page, theme);
  await openChat(page);
  await newChat(page);
  await page.screenshot({ path: `${OUT}/phone-${theme}-start.png` });
  await ask(page, process.env.Q || 'Show cases by severity per day for the last 7 days');
  await page.screenshot({ path: `${OUT}/phone-${theme}-answer.png` });
  await ctx.close();
}

await browser.close();
