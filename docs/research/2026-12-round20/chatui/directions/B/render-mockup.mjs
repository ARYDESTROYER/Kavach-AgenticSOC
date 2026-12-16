#!/usr/bin/env node
/**
 * Render direction B's chat-mockup.html (beside this script) to PNG screenshots, one per
 * view, theme and device, plus the answer with the context rail closed and the phone's
 * context Sheet. Usage:
 * node render-mockup.mjs <out-dir> [name-filter]. Loads Playwright from PLAYWRIGHT_MODULE
 * (a directory that holds node_modules/playwright).
 * Convert to WebP afterwards with any tool (quality 82, at most 1440 px wide).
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

const jobs = [];
for (const view of ['start', 'answer', 'running', 'logs', 'brief']) {
  for (const device of ['desktop', 'phone']) {
    for (const theme of ['light', 'dark']) jobs.push({ view, device, theme, extra: '', name: `${view}-${device}-${theme}` });
  }
}
for (const theme of ['light', 'dark']) {
  jobs.push({ view: 'answer', device: 'desktop', theme, extra: '&ctx=closed', name: `answer-closed-desktop-${theme}` });
}
for (const theme of ['light', 'dark']) {
  jobs.push({ view: 'logs', device: 'phone', theme, extra: '&sheet=context', name: `logs-context-phone-${theme}` });
}
const only = process.argv[3];

const browser = await chromium.launch();
for (const job of jobs.filter((j) => !only || j.name.includes(only))) {
  const ctx = await browser.newContext(
    job.device === 'phone'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  );
  const page = await ctx.newPage();
  await page.goto(`${FILE}?view=${job.view}&device=${job.device}&theme=${job.theme}${job.extra}`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}/${job.name}.png` });
  await ctx.close();
}
await browser.close();
