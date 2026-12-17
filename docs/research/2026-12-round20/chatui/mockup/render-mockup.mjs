#!/usr/bin/env node
/**
 * Render chat-mockup.html (beside this script) to the PNG screenshots SPEC 6.15 lists, named
 * as the WebP files in this folder (01 to 21). Usage: node render-mockup.mjs <out-dir>
 * [name-filter]. Loads Playwright from PLAYWRIGHT_MODULE (a directory that holds
 * node_modules/playwright). Convert to WebP afterwards at quality 82
 * (`convert in.png -quality 82 out.webp`).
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

// [file name, view, device, theme, extra query, desktop height]
const jobs = [
  ['01-start-desktop-light', 'start', 'desktop', 'light'],
  ['02-start-desktop-dark', 'start', 'desktop', 'dark'],
  ['03-answer-desktop-light', 'answer', 'desktop', 'light'],
  ['04-answer-desktop-dark', 'answer', 'desktop', 'dark'],
  ['05-start-phone-light', 'start', 'phone', 'light'],
  ['06-start-phone-dark', 'start', 'phone', 'dark'],
  ['07-answer-phone-light', 'answer', 'phone', 'light'],
  ['08-answer-phone-dark', 'answer', 'phone', 'dark', '&at=end'],
  ['09-running-desktop-light', 'running', 'desktop', 'light'],
  ['10-running-desktop-dark', 'running', 'desktop', 'dark'],
  ['11-logs-desktop-light', 'logs', 'desktop', 'light'],
  ['12-logs-desktop-dark', 'logs', 'desktop', 'dark'],
  ['13-logs-phone-light', 'logs', 'phone', 'light'],
  ['14-brief-desktop-light', 'brief', 'desktop', 'light'],
  ['15-brief-desktop-dark', 'brief', 'desktop', 'dark'],
  ['16-running-phone-light', 'running', 'phone', 'light'],
  // Whole answers in one picture (the viewport grows; the shell and the composer stay as drawn).
  ['17-answer-tall-desktop-light', 'answer', 'desktop', 'light', '&tall=1', 1480],
  ['18-answer-tall-desktop-dark', 'answer', 'desktop', 'dark', '&tall=1', 1480],
  ['19-logs-tall-desktop-light', 'logs', 'desktop', 'light', '&tall=1', 1600],
  ['20-logs-tall-desktop-dark', 'logs', 'desktop', 'dark', '&tall=1', 1600],
  ['21-brief-tall-desktop-light', 'brief', 'desktop', 'light', '&tall=1', 1640],
];

const browser = await chromium.launch();
for (const [name, view, device, theme, extra = '', height = 900] of jobs.filter((j) => j[0].includes(FILTER))) {
  const ctx = await browser.newContext(
    device === 'phone'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height }, deviceScaleFactor: 1 },
  );
  const page = await ctx.newPage();
  await page.goto(`${FILE}?view=${view}&device=${device}&theme=${theme}${extra}`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await ctx.close();
}
await browser.close();
