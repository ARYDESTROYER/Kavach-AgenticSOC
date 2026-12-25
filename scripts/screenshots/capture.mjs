// The Playwright half of the documentation screenshot pipeline (REL-D3). `take.py` starts the
// scene's servers and runs this file with SHOTS_JOB naming a job file: the scene, the Console's
// address, the targets to take and the step table (`steps.json`). For every step it walks the
// Console, and for every target of that step it settles the page, records what the page shows
// (the privacy snapshot of REL-D29), the box and hit-test of every numbered callout (REL-D31) and
// the crop's size (REL-D32), draws the callouts, captures a PNG and removes the callouts. It
// writes one result file; `take.py` makes every decision about the PNG (privacy, fit, size,
// encoding). It refuses to start when its step functions and `steps.json` differ (REL-D34).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const job = JSON.parse(fs.readFileSync(process.env.SHOTS_JOB, 'utf8'));
const require = createRequire(path.join(process.env.PLAYWRIGHT_MODULE || '.', 'node_modules') + '/');
const { chromium } = require('playwright');

const WAIT = 60_000;
const URL = job.url;
const result = { scene: job.scene, facts: {}, targets: {}, steps: {} };

// --------------------------------------------------------------------------------------------- //
// Helpers
// --------------------------------------------------------------------------------------------- //
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A same-origin API call from the page, with the CSRF header the backend asks for. */
async function api(page, method, route, body) {
  return page.evaluate(
    async ({ method, route, body }) => {
      const csrf = document.cookie.split('; ').find((c) => c.startsWith('tlsoc_csrf='));
      const headers = { 'Content-Type': 'application/json' };
      if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.split('=').slice(1).join('='));
      const res = await fetch(route, {
        method,
        credentials: 'include',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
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

async function setConsoleTheme(page, theme) {
  const res = await api(page, 'PUT', '/api/prefs/user', { theme_mode: theme });
  if (res.status >= 300) throw new Error(`the theme write answered ${res.status}`);
}

/** The sign-in page has no session theme: its own Light theme and Dark theme buttons. */
async function setSignInTheme(page, theme) {
  const button = page.getByRole('button', { name: theme === 'dark' ? 'Dark theme' : 'Light theme', exact: true });
  await button.click();
  await page.waitForFunction((t) => document.documentElement.classList.contains('dark') === (t === 'dark'), theme);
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

/** Fonts loaded, nothing busy, no toast (or 6 s since the last), no What's new, no layout change. */
async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 20_000 }).catch(() => {});
  const toastGone = page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, { timeout: 6_000 });
  await toastGone.catch(() => {});
  await closeWhatsNew(page);
  // A step heading takes focus for screen readers when a step opens; its focus ring is not
  // part of what a reader sees on arrival, so it is blurred before a capture.
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && active.matches('h1, h2, h3, [tabindex="-1"]')) active.blur();
  });
  for (let i = 0; i < 20; i += 1) {
    const still = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const sample = () => JSON.stringify([document.body.scrollHeight, ...[...document.querySelectorAll('main, [role="dialog"]')].map((el) => {
            const r = el.getBoundingClientRect();
            return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
          })]);
          const before = sample();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(before === sample())));
        }),
    );
    if (still) break;
    await sleep(100);
  }
  await sleep(250);
}

/** What a capture can show (REL-D29): the text, every field value, the named attributes, SVG text. */
function collectSnapshot() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const inputs = [...document.querySelectorAll('input, textarea, select')]
    .filter(visible)
    .map((el) => ({ type: (el.getAttribute('type') || el.tagName).toLowerCase(), value: el.value || '' }));
  const attrs = [];
  for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
    for (const name of ['placeholder', 'title', 'aria-label', 'alt']) {
      const value = el.getAttribute(name);
      if (value) attrs.push(value);
    }
  }
  const svg = [...document.querySelectorAll('svg text')].map((el) => el.textContent || '');
  // Canvas pixels cannot be scanned: every visible canvas's box, so `shoot` can count the
  // ones inside the captured area (REL-D29; `take.py` fails such a target without a reason).
  const canvases = [...document.querySelectorAll('canvas')].filter(visible).map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  return { text: document.body.innerText, inputs, attrs, svg, canvases };
}

/** How many of `boxes` overlap the captured area `frame` ({x, y, width, height}). */
function boxesInside(boxes, frame) {
  return boxes.filter(
    (b) => b.x < frame.x + frame.width && frame.x < b.x + b.width && b.y < frame.y + frame.height && frame.y < b.y + b.height,
  ).length;
}

/**
 * Park the pointer where it hovers nothing a reader could take for a state: a step's last
 * click leaves it over whatever opens beneath (a connector card drawn in its hover style),
 * so before every capture it moves to the first corner whose element is not interactive.
 */
async function parkPointer(page, viewport) {
  const spots = [
    [viewport.width - 2, 1],
    [viewport.width - 2, viewport.height - 2],
    [1, viewport.height - 2],
    [1, 1],
  ];
  for (const [x, y] of spots) {
    const calm = await page.evaluate(
      ([px, py]) => {
        const el = document.elementFromPoint(px, py);
        return (
          !el ||
          !el.closest(
            'a, button, input, select, textarea, label, summary, tr, li, [role="button"], [role="link"], [role="option"], [role="row"], [role="menuitem"], [role="tab"], [tabindex]',
          )
        );
      },
      [x, y],
    );
    if (calm) {
      await page.mouse.move(x, y);
      return;
    }
  }
  await page.mouse.move(spots[0][0], spots[0][1]);
}

/**
 * The callouts: a 3 px amber ring with a 1 px ink line inside and a numbered amber disc.
 * The disc sits just outside its ring's left edge, centred on the ring's height, so two
 * targets that touch each keep their number beside their own ring (a disc at a top-left
 * corner reads as the neighbour's above it). When that place would cover another ring, a
 * disc already placed, visible text or a control, or leave the frame, the disc takes the
 * first free of: the ring's top-left corner (10 px outward), above the ring's centre, the
 * top-right corner and the right middle. With none free it keeps the first place that covers
 * no ring or disc, else the left middle.
 */
async function drawCallouts(page, notes) {
  await page.evaluate((notes) => {
    const layer = document.createElement('div');
    layer.id = '__shots_callouts';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const D = 24;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const rings = notes.map(({ abs }) => ({ x: abs.x - 4, y: abs.y - 4, w: abs.width + 8, h: abs.height + 8 }));
    const placed = [];
    const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const inFrame = (d) => d.x >= 2 && d.y >= 2 && d.x + D <= W - 2 && d.y + D <= H - 2;
    const onScreen = (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < W && r.top < H;
    // What a disc must not cover: visible text and the page's controls and icons.
    const ink = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent || !node.textContent.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (onScreen(r)) ink.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    for (const el of document.querySelectorAll('svg, img, input, textarea, select, button, [role="checkbox"], [role="radio"], [role="switch"]')) {
      const r = el.getBoundingClientRect();
      if (onScreen(r) && getComputedStyle(el).visibility !== 'hidden') ink.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    notes.forEach((note, i) => {
      const { x, y, width, height } = note.abs;
      const ring = rings[i];
      const candidates = [
        { x: ring.x - 4 - D, y: ring.y + ring.h / 2 - D / 2 },
        { x: x - 5 - 10 - D / 2, y: y - 5 - 10 - D / 2 },
        { x: ring.x + ring.w / 2 - D / 2, y: ring.y - 4 - D },
        { x: x + width + 5 + 10 - D / 2, y: y - 5 - 10 - D / 2 },
        { x: ring.x + ring.w + 4, y: ring.y + ring.h / 2 - D / 2 },
      ].map((c) => ({ x: Math.round(c.x), y: Math.round(c.y), w: D, h: D }));
      const blockers = [...rings.filter((_, j) => j !== i), ...placed];
      const clear = (c) => inFrame(c) && !blockers.some((b) => overlaps(c, b));
      const free = candidates.find((c) => clear(c) && !ink.some((b) => overlaps(c, b))) || candidates.find(clear);
      const disc = free || { ...candidates[0], x: Math.max(2, candidates[0].x), y: Math.max(2, candidates[0].y) };
      placed.push(disc);
      const ringEl = document.createElement('div');
      ringEl.style.cssText =
        `position:fixed;left:${ring.x}px;top:${ring.y}px;width:${ring.w}px;height:${ring.h}px;` +
        'border:3px solid rgb(235,155,20);border-radius:8px;box-shadow:inset 0 0 0 1px rgb(17,24,39);box-sizing:border-box;';
      const discEl = document.createElement('div');
      discEl.textContent = String(note.n);
      discEl.style.cssText =
        `position:fixed;left:${disc.x}px;top:${disc.y}px;width:${D}px;height:${D}px;` +
        'border-radius:12px;background:rgb(235,155,20);color:rgb(17,24,39);font:700 13px/24px system-ui,sans-serif;' +
        'text-align:center;box-shadow:0 0 0 1px rgb(17,24,39);';
      layer.append(ringEl, discEl);
    });
    document.documentElement.append(layer);
  }, notes);
}

async function removeCallouts(page) {
  await page.evaluate(() => document.getElementById('__shots_callouts')?.remove());
}

/**
 * A crop's `fit` (Round 21, KGD review KX-1): the column the selector names (the crop
 * element's nearest ancestor that matches, or itself) is drawn narrower for the shot, so the
 * crop element is the box's width less 16 px a side and a column wider than the box wraps
 * inside the frame instead of being cut at its right edge. A column with padding of its own is
 * widened by that padding, measured once. Returns whether it applied; `unfitCrop` puts the
 * width back.
 */
async function fitCrop(page, crop) {
  if (!crop || typeof crop.fit !== 'string' || !Array.isArray(crop.box)) return false;
  const width = crop.box[0] - 32;
  const element = page.locator(crop.selector).first();
  const applied = await element.evaluate((el, { fit, width }) => {
    const target = el.closest(fit) || document.querySelector(fit);
    if (!target) return false;
    target.setAttribute('data-shots-fit', target.style.maxWidth);
    target.style.maxWidth = `${width}px`;
    return true;
  }, { fit: crop.fit, width });
  if (!applied) throw new Error(`the crop's fit element ${crop.fit} was not found`);
  await sleep(150);
  await element.evaluate((el, { width }) => {
    const target = document.querySelector('[data-shots-fit]');
    const short = width - el.getBoundingClientRect().width;
    if (target && short > 0.5) target.style.maxWidth = `${width + Math.round(short)}px`;
  }, { width });
  await sleep(300);
  return true;
}

async function unfitCrop(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-shots-fit]')) {
      el.style.maxWidth = el.getAttribute('data-shots-fit') || '';
      el.removeAttribute('data-shots-fit');
    }
  });
}

