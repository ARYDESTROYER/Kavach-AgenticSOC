#!/usr/bin/env node
/**
 * The key guides' visibility check in a running seeded Demo (Round 21, KGD SPEC 13).
 *
 *   node check-guides.mjs <console address> <user name> <password> [--shots <folder>]
 *
 * Run by hand against a running seeded Demo (`DEMO_MODE=seeded scripts/run-demo.sh`, the
 * seeded account is in that script), never in CI; the Demo's development server builds the
 * Help Center bundle the guides' pictures come from. The check reads only: it opens panels and
 * guides and saves nothing, except the account's own theme preference (set to each theme in
 * turn and put back at the end) and What's new marked as seen when it opens. Playwright comes
 * from PLAYWRIGHT_MODULE (a folder whose node_modules holds it) or the global npm root;
 * axe-core from webui/node_modules.
 *
 * Checks (SPEC 13), in both themes:
 *   2  Enrichment, VirusTotal at 1440 x 900: the wide panel, the steps, the stamp, the viewer
 *      with a loaded picture no wider than its own width, this Console's picture last, axe 0
 *      on the open panel, and Tab from the trigger of a closed guide moves past it.
 *   3  URLhaus: Needs key on the three abuse.ch rows, How to set up hidden while the trigger
 *      shows, the viewer with a loaded picture.
 *   4  Sources, Elasticsearch (ECS logs), Configuration: both triggers, the viewer, the code
 *      with the source's feed patterns and its line, no Generate button.
 *  4b  The same tab with both guides open (V-CON-2, I54): two picture viewers, each named
 *      after its own guide, and axe 0 on the page's main region with the best practice rule
 *      landmark-unique run beside the WCAG sets, which leave it out.
 *   5  Settings, Secret keys: the Elasticsearch and OpenAI triggers, the viewer, the code with
 *      the deployment's pattern and its line.
 *   6  Browse connectors, opened from the Sources page (a sheet with no address of its own;
 *      the seeded Demo offers it in place of Add source): the Elasticsearch card lists its
 *      two key guides by title and How to connect, its API key guide opens with its steps,
 *      its stamp and a loaded picture, and axe reads 0 on the sheet.
 *   7  Steps 2 and 4 with every /docs/ request answered 404: the steps are complete, each
 *      picture says it is not available, no console error other than the failed loads.
 *   8  Phone width (390 x 844), steps 2 and 4: no viewer, See the picture on each step with a
 *      picture, the dialog shows a loaded picture, Escape returns focus to the button.
 *
 * It prints one line per check and exits 1 when any check fails. With --shots it saves a
 * screenshot of each open guide (deviceScaleFactor 2) in that folder.
 *
 * With --cls (SPEC 10) it checks nothing else: against a production build served by
 * `vite preview` beside the Demo backend, it loads each touched page cold three times in each
 * theme at 1440 x 900 and sums the layout shifts without recent input from navigation until
 * the page is ready plus one second (ready: no `[data-loading-layout]`, nothing busy in `main`,
 * and the page's own element shown), the measure of the Round 19 smoothness script; the budget
 * is UIL's 0.05 for the worst run.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');
const WAIT = 30_000;
const MISSING = 'The picture is not available here. The steps are complete without it.';

function playwright() {
  const folders = [process.env.PLAYWRIGHT_MODULE, join(REPO, 'webui')];
  try {
    folders.push(dirname(execSync('npm root -g', { encoding: 'utf8' }).trim()));
  } catch {
    /* no npm on the path */
  }
  for (const folder of folders.filter(Boolean)) {
    if (existsSync(join(folder, 'node_modules', 'playwright'))) {
      return createRequire(join(folder, 'node_modules') + '/')('playwright');
    }
  }
  throw new Error('Playwright was not found: set PLAYWRIGHT_MODULE');
}

function parseArgs(argv) {
  const positional = [];
  let shots = null;
  let cls = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--shots') shots = argv[(i += 1)];
    else if (argv[i] === '--cls') cls = true;
    else positional.push(argv[i]);
  }
  if (positional.length !== 3) {
    console.error('usage: node check-guides.mjs <console address> <user name> <password> [--shots <folder>]');
    process.exit(2);
  }
  const [base, user, password] = positional;
  return { base: base.replace(/\/+$/, ''), user, password, shots, cls };
}

