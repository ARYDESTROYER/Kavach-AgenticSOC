#!/usr/bin/env node
/**
 * Render chat-mockup.html (direction C, beside this script) to PNG screenshots, one per view,
 * theme and device, plus "tall" desktop renders that show a whole answer in one picture.
 * Usage: node render-mockup.mjs <out-dir> [name-filter]. Loads Playwright from
 * PLAYWRIGHT_MODULE (a directory that holds node_modules/playwright).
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
const FILTER = process.argv[3] || '';
mkdirSync(OUT, { recursive: true });

const jobs = [];
for (const view of ['start', 'answer', 'running', 'logs', 'brief']) {
  for (const device of ['desktop', 'phone']) {
    for (const theme of ['light', 'dark']) jobs.push({ view, device, theme, extra: '', name: `${view}-${device}-${theme}` });
  }
}
// The end of an answer on a phone: the action row's narrow rule and the follow-ups.
for (const theme of ['light', 'dark']) jobs.push({ view: 'answer', device: 'phone', theme, extra: '&at=end', name: `answer-end-phone-${theme}` });
// Whole answers in one picture (the viewport grows; the shell and composer stay as drawn).
for (const view of ['answer', 'logs', 'brief']) {
  for (const theme of ['light', 'dark']) {
    jobs.push({ view, device: 'desktop', theme, extra: '&tall=1', name: `${view}-tall-desktop-${theme}`, height: { answer: 1460, logs: 1400, brief: 1640 }[view] });
  }
}

const browser = await chromium.launch();
for (const job of jobs.filter((j) => j.name.includes(FILTER))) {
  const ctx = await browser.newContext(
    job.device === 'phone'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: job.height || 900 }, deviceScaleFactor: 1 },
  );
  const page = await ctx.newPage();
  await page.goto(`${FILE}?view=${job.view}&device=${job.device}&theme=${job.theme}${job.extra}`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}/${job.name}.png` });
  await ctx.close();
}
await browser.close();