/** The box of a crop: the element padded 16 px, or a 16:10 box of `box` CSS pixels around it. */
async function cropClip(page, crop, viewport) {
  if (!crop) return null;
  if (crop.selector === undefined) return { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
  const element = page.locator(crop.selector).first();
  // A step places its element; only an element whose top is off screen is scrolled, to the
  // top of its pane 24 px below the edge (an element taller than the frame would otherwise
  // be centred, its top and heading lost).
  let box = await element.boundingBox();
  if (!box || box.y < 0 || box.y > viewport.height - 120) {
    await element.evaluate((el) => {
      const before = el.style.scrollMarginTop;
      el.style.scrollMarginTop = '24px';
      el.scrollIntoView({ block: 'start', inline: 'nearest' });
      el.style.scrollMarginTop = before;
    });
    await sleep(300);
    box = await element.boundingBox();
  }
  if (!box) throw new Error(`the crop element ${crop.selector} was not found`);
  if (!crop.box) {
    return { x: Math.max(0, box.x - 16), y: Math.max(0, box.y - 16), width: box.width + 32, height: box.height + 32 };
  }
  const [width, height] = crop.box;
  // `top`: the space kept above the element (16 by default), for an element with something
  // close above it that the frame must leave out (the chat question above an answer).
  const above = Number.isInteger(crop.top) ? crop.top : 16;
  const x = Math.min(Math.max(0, box.x - 16), Math.max(0, viewport.width - width));
  const y = Math.min(Math.max(0, box.y - above), Math.max(0, viewport.height - height));
  return { x, y, width, height };
}

/** A target's viewport: a phone, or a desktop 1440 (or its declared width) by 900 (or its height). */
function viewportOf(target) {
  return target.viewport === 'phone' ? { width: 390, height: 844 } : { width: target.width || 1440, height: target.height || 900 };
}

async function shoot(state, target, keys) {
  const { page } = state;
  const started = Date.now();
  const viewport = viewportOf(target);
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: target.theme, reducedMotion: target.motion ? 'no-preference' : 'reduce' });
  if (target.scroll) {
    // To the top of its scroll pane, 24 px below the pane's edge.
    await keys[target.scroll].evaluate((el) => {
      const before = el.style.scrollMarginTop;
      el.style.scrollMarginTop = '24px';
      el.scrollIntoView({ block: 'start', inline: 'nearest' });
      el.style.scrollMarginTop = before;
    });
  }
  await parkPointer(page, viewport);
  await settle(page);
  const fitted = await fitCrop(page, target.crop);
  const snapshot = await page.evaluate(collectSnapshot);
  const clip = await cropClip(page, target.crop, viewport);
  const frame = clip ? [clip.width, clip.height] : [viewport.width, viewport.height];
  snapshot.canvas = boxesInside(snapshot.canvases || [], clip || { x: 0, y: 0, width: viewport.width, height: viewport.height });
  delete snapshot.canvases;
  const annotations = [];
  for (const note of target.annotate || []) {
    const locator = keys[note.target];
    const box = locator ? await locator.boundingBox().catch(() => null) : null;
    if (!box) {
      annotations.push({ n: note.n, target: note.target, box: null, hits: [] });
      continue;
    }
    const hits = await locator.evaluate((el, b) => {
      const points = [
        [b.x + b.width / 2, b.y + b.height / 2],
        [b.x + 4, b.y + 4],
        [b.x + b.width - 4, b.y + 4],
        [b.x + 4, b.y + b.height - 4],
        [b.x + b.width - 4, b.y + b.height - 4],
      ];
      return points.map(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit) && (hit === el || el.contains(hit) || (el.labels && [...el.labels].some((l) => l.contains(hit))));
      });
    }, box);
    const offset = clip ? { x: clip.x, y: clip.y } : { x: 0, y: 0 };
    annotations.push({
      n: note.n,
      target: note.target,
      abs: box,
      box: { x: box.x - offset.x, y: box.y - offset.y, width: box.width, height: box.height },
      hits,
    });
  }
  const drawable = annotations.filter((a) => a.abs);
  if (drawable.length) await drawCallouts(page, drawable);
  const png = path.join(job.out, `${target.id}.png`);
  await page.screenshot({
    path: png,
    clip: clip || undefined,
    animations: 'disabled',
    caret: target.motion ? 'initial' : 'hide',
  });
  if (drawable.length) await removeCallouts(page);
  if (fitted) await unfitCrop(page);
  result.targets[target.id] = {
    png,
    snapshot,
    frame,
    annotations: annotations.map(({ abs, ...rest }) => rest),
    crop_css: clip ? [clip.width, clip.height] : null,
    facts: state.facts[target.step] || {},
    duration_s: Math.round((Date.now() - started) / 100) / 10,
  };
}

