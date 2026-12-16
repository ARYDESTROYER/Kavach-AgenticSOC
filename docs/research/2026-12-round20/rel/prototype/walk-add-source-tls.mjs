// Prototype (REL spec phase, revised after the critique): the TLS stand-in through the stepped
// Add a source flow, what one frame shows of each annotated target at several heights (REL-D31),
// and the extended privacy scan (REL-D29).
// Env: CONSOLE_URL, CONSOLE_USER, CONSOLE_PASSWORD, PLAYWRIGHT_MODULE (the folder that holds
// node_modules/playwright), OUT, CA_FILE (the throwaway CA's PEM), FORBID (a JSON list of strings
// the scan must not find). Pass PLAYWRIGHT_BROWSERS_PATH through when the browsers live outside HOME.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire((process.env.PLAYWRIGHT_MODULE || '.') + '/node_modules/');
const { chromium } = require('playwright');
const URL = process.env.CONSOLE_URL; const OUT = process.env.OUT;
const FORBID = JSON.parse(process.env.FORBID || '[]');
const CA = fs.readFileSync(process.env.CA_FILE, 'utf8');
const browser = await chromium.launch();
const report = {};
async function scan(page, label) {
  const found = await page.evaluate((forbid) => {
    const parts = [document.body.innerText];
    for (const el of document.querySelectorAll('input, textarea, select')) parts.push(el.value || '');
    for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
      for (const a of ['placeholder', 'title', 'aria-label', 'alt']) { const v = el.getAttribute(a); if (v) parts.push(v); }
    }
    for (const el of document.querySelectorAll('svg text')) parts.push(el.textContent || '');
    const all = parts.join('\n');
    return forbid.filter((f) => f && all.includes(f));
  }, FORBID);
  report[label + '.privacy'] = found;
}
async function boxes(page, label, targets) {
  const vp = page.viewportSize();
  const out = {};
  for (const [name, loc] of Object.entries(targets)) {
    const b = await loc.boundingBox().catch(() => null);
    out[name] = b ? { y: Math.round(b.y), bottom: Math.round(b.y + b.height), inside: b.y >= 0 && b.y + b.height <= vp.height } : null;
  }
  report[label + '.boxes@' + vp.height] = out;
}
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-GB', timezoneId: 'UTC', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(URL + '/', { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  await user.waitFor({ timeout: 60000 });
  await user.fill(process.env.CONSOLE_USER); await user.press('Enter');
  const pass = page.locator('input[type="password"]:visible').first();
  await pass.waitFor(); await pass.fill(process.env.CONSOLE_PASSWORD); await pass.press('Enter');
  await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
  report['theme.put'] = await page.evaluate(async () => {
    const csrf = (document.cookie.split('; ').find((c) => /csrf/i.test(c.split('=')[0])) || '').split('=')[1] || '';
    const r = await fetch('/api/prefs/user', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-csrf-token': decodeURIComponent(csrf) }, body: JSON.stringify({ theme_mode: 'light' }) });
    return r.status;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Add your first source' }).click();
  await page.getByRole('button', { name: /^Elasticsearch \/ ELK/ }).first().click();
  await page.getByRole('textbox', { name: 'Display name' }).fill('Production SIEM');
  await page.getByRole('textbox', { name: 'Elasticsearch URL' }).fill('https://elasticsearch:9200');
  await page.getByRole('textbox', { name: 'API key (read-only)' }).or(page.locator('input[type=password]:visible')).first().fill('ZG9jczpjYXB0dXJl');
  const caField = page.getByRole('textbox', { name: 'CA certificate (PEM)' }).first();
  await caField.fill(CA);
  const idx = page.getByRole('textbox', { name: 'Index pattern to test' });
  await idx.fill('logs-*');
  const connectTargets = {
    url: page.getByRole('textbox', { name: 'Elasticsearch URL' }),
    key: page.getByRole('textbox', { name: 'API key (read-only)' }).or(page.locator('input[type=password]:visible')).first(),
    ca: caField, index: idx,
    test: page.getByRole('button', { name: 'Test connection', exact: true }),
  };
  for (const h of [900, 1000, 1040, 1100]) {
    await page.setViewportSize({ width: 1440, height: h }); await page.waitForTimeout(400);
    await boxes(page, 'connect', connectTargets);
    await page.screenshot({ path: `${OUT}/connect-${h}.png` });
  }
  await scan(page, 'connect');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await page.getByRole('button', { name: /^Continue( with warnings)?$/ }).last().waitFor({ timeout: 90000 });
  await page.waitForFunction(() => !/Running|Testing…/.test(document.body.innerText), null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const summary = page.getByText(/^Works, with|^Works$/).first();
  report['test.summary'] = await summary.innerText().catch(() => null);
  const testTargets = { summary, continue: page.getByRole('button', { name: /^Continue( with warnings)?$/ }).last(),
    c1: page.getByText(/resolves to/).first(), c2: page.getByText(/issued by/).first(), c5: page.getByText(/not visible to a read-only key/).first(), lastCheck: page.getByText(/Every call answered/).first() };
  for (const h of [900]) {
    await page.setViewportSize({ width: 1440, height: h }); await page.waitForTimeout(400);
    await boxes(page, 'test', testTargets);
    await page.screenshot({ path: `${OUT}/test-${h}.png` });
  }
  await scan(page, 'test');
  report['test.buttons'] = (await page.locator('main button:visible, [role=dialog] button:visible').allInnerTexts()).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 40);
  report['test.c1c2'] = await page.evaluate(() => (document.body.innerText.match(/.*resolves to.*|.*issued by.*|.*expires in.*/g) || []));
} finally { await browser.close(); fs.writeFileSync(`${OUT}/walk-report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