const args = parseArgs(process.argv.slice(2));
const { chromium } = playwright();
const AXE = readFileSync(join(REPO, 'webui', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function record(id, theme, width, ok, detail) {
  results.push({ id, theme, width, ok, detail });
  console.log(`${ok ? 'pass' : 'FAIL'}  ${id}  ${theme} ${width}  ${detail}`);
}

async function api(page, method, route, body) {
  return page.evaluate(
    async ({ method, route, body }) => {
      const csrf = document.cookie.split('; ').find((c) => c.startsWith('tlsoc_csrf='));
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
      const res = await fetch(route, { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      return { status: res.status, data };
    },
    { method, route, body },
  );
}

async function closeWhatsNew(page) {
  const dialog = page.locator('[data-testid="whats-new-dialog"]');
  if (await dialog.isVisible().catch(() => false)) {
    const done = dialog.getByRole('button', { name: 'Got it', exact: true });
    if (await done.count()) await done.click().catch(() => {});
    else await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  }
}

let originalTheme = null;

async function signIn(page, theme) {
  await page.goto(`${args.base}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  const user = page.locator('#login-username');
  await user.waitFor({ timeout: 120_000 });
  await user.fill(args.user);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('#login-password').fill(args.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await user.waitFor({ state: 'detached', timeout: WAIT });
  await sleep(1500);
  // The organisation default can be dark, so each theme is set as the account's own choice.
  if (originalTheme === null) {
    const prefs = await api(page, 'GET', '/api/prefs/user');
    originalTheme = (prefs.data && prefs.data.theme_mode) || 'system';
  }
  await api(page, 'PUT', '/api/prefs/user', { theme_mode: theme });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction((t) => document.documentElement.classList.contains('dark') === (t === 'dark'), theme, { timeout: WAIT });
  await sleep(1500);
  await closeWhatsNew(page);
}

async function go(page, hash) {
  await page.goto(`${args.base}/${hash}`, { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  await closeWhatsNew(page);
}

async function shot(page, name, theme, width) {
  if (!args.shots) return;
  mkdirSync(args.shots, { recursive: true });
  await page.screenshot({ path: join(args.shots, `${name}-${theme}-${width}.png`) });
}

/** The open guide's pictures: each loaded, no wider than its own width. */
async function viewerReport(scope) {
  const viewer = scope.locator('[data-testid="key-guide-viewer"]').first();
  if (!(await viewer.isVisible().catch(() => false))) return { viewer: false };
  const pictures = [];
  for (let i = 0; i < 8; i += 1) {
    const img = viewer.locator('[data-testid="key-guide-picture"]').first();
    await img.waitFor({ timeout: WAIT }).catch(() => {});
    await img.evaluate((el) => (el.complete ? null : new Promise((r) => { el.onload = r; el.onerror = r; }))).catch(() => {});
    pictures.push(
      await img
        .evaluate((el) => ({
          src: el.getAttribute('src'),
          kind: el.getAttribute('data-figure-kind'),
          natural: el.naturalWidth,
          shown: el.getBoundingClientRect().width,
          own: Number(el.getAttribute('width')),
        }))
        .catch(() => ({ missing: true })),
    );
    const next = viewer.getByRole('button', { name: 'Next picture' });
    // At its end the button is aria-disabled and keeps focus (review KX-2).
    if ((await next.getAttribute('aria-disabled').catch(() => 'true')) === 'true') break;
    await next.click();
    await sleep(300);
  }
  return { viewer: true, pictures };
}

/** axe on one element: the WCAG sets, and any further rules named in `extra` (enabled by name). */
async function axe(page, selector, extra = []) {
  await page.evaluate(AXE);
  return page.evaluate(async ({ sel, extra }) => {
    const rules = Object.fromEntries(extra.map((id) => [id, { enabled: true }]));
    const res = await window.axe.run(document.querySelector(sel), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], rules });
    return res.violations.map((v) => `${v.id} (${v.nodes.length})`);
  }, { sel: selector, extra });
}

async function openProvider(page, name, title) {
  const sheet = page.locator('[data-testid="enrichment-provider-sheet"]');
  if (await sheet.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden', timeout: 10_000 });
  }
  if (!page.url().includes('s=enrichment')) await go(page, '#/settings?s=enrichment');
  const row = page.locator(`[data-testid="enrichment-provider-${name}"]`).first();
  await row.waitFor({ timeout: WAIT });
  await closeWhatsNew(page);
  await row.getByRole('button', { name: title }).first().click();
  await sheet.waitFor({ timeout: WAIT });
  await sleep(600);
  return page.getByRole('dialog').filter({ has: sheet }).first();
}

async function openGuide(scope, index = 0) {
  await closeWhatsNew(scope.page());
  const trigger = scope.locator('[data-testid="key-guide-trigger"]').nth(index);
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  await scope.locator('[data-testid="key-guide-stamp"]').first().waitFor({ timeout: WAIT });
  await sleep(500);
  return trigger;
}

async function demoSource(page) {
  const listed = await api(page, 'GET', '/api/sources');
  const sources = (listed.data && listed.data.sources) || [];
  return sources.find((x) => x.source_type === 'elasticsearch' && /ECS logs/.test(x.display_name || '')) || sources.find((x) => x.source_type === 'elasticsearch');
}

async function checkVirusTotal(page, theme, width, { blocked = false } = {}) {
  const id = blocked ? '7-virustotal-no-docs' : width === 390 ? '8-virustotal-phone' : '2-virustotal';
  const panel = await openProvider(page, 'virustotal', /^VirusTotal/);
  const panelWidth = await panel.evaluate((el) => el.getBoundingClientRect().width);
  const trigger = await openGuide(panel);
  const steps = await panel.locator('[data-testid="key-guide-panel"] ol > li').count();
  const stamp = (await panel.locator('[data-testid="key-guide-stamp"]').innerText()).trim();
  if (width === 390) {
    const viewer = await panel.locator('[data-testid="key-guide-viewer"]').isVisible().catch(() => false);
    const see = panel.getByRole('button', { name: /^See the picture for step/ });
    const count = await see.count();
    let dialogOk = false;
    let focusBack = false;
    if (count) {
      const button = see.last();
      await button.click();
      const big = page.locator('[data-testid="key-guide-lightbox-picture"]').first();
      await big.waitFor({ timeout: WAIT });
      await big.evaluate((el) => (el.complete ? null : new Promise((r) => { el.onload = r; el.onerror = r; })));
      dialogOk = (await big.evaluate((el) => el.naturalWidth)) > 0;
      await shot(page, 'virustotal-picture', theme, width);
      await page.keyboard.press('Escape');
      await sleep(400);
      focusBack = await button.evaluate((el) => el === document.activeElement);
    }
    await shot(page, 'virustotal-guide', theme, width);
    record(id, theme, width, !viewer && count >= 2 && dialogOk && focusBack,
      `no viewer ${!viewer}; See the picture ${count}; dialog picture loaded ${dialogOk}; focus back ${focusBack}`);
    return;
  }
  await shot(page, blocked ? 'virustotal-guide-no-docs' : 'virustotal-guide', theme, width);
  if (blocked) {
    const missing = await panel.getByText(MISSING).count();
    record(id, theme, width, steps === 3 && missing >= 1, `steps ${steps}; missing lines ${missing}`);
    return;
  }
  const report = await viewerReport(panel);
  await shot(page, 'virustotal-guide-last', theme, width);
  const pictures = report.pictures || [];
  const loaded = pictures.length > 0 && pictures.every((p) => p.natural > 0 && p.shown <= p.own + 0.5);
  const lastConsole = pictures.length > 0 && pictures[pictures.length - 1].kind === 'console';
  const violations = await axe(page, '[data-testid="enrichment-provider-sheet"]');
  await trigger.click();
  await sleep(400);
  await trigger.focus();
  await page.keyboard.press('Tab');
  const past = await page.evaluate(() => {
    const active = document.activeElement;
    const region = document.querySelector('[data-testid="key-guide-panel"]');
    return Boolean(active) && !(region && region.contains(active));
  });
  record(id, theme, width,
    panelWidth >= 700 && steps === 3 && /^Checked on /.test(stamp) && report.viewer && loaded && lastConsole && violations.length === 0 && past,
    `panel ${Math.round(panelWidth)} px; steps ${steps}; stamp "${stamp}"; viewer ${report.viewer}; pictures ${pictures.length} loaded ${loaded}; last is this Console ${lastConsole}; axe ${violations.join(', ') || 0}; Tab passes the closed guide ${past}`);
}

async function checkUrlhaus(page, theme, width) {
  await go(page, '#/settings?s=enrichment');
  const needs = [];
  for (const name of ['urlhaus', 'threatfox', 'malwarebazaar']) {
    const row = page.locator(`[data-testid="enrichment-provider-${name}"]`).first();
    await row.waitFor({ timeout: WAIT });
    needs.push(/Needs key/.test(await row.innerText()));
  }
  const panel = await openProvider(page, 'urlhaus', /^URLhaus/);
  const setupHidden = (await panel.getByText('How to set up', { exact: true }).count()) === 0;
  const triggerShown = await panel.locator('[data-testid="key-guide-trigger"]').first().isVisible();
  await openGuide(panel);
  const report = await viewerReport(panel);
  const loaded = (report.pictures || []).length > 0 && report.pictures.every((p) => p.natural > 0);
  await shot(page, 'urlhaus-guide', theme, width);
  record('3-urlhaus', theme, width, needs.every(Boolean) && setupHidden && triggerShown && loaded,
    `Needs key ${needs.join('/')}; How to set up hidden ${setupHidden}; trigger ${triggerShown}; pictures loaded ${loaded}`);
}

async function checkSource(page, theme, width, { blocked = false } = {}) {
  const id = blocked ? '7-source-no-docs' : width === 390 ? '8-source-phone' : '4-source';
  const source = await demoSource(page);
  if (!source) {
    record(id, theme, width, false, 'no Elasticsearch source in this Demo');
    return;
  }
  await go(page, `#/sources?sourceId=${encodeURIComponent(source.id)}&tab=configuration`);
  const section = page.locator('main');
  await section.locator('[data-testid="key-guide-trigger"]').first().waitFor({ timeout: WAIT });
  const triggers = await section.locator('[data-testid="key-guide-trigger"]').count();
  const keyField = section.locator('[data-guide-field="es_api_key"]').first();
  await openGuide(keyField);
  const code = await keyField.locator('[data-testid="key-guide-panel"] pre').first().innerText().catch(() => '');
  const line = await keyField.locator('[data-testid="key-guide-patterns-line"]').first().innerText().catch(() => '');
  const generate = await section.getByRole('button', { name: /^Generate a/ }).count();
  // The source's feeds (index_patterns) the Console reads, else its pattern list.
  const config = source.config || {};
  const feeds = (config.index_patterns || []).filter((f) => f && f.role !== 'ignore').map((f) => f.pattern);
  const listed = String(config.data_view_pattern || '').split(',').map((p) => p.trim());
  const patterns = [...new Set((feeds.length ? feeds : listed).filter(Boolean))];
  const named = patterns.length > 0 && patterns.every((p) => code.includes(`"${p}"`));
  if (width === 390) {
    const viewer = await keyField.locator('[data-testid="key-guide-viewer"]').isVisible().catch(() => false);
    const see = keyField.getByRole('button', { name: /^See the picture for step/ });
    const count = await see.count();
    let dialogOk = false;
    let focusBack = false;
    if (count) {
      const button = see.first();
      await button.scrollIntoViewIfNeeded();
      await button.click();
      const big = page.locator('[data-testid="key-guide-lightbox-picture"]').first();
      await big.waitFor({ timeout: WAIT });
      await big.evaluate((el) => (el.complete ? null : new Promise((r) => { el.onload = r; el.onerror = r; })));
      dialogOk = (await big.evaluate((el) => el.naturalWidth)) > 0;
      await page.keyboard.press('Escape');
      await sleep(400);
      focusBack = await button.evaluate((el) => el === document.activeElement);
    }
    await shot(page, 'source-guide', theme, width);
    record(id, theme, width, triggers >= 2 && !viewer && count >= 1 && dialogOk && focusBack && named,
      `triggers ${triggers}; no viewer ${!viewer}; See the picture ${count}; dialog picture loaded ${dialogOk}; focus back ${focusBack}; patterns named ${named}`);
    return;
  }
  await shot(page, blocked ? 'source-guide-no-docs' : 'source-guide', theme, width);
  if (blocked) {
    const missing = await keyField.getByText(MISSING).count();
    record(id, theme, width, missing >= 1 && code.length > 0, `missing lines ${missing}; code shown ${code.length > 0}`);
    return;
  }
  const report = await viewerReport(keyField);
  await shot(page, 'source-guide-last', theme, width);
  const loaded = (report.pictures || []).length > 0 && report.pictures.every((p) => p.natural > 0 && p.shown <= p.own + 0.5);
  record(id, theme, width,
    triggers >= 2 && report.viewer && loaded && named && /this source reads/.test(line) && generate === 0,
    `triggers ${triggers}; viewer ${report.viewer}; pictures loaded ${loaded}; patterns ${patterns.join(', ')} named ${named}; line "${line}"; Generate buttons ${generate}`);
}

/**
 * 4b (V-CON-2, I54): both of the source's guides open at once. Their picture viewers are two
 * landmarks, so each must have a name of its own; axe's landmark-unique is a best practice rule
 * the WCAG sets leave out, so it is run by name here.
 */
async function checkSourceBoth(page, theme, width) {
  const id = '4b-source-both-guides';
  const source = await demoSource(page);
  if (!source) {
    record(id, theme, width, false, 'no Elasticsearch source in this Demo');
    return;
  }
  await go(page, `#/sources?sourceId=${encodeURIComponent(source.id)}&tab=configuration`);
  const section = page.locator('main');
  const fields = ['es_url', 'es_api_key'];
  for (const key of fields) {
    const field = section.locator(`[data-guide-field="${key}"]`).first();
    const trigger = field.locator('[data-testid="key-guide-trigger"]').first();
    await trigger.waitFor({ timeout: WAIT });
    // Check 4 left the API key guide open on this same address, so a guide already open is
    // kept open (a second press would close it).
    if ((await trigger.getAttribute('aria-expanded')) === 'true') {
      await field.locator('[data-testid="key-guide-stamp"]').first().waitFor({ timeout: WAIT });
    } else {
      await openGuide(field);
    }
  }
  const names = await section
    .locator('[data-testid="key-guide-viewer"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') || ''));
  const distinct = names.length === fields.length && new Set(names).size === names.length && names.every((n) => n.startsWith('Pictures, '));
  const violations = await axe(page, 'main', ['landmark-unique']);
  await shot(page, 'source-both-guides', theme, width);
  record(id, theme, width, distinct && violations.length === 0,
    `viewers ${names.map((n) => `"${n}"`).join(' and ') || 'none'}; axe with landmark-unique ${violations.join(', ') || 0}`);
}

async function checkSecretKeys(page, theme, width) {
  await go(page, '#/settings?s=keys');
  const triggers = page.locator('[data-testid="key-guide-trigger"]');
  await triggers.first().waitFor({ timeout: WAIT });
  const names = await triggers.evaluateAll((els) => els.map((el) => el.getAttribute('aria-controls') || ''));
  const settings = await api(page, 'GET', '/api/settings');
  const pattern = settings.data && (settings.data.prefs || {}).data_view_pattern;
  const first = triggers.first();
  await first.scrollIntoViewIfNeeded();
  await first.click();
  const region = page.locator(`[id="${await first.getAttribute('aria-controls')}"]`);
  await region.locator('[data-testid="key-guide-stamp"]').waitFor({ timeout: WAIT });
  await sleep(500);
  const title = await region.getAttribute('aria-label');
  const code = await region.locator('pre').first().innerText().catch(() => '');
  const line = await region.locator('[data-testid="key-guide-patterns-line"]').first().innerText().catch(() => '');
  const report = await viewerReport(region);
  await shot(page, 'secret-keys-guide', theme, width);
  // A closed region carries no name (review KGD2-C5), so the guide is read from its host.
  const openai = await page.locator('[data-testid="key-guide-trigger"]').evaluateAll((els) =>
    els.some((el) => el.closest('[data-key-guide]')?.getAttribute('data-key-guide') === 'openai-key'));
  const named = Boolean(pattern) && String(pattern).split(',').map((p) => p.trim()).filter(Boolean).every((p) => code.includes(`"${p}"`));
  record('5-secret-keys', theme, width,
    names.length >= 2 && /Elasticsearch/.test(title || '') && openai && report.viewer && named && /this deployment reads/.test(line),
    `triggers ${names.length}; first "${title}"; OpenAI trigger ${openai}; viewer ${report.viewer}; pattern ${pattern} named ${named}; line "${line}"`);
}

/** The Elasticsearch connector's two key guides, by the titles the Browse card gives them. */
const BROWSE_GUIDES = ['Find your Elastic Cloud endpoint', 'Create a read-only Elasticsearch API key'];

async function checkBrowse(page, theme, width) {
  // Browse connectors is a sheet opened from Sources, not a page with an address (wave 2 found
  // that probing an address never reached it); the seeded Demo shows it in place of Add source.
  await go(page, '#/sources');
  const button = page.getByRole('button', { name: 'Browse connectors', exact: true }).first();
  await button.waitFor({ timeout: WAIT }).catch(() => {});
  if (!(await button.isVisible().catch(() => false))) {
    record('6-browse', theme, width, false, 'no Browse connectors button on Sources (the seeded Demo shows it in place of Add source)');
    return;
  }
  await button.click();
  const sheet = page.locator('[data-testid="browse-connectors"]');
  await sheet.waitFor({ timeout: WAIT });
  const card = sheet.locator('[data-card-key="connector:elasticsearch"]').first();
  await card.waitFor({ timeout: WAIT });
  await card.click();
  const list = sheet.locator('[data-testid="connector-detail"] [data-testid="connector-guide-list"]').first();
  await list.waitFor({ timeout: WAIT });
  const titles = (await list.locator('[data-testid="key-guide-trigger"]').allInnerTexts()).map((t) => t.trim());
  const listed = BROWSE_GUIDES.every((title) => titles.some((t) => t.includes(title)));
  const howTo = await list.getByText('How to connect', { exact: true }).count();
  const keyIndex = titles.findIndex((t) => t.includes(BROWSE_GUIDES[1]));
  if (keyIndex < 0) {
    record('6-browse', theme, width, false, `guides listed: ${titles.join(' | ') || 'none'}`);
    return;
  }
  await openGuide(list, keyIndex);
  const steps = await list.locator('[data-testid="key-guide-panel"] ol > li').count();
  const stamp = (await list.locator('[data-testid="key-guide-stamp"]').first().innerText()).trim();
  const report = await viewerReport(list);
  const loaded = (report.pictures || []).length > 0 && report.pictures.every((p) => p.natural > 0 && p.shown <= p.own + 0.5);
  await shot(page, 'browse-connectors-guide', theme, width);
  const violations = await axe(page, '[data-testid="browse-connectors"]');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  record('6-browse', theme, width,
    listed && howTo >= 1 && steps > 0 && /^Checked on /.test(stamp) && report.viewer && loaded && violations.length === 0,
    `guides "${titles.join('" and "')}"; How to connect ${howTo}; steps ${steps}; stamp "${stamp}"; viewer ${report.viewer}; pictures loaded ${loaded}; axe ${violations.join(', ') || 0}`);
}

/** The touched pages of SPEC 10: their address and the element that says they are shown. */
const CLS_PAGES = [
  ['Sources, a source, Configuration', (id) => `#/sources?sourceId=${encodeURIComponent(id)}&tab=configuration`, '[data-guide-field="es_api_key"]'],
  ['Settings, Integrations, Enrichment', () => '#/settings?s=enrichment', '[data-testid="enrichment-provider-virustotal"]'],
  ['Settings, Secret keys', () => '#/settings?s=keys', '[data-testid="key-guide-trigger"]'],
  ['Settings, Alerting and notifications', () => '#/settings?s=notifications', 'main h2'],
];

async function measureCls() {
  const browser = await chromium.launch();
  let worst = 0;
  try {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, locale: 'en-GB', timezoneId: 'UTC' });
      await context.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__cls += entry.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(WAIT);
      await signIn(page, theme);
      const source = await demoSource(page);
      for (const [name, address, readySelector] of CLS_PAGES) {
        const runs = [];
        for (let i = 0; i < 3; i += 1) {
          await page.goto(`${args.base}/${address(source ? source.id : '')}`, { waitUntil: 'domcontentloaded' });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForFunction((sel) => {
            if (document.querySelector('[data-loading-layout]')) return false;
            if (document.querySelector('main [aria-busy="true"]')) return false;
            return Boolean(document.querySelector(sel));
          }, readySelector, { timeout: 10_000 }).catch(() => {});
          await sleep(1000);
          runs.push(await page.evaluate(() => window.__cls));
          await closeWhatsNew(page);
        }
        runs.sort((a, b) => a - b);
        const max = runs[runs.length - 1];
        worst = Math.max(worst, max);
        record('cls', theme, 1440, max <= 0.05, `${name}: median ${runs[1].toFixed(3)}, worst ${max.toFixed(3)}`);
      }
      await context.close();
    }
  } finally {
    if (originalTheme !== null) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await signIn(page, originalTheme === 'dark' ? 'dark' : 'light').catch(() => {});
      await api(page, 'PUT', '/api/prefs/user', { theme_mode: originalTheme }).catch(() => {});
      await context.close();
    }
    await browser.close();
  }
  console.log(`\nworst first-load layout shift ${worst.toFixed(3)} against 0.05`);
  process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
}