async function textOf(locator) {
  return ((await locator.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}

// --------------------------------------------------------------------------------------------- //
// The fresh scene (section 5.2)
// --------------------------------------------------------------------------------------------- //
async function signInForm(page, username, password) {
  const user = page.locator('#login-username');
  await user.waitFor({ timeout: WAIT });
  await user.fill(username);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const pass = page.locator('#login-password');
  await pass.waitFor({ timeout: WAIT });
  await pass.fill(password);
  return pass;
}

async function signOutByApi(page) {
  await api(page, 'POST', '/api/auth/logout', {});
  await page.goto(`${URL}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').waitFor({ timeout: WAIT });
}

const wizardPane = (page) => page.locator('#setup-main');

/** The first load of a cold Vite server can take minutes: load until `ready` shows, reloading. */
async function firstLoad(page, route, ready, base = URL) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded', timeout: 120_000 }).catch(() => {});
    if (await ready.waitFor({ timeout: 75_000 }).then(() => true, () => false)) return;
  }
  throw new Error(`the Console did not load ${route}`);
}


// --------------------------------------------------------------------------------------------- //
// The key guides' Console crops (Round 21 KGD SPEC 12): fresh steps after fresh.hunts-enable
// --------------------------------------------------------------------------------------------- //
/** The documentation host a saved push source's address is shown under (never a loopback). */
const SHOWN_CONSOLE_HOST = 'soc.example.com';

const addSourceFlow = (page) => page.locator('[data-testid="add-source-flow"]').first();

/**
 * Sources, then Add source: the stepped flow open on its connector list. ``reload: false``
 * moves within the page: a page under the documentation host keeps its sign-in only until
 * it reloads (its cookies are not those of a secure origin).
 */
async function openAddSource(page, base = URL, { reload = true } = {}) {
  if (reload) {
    await page.goto(`${base}/#/sources`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
  } else {
    await page.evaluate(() => {
      window.location.hash = '#/sources';
    });
  }
  const add = page.getByRole('button', { name: /^Add source$/ }).first();
  await add.waitFor({ timeout: WAIT });
  await closeWhatsNew(page);
  await add.click();
  await addSourceFlow(page).getByRole('textbox', { name: 'Search connectors' }).waitFor({ timeout: WAIT });
}

/** Choose a connector in the open Add source flow by the start of its name. */
async function chooseAddConnector(page, query, name) {
  const flow = addSourceFlow(page);
  await flow.getByRole('textbox', { name: 'Search connectors' }).fill(query);
  await flow.getByRole('button', { name }).first().click();
  await flow.locator('#add-name').waitFor({ timeout: WAIT });
}

/**
 * A light and dark pair taken on one step (the key guides' crops): the dark figure switches
 * the page's dark class and colour scheme, the switch the theme provider itself makes. The
 * setup wizard has no theme control and reloading it would lose the step, and the fresh
 * install's organisation default is dark, so following the system theme would make both
 * figures dark. ``restore`` puts the page back as it was.
 */
async function pageTheme(page, theme) {
  return page.evaluate((dark) => {
    const root = document.documentElement;
    const before = root.classList.contains('dark');
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    return before;
  }, theme === 'dark');
}

/** Sign in on a fresh page, once more if the page comes back to the first step. */
async function signInAgain(page, username, password) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await signInForm(page, username, password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (await page.locator('#login-username').waitFor({ state: 'detached', timeout: 20_000 }).then(() => true, () => false)) return;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#login-username').waitFor({ timeout: WAIT }).catch(() => {});
  }
  throw new Error('the sign-in did not leave the sign-in page');
}

/** Close an open Add source flow without saving (Discard when it asks). */
async function closeAddSource(page) {
  const flow = addSourceFlow(page);
  if (!(await flow.isVisible().catch(() => false))) return;
  await page.keyboard.press('Escape');
  const discard = page.getByRole('button', { name: 'Discard', exact: true });
  if (await discard.waitFor({ timeout: 3000 }).then(() => true, () => false)) await discard.click();
  await flow.waitFor({ state: 'hidden', timeout: 10_000 });
}

/** Settings, Enrichment, one provider's panel open on its Key section. */
async function openEnrichmentProvider(page, name, title) {
  await closeAddSource(page);
  const sheet = page.locator('[data-testid="enrichment-provider-sheet"]');
  if (await sheet.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden', timeout: 10_000 });
  }
  if (!/[?&]s=enrichment\b/.test(page.url())) {
    await page.goto(`${URL}/#/settings?s=enrichment`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  const row = page.locator(`[data-testid="enrichment-provider-${name}"]`).first();
  await row.waitFor({ timeout: WAIT });
  await closeWhatsNew(page);
  await row.getByRole('button', { name: title }).first().click();
  await page.locator('[data-testid="enrichment-provider-keys"]').first().waitFor({ timeout: WAIT });
  await sleep(800);
  // The panel puts the focus in its key field; the figure shows the field at rest.
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  return {};
}

const STEPS = {
  async 'fresh.create-admin'(s) {
    const { page } = s;
    await firstLoad(page, '/', page.locator('#setup-username'));
    await setSignInTheme(page, 'light');
    await page.locator('#setup-username').fill('soc-admin');
    await page.locator('#setup-display').fill('SOC Administrator');
    await page.locator('#setup-password').fill(job.admin_password);
    await page.locator('#setup-confirm').fill(job.admin_password);
    const create = page.getByRole('button', { name: /Create admin/ });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('button')].find((x) => /Create admin/.test(x.textContent || ''));
      return b && !b.disabled;
    });
    return {
      panel: page.locator('[data-login-slab]').first(),
      username: page.locator('#setup-username'),
      'display-name': page.locator('#setup-display'),
      password: page.locator('#setup-password'),
      confirm: page.locator('#setup-confirm'),
      create,
    };
  },
  async 'fresh.secure-account'(s) {
    const { page } = s;
    await page.getByRole('button', { name: /Create admin/ }).click();
    await page.getByRole('button', { name: /Skip for now & continue/ }).waitFor({ timeout: WAIT });
    // The create-admin figure scrolled the page to its panel; this one starts at the top.
    await page.evaluate(() => window.scrollTo(0, 0));
    return {};
  },
  async 'fresh.sign-in-username'(s) {
    const { page } = s;
    await page.getByRole('button', { name: /Skip for now & continue/ }).click();
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: WAIT });
    await signOutByApi(page);
    await setSignInTheme(page, 'light');
    await page.locator('#login-username').fill('soc-admin');
    return {
      username: page.locator('#login-username'),
      continue: page.getByRole('button', { name: 'Continue', exact: true }),
    };
  },
  async 'fresh.sign-in-password'(s) {
    const { page } = s;
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const pass = page.locator('#login-password');
    await pass.waitFor({ timeout: WAIT });
    await pass.fill(job.admin_password);
    return {
      password: pass,
      remember: page.getByRole('checkbox', { name: /Remember me/ }),
      'sign-in': page.getByRole('button', { name: 'Sign in', exact: true }),
    };
  },
  async 'fresh.setup-workspace'(s) {
    const { page } = s;
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('radiogroup', { name: 'Workspace mode' }).waitFor({ timeout: WAIT });
    await setConsoleTheme(page, 'light');
    await page.reload({ waitUntil: 'domcontentloaded' });
    const group = page.getByRole('radiogroup', { name: 'Workspace mode' });
    await group.waitFor({ timeout: WAIT });
    return {
      live: page.locator('label[for="workspace-live"]'),
      demo: page.locator('label[for="workspace-demo"]'),
      continue: page.locator('footer').getByRole('button', { name: /Continue/ }),
    };
  },
  async 'fresh.choose-connector'(s) {
    const { page } = s;
    await page.locator('footer').getByRole('button', { name: /Continue/ }).click();
    const search = page.getByRole('searchbox').or(page.getByPlaceholder(/Search connectors/)).first();
    // A cold Console can reload once while Vite prepares the source flow's chunk: the
    // wizard then comes back on its stage, so the step asks again (three tries).
    for (let attempt = 0; attempt < 3 && !(await search.isVisible().catch(() => false)); attempt += 1) {
      if (await page.getByRole('radiogroup', { name: 'Workspace mode' }).isVisible().catch(() => false)) {
        await page.locator('footer').getByRole('button', { name: /Continue/ }).click().catch(() => {});
      }
      const add = page.getByRole('button', { name: /Add your first source/ });
      await add.waitFor({ timeout: 20_000 }).catch(() => {});
      await add.click().catch(() => {});
      await search.waitFor({ timeout: 20_000 }).catch(() => {});
    }
    await search.waitFor({ timeout: WAIT });
    return {
      search,
      elasticsearch: page.getByRole('button', { name: /^Elasticsearch \/ ELK/ }).first(),
    };
  },
  async 'fresh.connect'(s) {
    const { page } = s;
    await page.getByRole('button', { name: /^Elasticsearch \/ ELK/ }).first().click();
    const url = page.getByRole('textbox', { name: 'Elasticsearch URL' });
    await url.waitFor({ timeout: WAIT });
    await page.getByRole('textbox', { name: 'Display name' }).fill('Production SIEM');
    await url.fill('https://elasticsearch:9200');
    const key = page.getByRole('textbox', { name: 'API key (read-only)' }).or(page.locator('input[type=password]:visible')).first();
    await key.fill(job.api_key);
    const ca = page.getByRole('textbox', { name: 'CA certificate (PEM)' }).first();
    await ca.fill(job.ca_pem);
    const index = page.getByRole('textbox', { name: 'Index pattern to test' });
    await index.fill('all-logs-*');
    return {
      connection: page.getByRole('heading', { name: 'Connection', exact: true }).first(),
      url,
      key,
      ca,
      'index-pattern': index,
      test: page.getByRole('button', { name: 'Test connection', exact: true }),
    };
  },
  async 'fresh.test'(s) {
    const { page } = s;
    await page.getByRole('button', { name: 'Test connection', exact: true }).click();
    await page.getByRole('button', { name: /^Continue( with warnings)?$/ }).last().waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => !document.querySelector('[data-check-status="running"], [data-check-status="waiting"]'), null, { timeout: 60_000 }).catch(() => {});
    await sleep(1000);
    const summary = page.locator('[data-testid="test-summary"]').first();
    const checks = [];
    for (const row of await page.locator('li[data-check-id]').all()) {
      checks.push({
        id: await row.getAttribute('data-check-id'),
        status: await row.getAttribute('data-check-status'),
        text: await textOf(row),
      });
    }
    const visible = await page.evaluate(() => document.body.innerText);
    s.facts['fresh.test'] = { summary: await textOf(summary), checks };
    if (/127\.0\.0\.1|localhost|::1/.test(visible)) throw new Error('the Test step shows a loopback address');
    if (/expires in/i.test(visible)) throw new Error('the Test step shows a certificate expiry warning');
    await wizardPane(page).evaluate((el) => el.scrollTo(0, 0)).catch(() => {});
    return {
      summary,
      'check-c1': page.locator('li[data-check-id="C1"]').first(),
      'check-c2': page.locator('li[data-check-id="C2"]').first(),
    };
  },
  async 'fresh.choose-data'(s) {
    const { page } = s;
    await page.getByRole('button', { name: /^Continue( with warnings)?$/ }).last().click();
    const check = page.getByRole('button', { name: 'Check pattern', exact: true }).first();
    await check.waitFor({ timeout: WAIT });
    await check.click();
    await sleep(1500);
    const pattern = page.getByRole('textbox', { name: /pattern/i }).first();
    const role = page.getByRole('radiogroup', { name: /Role/ }).first();
    s.facts['fresh.choose-data'] = { pattern: await pattern.inputValue().catch(() => ''), role: await textOf(role) };
    return {
      'choose-data': page.getByRole('heading', { name: /Choose data/ }).first(),
      pattern,
      'check-pattern': check,
      role,
    };
  },
  async 'fresh.review'(s) {
    const { page } = s;
    const role = page.getByRole('radiogroup', { name: /Role/ }).first();
    const chosen = await role.getByRole('radio', { checked: true }).count().catch(() => 0);
    if (!chosen) await role.getByRole('radio').first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await page.getByRole('button', { name: 'Test again', exact: true }).first().waitFor({ timeout: WAIT });
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    const save = page.getByRole('button', { name: /Save source/ });
    await save.waitFor({ timeout: WAIT });
    s.facts['fresh.review'] = { review: await textOf(page.locator('[data-testid="wizard-source-flow"]').first()) };
    return {
      review: page.getByRole('heading', { name: /Review/ }).first(),
      save,
    };
  },
  async 'fresh.source-saved'(s) {
    const { page } = s;
    await page.getByRole('button', { name: /Save source/ }).click();
    const row = page.getByText('Production SIEM', { exact: true }).first();
    await row.waitFor({ timeout: WAIT });
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, { timeout: 15_000 }).catch(() => {});
    const rowBox = row.locator('xpath=ancestor::*[contains(@class,"py-5")][1]');
    s.facts['fresh.source-saved'] = { row: await textOf(rowBox) };
    return {
      row: rowBox,
      continue: page.locator('footer').getByRole('button', { name: /Continue/ }),
    };
  },
  async 'fresh.ai-runtime'(s) {
    const { page } = s;
    await page.locator('footer').getByRole('button', { name: /Continue/ }).click();
    const openai = page.getByLabel(/OpenAI API key/).first();
    await openai.waitFor({ timeout: WAIT });
    const status = await api(page, 'GET', '/api/setup/status');
    const configured = (status.data && status.data.configured) || {};
    const keys = Object.entries(configured).filter(([name]) => /key|aws|provider/i.test(name));
    const anySet = keys.some(([, value]) => value === true);
    s.facts['fresh.ai-runtime'] = {
      provider_keys: Object.fromEntries(keys),
      ai_runtime_ready: status.data ? status.data.ai_runtime_ready : null,
    };
    if (anySet || (status.data && status.data.ai_runtime_ready)) throw new Error('a provider key reads configured on the fresh install');
    return { openai, skip: page.locator('footer').getByRole('button', { name: /Skip for now/ }) };
  },
  async 'fresh.setup-review'(s) {
    const { page } = s;
    await page.locator('footer').getByRole('button', { name: /Skip for now/ }).click();
    const launch = page.getByRole('button', { name: /Launch Agentic SOC/ });
    await launch.waitFor({ timeout: WAIT });
    const readiness = page.locator('main div.divide-y.border-y').first();
    s.facts['fresh.setup-review'] = { readiness: await textOf(readiness) };
    return { readiness, launch };
  },
  async 'fresh.after-launch'(s) {
    const { page } = s;
    await stubControl('pause');
    try {
      await page.getByRole('button', { name: /Launch Agentic SOC/ }).click();
      await page.getByText(/No triage activity yet/).first().waitFor({ timeout: WAIT });
      await closeWhatsNew(page);
    } catch (error) {
      await stubControl('resume');
      throw error;
    }
    s.resumeAfter = true;
    return {};
  },
  async 'fresh.health-degraded'(s) {
    const { page } = s;
    if (s.resumeAfter) {
      await stubControl('resume');
      s.resumeAfter = false;
    }
    await page.goto(`${URL}/#/settings?s=health`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="health-verdict"]').first().waitFor({ timeout: WAIT });
    await closeWhatsNew(page);
    await sleep(2500);
    s.facts['fresh.health-degraded'] = { verdict: await textOf(page.locator('[data-testid="health-status"]').first()) };
    return {};
  },
  async 'fresh.hunts-enable'(s) {
    const { page } = s;
    // The wizard tested the source before it was saved; the review needs a stored passing
    // test of the saved source, so Test now runs once on its Test tab.
    const listed = await api(page, 'GET', '/api/sources');
    const saved = ((listed.data && listed.data.sources) || []).find((x) => x.display_name === 'Production SIEM');
    if (!saved) throw new Error('the saved source is not listed');
    await page.goto(`${URL}/#/sources?sourceId=${encodeURIComponent(saved.id)}&tab=test`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const run = page.getByRole('button', { name: /^(Run test|Run again)$/ }).first();
    await run.waitFor({ timeout: WAIT });
    await closeWhatsNew(page);
    await run.click();
    await page.waitForFunction(() => document.querySelectorAll('li[data-check-id]').length > 0, null, { timeout: WAIT });
    await page.waitForFunction(() => !document.querySelector('[data-check-status="running"], [data-check-status="waiting"]'), null, { timeout: 120_000 });
    await sleep(1500);
    await page.goto(`${URL}/#/hunts?tab=schedule`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const schedule = page.locator('[data-testid="hunt-schedule"]').first();
    await schedule.waitFor({ timeout: WAIT });
    await closeWhatsNew(page);
    await sleep(1500);
    // Choose the saved source under What it reads, save the plan, then open Turn on's dialog.
    const source = schedule.locator('label').filter({ hasText: 'Production SIEM' }).getByRole('checkbox').first();
    await source.waitFor({ timeout: WAIT });
    if ((await source.getAttribute('aria-checked')) !== 'true') await source.click();
    const save = page.getByRole('button', { name: 'Save', exact: true }).first();
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Save');
      return b && !b.disabled;
    }, null, { timeout: WAIT });
    await save.click();
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Turn on');
      return b && !b.disabled;
    }, null, { timeout: WAIT });
    await page.getByRole('button', { name: 'Turn on', exact: true }).last().click();
    const dialog = page.locator('[data-testid="hunt-enable-dialog"]').first();
    await dialog.waitFor({ timeout: WAIT });
    await sleep(2000);
    s.facts['fresh.hunts-enable'] = { sentence: await textOf(page.locator('[data-testid="hunt-enable-sentence"]').first()) };
    return {};
  },
  async 'fresh.eventhub-connect'(s) {
    const { page } = s;
    // The Turn on dialog of the step before closes without turning anything on.
    await page.keyboard.press('Escape').catch(() => {});
    await openAddSource(page);
    await chooseAddConnector(page, 'Event Hubs', /^Azure Event Hubs/);
    await page.locator('[data-guide-field="connection_string"]').first().waitFor({ timeout: WAIT });
    await page.getByRole('textbox', { name: 'Event Hub name', exact: true }).fill('sentinel-export');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(500);
    return {};
  },
  async 'fresh.enrichment-virustotal'(s) {
    return openEnrichmentProvider(s.page, 'virustotal', /^VirusTotal/);
  },
  async 'fresh.enrichment-abuseipdb'(s) {
    return openEnrichmentProvider(s.page, 'abuseipdb', /^AbuseIPDB/);
  },
  async 'fresh.enrichment-urlhaus'(s) {
    return openEnrichmentProvider(s.page, 'urlhaus', /^URLhaus/);
  },
  async 'fresh.enrichment-greynoise'(s) {
    return openEnrichmentProvider(s.page, 'greynoise', /^GreyNoise/);
  },
  async 'fresh.webhook-saved'(s) {
    const main = s.page;
    const sheet = main.locator('[data-testid="enrichment-provider-sheet"]');
    if (await sheet.isVisible().catch(() => false)) await main.keyboard.press('Escape');
    // A saved push source's Address is this Console's own address. A second browser opens
    // the Console under an https documentation host whose every request the browser context
    // answers from the scene's Console, so the Address reads
    // https://soc.example.com/api/ingest/edr-webhook (the TLS a token needs, KGD review C4) and
    // never a loopback address or a port. The page is a secure context, so a reload keeps its
    // sign-in.
    const base = `https://${SHOWN_CONSOLE_HOST}`;
    const other = await chromium.launch();
    s.restorePage = async () => {
      s.page = main;
      s.restorePage = null;
      await other.close().catch(() => {});
    };
    const context = await other.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: job.scale || 2,
      locale: 'en-GB',
      timezoneId: 'UTC',
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    await context.route(`${base}/**`, async (route) => {
      const asked = new globalThis.URL(route.request().url());
      // The realtime stream never ends, so it cannot be answered whole: the Console polls.
      if (asked.pathname === '/api/events') return route.abort();
      try {
        const response = await route.fetch({ url: `${URL}${asked.pathname}${asked.search}`, maxRedirects: 0 });
        await route.fulfill({ response });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    s.page = page;
    const notes = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && notes.length < 20) notes.push(msg.text().slice(0, 200));
    });
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && notes.length < 20) notes.push(`navigated ${frame.url()}`);
    });
    s.facts['fresh.webhook-saved'] = { notes };
    await firstLoad(page, '', page.locator('#login-username'), base);
    await signInAgain(page, 'soc-admin', job.admin_password);
    await openAddSource(page, base, { reload: false });
    await chooseAddConnector(page, 'Generic Webhook', /^Generic Webhook/);
    const flow = addSourceFlow(page);
    await flow.locator('#add-name').fill('EDR webhook');
    await flow.locator('#add-id').fill('edr-webhook');
    await flow.getByRole('combobox', { name: 'Authentication' }).click();
    await page.getByRole('option', { name: 'bearer', exact: true }).click();
    await flow.getByRole('button', { name: 'Generate a token', exact: true }).click();
    await flow.getByText('Your new token').first().waitFor({ timeout: WAIT });
    for (let i = 0; i < 4; i += 1) {
      const save = flow.getByRole('button', { name: /Save source/ });
      if (await save.isVisible().catch(() => false)) break;
      await flow.getByRole('button', { name: 'Continue', exact: true }).last().click();
      await sleep(600);
    }
    await flow.getByRole('button', { name: /Save source/ }).click();
    await flow.getByRole('button', { name: 'Done', exact: true }).waitFor({ timeout: WAIT });
    await flow.getByRole('button', { name: 'Done', exact: true }).click();
    // Done opens the saved source's page; its Configuration tab shows the address.
    await page.getByRole('heading', { name: 'EDR webhook' }).first().waitFor({ timeout: WAIT });
    await page.getByRole('tab', { name: 'Configuration', exact: true }).click();
    const address = page.locator('[data-testid="ingest-address"]').first();
    await address.waitFor({ timeout: WAIT });
    await closeWhatsNew(page);
    // The address sits low on the tab: bring it 200 px below the top, clear of the top bar,
    // so the crop starts under the bar (the crop only scrolls an element that is off screen).
    await address.evaluate((el) => {
      let node = el.parentElement;
      while (node && !(node.scrollHeight > node.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(node).overflowY))) {
        node = node.parentElement;
      }
      const pane = node || document.scrollingElement;
      pane.scrollTop += el.getBoundingClientRect().top - 200;
    });
    await sleep(300);
    s.facts['fresh.webhook-saved'] = { address: await textOf(address.locator('code').first()) };
    notes.length = 0;
    if (!/^https:\/\/soc\.example\.com\/api\/ingest\/edr-webhook$/.test(s.facts['fresh.webhook-saved'].address)) {
      throw new Error('the saved source does not show its address under the documentation host');
    }
    return {};
  },
  async 'fresh.sign-in-code'(s) {
    const { page, browser } = s;
    if (s.resumeAfter) {
      await stubControl('resume');
      s.resumeAfter = false;
    }
    // The Turn on dialog of the step before, if it ran, closes without turning anything on.
    await page.keyboard.press('Escape').catch(() => {});
    const temp = job.analyst_temp;
    const created = await api(page, 'POST', '/api/users', {
      username: 'analyst-1', password: temp, role: 'analyst_tier1', display_name: 'Analyst One',
    });
    if (created.status >= 300) throw new Error(`creating analyst-1 answered ${created.status}`);
    const other = await browser.newContext({ locale: 'en-GB', timezoneId: 'UTC' });
    try {
      const p2 = await other.newPage();
      await p2.goto(`${URL}/`, { waitUntil: 'domcontentloaded' });
      let res = await api(p2, 'POST', '/api/auth/login', { username: 'analyst-1', password: temp });
      if (res.status >= 300) throw new Error(`analyst-1 sign-in answered ${res.status}`);
      res = await api(p2, 'POST', '/api/auth/change-password', { current_password: temp, new_password: job.analyst_password });
      if (res.status >= 300) throw new Error(`the password change answered ${res.status}`);
      res = await api(p2, 'POST', '/api/auth/mfa/setup', {});
      if (res.status >= 300 || !res.data || !res.data.secret) throw new Error(`MFA setup answered ${res.status}`);
      const secret = res.data.secret;
      const uri = new URLSearchParams(String(res.data.otpauth_uri || '').split('?')[1] || '');
      s.totp = { secret, digits: uri.get('digits') || '6', period: uri.get('period') || '30' };
      res = await api(p2, 'POST', '/api/auth/mfa/confirm', { code: totp(s.totp) });
      if (res.status >= 300) throw new Error(`MFA confirm answered ${res.status}`);
      await api(p2, 'POST', '/api/auth/logout', {});
    } finally {
      await other.close();
    }
    await signOutByApi(page);
    await setSignInTheme(page, 'light');
    await signInForm(page, 'analyst-1', job.analyst_password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const first = page.getByRole('textbox').first();
    await page.getByText(/Enter your code/).first().waitFor({ timeout: WAIT });
    const code = totp(s.totp);
    await first.click();
    await page.keyboard.type(code.slice(0, 3), { delay: 60 });
    s.signInCode = true;
    return {};
  },
};

