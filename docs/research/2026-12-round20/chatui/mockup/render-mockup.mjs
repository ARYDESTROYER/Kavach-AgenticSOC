#!/usr/bin/env node
/**
 * Render chat-mockup.html (beside this script) to PNG screenshots, one per view, theme and
 * device. Usage: node render-mockup.mjs <out-dir>. Loads Playwright from
 * PLAYWRIGHT_MODULE (a directory that holds node_modules/playwright).
 * Convert to WebP afterwards with any tool (quality 80, at most 1440 px wide).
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

const browser = await chromium.launch();
for (const view of ['start', 'answer', 'running', 'logs']) {
  for (const device of ['desktop', 'phone']) {
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext(
        device === 'phone'
          ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }
          : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
      );
      const page = await ctx.newPage();
      await page.goto(`${FILE}?view=${view}&device=${device}&theme=${theme}`);
      await page.waitForSelector('body[data-ready="1"]');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${OUT}/${view}-${device}-${theme}.png` });
      await ctx.close();
    }
  }
}
await browser.close();
