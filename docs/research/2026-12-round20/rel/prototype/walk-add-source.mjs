// Prototype (REL spec phase): walks the setup wizard's Add a source flow against the es_stub.
// Env: CONSOLE_URL, CONSOLE_USER, CONSOLE_PASSWORD, PLAYWRIGHT_MODULE (the folder that holds node_modules/playwright), OUT.
// Proves the stepped flow can be captured end to end on a fresh install; REL part 1 turns it into scripts/screenshots/.
import { createRequire } from 'node:module';
const require = createRequire((process.env.PLAYWRIGHT_MODULE || '.') + '/node_modules/');
const { chromium } = require('playwright');
const URL = process.env.CONSOLE_URL; const OUT = process.env.OUT;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(URL + '/', { waitUntil: 'domcontentloaded' });
  const user = page.locator('input[autocomplete="username"]:visible').first();
  await user.waitFor({ timeout: 60000 });
  await user.fill(process.env.CONSOLE_USER); await user.press('Enter');
  const pass = page.locator('input[type="password"]:visible').first();
  await pass.waitFor(); await pass.fill(process.env.CONSOLE_PASSWORD); await pass.press('Enter');
  await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
  const btns = async () => (await page.locator('main button:visible, [role=dialog] button:visible').allInnerTexts()).map(s => s.trim().replace(/\s+/g,' ')).filter(Boolean).slice(0, 30);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Add your first source' }).click();
  await page.getByRole('button', { name: /^Elasticsearch \/ ELK/ }).first().click();
  await page.getByRole('textbox', { name: 'Display name' }).fill('Production SIEM');
  await page.getByRole('textbox', { name: 'Elasticsearch URL' }).fill('http://elasticsearch:9200');
  await page.getByRole('textbox', { name: 'API key (read-only)' }).or(page.locator('input[type=password]:visible')).first().fill(process.env.STUB_KEY || 'docs-capture-key');
  const idx = page.getByRole('textbox', { name: 'Index pattern to test' });
  console.log('index value', JSON.stringify(await idx.inputValue()), 'placeholder', await idx.getAttribute('placeholder'));
  await idx.fill('logs-*');
  await page.screenshot({ path: `${OUT}/d-connect-filled.png` });
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await page.waitForFunction(() => /Continue with warnings|Continue|Test again/.test(document.body.innerText) && !/Running|Testing…/.test(document.body.innerText), null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(3000);
  console.log('TEST', await btns());
  await page.screenshot({ path: `${OUT}/e-test.png`, fullPage: false });
  const cont = page.getByRole('button', { name: /^Continue( with warnings)?$/ }).last();
  await cont.click();
  await page.waitForTimeout(1500);
  console.log('DATA', await btns());
  await page.screenshot({ path: `${OUT}/f-data.png` });
  await page.getByRole('button', { name: /^Continue$/ }).last().click();
  await page.waitForTimeout(1500);
  console.log('MAP', await btns());
  await page.screenshot({ path: `${OUT}/g-map.png` });
  await page.getByRole('button', { name: /^Continue$|^Review/ }).last().click();
  await page.waitForTimeout(1500);
  console.log('REVIEW', await btns());
  await page.screenshot({ path: `${OUT}/h-review.png` });
  await page.getByRole('button', { name: 'Save source' }).click();
  await page.waitForTimeout(3000);
  console.log('SAVED', await btns());
  await page.screenshot({ path: `${OUT}/i-saved.png` });
} finally { await browser.close(); }