function totp({ secret, digits, period }) {
  return execFileSync(process.env.SHOTS_PYTHON || 'python3', [job.totp, secret, '--digits', String(digits), '--period', String(period)], {
    encoding: 'utf8',
  }).trim();
}

async function stubControl(action) {
  // The stand-in's control path, on loopback only; its certificate is the run's throwaway CA.
  const https = await import('node:https');
  const ca = fs.readFileSync(job.ca_file);
  await new Promise((resolve, reject) => {
    const request = https.request(`${job.stub_control}/_stub/${action}`, { method: 'POST', ca, checkServerIdentity: () => undefined }, (res) => {
      res.resume();
      res.on('end', resolve);
    });
    request.on('error', reject);
    request.end();
  });
}

// --------------------------------------------------------------------------------------------- //
// The Demo scene (section 5.3)
// --------------------------------------------------------------------------------------------- //
async function demoSignIn(page) {
  const user = page.locator('#login-username');
  const shell = page.getByTestId('release-badge');
  await firstLoad(page, '/', user.or(shell).first());
  if (await user.isVisible().catch(() => false)) {
    await signInForm(page, job.user, job.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await shell.waitFor({ timeout: WAIT });
  }
  // The welcome opens a moment after the shell: wait for it once and close it for good.
  await page.locator('[data-testid="whats-new-dialog"]').waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  await closeWhatsNew(page);
}

async function go(page, hash, ready) {
  await page.goto(`${URL}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('release-badge').waitFor({ timeout: WAIT });
  await closeWhatsNew(page);
  if (ready) await ready.waitFor({ timeout: WAIT });
}

/**
 * The chat page with no earlier conversation: every chat figure shows its own conversation
 * alone in the history rail, so the light and dark takes of a step, and the steps after it,
 * show the same rail.
 */
async function openChat(page) {
  for (let pass = 0; pass < 3; pass += 1) {
    const res = await api(page, 'GET', '/api/chat/conversations?limit=60');
    const rows = (res.data && res.data.conversations) || [];
    if (!rows.length) break;
    for (const row of rows) {
      if (row && row.id) await api(page, 'DELETE', `/api/chat/conversations/${encodeURIComponent(row.id)}`);
    }
  }
  await go(page, '#/chat', page.locator('main textarea').first());
}

/**
 * The navigation as the 64 px icon rail for this take (the saved preference and its local
 * mirror), so a wide pane docks beside it; the run restores the labelled drawer after the
 * capture.
 */
async function collapseNav(s, { chatRail = false } = {}) {
  const res = await api(s.page, 'PUT', '/api/prefs/user', { misc: { nav_collapsed: true } });
  if (res.status >= 300) throw new Error(`the navigation preference write answered ${res.status}`);
  await s.page.evaluate((rail) => {
    window.localStorage.setItem('soc.nav.collapsed', '1');
    // The chat history rail folded to its strip as well (a local presentation choice).
    if (rail) window.localStorage.setItem('soc.chat.railCollapsed', '1');
  }, chatRail);
  s.restoreNav = true;
}

async function expandNav(s) {
  await api(s.page, 'PUT', '/api/prefs/user', { misc: { nav_collapsed: false } });
  await s.page.evaluate(() => {
    window.localStorage.setItem('soc.nav.collapsed', '0');
    window.localStorage.removeItem('soc.chat.railCollapsed');
  });
  s.restoreNav = false;
}

async function ask(page, question) {
  const box = page.locator('main textarea').first();
  await box.waitFor({ timeout: WAIT });
  const fresh = page.getByRole('button', { name: /^New chat/ }).first();
  if (await fresh.count()) await fresh.click().catch(() => {});
  await sleep(800);
  await box.fill(question);
  await box.press('Enter');
  await page.waitForFunction(
    () => document.querySelectorAll('article[data-turn-status]').length > 0
      && !document.querySelector('[data-turn-status="running"], [data-turn-status="pending"]'),
    null,
    { timeout: 90_000 },
  );
  await sleep(1500);
}

/** The Demo's runbook in trial, on its Trial view. */
async function openTrial(page) {
  await go(page, '#/runbooks', page.getByText(/Trials/).first());
  await page.getByText('Scanner triage with the approved scanner list').first().click();
  const tab = page.getByRole('tab', { name: /^Trial$/ }).first();
  await tab.waitFor({ timeout: WAIT }).catch(() => {});
  if (await tab.isVisible().catch(() => false)) await tab.click().catch(() => {});
  await sleep(2000);
}

/**
 * Scroll the chat lane so the element `find` picks sits `offset` CSS pixels below the lane's
 * top edge (the thread toolbar stays above it).
 */
async function scrollLane(page, find, offset) {
  const found = await page.evaluate(
    ({ find, offset }) => {
      const lane = document.querySelector('[data-chat-scroll-lane]');
      const answers = [...document.querySelectorAll('article[data-turn-status]')];
      const answer = answers[answers.length - 1];
      let el = null;
      if (find.kind === 'process') el = answer && answer.querySelector('[data-testid="process-line"]');
      else if (find.kind === 'answer') el = answer;
      else if (find.kind === 'figure') {
        el = [...(answer ? answer.querySelectorAll('[data-testid="answer-blocks"] figure') : [])]
          .find((f) => (f.innerText || '').trim().startsWith(find.title)) || null;
      }
      if (!lane || !el) return false;
      lane.scrollTop += el.getBoundingClientRect().top - lane.getBoundingClientRect().top - offset;
      return true;
    },
    { find, offset },
  );
  if (!found) throw new Error(`the chat answer has no ${find.title || find.kind}`);
  await sleep(800);
}

/** A case by its number (CASE-000005), from the case list. */
async function caseByNumber(page, number) {
  const res = await api(page, 'GET', '/api/cases?limit=200');
  const cases = (res.data && (res.data.cases || res.data.items)) || [];
  const pick = cases.find((c) => c.case_number === number);
  if (!pick) throw new Error(`the Demo has no case ${number}`);
  return pick.case_id;
}

/**
 * The Demo's impossible-travel case after one Reinvestigate: in Demo Mode investigations read
 * every source, so its AI investigation tab lists 12 reads on 6 sources and its finding cites
 * events on two of them. Reinvestigated once per scene.
 */
async function investigatedCase(s, { queue = true } = {}) {
  const id = await caseByNumber(s.page, 'CASE-000005');
  if (!s.reinvestigated) {
    const res = await api(s.page, 'POST', `/api/cases/${encodeURIComponent(id)}/investigate?wait=true`, {});
    if (res.status >= 300) throw new Error(`Reinvestigate answered ${res.status}`);
    s.reinvestigated = true;
  }
  // The queue shown and the case facts inspector closed, whatever an earlier step left (the
  // Summary figure folds the queue): the reads panel then has the detail pane's width.
  await s.page.evaluate((shown) => {
    if (shown) window.localStorage.removeItem('soc.caseManager.queueCollapsed');
    else window.localStorage.setItem('soc.caseManager.queueCollapsed', '1');
    window.localStorage.setItem('soc.caseManager.inspector', 'closed');
  }, queue);
  await go(s.page, `#/case_manager?caseId=${encodeURIComponent(id)}&tab=investigation`, s.page.locator('[data-testid="reads-grid"]').first());
  await sleep(1500);
  return id;
}

async function firstEscalatedCase(page) {
  const res = await api(page, 'GET', '/api/cases?status=escalated&limit=50');
  const cases = (res.data && (res.data.cases || res.data.items)) || [];
  const pick = cases.find((c) => String(c.verdict || '').toUpperCase() === 'TRUE_POSITIVE') || cases[0];
  if (!pick) throw new Error('the Demo has no escalated case');
  return pick.case_id;
}

Object.assign(STEPS, {
  async 'demo.sign-in'(s) {
    await demoSignIn(s.page);
    return {};
  },
  async 'demo.overview'(s) {
    await go(s.page, '#/overview', s.page.locator('main h1, main [data-testid]').first());
    await sleep(2000);
    return {};
  },
  async 'demo.case-manager'(s) {
    const id = await firstEscalatedCase(s.page);
    s.facts['demo.case-manager'] = { case_id: id };
    await go(s.page, `#/case_manager?caseId=${encodeURIComponent(id)}`, s.page.getByRole('tab', { name: /Summary/ }).first());
    await sleep(2500);
    return {};
  },
  async 'demo.chat-start'(s) {
    const { page } = s;
    await openChat(page);
    const fresh = page.getByRole('button', { name: /^New chat/ }).first();
    if (await fresh.count()) await fresh.click().catch(() => {});
    await page.getByRole('button', { name: /All prompts/ }).first().waitFor({ timeout: WAIT });
    await sleep(1500);
    return {};
  },
  async 'demo.chat'(s) {
    // The first suggestion of the start screen, New cases, as an analyst starts a shift.
    const { page } = s;
    await openChat(page);
    const fresh = page.getByRole('button', { name: /^New chat/ }).first();
    if (await fresh.count()) await fresh.click().catch(() => {});
    const tile = page.locator('main button').filter({ hasText: /cases opened since/ }).first();
    await tile.waitFor({ timeout: WAIT });
    const question = await textOf(tile);
    await tile.click();
    await page.waitForFunction(
      () => document.querySelectorAll('article[data-turn-status]').length > 0
        && !document.querySelector('[data-turn-status="running"], [data-turn-status="pending"]'),
      null,
      { timeout: 90_000 },
    );
    await sleep(1500);
    await scrollLane(page, { kind: 'answer' }, 90);
    s.facts['demo.chat'] = { question };
    return {};
  },
  async 'demo.chat-page'(s) {
    await openChat(s.page);
    const question = 'Show cases by verdict for the last 30 days';
    await ask(s.page, question);
    // The process line 12 px below the lane's edge and the crop 8 px above it: the question,
    // 12 px above the line, is scrolled out of the lane, not cut by the frame.
    await scrollLane(s.page, { kind: 'process' }, 12);
    s.facts['demo.chat-page'] = { question };
    return {};
  },
  async 'demo.alerts-and-events'(s) {
    // The icon rail and the history strip give the conversation the room for a wide block to
    // break out to the whole lane, so the Matching records table shows every column instead of
    // scrolling sideways.
    await collapseNav(s, { chatRail: true });
    await openChat(s.page);
    const question = 'Investigate all logs from 198.51.100.77';
    await ask(s.page, question);
    await scrollLane(s.page, { kind: 'figure', title: 'Matching records' }, 16);
    s.facts['demo.alerts-and-events'] = { question };
    return {};
  },
  async 'demo.hunting-in-chat'(s) {
    await openChat(s.page);
    const question = 'Run the hunt hunt-auth-spray over the last 7 days';
    await ask(s.page, question);
    await scrollLane(s.page, { kind: 'process' }, 12);
    s.facts['demo.hunting-in-chat'] = { question };
    return {};
  },
  async 'demo.investigator-reads'(s) {
    await investigatedCase(s);
    // The panel 40 px below the case's sticky tabs, so the frame shows none of them.
    await s.page.locator('[data-testid="investigation-reads"]').first().evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
      let pane = el.parentElement;
      while (pane && !(pane.scrollHeight > pane.clientHeight && /(auto|scroll)/.test(getComputedStyle(pane).overflowY))) pane = pane.parentElement;
      if (pane) pane.scrollTop -= 40;
    });
    await sleep(800);
    s.facts['demo.investigator-reads'] = { header: await textOf(s.page.locator('[data-testid="reads-header"]').first()) };
    return {};
  },
  async 'demo.investigator-evidence'(s) {
    const { page } = s;
    // The queue folded, so the finding's event chips stay beside the event sheet.
    await investigatedCase(s, { queue: false });
    const findings = page.locator('[data-testid="investigation-findings"]').first();
    await findings.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await sleep(600);
    await findings.getByRole('button', { name: /on Elasticsearch \(ECS logs\)/ }).first().click();
    await page.locator('[data-testid="event-sheet-ready"]').first().waitFor({ timeout: WAIT });
    await sleep(2500);
    return {};
  },
  async 'demo.daily-event-review'(s) {
    const { page } = s;
    await go(page, '#/hunts', page.locator('[data-testid="hunt-day-row"]').first());
    // The report two days ago (the review of the day before yesterday), or the nearest earlier
    // one whose first lead is still open: a headline lead the Demo's random review already
    // graded Benign would read as dismissed.
    const listed = await api(page, 'GET', '/api/hunts/reports');
    const reports = ((listed.data && listed.data.items) || []).filter((r) => r && r.run_id && r.reviewed_date);
    let pick = reports[1];
    for (const report of reports.slice(1, 6)) {
      const detail = await api(page, 'GET', `/api/hunts/reports/${encodeURIComponent(report.run_id)}`);
      const first = ((detail.data && detail.data.leads) || [])[0];
      if (first && first.state === 'open') {
        pick = report;
        break;
      }
    }
    if (!pick) throw new Error('the Demo has no report two days ago');
    const [year, month, day] = String(pick.reviewed_date).split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const label = `${day} ${months[month - 1]} ${year}`;
    await page.locator('[data-testid="hunt-day-row"]').filter({ hasText: label }).first().click();
    await page.locator('[data-testid="hunt-report"]').first().waitFor({ timeout: WAIT });
    await sleep(2000);
    s.facts['demo.daily-event-review'] = { summary: await textOf(page.locator('[data-testid="hunt-report-summary"]').first()) };
    return {};
  },
  async 'demo.health-page'(s) {
    await go(s.page, '#/settings?s=health', s.page.locator('[data-testid="health-verdict"]').first());
    await sleep(2500);
    s.facts['demo.health-page'] = { verdict: await textOf(s.page.locator('[data-testid="health-status"]').first()) };
    return {};
  },
  async 'demo.hunts-leads'(s) {
    await go(s.page, '#/hunts?tab=leads', s.page.locator('[data-testid="hunt-leads-table"]').first());
    await sleep(1500);
    return {};
  },
  async 'demo.hunts-lead'(s) {
    const { page } = s;
    await go(page, '#/hunts?tab=leads', page.locator('[data-testid="hunt-lead-row"]').first());
    await page.locator('[data-testid="hunt-lead-row"]').first().click();
    const sheet = page.locator('[data-testid="hunt-lead-sheet"]').first();
    await sheet.waitFor({ timeout: WAIT });
    const show = sheet.getByRole('button', { name: /^Show the (\d+ )?events?$/ }).first();
    if (await show.count()) await show.click();
    await sleep(2500);
    return {};
  },
  async 'demo.hunts-schedule'(s) {
    await go(s.page, '#/hunts?tab=schedule', s.page.locator('[data-testid="hunt-schedule"]').first());
    await sleep(1500);
    return {};
  },
  async 'demo.hunts-metrics'(s) {
    await go(s.page, '#/hunts?tab=metrics', s.page.locator('[data-testid="hunt-metrics"]').first());
    await sleep(2000);
    return {};
  },
  async 'demo.sources'(s) {
    await go(s.page, '#/sources', s.page.getByRole('table').first());
    await sleep(1500);
    return {};
  },
  async 'demo.dashboards'(s) {
    await go(s.page, '#/dashboards', s.page.getByText(/Cyber Defence Center/).first());
    await sleep(1500);
    return {};
  },
  async 'demo.runbooks'(s) {
    await go(s.page, '#/runbooks', s.page.getByText(/Trials/).first());
    await sleep(1500);
    return {};
  },
  async 'demo.audit'(s) {
    await go(s.page, '#/audit', s.page.getByRole('heading', { name: /Audit log/ }).first());
    await s.page.waitForFunction(() => document.querySelectorAll('main tr, main [role="row"]').length > 3, null, { timeout: WAIT }).catch(() => {});
    await sleep(1500);
    return {};
  },
  async 'demo.settings-models'(s) {
    await go(s.page, '#/settings?s=models', s.page.getByText(/Investigator/).first());
    await sleep(1500);
    return {};
  },
  async 'demo.users-rbac'(s) {
    await go(s.page, '#/settings?s=roles', s.page.getByRole('button', { name: /Turn on role-based access/ }).first());
    await sleep(1000);
    return {
      enforcement: s.page.getByText(/^Enforcement$/).first().locator('xpath=ancestor::*[self::div or self::li][1]'),
      'turn-on': s.page.getByRole('button', { name: /Turn on role-based access/ }).first(),
    };
  },
  async 'demo.users-add-user'(s) {
    const { page } = s;
    await go(page, '#/settings?s=admin_users', page.getByRole('button', { name: /Add user/ }).first());
    await page.getByRole('button', { name: /Add user/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: WAIT });
    await dialog.getByLabel(/Username/).first().fill('analyst-2');
    await dialog.getByLabel(/Full name|Display name/).first().fill('Analyst Two').catch(() => {});
    await dialog.locator('input[type="password"]').first().fill(`Tmp-${Date.now().toString(36)}-Docs`);
    await sleep(800);
    return {};
  },
  async 'demo.help-center'(s) {
    await s.page.goto(`${URL}/docs/0.2/`, { waitUntil: 'domcontentloaded' });
    await s.page.locator('article, .md-content').first().waitFor({ timeout: WAIT });
    await s.page.evaluate(() => {
      // The Help Center keeps its own palette choice: light for this figure.
      const body = document.body;
      body.setAttribute('data-md-color-scheme', 'default');
    });
    await sleep(800);
    s.facts['demo.help-center'] = { note: await textOf(s.page.locator('.admonition').first()) };
    return {};
  },
  async 'demo.runbook-trials'(s) {
    await openTrial(s.page);
    return {};
  },
  async 'demo.investigate-logs'(s) {
    await openChat(s.page);
    await ask(s.page, 'Investigate all logs from 198.51.100.77');
    return {};
  },
  async 'demo.visual-summary'(s) {
    const id = await firstEscalatedCase(s.page);
    // The queue folded and the case facts inspector closed, set rather than toggled: the step
    // runs once a theme, and a toggle would unfold the queue on the second run.
    await s.page.evaluate(() => {
      window.localStorage.setItem('soc.caseManager.queueCollapsed', '1');
      window.localStorage.setItem('soc.caseManager.inspector', 'closed');
    });
    await go(s.page, `#/case_manager?caseId=${encodeURIComponent(id)}`, s.page.getByRole('tab', { name: /Summary/ }).first());
    await sleep(2500);
    return {};
  },
  async 'demo.logs-explorer'(s) {
    const q = encodeURIComponent('@ip:192.0.2.150');
    const search = () => s.page.getByRole('button', { name: 'Search', exact: true }).first();
    await go(s.page, `#/logs?q=${q}`, search());
    await sleep(1500);
    const widen = s.page.getByRole('button', { name: /Widen to the last 7 days/ }).first();
    if (await widen.isVisible().catch(() => false)) await widen.click();
    await sleep(2500);
    // Frame the matches: the entity band's first and last seen with a quarter of an hour either
    // side, so the chart shows the spray building up instead of one bar in a week.
    const band = (await s.page.getByText(/First seen \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/).first().textContent().catch(() => '')) || '';
    const seen = /First seen (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC\+0, last seen (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC\+0/.exec(band);
    if (!seen) throw new Error('the entity band did not say when the address was first and last seen');
    const minute = 60_000;
    // The address takes absolute bounds as ISO times (not epoch milliseconds).
    const from = new Date(Math.floor((Date.parse(`${seen[1]}T${seen[2]}Z`) - 15 * minute) / minute) * minute).toISOString();
    const to = new Date(Math.ceil((Date.parse(`${seen[3]}T${seen[4]}Z`) + 13 * minute) / minute) * minute).toISOString();
    await go(s.page, `#/logs?q=${q}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, search());
    await sleep(3000);
    s.facts['demo.logs-explorer'] = { band: band.trim() };
    return {};
  },
  async 'demo.event-activity'(s) {
    await s.page.evaluate(() => window.localStorage.removeItem('soc.caseManager.queueCollapsed'));
    // The icon rail: with the labelled drawer the case facts open as a sheet over the case and
    // hide its header actions; beside the rail they dock next to the whole case.
    await collapseNav(s);
    await go(s.page, '#/case_manager', s.page.getByRole('radiogroup', { name: 'Case queue scope' }).first());
    // Event activity is an in-memory scope with no address key: choose it in the scope control,
    // open the first cluster, then its case facts and "Why is this waiting?" in them.
    await s.page.locator('[data-testid="case-queue-events-scope"]').first().click();
    await sleep(1500);
    const row = s.page.locator('[data-testid="case-queue-row"]').first();
    await row.waitFor({ timeout: WAIT });
    await row.click();
    const reason = s.page.getByRole('button', { name: 'Why it waits and what you can do', exact: true }).first();
    await reason.waitFor({ timeout: WAIT });
    await sleep(1000);
    await reason.click();
    const why = s.page.getByRole('button', { name: 'Why is this waiting?', exact: true }).first();
    await why.waitFor({ timeout: WAIT });
    await sleep(1000);
    await why.click();
    await s.page.getByText('Why this case is waiting').first().waitFor({ timeout: WAIT });
    await sleep(1500);
    return {};
  },
  async 'demo.source-test'(s) {
    await go(s.page, '#/sources?sourceId=demo-elastic&tab=test', s.page.locator('main').first());
    // The test runs on every take: the figure shows a finished run with each check's evidence.
    const run = s.page.getByRole('button', { name: /^(Run test|Run again)$/ }).first();
    await run.waitFor({ timeout: WAIT });
    await run.click();
    await s.page.waitForFunction(() => document.querySelectorAll('li[data-check-id]').length > 0, null, { timeout: WAIT });
    await s.page.waitForFunction(() => !document.querySelector('[data-check-status="running"], [data-check-status="waiting"]'), null, { timeout: 90_000 });
    await sleep(1500);
    return {};
  },
  async 'demo.runbook-trial-telemetry'(s) {
    await openTrial(s.page);
    await s.page.getByText('Sample and spend', { exact: true }).first().click();
    await sleep(2000);
    return {};
  },
  // 0.2.2 What's new figures.
  async 'demo.runbook-selection'(s) {
    // Settings, Runbooks, How a runbook is chosen, then Compare methods over the Demo's cases.
    const { page } = s;
    const compare = () => page.getByRole('button', { name: 'Compare', exact: true }).first();
    await go(page, '#/settings?s=runbooks', page.getByText('How a runbook is chosen', { exact: true }).first());
    await compare().waitFor({ timeout: WAIT });
    await compare().click();
    const sheet = page.locator('[data-testid="compare-methods-sheet"]');
    await sheet.getByText('What each method would choose', { exact: true }).first().waitFor({ timeout: WAIT });
    await sleep(1500);
    s.facts['demo.runbook-selection'] = { window: await textOf(sheet.locator('p', { hasText: 'Last 30 days' }).first()) };
    return {};
  },
  async 'demo.start-runbook-in-trial'(s) {
    // The scanning case with no runbook on it: Start runbook lists the Demo's runbook in trial
    // under "In trial (not published yet)" with its reason (seed 1337, RBT's REC hand-off).
    const { page } = s;
    const id = await caseByNumber(page, 'CASE-000045');
    await page.evaluate(() => window.localStorage.setItem('soc.caseManager.inspector', 'closed'));
    const start = () => page.getByRole('button', { name: /^Start runbook/ }).first();
    await go(page, `#/case_manager?caseId=${encodeURIComponent(id)}&tab=runbook`, start());
    await start().click();
    await page.locator('[data-testid="start-runbook-dialog"]').waitFor({ timeout: WAIT });
    const group = page.locator('[data-start-in-trial]').first();
    await group.waitFor({ timeout: WAIT });
    await group.scrollIntoViewIfNeeded();
    await sleep(1200);
    s.facts['demo.start-runbook-in-trial'] = { in_trial: await textOf(group) };
    return {};
  },
  async 'demo.key-guide'(s) {
    // The Elasticsearch key guide under the API key field of the Demo source's Configuration tab.
    const { page } = s;
    const field = page.locator('[data-guide-field="es_api_key"]').first();
    await go(page, '#/sources?sourceId=demo-elastic&tab=configuration', field.locator('[data-testid="key-guide-trigger"]').first());
    const trigger = field.locator('[data-testid="key-guide-trigger"]').first();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await field.locator('[data-testid="key-guide-stamp"]').first().waitFor({ timeout: WAIT });
    const viewer = field.locator('[data-testid="key-guide-viewer"]').first();
    await viewer.waitFor({ timeout: WAIT });
    // The drawing below the top bar, so the crop's top edge is the viewer's own.
    await viewer.evaluate((el) => {
      const before = el.style.scrollMarginTop;
      el.style.scrollMarginTop = '120px';
      el.scrollIntoView({ block: 'start' });
      el.style.scrollMarginTop = before;
    });
    await sleep(1500);
    s.facts['demo.key-guide'] = { stamp: await textOf(field.locator('[data-testid="key-guide-stamp"]').first()) };
    return {};
  },
  async 'demo.browse-connectors'(s) {
    // Browse connectors from Sources: the product catalogue with its category marks.
    const { page } = s;
    const browse = () => page.getByRole('button', { name: 'Browse connectors', exact: true }).first();
    await go(page, '#/sources', browse());
    await browse().click();
    await page.locator('[data-testid="browse-connectors"]').getByText('Firewalls', { exact: true }).first().waitFor({ timeout: WAIT });
    await sleep(1500);
    return {};
  },
  async 'demo.severity-values'(s) {
    // A preset's detail in Browse connectors: Suricata's severity values and its warning.
    const { page } = s;
    const browse = () => page.getByRole('button', { name: 'Browse connectors', exact: true }).first();
    await go(page, '#/sources', browse());
    await browse().click();
    const sheet = page.locator('[data-testid="browse-connectors"]');
    await sheet.getByText('Firewalls', { exact: true }).first().waitFor({ timeout: WAIT });
    await sheet.getByPlaceholder(/Search/).first().fill('Suricata');
    await sleep(800);
    await sheet.getByText(/^Suricata alerts/).first().click();
    const detail = page.locator('[data-testid="connector-detail"]');
    await detail.waitFor({ timeout: WAIT });
    await detail.getByText(/^Severity values:/).first().waitFor({ timeout: WAIT });
    await sleep(1500);
    s.facts['demo.severity-values'] = { values: await textOf(detail.getByText(/^Severity values:/).first()) };
    return {};
  },
  async 'demo.guided-tour'(s) {
    // The triage tour's first step, Your queue, started from the Help Center's tours panel. The
    // account's tour keys go back to a new account's first, so each take starts the same way.
    const { page } = s;
    const res = await api(page, 'PUT', '/api/prefs/user', { misc: { tours_seen: [], tours_offer: null, tours_auto: true } });
    if (res.status >= 300) throw new Error(`resetting the tour keys answered ${res.status}`);
    await page.evaluate(() => {
      for (const key of Object.keys(window.localStorage)) if (key.startsWith('soc.tour')) window.localStorage.removeItem(key);
      window.sessionStorage.clear();
    });
    const row = () => page.locator('[data-tour-row="case-manager"] button').first();
    await go(page, '#/docs', row());
    await row().click();
    const step = page.locator('[data-tour-step]').first();
    await step.waitFor({ timeout: WAIT });
    await step.getByText('Your queue', { exact: true }).first().waitFor({ timeout: WAIT });
    await sleep(1500);
    s.facts['demo.guided-tour'] = { step: await textOf(step.locator('h2').first()) };
    return {};
  },
});

// --------------------------------------------------------------------------------------------- //
// The run
// --------------------------------------------------------------------------------------------- //
function checkTable() {
  const declared = job.steps.map((s) => s.name).sort();
  const defined = Object.keys(STEPS).sort();
  if (JSON.stringify(declared) !== JSON.stringify(defined)) {
    const missing = declared.filter((n) => !defined.includes(n));
    const extra = defined.filter((n) => !declared.includes(n));
    throw new Error(`capture.mjs and steps.json differ (missing ${missing.join(', ') || 'none'}; extra ${extra.join(', ') || 'none'})`);
  }
}

function sceneSteps() {
  return job.steps.filter((s) => s.scene === job.scene);
}

function predecessorsOf(name) {
  const table = Object.fromEntries(job.steps.map((s) => [s.name, s]));
  const chain = [];
  let current = table[name] && table[name].after;
  while (current) {
    chain.push(current);
    current = table[current] && table[current].after;
  }
  return chain;
}

async function main() {
  checkTable();
  const wanted = new Set(job.targets.map((t) => t.step));
  const needed = new Set();
  for (const name of wanted) {
    needed.add(name);
    for (const before of predecessorsOf(name)) needed.add(before);
  }
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: job.scale || 2,
    locale: 'en-GB',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const state = { page, browser, context, facts: result.facts };
  const failed = new Set();
  try {
    for (const step of sceneSteps()) {
      if (!needed.has(step.name)) continue;
      const targets = job.targets.filter((t) => t.step === step.name);
      const blocker = predecessorsOf(step.name).find((n) => failed.has(n));
      if (blocker) {
        failed.add(step.name);
        result.steps[step.name] = { status: 'skipped', after: blocker };
        for (const t of targets) result.targets[t.id] = { skipped: `its step depends on ${blocker}, which failed` };
        continue;
      }
      const started = Date.now();
      try {
        if (job.scene === 'demo' && step.name !== 'demo.sign-in') {
          for (const target of targets) {
            await setConsoleTheme(page, target.theme);
            // The step lays the page out at the target's size, so a responsive pane (the case
            // queue, the chat column) is measured as it will be captured.
            await page.setViewportSize(viewportOf(target));
            const keys = await STEPS[step.name](state);
            await shoot(state, target, keys);
            // A step that took its figure beside the icon rail gives the next one the drawer back.
            if (state.restoreNav) await expandNav(state);
          }
        } else {
          const keys = await STEPS[step.name](state);
          for (const target of targets) {
            if (step.name === 'fresh.sign-in-code') {
              await setSignInTheme(page, target.theme);
              // The theme button took the focus: the caret goes back after the three digits.
              await page.locator('input[autocomplete="one-time-code"]').first().focus();
              await page.keyboard.press('End');
            }
            // A light and dark pair on a Console step (sign-in-code has its own buttons).
            const paired = Boolean(target.pair) && step.name !== 'fresh.sign-in-code';
            const before = paired ? await pageTheme(state.page, target.theme) : null;
            await shoot(state, target, keys);
            if (paired) await pageTheme(state.page, before ? 'dark' : 'light');
          }
          // A step that took its figures in a browser of its own gives the main page back.
          if (state.restorePage) await state.restorePage();
        }
        result.steps[step.name] = { status: 'done', duration_s: Math.round((Date.now() - started) / 100) / 10 };
      } catch (error) {
        if (state.restoreNav) await expandNav(state).catch(() => {});
        if (job.debug_dir) {
          await state.page.screenshot({ path: path.join(job.debug_dir, `${step.name}.png`) }).catch(() => {});
          fs.writeFileSync(path.join(job.debug_dir, `${step.name}.json`), JSON.stringify(state.facts[step.name] || {}, null, 2));
        }
        if (state.restorePage) await state.restorePage().catch(() => {});
        failed.add(step.name);
        const message = String((error && error.message) || error).split('\n')[0].slice(0, 300);
        result.steps[step.name] = { status: 'failed', reason: message };
        for (const t of targets) if (!result.targets[t.id]) result.targets[t.id] = { problems: [`The step failed: ${message}`] };
      }
    }
  } finally {
    if (state.resumeAfter) await stubControl('resume').catch(() => {});
    if (state.restorePage) await state.restorePage().catch(() => {});
    await browser.close();
    fs.writeFileSync(job.result, JSON.stringify(result));
  }
}

main().catch((error) => {
  fs.writeFileSync(job.result, JSON.stringify({ ...result, error: String(error && error.message) }));
  console.error(error);
  process.exitCode = 1;
});
