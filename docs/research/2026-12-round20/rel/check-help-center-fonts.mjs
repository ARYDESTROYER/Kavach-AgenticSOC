// Round 20 (REL part 2a): checks that the built Help Center draws its own fonts.
//
// Serve a built bundle (for example `npm run docs:bundle` in webui/, then
// `python3 -m http.server <port> --bind 127.0.0.1` from webui/public) and run:
//
//   BASE=http://127.0.0.1:<port> node docs/research/2026-12-round20/rel/check-help-center-fonts.mjs
//
// For three pages, two themes and two widths it fails when a font file comes from any
// origin but the page's own or does not load, when body text, a paragraph, bold text or
// code is not drawn in the self-hosted JetBrains Mono, or when a heading or the channel
// banner is not drawn in the self-hosted Inter (read with Chromium's
// CSS.getPlatformFontsForNode, which names the face actually used). Other requests that
// leave the origin are listed, not failed: the Help Center's diagrams load their
// renderer from a script host, which is not a font. Set PLAYWRIGHT_MODULE to the
// Playwright package when it is not resolvable from here.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const BASE = process.env.BASE;
if (!BASE) throw new Error('Set BASE to the served bundle, for example http://127.0.0.1:15656');
const LINE = process.env.DOCS_LINE || '0.2';
const PAGES = ['', 'getting-started/install/', 'operations/health-backup/'];
const PROBES = {
  paragraph: ['.md-typeset p', 'JetBrains Mono'],
  strong: ['.md-typeset strong', 'JetBrains Mono'],
  code: ['.md-typeset code', 'JetBrains Mono'],
  h1: ['.md-typeset h1', 'Inter'],
  h2: ['.md-typeset h2', 'Inter'],
  banner: ['.tlsoc-marquee__item', 'Inter'],
};

const origin = new URL(BASE).origin;
const problems = [];
const otherHosts = new Set();
const fonts = new Set();
const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      await context.addInitScript((mode) => {
        try { localStorage.setItem('soc.theme', mode); } catch { /* storage may be off */ }
      }, theme);
      await context.route('**/*', (route) => {
        const request = route.request();
        const url = request.url();
        if (url.startsWith(origin) || url.startsWith('data:')) return route.continue();
        if (request.resourceType() === 'font') problems.push(`font from another origin: ${url}`);
        else otherHosts.add(url);
        return route.abort();
      });
      const page = await context.newPage();
      page.on('response', (response) => {
        if (response.request().resourceType() !== 'font') return;
        fonts.add(response.url().replace(origin, ''));
        if (response.status() !== 200) problems.push(`font ${response.url()} answered ${response.status()}`);
      });
      for (const path of PAGES) {
        await page.goto(`${BASE}/docs/${LINE}/${path}`, { waitUntil: 'networkidle' });
        await page.evaluate(() => document.fonts.ready);
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
        for (const [name, [selector, family]] of Object.entries(PROBES)) {
          const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
          if (!nodeId) continue;
          const { fonts: drawn } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
          const own = drawn.some((font) => font.isCustomFont && font.familyName.startsWith(family));
          if (!own) {
            const seen = drawn.map((font) => `${font.familyName}${font.isCustomFont ? ' (web font)' : ''}`);
            problems.push(`${theme} ${width}px /${path} ${name}: drawn in ${seen.join(', ') || 'nothing'}`);
          }
        }
        await cdp.detach();
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}

console.log(`Font files fetched (all from ${origin}):`);
for (const font of [...fonts].sort()) console.log(`  ${font}`);
if (otherHosts.size) {
  console.log('Other requests that left the origin (not fonts, blocked here):');
  for (const url of [...otherHosts].sort()) console.log(`  ${url}`);
}
if (problems.length) {
  console.error(`${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log('Every probe is drawn in the self-hosted Console fonts.');