async function run() {
  if (args.cls) return measureCls();
  const browser = await chromium.launch();
  try {
    for (const theme of ['light', 'dark']) {
      for (const width of [1440, 390]) {
        const context = await browser.newContext({
          viewport: { width, height: width === 390 ? 844 : 900 },
          deviceScaleFactor: 2,
          colorScheme: theme,
          locale: 'en-GB',
          timezoneId: 'UTC',
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        page.setDefaultTimeout(WAIT);
        const errors = [];
        const failedLoads = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
        // A refused request is logged by the browser as a console error too; it is listed by
        // its path and status, apart from errors the page itself raised.
        page.on('response', (response) => {
          if (response.status() >= 400) failedLoads.push(`${response.status()} ${new globalThis.URL(response.url()).pathname}`);
        });
        try {
          await signIn(page, theme);
          if (width === 1440) {
            await checkVirusTotal(page, theme, width);
            await checkUrlhaus(page, theme, width);
            await checkSource(page, theme, width);
            await checkSourceBoth(page, theme, width);
            await checkSecretKeys(page, theme, width);
            await checkBrowse(page, theme, width);
            const own = errors.filter((e) => !/Failed to load resource/.test(e));
            record('console', theme, width, own.length === 0,
              `console errors besides failed loads ${own.length}${own.length ? `: ${own[0].slice(0, 160)}` : ''}; failed loads ${[...new Set(failedLoads)].join(', ') || 'none'}`);
            // 7: every /docs/ request answered 404 by the browser.
            errors.length = 0;
            failedLoads.length = 0;
            await context.route('**/docs/**', (route) => route.fulfill({ status: 404, body: '' }));
            await go(page, '#/settings?s=enrichment');
            await checkVirusTotal(page, theme, width, { blocked: true });
            await checkSource(page, theme, width, { blocked: true });
            const other = errors.filter((e) => !/Failed to load resource/.test(e));
            record('7-console', theme, width, other.length === 0, `console errors besides the failed loads ${other.length}${other.length ? `: ${other[0].slice(0, 160)}` : ''}`);
            await context.unroute('**/docs/**');
          } else {
            await checkVirusTotal(page, theme, width);
            await checkSource(page, theme, width);
          }
        } catch (error) {
          record('run', theme, width, false, String((error && error.message) || error).split('\n')[0]);
          await shot(page, 'failure', theme, width).catch(() => {});
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    if (originalTheme !== null) {
      // Put the account's theme preference back as it was.
      const context = await browser.newContext();
      const page = await context.newPage();
      await signIn(page, originalTheme === 'dark' ? 'dark' : 'light').catch(() => {});
      await api(page, 'PUT', '/api/prefs/user', { theme_mode: originalTheme }).catch(() => {});
      await context.close();
    }
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
