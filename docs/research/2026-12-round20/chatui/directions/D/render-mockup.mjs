#!/usr/bin/env node
/**
 * Render direction D's chat-mockup.html (beside this script) to numbered PNG screenshots.
 * Usage: node render-mockup.mjs <out-dir>. Loads Playwright from PLAYWRIGHT_MODULE (a
 * directory that holds node_modules/playwright). Convert to WebP afterwards (quality 82).
 * Started from mockup/render-mockup.mjs (direction A); only the job list differs.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(process.env.PLAYWRIGHT_MODULE || HERE, 'node_modules') + '/');
const { chromium } = require('playwright');
const FILE = pathToFileURL(resolve(HERE, 'chat-mockup.html')).href;
const OUT = process.argv[2] || resolve(HERE, 'png');
mkdirSync(OUT, { recursive: true });

const JOBS = [
  ['01', 'start', 'desktop', 'light'],
  ['02', 'start', 'desktop', 'dark'],
  ['03', 'answer', 'desktop', 'light'],
  ['04', 'answer', 'desktop', 'dark'],
  ['05', 'running', 'desktop', 'light'],
  ['06', 'running', 'desktop', 'dark'],
  ['07', 'logs', 'desktop', 'light'],
  ['08', 'logs', 'desktop', 'dark'],
  ['09', 'brief', 'desktop', 'light'],
  ['10', 'brief', 'desktop', 'dark'],
  ['11', 'start', 'phone', 'light'],
  ['12', 'answer', 'phone', 'dark'],
  ['13', 'logs', 'phone', 'light'],
  ['14', 'start', 'phone', 'dark'],
  ['15', 'answer', 'phone', 'light'],
  ['16', 'answer', 'desktop', 'light', '&draft=1', 'draft'],
];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

const browser = await chromium.launch();
for (const [nn, view, device, theme, extra = '', tag = ''] of JOBS) {
  if (only && !only.has(nn)) continue;
  const ctx = await browser.newContext(
    device === 'phone'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`${nn}: ${e.message}`));
  await page.goto(`${FILE}?view=${view}&device=${device}&theme=${theme}${extra}`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}/${nn}-${view}${tag ? `-${tag}` : ''}-${device}-${theme}.png` });
  await ctx.close();
}
await browser.close();
