// Renders the Health mockup (health-mockup.html beside this file) with Playwright.
// Usage: node render-mockup.mjs <out-dir> [filter]
// Writes one PNG per view, theme and device, plus a full-page desktop capture. Playwright is
// resolved from this folder, or from the node_modules folder named by PLAYWRIGHT_DIR.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  if (!process.env.PLAYWRIGHT_DIR) throw new Error('Set PLAYWRIGHT_DIR to a node_modules folder holding playwright');
  playwright = require(join(process.env.PLAYWRIGHT_DIR, 'playwright'));
}
const { chromium } = playwright;
const here = dirname(fileURLToPath(import.meta.url));
const FILE = pathToFileURL(join(here, 'health-mockup.html')).href;
const OUT = process.argv[2] || join(here, 'png');
const only = process.argv[3];
mkdirSync(OUT, { recursive: true });

const jobs = [];
for (const view of ['degraded', 'healthy'])
  for (const device of ['desktop', 'phone'])
    for (const theme of ['light', 'dark'])
      for (const at of device === 'phone' ? ['top', 'status', 'background'] : ['top'])
        jobs.push({ view, device, theme, at, full: false });
jobs.push({ view: 'degraded', device: 'desktop', theme: 'light', at: 'top', full: true });

const browser = await chromium.launch();
for (const j of jobs) {
  const name = `${j.view}-${j.device}-${j.theme}${j.at !== 'top' ? '-' + j.at : ''}${j.full ? '-full' : ''}`;
  if (only && !name.includes(only)) continue;
  const ctx = await browser.newContext(j.device === 'phone'
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${FILE}?view=${j.view}&device=${j.device}&theme=${j.theme}&at=${j.at}${j.full ? '&full=1' : ''}`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: j.full });
  await ctx.close();
}
await browser.close();
